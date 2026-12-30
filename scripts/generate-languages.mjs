#!/usr/bin/env node
// Regenerates languages.ts from the actual model headers in a models directory.
// Usage: node scripts/generate-languages.mjs [models-dir]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const modelsDir = resolve(
  process.argv[2] ?? process.env.BB_TINYASR_MODELS_DIR ?? join(process.env.HOME ?? "", ".bb/plugins/tinyasr-local/files/models"),
);
const binary = join(root, "native/target/release/tinyasr-native");
const raw = execFileSync(binary, ["languages", "--models-dir", modelsDir, "--json"], {
  encoding: "utf8",
  maxBuffer: 16 * 1024 * 1024,
});
const data = JSON.parse(raw);

const display = new Intl.DisplayNames(["en"], { type: "language", fallback: "code" });
const special = {
  sr_latn: "Serbian (Latin)",
  "no-Bokmål": "Norwegian (Bokmål)",
  "no-Nynorsk": "Norwegian (Nynorsk)",
  "ja-Hira": "Japanese (Hiragana)",
  "ja-Kana": "Japanese (Katakana)",
  "uz-Latin-Russian": "Uzbek (Mixed script)",
  "hi-Deva": "Hindi (Devanagari)",
  "mr-Deva": "Marathi (Devanagari)",
};
const labels = {};
const unique = [];
for (const code of data.languages) {
  let name = special[code];
  if (!name) {
    try {
      name = display.of(code.replaceAll("_", "-"));
    } catch {
      name = code;
    }
  }
  labels[code] = name;
  if (!unique.includes(code)) unique.push(code);
}

const out = `// Generated from the actual TinyASR model file headers (${data.packs.length} packs, revision
// 0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239). Regenerate with
// \`node scripts/generate-languages.mjs\` after updating the model collection.

export interface LanguagePack {
  name: string;
  languages: string[];
}

export const PACKS: LanguagePack[] = ${JSON.stringify(data.packs.map((pack) => ({ name: pack.name, languages: pack.languages })), null, 2)};

export const LANGUAGE_CODES: string[] = ${JSON.stringify(unique)};

export const LANGUAGE_OPTIONS: string[] = ["auto", ...LANGUAGE_CODES];

const labels: Record<string, string> = ${JSON.stringify(Object.fromEntries(unique.map((code) => [code, `${labels[code]} (${code})`])), null, 2)};

export const LANGUAGE_LABELS: Record<string, string> = {
  auto: "Auto-detect (tinylid)",
  ...labels,
};
`;
writeFileSync(join(root, "languages.ts"), out);
console.log(`languages.ts: ${data.packs.length} packs, ${unique.length} language codes`);
