import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { buildLocalModelReport } from "../../lib/localModelReport";
import { normalizeProviderUsage } from "../../lib/localInfrastructureSizing";
import { buildSpendProjection } from "../../lib/projections";
import { createReportExport } from "../../lib/reportExports";
import type { ProviderReportSummary } from "../../lib/types";
import { AzureQuotaPanel } from "../AzureQuotaPanel";
import { CursorReportCard } from "../CursorReportCard";
import { GitHubCopilotReportCard } from "../GitHubCopilotReportCard";
import { ProviderComparisonSection } from "../ProviderComparisonSection";
import { SpendProjectionPanel } from "../SpendProjectionPanel";

// All figures here are invented.
type Fields = Record<string, unknown>;

function summary(
  providerId: string,
  providerLabel: string,
  start: string,
  end: string,
  fields: Fields = {}
): ProviderReportSummary {
  return {
    providerId,
    providerLabel,
    reportStartDay: start,
    reportEndDay: end,
    // Stale on purpose: no panel may take its days from a label.
    reportAgeLabel: "28-day window",
    comparisonMetric: { value: 500, label: "requests", unit: "requests" },
    spendProjection: buildSpendProjection([{ date: start, costUsd: 100 }], "actual", undefined, {
      start,
      end
    }),
    perModelBreakdown: [],
    ...fields
  } as unknown as ProviderReportSummary;
}

const copilot = (start: string, end: string) =>
  summary("github-copilot", "GitHub Copilot", start, end, {
    // 48,000 tokens a day over 100 days = 100 tokens a minute in 8 hours
    cliInputTokens: 4_000_000,
    cliOutputTokens: 800_000
  });
const claudeCode = (start: string, end: string) =>
  summary("claude-code", "Claude Code", start, end, {
    inputTokens: 480_000,
    outputTokens: 0,
    cacheCreationTokens: 0,
    cacheReadTokens: 0
  });
const codex = (start: string, end: string) =>
  summary("codex", "OpenAI Codex", start, end, { inputTokens: 480_000, outputTokens: 0 });

const rowOf = (name: string) => screen.getAllByText(name)[0].closest("tr") as HTMLElement;
const cells = (row: HTMLElement) => within(row).getAllByRole("cell").map((c) => c.textContent);

// "Total" is a column head as well
const totalRow = () => screen.getAllByText("Total").at(-1)!.closest("tr") as HTMLElement;

afterEach(cleanup);

describe("AzureQuotaPanel", () => {
  it("divides Copilot tokens by the days of the report", () => {
    render(<AzureQuotaPanel summaries={[copilot("2026-01-01", "2026-04-10")]} />);

    expect(cells(rowOf("GitHub Copilot CLI"))).toEqual([
      "GitHub Copilot CLI", "2026-01-01 → 2026-04-10", "100-day window",
      "4,800,000", "—", "100", "avg used ×4.7"
    ]);
    // Peak, twice the growth, and the next clean step
    expect(cells(rowOf("claude-3.7-sonnet")).slice(2, 5)).toEqual(["100", "200", "5,000"]);
  });

  it("says which part is from April 2026 and which is not", () => {
    const { container } = render(<AzureQuotaPanel summaries={[copilot("2026-01-01", "2026-04-10")]} />);
    expect(container).toHaveTextContent(
      "Peak factors measured in April 2026 · usage from the periods shown"
    );
    expect(container).not.toHaveTextContent("EOM April 2026 basis");
  });

  it("takes the Claude Code days from the dates, not from the label", () => {
    render(<AzureQuotaPanel summaries={[claudeCode("2026-03-01", "2026-03-10")]} />);
    expect(cells(rowOf("Claude Code (direct API)")).slice(2, 6)).toEqual([
      "10-day window", "480,000", "0", "100"
    ]);
  });

  it("shows no average and requests no quota when the period is unknown", () => {
    render(<AzureQuotaPanel summaries={[codex("2026-03-10", "2026-03-01"), claudeCode("", "")]} />);

    expect(cells(rowOf("OpenAI Codex")).slice(1)).toEqual([
      "2026-03-10 → 2026-03-01", "unknown period", "480,000", "—", "—", "—"
    ]);
    expect(cells(rowOf("Claude Code (direct API)")).slice(1)).toEqual([
      "unknown → unknown", "unknown period", "480,000", "0", "—", "—"
    ]);
    expect(screen.queryByText("o3-mini")).not.toBeInTheDocument();
    expect(screen.queryByText("claude-3.7-sonnet")).not.toBeInTheDocument();
    expect(
      screen.getByText("No quota for Claude Code (direct API), OpenAI Codex: the report period is unknown.")
    ).toBeInTheDocument();
  });
});

