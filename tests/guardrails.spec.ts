import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(__dirname, "..");

interface HostEntry {
  handle: string;
  host?: string;
  hostPattern?: string;
  origin?: string;
  scheme?: string;
  basePath?: string;
  purpose: string;
}

interface HostCategory {
  description: string;
  hosts: HostEntry[];
}

interface HostsConfig {
  wordpressApi: HostCategory;
  cloudflareDeployment: HostCategory;
}

const RAW_SECRET_PATTERNS = [
  /ghp_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /AKIA[0-9A-Z]{16}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /CASE_STUDY_PASSWORD\s*[:=]\s*["'][^"']{4,}["']/,
  /CLOUDFLARE_API_TOKEN\s*[:=]\s*["'][^"']{8,}["']/,
];

const NETLIFY_CLAIM_PATTERNS = [
  /(?<!never\s)(?<!not\s)\bdeploy(?:s|ing)?\s+(?:production|previews|solely|to)\s+netlify/i,
  /(?<!never\s)(?<!not\s)\bhosted\s+on\s+netlify/i,
  /\bhosting\s+target\s+is\s+netlify/i,
  /netlify\.app/i,
  /netlify\.com/i,
];

const STATIC_FILES = {
  alchemy: path.join(REPO_ROOT, "alchemy.run.ts"),
  deployWorkflow: path.join(
    REPO_ROOT,
    ".github/workflows/deploy-cloudflare.yml",
  ),
  packageJson: path.join(REPO_ROOT, "package.json"),
  whyDoc: path.join(REPO_ROOT, "why/hosting-and-auth.md"),
  hostsJson: path.join(REPO_ROOT, "hosts.json"),
  netlifyToml: path.join(REPO_ROOT, "netlify.toml"),
  netlifyDir: path.join(REPO_ROOT, ".netlify"),
} as const;

type StaticFileKey = keyof typeof STATIC_FILES;

function readRepoFile(key: StaticFileKey): string {
  return fs.readFileSync(STATIC_FILES[key], "utf8");
}

function assertNoRawSecrets(content: string, label: string): void {
  for (const pattern of RAW_SECRET_PATTERNS) {
    expect(content, `${label} matched secret pattern ${pattern}`).not.toMatch(
      pattern,
    );
  }
}

describe("factory guardrails", () => {
  it("targets Cloudflare Workers via Alchemy rather than Netlify", () => {
    const alchemyConfig = readRepoFile("alchemy");
    const deployWorkflow = readRepoFile("deployWorkflow");
    const packageJson = JSON.parse(readRepoFile("packageJson")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };

    expect(alchemyConfig).toContain("Cloudflare.Website.Nuxt");
    expect(alchemyConfig).toContain("Cloudflare.KV.Namespace");
    expect(alchemyConfig).toContain("Cloudflare.providers()");
    expect(alchemyConfig).toContain("CASE_STUDY_PASSWORD");
    expect(alchemyConfig).not.toMatch(/netlify/i);

    expect(deployWorkflow).toContain("yarn alchemy deploy");
    expect(deployWorkflow).not.toMatch(/netlify/i);

    expect(fs.existsSync(STATIC_FILES.netlifyToml)).toBe(false);
    expect(fs.existsSync(STATIC_FILES.netlifyDir)).toBe(false);

    const allDeps = {
      ...packageJson.dependencies,
      ...packageJson.devDependencies,
    };
    for (const depName of Object.keys(allDeps)) {
      expect(depName.toLowerCase()).not.toContain("netlify");
    }
    for (const scriptVal of Object.values(packageJson.scripts ?? {})) {
      expect(scriptVal.toLowerCase()).not.toContain("netlify");
    }
  });

  it("documents Cloudflare hosting, edge auth, and dual-viewport visual checks in why/hosting-and-auth.md", () => {
    const relPath = "why/hosting-and-auth.md";
    expect(fs.existsSync(STATIC_FILES.whyDoc)).toBe(true);

    const doc = readRepoFile("whyDoc");
    const normalized = doc.replace(/\s+/g, " ").trim();
    expect(normalized.length).toBeGreaterThan(0);
    expect(doc).not.toContain("\u2014");

    expect(normalized).toContain("Cloudflare Workers");
    expect(normalized).toContain("Alchemy");
    expect(normalized).toContain("deploy-cloudflare.yml");
    expect(normalized).toMatch(/never\s+deploys\s+to\s+Netlify/i);

    expect(normalized).toContain("CASE_STUDY_PASSWORD");
    expect(normalized).toContain("Cloudflare");
    expect(normalized).toContain("GitHub Secrets");
    expect(normalized).toMatch(/never\s+in\s+WordPress\s+ACF/i);

    expect(normalized).toContain("1280x800");
    expect(normalized).toContain("390x844");
    expect(normalized).toContain(".github/assets/");

    assertNoRawSecrets(doc, relPath);
    for (const pattern of NETLIFY_CLAIM_PATTERNS) {
      expect(doc).not.toMatch(pattern);
    }
  });

  it("validates hosts.json structure, HTTPS origins, and absence of secrets or Netlify hosts", () => {
    const relPath = "hosts.json";
    expect(fs.existsSync(STATIC_FILES.hostsJson)).toBe(true);

    const raw = readRepoFile("hostsJson");
    assertNoRawSecrets(raw, relPath);
    expect(raw.toLowerCase()).not.toContain("netlify");

    const parsed = JSON.parse(raw) as HostsConfig;
    expect(parsed.wordpressApi).toBeDefined();
    expect(parsed.cloudflareDeployment).toBeDefined();
    expect(parsed.wordpressApi.hosts.length).toBeGreaterThanOrEqual(1);
    expect(parsed.cloudflareDeployment.hosts.length).toBeGreaterThanOrEqual(1);

    const allHosts = [
      ...parsed.wordpressApi.hosts,
      ...parsed.cloudflareDeployment.hosts,
    ];
    const handles = new Set<string>();

    for (const entry of allHosts) {
      expect(entry.handle).toMatch(/^[a-z0-9-]+$/);
      expect(handles.has(entry.handle)).toBe(false);
      handles.add(entry.handle);
      expect(entry.purpose.trim().length).toBeGreaterThan(0);

      if (entry.origin) {
        const url = new URL(entry.origin);
        expect(url.protocol).toBe("https:");
        if (entry.host) {
          expect(url.hostname).toBe(entry.host);
        }
      } else {
        expect(entry.hostPattern).toBeTruthy();
        expect(entry.scheme).toBe("https");
      }

      const serialized = JSON.stringify(entry).toLowerCase();
      expect(serialized).not.toContain("password");
      expect(serialized).not.toContain("token");
      expect(serialized).not.toContain("secret");
    }

    const wpHosts = parsed.wordpressApi.hosts.map((h) => h.host);
    expect(wpHosts).toContain("nunziella.moustachedesign.fyi");

    const cfHosts = parsed.cloudflareDeployment.hosts.map(
      (h) => h.host ?? h.hostPattern,
    );
    expect(cfHosts).toContain("nunziellasalluce.com");
    expect(cfHosts).toContain("api.cloudflare.com");
    expect(cfHosts).toContain("*.nunziellasalluce.workers.dev");
  });
});
