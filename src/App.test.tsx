import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import App from "./App";

const sameOriginRefreshUrl = "http://localhost:3000/api/refresh";

describe("App", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders the GitHub Copilot bootstrap page", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false
      })
    );

    render(<App />);

    expect(
      screen.getByText("Multi-provider token consumption dashboard")
    ).toBeInTheDocument();
    expect(screen.getAllByText(/GitHub Copilot/).length).toBeGreaterThan(0);

  });

  it("renders the report export call to action with all supported choices", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false
      })
    );

    render(<App />);

    expect(
      screen.getByRole("button", { name: "Download data" })
    ).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "PDF of reports" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "DOCX" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "XLSX" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "CSV" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "JSON" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "YAML" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Database SQL" })).toBeInTheDocument();

  });

  it("renders the local AI infrastructure sizing section", async () => {
    vi.stubGlobal("fetch", stubClaudeCodeSnapshot());

    render(<App />);

    expect(await screen.findByText("Local AI Infrastructure Sizing")).toBeInTheDocument();
    expect(screen.getByText("Executive Hardware Decision Summary")).toBeInTheDocument();
    expect(screen.getByText("Hardware Budget Required by Scope")).toBeInTheDocument();
    expect(screen.getByText("Budget math scope")).toBeInTheDocument();
    expect(screen.getByText("Selected scope baseline")).toBeInTheDocument();
    expect(screen.getAllByText(/production-pod planning envelope/).length).toBeGreaterThan(0);
    expect(screen.getByText(/GitHub Copilot CLI token telemetry is not present/)).toBeInTheDocument();
    expect(screen.getAllByText("Target first-server migration objective").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Estimated full-workload capacity").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Safe initial production routing").length).toBeGreaterThan(0);
    expect(screen.getByText("First-server recommendation")).toBeInTheDocument();
    expect(screen.getByText("Provider traffic normalized")).toBeInTheDocument();
    expect(screen.getByText("Workload scope sizing")).toBeInTheDocument();
    expect(screen.getByText("Route class migration plan")).toBeInTheDocument();
    expect(screen.getByText("Financial payback model")).toBeInTheDocument();
    expect(screen.getByText("Benchmark gates")).toBeInTheDocument();

    const budgetScopeSelect = screen.getByRole("combobox", { name: "Budget math scope" });
    fireEvent.change(budgetScopeSelect, { target: { value: "all_provider_traffic" } });
    const selectedScopeCard = screen.getByText("Selected scope baseline").closest(".infra-card");
    expect(selectedScopeCard).toHaveTextContent("All-provider traffic sizing");
  });

  it("exports the selected infrastructure budget scope", async () => {
    vi.stubGlobal("fetch", stubClaudeCodeSnapshot());
    let capturedBlob: Blob | null = null;
    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    const createObjectUrl = vi.fn((blob: Blob) => {
      capturedBlob = blob;
      return "blob:token-report";
    });
    const revokeObjectUrl = vi.fn();
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: createObjectUrl
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectUrl
    });

    try {
      render(<App />);

      const budgetScopeSelect = await screen.findByRole("combobox", {
        name: "Budget math scope"
      });
      fireEvent.change(budgetScopeSelect, { target: { value: "all_provider_traffic" } });
      fireEvent.change(screen.getByRole("combobox", { name: "Format" }), {
        target: { value: "json" }
      });
      fireEvent.click(screen.getByRole("button", { name: "Download data" }));

      await waitFor(() => {
        expect(capturedBlob).not.toBeNull();
      });
      const exportedBlob = capturedBlob;
      if (!exportedBlob) throw new Error("Expected export blob to be captured");
      const payload = JSON.parse(await readBlobText(exportedBlob)) as {
        report: {
          localInfrastructureSizing: {
            hardwareBudgetSummary: {
              selectedScope: string;
            };
            workloadSummary: {
              allProviderComputeTps: number;
              selectedScopeComputeTps: number;
            };
          };
        };
      };
      const infrastructureSizing = payload.report.localInfrastructureSizing;
      expect(infrastructureSizing.hardwareBudgetSummary.selectedScope).toBe(
        "all_provider_traffic"
      );
      expect(infrastructureSizing.workloadSummary.selectedScopeComputeTps).toBeCloseTo(
        infrastructureSizing.workloadSummary.allProviderComputeTps,
        6
      );
    } finally {
      Object.defineProperty(URL, "createObjectURL", {
        configurable: true,
        value: originalCreateObjectUrl
      });
      Object.defineProperty(URL, "revokeObjectURL", {
        configurable: true,
        value: originalRevokeObjectUrl
      });
      clickSpy.mockRestore();
    }
  });

  it("prefers accumulated provider snapshots before falling back to latest snapshots", async () => {
    const fetchStub = vi.fn().mockResolvedValue({ ok: false });
    vi.stubGlobal("fetch", fetchStub);

    render(<App />);

    await waitFor(() => {
      expect(fetchStub).toHaveBeenCalledWith(
        expect.stringContaining("/data/github-copilot/accumulated-metadata.json")
      );
    });
  });

  it("shows report data coverage instead of a browser reload timestamp", async () => {
    vi.stubGlobal("fetch", stubClaudeCodeSnapshot());

    render(<App />);

    expect(await screen.findByText("Report generated 2026-06-07 17:10 UTC | data through 2026-06-07")).toBeInTheDocument();
    expect(screen.queryByText(/^Updated /i)).not.toBeInTheDocument();
  });

  it("shows the persisted report generation timestamp when snapshots provide one", async () => {
    const fetchStub = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/data/claude-code/accumulated-metadata.json")) {
        return Promise.resolve({
          json: async () => ({
            dailyBuckets: [
              {
                cacheCreationTokens: 0,
                cacheReadTokens: 0,
                date: "2026-06-07",
                inputTokens: 1,
                models: {},
                outputTokens: 1,
                requestCount: 1,
                webFetchRequests: 0,
                webSearchRequests: 0
              }
            ],
            generatedAt: "2026-06-07T17:10:00.000Z",
            modelsUsed: [],
            monthlySeatCost: 200,
            sessionCount: 1
          }),
          ok: true
        });
      }

      return Promise.resolve({ ok: false });
    });
    vi.stubGlobal("fetch", fetchStub);

    render(<App />);

    expect(
      await screen.findByText(
        "Report generated 2026-06-07 17:10 UTC | data through 2026-06-07"
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Updated /i)).not.toBeInTheDocument();
  });

  it("shows latest forensic consensus in the local model migration report", async () => {
    const fetchStub = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/data/claude-code/accumulated-metadata.json")) {
        return Promise.resolve({ json: async () => CLAUDE_CODE_SNAPSHOT, ok: true });
      }
      if (url.includes("/data/integration/forensic-runs.json")) {
        return Promise.resolve({
          json: async () => ({
            latestRunId: "dynamic-forensic-test",
            runs: {
              "dynamic-forensic-test": {
                parentSynthesis: {
                  confidence: 0.95,
                  dissentingFindings: [
                    {
                      details: "Tail workloads exceed the current local candidate set.",
                      severity: "high",
                      title: "Tail context remains hosted"
                    }
                  ],
                  recommendation:
                    "Route short-context completions locally; keep tail-context agents hosted.",
                  reviewerCount: 7
                },
                reviewerArtifacts: [
                  { bridgeProviderKind: "codex", reviewerModel: "gpt", status: "completed" }
                ],
                runId: "dynamic-forensic-test",
                status: "completed",
                updatedAt: "2026-06-08T23:44:56.380Z"
              }
            }
          }),
          ok: true
        });
      }

      return Promise.resolve({ ok: false });
    });
    vi.stubGlobal("fetch", fetchStub);

    render(<App />);

    expect(await screen.findByText("Forensic reviewer consensus")).toBeInTheDocument();
    expect(
      screen.getByText("Route short-context completions locally; keep tail-context agents hosted.")
    ).toBeInTheDocument();
    expect(screen.getAllByText(/dynamic-forensic-test/)).toHaveLength(2);
    expect(screen.getByText(/Applied forensic guidance/)).toBeInTheDocument();
    expect(screen.getAllByText(/partial local migration/).length).toBeGreaterThan(0);
  });

  it("lets operators scope on-prem model profiles by tenant pipeline", async () => {
    vi.stubGlobal("fetch", stubClaudeCodeSnapshot());

    render(<App />);

    const scopeSelect = await screen.findByRole("combobox", { name: "Tenant pipeline scope" });
    expect(scopeSelect).toHaveValue("all_provider_traffic");
    expect(screen.getByRole("option", { name: "All KDTIX provider traffic" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Repo Automation" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Agent Memory" })).toBeInTheDocument();

    fireEvent.change(scopeSelect, { target: { value: "repo_automation_project" } });

    expect(scopeSelect).toHaveValue("repo_automation_project");
    expect(screen.getByText(/Current tenant: KDTIX/)).toBeInTheDocument();
    expect(screen.getByText(/Pipeline allocation: estimated/)).toBeInTheDocument();
    expect(screen.getAllByText(/Repo Automation/).length).toBeGreaterThan(0);
  });

  it("refresh button requests dynamic refresh before reloading snapshots", async () => {
    const fetchStub = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === sameOriginRefreshUrl) {
        return Promise.resolve({
          json: async () => ({
            jobId: "dynamic-refresh-001",
            status: "completed"
          }),
          ok: true,
          status: 202
        });
      }

      return Promise.resolve({ ok: false });
    });
    vi.stubGlobal("fetch", fetchStub);

    render(<App />);

    await waitFor(() => {
      expect(fetchStub).toHaveBeenCalledWith(
        expect.stringContaining("/data/github-copilot/accumulated-metadata.json")
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /Refresh Report/i }));

    await waitFor(() => {
      expect(fetchStub).toHaveBeenCalledWith(
        sameOriginRefreshUrl,
        expect.objectContaining({
          method: "POST"
        })
      );
    });

    const refreshCall = fetchStub.mock.calls.find(
      ([input]) => String(input) === sameOriginRefreshUrl
    );
    expect(JSON.parse(String(refreshCall?.[1]?.body))).toEqual({
      includeForensicModelProfiles: true,
      includeHuggingFaceRefresh: true,
      mode: "incremental"
    });
    expect(
      await screen.findByText("Refresh job dynamic-refresh-001 completed")
    ).toBeInTheDocument();
  });

  it("refresh button shows progress text while dynamic refresh is pending", async () => {
    const fetchStub = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === sameOriginRefreshUrl) {
        return new Promise(() => {
          // Keep the refresh pending so the in-progress UI state is observable.
        });
      }

      return Promise.resolve({ ok: false });
    });
    vi.stubGlobal("fetch", fetchStub);

    render(<App />);

    await waitFor(() => {
      expect(fetchStub).toHaveBeenCalledWith(
        expect.stringContaining("/data/github-copilot/accumulated-metadata.json")
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /Refresh Report/i }));

    expect(
      await screen.findByText(/Starting refresh: provider data/i)
    ).toBeInTheDocument();
    expect(await screen.findByRole("status", { name: "Refresh activity" })).toBeInTheDocument();
    expect(screen.getByText("Provider Admin APIs")).toBeInTheDocument();
    expect(screen.getByText("Hugging Face candidates")).toBeInTheDocument();
    expect(screen.getByText("Forensic reviewers")).toBeInTheDocument();
    expect(screen.getByText("Report snapshot reload")).toBeInTheDocument();
    expect(screen.getAllByText("Running").length).toBeGreaterThan(0);
    expect(document.querySelector(".refresh-progress__indicator--active")).toBeInTheDocument();
  });

  it("refresh activity panel summarizes provider and forensic job results", async () => {
    const fetchStub = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === sameOriginRefreshUrl) {
        return Promise.resolve({
          json: async () => ({
            forensicRun: {
              reviewerArtifacts: [
                { reviewerModel: "gpt", status: "completed" },
                {
                  degradedReason: "sdlca_bridge_forensic_result_invalid",
                  reviewerModel: "composer",
                  status: "failed"
                }
              ],
              status: "degraded"
            },
            jobId: "dynamic-refresh-002",
            providerResults: [
              { providerId: "github-copilot", status: "completed" },
              { providerId: "cursor", status: "degraded" }
            ],
            status: "degraded"
          }),
          ok: true,
          status: 202
        });
      }

      return Promise.resolve({ ok: false });
    });
    vi.stubGlobal("fetch", fetchStub);

    render(<App />);

    await waitFor(() => {
      expect(fetchStub).toHaveBeenCalledWith(
        expect.stringContaining("/data/github-copilot/accumulated-metadata.json")
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /Refresh Report/i }));

    expect(await screen.findByText("Refresh job dynamic-refresh-002 degraded")).toBeInTheDocument();
    expect(screen.getByText("github-copilot completed; cursor degraded")).toBeInTheDocument();
    expect(screen.getByText("Candidate refresh has not reported a candidate set yet.")).toBeInTheDocument();
    expect(
      screen.getByText("gpt completed; composer failed (invalid reviewer result)")
    ).toBeInTheDocument();
    expect(screen.getByText("Snapshots reloaded after refresh response.")).toBeInTheDocument();
  });

  it("refresh activity panel keeps mixed forensic reviewers running while one is active", async () => {
    const fetchStub = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === sameOriginRefreshUrl) {
        return Promise.resolve({
          json: async () => ({
            forensicRun: {
              reviewerArtifacts: [
                {
                  degradedReason: "sdlca_bridge_forensic_result_invalid",
                  reviewerModel: "gpt",
                  status: "failed"
                },
                { reviewerModel: "composer", status: "running" }
              ],
              status: "running"
            },
            jobId: "dynamic-refresh-mixed-forensics",
            providerResults: [{ providerId: "github-copilot", status: "completed" }],
            status: "degraded"
          }),
          ok: true,
          status: 202
        });
      }

      return Promise.resolve({ ok: false });
    });
    vi.stubGlobal("fetch", fetchStub);

    render(<App />);

    await waitFor(() => {
      expect(fetchStub).toHaveBeenCalledWith(
        expect.stringContaining("/data/github-copilot/accumulated-metadata.json")
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /Refresh Report/i }));

    expect(
      await screen.findByText("Refresh job dynamic-refresh-mixed-forensics degraded")
    ).toBeInTheDocument();
    const forensicsStep = screen.getByText("Forensic reviewers").closest("li") as HTMLElement;
    expect(forensicsStep).toHaveTextContent("Running");
    expect(forensicsStep).toHaveTextContent(
      "gpt failed (invalid reviewer result); composer running"
    );
  });

  it("refresh activity panel uses top-level Hugging Face candidate status for completed jobs", async () => {
    const fetchStub = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === sameOriginRefreshUrl) {
        return Promise.resolve({
          json: async () => ({
            huggingFaceCandidateSetId: "hf-candidates-top-level",
            includeHuggingFaceRefresh: true,
            jobId: "dynamic-refresh-hf",
            providerResults: [{ providerId: "github-copilot", status: "completed" }],
            status: "completed"
          }),
          ok: true,
          status: 202
        });
      }

      return Promise.resolve({ ok: false });
    });
    vi.stubGlobal("fetch", fetchStub);

    render(<App />);

    await waitFor(() => {
      expect(fetchStub).toHaveBeenCalledWith(
        expect.stringContaining("/data/github-copilot/accumulated-metadata.json")
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /Refresh Report/i }));

    expect(await screen.findByText("Refresh job dynamic-refresh-hf completed")).toBeInTheDocument();
    expect(screen.getByText("Candidate refresh request completed.")).toBeInTheDocument();
    expect(
      screen.queryByText("Candidate refresh has not reported a candidate set yet.")
    ).not.toBeInTheDocument();
  });

  it("refresh activity panel marks missing Hugging Face candidates degraded after terminal refresh", async () => {
    const fetchStub = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === sameOriginRefreshUrl) {
        return Promise.resolve({
          json: async () => ({
            includeHuggingFaceRefresh: true,
            jobId: "dynamic-refresh-hf-missing",
            providerResults: [{ providerId: "github-copilot", status: "completed" }],
            status: "completed"
          }),
          ok: true,
          status: 202
        });
      }

      return Promise.resolve({ ok: false });
    });
    vi.stubGlobal("fetch", fetchStub);

    render(<App />);

    await waitFor(() => {
      expect(fetchStub).toHaveBeenCalledWith(
        expect.stringContaining("/data/github-copilot/accumulated-metadata.json")
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /Refresh Report/i }));

    expect(
      await screen.findByText("Refresh job dynamic-refresh-hf-missing completed")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Candidate refresh has not reported a candidate set yet.")
    ).toBeInTheDocument();
    expect(screen.getAllByText("Degraded").length).toBeGreaterThan(0);
  });

  it("refresh activity panel polls accepted background refresh jobs", async () => {
    let pollCount = 0;
    const fetchStub = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === sameOriginRefreshUrl) {
        return Promise.resolve({
          json: async () => ({
            jobId: "dynamic-refresh-async",
            providerResults: [{ providerId: "github-copilot", status: "running" }],
            status: "running"
          }),
          ok: true,
          status: 202
        });
      }

      if (url === `${sameOriginRefreshUrl}/dynamic-refresh-async`) {
        pollCount += 1;
        return Promise.resolve({
          json: async () =>
            pollCount === 1
              ? {
                  jobId: "dynamic-refresh-async",
                  providerResults: [{ providerId: "github-copilot", status: "running" }],
                  status: "running"
                }
              : {
                  jobId: "dynamic-refresh-async",
                  providerResults: [{ providerId: "github-copilot", status: "completed" }],
                  status: "completed"
                },
          ok: true,
          status: 200
        });
      }

      return Promise.resolve({ ok: false });
    });
    vi.stubGlobal("fetch", fetchStub);

    render(<App />);

    await waitFor(() => {
      expect(fetchStub).toHaveBeenCalledWith(
        expect.stringContaining("/data/github-copilot/accumulated-metadata.json")
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /Refresh Report/i }));

    expect(
      await screen.findByText("Refresh job dynamic-refresh-async completed", undefined, {
        timeout: 5_000
      })
    ).toBeInTheDocument();
    expect(fetchStub).toHaveBeenCalledWith(`${sameOriginRefreshUrl}/dynamic-refresh-async`, {
      method: "GET",
      signal: expect.any(AbortSignal)
    });
  });

  it("refresh activity panel explains when forensic reviewers were not dispatched", async () => {
    const fetchStub = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url === sameOriginRefreshUrl) {
        return Promise.resolve({
          json: async () => ({
            forensicRun: {
              bridgeDispatch: {
                executionKind: "forensic",
                status: "not_configured"
              },
              degradedReason: "bridge_forensic_executor_not_configured",
              reviewerArtifacts: [
                { reviewerModel: "sonnet", status: "queued" },
                { reviewerModel: "opus", status: "queued" },
                { reviewerModel: "gpt", status: "queued" }
              ],
              status: "degraded"
            },
            jobId: "dynamic-refresh-not-configured",
            providerResults: [{ providerId: "github-copilot", status: "completed" }],
            status: "degraded"
          }),
          ok: true,
          status: 202
        });
      }

      return Promise.resolve({ ok: false });
    });
    vi.stubGlobal("fetch", fetchStub);

    render(<App />);

    await waitFor(() => {
      expect(fetchStub).toHaveBeenCalledWith(
        expect.stringContaining("/data/github-copilot/accumulated-metadata.json")
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /Refresh Report/i }));

    expect(
      await screen.findByText("Refresh job dynamic-refresh-not-configured degraded")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Bridge forensic executor was not configured; sonnet, opus, gpt were not dispatched."
      )
    ).toBeInTheDocument();
  });

  it("refresh button keeps the report freshness visible when dynamic refresh is blocked", async () => {
    const fetchStub = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/data/claude-code/accumulated-metadata.json")) {
        return Promise.resolve({ json: async () => CLAUDE_CODE_SNAPSHOT, ok: true });
      }
      if (url === sameOriginRefreshUrl) {
        return Promise.resolve({
          json: async () => ({
            message:
              "Token Reporting provider refresh is disabled while TOKEN_REPORTING_READ_ONLY is enabled."
          }),
          ok: false,
          status: 403
        });
      }

      return Promise.resolve({ ok: false });
    });
    vi.stubGlobal("fetch", fetchStub);

    render(<App />);

    await waitFor(() => {
      expect(fetchStub).toHaveBeenCalledWith(
        expect.stringContaining("/data/github-copilot/accumulated-metadata.json")
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /Refresh Report/i }));

    expect(
      await screen.findAllByText(
        "Token Reporting provider refresh is disabled while TOKEN_REPORTING_READ_ONLY is enabled."
      )
    ).toHaveLength(2);
    expect(await screen.findByText("Report generated 2026-06-07 17:10 UTC | data through 2026-06-07")).toBeInTheDocument();
  });

  describe("when report data cannot be read", () => {
    it("shows no figures at all and says so, instead of the built-in samples", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 403 }));

      render(<App />);

      expect(
        await screen.findByText(/Usage figures are not available here/)
      ).toBeInTheDocument();
      expect(document.querySelector(".report-cards")).not.toBeInTheDocument();
      expect(document.body).not.toHaveTextContent("$");
      expect(document.body).not.toHaveTextContent("2026-03-28");
      expect(screen.queryByText("Local AI Infrastructure Sizing")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Download data" })).toBeDisabled();
    });

    it("shows no sample figures while the report data is still loading", () => {
      vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => undefined)));

      render(<App />);

      expect(screen.getByText(/Loading usage figures/)).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent("$");
      expect(document.querySelector(".report-cards")).not.toBeInTheDocument();
    });

    it("leaves out only the providers whose data is missing, and names them", async () => {
      vi.stubGlobal("fetch", stubClaudeCodeSnapshot());

      render(<App />);

      const notice = await screen.findByText(/No usage figures for/);
      expect(notice).toHaveTextContent("GitHub Copilot, Cursor, Claude, OpenAI Codex");
      expect(notice).not.toHaveTextContent("Claude Code");
      expect(document.querySelector(".report-cards")?.children).toHaveLength(1);
      expect(document.body).not.toHaveTextContent("74,200");
      expect(screen.getByRole("button", { name: "Download data" })).toBeEnabled();
    });

    it("treats data that does not fit the expected form as missing", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({ ok: true, json: async () => ({ unexpected: true }) })
      );

      render(<App />);

      expect(
        await screen.findByText(/Usage figures are not available here/)
      ).toBeInTheDocument();
    });

    it("reads the latest file when the accumulated one is damaged", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation((input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes("/data/claude-code/accumulated-metadata.json")) {
            return Promise.resolve({
              json: async () => {
                throw new SyntaxError("Unexpected end of JSON input");
              },
              ok: true
            });
          }
          if (url.includes("/data/claude-code/latest-metadata.json")) {
            return Promise.resolve({ json: async () => CLAUDE_CODE_SNAPSHOT, ok: true });
          }
          return Promise.resolve({ ok: false });
        })
      );

      render(<App />);

      expect(await screen.findByText(/No usage figures for/)).not.toHaveTextContent("Claude Code");
      expect(document.querySelector(".report-cards")?.children).toHaveLength(1);
    });

    it("requests no quota for a provider whose data is missing", async () => {
      vi.stubGlobal("fetch", stubClaudeCodeSnapshot());

      render(<App />);

      await screen.findByRole("heading", { name: "Quota Request Calculator" });
      const panel = document.querySelector(".quota-panel");
      expect(panel).toHaveTextContent("Claude Code (direct API)");
      expect(panel).toHaveTextContent("claude-3.5-haiku");
      expect(panel).not.toHaveTextContent("OpenAI Codex");
      expect(panel).not.toHaveTextContent("GitHub Copilot CLI");
      expect(panel).not.toHaveTextContent("o3-mini");
    });

    it("drops the old figures when a reload can no longer read them", async () => {
      let readable = true;
      const good = stubClaudeCodeSnapshot();
      vi.stubGlobal(
        "fetch",
        vi.fn().mockImplementation((input: RequestInfo | URL) =>
          readable ? good(input) : Promise.resolve({ ok: false, status: 403, json: async () => ({}) })
        )
      );

      render(<App />);
      await screen.findByText(/No usage figures for/);
      readable = false;
      fireEvent.click(screen.getByRole("button", { name: /Refresh Report/ }));

      expect(await screen.findByText(/Usage figures are not available here/)).toBeInTheDocument();
      expect(document.querySelector(".report-cards")).not.toBeInTheDocument();
    });
  });
});

const CLAUDE_CODE_SNAPSHOT = {
  dailyBuckets: [
    {
      cacheCreationTokens: 0,
      cacheReadTokens: 0,
      date: "2026-06-07",
      inputTokens: 1_000_000,
      models: {},
      outputTokens: 200_000,
      requestCount: 100,
      webFetchRequests: 0,
      webSearchRequests: 0
    }
  ],
  generatedAt: "2026-06-07T17:10:00.000Z",
  modelsUsed: [],
  monthlySeatCost: 200,
  sessionCount: 1
};

/** Only Claude Code has report data; every other read is refused. */
function stubClaudeCodeSnapshot(
  other: (url: string) => Promise<unknown> | undefined = () => undefined
) {
  return vi.fn().mockImplementation((input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/data/claude-code/accumulated-metadata.json")) {
      return Promise.resolve({ json: async () => CLAUDE_CODE_SNAPSHOT, ok: true });
    }
    return other(url) ?? Promise.resolve({ ok: false });
  });
}

function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result)));
    reader.addEventListener("error", () => reject(reader.error));
    reader.readAsText(blob);
  });
}
