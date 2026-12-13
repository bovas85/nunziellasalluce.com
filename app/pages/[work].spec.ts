import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ref } from "vue";
import * as fc from "fast-check";
import WorkPage from "./[work].vue";

// ---------------------------------------------------------------------------
// Module-level state — mutated per test so the hoisted vi.mock closures
// can return different data without needing vi.doMock / vi.resetModules.
// ---------------------------------------------------------------------------
let mockProjects: unknown[] = [];
let mockSlug = "my-project";
let returnNullData = false;
let mockAuthData = { authenticated: false };
let mockRuntimeConfig = { public: { protectedCaseStudies: "" } };

// ---------------------------------------------------------------------------
// Shared project factory
// ---------------------------------------------------------------------------
const makeProject = (overrides: Record<string, unknown> = {}) => ({
  id: 1,
  slug: "my-project",
  title: { rendered: "My Project" },
  acf: {
    status: "true",
    category: "Branding",
    keywords: "my-project, design",
    hero: {
      title: "My Project Hero Title",
      desktop_bg: { url: "https://example.com/hero.jpg", alt: "hero" },
      mobile_bg: { url: "https://example.com/hero-mobile.jpg", alt: "hero" },
    },
    intro: {
      client_name: "ACME Corp",
      deliverables: [{ item: "Logo" }, { item: "Brand Guide" }],
    },
    challenge: {
      title: "The Challenge",
      body: "This is the challenge body.",
      left_list: { title: "Insights", list_item: [] },
      right_list: { title: "Actions", list_item: [] },
      flexible_content: [],
    },
    brand: { title: "The Brand", body: "This is the brand body.", items: [] },
    product: { title: "The Product", body: "This is the product body." },
    seo: {
      description: "SEO description for my project",
      facebook: { sizes: { large: "https://example.com/og.jpg" } },
      twitter: { sizes: { large: "https://example.com/twitter.jpg" } },
    },
    ...overrides,
  },
});

const makeSecondProject = (slug = "second-project", id = 2) => ({
  ...makeProject(),
  id,
  slug,
});

const makeMarketingProject = () =>
  makeProject({
    newsletter: { title: "Newsletter Section" },
    rich_media: { the_content: [] },
  });

// ---------------------------------------------------------------------------
// Hoisted mocks (applied before any import is resolved)
// ---------------------------------------------------------------------------

vi.mock("#app", async (importOriginal) => {
  const actual = await importOriginal<typeof import("#app")>();
  return {
    ...actual,
    useRuntimeConfig: vi.fn(() => mockRuntimeConfig),
    useAsyncData: vi
      .fn()
      .mockImplementation(
        async (
          key: string,
          fetcher: () => Promise<unknown>,
          _options?: unknown,
        ) => {
          // Execute the fetcher so coverage includes the $fetch call path.
          try {
            await fetcher();
          } catch {
            // intentionally ignore — $fetch is not globally available in tests
          }

          if (returnNullData) {
            return { data: ref(null), refresh: vi.fn() };
          }

          if (key === "projects") {
            return { data: ref(mockProjects), refresh: vi.fn() };
          }
          if (key === "case-study-auth") {
            return {
              data: ref(mockAuthData),
              refresh: vi.fn().mockImplementation(async () => {
                mockAuthData = { authenticated: true };
              }),
            };
          }
          return { data: ref(null), refresh: vi.fn() };
        },
      ),
  };
});

vi.mock("vue-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("vue-router")>();
  return {
    ...actual,
    useRoute: vi.fn().mockImplementation(() => ({
      params: { work: mockSlug },
    })),
  };
});

vi.mock("scrollama", () => ({
  default: vi.fn().mockReturnValue({
    setup: vi.fn().mockReturnThis(),
    onStepEnter: vi.fn().mockReturnThis(),
    onStepExit: vi.fn().mockReturnThis(),
    resize: vi.fn(),
    destroy: vi.fn(),
  }),
}));

