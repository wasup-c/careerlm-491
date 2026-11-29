import { describe, expect, it } from "vitest";

import {
  JOB_TITLE_SUGGESTIONS,
  editDistance,
  suggestJobTitles,
  suggestKeywordCorrection,
} from "./jobKeywordSuggestions";

describe("editDistance", () => {
  it("counts insertions, deletions, substitutions and swapped letters", () => {
    expect(editDistance("engineer", "engineer")).toBe(0);
    expect(editDistance("enginer", "engineer")).toBe(1);
    expect(editDistance("engineers", "engineer")).toBe(1);
    expect(editDistance("enginaer", "engineer")).toBe(1);
    expect(editDistance("sfotware", "software")).toBe(1);
    expect(editDistance("", "abc")).toBe(3);
  });
});

describe("suggestKeywordCorrection", () => {
  it.each([
    ["sofware engeneer", "software engineer"],
    ["SOFTWRE enginer", "software engineer"],
    ["data analist", "data analyst"],
    ["grafic desiner", "graphic designer"],
    ["project manger", "project manager"],
    ["pythn developer", "python developer"],
    ["front end devloper", "front end developer"],
  ])("suggests %j → %j", (typed, expected) => {
    expect(suggestKeywordCorrection(typed)).toBe(expected);
  });

  it("suggests nothing when every word is spelled right, in any capitalization", () => {
    expect(suggestKeywordCorrection("Software Engineer")).toBeNull();
    expect(suggestKeywordCorrection("software engineer")).toBeNull();
    expect(suggestKeywordCorrection("SOFTWARE ENGINEER")).toBeNull();
  });

  it("suggests nothing when no known word is close", () => {
    expect(suggestKeywordCorrection("zzqxwv")).toBeNull();
    expect(suggestKeywordCorrection("plumber")).toBeNull();
    expect(suggestKeywordCorrection("")).toBeNull();
    expect(suggestKeywordCorrection("   ")).toBeNull();
  });

  it("leaves short words and numbers alone", () => {
    expect(suggestKeywordCorrection("qa")).toBeNull();
    expect(suggestKeywordCorrection("c++ 2026")).toBeNull();
  });
});

describe("suggestJobTitles", () => {
  it("suggests titles that start with what was typed, ignoring case", () => {
    expect(suggestJobTitles("soft")).toEqual(["Software Engineer", "Software Developer"]);
    expect(suggestJobTitles("SOFT")).toEqual(["Software Engineer", "Software Developer"]);
  });

  it("suggests titles that contain a typed word", () => {
    expect(suggestJobTitles("nurse")).toEqual(["Registered Nurse"]);
    expect(suggestJobTitles("designer")).toEqual(
      expect.arrayContaining(["UX Designer", "Graphic Designer"]),
    );
  });

  it("suggests titles for a misspelled word", () => {
    expect(suggestJobTitles("sofware")).toEqual(["Software Engineer", "Software Developer"]);
    expect(suggestJobTitles("data analist")).toEqual(["Data Analyst"]);
  });

  it("returns at most the requested number of titles", () => {
    expect(suggestJobTitles("engineer").length).toBe(4);
    expect(suggestJobTitles("engineer", 2).length).toBe(2);
  });

  it("returns nothing for very short input, exact titles, or no match", () => {
    expect(suggestJobTitles("s")).toEqual([]);
    expect(suggestJobTitles("Software Engineer")).toEqual([]);
    expect(suggestJobTitles("zzqxwv")).toEqual([]);
  });

  it("only suggests titles from the known list", () => {
    for (const title of suggestJobTitles("an")) {
      expect(JOB_TITLE_SUGGESTIONS).toContain(title);
    }
  });
});
