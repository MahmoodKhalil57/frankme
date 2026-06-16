/**
 * FrankMe engine — public API.
 *
 * Combines the two layers into a ranked candidate list, the way a Maren/GBoard
 * suggestion strip works:
 *   1. exact dictionary hits     (conventional spelling, highest trust)
 *   2. dictionary prefix hits     (as-you-type completion)
 *   3. rule-based transliteration (boosted if it happens to be a real word)
 *   4. the literal Latin token    (so the user can always keep what they typed)
 */

import { ARABIC_WEIGHT, lookup, phoneticLookup, prefixLookup } from "./dictionary";
import { arabicToPhonemes, francoToPhonemes, phoneticDistance } from "./phonetics";
import { looksLikeFranco, normalize, transliterate } from "./transliterate";

export type SuggestionSource = "dictionary" | "phonetic" | "prefix" | "rule" | "literal";

export interface Suggestion {
  /** The text to commit (Arabic, or the literal Latin for the fallback). */
  text: string;
  score: number;
  source: SuggestionSource;
}

export interface SuggestOptions {
  /** Max suggestions returned (default 8). */
  limit?: number;
  /** Include the raw Latin token as a low-priority fallback (default true). */
  includeLiteral?: boolean;
  /** Include dictionary prefix completions for partial words (default true). */
  includePrefix?: boolean;
  /** Include phonetic-skeleton matches against the dictionary (default true). */
  includePhonetic?: boolean;
}

const SCORE = {
  dictionaryBase: 1000,
  phoneticBase: 700,
  prefixBase: 500,
  ruleKnownWord: 300,
  ruleRawTop: 200,
  ruleRawFloor: 50,
  ruleRawDecay: 8,
  literal: 10,
} as const;

/**
 * Ranked Arabic suggestions for a single Franco token.
 */
export function suggest(token: string, opts: SuggestOptions = {}): Suggestion[] {
  const limit = opts.limit ?? 8;
  const includeLiteral = opts.includeLiteral ?? true;
  const includePrefix = opts.includePrefix ?? true;
  const includePhonetic = opts.includePhonetic ?? true;

  const norm = normalize(token).trim();
  if (!norm) return [];

  // Keep the best score seen per output string.
  const best = new Map<string, Suggestion>();
  const add = (text: string, score: number, source: SuggestionSource) => {
    if (!text) return;
    const existing = best.get(text);
    if (!existing || score > existing.score) best.set(text, { text, score, source });
  };

  // 1. exact dictionary
  for (const e of lookup(norm)) add(e.arabic, SCORE.dictionaryBase + e.weight, "dictionary");

  // 2. phonetic skeleton matches — resolves unseen spellings of known words.
  //    Penalised by how far the candidate is from the input phonetically, so a
  //    closer-sounding word outranks a looser skeleton collision.
  if (includePhonetic) {
    const inputPh = francoToPhonemes(norm);
    for (const e of phoneticLookup(norm)) {
      const dist = phoneticDistance(inputPh, arabicToPhonemes(e.arabic));
      add(e.arabic, SCORE.phoneticBase + e.weight - Math.round(dist * 15), "phonetic");
    }
  }

  // 3. dictionary prefix completions
  if (includePrefix) {
    for (const e of prefixLookup(norm)) add(e.arabic, SCORE.prefixBase + e.weight, "prefix");
  }

  // 3. rule-based transliteration
  const rules = transliterate(norm, { maxCandidates: 20 });
  rules.forEach((ar, i) => {
    const known = ARABIC_WEIGHT.get(ar);
    const score =
      known != null
        ? SCORE.ruleKnownWord + known
        : Math.max(SCORE.ruleRawFloor, SCORE.ruleRawTop - i * SCORE.ruleRawDecay);
    add(ar, score, "rule");
  });

  // 4. literal fallback (so English / proper nouns survive)
  if (includeLiteral) add(token, SCORE.literal, "literal");

  const ranked = [...best.values()].sort((a, b) => b.score - a.score);

  // The literal option must always survive the cap — a keyboard has to let the
  // user keep exactly what they typed — so reserve the final slot for it.
  if (includeLiteral) {
    const literal = ranked.find((s) => s.source === "literal");
    const rest = ranked.filter((s) => s.source !== "literal");
    if (literal) return [...rest.slice(0, Math.max(0, limit - 1)), literal];
  }
  return ranked.slice(0, limit);
}

/** The single best Arabic rendering of a token. */
export function transliterateToken(token: string): string {
  return suggest(token, { includeLiteral: false, includePrefix: false, limit: 1 })[0]?.text ?? token;
}

/**
 * Best-effort transliteration of a whole line: each Franco-looking token is
 * replaced by its top suggestion; whitespace, punctuation, and already-Arabic
 * or non-Franco tokens are preserved verbatim.
 */
export function transliterateText(text: string): string {
  // Split into runs, keeping the separators so spacing/punctuation is preserved.
  return text
    .split(/([^\p{L}\p{N}']+)/u)
    .map((chunk) => {
      if (!chunk || !looksLikeFranco(chunk)) return chunk;
      return transliterateToken(chunk);
    })
    .join("");
}
