import type { JobOpportunity, JobSearchQuery, JobWorkplaceType } from "./domain";
import type { JobProvider } from "./provider";
import {
  JobProviderError,
  JobProviderRateLimitError,
  JobProviderUnavailableError,
} from "./provider-errors";
import { normalizeJobSearchQuery } from "./validation";

export interface CombinedJobProviderOptions {
  /** Source of remote jobs (Jobicy). */
  remote: JobProvider;
  /** Source of on-site and hybrid jobs (The Muse). */
  inPerson: JobProvider;
}

const IN_PERSON_TYPES: JobWorkplaceType[] = ["hybrid", "on-site", "unspecified"];

/**
 * Searches the remote-jobs source and the on-site/hybrid source together.
 *
 * - Only Remote checked: remote source only.
 * - Only Hybrid and/or On-site checked: in-person source only.
 * - Nothing checked, or a mix: both, with results alternated so each
 *   source shows up near the top.
 *
 * If one source fails the other's results are still shown. Only when every
 * source that was asked fails does the search fail.
 */
export class CombinedJobProvider implements JobProvider {
  private readonly remote: JobProvider;
  private readonly inPerson: JobProvider;

  constructor(options: CombinedJobProviderOptions) {
    this.remote = options.remote;
    this.inPerson = options.inPerson;
  }

  async searchJobs(query: JobSearchQuery): Promise<JobOpportunity[]> {
    const normalized = normalizeJobSearchQuery(query);
    const types = normalized.workplaceTypes;
    const anyType = types.length === 0;

    const calls: Promise<JobOpportunity[]>[] = [];

    if (anyType || types.includes("remote")) {
      calls.push(
        this.remote.searchJobs({
          ...normalized,
          workplaceTypes: anyType ? [] : ["remote"],
        }),
      );
    }

    const inPersonTypes = types.filter((type) => IN_PERSON_TYPES.includes(type));
    if (anyType || inPersonTypes.length > 0) {
      calls.push(
        this.inPerson.searchJobs({
          ...normalized,
          workplaceTypes: anyType ? [] : inPersonTypes,
        }),
      );
    }

    const settled = await Promise.allSettled(calls);
    const lists: JobOpportunity[][] = [];
    const errors: unknown[] = [];

    for (const result of settled) {
      if (result.status === "fulfilled") {
        lists.push(result.value);
      } else {
        errors.push(result.reason);
      }
    }

    if (lists.length === 0) {
      throw pickError(errors);
    }

    return interleave(lists, normalized.limit);
  }
}

/** Alternates between lists, skips duplicates, and stops at the limit. */
function interleave(lists: JobOpportunity[][], limit: number): JobOpportunity[] {
  const seen = new Set<string>();
  const merged: JobOpportunity[] = [];
  const longest = Math.max(0, ...lists.map((list) => list.length));

  for (let index = 0; index < longest && merged.length < limit; index += 1) {
    for (const list of lists) {
      const job = list[index];
      if (!job) continue;

      const key = `${job.source}:${job.providerJobId}`;
      if (seen.has(key)) continue;

      seen.add(key);
      merged.push(job);
      if (merged.length >= limit) break;
    }
  }

  return merged;
}

/** Prefers "too many requests" so the user is told to wait, not that it's broken. */
function pickError(errors: unknown[]): JobProviderError {
  const rateLimited = errors.find((error) => error instanceof JobProviderRateLimitError);
  if (rateLimited instanceof JobProviderError) return rateLimited;

  const providerError = errors.find((error) => error instanceof JobProviderError);
  if (providerError instanceof JobProviderError) return providerError;

  return new JobProviderUnavailableError();
}
