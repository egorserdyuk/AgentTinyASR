// bb-plugin-tinyasr — frontend page: setup status, model download, voice
// service selection, and the language collection.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  definePluginApp,
  experimental_Icon as Icon,
  experimental_usePluginId,
  useRealtime,
  useRpc,
  useSdk,
} from "@get-bb/plugin-sdk/app";
import type { rpcContract, TinyAsrStatus } from "./server";

type LanguagesResult = {
  packs: Array<{ name: string; languages: string[]; installed: boolean }>;
  languages: Array<{ code: string; label: string; packs: string[]; installed: boolean }>;
  installedPacks: number;
  installedLanguages: number;
  totalPacks: number;
  totalLanguages: number;
};

type AiServices = Awaited<ReturnType<ReturnType<typeof useSdk>["system"]["aiServices"]>>;

function shortPath(path: string): string {
  return path
    .replace(/^\/Users\/[^/]+\//, "~/")
    .replace(/^\/home\/[^/]+\//, "~/")
    .replace(/^[A-Za-z]:\\Users\\[^\\]+\\/, "~\\");
}

function formatBytes(bytes: number): string {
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

function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

function StatusPill({ ready }: { ready: boolean }) {
  return (
    <span
      className={
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium " +
        (ready
          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
          : "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400")
      }
    >
      <span className={"size-1.5 rounded-full " + (ready ? "bg-emerald-500" : "bg-amber-500")} />
      {ready ? "Ready" : "Setup needed"}
    </span>
  );
}

function CheckRow({ ok, label, value }: { ok: boolean; label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 text-sm">
      <span className="flex items-center gap-2">
        <Icon name={ok ? "CircleCheck" : "CircleAlert"} className={"size-4 " + (ok ? "text-emerald-500" : "text-amber-500")} />
        <span>{label}</span>
      </span>
      <span className="min-w-0 break-all text-right text-xs text-muted-foreground">{value}</span>
    </div>
  );
}

function TinyAsrPage() {
  const rpc = useRpc<typeof rpcContract>();
  const sdk = useSdk();
  const pluginId = experimental_usePluginId();
  const [status, setStatus] = useState<TinyAsrStatus | null>(null);
  const [languages, setLanguages] = useState<LanguagesResult | null>(null);
  const [ai, setAi] = useState<AiServices | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const report = useCallback((cause: unknown) => setError(errorText(cause)), []);

  const refreshAi = useCallback(() => {
    sdk.system.aiServices().then(setAi, report);
  }, [sdk, report]);

  const refreshAll = useCallback(() => {
    rpc.call("status").then(setStatus, report);
    rpc.call("languages").then(setLanguages, report);
  }, [rpc, report]);

  useEffect(() => {
    refreshAll();
    refreshAi();
    return () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    };
  }, [refreshAll, refreshAi]);

  useRealtime("state", () => {
    if (refreshTimer.current) return;
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null;
      refreshAll();
      refreshAi();
    }, 400);
  });

  const startDownload = async (force = false) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const next = await rpc.call("models_fetch", { force });
      setStatus(next);
    } catch (cause) {
      report(cause);
    } finally {
      setBusy(false);
    }
  };

  const selectVoiceService = async () => {
    if (selecting) return;
    setSelecting(true);
    setError(null);
    try {
      const next = await sdk.system.setAiServiceSelection({
        task: "voice",
        selection: { mode: "service", pluginId, serviceId: "tinyasr" },
      });
      setAi(next);
    } catch (cause) {
      report(cause);
    } finally {
      setSelecting(false);
    }
  };

  const voiceSelection = ai?.selections.voice;
  const selectedTinyAsr =
    voiceSelection?.mode === "service" &&
    voiceSelection.pluginId === pluginId &&
    voiceSelection.serviceId === "tinyasr";
  const automaticMode = voiceSelection?.mode === "automatic";
  const download = status?.download;
  const downloadPercent =
    download && download.bytesTotal > 0 ? Math.min(100, (download.bytesDone / download.bytesTotal) * 100) : 0;
  const allInstalled =
    status !== null && status.models.packsInstalled >= status.models.totalPacks && status.models.totalPacks > 0;
  const installedLanguages = languages?.languages.filter((language) => language.installed) ?? [];

  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto box-border w-full max-w-3xl px-4 pb-10 pt-3 md:px-5 md:pt-4">
        <header className="flex flex-wrap items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-card">
            <Icon name="Mic" className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
              TinyASR Local
              {status ? <StatusPill ready={status.ready} /> : null}
            </h1>
            <p className="text-sm text-muted-foreground">
              Offline speech-to-text in Rust on this BB machine. No audio leaves the machine.
            </p>
          </div>
        </header>

        {error ? (
          <div role="alert" className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        ) : null}
        {status?.message ? (
          <div role="status" className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300">
            {status.message}
          </div>
        ) : null}

        <section className="mt-4 rounded-lg border border-border bg-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Composer microphone</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Click the microphone in any BB composer to record. BB sends the recording to this plugin, which transcribes it locally.
              </p>
            </div>
            {selectedTinyAsr ? (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                <Icon name="CircleCheck" className="size-3.5" />
                Selected for voice input
              </span>
            ) : (
              <button
                type="button"
                onClick={selectVoiceService}
                disabled={selecting || !status?.ready}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-foreground px-3 text-xs font-medium text-background transition-colors hover:bg-foreground/90 disabled:pointer-events-none disabled:opacity-50"
              >
                <Icon name="Mic" className="size-3.5" />
                {selecting ? "Selecting…" : "Use TinyASR for voice input"}
              </button>
            )}
          </div>
          {!selectedTinyAsr && automaticMode ? (
            <p className="mt-2 text-xs text-muted-foreground">
              Voice input is currently on Automatic. Pick TinyASR here, or run{" "}
              <code className="rounded bg-muted px-1 py-0.5">bb settings ai-services set voice tinyasr --plugin {pluginId}</code>.
            </p>
          ) : null}
          {!selectedTinyAsr && voiceSelection?.mode === "off" ? (
            <p className="mt-2 text-xs text-muted-foreground">Voice input is turned off in Settings → AI services.</p>
          ) : null}
        </section>

        <section className="mt-4 rounded-lg border border-border bg-card p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Local engine and models</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                All {status?.models.totalPacks ?? "…"} TinyASR language packs ({(status?.models.totalLanguages ?? "…")} languages) run on the Rust TinyASR library.
              </p>
            </div>
            <button
              type="button"
              onClick={() => startDownload(false)}
              disabled={busy || download?.active || allInstalled}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-input bg-transparent px-3 text-xs font-medium transition-colors hover:bg-state-hover disabled:pointer-events-none disabled:opacity-50"
            >
              <Icon name="Download" className="size-3.5" />
              {download?.active ? "Downloading…" : allInstalled ? "All packs installed" : "Download all models"}
            </button>
          </div>

          <div className="mt-3 divide-y divide-border">
            <CheckRow
              ok={status?.binary.found === true}
              label="Rust inference binary"
              value={status?.binary.path ? shortPath(status.binary.path) : "not built — run npm run setup"}
            />
            <CheckRow
              ok={(status?.models.packsInstalled ?? 0) > 0}
              label="Language packs"
              value={
                status
                  ? `${status.models.packsInstalled}/${status.models.totalPacks} packs · ${status.models.languagesInstalled}/${status.models.totalLanguages} languages · ${formatBytes(status.models.totalBytes)}`
                  : "loading…"
              }
            />
            <CheckRow
              ok={status?.models.core.vad === true && status?.models.core.lid === true}
              label="Runtime companions"
              value={
                status
                  ? `Silero VAD ${status.models.core.vad ? "✓" : "✗"} · tinylid ${status.models.core.lid ? "✓" : "✗"} · tinypar ${status.models.core.para ? "✓" : "✗"}`
                  : "loading…"
              }
            />
          </div>

          {download && (download.active || download.error) ? (
            <div className="mt-3">
              <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                <span className="min-w-0 truncate">
                  {download.active
                    ? `${download.phase === "listing" ? "Listing models…" : `${download.done}/${download.total} files`}${download.current ? ` · ${download.current}` : ""}`
                    : "Download failed"}
                </span>
                <span className="shrink-0 tabular-nums">
                  {download.active && download.bytesTotal > 0
                    ? `${formatBytes(download.bytesDone)} / ${formatBytes(download.bytesTotal)}`
                    : ""}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-foreground transition-[width] duration-200"
                  style={{ width: `${download.active && download.phase !== "listing" ? Math.max(2, downloadPercent) : 4}%` }}
                />
              </div>
            </div>
          ) : null}

          <p className="mt-3 text-xs text-muted-foreground">
            Models directory: <code className="break-all rounded bg-muted px-1 py-0.5">{status?.models.dir ? shortPath(status.models.dir) : "…"}</code>
          </p>
        </section>

        <section className="mt-4 rounded-lg border border-border bg-card p-4">
          <h2 className="text-sm font-semibold">Settings</h2>
          <div className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
            <div className="rounded-md border border-border px-3 py-2">
              <div className="text-xs text-muted-foreground">Language</div>
              <div className="mt-0.5 font-medium">
                {status?.settings.language === "auto"
                  ? "Auto-detect (tinylid)"
                  : (languages?.languages.find((language) => language.code === status?.settings.language)?.label ??
                    status?.settings.language ??
                    "…")}
              </div>
            </div>
            <div className="rounded-md border border-border px-3 py-2">
              <div className="text-xs text-muted-foreground">Inference threads</div>
              <div className="mt-0.5 font-medium">{status?.settings.threads ?? "…"}</div>
            </div>
            <div className="rounded-md border border-border px-3 py-2">
              <div className="text-xs text-muted-foreground">Beam width</div>
              <div className="mt-0.5 font-medium">{status?.settings.beam ?? "…"}</div>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Change these in Settings → Installed plugins → TinyASR Local, or with{" "}
            <code className="rounded bg-muted px-1 py-0.5">bb plugin config {pluginId}</code>.
          </p>
        </section>

        <section className="mt-4 rounded-lg border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">
              Languages{status ? ` (${status.models.languagesInstalled}/${status.models.totalLanguages} installed)` : ""}
            </h2>
            <span className="text-xs text-muted-foreground">Switch language in settings; Auto uses tinylid.</span>
          </div>
          {installedLanguages.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">
              No language packs installed yet. Download them to recognize speech offline.
            </p>
          ) : (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {installedLanguages.map((language) => (
                <span
                  key={language.code}
                  title={`${language.label} · pack${language.packs.length > 1 ? "s" : ""}: ${language.packs.join(", ")}`}
                  className="rounded-full border border-border bg-background px-2 py-0.5 text-xs"
                >
                  {language.label}
                </span>
              ))}
            </div>
          )}
          {languages && languages.packs.length > 0 ? (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer select-none text-xs text-muted-foreground hover:text-foreground">
                All {languages.totalPacks} language packs
              </summary>
              <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                {languages.packs.map((pack) => (
                  <li key={pack.name} className="rounded-md border border-border px-2.5 py-1.5 text-xs">
                    <span className="flex items-center gap-1.5 font-medium">
                      <Icon
                        name={pack.installed ? "CircleCheck" : "Circle"}
                        className={"size-3.5 " + (pack.installed ? "text-emerald-500" : "text-muted-foreground")}
                      />
                      {pack.name}
                    </span>
                    <span className="mt-0.5 block break-words text-muted-foreground">{pack.languages.join(", ")}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      </div>
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "tinyasr",
    title: "TinyASR Local",
    icon: "Mic",
    path: "tinyasr",
    component: TinyAsrPage,
  });
});
