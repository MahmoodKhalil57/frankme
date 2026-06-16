/**
 * Layer 2 of the engine: a Franco -> Arabic dictionary with frequency weights.
 *
 * Pure rules cannot recover conventional spellings (which short vowels are
 * written, hamza placement, taa marbuta, dialect-specific letters). A curated
 * dictionary does — exactly how Microsoft Maren / Yamli felt "smart". This is a
 * hand-built high-frequency seed (Egyptian + Levantine everyday chat). The
 * background corpus research feeds the larger, generated dictionary later; the
 * format here (`[franco, arabic, weight]`) is what that pipeline will emit.
 *
 * `franco` keys are stored normalized (see normalize()); several Latin spellings
 * may point at the same Arabic word. `weight` is a coarse frequency tier
 * (higher = more common) used to rank candidates.
 */

import { normalize } from "./transliterate";
import { arabicToPhonemes, francoSkeleton, skeletonKey } from "./phonetics";

type SeedRow = [franco: string, arabic: string, weight: number];

// prettier-ignore
const SEED: SeedRow[] = [
  // --- greetings / social ---
  ["ezayak", "إزيك", 100], ["ezayek", "إزيك", 95], ["izayak", "إزيك", 80], ["ezzayak", "إزيك", 70],
  ["ezayek", "إزايك", 60], ["ezayko", "إزيكو", 50],
  ["salam", "سلام", 95], ["salamo3alikom", "السلام عليكم", 80], ["asalamualaikum", "السلام عليكم", 70],
  ["marhaba", "مرحبا", 90], ["ahlan", "أهلا", 92], ["ahln", "أهلا", 60], ["ahlanwasahlan", "أهلا وسهلا", 55],
  ["saba7", "صباح", 80], ["sabah", "صباح", 78], ["masa", "مساء", 78], ["5er", "خير", 80], ["kheir", "خير", 70],
  ["shukran", "شكرا", 98], ["shokran", "شكرا", 96], ["sho2ran", "شكرا", 60],
  ["3afwan", "عفوا", 88], ["afwan", "عفوا", 70], ["mamnoon", "ممنون", 65],
  ["asef", "آسف", 80], ["asif", "آسف", 78], ["asfa", "آسفة", 70],
  ["mabrook", "مبروك", 82], ["mabrouk", "مبروك", 80],
  ["maashallah", "ما شاء الله", 70], ["mashallah", "ماشاء الله", 72], ["masha2allah", "ما شاء الله", 68],
  ["inshallah", "إن شاء الله", 88], ["insha2allah", "إن شاء الله", 80], ["isa", "إن شاء الله", 50],
  ["el7amdulillah", "الحمد لله", 85], ["7amdella", "الحمد لله", 70], ["alhamdulillah", "الحمد لله", 80],
  ["wallahi", "والله", 82], ["wallah", "والله", 84], ["w allah", "والله", 60],
  ["yalla", "يلا", 90], ["yala", "يلا", 70],

  // --- pronouns ---
  ["ana", "أنا", 100], ["enta", "إنت", 95], ["inta", "إنت", 85], ["enti", "إنتي", 90], ["inti", "إنتي", 80],
  ["howa", "هو", 88], ["hoa", "هو", 60], ["heya", "هي", 88], ["heyya", "هي", 60],
  ["e7na", "إحنا", 85], ["ehna", "إحنا", 75], ["ento", "إنتو", 80], ["entom", "إنتم", 60], ["homma", "هما", 78], ["hom", "هم", 70],

  // --- terms of endearment ---
  ["7abibi", "حبيبي", 96], ["habibi", "حبيبي", 95], ["7abibti", "حبيبتي", 90], ["habibti", "حبيبتي", 88],
  ["7abib", "حبيب", 75], ["7ayati", "حياتي", 78], ["hayati", "حياتي", 76], ["omri", "عمري", 70], ["3omri", "عمري", 72],
  ["albi", "قلبي", 75], ["2albi", "قلبي", 70],

  // --- common particles / function words ---
  ["el", "ال", 100], ["w", "و", 100], ["we", "و", 90], ["wi", "و", 80], ["ya", "يا", 98],
  ["fe", "في", 95], ["fi", "في", 95], ["feeh", "فيه", 80], ["fih", "فيه", 75],
  ["3ala", "على", 92], ["3la", "على", 80], ["ala", "على", 60],
  ["men", "من", 92], ["min", "من", 90], ["3an", "عن", 80], ["ma3", "مع", 90], ["maa", "مع", 60],
  ["bas", "بس", 92], ["bs", "بس", 85], ["kaman", "كمان", 85], ["bardo", "برضو", 80], ["bardu", "برضو", 70],
  ["da", "ده", 90], ["di", "دي", 90], ["dah", "ده", 60], ["dol", "دول", 78],
  ["keda", "كده", 88], ["kda", "كده", 80], ["kdh", "كده", 50],
  ["ba2a", "بقى", 80], ["ba2a2", "بقى", 40], ["ya3ni", "يعني", 88], ["ya3ne", "يعني", 80], ["yany", "يعني", 50],
  ["3ashan", "عشان", 88], ["3shan", "عشان", 80], ["ashan", "عشان", 60], ["mn3'er", "من غير", 50],
  ["mesh", "مش", 95], ["msh", "مش", 90], ["mosh", "مش", 70],
  ["la2", "لأ", 88], ["la", "لا", 90], ["aywa", "أيوة", 88], ["aiwa", "أيوة", 80], ["aywaa", "أيوة", 50], ["na3am", "نعم", 80],
  ["lw", "لو", 70], ["law", "لو", 85], ["low", "لو", 70], ["lawsama7t", "لو سمحت", 70], ["lwsm7t", "لو سمحت", 40],

  // --- question words ---
  ["ezay", "إزاي", 88], ["izzay", "إزاي", 70], ["leh", "ليه", 88], ["leeh", "ليه", 70],
  ["emta", "إمتى", 85], ["imta", "إمتى", 78], ["fen", "فين", 88], ["feen", "فين", 80],
  ["meen", "مين", 88], ["min", "مين", 60], ["eh", "إيه", 92], ["ay", "أي", 70], ["ezayy", "إزاي", 50],

  // --- common verbs / states ---
  ["3ayez", "عايز", 88], ["3awez", "عاوز", 85], ["3aiz", "عايز", 70], ["3aiza", "عايزة", 75], ["3awza", "عاوزة", 70],
  ["3aref", "عارف", 85], ["3arf", "عارف", 75], ["3arfa", "عارفة", 70],
  ["fahem", "فاهم", 82], ["fahma", "فاهمة", 70], ["fham", "فاهم", 50],
  ["3andi", "عندي", 85], ["3andak", "عندك", 82], ["3andek", "عندك", 70],
  ["ma3aya", "معايا", 78], ["ma3ak", "معاك", 78], ["ma3aki", "معاكي", 70],
  ["ro7t", "رحت", 70], ["ru7t", "رحت", 65], ["gai", "جاي", 78], ["gay", "جاي", 76], ["raye7", "رايح", 75], ["rai7", "رايح", 70],
  ["mestani", "مستني", 72], ["mestaniya", "مستنية", 60], ["3aml", "عامل", 70], ["3amel", "عامل", 75], ["3amla", "عاملة", 65],
  ["bahebak", "بحبك", 80], ["ba7ebak", "بحبك", 82], ["b7ebak", "بحبك", 75], ["ba7ebek", "بحبك", 78],

  // --- adjectives / common nouns ---
  ["tamam", "تمام", 90], ["kwayes", "كويس", 85], ["kwayyes", "كويس", 70], ["kwaysa", "كويسة", 70],
  ["mashy", "ماشي", 80], ["mashi", "ماشي", 78], ["meshy", "ماشي", 60],
  ["5alas", "خلاص", 90], ["khalas", "خلاص", 85], ["5las", "خلاص", 60],
  ["ma3lesh", "معلش", 82], ["ma3lish", "معليش", 78], ["m3lsh", "معلش", 50],
  ["7elw", "حلو", 85], ["helw", "حلو", 78], ["7elwa", "حلوة", 80], ["helwa", "حلوة", 70],
  ["we7esh", "وحش", 72], ["wa7esh", "وحش", 70], ["gamed", "جامد", 78], ["gamid", "جامد", 70], ["gamda", "جامدة", 60],
  ["kbir", "كبير", 78], ["kebir", "كبير", 76], ["kbira", "كبيرة", 65], ["so3'ayar", "صغير", 60], ["sughayar", "صغير", 60], ["soghayar", "صغير", 62],
  ["gdid", "جديد", 75], ["gedid", "جديد", 76], ["gdida", "جديدة", 60], ["2adim", "قديم", 70], ["adeem", "قديم", 60],
  ["kteer", "كتير", 85], ["ktir", "كتير", 78], ["kter", "كتير", 60], ["shwaya", "شوية", 82], ["shwya", "شوية", 60],
  ["awy", "أوي", 85], ["awi", "أوي", 80], ["2awy", "أوي", 70], ["khales", "خالص", 65],
  ["mafish", "مفيش", 85], ["mafeesh", "مفيش", 80], ["mfsh", "مفيش", 50],
  ["bgad", "بجد", 78], ["begad", "بجد", 70], ["sara7a", "صراحة", 70], ["bsra3a", "بسرعة", 65],

  // --- people / places / time ---
  ["mama", "ماما", 80], ["baba", "بابا", 80], ["a5uya", "أخويا", 65], ["okhty", "أختي", 65], ["o5ty", "أختي", 62],
  ["bet", "بيت", 78], ["beet", "بيت", 76], ["sho3'l", "شغل", 75], ["shughl", "شغل", 70], ["shoghl", "شغل", 72],
  ["madrasa", "مدرسة", 75], ["gam3a", "جامعة", 75], ["gam3aa", "جامعة", 50],
  ["masr", "مصر", 80], ["maser", "مصر", 50], ["el2ahera", "القاهرة", 65], ["elqahira", "القاهرة", 60],
  ["3arabi", "عربي", 75], ["englizi", "إنجليزي", 65], ["telifon", "تليفون", 65], ["mobile", "موبايل", 60], ["mobyl", "موبايل", 55],
  ["delwa2ti", "دلوقتي", 78], ["delwa2ty", "دلوقتي", 70], ["dlw2ty", "دلوقتي", 55], ["enaharda", "النهاردة", 70], ["bokra", "بكرة", 75], ["embare7", "إمبارح", 68],
  ["sa3a", "ساعة", 70], ["yom", "يوم", 75], ["yowm", "يوم", 55], ["shahr", "شهر", 70], ["sana", "سنة", 72],
];