vi.mock("@vueuse/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@vueuse/core")>();
  return {
    ...actual,
    useWindowScroll: vi.fn().mockReturnValue({ y: ref(0) }),
    useWindowSize: vi
      .fn()
      .mockReturnValue({ width: ref(1024), height: ref(768) }),
  };
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
describe("[work].vue — data fetch", () => {
  beforeEach(() => {
    // Reset shared state before each test
    mockSlug = "my-project";
    mockProjects = [makeProject()];
    mockAuthData = { authenticated: false };
    mockRuntimeConfig = { public: { protectedCaseStudies: "" } };
    returnNullData = false;
    vi.stubGlobal("$fetch", vi.fn().mockResolvedValue([]));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches projects and renders the case-study wrapper when a matching project is found", async () => {
    const wrapper = await mountSuspended(WorkPage);
    expect(wrapper.find(".case-study").exists()).toBe(true);
  });

  it("calls useAsyncData with key 'projects', a fetcher and getCachedData option", async () => {
    const { useAsyncData } = await import("#app");
    const spy = vi.mocked(useAsyncData);
    spy.mockClear();

    await mountSuspended(WorkPage);

    expect(spy).toHaveBeenCalledWith(
      "projects",
      expect.any(Function),
      expect.objectContaining({ getCachedData: expect.any(Function) }),
    );
  });

  it("fetcher calls $fetch with the correct projects endpoint", async () => {
    const { useAsyncData } = await import("#app");
    const spy = vi.mocked(useAsyncData);
    spy.mockClear();

    const fetchSpy = vi.fn().mockResolvedValue([]);
    vi.stubGlobal("$fetch", fetchSpy);

    await mountSuspended(WorkPage);

    const call = spy.mock.calls.find(([k]) => k === "projects") as
      [string, () => Promise<unknown>] | undefined;
    expect(call).toBeDefined();
    const [, fetcher] = call!;
    await fetcher();

    const Config = (await import("@/assets/config")).default;
    expect(fetchSpy).toHaveBeenCalledWith(
      Config.wpDomain + Config.api.projects,
    );

    vi.unstubAllGlobals();
  });

  it("getCachedData reads from nuxtApp.payload.data first, falls back to nuxtApp.static.data", async () => {
    const { useAsyncData } = await import("#app");
    const spy = vi.mocked(useAsyncData);
    spy.mockClear();

    await mountSuspended(WorkPage);

    const call = spy.mock.calls.find(([k]) => k === "projects") as
      | [
          string,
          () => Promise<unknown>,
          { getCachedData: (key: string, app: unknown) => unknown },
        ]
      | undefined;
    expect(call).toBeDefined();
    const [, , options] = call!;

    const payloadApp = {
      payload: { data: { projects: "payload-value" } },
      static: { data: {} },
    };
    expect(options.getCachedData("projects", payloadApp)).toBe("payload-value");

    const staticApp = {
      payload: { data: {} },
      static: { data: { projects: "static-value" } },
    };
    expect(options.getCachedData("projects", staticApp)).toBe("static-value");
  });

  it("filters out projects whose acf.status is not 'true'", async () => {
    // Only the first project has status 'true'; the others should be excluded.
    // The route still matches 'my-project' (first project), so case-study renders.
    mockProjects = [
      makeProject({ status: "true" }),
      makeProject({ status: "false" }),
      { id: 3, slug: "inactive", title: { rendered: "Inactive" }, acf: null },
    ];

    const wrapper = await mountSuspended(WorkPage);
    expect(wrapper.find(".case-study").exists()).toBe(true);
  });

  it("shows UINotFound when no project matches the route slug", async () => {
    mockSlug = "non-existent-slug";

    const wrapper = await mountSuspended(WorkPage);
    expect(wrapper.find(".case-study").exists()).toBe(false);
  });

  it("shows UINotFound when projectsData is null (empty API response)", async () => {
    returnNullData = true;

    const wrapper = await mountSuspended(WorkPage);
    expect(wrapper.find(".case-study").exists()).toBe(false);
  });

  it("renders marketing sections when project has newsletter/rich_media", async () => {
    mockProjects = [makeMarketingProject()];

    const wrapper = await mountSuspended(WorkPage);

    expect(wrapper.find(".case-study").exists()).toBe(true);
    expect(
      wrapper.findComponent({ name: "SectionsWorkEmailNewsletter" }).exists(),
    ).toBe(true);
    expect(
      wrapper.findComponent({ name: "SectionsWorkTheBrand" }).exists(),
    ).toBe(false);
  });

  it("renders non-marketing sections when project has no newsletter/rich_media", async () => {
    const wrapper = await mountSuspended(WorkPage);

    expect(
      wrapper.findComponent({ name: "SectionsWorkTheBrand" }).exists(),
    ).toBe(true);
    expect(
      wrapper.findComponent({ name: "SectionsWorkEmailNewsletter" }).exists(),
    ).toBe(false);
  });

  it("renders previous/next navigation links when multiple projects exist", async () => {
    mockProjects = [makeProject(), makeSecondProject()];

    const wrapper = await mountSuspended(WorkPage);

    expect(wrapper.find(".work-navigation").exists()).toBe(true);
    expect(wrapper.find("a.previous").exists()).toBe(true);
    expect(wrapper.find("a.next").exists()).toBe(true);
  });

  it("wraps around to last project when current project is first (previousProject)", async () => {
    // index 0 = current (my-project), index 2 = last → should be previous
    mockProjects = [
      makeProject(), // index 0 — current
      makeSecondProject("second-project", 2), // index 1
      makeSecondProject("third-project", 3), // index 2 — expected previous
    ];
    mockSlug = "my-project";

    const wrapper = await mountSuspended(WorkPage);
    const prevLink = wrapper.find("a.previous");
    expect(prevLink.attributes("href")).toBe("/third-project");
  });

  it("wraps around to first project when current project is last (nextProject)", async () => {
    // index 2 = current (third-project), index 0 = first → should be next
    mockProjects = [
      makeProject(), // index 0 — expected next
      makeSecondProject("second-project", 2), // index 1
      makeSecondProject("third-project", 3), // index 2 — current
    ];
    mockSlug = "third-project";

    const wrapper = await mountSuspended(WorkPage);
    const nextLink = wrapper.find("a.next");
    expect(nextLink.attributes("href")).toBe("/my-project");
  });

  it("renders password gate when project has acf.protected = 'true' and visitor is unauthenticated", async () => {
    mockProjects = [makeProject({ protected: "true" })];
    mockAuthData = { authenticated: false };

    const wrapper = await mountSuspended(WorkPage);

    expect(wrapper.find(".case-study").exists()).toBe(true);
    expect(wrapper.find("[data-testid='password-gate']").exists()).toBe(true);
    expect(wrapper.findComponent({ name: "SectionsWorkHero" }).exists()).toBe(
      false,
    );
  });

  it("renders password gate when project slug is in runtimeConfig.public.protectedCaseStudies and visitor is unauthenticated", async () => {
    mockProjects = [makeProject()];
    mockSlug = "my-project";
    mockRuntimeConfig.public.protectedCaseStudies = "other-slug,my-project";
    mockAuthData = { authenticated: false };

    const wrapper = await mountSuspended(WorkPage);

    expect(wrapper.find("[data-testid='password-gate']").exists()).toBe(true);
    expect(wrapper.findComponent({ name: "SectionsWorkHero" }).exists()).toBe(
      false,
    );
  });

  it("renders full case study when visitor is authenticated for a protected project", async () => {
    mockProjects = [makeProject({ protected: "true" })];
    mockAuthData = { authenticated: true };

    const wrapper = await mountSuspended(WorkPage);

    expect(wrapper.find("[data-testid='password-gate']").exists()).toBe(false);
    expect(wrapper.findComponent({ name: "SectionsWorkHero" }).exists()).toBe(
      true,
    );
  });

  it("unlocks full case study when password gate emits unlocked event", async () => {
    mockProjects = [makeProject({ protected: "true" })];
    mockAuthData = { authenticated: false };

    const wrapper = await mountSuspended(WorkPage);

    const gate = wrapper.findComponent({ name: "CaseStudyPasswordGate" });
    expect(gate.exists()).toBe(true);

    await gate.vm.$emit("unlocked");
    await wrapper.vm.$nextTick();

    expect(wrapper.find("[data-testid='password-gate']").exists()).toBe(false);
    expect(wrapper.findComponent({ name: "SectionsWorkHero" }).exists()).toBe(
      true,
    );
  });

  it("normalizes protectedCaseStudies CSV lists regardless of casing, whitespace, or empty entries", async () => {
    const slugArb = fc.stringMatching(/^[a-z0-9][a-z0-9-]{1,16}$/);
    const wsArb = fc.stringMatching(/^[ \t]{0,3}$/);

    await fc.assert(
      fc.asyncProperty(
        slugArb,
        fc.array(slugArb, { minLength: 0, maxLength: 3 }),
        wsArb,
        wsArb,
        fc.boolean(),
        async (targetSlug, extraSlugs, leadWs, trailWs, upperTarget) => {
          mockProjects = [makeSecondProject(targetSlug, 1)];
          mockSlug = targetSlug;
          mockAuthData = { authenticated: false };

          const renderedTarget = upperTarget
            ? targetSlug.toUpperCase()
            : targetSlug;
          mockRuntimeConfig.public.protectedCaseStudies = [
            "",
            ...extraSlugs,
            `${leadWs}${renderedTarget}${trailWs}`,
            "   ",
          ].join(",");

          const wrapper = await mountSuspended(WorkPage);
          expect(wrapper.find("[data-testid='password-gate']").exists()).toBe(
            true,
          );
          wrapper.unmount();
        },
      ),
      { numRuns: 10 },
    );
  });

  it("resolves circular previous and next project links for arbitrary published project lists", async () => {
    const slugArb = fc.stringMatching(/^[a-z][a-z0-9-]{1,14}$/);

    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(slugArb, { minLength: 2, maxLength: 6 }),
        fc.nat(),
        async (slugs, rawIdx) => {
          const idx = rawIdx % slugs.length;
          mockRuntimeConfig.public.protectedCaseStudies = "";
          mockAuthData = { authenticated: false };
          mockProjects = slugs.map((slug, i) => makeSecondProject(slug, i + 1));
          mockSlug = slugs[idx]!;

          const wrapper = await mountSuspended(WorkPage);
          const expectedPrev = slugs[(idx - 1 + slugs.length) % slugs.length]!;
          const expectedNext = slugs[(idx + 1) % slugs.length]!;

          expect(wrapper.find("a.previous").attributes("href")).toBe(
            `/${expectedPrev}`,
          );
          expect(wrapper.find("a.next").attributes("href")).toBe(
            `/${expectedNext}`,
          );
          wrapper.unmount();
        },
      ),
      { numRuns: 10 },
    );
  });
});
