import { describe, expect, it } from "vitest";
import { ref } from "vue";
import * as fc from "fast-check";
import { useImageSources } from "./useImageSources";
import type { WPImage } from "~/types/acf";

const optionalUrlArb = fc.option(fc.webUrl(), { nil: undefined });

const wpImageArb: fc.Arbitrary<WPImage> = fc.record({
  id: fc.option(fc.integer({ min: 1, max: 100000 }), { nil: undefined }),
  url: fc.webUrl(),
  alt: fc.option(fc.string({ maxLength: 40 }), { nil: undefined }),
  sizes: fc.option(
    fc.record({
      small: optionalUrlArb,
      medium: optionalUrlArb,
      medium_large: optionalUrlArb,
      large: optionalUrlArb,
      ultra: optionalUrlArb,
    }),
    { nil: undefined },
  ),
});

describe("app/composables/useImageSources properties", () => {
  it("always resolves string URLs without throwing for arbitrary WPImage inputs", () => {
    fc.assert(
      fc.property(
        fc.option(wpImageArb, { nil: undefined }),
        fc.option(wpImageArb, { nil: undefined }),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (image, imageMobile, isThumb, highQuality, mobileViewport) => {
          const isMobile = ref(mobileViewport);
          const { mobileSrc, getImage, fallbackSrc } = useImageSources(
            { image, imageMobile, isThumb, highQuality },
            isMobile,
          );

          expect(typeof mobileSrc.value).toBe("string");
          expect(typeof fallbackSrc.value).toBe("string");

          if (isThumb && image?.sizes?.small) {
            expect(getImage.value).toBe(image.sizes.small);
          } else {
            expect(getImage.value).toBe(false);
          }

          if (!mobileViewport) {
            const expectedDesktop =
              getImage.value || image?.sizes?.ultra || image?.url || "";
            expect(fallbackSrc.value).toBe(expectedDesktop);
          }
        },
      ),
      { numRuns: 150 },
    );
  });

  it("prioritizes distinct imageMobile URL when not overridden by bio-mobile optimization", () => {
    fc.assert(
      fc.property(
        wpImageArb,
        wpImageArb,
        fc.boolean(),
        (image, imageMobile, highQuality) => {
          fc.pre(
            !image.url
              .toLowerCase()
              .includes("bio-nunziella-salluce-design.jpg"),
          );
          const distinctImage = { ...image, id: 1 };
          const distinctMobile = { ...imageMobile, id: 2 };
          const isMobile = ref(true);

          const { mobileSrc } = useImageSources(
            {
              image: distinctImage,
              imageMobile: distinctMobile,
              highQuality,
            },
            isMobile,
          );

          expect(mobileSrc.value).toBe(distinctMobile.url);
        },
      ),
      { numRuns: 80 },
    );
  });

  it("uses the dedicated mobile bio asset when highQuality is false", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(
          "Bio-Nunziella-Salluce-Design.jpg",
          "bio-nunziella-salluce-design.jpg",
          "BIO-NUNZIELLA-SALLUCE-DESIGN.JPG",
        ),
        fc.option(wpImageArb, { nil: undefined }),
        (filename, imageMobile) => {
          const isMobile = ref(true);
          const { mobileSrc } = useImageSources(
            {
              image: {
                id: 10,
                url: `https://nunziella.moustachedesign.fyi/wp-content/uploads/2019/05/${filename}`,
              },
              imageMobile,
              highQuality: false,
            },
            isMobile,
          );

          expect(mobileSrc.value).toBe(
            "https://nunziella.moustachedesign.fyi/wp-content/uploads/2019/05/Bio-Nunziella-Salluce-Design-mobile.jpg",
          );
        },
      ),
      { numRuns: 20 },
    );
  });
});
