import Link from "next/link";
import type { RoadmapProgress } from "@/lib/roadmapProgress";

interface ProgressCardProps {
  /** null means the user has no roadmap yet. */
  progress: RoadmapProgress | null;
}

/**
 * Presentation-only roadmap progress summary.
 *
 * Sprint 6 — Enhanced remaining milestone display,
 * progress feedback, and roadmap navigation.
 */
export default function ProgressCard({
  progress,
}: ProgressCardProps) {
  const hasRoadmap =
    progress !== null &&
    progress !== undefined &&
    progress.totalMilestones > 0;

  // Preserve the original progress percentage calculation.
  const percent = hasRoadmap
    ? Math.min(100, Math.max(0, progress.progressPercentage))
    : 0;

  // Sprint 6: Calculate remaining milestones.
  const remainingMilestones = hasRoadmap
    ? Math.max(
      0,
      progress.totalMilestones - progress.completedMilestones
    )
    : 0;

  // Sprint 6: Generate progress-dependent feedback.
  let progressMessage = "";

  if (hasRoadmap) {
    if (remainingMilestones === 0) {
      progressMessage =
        "Congratulations! You have completed your roadmap.";
    } else if (progress.completedMilestones === 0) {
      progressMessage =
        "Start your journey by completing your first milestone.";
    } else {
      progressMessage =
        "Keep going! You're making progress toward your career goal.";
    }
  }

  return (
    <section
      aria-labelledby="progress-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      <h2
        id="progress-heading"
        className="text-lg font-semibold text-slate-900"
      >
        Roadmap progress
      </h2>

      {hasRoadmap ? (
        <>
          <p className="mt-4 text-3xl font-bold text-slate-900">
            {percent}%
          </p>

          <p className="mt-1 text-slate-600">
            {progress.completedMilestones} of{" "}
            {progress.totalMilestones} milestones completed
          </p>

          <div
            role="progressbar"
            aria-label="Roadmap progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="mt-4 h-3 overflow-hidden rounded-full bg-slate-200"
          >
            <div
              className="h-full rounded-full bg-teal-600"
              style={{ width: `${percent}%` }}
            />
          </div>

          {/* Sprint 6: Remaining milestone counter */}
          <p className="mt-3 text-sm font-medium text-slate-700">
            {remainingMilestones}{" "}
            {remainingMilestones === 1
              ? "milestone"
              : "milestones"}{" "}
            remaining
          </p>

          {/* Sprint 6: Progress feedback */}
          <p className="mt-2 text-sm text-slate-600">
            {progressMessage}
          </p>

          {/* Sprint 6: Direct roadmap navigation */}
          <Link
            href="/roadmap"
            className="mt-4 inline-flex items-center rounded-md bg-teal-600 px-5 py-2.5 font-medium text-white transition-colors hover:bg-teal-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
          >
            {remainingMilestones === 0
              ? "View completed roadmap"
              : "Continue roadmap"}
          </Link>
        </>
      ) : (
        <>
          <p className="mt-2 text-slate-600">
            You haven&rsquo;t generated a roadmap yet.
            Answer a few questions to get your personalized plan.
          </p>

          <Link
            href="/onboarding"
            className="mt-4 inline-flex items-center rounded-md bg-teal-600 px-5 py-2.5 font-medium text-white transition-colors hover:bg-teal-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
          >
            Start onboarding
          </Link>
        </>
      )}
    </section>
  );
}
