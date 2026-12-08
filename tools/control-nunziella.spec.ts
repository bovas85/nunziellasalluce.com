import { execFile } from "node:child_process";
import http from "node:http";
import path from "node:path";
import { promisify } from "node:util";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { normalizeOrigin, parseCliArgs } from "./control-nunziella-helpers.mjs";

const execFileAsync = promisify(execFile);
const CLI_PATH = path.resolve("tools/control-nunziella.mjs");
const KV_SCRIPT_PATH = path.resolve("tools/verify-kv-restore.mjs");

describe("control-nunziella CLI", () => {
  it("validates Feature Map sync with app/pages and server/routes", async () => {
    const { stdout } = await execFileAsync("node", [
      CLI_PATH,
      "map",
      "--check",
      "--json",
    ]);
    const parsed = JSON.parse(stdout);
    expect(parsed.ok).toBe(true);
    expect(parsed.errors).toEqual([]);
    expect(parsed.codeRoutes).toContain("/");
    expect(parsed.codeRoutes).toContain("/health.json");
    expect(parsed.codeRoutes).toContain("/api/verify-access");
    expect(parsed.codeRoutes).toContain("/api/contact-alert");
  });

  it("performs request --contains and health checks against an HTTP endpoint", async () => {
    const server = http.createServer((req, res) => {
      if (req.url === "/health.json") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            status: "healthy",
            commitSha: "abc1234567",
          }),
        );
        return;
      }
      if (req.url === "/api/contact-alert" && req.method === "POST") {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: false,
            error: "Invalid alert kind. Expected 'error' or 'latency'.",
          }),
        );
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<html><body>Nunziella Salluce</body></html>");
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const origin = `http://127.0.0.1:${port}`;

    try {
      const reqRes = await execFileAsync("node", [
        CLI_PATH,
        "request",
        "GET",
        "/",
        "--origin",
        origin,
        "--contains",
        "Nunziella",
        "--json",
      ]);
      const reqJson = JSON.parse(reqRes.stdout);
      expect(reqJson.ok).toBe(true);
      expect(reqJson.containsMatched).toBe(true);

      const statusRes = await execFileAsync("node", [
        CLI_PATH,
        "request",
        "POST",
        "/api/contact-alert",
        "--origin",
        origin,
        "--status",
        "400",
        "--data",
        "{}",
        "--contains",
        "Invalid alert kind",
        "--json",
      ]);
      const statusJson = JSON.parse(statusRes.stdout);
      expect(statusJson.ok).toBe(true);
      expect(statusJson.status).toBe(400);
      expect(statusJson.expectedStatus).toBe(400);

      const healthRes = await execFileAsync("node", [
        CLI_PATH,
        "health",
        "--origin",
        origin,
        "--sha",
        "abc1234",
        "--json",
      ]);
      const healthJson = JSON.parse(healthRes.stdout);
      expect(healthJson.ok).toBe(true);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("runs isolated KV backup/restore roundtrip drill cleanly", async () => {
    const { stdout } = await execFileAsync("node", [KV_SCRIPT_PATH]);
    const parsed = JSON.parse(stdout);
    expect(parsed.ok).toBe(true);
    expect(parsed.mode).toBe("isolated-dry-run");
    expect(parsed.restoredCount).toBeGreaterThan(0);
  });

  describe("property-based CLI and origin normalization invariants", () => {
    it("normalizeOrigin strips a trailing slash and falls back to localhost for empty inputs", () => {
      expect(normalizeOrigin("")).toBe("http://127.0.0.1:3000");
      expect(normalizeOrigin(undefined)).toBe("http://127.0.0.1:3000");

      fc.assert(
        fc.property(
          fc.webUrl().map((url) => url.replace(/\/+$/, "")),
          fc.boolean(),
          (baseOrigin, withTrailingSlash) => {
            const input = withTrailingSlash ? `${baseOrigin}/` : baseOrigin;
            const normalized = normalizeOrigin(input);
            expect(normalized).toBe(baseOrigin);
            expect(normalizeOrigin(normalized)).toBe(normalized);
          },
        ),
        { numRuns: 100 },
      );
    });

    it("parseCliArgs never lets boolean flags consume following positional arguments", () => {
      const booleanFlags = [
        "json",
        "record",
        "mobile",
        "check",
        "live",
        "help",
      ];
      const tokenArb = fc.stringMatching(
        /^[a-zA-Z0-9./][a-zA-Z0-9._/-]{0,15}$/,
      );

      fc.assert(
        fc.property(
          tokenArb,
          fc.constantFrom(...booleanFlags),
          fc.array(tokenArb, { minLength: 1, maxLength: 4 }),
          (cmd, boolFlag, extraPositionals) => {
            const parsed = parseCliArgs([
              cmd,
              `--${boolFlag}`,
              ...extraPositionals,
            ]);
            expect(parsed.command).toBe(cmd);
            expect(parsed.flags[boolFlag]).toBe(true);
            expect(parsed.positionals).toEqual(extraPositionals);
          },
        ),
        { numRuns: 100 },
      );
    });

    it("parseCliArgs parses --key=value flags without consuming subsequent positionals", () => {
      const keyArb = fc.stringMatching(/^[a-z][a-z0-9-]{0,12}$/);
      const valArb = fc.stringMatching(/^[a-zA-Z0-9._:/-]{1,20}$/);
      const posArb = fc.stringMatching(/^[a-z0-9/]{1,12}$/);

      fc.assert(
        fc.property(keyArb, valArb, posArb, (key, val, positional) => {
          const parsed = parseCliArgs([
            "request",
            `--${key}=${val}`,
            positional,
          ]);
          expect(parsed.command).toBe("request");
          expect(parsed.flags[key]).toBe(val);
          expect(parsed.positionals).toEqual([positional]);
        }),
        { numRuns: 100 },
      );
    });

    it("parseCliArgs binds space-separated values for non-boolean flags", () => {
      const nonBoolKeyArb = fc
        .stringMatching(/^[a-z][a-z0-9-]{0,12}$/)
        .filter(
          (k) =>
            !["json", "record", "mobile", "check", "live", "help"].includes(k),
        );
      const valArb = fc.stringMatching(/^[a-zA-Z0-9./][a-zA-Z0-9._:/-]{0,19}$/);
      const posArb = fc.stringMatching(/^[a-z0-9/]{1,12}$/);

      fc.assert(
        fc.property(nonBoolKeyArb, valArb, posArb, (key, val, positional) => {
          const parsed = parseCliArgs(["request", `--${key}`, val, positional]);
          expect(parsed.command).toBe("request");
          expect(parsed.flags[key]).toBe(val);
          expect(parsed.positionals).toEqual([positional]);
        }),
        { numRuns: 100 },
      );
    });
  });
});
