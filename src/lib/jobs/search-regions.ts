export const DEFAULT_SEARCH_REGION = "usa";

export const SEARCH_REGIONS = [
  { value: DEFAULT_SEARCH_REGION, label: "United States", aliases: ["us", "u.s.", "u.s.a.", "united states of america"] },
  { value: "canada", label: "Canada", aliases: [] },
  { value: "europe", label: "Europe", aliases: ["eu", "uk", "united kingdom"] },
  { value: "apac", label: "Asia Pacific", aliases: ["asia-pacific"] },
];

// Older saved preferences can contain display names or the provider's previous aliases.
export function resolveSearchRegion(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const key = value.trim().toLowerCase();
  return SEARCH_REGIONS.find(region =>
    region.value === key || region.label.toLowerCase() === key || region.aliases.includes(key)
  )?.value;
}
