package com.frankme.ime

import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.inputmethodservice.InputMethodService
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.TextView

/**
 * FrankMe IME — a standalone Android keyboard that transliterates Franco-Arabic
 * (Arabizi / "Franko") to Arabic script as you type.
 *
 * Flow (mirrors Microsoft Maren / GBoard transliteration):
 *   keystroke -> append to the Franco buffer -> engine.best() shown as
 *   underlined composing text -> engine.suggest() fills the candidate strip ->
 *   Space / Enter commits the top candidate, tapping a chip commits that one.
 */
class FrankoImeService : InputMethodService() {

    private lateinit var engine: FrankoEngine
    private val composing = StringBuilder()
    private var transliterate = true

    private lateinit var candidateBar: LinearLayout
    private lateinit var candidateScroll: HorizontalScrollView

    // --- palette (matches the web demo) ---
    private val cKey = Color.parseColor("#2E1648")
    private val cKeySpecial = Color.parseColor("#3A1D5C")
    private val cAccent = Color.parseColor("#7C3AED")
    private val cAccentLight = Color.parseColor("#B06CF0")
    private val cText = Color.parseColor("#F3ECFB")
    private val cBoard = Color.parseColor("#160A22")
    private val cGood = Color.parseColor("#5BE3A7")

    override fun onCreate() {
        super.onCreate()
        engine = FrankoEngine.fromAssets(this)
    }

    override fun onCreateInputView(): View {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(cBoard)
            setPadding(dp(4), dp(6), dp(4), dp(8))
        }

        candidateBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        candidateScroll = HorizontalScrollView(this).apply {
            isHorizontalScrollBarEnabled = false
            layoutParams = LinearLayout.LayoutParams(MATCH, dp(48))
            addView(candidateBar)
        }
        root.addView(candidateScroll)
        root.addView(buildKeyboard())
        renderCandidates(emptyList())
        return root
    }

    override fun onStartInputView(info: EditorInfo, restarting: Boolean) {
        super.onStartInputView(info, restarting)
        composing.setLength(0)
        // Never transliterate sensitive / non-text fields.
        val cls = info.inputType and InputType.TYPE_MASK_CLASS
        val variation = info.inputType and InputType.TYPE_MASK_VARIATION
        val password = variation == InputType.TYPE_TEXT_VARIATION_PASSWORD ||
            variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD ||
            variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD
        transliterate = !(cls == InputType.TYPE_CLASS_NUMBER ||
            cls == InputType.TYPE_CLASS_PHONE ||
            cls == InputType.TYPE_CLASS_DATETIME || password)
        renderCandidates(emptyList())
    }

    override fun onFinishInput() {
        super.onFinishInput()
        composing.setLength(0)
    }

    // --- key handling -------------------------------------------------------

    private fun onChar(ch: String) {
        val ic = currentInputConnection ?: return
        if (!transliterate) {
            ic.commitText(ch, 1)
            return
        }
        // Punctuation (",", "." …) ends the current word. The apostrophe is a
        // Franco modifier (3' -> غ), so it stays part of the buffer.
        if (ch != "'" && !engine.looksLikeFranco(ch)) {
            if (composing.isNotEmpty()) {
                val top = currentSuggestions().firstOrNull()?.text ?: composing.toString()
                commitChosen(top, trailingSpace = false)
            }
            ic.commitText(ch, 1)
            return
        }
        composing.append(ch)
        ic.setComposingText(engine.best(composing.toString()), 1)
        refreshCandidates()
    }

    private fun onSpace() {
        val ic = currentInputConnection ?: return
        if (composing.isNotEmpty()) {
            val top = currentSuggestions().firstOrNull()?.text ?: composing.toString()
            commitChosen(top, trailingSpace = true)
        } else {
            ic.commitText(" ", 1)
        }
    }

    private fun onBackspace() {
        val ic = currentInputConnection ?: return
        if (composing.isNotEmpty()) {
            composing.deleteCharAt(composing.length - 1)
            if (composing.isEmpty()) {
                ic.commitText("", 1) // finalize the (now empty) composing region
                renderCandidates(emptyList())
            } else {
                ic.setComposingText(engine.best(composing.toString()), 1)
                refreshCandidates()
            }
        } else {
            ic.deleteSurroundingText(1, 0)
        }
    }

    private fun onEnter() {
        val ic = currentInputConnection ?: return
        if (composing.isNotEmpty()) {
            val top = currentSuggestions().firstOrNull()?.text ?: composing.toString()
            commitChosen(top, trailingSpace = false)
        }
        // Respect the editor's requested action (Send/Search/Go) if any.
        val action = currentInputEditorInfo?.imeOptions ?: 0
        when (action and EditorInfo.IME_MASK_ACTION) {
            EditorInfo.IME_ACTION_NONE, EditorInfo.IME_ACTION_UNSPECIFIED ->
                ic.commitText("\n", 1)
            else -> ic.performEditorAction(action and EditorInfo.IME_MASK_ACTION)
        }
    }

    private fun commitChosen(text: String, trailingSpace: Boolean) {
        val ic = currentInputConnection ?: return
        ic.commitText(if (trailingSpace) "$text " else text, 1) // replaces composing region
        composing.setLength(0)
        renderCandidates(emptyList())
    }

    private fun toggleMode() {
        transliterate = !transliterate
        if (!transliterate && composing.isNotEmpty()) {
            currentInputConnection?.commitText(composing.toString(), 1)
            composing.setLength(0)
        }
        renderCandidates(emptyList())
    }

    // --- candidates ---------------------------------------------------------

    private fun currentSuggestions(): List<Suggestion> =
        if (transliterate && composing.isNotEmpty()) engine.suggest(composing.toString(), limit = 8) else emptyList()

    private fun refreshCandidates() = renderCandidates(currentSuggestions())

    private fun renderCandidates(items: List<Suggestion>) {
        candidateBar.removeAllViews()
        if (items.isEmpty()) {
            val hint = TextView(this).apply {
                text = if (transliterate) "FrankMe — type Franko (ezayak, 7abibi, 5alas)" else "Direct mode (ع off)"
                setTextColor(Color.parseColor("#B9A7D6"))
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                setPadding(dp(12), 0, dp(12), 0)
                gravity = Gravity.CENTER_VERTICAL
            }
            candidateBar.addView(hint)
            return
        }
        items.forEachIndexed { i, s ->
            candidateBar.addView(chip(s, i == 0))
        }
    }

    private fun chip(s: Suggestion, top: Boolean): View {
        val accent = when (s.source) {
            "dictionary" -> cGood
            "phonetic" -> Color.parseColor("#4FD6E0")
            "prefix" -> Color.parseColor("#F5C451")
            "literal" -> Color.parseColor("#6B5A86")
            else -> cAccentLight
        }
        return TextView(this).apply {
            text = s.text
            setTextColor(if (top) Color.WHITE else cText)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, if (s.source == "literal") 15f else 20f)
            gravity = Gravity.CENTER
            setPadding(dp(16), dp(6), dp(16), dp(6))
            background = rounded(if (top) cAccent else cKeySpecial, dp(10), if (top) cAccent else accent)
            val lp = LinearLayout.LayoutParams(WRAP, MATCH).apply { setMargins(dp(4), dp(6), dp(4), dp(6)) }
            layoutParams = lp
            setOnClickListener { commitChosen(s.text, trailingSpace = true) }
        }
    }

    // --- keyboard view ------------------------------------------------------

    private fun buildKeyboard(): View {
        val board = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        // Signature Franco digits, then QWERTY.
        board.addView(row(listOf("2", "3", "5", "6", "7", "8", "9", "'")))
        board.addView(row("q w e r t y u i o p".split(" ")))
        board.addView(row("a s d f g h j k l".split(" ")))
        board.addView(
            rowWithSpecials(
                "z x c v b n m".split(" "),
                leading = special("⌫", 1.5f) { onBackspace() },
            ),
        )
        board.addView(bottomRow())
        return board
    }

    private fun row(keys: List<String>): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(MATCH, WRAP)
            for (k in keys) addView(charKey(k, 1f))
        }

    private fun rowWithSpecials(keys: List<String>, leading: View): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(MATCH, WRAP)
            for (k in keys) addView(charKey(k, 1f))
            addView(leading)
        }

    private fun bottomRow(): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(MATCH, WRAP)
            addView(special("ع/A", 1.6f) { toggleMode() })
            addView(charKey(",", 1f))
            addView(special("مسافة ⎵", 4f) { onSpace() })
            addView(charKey(".", 1f))
            addView(special("⏎", 1.6f) { onEnter() })
        }

    private fun charKey(label: String, weight: Float): Button =
        keyButton(label, weight, cKey) {
            // The apostrophe is a Franco modifier (3' -> غ); treat like a char.
            onChar(label)
        }

    private fun special(label: String, weight: Float, action: () -> Unit): Button =
        keyButton(label, weight, cKeySpecial, action)

    private fun keyButton(label: String, weight: Float, bg: Int, action: () -> Unit): Button =
        Button(this).apply {
            text = label
            isAllCaps = false
            setTextColor(cText)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            background = rounded(bg, dp(8), cKeySpecial)
            stateListAnimator = null
            val lp = LinearLayout.LayoutParams(0, dp(52), weight).apply { setMargins(dp(3), dp(3), dp(3), dp(3)) }
            layoutParams = lp
            setOnClickListener { action() }
        }

    private fun rounded(fill: Int, radius: Int, stroke: Int): GradientDrawable =
        GradientDrawable().apply {
            setColor(fill)
            cornerRadius = radius.toFloat()
            setStroke(dp(1), stroke)
        }

    private fun dp(v: Int): Int =
        (v * resources.displayMetrics.density).toInt()

    companion object {
        private const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
        private const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT
    }
}
