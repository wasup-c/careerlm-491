import type {
  JobEmploymentType,
  JobExperienceLevel,
  JobOpportunity,
  JobSearchQuery,
  JobWorkplaceType,
} from "./domain";
import { JobValidationError } from "./errors";
import type { JobProvider, JobProviderFetch } from "./provider";
import {
  JobProviderError,
  JobProviderMalformedResponseError,
  JobProviderRateLimitError,
  JobProviderTimeoutError,
  JobProviderUnavailableError,
} from "./provider-errors";
import { normalizeJobOpportunity, normalizeJobSearchQuery } from "./validation";

/**
 * The Muse public jobs API. No API key is required (500 requests/hour).
 *
 * Unlike Jobicy, The Muse lists on-site and hybrid jobs at real US
 * locations, so CareerLM uses it for the Hybrid and On-site filters.
 */
export const MUSE_PUBLIC_JOBS_URL = "https://www.themuse.com/api/public/jobs";

export const DEFAULT_MUSE_TIMEOUT_MS = 8_000;

/** The Muse returns 20 jobs per page; this caps one search at 5 requests. */
export const DEFAULT_MUSE_MAX_PAGES = 5;

export interface MuseJobProviderOptions {
  fetchImpl?: JobProviderFetch;
  baseUrl?: string;
  timeoutMs?: number;
  maxPages?: number;
  now?: () => Date;
}

/** The Muse's level filter values for each CareerLM experience level. */
const MUSE_LEVELS: Partial<Record<JobExperienceLevel, string[]>> = {
  entry: ["Entry Level"],
  mid: ["Mid Level"],
  senior: ["Senior Level"],
  lead: ["management"],
  executive: ["management"],
};

/**
 * Keywords that map to a Muse job category. The Muse has no keyword search,
 * so narrowing by category makes it far more likely that the newest pages
 * contain matching jobs. Keywords that match no rule search all categories.
 */
const MUSE_CATEGORY_RULES: { pattern: RegExp; category: string }[] = [
  { pattern: /\b(software|developer|programmer|front[- ]?end|back[- ]?end|full[- ]?stack|web dev)/i, category: "Software Engineering" },
  { pattern: /\bdata (scien|engineer)|machine learning|\bml\b/i, category: "Data Science" },
  { pattern: /\bdata analy|business analy|\banalytics\b/i, category: "Data and Analytics" },
  { pattern: /\b(designer|design|ux|ui)\b/i, category: "Design and UX" },
  { pattern: /\bproduct manag/i, category: "Product Management" },
  { pattern: /\bmarketing\b/i, category: "Marketing" },
  { pattern: /\bsales\b/i, category: "Sales" },
  { pattern: /\bcustomer (service|support|success)\b/i, category: "Customer Service" },
  { pattern: /\b(it support|help ?desk|system administrator|sysadmin)\b/i, category: "IT" },
];

const US_STATES: Record<string, string> = {
  alabama: "al", alaska: "ak", arizona: "az", arkansas: "ar", california: "ca",
  colorado: "co", connecticut: "ct", delaware: "de", florida: "fl", georgia: "ga",
  hawaii: "hi", idaho: "id", illinois: "il", indiana: "in", iowa: "ia",
  kansas: "ks", kentucky: "ky", louisiana: "la", maine: "me", maryland: "md",
  massachusetts: "ma", michigan: "mi", minnesota: "mn", mississippi: "ms",
  missouri: "mo", montana: "mt", nebraska: "ne", nevada: "nv",
  "new hampshire": "nh", "new jersey": "nj", "new mexico": "nm", "new york": "ny",
  "north carolina": "nc", "north dakota": "nd", ohio: "oh", oklahoma: "ok",
  oregon: "or", pennsylvania: "pa", "rhode island": "ri", "south carolina": "sc",
  "south dakota": "sd", tennessee: "tn", texas: "tx", utah: "ut", vermont: "vt",
  virginia: "va", washington: "wa", "west virginia": "wv", wisconsin: "wi",
  wyoming: "wy", "district of columbia": "dc",
};

const REMOTE_LOCATION = /flexible|remote/i;

interface MuseJob {
  id: string;
  title: string;
  company: string;
  contentsText: string;
  locations: string[];
  levels: string[];
  categories: string[];
  url: string;
  publishedAt?: string;
}

/**
 * Searches The Muse and returns CareerLM job opportunities.
 *
 * The Muse has no keyword or hybrid filters, so this adapter:
 * - narrows by category and level on The Muse's side,
 * - matches keywords against each job's title and categories (case-insensitive),
 * - classifies each job as remote, hybrid or on-site from its locations,
 *   title and description,
 * - filters by location, workplace, job type and level on CareerLM's side.
 */
export class MuseJobProvider implements JobProvider {
  private readonly fetchImpl: JobProviderFetch;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxPages: number;
  private readonly now: () => Date;

