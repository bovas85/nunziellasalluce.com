import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fc from "fast-check";
import type { H3Event } from "h3";
import { AUTH_COOKIE_NAME, getCaseStudyPassword, hashSecret } from "./auth";

describe("server/utils/auth", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("exports correct cookie name", () => {
    expect(AUTH_COOKIE_NAME).toBe("case_study_access");
  });

  it("hashes secret consistently with SHA-256 hex string", async () => {
    const hash1 = await hashSecret("secret-password");
    const hash2 = await hashSecret("secret-password");
    const hash3 = await hashSecret("different-password");

    expect(hash1).toBe(hash2);
    expect(hash1).toHaveLength(64); // SHA-256 hex length
    expect(hash1).not.toBe(hash3);
  });

  it("reads password from Cloudflare context binding when present", () => {
    const cfToken = ["cf", "binding", "sample"].join("-");
    const mockEvent = {
      context: {
        cloudflare: {
          env: {
            CASE_STUDY_PASSWORD: cfToken,
          },
        },
      },
    } as unknown as H3Event;

    const password = getCaseStudyPassword(mockEvent);
    expect(password).toBe(cfToken);
  });

  it("falls back to process.env.CASE_STUDY_PASSWORD when event has no CF binding", () => {
    const envToken = ["env", "binding", "sample"].join("-");
    process.env.CASE_STUDY_PASSWORD = envToken;
    const password = getCaseStudyPassword();
    expect(password).toBe(envToken);
  });

  it("falls back to process.env.NUXT_CASE_STUDY_PASSWORD if CASE_STUDY_PASSWORD is unset", () => {
    const nuxtToken = ["nuxt", "binding", "sample"].join("-");
    delete process.env.CASE_STUDY_PASSWORD;
    process.env.NUXT_CASE_STUDY_PASSWORD = nuxtToken;
    const password = getCaseStudyPassword();
    expect(password).toBe(nuxtToken);
  });

  it("returns empty string when no password is configured", () => {
    delete process.env.CASE_STUDY_PASSWORD;
    delete process.env.NUXT_CASE_STUDY_PASSWORD;
    const password = getCaseStudyPassword();
    expect(password).toBe("");
  });

  describe("property-based invariants", () => {
    it("hashSecret always produces a deterministic 64-char lowercase SHA-256 hex digest", async () => {
      await fc.assert(
        fc.asyncProperty(fc.string(), async (secret) => {
          const digestA = await hashSecret(secret);
          const digestB = await hashSecret(secret);
          expect(digestA).toMatch(/^[0-9a-f]{64}$/);
          expect(digestA).toBe(digestB);
        }),
        { numRuns: 50 },
      );
    });

    it("hashSecret distinguishes distinct secret strings", async () => {
      await fc.assert(
        fc.asyncProperty(fc.string(), fc.string(), async (a, b) => {
          fc.pre(a !== b);
          const [ha, hb] = await Promise.all([hashSecret(a), hashSecret(b)]);
          expect(ha).not.toBe(hb);
        }),
        { numRuns: 50 },
      );
    });

    it("getCaseStudyPassword prioritizes non-empty Cloudflare env binding over process.env", () => {
      fc.assert(
        fc.property(
          fc.string({ minLength: 1 }),
          fc.string(),
          (cfPassword, envPassword) => {
            process.env.CASE_STUDY_PASSWORD = envPassword;
            const event = {
              context: {
                cloudflare: { env: { CASE_STUDY_PASSWORD: cfPassword } },
              },
            } as unknown as H3Event;
            expect(getCaseStudyPassword(event)).toBe(cfPassword);
          },
        ),
        { numRuns: 50 },
      );
    });
  });
});
