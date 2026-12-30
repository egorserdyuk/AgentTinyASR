// Downloads the complete TinyASR model collection (all language packs and
// runtime companions) from Hugging Face, pinned to the revision audited for
// this plugin. Files are verified by SHA-256 (compressed blob) and size,
// gunzipped atomically, and recorded in models-catalog.json.
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";

export const HF_REPO = "TelegramMessenger/TinyASR";
// Pin to the revision containing the complete 38-pack collection under Apache-2.0.
export const HF_REVISION = "0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239";

const HF_TREE_URL = `https://huggingface.co/api/models/${HF_REPO}/tree/${HF_REVISION}/models?expand=true`;
const HF_MODEL_API = `https://huggingface.co/api/models/${HF_REPO}/revision/${HF_REVISION}`;
const HF_RESOLVE_BASE = `https://huggingface.co/${HF_REPO}/resolve/${HF_REVISION}/models/`;
const HF_LICENSE_URL = `https://huggingface.co/${HF_REPO}/resolve/${HF_REVISION}/LICENSE`;
const REQUIRED_LICENSE = "apache-2.0";
const CORE_SUFFIXES = ["silero_vad.onnx.gz", "tinylid.bin.gz", "tinypar.tpar.gz"];
const CATALOG_FILE = "models-catalog.json";
const MODEL_LICENSE_FILE = "TinyASR-LICENSE.txt";
const MODEL_ATTRIBUTION_FILE = "ATTRIBUTION.md";

const MODEL_ATTRIBUTION = `# TinyASR model attribution

Models in this directory were downloaded from \`${HF_REPO}\` at revision
\`${HF_REVISION}\` by bb-plugin-tinyasr.

TinyASR and its quantized models and checkpoints are licensed under the
Apache License, Version 2.0. See \`${MODEL_LICENSE_FILE}\` in this directory,
the plugin's root LICENSE / NOTICE, and https://github.com/dkaraush/tinyasr.

Models were trained primarily on YODAS v3 (ESPnet, CC BY 3.0), a corpus of
Creative Commons-licensed YouTube audio; see
https://huggingface.co/datasets/espnet/yodas3 for per-source attribution.
Voice activity detection uses Silero VAD
(https://github.com/snakers4/silero-vad, MIT License,
Copyright (c) 2020-present Silero Team).
The Uzbek model was trained in collaboration with kotib.ai (https://kotib.ai/).
`;

async function fetchWithRetry(url, options, attempts = 3) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetch(url, options);
      if (!response.ok) {
        const error = new Error(`HTTP ${response.status} for ${url}`);
        // 4xx responses other than 408/429 will not improve on retry.
        if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) {
          error.retryable = false;
        }
        throw error;
      }
      return response;
    } catch (error) {
      lastError = error;
      if (options?.signal?.aborted || error?.retryable === false || attempt === attempts) break;
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 1000 * attempt);
        options?.signal?.addEventListener("abort", () => { clearTimeout(timer); resolve(undefined); }, { once: true });
      });
    }
  }
  throw lastError;
}

// The pinned revision is after TinyASR's GPL-3.0 -> Apache-2.0 relicensing
// (Hugging Face commit 044d057f3a5b, 2026-12-29). Refuse to download from a
// revision whose metadata declares anything other than Apache-2.0.
async function assertModelLicense(signal) {
  const response = await fetchWithRetry(HF_MODEL_API, { signal, headers: { accept: "application/json" } });
  const metadata = await response.json();
  const license = metadata?.cardData?.license;
  if (typeof license !== "string" || license.toLowerCase() !== REQUIRED_LICENSE) {
    throw new Error(
      `Refusing to download ${HF_REPO}@${HF_REVISION}: expected license ${REQUIRED_LICENSE}, got ${JSON.stringify(license)}`,
    );
  }
}

/** Lists every downloadable model file for the pinned TinyASR revision. */
export async function listRemoteModels(signal) {
  const response = await fetchWithRetry(HF_TREE_URL, { signal, headers: { accept: "application/json" } });
  const entries = await response.json();
  if (!Array.isArray(entries)) throw new Error("Unexpected Hugging Face tree response");
  const files = [];
  for (const entry of entries) {
    if (entry?.type !== "file" || typeof entry.path !== "string") continue;
    const base = entry.path.split("/").pop();
    if (!base || !base.endsWith(".gz")) continue;
    const isLanguagePack = base.endsWith(".tzf.gz");
    const isCore = CORE_SUFFIXES.includes(base);
    if (!isLanguagePack && !isCore) continue;
    files.push({
      name: base.slice(0, -3), // target file name without .gz
      source: entry.path,
      kind: isLanguagePack ? "language-pack" : "core",
      size: Number(entry.size) || 0,
      sha256: entry.lfs?.oid ?? null,
      url: HF_RESOLVE_BASE + entry.path.split("/").slice(1).join("/"),
    });
  }
  files.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "core" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  if (!files.some((file) => file.kind === "language-pack")) {
    throw new Error("Hugging Face catalog has no language packs");
  }
  for (const required of ["silero_vad.onnx", "tinylid.bin"]) {
    if (!files.some((file) => file.name === required)) {
      throw new Error(`Hugging Face catalog is missing required file ${required}`);
    }
  }
  return files;
}

