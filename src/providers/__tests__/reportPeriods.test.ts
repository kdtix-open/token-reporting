import { describe, expect, it } from "vitest";

import { createClaudeReportSummary } from "../claude/service";
import { createClaudeCodeReportSummary } from "../claudeCode/service";
import { createCodexReportSummary } from "../codex/service";
import { createCursorReportSummary } from "../cursor/service";
import { createGitHubCopilotReportSummary } from "../githubCopilot/service";

// All figures here are invented. The period is 100 calendar days: 2026-01-01 to 2026-04-10.
const START = "2026-01-01";
const LAST = "2026-04-10";
const DAY_AFTER = "2026-04-11";
const ms = (day: string) => Date.parse(`${day}T00:00:00Z`);

function copilot(start: string, end: string, recordDays?: string[]) {
  return createGitHubCopilotReportSummary({
    organization: "example-org",
    report: {
      download_links: [],
      report_start_day: start,
      report_end_day: end,
      billing_seats: { total_seats: 10, plan: "business" },
      ...(recordDays ? { usage_records: recordDays.map((day) => ({ day })) } : {}),
      usage_summary: {
        totalInteractions: 4,
        totalCodeGenerations: 0,
        totalAcceptances: 0,
        totalLinesAdded: 0,
        totalLocSuggested: 0,
        activeUserCount: 1,
        totalCliInputTokens: 0,
        totalCliOutputTokens: 0,
        totalCliRequests: 0,
        totalCliSessions: 0,
        cliModelsUsed: [],
        modelFeatureBreakdown: [
          { model: "model-a", feature: "copilot_chat", interactionCount: 3 },
          { model: "model-b", feature: "copilot_chat", interactionCount: 1 }
        ]
      }
    }
  });
}

const claudeUsage = (days: [string, string][]) => ({
  data: days.map(([starting_at, ending_at]) => ({
    starting_at: `${starting_at}T00:00:00Z`,
    ending_at: `${ending_at}T00:00:00Z`,
    results: []
  })),
  has_more: false,
  next_page: null
});

const claudeCosts = (days: [string, string, number][]) => ({
  data: days.map(([starting_at, ending_at, amount]) => ({
    starting_at: `${starting_at}T00:00:00Z`,
    ending_at: `${ending_at}T00:00:00Z`,
    results: amount === 0 ? [] : [{ amount, currency: "USD", model: "model-a" }]
  })),
  has_more: false,
  next_page: null
});

