/**
 * @frankme/engine — portable Franco-Arabic (Arabizi) transliteration engine.
 *
 * Zero dependencies, pure TypeScript, so the same logic powers the web demo
 * today and can be transpiled / ported (or run via a JS runtime) inside the
 * Android keyboard tomorrow.
 */

export { suggest, transliterateText, transliterateToken } from "./engine";
export type { Suggestion, SuggestOptions, SuggestionSource } from "./engine";
export { transliterate, transliterateBest, normalize, looksLikeFranco } from "./transliterate";
export { lookup, prefixLookup, phoneticLookup, DICTIONARY_SIZE } from "./dictionary";
export type { DictEntry } from "./dictionary";
export {
  francoToPhonemes,
  arabicToPhonemes,
  skeletonKey,
  francoSkeleton,
  phoneticDistance,
} from "./phonetics";
export type { Phoneme } from "./phonetics";
export { RULES } from "./mapping";
export type { Rule, GraphemeType } from "./mapping";
