import { describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";
import {
  isOrphanPreviewKv,
  isOrphanPreviewWorker,
  parseArgs,
  previewNamesForPr,
  PROD_KV_TITLE,
  PROD_WORKER_NAME,
  runCleanup,
} from "./cleanup-cloudflare-previews.mjs";

describe("cleanup-cloudflare-previews", () => {
  it("parses CLI flags and validates --pr", () => {
    expect(parseArgs(["--pr", "278", "--apply"])).toEqual({
      pr: 278,
      pruneOrphans: false,
      keepPrs: new Set(),
      apply: true,
      json: false,
    });

    expect(
      parseArgs(["--prune-orphans", "--keep-pr", "277, 278", "--json"]),
    ).toEqual({
      pr: null,
      pruneOrphans: true,
      keepPrs: new Set([277, 278]),
      apply: false,
      json: true,
    });

    expect(() => parseArgs([])).toThrow(/Specify either --pr/);
    expect(() => parseArgs(["--pr", "abc"])).toThrow(/Invalid --pr/);
  });

  it("never marks production Worker or KV namespace as orphaned", () => {
    expect(isOrphanPreviewWorker(PROD_WORKER_NAME)).toBe(false);
    expect(isOrphanPreviewWorker("unrelated-worker")).toBe(false);
    expect(
      isOrphanPreviewWorker("nunziellasalluce-nunziellasall6afle5n5xfzsxwy"),
    ).toBe(true);
    expect(isOrphanPreviewWorker("nunziellasalluce-branch-feat-foo")).toBe(
      true,
    );
    expect(
      isOrphanPreviewWorker("nunziellasalluce-pr-278", new Set([278])),
    ).toBe(false);
    expect(
      isOrphanPreviewWorker("nunziellasalluce-pr-278", new Set([277])),
    ).toBe(true);

    expect(isOrphanPreviewKv(PROD_KV_TITLE)).toBe(false);
    expect(isOrphanPreviewKv("other-kv")).toBe(false);
    expect(
      isOrphanPreviewKv("nunziellasalluce-ContactSubmissions-pr-276-abc123"),
    ).toBe(true);
    expect(
      isOrphanPreviewKv(
        "nunziellasalluce-ContactSubmissions-pr-278",
        new Set([278]),
      ),
    ).toBe(false);
  });

  it("deletes deterministic PR preview Worker and KV namespace on --pr --apply", async () => {
    expect(previewNamesForPr(278)).toEqual({
      workerName: "nunziellasalluce-pr-278",
      kvTitle: "nunziellasalluce-ContactSubmissions-pr-278",
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: [
            { id: "kv-prod", title: PROD_KV_TITLE },
            {
              id: "kv-278",
              title: "nunziellasalluce-ContactSubmissions-pr-278",
            },
          ],
          result_info: { total_pages: 1 },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true }),
      });

    const res = await runCleanup(
      { pr: 278, pruneOrphans: false, keepPrs: new Set(), apply: true },
      { accountId: "acct", apiToken: "tok", fetchImpl: fetchMock },
    );

    expect(res).toEqual({
      ok: true,
      dryRun: false,
      targetWorkers: ["nunziellasalluce-pr-278"],
      targetKvs: ["nunziellasalluce-ContactSubmissions-pr-278"],
      deletedWorkers: ["nunziellasalluce-pr-278"],
      missingWorkers: [],
      deletedKvs: ["nunziellasalluce-ContactSubmissions-pr-278"],
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1]![0]).toContain(
      "/workers/scripts/nunziellasalluce-pr-278",
    );
    expect(fetchMock.mock.calls[2]![0]).toContain(
      "/storage/kv/namespaces/kv-278",
    );
  });

  it("supports dry-run orphan pruning while protecting prod and open PRs", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: [
            { id: PROD_WORKER_NAME },
            { id: "nunziellasalluce-pr-278" },
            { id: "nunziellasalluce-nunziellasallold123" },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: [
            { id: "kv-prod", title: PROD_KV_TITLE },
            {
              id: "kv-278",
              title: "nunziellasalluce-ContactSubmissions-pr-278",
            },
            {
              id: "kv-old",
              title: "nunziellasalluce-ContactSubmissions-pr-1-xyz",
            },
          ],
          result_info: { total_pages: 1 },
        }),
      });

    const res = await runCleanup(
      { pr: null, pruneOrphans: true, keepPrs: new Set([278]), apply: false },
      { accountId: "acct", apiToken: "tok", fetchImpl: fetchMock },
    );

    expect(res).toEqual({
      ok: true,
      dryRun: true,
      targetWorkers: ["nunziellasalluce-nunziellasallold123"],
      targetKvs: ["nunziellasalluce-ContactSubmissions-pr-1-xyz"],
      deletedWorkers: [],
      missingWorkers: [],
      deletedKvs: [],
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  describe("property-based production protection and PR preview naming invariants", () => {
    it("never marks production or -prod resources as orphaned across arbitrary keepPrs sets", () => {
      fc.assert(
        fc.property(
          fc.array(fc.integer({ min: 1, max: 99999 }), { maxLength: 10 }),
          fc.stringMatching(/^[a-z0-9-]{1,20}$/),
          (keepList, prefix) => {
            const keepPrs = new Set(keepList);
            expect(isOrphanPreviewWorker(PROD_WORKER_NAME, keepPrs)).toBe(
              false,
            );
            expect(isOrphanPreviewWorker(`${prefix}-prod`, keepPrs)).toBe(
              false,
            );
            expect(
              isOrphanPreviewWorker(`${prefix}-prod-${prefix}`, keepPrs),
            ).toBe(false);
            expect(isOrphanPreviewKv(PROD_KV_TITLE, keepPrs)).toBe(false);
            expect(isOrphanPreviewKv(`${prefix}-prod`, keepPrs)).toBe(false);
          },
        ),
        { numRuns: 150 },
      );
    });

    it("previewNamesForPr pairs deterministically with isOrphanPreviewWorker and isOrphanPreviewKv", () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 1, max: 100000 }),
          fc.array(fc.integer({ min: 1, max: 100000 }), { maxLength: 10 }),
          (prNum, keepList) => {
            const keepPrs = new Set(keepList);
            const { workerName, kvTitle } = previewNamesForPr(prNum);
            const expectedOrphan = !keepPrs.has(prNum);

            expect(isOrphanPreviewWorker(workerName, keepPrs)).toBe(
              expectedOrphan,
            );
            expect(isOrphanPreviewKv(kvTitle, keepPrs)).toBe(expectedOrphan);
          },
        ),
        { numRuns: 150 },
      );
    });

    it("parseArgs validates positive PR numbers and comma-separated keep-pr lists", () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 1, max: 99999 }),
          fc.array(fc.integer({ min: 1, max: 99999 }), {
            minLength: 1,
            maxLength: 5,
          }),
          fc.boolean(),
          (pr, keepIds, apply) => {
            const argv = [
              "--pr",
              String(pr),
              "--keep-pr",
              keepIds.join(", "),
              ...(apply ? ["--apply"] : []),
            ];
            const parsed = parseArgs(argv);
            expect(parsed.pr).toBe(pr);
            expect(parsed.apply).toBe(apply);
            for (const id of keepIds) {
              expect(parsed.keepPrs.has(id)).toBe(true);
            }
          },
        ),
        { numRuns: 80 },
      );

      fc.assert(
        fc.property(fc.integer({ min: -1000, max: 0 }), (badPr) => {
          expect(() => parseArgs(["--pr", String(badPr)])).toThrow(
            /Invalid --pr/,
          );
        }),
        { numRuns: 50 },
      );
    });
  });
});
