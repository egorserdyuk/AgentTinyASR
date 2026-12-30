// bb-plugin-tinyasr — local speech recognition for bb's composer microphone.
//
// The server registers a bb voice AI service (`tinyasr`) and runs a native
// Rust binary built from the vendored TinyASR sources (Apache-2.0) on the
// machine where bb runs. Audio never leaves that machine.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, mkdir, rm, writeFile } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PluginCliError,
  cliCommand,
  defineCli,
  defineRpcContract,
  type BbPluginApi,
} from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  fetchAllModels,
  listLocalModelFiles,
  type FetchProgress,
  type FetchSummary,
} from "./lib/model-fetch.mjs";
import { LANGUAGE_CODES, LANGUAGE_LABELS, LANGUAGE_OPTIONS, PACKS } from "./languages";

// ---------------------------------------------------------------------------
// Shared contract

const statusSchema = z.object({
  ready: z.boolean(),
  message: z.string().nullable(),
  binary: z.object({ found: z.boolean(), path: z.string().nullable() }),
  models: z.object({
    dir: z.string(),
    packsInstalled: z.number().int(),
    languagesInstalled: z.number().int(),
    totalPacks: z.number().int(),
    totalLanguages: z.number().int(),
    core: z.object({ vad: z.boolean(), lid: z.boolean(), para: z.boolean() }),
    totalBytes: z.number(),
  }),
  settings: z.object({
    language: z.string(),
    threads: z.number().int(),
    beam: z.number().int(),
  }),
  download: z.object({
    active: z.boolean(),
    phase: z.string().nullable(),
    done: z.number().int(),
    total: z.number().int(),
    bytesDone: z.number(),
    bytesTotal: z.number(),
    current: z.string().nullable(),
    error: z.string().nullable(),
  }),
});

export const rpcContract = defineRpcContract({
  status: { input: z.null(), output: statusSchema },
  languages: {
    input: z.null(),
    output: z.object({
      packs: z.array(
        z.object({
          name: z.string(),
          languages: z.array(z.string()),
          installed: z.boolean(),
        }),
      ),
      languages: z.array(
        z.object({
          code: z.string(),
          label: z.string(),
          packs: z.array(z.string()),
          installed: z.boolean(),
        }),
      ),
      installedPacks: z.number().int(),
      installedLanguages: z.number().int(),
      totalPacks: z.number().int(),
      totalLanguages: z.number().int(),
    }),
  },
  models_fetch: {
    input: z.object({ force: z.boolean().optional() }),
    output: statusSchema,
  },
  setup: {
    input: z.null(),
    output: statusSchema,
  },
});

export type TinyAsrStatus = z.infer<typeof statusSchema>;
type Status = TinyAsrStatus;

interface NativeTranscript {
  text: string;
  language: string;
  requestedLanguage: string;
  languageProbability: number | null;
  pack: string;
  durationSeconds: number;
  elapsedMs: number;
  loadMs: number;
  decodeMs: number;
  realtimeFactor: number;
  words: Array<{ text: string; start: number; end: number; join: boolean }>;
}

// ---------------------------------------------------------------------------
// Process helpers

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = basename(MODULE_DIR) === "dist" ? dirname(MODULE_DIR) : MODULE_DIR;
const EXE = process.platform === "win32" ? ".exe" : "";

function nativeCandidates(): string[] {
  const candidates: string[] = [];
  if (process.env.BB_TINYASR_NATIVE) candidates.push(process.env.BB_TINYASR_NATIVE);
  candidates.push(join(PLUGIN_ROOT, "native", "target", "release", `tinyasr-native${EXE}`));
  candidates.push(join(PLUGIN_ROOT, "native", "bin", `tinyasr-native${EXE}`));
  candidates.push(join(PLUGIN_ROOT, "native", "target", "debug", `tinyasr-native${EXE}`));
  return candidates;
}

