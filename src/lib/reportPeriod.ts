const DAY_MS = 86_400_000;

function dayStart(value: string | undefined): number | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const milliseconds = Date.parse(`${value}T00:00:00Z`);
  // Date.parse may roll 30 February over into March.
  return Number.isFinite(milliseconds) && new Date(milliseconds).toISOString().slice(0, 10) === value
    ? milliseconds
    : null;
}

/** Calendar days from start to end, both counted; null when the dates are missing, invalid or reversed. */
export function reportPeriodDays(
  startDay: string | undefined,
  endDay: string | undefined
): number | null {
  const start = dayStart(startDay);
  const end = dayStart(endDay);
  if (start === null || end === null || end < start) return null;
  return Math.round((end - start) / DAY_MS) + 1;
}

/** Every calendar day of the period; empty when the period is unknown. */
export function reportPeriodDates(
  startDay: string | undefined,
  endDay: string | undefined
): string[] {
  const start = dayStart(startDay) ?? 0;
  return Array.from({ length: reportPeriodDays(startDay, endDay) ?? 0 }, (_, index) =>
    new Date(start + index * DAY_MS).toISOString().slice(0, 10)
  );
}

export function reportPeriodLabel(
  startDay: string | undefined,
  endDay: string | undefined
): string {
  const days = reportPeriodDays(startDay, endDay);
  return days === null ? "unknown period" : `${days}-day window`;
}

/** "1 day", "30 days" or "unknown period". */
export function formatPeriodDays(days: number | null): string {
  if (days === null || days <= 0) return "unknown period";
  return `${days} ${days === 1 ? "day" : "days"}`;
}

/** The last day a bucket covers: its end is exclusive, so midnight belongs to the day before. */
export function lastCoveredDay(exclusiveEnd: string | number): string {
  const milliseconds = new Date(exclusiveEnd).getTime();
  return Number.isFinite(milliseconds) ? new Date(milliseconds - 1).toISOString().slice(0, 10) : "";
}