/** 10, 12, … 28 dollars: a line continued for 30 days would give $1,770. */
const rising = summary("codex", "OpenAI Codex", "2026-03-01", "2026-03-10", {
  spendProjection: buildSpendProjection(
    Array.from({ length: 10 }, (_, i) => ({
      date: `2026-03-${String(i + 1).padStart(2, "0")}`, costUsd: 10 + 2 * i
    })),
    "actual"
  )
});

describe("SpendProjectionPanel", () => {
  it("puts the own period beside every total", () => {
    const { container } = render(
      <SpendProjectionPanel
        summaries={[copilot("2026-01-01", "2026-04-10"), codex("2026-03-01", "2026-03-10")]}
      />
    );

    expect(container).not.toHaveTextContent("28");
    expect(container).toHaveTextContent(
      "flat = average over the whole period × 30 or × 365, not a forecast"
    );
    expect(container).toHaveTextContent(
      "Seat costs assume today's seats and price for the whole period."
    );
    expect(screen.getByRole("columnheader", { name: "Period" })).toBeInTheDocument();
    expect(cells(rowOf("GitHub Copilot")).slice(1, 4)).toEqual(["100 days", "$100.00", "$1.00"]);
    expect(cells(rowOf("OpenAI Codex")).slice(1, 4)).toEqual(["10 days", "$100.00", "$10.00"]);
    const columns = screen.getAllByRole("columnheader").length;
    expect(within(totalRow()).getAllByRole("cell")).toHaveLength(columns);
  });

  it("shows the direction but no amount from a continued line", () => {
    const { container } = render(<SpendProjectionPanel summaries={[rising]} />);

    expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
      "Provider", "Period", "Total", "Daily avg", "Monthly (flat)", "Annual (flat)", "Source", "Trend"
    ]);
    expect(cells(rowOf("OpenAI Codex"))).toEqual([
      "OpenAI Codex", "10 days", "$190.00", "$19.00", "$570.00", "$6,935.00", "Actual", "↑"
    ]);
    expect(cells(totalRow())).toEqual(["Total", "", "", "", "$570.00", "$6,935.00", "", ""]);
    expect(container).not.toHaveTextContent(/trended|slope/i);
    expect(container).toHaveTextContent("arrow = direction of the cost since the first day with a cost");
  });

  it("keeps the total but shows no average for an unknown period", () => {
    render(
      <SpendProjectionPanel
        summaries={[codex("2026-03-10", "2026-03-01"), copilot("2026-01-01", "2026-04-10")]}
      />
    );

    expect(cells(rowOf("OpenAI Codex")).slice(1, 6)).toEqual([
      "unknown period", "$100.00", "—", "—", "—"
    ]);
    expect(cells(totalRow()).slice(4, 6)).toEqual(["—", "—"]);
  });
});

describe("ProviderComparisonSection", () => {
  it("names the period of every bar", () => {
    const { container } = render(
      <ProviderComparisonSection
        summaries={[
          copilot("2026-01-01", "2026-04-10"),
          claudeCode("2026-03-01", "2026-03-01"),
          codex("", "")
        ]}
      />
    );

    expect(container).not.toHaveTextContent("28-day");
    expect(screen.getByRole("meter", { name: "GitHub Copilot: 500 requests, 100 days" })).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "Claude Code: 500 requests, 1 day" })).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "OpenAI Codex: 500 requests, unknown period" })).toBeInTheDocument();
  });
});

