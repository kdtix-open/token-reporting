import { describe, expect, it } from "vitest";

import { reportPeriodDates, reportPeriodDays, reportPeriodLabel } from "../reportPeriod";

describe("reportPeriod", () => {
  it.each([
    ["2026-03-01", "2026-03-28", 28],
    ["2026-03-01", "2026-03-01", 1],
    ["2026-01-01", "2026-04-10", 100],
    ["2024-02-28", "2024-03-01", 3],
    ["2025-12-31", "2026-01-01", 2]
  ])("counts the calendar days from %s to %s, both ends included", (start, end, days) => {
    expect(reportPeriodDays(start, end)).toBe(days);
    expect(reportPeriodDates(start, end)).toHaveLength(days);
    expect(reportPeriodLabel(start, end)).toBe(`${days}-day window`);
  });

  it.each([
    ["reversed", "2026-03-28", "2026-03-01"],
    ["empty", "", ""],
    ["missing", undefined, "2026-03-01"],
    ["no date", "soon", "2026-03-01"],
    ["not in the calendar", "2026-02-01", "2026-02-30"]
  ])("does not guess a period when the dates are %s", (_, start, end) => {
    expect(reportPeriodDays(start, end)).toBeNull();
    expect(reportPeriodDates(start, end)).toEqual([]);
    expect(reportPeriodLabel(start, end)).toBe("unknown period");
  });

  it("lists every day once across a month end", () => {
    expect(reportPeriodDates("2026-02-27", "2026-03-02")).toEqual([
      "2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"
    ]);
  });
});
