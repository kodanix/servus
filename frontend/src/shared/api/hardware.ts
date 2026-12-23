export type LiveHardware = {
  timestamp: number;
  cpu_percent: number;
  ram_total: number;
  ram_used: number;
  ram_available: number;
  process_ram: number;
  disk_total: number;
  disk_free: number;
  app?: {
    scope: "backend" | "desktop";
    cpu_percent: number | null;
    ram_bytes: number | null;
    gpu_memory_bytes: number | null;
    read_bytes_per_second: number | null;
    write_bytes_per_second: number | null;
    process_count: number;
    partial: boolean;
  };
  gpu: {
    name: string;
    total_bytes: number;
    used_bytes: number;
    percent: number | null;
    backend: string;
  };
};

/** How full something is, from 0 to 100. */
export const share = (used?: number | null, total?: number) =>
  used != null && total
    ? Math.min(100, Math.max(0, (used / total) * 100))
    : null;

/** Old readings are not shown as if they were current. */
export const isLive = (data: LiveHardware | null): data is LiveHardware =>
  !!data && Date.now() / 1000 - data.timestamp < 15;