describe("report cards", () => {
  it("names the prorated days in the Copilot footnote", () => {
    const card = summary("github-copilot", "GitHub Copilot", "2026-01-01", "2026-04-10", {
      totalInteractions: null, cliInputTokens: null, cliModelsUsed: [],
      perModelBreakdown: [
        { model: "model-a", features: [], interactionCount: 1, costUsd: 5, tokensUnavailable: true }
      ]
    });
    const { container } = render(<GitHubCopilotReportCard summary={card as never} />);
    expect(container).toHaveTextContent(
      "Seat cost for 100 days, allocated by interaction share across all features. " +
        "It assumes today's seats and price for the whole period."
    );
  });

  it("names the seat-cost period beside a shorter usage period", () => {
    const card = summary("github-copilot", "GitHub Copilot", "2026-03-12", "2026-04-10", {
      totalInteractions: null, cliInputTokens: null, cliModelsUsed: [],
      reportAgeLabel: "30-day window",
      spendProjection: buildSpendProjection([{ date: "2026-01-01", costUsd: 100 }], "seat_based", undefined, {
        start: "2026-01-01", end: "2026-04-10"
      }),
      perModelBreakdown: [
        { model: "model-a", features: [], interactionCount: 1, costUsd: 5, tokensUnavailable: true }
      ]
    });
    const { container } = render(<GitHubCopilotReportCard summary={card as never} />);
    expect(container).toHaveTextContent("30-day window");
    expect(container).toHaveTextContent("Seat cost for 100 days");
  });

  it("names the days of the charged Cursor cost", () => {
    const card = summary("cursor", "Cursor", "2026-03-01", "2026-03-10", {
      actualCostUsd: 12, usageEventCount: 3, seatCount: 1, totalCmdkUsages: 0,
      totalComposerRequests: 0, totalChatRequests: 0, totalAgentRequests: 0, totalUsageBasedReqs: 0,
      inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, requestUnitsConsumed: 0,
      fastPremiumRequests: 0, modelsUsed: [], includedSpendUsd: null, kindBreakdown: {}
    });
    const { container, rerender } = render(<CursorReportCard summary={card as never} />);
    expect(container).toHaveTextContent("Actual cost (10 days, charged)");

    // Without events the cost comes from the spend feed, which covers the billing cycle.
    rerender(<CursorReportCard summary={{ ...card, usageEventCount: 0 } as never} />);
    expect(container).toHaveTextContent("Actual cost (billing cycle, charged)");
  });
});

describe("planning figures", () => {
  const long = codex("2026-01-01", "2026-04-10");
  const short = claudeCode("2026-03-01", "2026-03-10");
  const unknown = copilot("", "");

  it("infrastructure sizing knows no window when the dates are unknown", () => {
    expect(normalizeProviderUsage([long, short, unknown]).map((usage) => usage.windowDays)).toEqual([
      100, 10, null
    ]);
  });

  it("the download names the days of every cost", () => {
    const { payload } = createReportExport({ summaries: [long, unknown] }, "json");
    const report = JSON.parse(payload as string).report;
    expect(report.spendProjections.map((row: Fields) => row.periodDays)).toEqual([100, null]);
  });

  it.each(["pdf", "docx", "xlsx", "csv"] as const)(
    "the readable %s download has the flat but no trended amounts",
    (format) => {
      const { payload } = createReportExport({ summaries: [rising] }, format);
      const text = typeof payload === "string" ? payload : new TextDecoder("latin1").decode(payload);
      expect(text).toMatch(/month flat|monthly_flat_usd/);
      expect(text).not.toMatch(/trended|1,?770/i);
    }
  );

  it("the JSON download keeps the trended amounts and says that they are no forecast", () => {
    const { payload } = createReportExport({ summaries: [rising] }, "json");
    const { report } = JSON.parse(payload as string);
    expect(report.spendProjections[0]).toMatchObject({
      trendedMonthlyUsd: 1770, trendedAnnualUsd: 143810
    });
    expect(report.spendProjectionsNote).toBe(
      "trendedMonthlyUsd and trendedAnnualUsd continue a straight line for 30 and 365 days. " +
        "They are not a forecast."
    );
  });

  it("the local model report does not assume 28 days when no period is known", () => {
    const report = buildLocalModelReport([codex("", "")]);
    expect(report.windowDays).toBe(0);
    expect(report.dailyAvgComputeTokens).toBe(0);
  });
});

describe("download", () => {
  it("writes no average for an unknown period", () => {
    const { payload } = createReportExport(
      { summaries: [codex("2026-03-10", "2026-03-01")] },
      "json"
    );
    const report = JSON.parse(payload as string).report;
    expect(report.spendProjections[0]).toMatchObject({
      totalUsd: 100, dailyAvgUsd: null, monthlyFlatUsd: null, annualFlatUsd: null
    });
  });
});
