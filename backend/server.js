import "dotenv/config";
import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { CONFIG } from "./config.js";

const app = express();
app.use(cors({ origin: process.env.FRONTEND_URL?.split(",") || true }));
app.use(express.json());

const { Schema } = mongoose;
const userSchema = new Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ["admin", "tenant"], default: "tenant" }
}, { timestamps: true });

const hostSchema = new Schema({
  name: { type: String, unique: true },
  physicalCores: Number,
  ramGb: Number,
  placementPolicy: { type: String, default: CONFIG.defaultPlacement },
  poweredOff: { type: Boolean, default: false }
}, { timestamps: true });

const vmSchema = new Schema({
  name: { type: String, required: true },
  tenantId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  hostId: { type: Schema.Types.ObjectId, ref: "Host", default: null },
  vcpu: { type: Number, required: true },
  ramGb: { type: Number, required: true },
  image: { type: String, required: true },
  status: { type: String, enum: ["Running", "Stopped", "Terminated"], default: "Running" },
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

const eventSchema = new Schema({
  vmId: { type: Schema.Types.ObjectId, ref: "VM", required: true },
  tenantId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  type: { type: String, enum: ["START", "STOP", "CREATE", "TERMINATE", "MIGRATE"], required: true },
  hostId: { type: Schema.Types.ObjectId, ref: "Host", default: null },
  targetHostId: { type: Schema.Types.ObjectId, ref: "Host", default: null },
  vcpu: Number,
  ramGb: Number,
  at: { type: Date, default: Date.now },
  note: String
});

const User = mongoose.model("User", userSchema);
const Host = mongoose.model("Host", hostSchema);
const VM = mongoose.model("VM", vmSchema);
const Event = mongoose.model("Event", eventSchema);

const asyncRoute = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
function tokenFor(user) {
  return jwt.sign({ id: user._id.toString(), role: user.role, name: user.name }, process.env.JWT_SECRET, { expiresIn: "7d" });
}
const auth = asyncRoute(async (req, res, next) => {
  const raw = req.headers.authorization || "";
  if (!raw.startsWith("Bearer ")) return res.status(401).json({ error: "Authentication required." });
  try {
    req.user = jwt.verify(raw.slice(7), process.env.JWT_SECRET);
    next();
  } catch { return res.status(401).json({ error: "Session expired. Please log in again." }); }
});
const adminOnly = (req, res, next) => req.user?.role === "admin" ? next() : res.status(403).json({ error: "Admin access required." });

async function seedHosts() {
  const count = await Host.countDocuments();
  if (count === 0) {
    await Host.insertMany(Array.from({ length: CONFIG.hostCount }, (_, i) => ({
      name: `Host-${String(i + 1).padStart(2, "0")}`,
      physicalCores: CONFIG.physicalCoresPerHost,
      ramGb: CONFIG.ramGbPerHost,
      placementPolicy: CONFIG.defaultPlacement
    })));
  }
}
let databaseConnection;
async function connectToDatabase() {
  if (mongoose.connection.readyState === 1) return;
  if (!databaseConnection) {
    databaseConnection = mongoose.connect(process.env.MONGODB_URI)
      .then(seedHosts)
      .catch(error => {
        databaseConnection = null;
        throw error;
      });
  }
  await databaseConnection;
}
app.use(asyncRoute(async (req, res, next) => {
  await connectToDatabase();
  next();
}));

async function hostUsage(hostId) {
  const vms = await VM.find({ hostId, status: "Running" });
  return vms.reduce((a, vm) => ({ cpu: a.cpu + vm.vcpu, ram: a.ram + vm.ramGb }), { cpu: 0, ram: 0 });
}
async function allHostStats() {
  const hosts = await Host.find().sort({ name: 1 });
  const result = [];
  for (const host of hosts) {
    const used = await hostUsage(host._id);
    const cpuCapacity = Math.floor(host.physicalCores * CONFIG.cpuOvercommit);
    result.push({
      _id: host._id, name: host.name, physicalCores: host.physicalCores,
      virtualCpuCapacity: cpuCapacity, ramCapacity: host.ramGb,
      usedCpu: used.cpu, freeCpu: cpuCapacity - used.cpu,
      usedRam: used.ram, freeRam: host.ramGb - used.ram,
      poweredOff: host.poweredOff, placementPolicy: host.placementPolicy
    });
  }
  return result;
}
async function findPlacement(vcpu, ramGb, excludeId = null) {
  const stats = (await allHostStats()).filter(h => !h.poweredOff && (!excludeId || h._id.toString() !== excludeId.toString()));
  const fitting = stats.filter(h => h.freeCpu >= vcpu && h.freeRam >= ramGb);
  if (!fitting.length) {
    const maxRam = Math.max(0, ...stats.map(h => h.freeRam));
    const maxCpu = Math.max(0, ...stats.map(h => h.freeCpu));
    let reason = `No host has ${ramGb} GB free RAM`;
    if (maxRam >= ramGb && maxCpu < vcpu) reason = `No host has ${vcpu} free vCPU`;
    else if (maxRam < ramGb && maxCpu < vcpu) reason = `No host has both ${vcpu} free vCPU and ${ramGb} GB free RAM`;
    return { host: null, reason };
  }
  const policy = (await Host.findOne())?.placementPolicy || CONFIG.defaultPlacement;
  fitting.sort((a, b) => policy === "first-fit"
    ? a.name.localeCompare(b.name)
    : (a.freeCpu - vcpu + a.freeRam - ramGb) - (b.freeCpu - vcpu + b.freeRam - ramGb));
  return { host: fitting[0], reason: null };
}
async function record(vm, type, extra = {}) {
  await Event.create({
    vmId: vm._id, tenantId: vm.tenantId, type, hostId: vm.hostId,
    vcpu: vm.vcpu, ramGb: vm.ramGb, ...extra
  });
}
async function billFor(tenantId) {
  const events = await Event.find({ tenantId }).sort({ at: 1 });
  const running = new Map();
  let cpuHours = 0, ramHours = 0;
  for (const e of events) {
    const key = e.vmId.toString();
    if (e.type === "START") running.set(key, { at: e.at, vcpu: e.vcpu, ramGb: e.ramGb });
    if (e.type === "STOP" || e.type === "TERMINATE") {
      const start = running.get(key);
      if (start) {
        const hours = Math.max(0, (new Date(e.at) - new Date(start.at)) / 3600000);
        cpuHours += hours * start.vcpu;
        ramHours += hours * start.ramGb;
        running.delete(key);
      }
    }
  }
  const now = new Date();
  for (const start of running.values()) {
    const hours = Math.max(0, (now - new Date(start.at)) / 3600000);
    cpuHours += hours * start.vcpu;
    ramHours += hours * start.ramGb;
  }
  const cpuCost = cpuHours * CONFIG.billing.perVcpuHour;
  const ramCost = ramHours * CONFIG.billing.perGbHour;
  return { tenantId: tenantId.toString(), cpuHours, ramHours, cpuCost, ramCost, total: cpuCost + ramCost, rates: CONFIG.billing };
}

app.get("/health", (req, res) => res.json({
  status: "ok",
  roll_no: process.env.ROLL_NO || "ADD_YOUR_ROLL_NUMBER",
  problem: 1,
  commit: process.env.COMMIT_SHA || "SET_COMMIT_SHA"
}));
app.get("/api/config", (req, res) => res.json({ ...CONFIG, billing: CONFIG.billing }));

app.post("/api/auth/register", asyncRoute(async (req, res) => {
  const { name, email, password } = req.body;
  if (!name?.trim() || !email?.trim() || !password || password.length < 6)
    return res.status(400).json({ error: "Name, valid email and password (at least 6 characters) are required." });
  const normalized = email.trim().toLowerCase();
  if (await User.findOne({ email: normalized })) return res.status(409).json({ error: "An account with this email already exists." });
  const role = normalized === (process.env.ADMIN_EMAIL || "").toLowerCase() ? "admin" : "tenant";
  const user = await User.create({ name: name.trim(), email: normalized, passwordHash: await bcrypt.hash(password, 10), role });
  res.status(201).json({ token: tokenFor(user), user: { id: user._id, name: user.name, email: user.email, role: user.role } });
}));
app.post("/api/auth/login", asyncRoute(async (req, res) => {
  const user = await User.findOne({ email: String(req.body.email || "").toLowerCase() });
  if (!user || !(await bcrypt.compare(req.body.password || "", user.passwordHash)))
    return res.status(401).json({ error: "Incorrect email or password." });
  res.json({ token: tokenFor(user), user: { id: user._id, name: user.name, email: user.email, role: user.role } });
}));
app.get("/api/auth/me", auth, asyncRoute(async (req, res) => {
  const user = await User.findById(req.user.id).select("name email role");
  if (!user) return res.status(404).json({ error: "User not found." });
  res.json({ id: user._id, name: user.name, email: user.email, role: user.role });
}));

app.get("/api/hosts", auth, asyncRoute(async (req, res) => {
  if (req.user.role !== "admin") return res.status(403).json({ error: "Only admins can view host infrastructure." });
  res.json(await allHostStats());
}));
app.get("/api/tenants", auth, adminOnly, asyncRoute(async (req, res) => {
  const tenants = await User.find({ role: "tenant" }).select("name email createdAt");
  res.json(tenants);
}));
app.get("/api/vms", auth, asyncRoute(async (req, res) => {
  const query = req.user.role === "admin" ? {} : { tenantId: req.user.id };
  const vms = await VM.find(query).populate("tenantId", "name email").populate("hostId", "name").sort({ createdAt: -1 });
  res.json(vms);
}));
app.post("/api/vms", auth, asyncRoute(async (req, res) => {
  const { name, tenantId, vcpu, ramGb, image } = req.body;
  const cpu = Number(vcpu), ram = Number(ramGb);
  if (!name?.trim() || !Number.isInteger(cpu) || cpu < 1 || cpu > 24 || !Number.isInteger(ram) || ram < 1 || ram > 32 || !CONFIG.images.includes(image))
    return res.status(400).json({ error: "Enter a VM name, 1–24 vCPU, 1–32 GB RAM and select a catalogue OS image." });
  const ownerId = req.user.role === "admin" ? (tenantId || req.user.id) : req.user.id;
  const owner = await User.findById(ownerId);
  if (!owner || owner.role !== "tenant") return res.status(400).json({ error: "Select a valid tenant account." });
  const placement = await findPlacement(cpu, ram);
  if (!placement.host) return res.status(409).json({ error: placement.reason });
  const vm = await VM.create({ name: name.trim(), tenantId: owner._id, hostId: placement.host._id, vcpu: cpu, ramGb: ram, image, status: "Running" });
  await record(vm, "CREATE");
  await record(vm, "START");
  res.status(201).json(await VM.findById(vm._id).populate("tenantId", "name email").populate("hostId", "name"));
}));
app.patch("/api/vms/:id", auth, asyncRoute(async (req, res) => {
  const vm = await VM.findById(req.params.id);
  if (!vm) return res.status(404).json({ error: "VM not found." });
  if (req.user.role !== "admin" && vm.tenantId.toString() !== req.user.id) return res.status(403).json({ error: "You cannot modify another tenant's VM." });
  const { action, targetHostId } = req.body;
  if (vm.status === "Terminated") return res.status(400).json({ error: "A terminated VM cannot be changed." });
  if (action === "stop") {
    if (vm.status !== "Running") return res.status(400).json({ error: "Only a running VM can be stopped." });
    await record(vm, "STOP"); vm.status = "Stopped"; await vm.save();
  } else if (action === "start") {
    if (vm.status !== "Stopped") return res.status(400).json({ error: "Only a stopped VM can be started." });
    let host = vm.hostId ? await Host.findById(vm.hostId) : null;
    let stats = host ? (await allHostStats()).find(h => h._id.toString() === host._id.toString()) : null;
    if (!stats || stats.poweredOff || stats.freeCpu < vm.vcpu || stats.freeRam < vm.ramGb) {
      const placement = await findPlacement(vm.vcpu, vm.ramGb);
      if (!placement.host) return res.status(409).json({ error: `Restart rejected: ${placement.reason}. Migrate or free resources and try again.` });
      vm.hostId = placement.host._id;
    }
    vm.status = "Running"; await vm.save(); await record(vm, "START");
  } else if (action === "terminate") {
    await record(vm, "TERMINATE");
    vm.status = "Terminated"; await vm.save();
  } else if (action === "migrate") {
    if (vm.status !== "Running") return res.status(400).json({ error: "Only a running VM can be migrated." });
    if (!req.user.role || req.user.role !== "admin") return res.status(403).json({ error: "Only admins can migrate VMs." });
    if (!targetHostId || targetHostId === vm.hostId?.toString()) return res.status(400).json({ error: "Choose a different target host." });
    const target = (await allHostStats()).find(h => h._id.toString() === targetHostId);
    if (!target || target.poweredOff) return res.status(400).json({ error: "Target host is unavailable." });
    if (target.freeCpu < vm.vcpu || target.freeRam < vm.ramGb) return res.status(409).json({ error: `Migration rejected: target needs ${vm.vcpu} vCPU and ${vm.ramGb} GB free RAM.` });
    const oldHost = vm.hostId;
    vm.hostId = target._id; await vm.save();
    await record(vm, "MIGRATE", { hostId: oldHost, targetHostId: target._id, note: `Moved to ${target.name}` });
  } else return res.status(400).json({ error: "Unknown action. Use start, stop, terminate or migrate." });
  res.json(await VM.findById(vm._id).populate("tenantId", "name email").populate("hostId", "name"));
}));
app.get("/api/tenants/:id/bill", auth, asyncRoute(async (req, res) => {
  if (req.user.role !== "admin" && req.user.id !== req.params.id) return res.status(403).json({ error: "You can only view your own bill." });
  res.json(await billFor(req.params.id));
}));
app.get("/api/events", auth, asyncRoute(async (req, res) => {
  const query = req.user.role === "admin" ? {} : { tenantId: req.user.id };
  const events = await Event.find(query).populate("vmId", "name").populate("tenantId", "name").populate("hostId", "name").populate("targetHostId", "name").sort({ at: -1 }).limit(100);
  res.json(events);
}));
app.patch("/api/admin/policy", auth, adminOnly, asyncRoute(async (req, res) => {
  const { policy } = req.body;
  if (!["best-fit", "first-fit"].includes(policy)) return res.status(400).json({ error: "Policy must be best-fit or first-fit." });
  await Host.updateMany({}, { placementPolicy: policy });
  res.json({ message: `Placement policy changed to ${policy}.`, policy });
}));
app.patch("/api/admin/hosts/:id/power", auth, adminOnly, asyncRoute(async (req, res) => {
  const host = await Host.findById(req.params.id);
  if (!host) return res.status(404).json({ error: "Host not found." });
  if (req.body.poweredOff) {
    const running = await VM.countDocuments({ hostId: host._id, status: "Running" });
    if (running) return res.status(409).json({ error: "Move or stop all running VMs before powering off this host." });
  }
  host.poweredOff = Boolean(req.body.poweredOff); await host.save();
  res.json({ message: `${host.name} ${host.poweredOff ? "powered off" : "powered on"}.` });
}));

app.use((err, req, res, next) => {
  console.error(err);
  if (err.name === "ValidationError") return res.status(400).json({ error: err.message });
  if (err.code === 11000) return res.status(409).json({ error: "That record already exists." });
  res.status(500).json({ error: "Server error. Check backend logs." });
});

export default app;

if (!process.env.VERCEL) {
  const port = process.env.PORT || 5001;
  connectToDatabase()
    .then(() => app.listen(port, () => console.log(`NimbusLab API running on port ${port}`)))
    .catch(err => {
      console.error("MongoDB connection failed:", err.message);
      process.exit(1);
    });
}
