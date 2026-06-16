# FrankMe — type Franko, get Arabic ⌨️ → عربي

Type **Franco-Arabic** ("Franko" / Arabizi / Arabish) on a normal Latin keyboard and
get real Arabic script — the way **Microsoft Maren** and **Yamli** do, but as a
keyboard you can use **everywhere on your phone**.

```
ezayak  → إزيك        7abibi → حبيبي        5alas  → خلاص
mesh 3aref a3mel eh   →   مش عارف اعمل إيه
```

---

## The honest answer about "a GBoard language"

The original goal was *"a GBoard language… boarded seamlessly into GBoard."*
After verifying with primary sources (see [`docs/RESEARCH_BRIEF.md`](docs/RESEARCH_BRIEF.md)):

> **You cannot add a custom language or transliteration scheme into GBoard.**
> GBoard is closed-source and exposes **no** plugin/extension API. Google's own
> `googlesamples/gboard-dev-samples` repo only lets you *read* phonetic info and
> was **archived in April 2026**. GBoard's built-in Arabic transliteration is a
> Google-internal feature — user-selectable, not developer-extensible.

The **only** sanctioned way to ship a custom typing experience on Android is a
standalone app built on `android.inputmethodservice.InputMethodService` — a
keyboard the user installs and enables once, then uses system-wide. That is
exactly how GBoard, SwiftKey, and Maren-for-Windows themselves work.

So **FrankMe is its own keyboard that works everywhere GBoard does** — not a
GBoard plugin. That's the real, achievable product, and it delivers the same
experience the goal describes.

---

## What's in here

| Path | What it is | Status |
|------|------------|--------|
| [`engine/`](engine) | **`@frankme/engine`** — the portable transliteration engine (pure TS, zero deps). The IP. | ✅ built + tested |
| [`web/`](web) | A live browser demo (Bun.serve + React). The engine runs client-side. | ✅ runs today |
| [`android/`](android) | A complete standalone **Android keyboard (IME)** in Kotlin that embeds the engine. | ✅ scaffolded — needs Android SDK to compile |
| [`docs/RESEARCH_BRIEF.md`](docs/RESEARCH_BRIEF.md) | Decision-grade engineering brief (feasibility, architecture, data assets, risks). | ✅ |

---

## Quickstart

```bash
bun install

# 1. Try it in the browser (the full Maren-style experience)
bun run web            # → http://localhost:3000

# 2. Run the engine test suite
bun test engine        # 43 tests

# 3. See the engine's accuracy on a small eval set
bun run engine/scripts/eval.ts
```

The web demo has two modes: a **Keyboard** tab (type a Franco word → pick an
Arabic candidate, IME-style) and a **Paste a phrase** tab (bulk-convert a whole
Franco sentence).

---

## How the engine works

A two-layer design — the same architecture Maren, Yamli, and Google Input Tools
all converge on (confirmed in the research brief):

1. **Rule-based transliterator** ([`transliterate.ts`](engine/src/transliterate.ts))
   — a greedy longest-match tokenizer over the Franco mapping table
   ([`mapping.ts`](engine/src/mapping.ts)), then a width-capped **beam search**
   that handles what makes Arabic hard: short vowels are usually dropped, a
   word-initial vowel becomes an alif, and one Latin letter can map to several
   Arabic letters (`s → س/ص`, `t → ت/ط`, `2 → ء/ق` …). It returns a *set* of
   candidate Arabic strings, primary first.

2. **Frequency dictionary** ([`dictionary.ts`](engine/src/dictionary.ts))
   — a curated high-frequency Egyptian/Levantine vocabulary that re-ranks the
   candidates toward the *conventional* spelling. This is what makes
   `ezayak → إزيك` land exactly right instead of a defensible-but-wrong `ازيك`.

3. **Phonetic layer** ([`phonetics.ts`](engine/src/phonetics.ts))
   — Arabic is largely phonemic and root-based, so we transcribe *both* the
   Franco input and every Arabic candidate into one phoneme alphabet, reduce
   each to a **consonant skeleton** (drop short vowels, fold the confusable
   pairs: `ط↔ت`, `ص↔س`, `ح↔ه`, `ق↔ء`, de-geminate), and match on that. This
   collapses every spelling variant of a word — *including spellings the
   dictionary has never seen* — onto the same key:
   `izzayak`, `ezzayyak`, `7abiby` all resolve correctly. A weighted phonetic
   edit distance then ranks closer-sounding words higher. Measured at **88%
   top-1 on unseen spellings** of known words (`bun run engine/scripts/eval.ts`).

`suggest(token)` fuses all three into one ranked list (dictionary → phonetic →
prefix completion → rule candidate → literal Latin fallback), which is what the
suggestion strip shows.

```ts
import { suggest, transliterateText } from "@frankme/engine";

suggest("ezayak");                  // [{text:"إزيك",source:"dictionary"}, …]
transliterateText("ana 3ayez aro7"); // "أنا عايز اروح"
```

**Single source of truth:** the Android keyboard does *not* re-implement the
data. `engine/scripts/export-android-assets.ts` exports the mapping + dictionary
as JSON into `android/app/src/main/assets/`; the Kotlin
[`FrankoEngine.kt`](android/app/src/main/java/com/frankme/ime/FrankoEngine.kt)
loads those and mirrors only the ~100-line algorithm. Grow the dictionary in TS,
re-export, and both the web demo and the keyboard update together.

### Current accuracy (honest)

`bun run engine/scripts/eval.ts`:

- **Dictionary-covered words:** 100% top-1 (a regression guard).
- **Out-of-vocabulary words (rule engine alone):** ~30% top-1 / ~60% top-3.

