import React, { useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { suggest, transliterateText, type Suggestion } from "@frankme/engine";
import "./styles.css";

const EXAMPLES = [
  "ezayak ya basha",
  "ana 3ayez arou7 el bet",
  "el7amdulillah tamam",
  "mesh 3aref a3mel eh",
  "5alas habibi wallahi",
  "sabah el 5er ya gama3a",
];

const SOURCE_LABEL: Record<Suggestion["source"], string> = {
  dictionary: "dict",
  phonetic: "sound",
  prefix: "auto",
  rule: "rule",
  literal: "latin",
};

/** IME-style compose: type a Franco word, pick a candidate, build an Arabic line. */
function Keyboard() {
  const [committed, setCommitted] = useState<string[]>([]);
  const [composing, setComposing] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const suggestions = useMemo(
    () => (composing.trim() ? suggest(composing, { limit: 6 }) : []),
    [composing],
  );

  const focusInput = () => inputRef.current?.focus();

  function commit(text: string) {
    setCommitted((c) => [...c, text]);
    setComposing("");
    focusInput();
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      if (composing.trim()) commit(suggestions[0]?.text ?? composing);
    } else if (e.key === "Backspace" && composing === "") {
      e.preventDefault();
      setCommitted((c) => c.slice(0, -1));
    }
  }

  const line = committed.join(" ");

  return (
    <div className="panel">
      <div className="screen" dir="rtl" onClick={focusInput}>
        {line ? <span className="committed">{line}</span> : null}
        {composing ? <span className="composing" dir="ltr">{composing}</span> : null}
        {!line && !composing ? <span className="placeholder">… الرسالة تظهر هنا</span> : null}
        <span className="caret" />
      </div>

      <div className="suggestbar">
        {suggestions.length === 0 ? (
          <span className="hint">Type a Franco word — e.g. <code>ezayak</code>, <code>7abibi</code>, <code>5alas</code></span>
        ) : (
          suggestions.map((s, i) => (
            <button
              key={s.text + i}
              className={`chip chip-${s.source} ${i === 0 ? "chip-top" : ""}`}
              onClick={() => commit(s.text)}
              title={`${SOURCE_LABEL[s.source]} · score ${s.score}`}
            >
              <span className="chip-text">{s.text}</span>
              <span className="chip-src">{SOURCE_LABEL[s.source]}</span>
            </button>
          ))
        )}
      </div>

      <div className="composer">
        <input
          ref={inputRef}
          className="composer-input"
          dir="ltr"
          autoFocus
          spellCheck={false}
          autoComplete="off"
          placeholder="type here in Franko, then Space to commit the top word…"
          value={composing}
          onChange={(e) => setComposing(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <button className="btn" onClick={() => { setCommitted([]); setComposing(""); focusInput(); }}>
          clear
        </button>
      </div>
      <p className="legend">
        <b>Space</b> / <b>Enter</b> commits the top suggestion · click any chip to pick · <b>Backspace</b> on empty deletes last word
      </p>
    </div>
  );
}

/** Bulk mode: paste a whole Franco sentence, get the whole Arabic line. */
function Phrase() {
  const [text, setText] = useState(EXAMPLES[0]!);
  const arabic = useMemo(() => transliterateText(text), [text]);

  return (
    <div className="panel">
      <textarea
        className="phrase-in"
        dir="ltr"
        rows={3}
        spellCheck={false}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Paste Franco text here…"
      />
      <div className="phrase-out" dir="rtl">{arabic || <span className="placeholder">…</span>}</div>
      <div className="examples">
        {EXAMPLES.map((ex) => (
          <button key={ex} className="ex" onClick={() => setText(ex)}>{ex}</button>
        ))}
        <button
          className="btn copy"
          onClick={() => navigator.clipboard?.writeText(arabic)}
        >
          copy Arabic
        </button>
      </div>
    </div>
  );
}

function App() {
  const [tab, setTab] = useState<"keyboard" | "phrase">("keyboard");
  return (
    <div className="app">
      <header className="head">
        <h1>
          Frank<span className="me">Me</span>
        </h1>
        <p className="tag">
          Type in <b>Franko</b> (Franco-Arabic / Arabizi) on a Latin keyboard — get real Arabic.
          <br />
          <span className="ex-inline">ezayak → إزيك · 7abibi → حبيبي · 5alas → خلاص</span>
        </p>
      </header>

      <nav className="tabs">
        <button className={tab === "keyboard" ? "tab on" : "tab"} onClick={() => setTab("keyboard")}>
          ⌨︎ Keyboard
        </button>
        <button className={tab === "phrase" ? "tab on" : "tab"} onClick={() => setTab("phrase")}>
          ¶ Paste a phrase
        </button>
      </nav>

      {tab === "keyboard" ? <Keyboard /> : <Phrase />}

      <footer className="foot">
        Powered by <code>@frankme/engine</code> — rule-based transliteration + frequency dictionary,
        running entirely in your browser. This is the same engine that ships in the Android keyboard.
      </footer>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
