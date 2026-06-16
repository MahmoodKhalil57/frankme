package com.frankme.ime

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.app.Activity

/**
 * Minimal enable wizard. Enabling a third-party keyboard on Android is an
 * irreducible 2-step dance (enable in Settings, then switch to it), plus the
 * OS "this keyboard can see all you type" warning — so we guide the user
 * through it and are upfront about privacy.
 */
class SetupActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#1A0C28"))
            setPadding(dp(28), dp(48), dp(28), dp(28))
        }

        root.addView(text("FrankMe", 40f, Color.parseColor("#B06CF0"), bold = true))
        root.addView(text("Type Franko (Arabizi) — get Arabic.\nezayak → إزيك", 16f, Color.parseColor("#F3ECFB")))
        root.addView(spacer(dp(28)))

        root.addView(text("1.  Enable FrankMe in your system keyboard list", 15f, Color.parseColor("#B9A7D6")))
        root.addView(
            button("Open keyboard settings") {
                startActivity(Intent(Settings.ACTION_INPUT_METHOD_SETTINGS))
            },
        )
        root.addView(spacer(dp(18)))

        root.addView(text("2.  Switch to FrankMe in any text field", 15f, Color.parseColor("#B9A7D6")))
        root.addView(
            button("Choose input method") {
                (getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).showInputMethodPicker()
            },
        )
        root.addView(spacer(dp(28)))

        root.addView(
            text(
                "Privacy: like every Android keyboard, FrankMe processes what you type to suggest words. " +
                    "FrankMe does all transliteration on-device and sends nothing off your phone.",
                12f, Color.parseColor("#8E7CB0"),
            ),
        )

        setContentView(root)
    }

    private fun text(s: String, size: Float, color: Int, bold: Boolean = false): TextView =
        TextView(this).apply {
            text = s
            setTextColor(color)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
            if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, dp(6), 0, dp(6))
        }

    private fun button(label: String, onClick: () -> Unit): Button =
        Button(this).apply {
            text = label
            isAllCaps = false
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.parseColor("#7C3AED"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            val lp = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { topMargin = dp(8) }
            layoutParams = lp
            gravity = Gravity.CENTER
            setPadding(0, dp(14), 0, dp(14))
            setOnClickListener { onClick() }
        }

    private fun spacer(h: Int) = android.view.View(this).apply {
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, h)
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()
}
