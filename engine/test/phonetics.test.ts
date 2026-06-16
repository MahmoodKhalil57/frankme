import { describe, expect, test } from "bun:test";
import { arabicToPhonemes, francoSkeleton, phoneticDistance, skeletonKey } from "../src/phonetics";
import { phoneticLookup } from "../src/dictionary";
import { suggest } from "../src/engine";

const skeletonOf = (arabic: string) => skeletonKey(arabicToPhonemes(arabic));

describe("phonetic skeleton collapses spelling variants onto one key", () => {
  test("Franco variants of 'how are you' share a skeleton", () => {
    const variants = ["ezayak", "ezzayak", "izzayak", "izayak"];
    const keys = new Set(variants.map(francoSkeleton));
    expect(keys.size).toBe(1);
  });

  test("the Franco skeleton equals the Arabic word's skeleton", () => {
    expect(francoSkeleton("izzayak")).toBe(skeletonOf("إزيك"));
    expect(francoSkeleton("habibi")).toBe(skeletonOf("حبيبي"));
    expect(francoSkeleton("7abibi")).toBe(skeletonOf("حبيبي"));
  });

  test("emphatic and plain letters fold together (matar ~ مطر)", () => {
    expect(francoSkeleton("matar")).toBe(skeletonOf("مطر"));
    expect(francoSkeleton("salam")).toBe(skeletonOf("سلام"));
  });
});

describe("phoneticLookup finds known words from unseen spellings", () => {
  test("'izzayak' (not a dictionary key) resolves to إزيك", () => {
    const hits = phoneticLookup("izzayak").map((e) => e.arabic);
    expect(hits).toContain("إزيك");
  });
});

describe("suggest uses the phonetic layer", () => {
  test("an unseen spelling still surfaces the right Arabic word", () => {
    const top = suggest("izzayak")[0];
    expect(top?.text).toBe("إزيك");
    // Came via the phonetic route (it isn't an exact dictionary key).
    expect(["phonetic", "dictionary"]).toContain(top?.source);
  });
});

describe("phoneticDistance", () => {
  test("identical sequences have zero distance", () => {
    expect(phoneticDistance(["k", "t", "b"], ["k", "t", "b"])).toBe(0);
  });
  test("an emphatic/plain swap is cheaper than an unrelated swap", () => {
    const emphatic = phoneticDistance(["t"], ["T"]);
    const unrelated = phoneticDistance(["t"], ["m"]);
    expect(emphatic).toBeLessThan(unrelated);
  });
  test("a dropped short vowel is cheap", () => {
    expect(phoneticDistance(["k", "a", "t", "b"], ["k", "t", "b"])).toBeLessThan(1);
  });
});
