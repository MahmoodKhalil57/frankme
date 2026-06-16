/**
 * Layer 1 of the engine: rule-based Franco -> Arabic transliteration.
 *
 * Real Arabizi is lossy: short vowels are usually dropped in Arabic script, a
 * word-initial vowel becomes an alif, and many Latin letters map to more than
 * one Arabic letter (s -> س/ص, t -> ت/ط, h -> ه/ح/ة ...). So a single Latin
 * string legitimately corresponds to a *set* of Arabic strings. We generate
 * that set with a width-capped beam search; the first element is always the
 * single most-likely "primary" reading, and the dictionary layer (layer 2)
 * re-ranks the rest toward conventional spellings.
 */

import { MAX_RULE_LEN, RULES, type Rule } from "./mapping";

const BEAM_CAP = 64;

export interface TransliterateOptions {
  /** Maximum number of raw candidate strings to return. */
  maxCandidates?: number;
}

/** Lowercase, unify apostrophes, drop accents, and collapse long runs. */
export function normalize(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // strip combining accents (é -> e)
    .replace(/[’`´]/g, "'")
    .replace(/(.)\1{2,}/g, "$1$1"); // saaalam -> saalam
}

interface Grapheme {
  latin: string;
  rule: Rule;
}

/** Greedy longest-match tokeniser over the rule table. */
export function tokenize(norm: string): Grapheme[] {
  const out: Grapheme[] = [];
  let i = 0;
  while (i < norm.length) {
    let matched: Grapheme | null = null;
    for (let len = Math.min(MAX_RULE_LEN, norm.length - i); len >= 1; len--) {
      const slice = norm.slice(i, i + len);
      const rule = RULES.find((r) => r.latin === slice);
      if (rule) {
        matched = { latin: slice, rule };
        i += len;
        break;
      }
    }
    if (!matched) {
      // Unknown char (digit, punctuation, foreign letter): pass it through.
      out.push({ latin: norm[i]!, rule: { latin: norm[i]!, arabic: [norm[i]!], type: "consonant" } });
      i += 1;
    } else {
      out.push(matched);
    }
  }
  return out;
}

/** Position-aware Arabic options for one grapheme. Primary option is first. */
function optionsFor(g: Grapheme, idx: number, total: number): string[] {
  const isInitial = idx === 0;
  const isFinal = idx === total - 1;

  if (g.rule.type === "vowel") {
    const v = g.latin;
    if (isInitial) {
      // A word-initial vowel is carried by an alif (often hamza-bearing).
      if (v === "a") return ["ا", "أ"];
      if (v === "e" || v === "i") return ["ا", "إ", "اي"];
      return ["او", "أ", "ا"]; // o / u
    }
    if (isFinal) {
      if (v === "a") return ["ا", "ة", ""];
      if (v === "e") return ["ه", "ي", ""];
      if (v === "i") return ["ي"];
      return ["و"]; // o / u
    }
    // Medial: short a/e usually vanish; i/o/u tend to surface as long vowels.
    return g.rule.arabic;
  }

  // Consonants / digits / hamza: cap alternates to keep the beam sane.
  const opts = g.rule.arabic.slice(0, 3);

  // Word-final 'h' is frequently a taa marbuta when it closes a noun.
  if (g.latin === "h" && isFinal) return ["ه", "ة", "ح"];

  return opts;
}

function dedupe(arr: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of arr) {
    if (!seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  }
  return out;
}

/**
 * Produce raw Arabic candidate strings for a single Franco token, primary first.
 */
export function transliterate(token: string, opts: TransliterateOptions = {}): string[] {
  const max = opts.maxCandidates ?? 24;
  const norm = normalize(token).trim();
  if (!norm) return [];

  const graphemes = tokenize(norm);
  let beam: string[] = [""];

  graphemes.forEach((g, idx) => {
    const options = optionsFor(g, idx, graphemes.length);
    const next: string[] = [];
    // partial-major / option-minor ordering keeps the all-primary path at front.
    for (const partial of beam) {
      for (const o of options) next.push(partial + o);
    }
    beam = dedupe(next).slice(0, BEAM_CAP);
  });

  return dedupe(beam.filter((s) => s.length > 0)).slice(0, max);
}

/** The single most-likely Arabic reading (primary beam path). */
export function transliterateBest(token: string): string {
  return transliterate(token, { maxCandidates: 1 })[0] ?? "";
}

/** True if the token looks like Franco at all (has a mappable letter/digit). */
export function looksLikeFranco(token: string): boolean {
  const norm = normalize(token);
  if (/[؀-ۿ]/.test(norm)) return false; // already Arabic script — nothing to do
  return /[a-z2356789]/.test(norm);
}
