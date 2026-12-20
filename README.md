# NimbusLab — Mini IaaS Cloud Console

A student-built simulation of an Infrastructure-as-a-Service (IaaS) console for the Cloud Hackathon 2026, Problem 1.

## Stack
- Frontend: React + Vite
- Backend: Node.js + Express
- Database: MongoDB Atlas (persistent state)
- Authentication: JWT + bcrypt
- UI: plain CSS (responsive, no paid UI dependencies)

## Implemented
- Four simulated hosts with physical and virtual CPU capacity.
- CPU overcommit of 1.5 (24 vCPU/host); RAM is never overcommitted.
- Best-Fit placement by default; admin can switch to First-Fit.
- VM creation with name, tenant, vCPU, RAM and four OS images.
- VM states: Running, Stopped, Terminated.
- Stopped VMs release CPU/RAM but remain associated with their host.
- Restart attempts the original host first, then automatically places on another host; otherwise returns a reason.
- Live migration with capacity validation and an event log.
- Tenant isolation: tenant users see only their own VMs and bill; admins see all.
- Usage billing derived from RUNNING start/stop events: ₹3/vCPU-hour + ₹0.50/GB-hour RAM.
- Persistent MongoDB storage for users, hosts, VMs and event logs.
- REST API and `GET /health`.
- Admin host/policy controls and event log in the UI.

## 1. Requirements
- Node.js 18+
- MongoDB Atlas free cluster (or local MongoDB)
- Git

## 2. Configure backend
```bash
cd backend
cp .env.example .env
```
Edit `.env` and set:
- `MONGODB_URI` — your MongoDB connection string
- `JWT_SECRET` — a long random secret
- `PORT=5001`
- `FRONTEND_URL=http://localhost:5173`

Install and run:
```bash
npm install
npm run dev
```
The backend runs at `http://localhost:5001`.
Health check: `http://localhost:5001/health`

## 3. Configure frontend
In a second terminal:
```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```
Open `http://localhost:5173`.

## 4. First account / admin
Register the first account normally. To make an account an admin for local testing, set `ADMIN_EMAIL` in backend `.env` to that email before registering. Only that configured email is granted the admin role. Do not expose this setting publicly after setup.

## 5. Main API endpoints
- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `GET /api/hosts`
- `GET /api/vms`
- `POST /api/vms`
- `PATCH /api/vms/:id` with `{ "action": "start" | "stop" | "terminate" | "migrate", "targetHostId": "..." }`
- `GET /api/tenants/:id/bill`
- `PATCH /api/admin/policy`
- `GET /api/events`
- `GET /health`

All protected routes require `Authorization: Bearer <token>`.

## 6. System parameters
All parameters are in `backend/config.js`:
- 4 hosts
- 16 physical cores and 32 GB RAM per host
- CPU overcommit 1.5
- Best-Fit default
- ₹3 per vCPU-hour and ₹0.50 per GB-hour RAM

## 7. Deploy (free tiers only)
1. Create a MongoDB Atlas M0 cluster. Add a database user and allow your deployment provider's network access as required.
2. Deploy `backend` as a Node web service on Render. Set environment variables from `.env.example`. Set the start command to `npm start`.
3. Deploy `frontend` on Vercel. Set `VITE_API_URL` to your deployed backend URL (no trailing slash).
4. Update backend `FRONTEND_URL` to your deployed frontend URL and redeploy before the deadline.
5. Verify `/health`, register an admin and tenant account, and test both roles.
6. Keep the app live for seven days after the deadline. Do not redeploy after the deadline.

Free-tier availability and limits can change. Follow the hackathon's zero-cost rule: never enter a payment card or start a paid plan.

## Important notes
- This is a simulation: no real virtual machines are provisioned.
- Never commit `.env` files. Only commit `.env.example`.
- The README and code must be understood and customized by the student. The hackathon requires individual work and a viva; declare AI assistance as required.
