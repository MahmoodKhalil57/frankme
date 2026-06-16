/**
 * Exports the engine's DATA (mapping table + dictionary) as JSON assets the
 * Android Kotlin port loads at runtime. This keeps a single source of truth:
 * the rules and dictionary live in TypeScript, and both the web demo and the
 * keyboard consume the same data. Only the ~100-line transliteration ALGORITHM
 * is re-implemented in Kotlin (see android/.../FrankoEngine.kt).
 *
 *   bun run engine/scripts/export-android-assets.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { RULES } from "../src/mapping";
import { allEntries } from "../src/dictionary";

const ASSET_DIR = join(import.meta.dir, "../../android/app/src/main/assets");
mkdirSync(ASSET_DIR, { recursive: true });

// Rules are already sorted longest-Latin-key first (greedy-match order).
const rules = RULES.map((r) => ({ latin: r.latin, arabic: r.arabic, type: r.type }));
const dict = allEntries().map((e) => ({ franco: e.franco, arabic: e.arabic, weight: e.weight }));

const rulesPath = join(ASSET_DIR, "franko_rules.json");
const dictPath = join(ASSET_DIR, "franko_dict.json");

writeFileSync(rulesPath, JSON.stringify(rules));
writeFileSync(dictPath, JSON.stringify(dict));

console.log(`wrote ${rules.length} rules  -> ${rulesPath}`);
console.log(`wrote ${dict.length} dict entries -> ${dictPath}`);