export interface DictEntry {
  franco: string;
  arabic: string;
  weight: number;
}

const byFranco = new Map<string, DictEntry[]>();
/** Phonetic consonant-skeleton -> entries (collapses spelling variants). */
const bySkeleton = new Map<string, DictEntry[]>();
/** Arabic word -> best known weight, used to boost rule candidates. */
export const ARABIC_WEIGHT = new Map<string, number>();

for (const [franco, arabic, weight] of SEED) {
  const key = normalize(franco);
  const entry: DictEntry = { franco: key, arabic, weight };
  const list = byFranco.get(key) ?? [];
  list.push(entry);
  byFranco.set(key, list);
  ARABIC_WEIGHT.set(arabic, Math.max(ARABIC_WEIGHT.get(arabic) ?? 0, weight));

  const skel = skeletonKey(arabicToPhonemes(arabic));
  if (skel) {
    const sk = bySkeleton.get(skel) ?? [];
    sk.push(entry);
    bySkeleton.set(skel, sk);
  }
}
for (const list of byFranco.values()) list.sort((a, b) => b.weight - a.weight);
for (const list of bySkeleton.values()) list.sort((a, b) => b.weight - a.weight);

/** Exact dictionary matches for a Franco token, best first. */
export function lookup(token: string): DictEntry[] {
  return byFranco.get(normalize(token)) ?? [];
}

