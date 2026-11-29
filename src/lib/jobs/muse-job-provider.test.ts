import { describe, expect, it, vi } from "vitest";

import type { JobSearchQuery } from "./domain";
import {
  classifyEmployment,
  classifyExperience,
  classifyWorkplace,
  categoryFor,
  matchesLocation,
  MuseJobProvider,
} from "./muse-job-provider";
import type { JobProviderFetch } from "./provider";
import {
  JobProviderMalformedResponseError,
  JobProviderRateLimitError,
  JobProviderTimeoutError,
  JobProviderUnavailableError,
} from "./provider-errors";

function query(overrides: Partial<JobSearchQuery> = {}): JobSearchQuery {
  return {
    keywords: "Software Engineer",
    workplaceTypes: [],
    employmentTypes: [],
    experienceLevels: [],
    limit: 20,
    ...overrides,
  };
}

interface FakeJob {
  id?: number;
  name?: string;
  company?: string;
  locations?: string[];
  levels?: string[];
  categories?: string[];
  contents?: string;
}

function museJob(job: FakeJob = {}) {
  const levelShort: Record<string, string> = {
    "Entry Level": "entry",
    "Mid Level": "mid",
    "Senior Level": "senior",
    "Management": "management",
    "Internship": "internship",
  };
  return {
    id: job.id ?? 1,
    name: job.name ?? "Software Engineer",
    contents: job.contents ?? "<p>Build things.</p>",
    publication_date: "2026-11-20T12:00:00Z",
    company: { name: job.company ?? "Acme" },
    locations: (job.locations ?? ["Los Angeles, CA"]).map((name) => ({ name })),
    levels: (job.levels ?? ["Mid Level"]).map((name) => ({ name, short_name: levelShort[name] })),
    categories: (job.categories ?? ["Software Engineering"]).map((name) => ({ name })),
    refs: { landing_page: `https://www.themuse.com/jobs/acme/job-${job.id ?? 1}` },
  };
}