export async function readModelsCatalog(modelsDir) {
  try {
    const { readFile } = await import("node:fs/promises");
    const parsed = JSON.parse(await readFile(join(modelsDir, CATALOG_FILE), "utf8"));
    if (parsed && typeof parsed === "object" && parsed.files && typeof parsed.files === "object") return parsed;
  } catch {
    // Missing or unreadable catalog simply means nothing is verified yet.
  }
  return { repo: HF_REPO, revision: HF_REVISION, files: {} };
}

async function fileSize(path) {
  try {
    return (await stat(path)).size;
  } catch {
    return -1;
  }
}

function isUpToDate(remote, recorded, localSize) {
  if (!recorded || localSize <= 0) return false;
  if (remote.sha256 && recorded.gzSha256 !== remote.sha256) return false;
  if (recorded.gzSize !== remote.size) return false;
  return recorded.fileSize === localSize;
}

async function downloadOne(file, modelsDir, signal, onBytes) {
  const target = join(modelsDir, file.name);
  const gzTemp = join(modelsDir, `.${file.name}.${process.pid}.part.gz`);
  const rawTemp = join(modelsDir, `.${file.name}.${process.pid}.part`);
  try {
    const response = await fetchWithRetry(file.url, { signal });
    if (!response.body) throw new Error(`Empty response body for ${file.name}`);
    const gzHash = createHash("sha256");
    let gzBytes = 0;
    const tee = new Transform({
      transform(chunk, _encoding, callback) {
        gzHash.update(chunk);
        gzBytes += chunk.length;
        onBytes(chunk.length);
        callback(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body), tee, createWriteStream(gzTemp), { signal });
    const gzSha256 = gzHash.digest("hex");
    if (file.size > 0 && gzBytes !== file.size) {
      throw new Error(`${file.name}: size mismatch (expected ${file.size} bytes, received ${gzBytes})`);
    }
    if (file.sha256 && gzSha256 !== file.sha256) {
      throw new Error(`${file.name}: SHA-256 mismatch`);
    }

    const rawHash = createHash("sha256");
    let rawBytes = 0;
    const inspect = new Transform({
      transform(chunk, _encoding, callback) {
        rawHash.update(chunk);
        rawBytes += chunk.length;
        callback(null, chunk);
      },
    });
    await pipeline(
      createReadStream(gzTemp),
      createGunzip(),
      inspect,
      createWriteStream(rawTemp),
      { signal },
    );
    if (rawBytes === 0) throw new Error(`${file.name}: empty file after decompression`);
    await rename(rawTemp, target);
    return {
      source: file.source,
      file: file.name,
      kind: file.kind,
      gzSha256,
      gzSize: gzBytes,
      fileSha256: rawHash.digest("hex"),
      fileSize: rawBytes,
      downloadedAt: new Date().toISOString(),
    };
  } finally {
    await unlink(gzTemp).catch(() => {});
    await unlink(rawTemp).catch(() => {});
  }
}

// Apache-2.0 requires the license text to travel with the redistributed
// weights; write the upstream LICENSE and attribution next to the models on
// every fetch (including no-op runs).
async function writeModelNotices(modelsDir, signal) {
  const response = await fetchWithRetry(HF_LICENSE_URL, { signal });
  const licenseText = await response.text();
  if (!licenseText.includes("Apache License") || !licenseText.includes("Version 2.0")) {
    throw new Error("Unexpected TinyASR LICENSE from Hugging Face");
  }
  await writeFile(join(modelsDir, MODEL_LICENSE_FILE), licenseText.endsWith("\n") ? licenseText : `${licenseText}\n`);
  await writeFile(join(modelsDir, MODEL_ATTRIBUTION_FILE), MODEL_ATTRIBUTION);
}

/**
 * Ensures every model file is present and verified. Safe to re-run: verified
 * files are skipped unless `force` is set. Calls `onProgress` with a snapshot
 * of aggregate progress.
 */
export async function fetchAllModels(modelsDir, options = {}) {
  const { concurrency = 3, force = false, onProgress = () => {}, signal } = options;
  await mkdir(modelsDir, { recursive: true });
  const progress = {
    phase: "listing",
    done: 0,
    total: 0,
    bytesDone: 0,
    bytesTotal: 0,
    current: null,
  };
  onProgress({ ...progress });
  await assertModelLicense(signal);
  const remote = await listRemoteModels(signal);
  const catalog = await readModelsCatalog(modelsDir);
  if (catalog.revision !== HF_REVISION) {
    catalog.revision = HF_REVISION;
    catalog.repo = HF_REPO;
    catalog.files = {};
  }

  const pending = [];
  let skipped = 0;
  for (const file of remote) {
    const recorded = catalog.files[file.name];
    const size = await fileSize(join(modelsDir, file.name));
    if (!force && isUpToDate(file, recorded, size)) {
      skipped += 1;
      continue;
    }
    pending.push(file);
  }

  progress.phase = pending.length === 0 ? "done" : "downloading";
  progress.total = pending.length;
  progress.bytesTotal = pending.reduce((sum, file) => sum + (file.size || 0), 0);
  onProgress({ ...progress });

  if (pending.length === 0) {
    catalog.updatedAt = new Date().toISOString();
    await writeCatalog(modelsDir, catalog);
    await writeModelNotices(modelsDir, signal);
    return {
      downloaded: 0,
      skipped,
      total: remote.length,
      packs: remote.filter((file) => file.kind === "language-pack").length,
      revision: HF_REVISION,
    };
  }

  let next = 0;
  let done = 0;
  let bytesDone = 0;
  let lastEmit = 0;
  let catalogWrite = Promise.resolve();
  const emit = (forceEmit = false) => {
    const now = Date.now();
    if (!forceEmit && now - lastEmit < 150) return;
    lastEmit = now;
    progress.done = done;
    progress.bytesDone = bytesDone;
    onProgress({ ...progress });
  };
  const persist = () => {
    catalog.updatedAt = new Date().toISOString();
    catalogWrite = catalogWrite.then(() => writeCatalog(modelsDir, catalog));
    return catalogWrite;
  };

  async function worker() {
    while (true) {
      const index = next++;
      const file = pending[index];
      if (!file) return;
      progress.current = file.name;
      emit(true);
      const record = await downloadOne(file, modelsDir, signal, (count) => {
        bytesDone += count;
        emit(false);
      });
      catalog.files[file.name] = record;
      done += 1;
      await persist();
      emit(true);
    }
  }

  const workerCount = Math.max(1, Math.min(concurrency, pending.length));
  try {
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    await writeModelNotices(modelsDir, signal);
  } catch (error) {
    await catalogWrite.catch(() => {});
    progress.phase = "error";
    progress.error = error instanceof Error ? error.message : String(error);
    onProgress({ ...progress });
    throw error;
  }
  progress.phase = "done";
  progress.current = null;
  progress.done = done;
  progress.bytesDone = bytesTotalSafe(progress);
  onProgress({ ...progress });
  return {
    downloaded: done,
    skipped,
    total: remote.length,
    packs: remote.filter((file) => file.kind === "language-pack").length,
    revision: HF_REVISION,
  };
}

function bytesTotalSafe(progress) {
  return progress.bytesTotal;
}

async function writeCatalog(modelsDir, catalog) {
  const target = join(modelsDir, CATALOG_FILE);
  const temp = join(modelsDir, `.${CATALOG_FILE}.${process.pid}.tmp`);
  await writeFile(temp, JSON.stringify(catalog, null, 2));
  await rename(temp, target);
}

/** Lists which model files exist locally (language packs and companions). */
export async function listLocalModelFiles(modelsDir) {
  const { readdir } = await import("node:fs/promises");
  let entries = [];
  try {
    entries = await readdir(modelsDir, { withFileTypes: true });
  } catch {
    return { packs: [], core: [], totalBytes: 0 };
  }
  const packs = [];
  const core = [];
  let totalBytes = 0;
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith(".")) continue;
    if (entry.name.endsWith(".tzf") || entry.name === "silero_vad.onnx" || entry.name === "tinylid.bin" || entry.name === "tinypar.tpar") {
      const size = await fileSize(join(modelsDir, entry.name));
      if (size > 0) {
        totalBytes += size;
        if (entry.name.endsWith(".tzf")) packs.push(entry.name.slice(0, -4));
        else core.push(entry.name);
      }
    }
  }
  packs.sort();
  core.sort();
  return { packs, core, totalBytes };
}