  constructor(options: MuseJobProviderOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.baseUrl = options.baseUrl ?? MUSE_PUBLIC_JOBS_URL;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_MUSE_TIMEOUT_MS;
    this.maxPages = options.maxPages ?? DEFAULT_MUSE_MAX_PAGES;
    this.now = options.now ?? (() => new Date());
  }

  async searchJobs(query: JobSearchQuery): Promise<JobOpportunity[]> {
    const normalized = normalizeJobSearchQuery(query);
    const keywordTokens = tokenize(normalized.keywords);
    const category = categoryFor(normalized.keywords);
    const results: JobOpportunity[] = [];

    for (let page = 0; page < this.maxPages; page += 1) {
      const { jobs, pageCount } = await this.fetchPage(
        this.buildRequestUrl(normalized, category, page),
      );

      for (const job of jobs) {
        const opportunity = this.toOpportunity(job);

        if (
          opportunity &&
          matchesKeywords(job, keywordTokens) &&
          matchesLocation(job, normalized.location) &&
          matchesFilter(opportunity.workplaceType, normalized.workplaceTypes) &&
          matchesFilter(opportunity.employmentType, normalized.employmentTypes) &&
          matchesFilter(opportunity.experienceLevel, normalized.experienceLevels)
        ) {
          results.push(opportunity);
        }

        if (results.length >= normalized.limit) {
          return results;
        }
      }

      if (page + 1 >= pageCount) {
        break;
      }
    }

    return results;
  }

  private buildRequestUrl(
    query: JobSearchQuery,
    category: string | undefined,
    page: number,
  ): URL {
    const url = new URL(this.baseUrl);
    url.searchParams.set("page", String(page));
    url.searchParams.set("descending", "true");

    if (category) {
      url.searchParams.set("category", category);
    }

    const levels = new Set<string>();
    for (const level of query.experienceLevels) {
      for (const museLevel of MUSE_LEVELS[level] ?? []) {
        levels.add(museLevel);
      }
    }
    // Internships are a level on The Muse. Ask for them alongside any chosen
    // levels, or alone when Internship is the only job type selected.
    const onlyInternships =
      query.employmentTypes.length === 1 && query.employmentTypes[0] === "internship";
    if (query.employmentTypes.includes("internship") && (levels.size > 0 || onlyInternships)) {
      levels.add("Internship");
    }
    for (const level of levels) {
      url.searchParams.append("level", level);
    }

    return url;
  }

  private async fetchPage(url: URL): Promise<{ jobs: MuseJob[]; pageCount: number }> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });

      if (response.status === 429) {
        throw new JobProviderRateLimitError();
      }
      if (!response.ok) {
        throw new JobProviderUnavailableError();
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new JobProviderMalformedResponseError();
      }

      return readPage(payload);
    } catch (error) {
      if (error instanceof JobProviderError) {
        throw error;
      }
      if (error instanceof Error && error.name === "AbortError") {
        throw new JobProviderTimeoutError();
      }
      throw new JobProviderUnavailableError();
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /** Returns undefined for a job record that fails CareerLM validation. */
  private toOpportunity(job: MuseJob): JobOpportunity | undefined {
    try {
      return normalizeJobOpportunity({
        providerJobId: job.id,
        title: job.title,
        company: job.company,
        location: summarizeLocations(job.locations),
        workplaceType: classifyWorkplace(job),
        description: job.contentsText || undefined,
        employmentType: classifyEmployment(job),
        experienceLevel: classifyExperience(job.levels),
        skills: [],
        applicationUrl: job.url,
        source: "The Muse",
        postedAt: job.publishedAt,
        retrievedAt: this.now().toISOString(),
      });
    } catch (error) {
      if (error instanceof JobValidationError) {
        return undefined;
      }
      throw error;
    }
  }
}

function readPage(payload: unknown): { jobs: MuseJob[]; pageCount: number } {
  if (!isRecord(payload) || !Array.isArray(payload.results)) {
    throw new JobProviderMalformedResponseError();
  }

  const pageCount =
    typeof payload.page_count === "number" && Number.isFinite(payload.page_count)
      ? payload.page_count
      : 1;

  const jobs: MuseJob[] = [];
  for (const raw of payload.results) {
    const job = readJob(raw);
    if (job) {
      jobs.push(job);
    }
  }

  return { jobs, pageCount };
}