function page(results: unknown[], pageCount = 1, pageNumber = 0): Response {
  return new Response(
    JSON.stringify({ page: pageNumber, page_count: pageCount, results }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

function provider(fetchImpl: JobProviderFetch, maxPages = 5) {
  return new MuseJobProvider({
    fetchImpl,
    maxPages,
    now: () => new Date("2026-11-29T00:00:00.000Z"),
  });
}

function requestedUrl(fetchMock: ReturnType<typeof vi.fn<JobProviderFetch>>, call = 0): URL {
  return new URL(String(fetchMock.mock.calls[call][0]));
}

describe("MuseJobProvider", () => {
  it("builds a Muse request and returns an on-site job", async () => {
    const fetchMock = vi.fn<JobProviderFetch>(async () => page([museJob()]));

    const jobs = await provider(fetchMock).searchJobs(query());

    const url = requestedUrl(fetchMock);
    expect(url.origin + url.pathname).toBe("https://www.themuse.com/api/public/jobs");
    expect(url.searchParams.get("page")).toBe("0");
    expect(url.searchParams.get("category")).toBe("Software Engineering");
    expect(url.searchParams.getAll("level")).toEqual([]);

    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      providerJobId: "1",
      title: "Software Engineer",
      company: "Acme",
      location: "Los Angeles, CA",
      workplaceType: "on-site",
      experienceLevel: "mid",
      source: "The Muse",
      applicationUrl: "https://www.themuse.com/jobs/acme/job-1",
      description: "Build things.",
    });
  });

  it("matches keywords regardless of capitalization", async () => {
    const fetchMock = vi.fn<JobProviderFetch>(async () =>
      page([
        museJob({ id: 1, name: "Senior SOFTWARE Engineer" }),
        museJob({ id: 2, name: "Accountant", categories: ["Accounting"] }),
      ]),
    );

    const jobs = await provider(fetchMock).searchJobs(query({ keywords: "software ENGINEER" }));

    expect(jobs.map((job) => job.providerJobId)).toEqual(["1"]);
  });

  it("matches keywords against the job's category too", async () => {
    const fetchMock = vi.fn<JobProviderFetch>(async () =>
      page([museJob({ name: "Backend Developer", categories: ["Software Engineering"] })]),
    );

    const jobs = await provider(fetchMock).searchJobs(query({ keywords: "software" }));

    expect(jobs).toHaveLength(1);
  });

  it("sends Muse level filters for the chosen experience levels", async () => {
    const fetchMock = vi.fn<JobProviderFetch>(async () => page([]));

    await provider(fetchMock).searchJobs(
      query({ experienceLevels: ["entry", "senior"], employmentTypes: ["internship"] }),
    );

    expect(requestedUrl(fetchMock).searchParams.getAll("level")).toEqual([
      "Entry Level",
      "Senior Level",
      "Internship",
    ]);
  });

  it("asks only for internships when Internship is the only job type", async () => {
    const fetchMock = vi.fn<JobProviderFetch>(async () =>
      page([museJob({ levels: ["Internship"], name: "Software Engineering Intern" })]),
    );

    const jobs = await provider(fetchMock).searchJobs(query({ employmentTypes: ["internship"] }));

    expect(requestedUrl(fetchMock).searchParams.getAll("level")).toEqual(["Internship"]);
    expect(jobs[0]).toMatchObject({ employmentType: "internship", experienceLevel: "entry" });
  });

  it("filters by workplace type", async () => {
    const fetchMock = vi.fn<JobProviderFetch>(async () =>
      page([
        museJob({ id: 1, locations: ["Austin, TX"] }),
        museJob({ id: 2, name: "Software Engineer (Hybrid)", locations: ["Seattle, WA"] }),
        museJob({ id: 3, locations: ["Flexible / Remote"] }),
      ]),
    );

    const hybrid = await provider(fetchMock).searchJobs(query({ workplaceTypes: ["hybrid"] }));
    const onSite = await provider(fetchMock).searchJobs(query({ workplaceTypes: ["on-site"] }));

    expect(hybrid.map((job) => job.providerJobId)).toEqual(["2"]);
    expect(onSite.map((job) => job.providerJobId)).toEqual(["1"]);
  });

  it("filters by location using state names, state codes, and cities", async () => {
    const fetchMock = vi.fn<JobProviderFetch>(async () =>
      page([
        museJob({ id: 1, locations: ["Los Angeles, CA"] }),
        museJob({ id: 2, locations: ["New York, NY"] }),
      ]),
    );

    for (const location of ["California", "california", "CA", "Los Angeles"]) {
      const jobs = await provider(fetchMock).searchJobs(query({ location }));
      expect(jobs.map((job) => job.providerJobId)).toEqual(["1"]);
    }
  });

  it("filters by job type and experience level", async () => {
    const fetchMock = vi.fn<JobProviderFetch>(async () =>
      page([
        museJob({ id: 1, levels: ["Entry Level"], contents: "<p>This is a full-time role.</p>" }),
        museJob({ id: 2, levels: ["Senior Level"], contents: "<p>This is a full-time role.</p>" }),
        museJob({ id: 3, levels: ["Entry Level"], name: "Part-Time Software Engineer" }),
      ]),
    );

    const jobs = await provider(fetchMock).searchJobs(
      query({ employmentTypes: ["full-time"], experienceLevels: ["entry"] }),
    );

    expect(jobs.map((job) => job.providerJobId)).toEqual(["1"]);
  });

  it("reads more pages until it has enough jobs, up to the page cap", async () => {
    const fetchMock = vi.fn<JobProviderFetch>(async (input) => {
      const pageNumber = Number(new URL(String(input)).searchParams.get("page"));
      return page([museJob({ id: pageNumber + 1 })], 10, pageNumber);
    });

    const jobs = await provider(fetchMock, 3).searchJobs(query({ limit: 20 }));

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(jobs.map((job) => job.providerJobId)).toEqual(["1", "2", "3"]);
  });

  it("stops early once the limit is reached", async () => {
    const fetchMock = vi.fn<JobProviderFetch>(async () =>
      page([museJob({ id: 1 }), museJob({ id: 2 }), museJob({ id: 3 })], 10),
    );

    const jobs = await provider(fetchMock).searchJobs(query({ limit: 2 }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(jobs).toHaveLength(2);
  });

  it("skips job records that are missing required fields", async () => {
    const fetchMock = vi.fn<JobProviderFetch>(async () =>
      page([{ id: 9, name: "No company or link" }, museJob({ id: 1 })]),
    );

    const jobs = await provider(fetchMock).searchJobs(query());

    expect(jobs.map((job) => job.providerJobId)).toEqual(["1"]);
  });

  it("maps HTTP and network failures to CareerLM provider errors", async () => {
    await expect(
      provider(async () => new Response("", { status: 429 })).searchJobs(query()),
    ).rejects.toBeInstanceOf(JobProviderRateLimitError);

    await expect(
      provider(async () => new Response("", { status: 503 })).searchJobs(query()),
    ).rejects.toBeInstanceOf(JobProviderUnavailableError);

    await expect(
      provider(async () => new Response("not json", { status: 200 })).searchJobs(query()),
    ).rejects.toBeInstanceOf(JobProviderMalformedResponseError);

    await expect(
      provider(async () => new Response(JSON.stringify({ nope: true }), { status: 200 })).searchJobs(query()),
    ).rejects.toBeInstanceOf(JobProviderMalformedResponseError);

    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    await expect(
      provider(async () => {
        throw abort;
      }).searchJobs(query()),
    ).rejects.toBeInstanceOf(JobProviderTimeoutError);

    await expect(
      provider(async () => {
        throw new TypeError("network down");
      }).searchJobs(query()),
    ).rejects.toBeInstanceOf(JobProviderUnavailableError);
  });
});

describe("Muse job classification", () => {
  it("classifies remote, hybrid, and on-site jobs", () => {
    const base = { title: "Engineer", contentsText: "" };

    expect(classifyWorkplace({ ...base, locations: ["Flexible / Remote"] })).toBe("remote");
    expect(classifyWorkplace({ ...base, locations: ["Denver, CO"] })).toBe("on-site");
    expect(classifyWorkplace({ ...base, title: "Engineer - Hybrid", locations: ["Denver, CO"] })).toBe("hybrid");
    expect(
      classifyWorkplace({ ...base, locations: ["Denver, CO"], contentsText: "This is a hybrid role, 3 days per week in office." }),
    ).toBe("hybrid");
    expect(
      classifyWorkplace({ ...base, locations: ["Denver, CO"], contentsText: "Experience with hybrid cloud platforms." }),
    ).toBe("on-site");
    expect(classifyWorkplace({ ...base, locations: [] })).toBe("unspecified");
  });

  it("classifies job types from the level, title, then description", () => {
    expect(classifyEmployment({ title: "Engineer", levels: ["internship"], contentsText: "" })).toBe("internship");
    expect(classifyEmployment({ title: "Part-time Tutor", levels: [], contentsText: "full-time" })).toBe("part-time");
    expect(classifyEmployment({ title: "Engineer", levels: [], contentsText: "A 6-month contract." })).toBe("contract");
    expect(classifyEmployment({ title: "Engineer", levels: [], contentsText: "This is a full time job." })).toBe("full-time");
    expect(classifyEmployment({ title: "Engineer", levels: [], contentsText: "" })).toBeUndefined();
  });

  it("classifies experience levels", () => {
    expect(classifyExperience(["entry"])).toBe("entry");
    expect(classifyExperience(["internship"])).toBe("entry");
    expect(classifyExperience(["mid"])).toBe("mid");
    expect(classifyExperience(["senior"])).toBe("senior");
    expect(classifyExperience(["management"])).toBe("lead");
    expect(classifyExperience([])).toBeUndefined();
  });

  it("maps common keywords to Muse categories", () => {
    expect(categoryFor("software engineer")).toBe("Software Engineering");
    expect(categoryFor("Front-End Developer")).toBe("Software Engineering");
    expect(categoryFor("data analyst")).toBe("Data and Analytics");
    expect(categoryFor("UX designer")).toBe("Design and UX");
    expect(categoryFor("nurse")).toBeUndefined();
  });

  it("treats an empty or country-wide location as no filter", () => {
    const job = { locations: ["Boston, MA"] };
    expect(matchesLocation(job, undefined)).toBe(true);
    expect(matchesLocation(job, "  ")).toBe(true);
    expect(matchesLocation(job, "USA")).toBe(true);
    expect(matchesLocation(job, "Texas")).toBe(false);
    expect(matchesLocation({ locations: ["Flexible / Remote"] }, "remote")).toBe(true);
  });
});