The OOV gap is a *ranking* problem, not a coverage one — the right Arabic word is
usually generated but out-ranked because the engine has no word-frequency signal
yet. Closing it is Phase 3 (drop in an open Arabic frequency corpus; see the
brief's data-asset table). The dictionary already covers the bulk of real chat.

---

## The Android keyboard

A complete, self-contained IME (no external keyboard fork — license-clean and
fully under our control):

- [`FrankoImeService.kt`](android/app/src/main/java/com/frankme/ime/FrankoImeService.kt)
  — `InputMethodService` with a candidate strip + Latin/Franco-digit key grid.
  Keystroke → buffer → `setComposingText(best)` (live Arabic, underlined) →
  `suggest()` fills the strip → Space/Enter or a chip tap commits via
  `commitText`. Skips transliteration on password/number fields.
- [`SetupActivity.kt`](android/app/src/main/java/com/frankme/ime/SetupActivity.kt)
  — an enable wizard (deep-links to keyboard settings + the input-method picker),
  with upfront privacy copy.

**Building it** (needs a JDK 17 + Android SDK — `scripts/setup-android-sdk.sh`
installs them headlessly):

```bash
bash scripts/setup-android-sdk.sh    # one-time toolchain
bash scripts/make-keystore.sh        # one-time signing key
bun run play:build                   # → app/build/outputs/bundle/release/app-release.aab (signed)
# or a sideloadable APK:
cd android && ./gradlew assembleDebug && adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Then open the **FrankMe** app → enable it in keyboard settings → switch to it in
any text field.

### Shipping to Google Play (`.env`-driven)

A headless publishing pipeline is wired up — **Gradle builds, Bun ships**:

```bash
bash scripts/setup-android-sdk.sh   # one-time: JDK check + SDK + Gradle wrapper
cp .env.example .env                # fill in the service-account key + signing secrets
bash scripts/make-keystore.sh       # one-time: create the upload keystore
bun run play:build                  # build the signed .aab
bun run play:publish                # upload + roll out to FRANKME_TRACK (--dry-run to validate)
```

The service-account key in `.env` drives every recurring release via the Play
Android Publisher v3 API. **One-time human gates remain** (identity, the UI-only
policy declarations, and — for *personal* accounts — a 12-tester/14-day trial;
registering as an *organization* skips that trial). The full operator playbook,
the `.env` contract, and the verified API sequence are in
[`docs/PUBLISHING.md`](docs/PUBLISHING.md).

> **Production accelerator (operator decision):** the brief recommends, for a
> shipping product, forking **HeliBoard** (GPLv3) to inherit its mature offline
> suggestion pipeline, *or* refactoring the engine into a Kotlin Multiplatform
> module so web and Android share one compiled core. The from-scratch IME here is
> the clean, dependency-free baseline; see brief §2 and §6 for the GPLv3 vs.
> closed-source trade-off.

---

## Privacy & offline

FrankMe works **100% offline** and is private *by construction*, not by promise:

- The Android app declares **no `<uses-permission>`** — not even `INTERNET`. It is
  therefore *incapable* of making a network request; there is no code path to the
  network and the OS wouldn't allow one.
- The engine, dictionary, and phonetic matcher all run **on-device** from
  bundled assets. Nothing you type is logged, stored off-device, or transmitted.
- This is also the app's Play **Data safety** declaration: *no data collected, no
  data shared.*

(The Yamli/Maren references in the engine docs are historical prior art for the
*web demo* only — they were never wired into the keyboard.)

---

## Roadmap

- **Phase 1 — engine + web demo** ✅ *(done, runs today)*
- **Phase 2 — Android IME APK** ✅ *built, signed & published to internal testing* — headless build + `.env`-driven Play publishing both working end to end.
- **Phase 3 — dictionary/LM quality** — fold in open Arabic frequency corpora (CAMeL DA list `CC BY-SA`, Wikidata lexemes `CC0`, Leipzig `arz` Egyptian `CC BY`), add weighted-Levenshtein OOV fallback, dialect selector, and per-user adaptation. Targets and licenses are tabulated in the brief.

---

## Prior art & references

- **Microsoft Maren** — the Windows IME this is modeled on (`MicrosoftMaren.msi`, 2009). https://www.ujca.cz/resources/ime/maren
- **Yamli** — the closest living analog: a rule + dictionary Arabizi→Arabic engine exposed as an embeddable web API (`yamli_api.js`). Proprietary and online-only, so it can't ship inside an offline Android IME — but it's our quality benchmark and an optional server-side enrichment for the web demo. https://www.yamli.com/
- **amasad/arabish** — a JS Arabizi transliterator; its mapping table (start/other split, vowel-collapse) informed ours. *Note: no license — we rebuilt the table as data rather than copying code.* https://github.com/amasad/arabish
- **OthmanAba/awesome-arabic** — index of Arabic NLP datasets & tools. https://github.com/OthmanAba/awesome-arabic
- **HeliBoard** — the maintained open-source AOSP-LatinIME keyboard recommended as the production fork base. https://github.com/Helium314/HeliBoard

See [`docs/RESEARCH_BRIEF.md`](docs/RESEARCH_BRIEF.md) for the full source-cited analysis and the prioritized data-asset table.

---

## License

FrankMe is free software licensed under the **GNU General Public License v3.0 or
later** — see [`LICENSE`](LICENSE). You may use, study, share, and modify it; any
distributed derivative must remain open under the same terms.

Contributions are welcome. Note that some Arabic NLP corpora referenced for the
*Phase 3* roadmap carry their own licenses (CC BY-SA, CC0, research-only) — check
`docs/RESEARCH_BRIEF.md` before bundling any of them, so the GPL release stays clean.
