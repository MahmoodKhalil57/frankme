import { describe, expect, test } from "bun:test";
import { looksLikeFranco, normalize, transliterate, transliterateBest } from "../src/transliterate";

describe("normalize", () => {
  test("lowercases and unifies apostrophes", () => {
    expect(normalize("EZ’AYAK")).toBe("ez'ayak");
  });
  test("collapses runs of 3+ identical letters", () => {
    expect(normalize("salaaaam")).toBe("salaam");
  });
  test("strips Latin accents", () => {
    expect(normalize("café")).toBe("cafe");
  });
});

describe("single-grapheme letter mappings", () => {
  const cases: [string, string][] = [
    ["3", "ع"],
    ["5", "خ"],
    ["7", "ح"],
    ["9", "ص"],
    ["6", "ط"],
    ["sh", "ش"],
    ["kh", "خ"],
    ["gh", "غ"],
    ["th", "ث"],
    ["2", "ء"],
    ["3'", "غ"],
    ["9'", "ض"],
  ];
  for (const [latin, arabic] of cases) {
    test(`${latin} -> ${arabic}`, () => {
      expect(transliterateBest(latin)).toBe(arabic);
    });
  }
});

describe("transliterate produces a bounded, primary-first candidate set", () => {
  test("returns at least one candidate for a real token", () => {
    const cands = transliterate("kteer");
    expect(cands.length).toBeGreaterThan(0);
    expect(cands.length).toBeLessThanOrEqual(24);
  });

  test("emphatic alternates are reachable in the beam", () => {
    // 'salam' should be able to surface ص (s -> ص) somewhere in the candidates.
    const cands = transliterate("salam");
    expect(cands.some((c) => c.includes("ص"))).toBe(true);
  });

  test("a word-initial vowel becomes an alif", () => {
    expect(transliterateBest("ana")[0]).toBe("ا");
  });
});

describe("looksLikeFranco", () => {
  test("true for Latin/numeral Franco", () => {
    expect(looksLikeFranco("7abibi")).toBe(true);
    expect(looksLikeFranco("ezayak")).toBe(true);
  });
  test("false for Arabic script", () => {
    expect(looksLikeFranco("حبيبي")).toBe(false);
  });
  test("false for pure punctuation", () => {
    expect(looksLikeFranco("?!.")).toBe(false);
  });
});
