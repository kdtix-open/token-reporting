import { describe, expect, it } from "vitest";
import { buildSpendProjection } from "../projections";
import type { DailySpend } from "../types";

function days(n: number, costUsd: number): DailySpend[] {
  return Array.from({ length: n }, (_, i) => ({
    date: `2026-03-${String(i + 1).padStart(2, "0")}`,
    costUsd
  }));
}

describe("buildSpendProjection", () => {
  it("computes totals and flat projections from uniform daily spend", () => {
    const breakdown = days(28, 10);
    const proj = buildSpendProjection(breakdown, "actual");

    expect(proj.windowDays).toBe(28);
    expect(proj.totalUsd).toBeCloseTo(280, 4);
    expect(proj.dailyAvgUsd).toBeCloseTo(10, 4);
    expect(proj.projectedMonthlyUsd).toBeCloseTo(300, 4);
    expect(proj.projectedAnnualUsd).toBeCloseTo(3650, 4);
    expect(proj.costSource).toBe("actual");
    expect(proj.trend).toBe("flat");
    expect(proj.dailyBreakdown).toHaveLength(28);
  });

  it("detects ramp trend when second half spend is >10% higher than first half", () => {
    const firstHalf = days(14, 5);
    const secondHalf = Array.from({ length: 14 }, (_, i) => ({
      date: `2026-03-${String(i + 15).padStart(2, "0")}`,
      costUsd: 10
    }));
    const breakdown = [...firstHalf, ...secondHalf];
    const proj = buildSpendProjection(breakdown, "estimated");

    expect(proj.trend).toBe("ramp");
    expect(proj.trendedMonthlyUsd).not.toBeNull();
    expect(proj.trendedAnnualUsd).not.toBeNull();
    // Trended projections should be higher than flat
    expect(proj.trendedMonthlyUsd!).toBeGreaterThan(proj.projectedMonthlyUsd!);
  });

  it("detects decline trend when second half spend is >10% lower than first half", () => {
    const firstHalf = days(14, 10);
    const secondHalf = Array.from({ length: 14 }, (_, i) => ({
      date: `2026-03-${String(i + 15).padStart(2, "0")}`,
      costUsd: 5
    }));
    const proj = buildSpendProjection([...firstHalf, ...secondHalf], "actual");

    expect(proj.trend).toBe("decline");
    expect(proj.trendedMonthlyUsd).not.toBeNull();
    expect(proj.trendedAnnualUsd).not.toBeNull();
    expect(proj.trendedMonthlyUsd!).toBeLessThan(proj.projectedMonthlyUsd!);
  });

  it("returns null trended projections for flat trend", () => {
    const proj = buildSpendProjection(days(28, 10), "seat_based");

    expect(proj.trendedMonthlyUsd).toBeNull();
    expect(proj.trendedAnnualUsd).toBeNull();
  });

  it("returns insufficient_data when fewer than 7 data points", () => {
    const proj = buildSpendProjection(days(5, 10), "actual");

    expect(proj.trend).toBe("insufficient_data");
    expect(proj.trendedMonthlyUsd).toBeNull();
    expect(proj.trendedAnnualUsd).toBeNull();
  });

  it("handles empty breakdown gracefully", () => {
    const proj = buildSpendProjection([], "actual");

    expect(proj.totalUsd).toBe(0);
    expect(proj.dailyAvgUsd).toBe(0);
    expect(proj.projectedMonthlyUsd).toBe(0);
    expect(proj.projectedAnnualUsd).toBe(0);
    expect(proj.trend).toBe("insufficient_data");
    expect(proj.windowDays).toBe(0);
  });

  it("passes through costSource and optional note", () => {
    const proj = buildSpendProjection(days(28, 5), "seat_based", "Seat count estimated");
    expect(proj.costSource).toBe("seat_based");
    expect(proj.note).toBe("Seat count estimated");
  });

  it("divides by the days of the period, not by the days that had a cost", () => {
    const proj = buildSpendProjection(
      [{ date: "2026-03-02", costUsd: 30 }, { date: "2026-03-10", costUsd: 70 }],
      "actual",
      undefined,
      { start: "2026-03-01", end: "2026-03-20" }
    );

    expect(proj.windowDays).toBe(20);
    expect(proj.totalUsd).toBe(100);
    expect(proj.dailyAvgUsd).toBeCloseTo(5);
    expect(proj.projectedMonthlyUsd).toBeCloseTo(150);
    expect(proj.projectedAnnualUsd).toBeCloseTo(1825);
    expect(proj.dailyBreakdown).toHaveLength(20);
    expect(proj.dailyBreakdown[1]).toEqual({ date: "2026-03-02", costUsd: 30 });
    expect(proj.dailyBreakdown[2]).toEqual({ date: "2026-03-03", costUsd: 0 });
  });

  it("widens the period when a cost lies outside it, and adds up costs of the same day", () => {
    const proj = buildSpendProjection(
      [
        { date: "2026-03-05", costUsd: 1 },
        { date: "2026-03-05", costUsd: 2 },
        { date: "2026-03-10", costUsd: 7 }
      ],
      "actual",
      undefined,
      { start: "2026-03-01", end: "2026-03-08" }
    );

    expect(proj.windowDays).toBe(10);
    expect(proj.totalUsd).toBe(10);
    expect(proj.dailyBreakdown[4]).toEqual({ date: "2026-03-05", costUsd: 3 });
  });

  it("keeps the total but gives no average when the period is unknown", () => {
    const proj = buildSpendProjection(days(10, 4), "actual", undefined, {
      start: "2026-03-10",
      end: "2026-03-01"
    });

    expect(proj.totalUsd).toBe(40);
    expect(proj.windowDays).toBe(0);
    expect(proj.dailyAvgUsd).toBeNull();
    expect(proj.projectedMonthlyUsd).toBeNull();
    expect(proj.projectedAnnualUsd).toBeNull();
    expect(proj.trendedMonthlyUsd).toBeNull();
    expect(proj.trend).toBe("insufficient_data");
  });

  it("does not turn missing costs into days without cost", () => {
    const proj = buildSpendProjection([], "actual", undefined, {
      start: "2026-03-01",
      end: "2026-03-20"
    });
    expect(proj.windowDays).toBe(0);
    expect(proj.dailyBreakdown).toEqual([]);
  });

  describe("start of the trended figures", () => {
    const project = (costs: number[]) =>
      buildSpendProjection(
        costs.map((costUsd, i) => ({
          date: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), costUsd
        })),
        "actual"
      );

    it("one expensive last day does not multiply the projection", () => {
      const result = project([...Array<number>(99).fill(10), 200]);
      expect(result.trend).toBe("ramp");
      expect(result.trendedMonthlyUsd!).toBeGreaterThan(result.projectedMonthlyUsd!);
      expect(result.trendedMonthlyUsd!).toBeLessThan(2 * result.projectedMonthlyUsd!);
    });

    it("one free last day does not pull a rising projection down to zero", () => {
      const result = project([...Array.from({ length: 99 }, (_, i) => 100 + i), 0]);
      expect(result.trend).toBe("ramp");
      expect(result.trendedMonthlyUsd!).toBeGreaterThan(result.projectedMonthlyUsd!);
    });

    it("a clean line continues from its last day", () => {
      // 10, 12, … 28; the next 30 days are 30, 32, … 88 and the next 365 are 30, … 758.
      const result = project(Array.from({ length: 10 }, (_, i) => 10 + 2 * i));
      expect(result.trendedMonthlyUsd).toBeCloseTo(59 * 30);
      expect(result.trendedAnnualUsd).toBeCloseTo(394 * 365);
    });

    it("never starts below zero", () => {
      // The fitted line is already below zero on the last day.
      const result = project([100, 50, 10, 0, 0, 0, 0, 0, 0, 0]);
      expect(result.trend).toBe("decline");
      expect(result.trendedMonthlyUsd).toBe(0);
      expect(result.trendedAnnualUsd).toBe(0);
    });
  });

  describe("idle days before the first cost", () => {
    const day = (i: number) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
    /** `idle` days without a cost, then one falling cost per day. */
    const after = (idle: number, count: number) =>
      buildSpendProjection(
        Array.from({ length: count }, (_, i) => ({ date: day(idle + i), costUsd: 200 - i })),
        "actual",
        undefined,
        { start: day(0), end: day(idle + count - 1) }
      );

    it("do not change the trend", () => {
      const alone = after(0, 140);
      const late = after(300, 140);

      expect(alone.trend).toBe("decline");
      expect(late.trend).toBe("decline");
      expect(late.trendedMonthlyUsd).toBeCloseTo(alone.trendedMonthlyUsd!);
      expect(late.trendedAnnualUsd).toBeCloseTo(alone.trendedAnnualUsd!);
    });

    it("still count in the average", () => {
      const late = after(300, 140);
      expect(late.windowDays).toBe(440);
      expect(late.dailyAvgUsd).toBeCloseTo(late.totalUsd / 440);
    });

    it("do not make up for too few days with a cost", () => {
      const late = after(300, 6);
      expect(late.trend).toBe("insufficient_data");
      expect(late.trendedMonthlyUsd).toBeNull();
      expect(late.trendedAnnualUsd).toBeNull();
      expect(after(300, 7).trend).not.toBe("insufficient_data");
    });
  });
});
