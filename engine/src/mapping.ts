/**
 * Franco-Arabic ("Franko" / Arabizi / Arabish) -> Arabic-script mapping table.
 *
 * This is the rule-base for the transliterator's first layer. It is deliberately
 * data-driven: each rule maps a lowercased Latin grapheme (a digit, a letter, a
 * digraph, or a digit+apostrophe combo) to one or more Arabic options, the first
 * being the most common.
 *
 * Conventions encoded here follow the de-facto Egyptian/Levantine chat alphabet.
 * Where a single Latin string maps to several plausible Arabic letters (the
 * source of most ambiguity), we list the alternates so the beam search can
 * surface them and the dictionary layer can pick the conventional spelling.
 */

export type GraphemeType = "consonant" | "vowel" | "long" | "hamza" | "digit";

export interface Rule {
  /** Lowercased Latin key to match (longest keys are matched first). */
  latin: string;
  /** Arabic options, primary first. An empty string means "may be silent". */
  arabic: string[];
  type: GraphemeType;
}

/**
 * Number / apostrophe-modified graphemes. These are the signature of Franco
 * script and must be matched before plain letters. The apostrophe (or sometimes
 * a back-tick) turns a base sound into its "heavier" emphatic/throaty sibling.
 */
const DIGIT_RULES: Rule[] = [
  // 2 is hamza by default, but in Egyptian Franco it is also a common rendering
  // of ق (qaf) — e.g. "2alam" -> قلم. Keep ق within the first 3 options so the
  // beam (which caps consonant alternates at 3) can reach it. [franco-orthography]
  { latin: "2", arabic: ["ء", "أ", "ق"], type: "hamza" },
  { latin: "3'", arabic: ["غ"], type: "consonant" },
  { latin: "3", arabic: ["ع"], type: "consonant" },
  { latin: "5", arabic: ["خ"], type: "consonant" },
  { latin: "6'", arabic: ["ظ"], type: "consonant" },
  { latin: "6", arabic: ["ط"], type: "consonant" },
  { latin: "7'", arabic: ["خ"], type: "consonant" },
  { latin: "7", arabic: ["ح"], type: "consonant" },
  { latin: "8", arabic: ["ق", "غ"], type: "consonant" },
  { latin: "9'", arabic: ["ض"], type: "consonant" },
  { latin: "9", arabic: ["ص"], type: "consonant" },
];

/** Multi-letter consonant digraphs. Matched before single letters. */
const DIGRAPH_RULES: Rule[] = [
  { latin: "sh", arabic: ["ش"], type: "consonant" },
  { latin: "ch", arabic: ["ش", "تش"], type: "consonant" },
  { latin: "th", arabic: ["ث", "ذ", "ت"], type: "consonant" },
  { latin: "dh", arabic: ["ذ", "ظ"], type: "consonant" },
  { latin: "kh", arabic: ["خ"], type: "consonant" },
  { latin: "gh", arabic: ["غ"], type: "consonant" },
  { latin: "ph", arabic: ["ف"], type: "consonant" },
  { latin: "ck", arabic: ["ك"], type: "consonant" },
];

/** Long-vowel digraphs always surface as a written long vowel letter. */
const LONG_VOWEL_RULES: Rule[] = [
  { latin: "aa", arabic: ["ا"], type: "long" },
  { latin: "ee", arabic: ["ي"], type: "long" },
  { latin: "ii", arabic: ["ي"], type: "long" },
  { latin: "ei", arabic: ["ي", "ية"], type: "long" },
  { latin: "ai", arabic: ["اي", "اي"], type: "long" },
  { latin: "oo", arabic: ["و"], type: "long" },
  { latin: "ou", arabic: ["و"], type: "long" },
  { latin: "uu", arabic: ["و"], type: "long" },
  { latin: "ow", arabic: ["و", "او"], type: "long" },
];

/** Single consonant letters. */
const CONSONANT_RULES: Rule[] = [
  { latin: "b", arabic: ["ب"], type: "consonant" },
  { latin: "p", arabic: ["ب", "پ"], type: "consonant" },
  { latin: "t", arabic: ["ت", "ط"], type: "consonant" },
  { latin: "g", arabic: ["ج", "غ", "ق"], type: "consonant" },
  { latin: "j", arabic: ["ج"], type: "consonant" },
  { latin: "d", arabic: ["د", "ض"], type: "consonant" },
  { latin: "r", arabic: ["ر"], type: "consonant" },
  { latin: "z", arabic: ["ز", "ظ"], type: "consonant" },
  { latin: "s", arabic: ["س", "ص"], type: "consonant" },
  { latin: "f", arabic: ["ف"], type: "consonant" },
  { latin: "q", arabic: ["ق"], type: "consonant" },
  { latin: "k", arabic: ["ك", "ق"], type: "consonant" },
  { latin: "l", arabic: ["ل"], type: "consonant" },
  { latin: "m", arabic: ["م"], type: "consonant" },
  { latin: "n", arabic: ["ن"], type: "consonant" },
  { latin: "v", arabic: ["ف", "ڤ"], type: "consonant" },
  { latin: "c", arabic: ["ك", "س"], type: "consonant" },
  { latin: "x", arabic: ["كس"], type: "consonant" },
  // h is special: word-final it is often ة (taa marbuta), elsewhere ه/ح.
  { latin: "h", arabic: ["ه", "ح", "ة"], type: "consonant" },
  // w and y act as both consonants and long vowels; the walker decides by context.
  { latin: "w", arabic: ["و"], type: "consonant" },
  { latin: "y", arabic: ["ي"], type: "consonant" },
];

/**
 * Short vowels. Their Arabic realisation is position-dependent (handled in the
 * walker), so the options here are the *medial* defaults — the walker overrides
 * for word-initial and word-final positions.
 */
const VOWEL_RULES: Rule[] = [
  { latin: "a", arabic: ["", "ا"], type: "vowel" },
  { latin: "e", arabic: ["", "ي"], type: "vowel" },
  { latin: "i", arabic: ["ي", ""], type: "vowel" },
  { latin: "o", arabic: ["و", ""], type: "vowel" },
  { latin: "u", arabic: ["و", ""], type: "vowel" },
];

/** All rules, ordered so the matcher greedily prefers the longest Latin key. */
export const RULES: Rule[] = [
  ...DIGIT_RULES,
  ...DIGRAPH_RULES,
  ...LONG_VOWEL_RULES,
  ...CONSONANT_RULES,
  ...VOWEL_RULES,
].sort((a, b) => b.latin.length - a.latin.length);

/** Fast lookup of the longest rule key length, to bound the matcher window. */
export const MAX_RULE_LEN = RULES.reduce((m, r) => Math.max(m, r.latin.length), 1);

const RULE_BY_KEY = new Map<string, Rule>(RULES.map((r) => [r.latin, r]));

export function ruleFor(key: string): Rule | undefined {
  return RULE_BY_KEY.get(key);
}

export const VOWEL_LETTERS = new Set(["a", "e", "i", "o", "u"]);
