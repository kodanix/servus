export type DocumentRecord = {
  id: string;
  project_id: string;
  name: string;
  path: string;
  size_bytes: number;
  sha256: string;
  status: "queued" | "indexing" | "ready" | "failed";
  updated_at: string;
  warnings: string[];
  error?: string | null;
  chunk_count: number;
  job?: { id: string; status: string; progress?: number; message?: string };
};

export type DocumentExcerpt = {
  citation: string;
  document_id: string;
  name?: string;
  locator: string;
  text: string;
  source_url?: string;
};

export type DocumentPreview = DocumentRecord & {
  chunks: DocumentExcerpt[];
  tables: {
    name: string;
    rows: string[][];
    row_count: number;
    column_count: number;
    preview_truncated: boolean;
  }[];
  source_url: string;
};

export type DocumentAsk = (documentIds: string[], question?: string) => void;
