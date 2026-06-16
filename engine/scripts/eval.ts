/**
 * A small, honest smoke evaluation of the engine.
 *
 * NOT the academic benchmark (that needs the held-out bashartalafha / LDC sets
 * from the research brief — Phase 3). This is a fast regression signal: does the
 * top suggestion match the conventional Arabic spelling, and is the right answer
 * at least in the top 3?  Run:  bun run engine/scripts/eval.ts
 */
import { suggest } from "../src/engine";
import { lookup } from "../src/dictionary";

// Common chat words — most are dictionary-covered, so this bucket is a
// regression guard (it SHOULD stay near 100%).
const COVERED: [string, string][] = [
  ["ezayak", "إزيك"], ["habibi", "حبيبي"], ["7abibi", "حبيبي"], ["shukran", "شكرا"],
  ["5alas", "خلاص"], ["kteer", "كتير"], ["ana", "أنا"], ["mesh", "مش"], ["yalla", "يلا"],
  ["inshallah", "إن شاء الله"], ["tamam", "تمام"], ["3ayez", "عايز"], ["mafish", "مفيش"],
  ["wallahi", "والله"], ["el7amdulillah", "الحمد لله"], ["ma3lesh", "معلش"], ["3afwan", "عفوا"],
  ["enta", "إنت"], ["enti", "إنتي"], ["e7na", "إحنا"],
];

// Known words typed with spellings NOT in the dictionary — this is what the
// phonetic skeleton layer buys us (it should mostly land top-1 / top-3).
const VARIANTS: [string, string][] = [
  ["izzayak", "إزيك"], ["ezzayyak", "إزيك"], ["7abiby", "حبيبي"], ["habibe", "حبيب"],
  ["5alaas", "خلاص"], ["shokraan", "شكرا"], ["tamaam", "تمام"], ["yallaa", "يلا"],
];

// Genuinely out-of-vocabulary words: the rule engine alone must handle these.
// This bucket is the HONEST generalization signal — it shows where growing the
// dictionary (Phase 3 corpus) buys accuracy.
const OOV: [string, string][] = [
  ["ketab", "كتاب"], ["2alam", "قلم"], ["shams", "شمس"], ["2amar", "قمر"],
  ["bahr", "بحر"], ["nahr", "نهر"], ["gabal", "جبل"], ["medina", "مدينة"],
  ["sa7ra", "صحراء"], ["matar", "مطر"],
];

function score(pairs: [string, string][]) {
  let top1 = 0, top3 = 0;
  const misses: string[] = [];
  for (const [franco, expected] of pairs) {
    const s = suggest(franco, { limit: 3 }).map((x) => x.text);
    if (s[0] === expected) top1++;
    if (s.includes(expected)) top3++;
    else misses.push(`${franco.padEnd(12)} want ${expected.padEnd(8)} got [${s.join(", ")}]`);
  }
  return { top1, top3, n: pairs.length, misses };
}

function report(title: string, pairs: [string, string][]) {
  const r = score(pairs);
  const p = (x: number) => ((x / r.n) * 100).toFixed(0);
  console.log(`\n${title} — ${r.n} pairs`);
  console.log(`  top-1: ${r.top1}/${r.n} (${p(r.top1)}%)   top-3: ${r.top3}/${r.n} (${p(r.top3)}%)`);
  for (const m of r.misses) console.log(`    miss: ${m}`);
  return r;
}

console.log("\nFrankMe engine eval");
report("Dictionary-covered (regression guard)", COVERED);
report("Unseen spellings of known words (phonetic layer)", VARIANTS);
const oov = report("Out-of-vocabulary (rule engine only — honest generalization)", OOV);
console.log(
  `\n  Note: every OOV miss above is a candidate for the dictionary. ` +
    `${OOV.filter(([f]) => lookup(f).length === 0).length}/${OOV.length} OOV words are confirmed not in the dictionary.\n`,
);
