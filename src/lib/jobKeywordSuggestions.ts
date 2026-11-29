// Job search keyword help for the /jobs page:
// - suggestJobTitles(): job titles to pick from while typing
// - suggestKeywordCorrection(): a "Did you mean …?" spelling fix
// Both ignore capitalization. Pure functions, so they run in the browser
// with no extra requests.

export const JOB_TITLE_SUGGESTIONS: readonly string[] = [
  "Software Engineer",
  "Software Developer",
  "Frontend Developer",
  "Backend Developer",
  "Full Stack Developer",
  "Web Developer",
  "Mobile Developer",
  "iOS Developer",
  "Android Developer",
  "DevOps Engineer",
  "Cloud Engineer",
  "Site Reliability Engineer",
  "QA Engineer",
  "Test Automation Engineer",
  "Data Analyst",
  "Data Scientist",
  "Data Engineer",
  "Machine Learning Engineer",
  "Business Analyst",
  "Product Manager",
  "Project Manager",
  "Program Manager",
  "Scrum Master",
  "UX Designer",
  "UI Designer",
  "Product Designer",
  "Graphic Designer",
  "Cybersecurity Analyst",
  "Security Engineer",
  "Network Engineer",
  "Systems Administrator",
  "Database Administrator",
  "IT Support Specialist",
  "Help Desk Technician",
  "Technical Writer",
  "Solutions Architect",
  "Engineering Manager",
  "Marketing Manager",
  "Digital Marketing Specialist",
  "Content Writer",
  "Sales Representative",
  "Account Executive",
  "Customer Success Manager",
  "Customer Support Specialist",
  "Recruiter",
  "Human Resources Generalist",
  "Accountant",
  "Financial Analyst",
  "Operations Manager",
  "Registered Nurse",
  "Teacher",
];

/** Common skills and terms people search for that aren't in the titles. */
const EXTRA_TERMS = [
  "python", "java", "javascript", "typescript", "react", "node", "sql", "aws",
  "azure", "kubernetes", "docker", "linux", "excel", "tableau", "figma",
  "salesforce", "intern", "internship", "junior", "senior", "lead", "entry",
  "remote", "hybrid", "contract", "part", "time", "full", "stack", "engineering",
  "development", "design", "marketing", "sales", "support", "security", "cloud",
  "data", "analytics", "nurse", "teacher", "writer", "manager", "assistant",
];

const VOCABULARY: ReadonlySet<string> = new Set([
  ...JOB_TITLE_SUGGESTIONS.flatMap((title) => words(title)),
  ...EXTRA_TERMS,
]);

function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9+#]+/g) ?? [];
}

/**
 * Damerau-Levenshtein distance (optimal string alignment): the number of
 * single-letter insertions, deletions, substitutions or swaps of two
 * neighbouring letters needed to turn one word into the other.
 */
export function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d: number[][] = Array.from({ length: rows }, (_, i) =>
    Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );

  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }

  return d[a.length][b.length];
}

/** How many typos a word of this length may have and still be corrected. */
function allowedTypos(length: number): number {
  if (length <= 4) return 1;
  if (length <= 8) return 2;
  return 3;
}

/** The closest known word, or undefined when nothing is close enough. */
function correctWord(word: string): string | undefined {
  if (word.length < 3 || VOCABULARY.has(word) || /\d/.test(word)) {
    return undefined;
  }

  let best: string | undefined;
  let bestDistance = allowedTypos(word.length) + 1;

  for (const candidate of VOCABULARY) {
    if (Math.abs(candidate.length - word.length) >= bestDistance) continue;

    const distance = editDistance(word, candidate);
    const better =
      distance < bestDistance ||
      // On a tie, prefer a word with the same first letter.
      (distance === bestDistance && best !== undefined && candidate[0] === word[0] && best[0] !== word[0]);

    if (better) {
      best = candidate;
      bestDistance = distance;
    }
  }

  return best;
}

/**
 * "Did you mean …?" for misspelled keywords, ignoring capitalization.
 * Returns the corrected keywords in lowercase, or null when every word is
 * already known or nothing is close (so "zzqxwv" gets no suggestion).
 *
 *   "sofware engeneer" → "software engineer"
 *   "Software Engineer" → null
 */
export function suggestKeywordCorrection(keywords: string): string | null {
  const original = words(keywords);
  if (original.length === 0) return null;

  let changed = false;
  const corrected = original.map((word) => {
    const fix = correctWord(word);
    if (fix) {
      changed = true;
      return fix;
    }
    return word;
  });

  return changed ? corrected.join(" ") : null;
}

/**
 * Job titles that match what the user has typed so far, best first:
 * titles that start with it, then titles that contain it, then titles that
 * contain its spelling-corrected form. Ignores capitalization. Returns
 * nothing for fewer than 2 letters or when the input already is a title.
 */
export function suggestJobTitles(input: string, max = 4): string[] {
  const typed = words(input).join(" ");
  if (typed.length < 2) return [];
  if (JOB_TITLE_SUGGESTIONS.some((title) => title.toLowerCase() === typed)) return [];

  const corrected = suggestKeywordCorrection(typed);
  const ranked: { title: string; rank: number }[] = [];

  for (const title of JOB_TITLE_SUGGESTIONS) {
    const lower = title.toLowerCase();
    const titleWords = words(title);
    let rank: number | undefined;

    if (lower.startsWith(typed)) rank = 0;
    else if (titleWords.some((word) => word.startsWith(typed)) || lower.includes(typed)) rank = 1;
    else if (corrected && (lower.startsWith(corrected) || lower.includes(corrected))) rank = 2;
    else if (corrected && words(corrected).every((word) => titleWords.some((t) => t.startsWith(word)))) rank = 3;

    if (rank !== undefined) ranked.push({ title, rank });
  }

  return ranked
    .sort((a, b) => a.rank - b.rank)
    .slice(0, max)
    .map((entry) => entry.title);
}