async function findNativeBinary(): Promise<string | null> {
  for (const candidate of nativeCandidates()) {
    try {
      await access(candidate, process.platform === "win32" ? fsConstants.F_OK : fsConstants.X_OK);
      return candidate;
    } catch {
      // try the next location
    }
  }
  return null;
}

interface RunOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  cwd?: string;
  maxOutputBytes?: number;
}

async function runProcess(command: string, args: string[], options: RunOptions = {}): Promise<{ stdout: string; stderr: string }> {
  const { signal, timeoutMs = 180_000, cwd, maxOutputBytes = 16 * 1024 * 1024 } = options;
  if (signal?.aborted) throw new Error("Operation aborted");
  return await new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let aborted = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    const onAbort = () => {
      aborted = true;
      child.kill("SIGKILL");
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    child.stdout.on("data", (chunk: Buffer) => {
      if (stdout.length < maxOutputBytes) stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < maxOutputBytes) stderr += chunk.toString("utf8");
    });
    child.on("error", (error) => {
      cleanup();
      reject(new Error(`Cannot run ${command}: ${error.message}`));
    });
    child.on("close", (code) => {
      cleanup();
      if (aborted) reject(new Error("Operation aborted"));
      else if (timedOut) reject(new Error(`${basename(command)} timed out after ${Math.round(timeoutMs / 1000)}s`));
      else if (code !== 0) reject(new Error(stderr.trim() || `${basename(command)} exited with code ${code}`));
      else resolve({ stdout, stderr });
    });
  });
}

function extensionForAudio(file: { name?: string; type?: string }): string {
  const name = file.name ?? "";
  const nameExt = /\.[a-z0-9]{1,8}$/i.exec(name)?.[0];
  if (nameExt) return nameExt.toLowerCase();
  const type = (file.type ?? "").toLowerCase();
  if (type.includes("webm")) return ".webm";
  if (type.includes("ogg")) return ".ogg";
  if (type.includes("wav")) return ".wav";
  if (type.includes("mpeg") || type.includes("mp3")) return ".mp3";
  if (type.includes("mp4") || type.includes("m4a")) return ".m4a";
  if (type.includes("flac")) return ".flac";
  return ".audio";
}

// ---------------------------------------------------------------------------
// Plugin

