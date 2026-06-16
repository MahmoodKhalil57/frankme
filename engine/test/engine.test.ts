import { describe, expect, test } from "bun:test";
import { suggest, transliterateText, transliterateToken } from "../src/engine";

describe("suggest: dictionary lands the conventional spelling on top", () => {
  const cases: [string, string][] = [
    ["ezayak", "إزيك"],
    ["habibi", "حبيبي"],
    ["7abibi", "حبيبي"],
    ["shukran", "شكرا"],
    ["shokran", "شكرا"],
    ["5alas", "خلاص"],
    ["kteer", "كتير"],
    ["ana", "أنا"],
    ["mesh", "مش"],
    ["yalla", "يلا"],
    ["inshallah", "إن شاء الله"],
    ["tamam", "تمام"],
  ];
  for (const [franco, arabic] of cases) {
    test(`${franco} -> ${arabic}`, () => {
      const top = suggest(franco)[0];
      expect(top?.text).toBe(arabic);
      expect(top?.source).toBe("dictionary");
    });
  }
});

describe("suggest: ranking + shape", () => {
  test("returns multiple candidates, sorted by descending score", () => {
    const s = suggest("ezayak");
    expect(s.length).toBeGreaterThan(1);
    for (let i = 1; i < s.length; i++) {
      expect(s[i - 1]!.score).toBeGreaterThanOrEqual(s[i]!.score);
    }
  });

  test("includes the literal Latin token as a low-priority fallback", () => {
    const s = suggest("habibi");
    const literal = s.find((c) => c.source === "literal");
    expect(literal?.text).toBe("habibi");
    expect(literal!.score).toBeLessThan(s[0]!.score);
  });

  test("respects the limit option", () => {
    expect(suggest("ezayak", { limit: 3 }).length).toBeLessThanOrEqual(3);
  });

  test("empty / whitespace input yields nothing", () => {
    expect(suggest("   ")).toEqual([]);
  });

  test("an unknown word still yields a rule-based candidate", () => {
    const s = suggest("zzxqmoogle");
    expect(s.length).toBeGreaterThan(0);
    expect(s.some((c) => c.source === "rule")).toBe(true);
  });
});

describe("transliterateText: whole-line conversion", () => {
  test("converts a multi-word Franco phrase", () => {
    expect(transliterateText("ana 7abibi")).toBe("أنا حبيبي");
  });

  test("preserves spacing between words", () => {
    expect(transliterateText("ezayak ya 5alas")).toBe("إزيك يا خلاص");
  });

  test("preserves trailing punctuation", () => {
    expect(transliterateText("ezayak?")).toBe("إزيك?");
  });

  test("leaves already-Arabic text untouched", () => {
    expect(transliterateText("حبيبي")).toBe("حبيبي");
  });
});

describe("transliterateToken", () => {
  test("returns the top Arabic rendering without the literal fallback", () => {
    expect(transliterateToken("shukran")).toBe("شكرا");
  });
});