/**
 * Phonetic matches: dictionary words whose Arabic consonant-skeleton equals the
 * input token's skeleton. Catches spelling variants the dictionary never listed
 * (e.g. "izzayak" -> إزيك). De-duplicated by Arabic word, best first.
 */
export function phoneticLookup(token: string, limit = 6): DictEntry[] {
  const skel = francoSkeleton(token);
  if (!skel) return [];
  const hits = bySkeleton.get(skel) ?? [];
  const seen = new Set<string>();
  const out: DictEntry[] = [];
  for (const e of hits) {
    if (seen.has(e.arabic)) continue;
    seen.add(e.arabic);
    out.push(e);
    if (out.length >= limit) break;
  }
  return out;
}

/** Prefix matches (for as-you-type completion), best first, capped. */
export function prefixLookup(prefix: string, limit = 8): DictEntry[] {
  const key = normalize(prefix);
  if (!key) return [];
  const hits: DictEntry[] = [];
  for (const [franco, list] of byFranco) {
    if (franco !== key && franco.startsWith(key)) hits.push(...list);
  }
  return hits.sort((a, b) => b.weight - a.weight).slice(0, limit);
}

export const DICTIONARY_SIZE = byFranco.size;

/** Every dictionary entry, flattened — used by the Android asset exporter. */
export function allEntries(): DictEntry[] {
  const out: DictEntry[] = [];
  for (const list of byFranco.values()) out.push(...list);
  return out;
}
