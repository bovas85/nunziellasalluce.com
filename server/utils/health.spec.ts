import { afterEach, describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";
import {
  escapeHtml,
  getHealthReport,
  renderHealthHtml,
  type HealthReport,
} from "./health";

describe("server/utils/health", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("escapeHtml neutralizes HTML special characters across arbitrary strings", () => {
    fc.assert(
      fc.property(fc.string(), (raw) => {
        const escaped = escapeHtml(raw);
        expect(escaped).not.toMatch(/[<>"']/);
        const strippedEntities = escaped.replace(
          /&(?:amp|lt|gt|quot|#039);/g,
          "",
        );
        expect(strippedEntities).not.toContain("&");
        if (!/[&<>"']/.test(raw)) {
          expect(escaped).toBe(raw);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("renderHealthHtml escapes untrusted fields and preserves document structure", () => {
    const reportArb: fc.Arbitrary<HealthReport> = fc.record({
      ok: fc.boolean(),
      status: fc.constantFrom("healthy", "unhealthy"),
      commitSha: fc.oneof(
        fc.constant("unknown"),
        fc.stringMatching(/^[0-9a-f]{7,40}$/),
      ),
      commit: fc.record({
        sha: fc.oneof(
          fc.constant("unknown"),
          fc.stringMatching(/^[0-9a-f]{7,40}$/),
        ),
        message: fc.string({ maxLength: 120 }),
        committedAt: fc.string({ maxLength: 40 }),
        url: fc.webUrl(),
      }),
      deploy: fc.record({
        environment: fc.string({ minLength: 1, maxLength: 32 }),
        deployedAt: fc.string({ maxLength: 40 }),
        runUrl: fc.option(fc.webUrl(), { nil: undefined }),
      }),
    });

    fc.assert(
      fc.property(reportArb, (report) => {
        const html = renderHealthHtml(report);
        expect(html.startsWith("<!doctype html>")).toBe(true);
        expect(html.endsWith("</html>")).toBe(true);
        expect(html).toContain(escapeHtml(report.commit.message));
        expect(html).toContain(escapeHtml(report.deploy.environment));
        expect(html).not.toContain("<script>");

        if (report.commit.sha === "unknown") {
          expect(html).toContain("<code>unknown</code>");
        } else {
          expect(html).toContain(escapeHtml(report.commit.sha));
        }
      }),
      { numRuns: 80 },
    );
  });

  it("getHealthReport uses CF_PAGES_COMMIT_SHA or GITHUB_SHA when provided", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[0-9a-f]{7,40}$/), (sha) => {
        vi.stubEnv("CF_PAGES_COMMIT_SHA", sha);
        const report = getHealthReport();
        expect(report.ok).toBe(true);
        expect(report.status).toBe("healthy");
        expect(report.commitSha).toBe(sha);
        expect(report.commit.sha).toBe(sha);
        expect(report.commit.url).toContain(sha);
      }),
      { numRuns: 30 },
    );
  });

  it("getHealthReport falls back to git metadata when env commit SHAs are unset", () => {
    vi.stubEnv("CF_PAGES_COMMIT_SHA", "");
    vi.stubEnv("GITHUB_SHA", "");
    const report = getHealthReport();
    expect(report.ok).toBe(true);
    expect(report.status).toBe("healthy");
    expect(report.commitSha).toMatch(/^[0-9a-f]{40}$|^unknown$/);
    expect(report.commit.message.length).toBeGreaterThan(0);
  });
});
