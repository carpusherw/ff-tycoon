import { expect, test } from '@playwright/test';
import { BASE_PATH, LINK_PREVIEW, SITE_URL } from '../vite.config';

const image = `${SITE_URL}${LINK_PREVIEW.image}`;

/** Every link-preview tag the built page carries, and what it says. */
const TAGS: [selector: string, attr: 'content' | 'href', value: string][] = [
  ['meta[name="description"]', 'content', LINK_PREVIEW.description],
  ['meta[property="og:type"]', 'content', 'website'],
  ['meta[property="og:site_name"]', 'content', 'FF Tycoon'],
  ['meta[property="og:title"]', 'content', 'FF Tycoon'],
  ['meta[property="og:description"]', 'content', LINK_PREVIEW.description],
  ['meta[property="og:url"]', 'content', SITE_URL],
  ['meta[property="og:image"]', 'content', image],
  ['meta[property="og:image:width"]', 'content', String(LINK_PREVIEW.imageWidth)],
  ['meta[property="og:image:height"]', 'content', String(LINK_PREVIEW.imageHeight)],
  ['meta[property="og:image:alt"]', 'content', LINK_PREVIEW.imageAlt],
  ['meta[name="twitter:card"]', 'content', 'summary_large_image'],
  ['meta[name="twitter:title"]', 'content', 'FF Tycoon'],
  ['meta[name="twitter:description"]', 'content', LINK_PREVIEW.description],
  ['meta[name="twitter:image"]', 'content', image],
  ['link[rel="canonical"]', 'href', SITE_URL],
];

test('the built page carries each link-preview tag once, and serves the picture they name', async ({ page }) => {
  await page.goto('./');
  for (const [selector, attr, value] of TAGS) {
    const tag = page.locator(`head ${selector}`);
    await expect(tag, selector).toHaveCount(1);
    await expect(tag, selector).toHaveAttribute(attr, value);
  }

  // The picture is served here at the path it has on the live site.
  const path = new URL(image).pathname;
  expect(path).toBe(`${BASE_PATH}${LINK_PREVIEW.image}`);
  const res = await page.request.get(new URL(path, page.url()).href);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('image/png');
  const bytes = new Uint8Array(await res.body());
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(String.fromCharCode(...bytes.subarray(1, 4))).toBe('PNG');
  expect({ width: header.getUint32(16), height: header.getUint32(20) }).toEqual({
    width: LINK_PREVIEW.imageWidth,
    height: LINK_PREVIEW.imageHeight,
  });
});
