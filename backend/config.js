export const CONFIG = {
  hostCount: 4,
  physicalCoresPerHost: 16,
  ramGbPerHost: 32,
  cpuOvercommit: 1.5,
  defaultPlacement: "best-fit",
  billing: {
    perVcpuHour: 3,
    perGbHour: 0.5
  },
  images: ["Ubuntu 24.04 LTS", "Ubuntu 22.04 LTS", "Debian 12", "Windows Server 2022"]
};
