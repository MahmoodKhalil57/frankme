package com.frankme.ime

import android.content.Context
import org.json.JSONArray
import java.text.Normalizer

/**
 * Kotlin port of @frankme/engine.
 *
 * The DATA (mapping rules + dictionary) is loaded from JSON assets that are
 * generated from the TypeScript source (engine/scripts/export-android-assets.ts),
 * so the keyboard and the web demo can never drift apart on vocabulary. Only the
 * transliteration ALGORITHM below is re-implemented here; it mirrors
 * engine/src/{transliterate,engine}.ts one-to-one.
 */

data class Rule(val latin: String, val arabic: List<String>, val type: String)
data class DictEntry(val franco: String, val arabic: String, val weight: Int)
data class Suggestion(val text: String, val score: Int, val source: String)

class FrankoEngine(
    /** Must be ordered longest-Latin-key first (the exporter guarantees this). */
    private val rules: List<Rule>,
    entries: List<DictEntry>,
) {
    private val maxRuleLen = rules.maxOfOrNull { it.latin.length } ?: 1
    private val ruleByKey: Map<String, Rule> = rules.associateBy { it.latin }
    private val byFranco = HashMap<String, MutableList<DictEntry>>()
    private val bySkeleton = HashMap<String, MutableList<DictEntry>>()
    private val arabicWeight = HashMap<String, Int>()

    // --- phonetic alphabet (declared before init: the skeleton index needs it) ---
    private val arabicPh: Map<Char, String> = mapOf(
        'ب' to "b", 'پ' to "b", 'ت' to "t", 'ث' to "θ", 'ج' to "j", 'چ' to "ʃ", 'ح' to "H", 'خ' to "x",
        'د' to "d", 'ذ' to "ð", 'ر' to "r", 'ز' to "z", 'س' to "s", 'ش' to "ʃ", 'ص' to "S", 'ض' to "D",
        'ط' to "T", 'ظ' to "Z", 'ع' to "ʕ", 'غ' to "ɣ", 'ف' to "f", 'ڤ' to "f", 'ق' to "q", 'ك' to "k",
        'ک' to "k", 'گ' to "g", 'ل' to "l", 'م' to "m", 'ن' to "n", 'ه' to "h", 'و' to "w", 'ي' to "y",
        'ى' to "A", 'ا' to "A", 'أ' to "ʔ", 'إ' to "ʔ", 'آ' to "ʔ", 'ء' to "ʔ", 'ئ' to "ʔ", 'ؤ' to "ʔ",
        // ة (taa marbuta) intentionally omitted: silent, contributes nothing.
    )
    private val dropPh = setOf("a", "i", "u", "A")
    private val foldPh = mapOf(
        "T" to "t", "θ" to "t", "S" to "s", "D" to "d", "ð" to "d", "Z" to "z",
        "q" to "ʔ", "H" to "h", "I" to "y", "U" to "w",
    )

    init {
        for (e in entries) {
            byFranco.getOrPut(e.franco) { mutableListOf() }.add(e)
            arabicWeight[e.arabic] = maxOf(arabicWeight[e.arabic] ?: 0, e.weight)
            val skel = skeletonKey(arabicToPhonemes(e.arabic))
            if (skel.isNotEmpty()) bySkeleton.getOrPut(skel) { mutableListOf() }.add(e)
        }
        for (list in byFranco.values) list.sortByDescending { it.weight }
        for (list in bySkeleton.values) list.sortByDescending { it.weight }
    }

    // --- normalization ------------------------------------------------------

    private val combining = Regex("\\p{M}+")
    private val apostrophes = Regex("[’`´]")
    private val runs = Regex("(.)\\1{2,}")
    private val arabicScript = Regex("[\\u0600-\\u06FF]")
    private val francoChars = Regex("[a-z2356789]")

    fun normalize(input: String): String {
        var s = input.lowercase()
        s = Normalizer.normalize(s, Normalizer.Form.NFKD).replace(combining, "")
        s = s.replace(apostrophes, "'")
        s = runs.replace(s) { m -> m.groupValues[1] + m.groupValues[1] }
        return s
    }

    fun looksLikeFranco(token: String): Boolean {
        val norm = normalize(token)
        if (arabicScript.containsMatchIn(norm)) return false
        return francoChars.containsMatchIn(norm)
    }

    // --- layer 1: rule-based transliteration --------------------------------

    private fun tokenize(norm: String): List<Rule> {
        val out = ArrayList<Rule>()
        var i = 0
        while (i < norm.length) {
            var matched: Rule? = null
            var len = minOf(maxRuleLen, norm.length - i)
            while (len >= 1) {
                val rule = ruleByKey[norm.substring(i, i + len)]
                if (rule != null) {
                    matched = rule
                    i += len
                    break
                }
                len--
            }
            if (matched == null) {
                val ch = norm[i].toString()
                out.add(Rule(ch, listOf(ch), "consonant")) // passthrough
                i += 1
            } else {
                out.add(matched)
            }
        }
        return out
    }

    private fun optionsFor(g: Rule, idx: Int, total: Int): List<String> {
        val isInitial = idx == 0
        val isFinal = idx == total - 1
        if (g.type == "vowel") {
            if (isInitial) return when (g.latin) {
                "a" -> listOf("ا", "أ")
                "e", "i" -> listOf("ا", "إ", "اي")
                else -> listOf("او", "أ", "ا")
            }
            if (isFinal) return when (g.latin) {
                "a" -> listOf("ا", "ة", "")
                "e" -> listOf("ه", "ي", "")
                "i" -> listOf("ي")
                else -> listOf("و")
            }
            return g.arabic // medial defaults from the table
        }
        if (g.latin == "h" && isFinal) return listOf("ه", "ة", "ح")
        return g.arabic.take(3)
    }

    private fun dedupe(items: List<String>): List<String> = LinkedHashSet(items).toList()

    fun transliterate(token: String, max: Int = 24): List<String> {
        val norm = normalize(token).trim()
        if (norm.isEmpty()) return emptyList()
        val graphemes = tokenize(norm)
        var beam = mutableListOf("")
        graphemes.forEachIndexed { idx, g ->
            val options = optionsFor(g, idx, graphemes.size)
            val next = ArrayList<String>(beam.size * options.size)
            for (partial in beam) for (o in options) next.add(partial + o)
            beam = dedupe(next).take(BEAM_CAP).toMutableList()
        }
        return dedupe(beam.filter { it.isNotEmpty() }).take(max)
    }

    // --- layer 2: dictionary ------------------------------------------------

    fun lookup(token: String): List<DictEntry> = byFranco[normalize(token)] ?: emptyList()

    fun prefixLookup(prefix: String, limit: Int = 8): List<DictEntry> {
        val key = normalize(prefix)
        if (key.isEmpty()) return emptyList()
        val hits = ArrayList<DictEntry>()
        for ((franco, list) in byFranco) {
            if (franco != key && franco.startsWith(key)) hits.addAll(list)
        }
        return hits.sortedByDescending { it.weight }.take(limit)
    }

    // --- phonetic layer -----------------------------------------------------
    // Arabic is largely phonemic and root-based: short vowels go unwritten and
    // Franco-confusable letters (s↔ص, t↔ط, h↔ه/ح, q↔ء) are phonetically close.
    // We transcribe both Franco and Arabic into one phoneme alphabet and match
    // on a reduced consonant skeleton, collapsing every spelling variant of a
    // word onto one key. Mirrors engine/src/phonetics.ts.

    fun arabicToPhonemes(text: String): List<String> {
        val out = ArrayList<String>()
        for (ch in text) arabicPh[ch]?.let { out.add(it) } // diacritics & ة fall through
        return out
    }

    fun francoToPhonemes(token: String): List<String> {
        val norm = normalize(token).trim()
        if (norm.isEmpty()) return emptyList()
        val out = ArrayList<String>()
        tokenize(norm).forEachIndexed { idx, rule ->
            val isInitial = idx == 0
            when (rule.type) {
                "vowel" -> if (isInitial) out.add("ʔ") else when (rule.latin) {
                    "i" -> out.add("y")
                    "o", "u" -> out.add("w")
                    else -> out.add("a")
                }
                "long" -> { if (isInitial) out.add("ʔ"); out.add(longVowel(rule.latin)) }
                "hamza" -> out.add("ʔ")
                else -> for (ph in arabicToPhonemes(rule.arabic.firstOrNull() ?: "")) out.add(ph)
            }
        }
        return out
    }

    private fun longVowel(latin: String): String = when (latin[0]) {
        'a' -> "A"
        'o', 'u', 'w' -> "U"
        else -> "I"
    }

    fun skeletonKey(phonemes: List<String>): String {
        val out = ArrayList<String>()
        for (p in phonemes) {
            if (p in dropPh) continue
            val folded = foldPh[p] ?: p
            if (out.isEmpty() || out.last() != folded) out.add(folded) // de-geminate
        }
        return out.joinToString("")
    }

    fun phoneticLookup(token: String, limit: Int = 6): List<DictEntry> {
        val skel = skeletonKey(francoToPhonemes(token))
        if (skel.isEmpty()) return emptyList()
        val hits = bySkeleton[skel] ?: return emptyList()
        val seen = HashSet<String>()
        val out = ArrayList<DictEntry>()
        for (e in hits) {
            if (seen.add(e.arabic)) out.add(e)
            if (out.size >= limit) break
        }
        return out
    }

    private val nearGroups = listOf(
        setOf("t", "T", "θ"), setOf("s", "S"), setOf("d", "D", "ð"), setOf("z", "Z"),
        setOf("ʔ", "q"), setOf("k", "q"), setOf("h", "H"), setOf("y", "I"), setOf("w", "U"),
        setOf("a", "i", "u"),
    )
    private val shortVowels = setOf("a", "i", "u")
    private fun sameGroup(x: String, y: String) = nearGroups.any { it.contains(x) && it.contains(y) }
    private fun subCost(x: String, y: String) = if (x == y) 0.0 else if (sameGroup(x, y)) 0.25 else 1.0
    private fun indelCost(x: String) = if (x in shortVowels || x == "ʔ") 0.3 else 1.0

    fun phoneticDistance(a: List<String>, b: List<String>): Double {
        val m = a.size
        val n = b.size
        val dp = Array(m + 1) { DoubleArray(n + 1) }
        for (i in 1..m) dp[i][0] = dp[i - 1][0] + indelCost(a[i - 1])
        for (j in 1..n) dp[0][j] = dp[0][j - 1] + indelCost(b[j - 1])
        for (i in 1..m) for (j in 1..n) {
            dp[i][j] = minOf(
                dp[i - 1][j] + indelCost(a[i - 1]),
                dp[i][j - 1] + indelCost(b[j - 1]),
                dp[i - 1][j - 1] + subCost(a[i - 1], b[j - 1]),
            )
        }
        return dp[m][n]
    }

    // --- combined ranking ---------------------------------------------------

    fun suggest(
        token: String,
        limit: Int = 6,
        includeLiteral: Boolean = true,
        includePrefix: Boolean = true,
    ): List<Suggestion> {
        val norm = normalize(token).trim()
        if (norm.isEmpty()) return emptyList()

        val best = LinkedHashMap<String, Suggestion>()
        fun add(text: String, score: Int, source: String) {
            if (text.isEmpty()) return
            val existing = best[text]
            if (existing == null || score > existing.score) best[text] = Suggestion(text, score, source)
        }

        for (e in lookup(norm)) add(e.arabic, DICT_BASE + e.weight, "dictionary")

        // Phonetic skeleton matches — resolve unseen spellings of known words,
        // penalised by phonetic distance so a closer-sounding word ranks higher.
        val inputPh = francoToPhonemes(norm)
        for (e in phoneticLookup(norm)) {
            val dist = phoneticDistance(inputPh, arabicToPhonemes(e.arabic))
            add(e.arabic, PHONETIC_BASE + e.weight - Math.round(dist * 15).toInt(), "phonetic")
        }

        if (includePrefix) for (e in prefixLookup(norm)) add(e.arabic, PREFIX_BASE + e.weight, "prefix")

        val rules = transliterate(norm, 20)
        rules.forEachIndexed { i, ar ->
            val known = arabicWeight[ar]
            val score = if (known != null) RULE_KNOWN + known
            else maxOf(RULE_FLOOR, RULE_TOP - i * RULE_DECAY)
            add(ar, score, "rule")
        }

        if (includeLiteral) add(token, LITERAL, "literal")

        val ranked = best.values.sortedByDescending { it.score }
        if (includeLiteral) {
            val literal = ranked.firstOrNull { it.source == "literal" }
            val rest = ranked.filter { it.source != "literal" }
            if (literal != null) return rest.take(maxOf(0, limit - 1)) + literal
        }
        return ranked.take(limit)
    }

    /** The single best Arabic rendering, for live composing-text display. */
    fun best(token: String): String =
        suggest(token, limit = 1, includeLiteral = false, includePrefix = false).firstOrNull()?.text ?: token

    companion object {
        private const val BEAM_CAP = 64
        private const val DICT_BASE = 1000
        private const val PHONETIC_BASE = 700
        private const val PREFIX_BASE = 500
        private const val RULE_KNOWN = 300
        private const val RULE_TOP = 200
        private const val RULE_FLOOR = 50
        private const val RULE_DECAY = 8
        private const val LITERAL = 10

        fun fromAssets(context: Context): FrankoEngine {
            val rules = parseRules(context.assets.open("franko_rules.json").bufferedReader().use { it.readText() })
            val dict = parseDict(context.assets.open("franko_dict.json").bufferedReader().use { it.readText() })
            return FrankoEngine(rules, dict)
        }

        private fun parseRules(json: String): List<Rule> {
            val arr = JSONArray(json)
            val out = ArrayList<Rule>(arr.length())
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                val a = o.getJSONArray("arabic")
                val opts = ArrayList<String>(a.length())
                for (j in 0 until a.length()) opts.add(a.getString(j))
                out.add(Rule(o.getString("latin"), opts, o.getString("type")))
            }
            return out
        }

        private fun parseDict(json: String): List<DictEntry> {
            val arr = JSONArray(json)
            val out = ArrayList<DictEntry>(arr.length())
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                out.add(DictEntry(o.getString("franco"), o.getString("arabic"), o.getInt("weight")))
            }
            return out
        }
    }
}
