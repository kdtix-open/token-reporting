export interface ComparisonMetric {
  /** null means data is unavailable (not fetched yet). 0 means fetched but zero activity. */
  value: number | null;
  label: string;
  unit: "requests" | "tokens";
}

export interface DailySpend {
  /** ISO date string "YYYY-MM-DD" */
  date: string;
  costUsd: number;
}

/** How the cost figure was derived. */
export type SpendCostSource = "actual" | "estimated" | "seat_based";

/** Direction of spend over the reporting window. */
export type SpendTrend = "ramp" | "flat" | "decline" | "insufficient_data";

export interface SpendProjection {
  /** Calendar days that totalUsd covers; 0 when there are no costs or the period is unknown. */
  windowDays: number;
  totalUsd: number;
  /** null when the period is unknown. */
  dailyAvgUsd: number | null;
  /** Flat projection: dailyAvgUsd × 30; null when the period is unknown. */
  projectedMonthlyUsd: number | null;
  /** Flat projection: dailyAvgUsd × 365; null when the period is unknown. */
  projectedAnnualUsd: number | null;
  /**
   * The fitted line continued for 30 days; null when trend is not "ramp" or "decline".
   * Not a forecast, so neither the page nor the readable downloads show it.
   */
  trendedMonthlyUsd: number | null;
  /** The same line continued for 365 days; not a forecast either. */
  trendedAnnualUsd: number | null;
  trend: SpendTrend;
  costSource: SpendCostSource;
  /** Human-readable caveat, e.g. "Blended model rate assumed". */
  note?: string;
  dailyBreakdown: DailySpend[];
}

export interface ProviderReportSummary {
  providerId: string;
  providerLabel: string;
  reportStartDay: string;
  reportEndDay: string;
  /** ISO timestamp for when the persisted provider snapshot was generated. */
  snapshotGeneratedAt?: string;
  reportAgeLabel: string;
  comparisonMetric: ComparisonMetric;
  spendProjection: SpendProjection;
}