/** Skips (returns undefined for) records missing the fields CareerLM needs. */
function readJob(raw: unknown): MuseJob | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }

  const id = typeof raw.id === "number" || typeof raw.id === "string" ? String(raw.id) : "";
  const title = typeof raw.name === "string" ? raw.name.trim() : "";
  const company = isRecord(raw.company) && typeof raw.company.name === "string"
    ? raw.company.name.trim()
    : "";
  const url = isRecord(raw.refs) && typeof raw.refs.landing_page === "string"
    ? raw.refs.landing_page
    : "";

  if (!id || !title || !company || !url) {
    return undefined;
  }

  return {
    id,
    title,
    company,
    url,
    contentsText: typeof raw.contents === "string" ? htmlToPlainText(raw.contents) : "",
    locations: names(raw.locations),
    levels: names(raw.levels, "short_name"),
    categories: names(raw.categories),
    publishedAt: typeof raw.publication_date === "string" ? raw.publication_date : undefined,
  };
}

function names(value: unknown, key = "name"): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((item) => {
    if (!isRecord(item)) return [];
    const preferred = item[key];
    const fallback = item.name;
    const name = typeof preferred === "string" ? preferred : fallback;
    return typeof name === "string" && name.trim() ? [name.trim()] : [];
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .filter((token) => token.length > 1);
}

export function categoryFor(keywords: string): string | undefined {
  return MUSE_CATEGORY_RULES.find((rule) => rule.pattern.test(keywords))?.category;
}

/** Every keyword must appear in the job title or its categories, ignoring case. */
function matchesKeywords(job: MuseJob, tokens: string[]): boolean {
  if (tokens.length === 0) {
    return true;
  }
  const haystack = `${job.title} ${job.categories.join(" ")}`.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

/**
 * Case-insensitive location match. "California", "CA" and "Los Angeles"
 * all match "Los Angeles, CA"; "Remote" matches "Flexible / Remote".
 */
export function matchesLocation(job: Pick<MuseJob, "locations">, location?: string): boolean {
  const wanted = location?.trim().toLowerCase();
  if (!wanted || wanted === "usa" || wanted === "us" || wanted === "united states") {
    return true;
  }

  const stateCode = US_STATES[wanted] ?? (wanted.length === 2 ? wanted : undefined);

  return job.locations.some((name) => {
    const place = name.toLowerCase();
    if (place.includes(wanted)) return true;
    if (stateCode && place.endsWith(`, ${stateCode}`)) return true;
    return wanted === "remote" && REMOTE_LOCATION.test(place);
  });
}

function matchesFilter<T extends string>(value: T | undefined, wanted: T[]): boolean {
  return wanted.length === 0 || (value !== undefined && wanted.includes(value));
}

/**
 * The Muse has no hybrid field. A job is hybrid when its title, location or
 * description says so; remote when every location is "Flexible / Remote";
 * otherwise on-site at its listed locations.
 */
export function classifyWorkplace(
  job: Pick<MuseJob, "title" | "locations" | "contentsText">,
): JobWorkplaceType {
  const hybrid = /\bhybrid\b/i;
  // In descriptions, only phrases about the work arrangement count, so
  // "hybrid cloud" doesn't make a job hybrid.
  const hybridArrangement =
    /\bhybrid (role|position|schedule|work|working|model|environment|workplace|arrangement|opportunity)\b|\b\d (days?|x) (per|a|each) week in (the )?office\b/i;
  if (
    hybrid.test(job.title) ||
    job.locations.some((name) => hybrid.test(name)) ||
    hybridArrangement.test(job.contentsText)
  ) {
    return "hybrid";
  }
  if (job.locations.length > 0 && job.locations.every((name) => REMOTE_LOCATION.test(name))) {
    return "remote";
  }
  return job.locations.length > 0 ? "on-site" : "unspecified";
}

/** Job type from The Muse level (internship), then the title, then the description. */
export function classifyEmployment(
  job: Pick<MuseJob, "title" | "levels" | "contentsText">,
): JobEmploymentType | undefined {
  if (job.levels.some((level) => /intern/i.test(level))) {
    return "internship";
  }
  return employmentFromText(job.title) ?? employmentFromText(job.contentsText);
}

function employmentFromText(text: string): JobEmploymentType | undefined {
  if (/\bintern(ship)?\b/i.test(text)) return "internship";
  if (/\bpart[- ]time\b/i.test(text)) return "part-time";
  if (/\b(contract|contractor|freelance)\b/i.test(text)) return "contract";
  if (/\bfull[- ]time\b/i.test(text)) return "full-time";
  return undefined;
}

export function classifyExperience(levels: string[]): JobExperienceLevel | undefined {
  const joined = levels.join(" ").toLowerCase();
  if (/senior/.test(joined)) return "senior";
  if (/management|manager/.test(joined)) return "lead";
  if (/\bmid/.test(joined)) return "mid";
  if (/entry|intern/.test(joined)) return "entry";
  return undefined;
}

/** "Los Angeles, CA" or "Los Angeles, CA +2 more". */
function summarizeLocations(locations: string[]): string | undefined {
  if (locations.length === 0) return undefined;
  const [first, ...rest] = locations;
  return rest.length > 0 ? `${first} +${rest.length} more` : first;
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