describe("each provider reports its own true period", () => {
  it("GitHub Copilot: label, seat cost and per-model cost cover the whole period", () => {
    const summary = copilot(START, LAST);

    expect(summary.reportAgeLabel).toBe("100-day window");
    expect(summary.spendProjection.windowDays).toBe(100);
    // 10 seats at $19 a month, for 100 days
    expect(summary.spendProjection.totalUsd).toBeCloseTo((190 * 100) / 30);
    expect(summary.spendProjection.projectedMonthlyUsd).toBeCloseTo(190);
    expect(summary.spendProjection.dailyBreakdown.at(-1)?.date).toBe(LAST);
    expect(summary.perModelBreakdown.map((row) => row.costUsd)).toEqual([475, 158.33]);
  });

  it("GitHub Copilot: usage starts at the first record, seat cost at the start of the report", () => {
    const summary = copilot(START, LAST, ["2026-03-15", "2026-03-12", "2026-04-02"]);

    expect(summary.reportStartDay).toBe("2026-03-12");
    expect(summary.reportEndDay).toBe(LAST);
    expect(summary.reportAgeLabel).toBe("30-day window");
    expect(summary.spendProjection.windowDays).toBe(100);
    expect(summary.spendProjection.totalUsd).toBeCloseTo((190 * 100) / 30);
    expect(summary.perModelBreakdown.map((row) => row.costUsd)).toEqual([475, 158.33]);
  });

  it("GitHub Copilot: a normal export of 28 days keeps the idle days at its start", () => {
    const summary = copilot("2026-03-14", LAST, ["2026-03-20", "2026-04-02"]);
    expect(summary.reportStartDay).toBe("2026-03-14");
    expect(summary.reportAgeLabel).toBe("28-day window");
    // One day more can only come from an accumulated file.
    expect(copilot("2026-03-13", LAST, ["2026-03-20"]).reportStartDay).toBe("2026-03-20");
  });

  it("GitHub Copilot: without records the stated period stays", () => {
    expect(copilot(START, LAST, []).reportStartDay).toBe(START);
  });

  it("GitHub Copilot: no prorated cost when the period is unknown", () => {
    const summary = copilot(LAST, START);

    expect(summary.reportAgeLabel).toBe("unknown period");
    expect(summary.spendProjection.dailyAvgUsd).toBeNull();
    expect(summary.perModelBreakdown.map((row) => row.costUsd)).toEqual([null, null]);
  });

  it("Cursor: days without a charge count in the average", () => {
    const summary = createCursorReportSummary({
      daily: { data: [], period: { startDate: ms(START), endDate: ms(DAY_AFTER) } },
      events: {
        usageEvents: [
          { timestamp: String(ms("2026-02-01")), chargedCents: 1_500, requestsCosts: 0 },
          { timestamp: String(ms("2026-03-01")), chargedCents: 500, requestsCosts: 0 }
        ]
      }
    } as unknown as Parameters<typeof createCursorReportSummary>[0]);

    expect(summary.reportAgeLabel).toBe("100-day window");
    expect(summary.spendProjection.windowDays).toBe(100);
    expect(summary.spendProjection.totalUsd).toBeCloseTo(20);
    expect(summary.spendProjection.dailyAvgUsd).toBeCloseTo(0.2);
  });

  it("Cursor: the period ends at midnight, so the day after is not part of it", () => {
    const row = (day: string) => ({
      day, userId: "user-a", cmdkUsages: 0, composerRequests: 0, chatRequests: 0,
      agentRequests: 0, usageBasedReqs: 0
    });
    const summary = createCursorReportSummary({
      // The feed also returns an empty row for the day that begins at the end of the period.
      data: ["2026-04-09", LAST, DAY_AFTER].map(row),
      period: { startDate: ms("2026-04-09"), endDate: ms(DAY_AFTER) }
    } as unknown as Parameters<typeof createCursorReportSummary>[0]);

    expect(summary.reportEndDay).toBe(LAST);
    expect(summary.reportAgeLabel).toBe("2-day window");
    expect(summary.spendProjection.windowDays).toBe(2);
    expect(summary.spendProjection.totalUsd).toBeCloseTo((2 * 20) / 30);
  });

  it("Claude: the last bucket ends at midnight, so the day after is not part of the period", () => {
    const usage = claudeUsage([[START, "2026-01-02"], [LAST, DAY_AFTER]]);
    const costs = claudeCosts([[START, "2026-01-02", 0], ["2026-02-01", "2026-02-02", 5_000], [LAST, DAY_AFTER, 0]]);
    const summary = createClaudeReportSummary(
      usage as Parameters<typeof createClaudeReportSummary>[0],
      costs as Parameters<typeof createClaudeReportSummary>[1]
    );

    expect(summary.reportEndDay).toBe(LAST);
    expect(summary.reportAgeLabel).toBe("100-day window");
    expect(summary.spendProjection.windowDays).toBe(100);
    expect(summary.spendProjection.dailyAvgUsd).toBeCloseTo((summary.actualCostUsd ?? 0) / 100);
  });

  it("Claude: a cost report that covers fewer days is divided by its own days", () => {
    const usage = claudeUsage([[START, "2026-01-02"], [LAST, DAY_AFTER]]);
    const costs = claudeCosts([["2026-04-01", "2026-04-02", 5_000], [LAST, DAY_AFTER, 0]]);
    const summary = createClaudeReportSummary(
      usage as Parameters<typeof createClaudeReportSummary>[0],
      costs as Parameters<typeof createClaudeReportSummary>[1]
    );

    expect(summary.reportAgeLabel).toBe("100-day window");
    expect(summary.spendProjection.windowDays).toBe(10);
  });

  it("Claude: no buckets, no period", () => {
    const summary = createClaudeReportSummary(
      claudeUsage([]) as Parameters<typeof createClaudeReportSummary>[0]
    );
    expect(summary.reportAgeLabel).toBe("unknown period");
  });

  it("Codex: the period is counted in calendar days up to the last used day", () => {
    const bucket = (start: string, end: string) => ({
      object: "bucket",
      start_time: ms(start) / 1000,
      end_time: ms(end) / 1000,
      results: []
    });
    const summary = createCodexReportSummary({
      object: "page",
      data: [bucket(START, "2026-01-02"), bucket(LAST, DAY_AFTER)],
      has_more: false,
      next_page: null
    } as unknown as Parameters<typeof createCodexReportSummary>[0]);

    expect(summary.reportStartDay).toBe(START);
    expect(summary.reportEndDay).toBe(LAST);
    expect(summary.reportAgeLabel).toBe("100-day window");
    expect(summary.spendProjection.windowDays).toBe(100);
  });

  it("Codex: no buckets, no period instead of a day in 1970", () => {
    const summary = createCodexReportSummary({
      object: "page", data: [], has_more: false, next_page: null
    } as unknown as Parameters<typeof createCodexReportSummary>[0]);
    expect(summary.reportStartDay).toBe("");
    expect(summary.reportAgeLabel).toBe("unknown period");
  });

  it("Claude Code: idle days are part of the period and of the flat subscription", () => {
    const bucket = (date: string) => ({
      date, inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheCreationTokens: 0,
      requestCount: 1, webSearchRequests: 0, webFetchRequests: 0, models: {}
    });
    const summary = createClaudeCodeReportSummary({
      generatedAt: "2026-05-01T00:00:00Z",
      monthlySeatCost: 60,
      sessionCount: 1,
      modelsUsed: [],
      dailyBuckets: [bucket("2026-04-01"), bucket("2026-04-30")]
    });

    expect(summary.reportAgeLabel).toBe("30-day window");
    expect(summary.spendProjection.windowDays).toBe(30);
    expect(summary.spendProjection.totalUsd).toBeCloseTo(60);
    expect(summary.spendProjection.projectedMonthlyUsd).toBeCloseTo(60);
  });
});
