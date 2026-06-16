/**
 * Phonetic layer.
 *
 * Arabic is largely phonemic and root-based: short vowels are usually unwritten,
 * words hang off a consonantal skeleton, and the letters Franco confuses (s↔ص,
 * t↔ط, h↔ه/ح, q↔ء in Egyptian) are *phonetically* close. So instead of matching
 * Franco spellings against Arabic spellings, we transcribe BOTH sides into one
 * phoneme alphabet and match on a reduced **consonant skeleton**. That collapses
 * every spelling variant of a word — including ones the dictionary has never
 * seen — onto the same key, and gives a phonetic distance for ranking.
 *
 *   "ezayak" / "izzayak" / "ezzayak"  →  skeleton ʔzyk  ←  إزيك
 */

import { RULES } from "./mapping";
import { normalize, tokenize } from "./transliterate";

export type Phoneme = string;

/** Arabic letter -> phoneme. Diacritics/tatweel are stripped before lookup. */
const ARABIC_PH: Record<string, Phoneme> = {
  ب: "b", پ: "b", ت: "t", ث: "θ", ج: "j", چ: "ʃ", ح: "H", خ: "x",
  د: "d", ذ: "ð", ر: "r", ز: "z", س: "s", ش: "ʃ", ص: "S", ض: "D",
  ط: "T", ظ: "Z", ع: "ʕ", غ: "ɣ", ف: "f", ڤ: "f", ق: "q", ك: "k", ک: "k",
  گ: "g", ل: "l", م: "m", ن: "n", ه: "h", و: "w", ي: "y", ى: "A",
  ا: "A", أ: "ʔ", إ: "ʔ", آ: "ʔ", ء: "ʔ", ئ: "ʔ", ؤ: "ʔ", ة: "",
};

const ARABIC_DIACRITICS = /[ً-ْٰـ]/g; // harakat, dagger alif, tatweel

/** Map an Arabic string to a phoneme sequence. */
export function arabicToPhonemes(text: string): Phoneme[] {
  const out: Phoneme[] = [];
  for (const ch of text.replace(ARABIC_DIACRITICS, "")) {
    const p = ARABIC_PH[ch];
    if (p) out.push(p);
  }
  return out;
}

const RULE_BY_KEY = new Map(RULES.map((r) => [r.latin, r]));

/** Map a Franco token to a phoneme sequence (word-initial vowels get a ʔ onset). */
export function francoToPhonemes(token: string): Phoneme[] {
  const norm = normalize(token).trim();
  if (!norm) return [];
  const graphemes = tokenize(norm);
  const out: Phoneme[] = [];

  graphemes.forEach((g, idx) => {
    const rule = RULE_BY_KEY.get(g.latin) ?? g.rule;
    const isInitial = idx === 0;
    if (rule.type === "vowel") {
      if (isInitial) {
        // Arabic words begin with a glottal stop, not a bare vowel; the onset
        // vowel itself is a short harakah and drops out of the skeleton.
        out.push("ʔ");
        return;
      }
      // A non-initial i/u is almost always the glide ي/و in the Arabic spelling
      // (Franco writes حبيبي as "habibi", not "habiibi"); a/e is a fatha that
      // usually isn't written, so it stays a droppable short vowel.
      const v = g.latin;
      if (v === "i") out.push("y");
      else if (v === "o" || v === "u") out.push("w");
      else out.push("a");
    } else if (rule.type === "long") {
      if (isInitial) out.push("ʔ");
      out.push(LONG_VOWEL(g.latin));
    } else if (rule.type === "hamza") {
      out.push("ʔ");
    } else {
      // Consonant/digit: derive phonemes from its primary Arabic letter(s).
      for (const ph of arabicToPhonemes(rule.arabic[0] ?? "")) out.push(ph);
    }
  });
  return out;
}

function LONG_VOWEL(latin: string): Phoneme {
  const c = latin[0]!;
  if (c === "a") return "A"; // aa — long alif, droppable like a short fatha
  if (c === "o" || c === "u" || c === "w") return "U"; // oo, ou → و
  return "I"; // ee, ii, ei → ي
}

/**
 * Reduce a phoneme sequence to a matchable consonant skeleton:
 *   - drop short vowels and long ā (Franco often writes long ā as a bare "a"),
 *   - fold the phonetically-confusable pairs onto one representative,
 *   - collapse gemination (doubled consonants aren't written unvocalized).
 */
const DROP = new Set<Phoneme>(["a", "i", "u", "A"]);
const FOLD: Record<Phoneme, Phoneme> = {
  T: "t", θ: "t", // ط/ث → t
  S: "s", // ص → s
  D: "d", ð: "d", // ض/ذ → d
  Z: "z", // ظ → z
  q: "ʔ", // Egyptian ق ≈ glottal stop
  H: "h", // ح → h (Franco "h" is ه or ح)
  I: "y", U: "w", // long ī/ū behave like the glides
};

export function skeletonKey(phonemes: Phoneme[]): string {
  const out: Phoneme[] = [];
  for (const p of phonemes) {
    if (DROP.has(p)) continue;
    const folded = FOLD[p] ?? p;
    if (out.length === 0 || out[out.length - 1] !== folded) out.push(folded); // de-geminate
  }
  return out.join("");
}

/** Convenience: skeleton key straight from a Franco token. */
export function francoSkeleton(token: string): string {
  return skeletonKey(francoToPhonemes(token));
}

// --- phonetic distance (for ranking & future fuzzy fallback) ---------------

const NEAR_GROUPS: Phoneme[][] = [
  ["t", "T", "θ"],
  ["s", "S"],
  ["d", "D", "ð"],
  ["z", "Z"],
  ["ʔ", "q"],
  ["k", "q"],
  ["h", "H"],
  ["y", "I"],
  ["w", "U"],
  ["a", "i", "u"],
];
const SHORT_VOWELS = new Set<Phoneme>(["a", "i", "u"]);

function sameGroup(x: Phoneme, y: Phoneme): boolean {
  return NEAR_GROUPS.some((g) => g.includes(x) && g.includes(y));
}
function subCost(x: Phoneme, y: Phoneme): number {
  if (x === y) return 0;
  if (sameGroup(x, y)) return 0.25;
  return 1;
}
function indelCost(x: Phoneme): number {
  if (SHORT_VOWELS.has(x) || x === "ʔ") return 0.3;
  return 1;
}

/** Weighted Levenshtein over phonemes; confusable subs and dropped vowels are cheap. */
export function phoneticDistance(a: Phoneme[], b: Phoneme[]): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 1; i <= m; i++) dp[i]![0] = dp[i - 1]![0]! + indelCost(a[i - 1]!);
  for (let j = 1; j <= n; j++) dp[0]![j] = dp[0]![j - 1]! + indelCost(b[j - 1]!);
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i]![j] = Math.min(
        dp[i - 1]![j]! + indelCost(a[i - 1]!),
        dp[i]![j - 1]! + indelCost(b[j - 1]!),
        dp[i - 1]![j - 1]! + subCost(a[i - 1]!, b[j - 1]!),
      );
    }
  }
  return dp[m]![n]!;
}
