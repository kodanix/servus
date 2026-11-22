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
