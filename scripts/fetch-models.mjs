#!/usr/bin/env node
// Downloads the full TinyASR model collection into a directory.
// Usage: node scripts/fetch-models.mjs [--models-dir DIR] [--force] [--concurrency N]
import { resolve } from "node:path";
import { fetchAllModels, HF_REPO, HF_REVISION } from "../lib/model-fetch.mjs";

function value(args, name) {
  const idx = args.indexOf(name);
  return idx >= 0 ? args[idx + 1] : undefined;
}

const args = process.argv.slice(2);
const modelsDir = resolve(
  value(args, "--models-dir") ?? process.env.BB_TINYASR_MODELS_DIR ?? ".models",
);
const force = args.includes("--force");
const concurrency = Number(value(args, "--concurrency") ?? 3);
let lastPrint = 0;

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

if (args.includes("--help") || args.includes("-h")) {
  console.log("Usage: node scripts/fetch-models.mjs [--models-dir DIR] [--force] [--concurrency N]");
  process.exit(0);
}

console.log(`TinyASR models from ${HF_REPO}@${HF_REVISION.slice(0, 12)} -> ${modelsDir}`);
try {
  const summary = await fetchAllModels(modelsDir, {
    force,
    concurrency: Number.isFinite(concurrency) && concurrency > 0 ? concurrency : 3,
    onProgress(progress) {
      const now = Date.now();
      if (progress.phase === "downloading" && now - lastPrint < 2000 && progress.done < progress.total) return;
      lastPrint = now;
      if (progress.phase === "listing") console.log("Listing available files on Hugging Face…");
      else if (progress.phase === "downloading") {
        const pct = progress.bytesTotal > 0 ? ((progress.bytesDone / progress.bytesTotal) * 100).toFixed(1) : "?";
        console.log(
          `[${progress.done}/${progress.total}] ${pct}% ${formatBytes(progress.bytesDone)}/${formatBytes(progress.bytesTotal)}` +
            (progress.current ? ` — ${progress.current}` : ""),
        );
      } else if (progress.phase === "done") console.log("All model files are present.");
      else if (progress.phase === "error") console.error(`Download failed: ${progress.error}`);
    },
  });
  console.log(
    `Done: ${summary.downloaded} downloaded, ${summary.skipped} already present, ${summary.packs} language packs (revision ${summary.revision.slice(0, 12)}).`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