export default async function plugin(bb: BbPluginApi) {
  bb.log.info(`loaded (plugin root: ${PLUGIN_ROOT})`);

  const settings = bb.settings.define({
    language: {
      type: "select",
      label: "Recognition language",
      options: LANGUAGE_OPTIONS,
      experimental_optionLabels: LANGUAGE_LABELS,
      default: "auto",
    },
    threads: {
      type: "number",
      label: "Inference threads",
      experimental_schema: z.number().int().min(1).max(32),
      default: 4,
    },
    beam: {
      type: "number",
      label: "Beam width (1 = fastest)",
      experimental_schema: z.number().int().min(1).max(8),
      default: 4,
    },
  });

  async function filesDir(): Promise<string> {
    return await bb.storage.experimental_directory();
  }

  async function modelsDir(): Promise<string> {
    if (process.env.BB_TINYASR_MODELS_DIR) return process.env.BB_TINYASR_MODELS_DIR;
    return join(await filesDir(), "models");
  }

  // --- model catalog -------------------------------------------------------

  async function installedCatalog() {
    const dir = await modelsDir();
    const local = await listLocalModelFiles(dir);
    const installedSet = new Set(local.packs);
    const packs = PACKS.map((pack) => ({
      name: pack.name,
      languages: pack.languages,
      installed: installedSet.has(pack.name),
    }));
    const languagePacks = new Map<string, string[]>();
    for (const pack of PACKS) {
      for (const code of pack.languages) {
        const key = code.toLowerCase();
        const list = languagePacks.get(key) ?? [];
        if (!list.includes(pack.name)) list.push(pack.name);
        languagePacks.set(key, list);
      }
    }
    const languages = LANGUAGE_CODES.map((code) => {
      const packsForCode = languagePacks.get(code.toLowerCase()) ?? [];
      return {
        code,
        label: LANGUAGE_LABELS[code] ?? code,
        packs: packsForCode,
        installed: packsForCode.some((name) => installedSet.has(name)),
      };
    });
    return {
      dir,
      local,
      packs,
      languages,
      installedPacks: packs.filter((pack) => pack.installed).length,
      installedLanguages: languages.filter((language) => language.installed).length,
      totalPacks: packs.length,
      totalLanguages: languages.length,
    };
  }

  // --- download state ------------------------------------------------------

  type DownloadState = {
    active: boolean;
    progress: FetchProgress | null;
    error: string | null;
  };
  let downloadState: DownloadState = { active: false, progress: null, error: null };
  let downloadPromise: Promise<FetchSummary> | null = null;
  let downloadController: AbortController | null = null;

  function publicDownload() {
    const progress = downloadState.progress;
    return {
      active: downloadState.active,
      phase: progress?.phase ?? null,
      done: progress?.done ?? 0,
      total: progress?.total ?? 0,
      bytesDone: progress?.bytesDone ?? 0,
      bytesTotal: progress?.bytesTotal ?? 0,
      current: progress?.current ?? null,
      error: downloadState.error,
    };
  }

  function notifyState() {
    bb.realtime.publish("state", { at: Date.now() });
  }

  async function runDownload(options: { force?: boolean } = {}): Promise<FetchSummary> {
    if (!downloadPromise) {
      const dir = await modelsDir();
      const controller = new AbortController();
      downloadController = controller;
      downloadState = {
        active: true,
        progress: { phase: "listing", done: 0, total: 0, bytesDone: 0, bytesTotal: 0, current: null },
        error: null,
      };
      notifyState();
      downloadPromise = fetchAllModels(dir, {
        force: options.force === true,
        concurrency: 4,
        signal: controller.signal,
        onProgress: (progress) => {
          downloadState = { ...downloadState, progress: { ...progress } };
          notifyState();
        },
      })
        .then((summary) => {
          downloadState = {
            active: false,
            progress: { phase: "done", done: summary.downloaded, total: summary.total, bytesDone: 0, bytesTotal: 0, current: null },
            error: null,
          };
          notifyState();
          return summary;
        })
        .catch((error) => {
          downloadState = {
            ...downloadState,
            active: false,
            error: error instanceof Error ? error.message : String(error),
          };
          notifyState();
          throw error;
        })
        .finally(() => {
          downloadPromise = null;
          downloadController = null;
        });
      downloadPromise.catch(() => {});
    }
    return await downloadPromise;
  }

  // --- status --------------------------------------------------------------

  async function getStatus(): Promise<Status> {
    const [binaryPath, catalog, cfg] = await Promise.all([
      findNativeBinary(),
      installedCatalog(),
      settings.get(),
    ]);
    const coreVad = catalog.local.core.includes("silero_vad.onnx");
    const coreLid = catalog.local.core.includes("tinylid.bin");
    const corePara = catalog.local.core.includes("tinypar.tpar");

    let ready = true;
    let message: string | null = null;
    if (!binaryPath) {
      ready = false;
      message =
        "Native Rust binary is not built. Run `npm run setup` in the plugin directory (or `bb tinyasr setup`).";
    } else if (!coreVad || !coreLid) {
      ready = false;
      message = "TinyASR models are not installed. Run `bb tinyasr models fetch` or use Download all models.";
    } else if (catalog.installedPacks === 0) {
      ready = false;
      message = "No language packs are installed yet. Run `bb tinyasr models fetch`.";
    } else if (cfg.language !== "auto") {
      const found = catalog.languages.find((language) => language.code.toLowerCase() === cfg.language.toLowerCase());
      if (!found || !found.installed) {
        ready = false;
        message = `Language "${cfg.language}" is selected in settings, but its model pack is not installed. Run \`bb tinyasr models fetch\` or pick another language.`;
      }
    }
    if (ready && downloadState.active) {
      message = null;
    }

    return {
      ready,
      message,
      binary: { found: binaryPath !== null, path: binaryPath },
      models: {
        dir: catalog.dir,
        packsInstalled: catalog.installedPacks,
        languagesInstalled: catalog.installedLanguages,
        totalPacks: catalog.totalPacks,
        totalLanguages: catalog.totalLanguages,
        core: { vad: coreVad, lid: coreLid, para: corePara },
        totalBytes: catalog.local.totalBytes,
      },
      settings: {
        language: cfg.language,
        threads: cfg.threads,
        beam: cfg.beam,
      },
      download: publicDownload(),
    };
  }

  // --- native transcription ------------------------------------------------

  async function requireNativeBinary(): Promise<string> {
    const binary = await findNativeBinary();
    if (!binary) {
      throw new Error(
        "TinyASR native binary is missing. Run `npm run setup` or `bb tinyasr setup` in the plugin directory.",
      );
    }
    return binary;
  }

  async function transcribeFile(
    inputPath: string,
    options: { language?: string; hint?: string | null; signal?: AbortSignal } = {},
  ): Promise<NativeTranscript> {
    const binary = await requireNativeBinary();
    const dir = await modelsDir();
    const cfg = await settings.get();
    const language = options.language ?? cfg.language ?? "auto";
    const args = [
      "transcribe",
      "--input", inputPath,
      "--models-dir", dir,
      "--language", language,
      "--threads", String(cfg.threads ?? 4),
      "--beam", String(cfg.beam ?? 4),
      "--json",
    ];
    const hint = options.hint?.trim();
    if (hint && !hint.startsWith("--")) args.push("--hint", hint.slice(0, 4000));
    const { stdout } = await runProcess(binary, args, {
      signal: options.signal,
      timeoutMs: 120_000,
    });
    try {
      return JSON.parse(stdout) as NativeTranscript;
    } catch {
      throw new Error(`Unexpected output from TinyASR binary: ${stdout.slice(0, 300)}`);
    }
  }

  async function transcribeAudioFile(audio: File, options: { hint?: string | null; signal?: AbortSignal }) {
    if (options.signal?.aborted) throw new Error("Operation aborted");
    const buffer = Buffer.from(await audio.arrayBuffer());
    if (buffer.length === 0) throw new Error("The recording is empty.");
    if (buffer.length > 30 * 1024 * 1024) {
      throw new Error("The recording is larger than 30 MB.");
    }
    const tempDir = join(await filesDir(), "tmp");
    await mkdir(tempDir, { recursive: true });
    const tempFile = join(tempDir, `${randomUUID()}${extensionForAudio(audio)}`);
    await writeFile(tempFile, buffer);
    try {
      const result = await transcribeFile(tempFile, {
        hint: options.hint,
        signal: options.signal,
      });
      if (!result.text.trim()) throw new Error("No speech was recognized.");
      return result;
    } finally {
      await rm(tempFile, { force: true }).catch(() => {});
    }
  }

  // --- AI service ----------------------------------------------------------

  bb.experimental_aiServices.register({
    id: "tinyasr",
    displayName: "TinyASR (local)",
    status: async () => {
      const status = await getStatus();
      return status.ready ? { ready: true } : { ready: false, message: status.message ?? "TinyASR is not ready." };
    },
    transcribe: async (audio, { signal, hint }) => {
      const result = await transcribeAudioFile(audio, { signal, hint });
      bb.log.info(
        `transcribed ${result.durationSeconds.toFixed(1)}s of ${result.language} audio in ${Math.round(result.elapsedMs)}ms (pack ${result.pack})`,
      );
      return result.text;
    },
  });

  // --- RPC for the page ----------------------------------------------------

  bb.rpc.register(rpcContract, {
    status: async () => await getStatus(),
    languages: async () => {
      const catalog = await installedCatalog();
      return {
        packs: catalog.packs,
        languages: catalog.languages,
        installedPacks: catalog.installedPacks,
        installedLanguages: catalog.installedLanguages,
        totalPacks: catalog.totalPacks,
        totalLanguages: catalog.totalLanguages,
      };
    },
    models_fetch: async ({ force }) => {
      runDownload({ force: force === true }).catch((error) => {
        bb.log.error(`model download failed: ${error instanceof Error ? error.message : String(error)}`);
      });
      return await getStatus();
    },
    setup: async () => {
      if (!(await findNativeBinary())) {
        await buildNative();
      }
      runDownload({}).catch((error) => {
        bb.log.error(`model download failed: ${error instanceof Error ? error.message : String(error)}`);
      });
      return await getStatus();
    },
  });

  // --- setup helpers -------------------------------------------------------

  async function buildNative(): Promise<void> {
    let cargo = "cargo";
    try {
      await runProcess(cargo, ["--version"], { timeoutMs: 10_000 });
    } catch {
      throw new Error(
        "Rust toolchain (cargo) was not found on PATH. Install Rust from https://rustup.rs and retry `bb tinyasr setup`.",
      );
    }
    const manifest = join(PLUGIN_ROOT, "native", "Cargo.toml");
    bb.log.info(`building native binary from ${manifest}`);
    const result = await runProcess(cargo, ["build", "--release", "--manifest-path", manifest], {
      cwd: PLUGIN_ROOT,
      timeoutMs: 20 * 60_000,
    });
    if (result.stderr.trim()) bb.log.info(result.stderr.trim().split("\n").slice(-3).join("\n"));
    if (!(await findNativeBinary())) {
      // On managed installs the plugin root may be read-only; pay attention to that case if it ever arises.
      throw new Error("cargo finished but the tinyasr-native binary was not found");
    }
  }

  // --- CLI -----------------------------------------------------------------

  bb.cli.register(
    defineCli({
      name: "tinyasr",
      summary: "Local TinyASR speech recognition (models, languages, transcription)",
      description:
        `Runs TinyASR in Rust on the machine where bb is installed. Voice input in the composer uses the registered \`tinyasr\` AI service once selected with \`bb settings ai-services set voice tinyasr --plugin ${bb.pluginId}\`.`,
      commands: {
        status: cliCommand({
          summary: "Show TinyASR readiness, models, and settings",
          options: { json: { type: "boolean", description: "Emit JSON" } },
          async run({ options }) {
            const status = await getStatus();
            if (options.json) return { exitCode: 0, stdout: JSON.stringify(status, null, 2) };
            const gb = status.models.totalBytes / 1024 ** 3;
            const lines = [
              `TinyASR: ${status.ready ? "ready" : "not ready"}${status.message ? ` — ${status.message}` : ""}`,
              `Binary: ${status.binary.path ?? "not built"}`,
              `Models: ${status.models.packsInstalled}/${status.models.totalPacks} packs, ${status.models.languagesInstalled}/${status.models.totalLanguages} languages (${gb.toFixed(2)} GiB) in ${status.models.dir}`,
              `Settings: language=${status.settings.language}, threads=${status.settings.threads}, beam=${status.settings.beam}`,
            ];
            return { exitCode: 0, stdout: lines.join("\n") };
          },
        }),
        languages: cliCommand({
          summary: "List TinyASR language packs and their installation state",
          options: {
            all: { type: "boolean", description: "Include languages whose packs are not installed" },
            json: { type: "boolean", description: "Emit JSON" },
          },
          async run({ options }) {
            const catalog = await installedCatalog();
            const packs = options.all ? catalog.packs : catalog.packs.filter((pack) => pack.installed);
            const languages = options.all ? catalog.languages : catalog.languages.filter((language) => language.installed);
            if (options.json) {
              return {
                exitCode: 0,
                stdout: JSON.stringify(
                  {
                    installedPacks: catalog.installedPacks,
                    installedLanguages: catalog.installedLanguages,
                    totalPacks: catalog.totalPacks,
                    totalLanguages: catalog.totalLanguages,
                    packs,
                    languages,
                  },
                  null,
                  2,
                ),
              };
            }
            if (packs.length === 0) {
              return {
                exitCode: 0,
                stdout: "No language packs installed. Run `bb tinyasr models fetch`.",
              };
            }
            const lines = [
              `${catalog.installedPacks}/${catalog.totalPacks} packs, ${catalog.installedLanguages}/${catalog.totalLanguages} languages installed`,
              ...packs.map((pack) => `${pack.installed ? "[x]" : "[ ]"} ${pack.name}: ${pack.languages.join(", ")}`),
            ];
            return { exitCode: 0, stdout: lines.join("\n") };
          },
        }),
        "models fetch": cliCommand({
          summary: "Download all TinyASR language packs from Hugging Face and verify them",
          description:
            "Fetches every available .tzf language pack plus Silero VAD, tinylid and tinypar for the pinned Apache-2.0 revision. Existing verified files are skipped.",
          options: {
            force: { type: "boolean", description: "Re-download every file" },
            json: { type: "boolean", description: "Emit JSON" },
          },
          async run({ options }) {
            try {
              const summary = await runDownload({ force: options.force === true });
              if (options.json) return { exitCode: 0, stdout: JSON.stringify(summary, null, 2) };
              return {
                exitCode: 0,
                stdout: `Models ready: ${summary.downloaded} downloaded, ${summary.skipped} already present, ${summary.packs} language packs (revision ${summary.revision.slice(0, 12)}).`,
              };
            } catch (error) {
              throw new PluginCliError(error instanceof Error ? error.message : String(error), {
                code: "models_fetch_failed",
                hint: "Check network access to huggingface.co and rerun `bb tinyasr models fetch`.",
              });
            }
          },
        }),
        transcribe: cliCommand({
          summary: "Transcribe an audio file with TinyASR on this machine",
          positionals: [{ name: "file", description: "Audio file path (WAV, WebM, OGG, MP3, M4A…)", required: true }],
          options: {
            language: {
              type: "string",
              default: "auto",
              description: "Language code (en, ru, …) or auto for tinylid detection",
            },
            hint: { type: "string", description: "Optional vocabulary hint for biasing" },
            json: { type: "boolean", description: "Emit JSON with language, timings and words" },
          },
          async run({ options, positionals }) {
            try {
              await access(positionals.file, fsConstants.R_OK);
            } catch {
              throw new PluginCliError(`File not found: ${positionals.file}`, { code: "file_not_found" });
            }
            try {
              const result = await transcribeFile(positionals.file, {
                language: options.language,
                hint: options.hint ?? null,
              });
              if (options.json) return { exitCode: 0, stdout: JSON.stringify(result, null, 2) };
              return { exitCode: 0, stdout: result.text };
            } catch (error) {
              throw new PluginCliError(error instanceof Error ? error.message : String(error), {
                code: "transcription_failed",
                hint: "Run `bb tinyasr status` to check the binary, models, and selected language.",
              });
            }
          },
        }),
        setup: cliCommand({
          summary: "Build the Rust binary (if needed) and download all language packs",
          options: { json: { type: "boolean", description: "Emit JSON" } },
          async run({ options }) {
            if (!(await findNativeBinary())) await buildNative();
            const summary = await runDownload({});
            if (options.json) {
              return { exitCode: 0, stdout: JSON.stringify({ ...summary, status: await getStatus() }, null, 2) };
            }
            return {
              exitCode: 0,
              stdout: `TinyASR setup complete: ${summary.packs} language packs ready. Select the voice service with \`bb settings ai-services set voice tinyasr --plugin ${bb.pluginId}\`.`,
            };
          },
        }),
      },
    }),
  );

  // --- cleanup -------------------------------------------------------------

  bb.onDispose(() => {
    downloadController?.abort();
  });
}
