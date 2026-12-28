import { reportPeriodDates, reportPeriodDays } from "./reportPeriod";
import type {
  DailySpend,
  SpendCostSource,
  SpendProjection,
  SpendTrend
} from "./types";

const MIN_DATA_POINTS_FOR_TREND = 7;

/**
 * Ordinary least-squares linear regression over (index, cost) pairs.
 * Returns slope in USD/day.
 */
function linearRegressionSlope(costs: number[]): number {
  const n = costs.length;
  if (n < 2) return 0;

  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumX2 = 0;

  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += costs[i];
    sumXY += i * costs[i];
    sumX2 += i * i;
  }

  const denominator = n * sumX2 - sumX * sumX;
  if (denominator === 0) return 0;
  return (n * sumXY - sumX * sumY) / denominator;
}

/**
 * Projects the average daily cost over `futureDays` days using the linear
 * trend. It starts from the fitted line's value on the last day, not from that
 * day's own cost, so that one unusual last day does not carry the projection.
 */
function trendedAvgOverFutureDays(
  costs: number[],
  slope: number,
  futureDays: number
): number {
  const n = costs.length;
  // The line passes through the mean cost at the middle of the period.
  const meanCost = costs.reduce((sum, cost) => sum + cost, 0) / n;
  const lastFitted = Math.max(0, meanCost + (slope * (n - 1)) / 2);

  let total = 0;
  for (let i = 1; i <= futureDays; i++) {
    total += Math.max(0, lastFitted + slope * i);
  }
  return total / futureDays;
}

/** One entry for every calendar day of the period; days without a cost count as 0. */
function fillPeriod(
  entries: DailySpend[],
  period: { start: string; end: string }
): DailySpend[] {
  const costByDay = new Map<string, number>();
  for (const { date, costUsd } of entries) {
    costByDay.set(date, (costByDay.get(date) ?? 0) + costUsd);
  }
  // A cost outside the stated period is in the total, so its day is in the period too.
  const days = [period.start, period.end, ...costByDay.keys()].sort();
  return reportPeriodDates(days[0], days[days.length - 1]).map((date) => ({
    date,
    costUsd: costByDay.get(date) ?? 0
  }));
}

/**
 * `period` is the span that the costs cover. Providers list only days with a
 * cost, so without it an average would leave out the idle days. When it is left
 * out, every entry counts as one day.
 */
export function buildSpendProjection(
  entries: DailySpend[],
  costSource: SpendCostSource,
  note?: string,
  period?: { start: string; end: string }
): SpendProjection {
  if (period && reportPeriodDays(period.start, period.end) === null) {
    return {
      windowDays: 0,
      totalUsd: entries.reduce((sum, entry) => sum + entry.costUsd, 0),
      dailyAvgUsd: null,
      projectedMonthlyUsd: null,
      projectedAnnualUsd: null,
      trendedMonthlyUsd: null,
      trendedAnnualUsd: null,
      trend: "insufficient_data",
      costSource,
      note,
      dailyBreakdown: entries
    };
  }

  const dailyBreakdown = period && entries.length > 0 ? fillPeriod(entries, period) : entries;
  const costs = dailyBreakdown.map((d) => d.costUsd);
  const windowDays = costs.length;
  const totalUsd = costs.reduce((s, c) => s + c, 0);
  const dailyAvgUsd = windowDays > 0 ? totalUsd / windowDays : 0;

  const projectedMonthlyUsd = dailyAvgUsd * 30;
  const projectedAnnualUsd = dailyAvgUsd * 365;

  let trend: SpendTrend = "insufficient_data";
  let trendedMonthlyUsd: number | null = null;
  let trendedAnnualUsd: number | null = null;

  // Days before the first cost say nothing about the direction; counted as zero
  // they would turn every trend into "ramp". The average keeps them.
  const firstCostDay = costs.findIndex((cost) => cost !== 0);
  const trendCosts = firstCostDay > 0 ? costs.slice(firstCostDay) : costs;

  if (trendCosts.length >= MIN_DATA_POINTS_FOR_TREND) {
    const half = Math.floor(trendCosts.length / 2);
    const firstHalfAvg =
      trendCosts.slice(0, half).reduce((s, c) => s + c, 0) / half;
    const secondHalfAvg =
      trendCosts.slice(trendCosts.length - half).reduce((s, c) => s + c, 0) / half;

    if (firstHalfAvg === 0 && secondHalfAvg === 0) {
      trend = "flat";
    } else if (firstHalfAvg === 0 || secondHalfAvg / firstHalfAvg > 1.1) {
      trend = "ramp";
    } else if (secondHalfAvg / firstHalfAvg < 0.9) {
      trend = "decline";
    } else {
      trend = "flat";
    }

    if (trend === "ramp" || trend === "decline") {
      const slope = linearRegressionSlope(trendCosts);
      const futureMonthlyAvg = trendedAvgOverFutureDays(trendCosts, slope, 30);
      const futureAnnualAvg = trendedAvgOverFutureDays(trendCosts, slope, 365);
      trendedMonthlyUsd = futureMonthlyAvg * 30;
      trendedAnnualUsd = futureAnnualAvg * 365;
    }
  }

  return {
    windowDays,
    totalUsd,
    dailyAvgUsd,
    projectedMonthlyUsd,
    projectedAnnualUsd,
    trendedMonthlyUsd,
    trendedAnnualUsd,
    trend,
    costSource,
    note,
    dailyBreakdown
  };
}
