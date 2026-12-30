export const HF_REPO: string;
export const HF_REVISION: string;

export interface RemoteModelFile {
  name: string;
  source: string;
  kind: "language-pack" | "core";
  size: number;
  sha256: string | null;
  url: string;
}

export interface FetchProgress {
  phase: "listing" | "downloading" | "done" | "error";
  done: number;
  total: number;
  bytesDone: number;
  bytesTotal: number;
  current: string | null;
  error?: string;
}

export interface FetchSummary {
  downloaded: number;
  skipped: number;
  total: number;
  packs: number;
  revision: string;
}

export interface ModelsCatalog {
  repo?: string;
  revision?: string;
  updatedAt?: string;
  files: Record<string, Record<string, unknown>>;
}

export interface LocalModelFiles {
  packs: string[];
  core: string[];
  totalBytes: number;
}

export function listRemoteModels(signal?: AbortSignal): Promise<RemoteModelFile[]>;
export function readModelsCatalog(modelsDir: string): Promise<ModelsCatalog>;
export function fetchAllModels(
  modelsDir: string,
  options?: {
    concurrency?: number;
    force?: boolean;
    onProgress?: (progress: FetchProgress) => void;
    signal?: AbortSignal;
  },
): Promise<FetchSummary>;
export function listLocalModelFiles(modelsDir: string): Promise<LocalModelFiles>;
