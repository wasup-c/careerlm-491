import { describe, expect, it, vi } from "vitest";

import { CombinedJobProvider } from "./combined-job-provider";
import type { JobOpportunity, JobSearchQuery } from "./domain";
import type { JobProvider } from "./provider";
import {
  JobProviderRateLimitError,
  JobProviderTimeoutError,
  JobProviderUnavailableError,
} from "./provider-errors";

function query(overrides: Partial<JobSearchQuery> = {}): JobSearchQuery {
  return {
    keywords: "software engineer",
    workplaceTypes: [],
    employmentTypes: [],
    experienceLevels: [],
    limit: 20,
    ...overrides,
  };
}

function job(source: string, id: string): JobOpportunity {
  return {
    providerJobId: id,
    title: `${source} job ${id}`,
    company: "Acme",
    workplaceType: source === "Jobicy" ? "remote" : "on-site",
    skills: [],
    applicationUrl: `https://example.com/${source}/${id}`,
    source,
    retrievedAt: "2026-11-29T00:00:00.000Z",
  };
}

function fakeProvider(results: JobOpportunity[] | Error) {
  const searchJobs = vi.fn<JobProvider["searchJobs"]>(async () => {
    if (results instanceof Error) throw results;
    return results;
  });
  return { searchJobs };
}

describe("CombinedJobProvider", () => {
  it("uses only the remote source when only Remote is checked", async () => {
    const remote = fakeProvider([job("Jobicy", "1")]);
    const inPerson = fakeProvider([job("The Muse", "1")]);

    const jobs = await new CombinedJobProvider({ remote, inPerson }).searchJobs(
      query({ workplaceTypes: ["remote"] }),
    );

    expect(inPerson.searchJobs).not.toHaveBeenCalled();
    expect(jobs.map((j) => j.source)).toEqual(["Jobicy"]);
  });

  it("uses only the in-person source for Hybrid and On-site", async () => {
    const remote = fakeProvider([job("Jobicy", "1")]);
    const inPerson = fakeProvider([job("The Muse", "1")]);

    await new CombinedJobProvider({ remote, inPerson }).searchJobs(
      query({ workplaceTypes: ["hybrid", "on-site"] }),
    );

    expect(remote.searchJobs).not.toHaveBeenCalled();
    expect(inPerson.searchJobs).toHaveBeenCalledWith(
      expect.objectContaining({ workplaceTypes: ["hybrid", "on-site"] }),
    );
  });

  it("searches both sources and alternates results when nothing is checked", async () => {
    const remote = fakeProvider([job("Jobicy", "1"), job("Jobicy", "2"), job("Jobicy", "3")]);
    const inPerson = fakeProvider([job("The Muse", "1")]);

    const jobs = await new CombinedJobProvider({ remote, inPerson }).searchJobs(query());

    expect(jobs.map((j) => `${j.source}-${j.providerJobId}`)).toEqual([
      "Jobicy-1",
      "The Muse-1",
      "Jobicy-2",
      "Jobicy-3",
    ]);
  });

  it("splits a mixed selection between the two sources", async () => {
    const remote = fakeProvider([]);
    const inPerson = fakeProvider([]);

    await new CombinedJobProvider({ remote, inPerson }).searchJobs(
      query({ workplaceTypes: ["remote", "hybrid"] }),
    );

    expect(remote.searchJobs).toHaveBeenCalledWith(expect.objectContaining({ workplaceTypes: ["remote"] }));
    expect(inPerson.searchJobs).toHaveBeenCalledWith(expect.objectContaining({ workplaceTypes: ["hybrid"] }));
  });

  it("passes keywords, location, job types, and levels to both sources", async () => {
    const remote = fakeProvider([]);
    const inPerson = fakeProvider([]);
    const filters = {
      keywords: "data analyst",
      location: "California",
      employmentTypes: ["full-time" as const],
      experienceLevels: ["entry" as const],
    };

    await new CombinedJobProvider({ remote, inPerson }).searchJobs(query(filters));

    expect(remote.searchJobs).toHaveBeenCalledWith(expect.objectContaining(filters));
    expect(inPerson.searchJobs).toHaveBeenCalledWith(expect.objectContaining(filters));
  });

  it("stops at the result limit", async () => {
    const remote = fakeProvider([job("Jobicy", "1"), job("Jobicy", "2")]);
    const inPerson = fakeProvider([job("The Muse", "1"), job("The Muse", "2")]);

    const jobs = await new CombinedJobProvider({ remote, inPerson }).searchJobs(query({ limit: 3 }));

    expect(jobs).toHaveLength(3);
  });

  it("still shows one source's jobs when the other fails", async () => {
    const remote = fakeProvider(new JobProviderUnavailableError());
    const inPerson = fakeProvider([job("The Muse", "1")]);

    const jobs = await new CombinedJobProvider({ remote, inPerson }).searchJobs(query());

    expect(jobs.map((j) => j.source)).toEqual(["The Muse"]);
  });

  it("fails only when every source fails, preferring the rate-limit error", async () => {
    const remote = fakeProvider(new JobProviderTimeoutError());
    const inPerson = fakeProvider(new JobProviderRateLimitError());

    await expect(
      new CombinedJobProvider({ remote, inPerson }).searchJobs(query()),
    ).rejects.toBeInstanceOf(JobProviderRateLimitError);
  });

  it("turns a non-provider failure into a provider-unavailable error", async () => {
    const remote = fakeProvider(new Error("boom"));
    const inPerson = fakeProvider(new Error("boom"));

    await expect(
      new CombinedJobProvider({ remote, inPerson }).searchJobs(query()),
    ).rejects.toBeInstanceOf(JobProviderUnavailableError);
  });
});
