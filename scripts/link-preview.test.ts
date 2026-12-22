import indexHtml from '/index.html?raw';
import { LINK_PREVIEW, linkPreviewHtml, SITE_URL } from '../vite.config';

/** The pictures in public/, as data URLs, by file name. */
const PUBLIC_PNGS: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob('/public/*.png', { query: '?inline', import: 'default', eager: true }) as Record<string, string>,
  ).map(([path, url]) => [path.slice('/public/'.length), url]),
);

/** The page's head as the build writes it: index.html with the link-preview tags filled in. */
function builtHead(): Document {
  return new DOMParser().parseFromString(linkPreviewHtml(indexHtml, SITE_URL), 'text/html');
}

function meta(doc: Document, attr: 'name' | 'property', key: string): string | null {
  const el = doc.head.querySelector(`meta[${attr}="${key}"]`);
  return el?.getAttribute('content') ?? null;
}

/** A PNG's size, from the header of its data URL. */
function pngSize(dataUrl: string): { width: number; height: number } {
  expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);
  const bytes = Uint8Array.from(atob(dataUrl.slice('data:image/png;base64,'.length)), (c) => c.charCodeAt(0));
  expect(String.fromCharCode(...bytes.subarray(1, 4))).toBe('PNG');
  const header = new DataView(bytes.buffer);
  return { width: header.getUint32(16), height: header.getUint32(20) };
}

describe('link preview', () => {
  it('names the site with one full https address that ends in a slash', () => {
    expect(SITE_URL).toMatch(/^https:\/\/[^/]+\/(.+\/)?$/);
  });

  it('gives the page a description and a title for previews', () => {
    const doc = builtHead();
    expect(meta(doc, 'name', 'description')).toBe(LINK_PREVIEW.description);
    expect(meta(doc, 'property', 'og:title')).toBe('FF Tycoon');
    expect(meta(doc, 'property', 'og:description')).toBe(LINK_PREVIEW.description);
    expect(meta(doc, 'property', 'og:type')).toBe('website');
    expect(meta(doc, 'property', 'og:site_name')).toBe('FF Tycoon');
    expect(meta(doc, 'name', 'twitter:card')).toBe('summary_large_image');
    expect(meta(doc, 'name', 'twitter:title')).toBe('FF Tycoon');
    expect(meta(doc, 'name', 'twitter:description')).toBe(LINK_PREVIEW.description);
    expect(meta(doc, 'property', 'og:image:alt')).toBe(LINK_PREVIEW.imageAlt);
    expect(LINK_PREVIEW.description.length).toBeGreaterThan(0);
    expect(LINK_PREVIEW.imageAlt.length).toBeGreaterThan(0);
  });

  it('writes every address as a full https address under the site address', () => {
    const doc = builtHead();
    const canonical = doc.head.querySelector('link[rel="canonical"]')?.getAttribute('href');
    const addresses = {
      'og:url': meta(doc, 'property', 'og:url'),
      canonical,
      'og:image': meta(doc, 'property', 'og:image'),
      'twitter:image': meta(doc, 'name', 'twitter:image'),
    };
    for (const [tag, address] of Object.entries(addresses)) {
      expect(address, tag).toMatch(/^https:\/\//);
      expect(address!.startsWith(SITE_URL), `${tag}: ${address}`).toBe(true);
    }
    expect(addresses['og:url']).toBe(SITE_URL);
    expect(canonical).toBe(SITE_URL);
    expect(addresses['og:image']).toBe(SITE_URL + LINK_PREVIEW.image);
    expect(addresses['twitter:image']).toBe(SITE_URL + LINK_PREVIEW.image);
  });

  it('names a picture that is in public/, at the size the tags state', () => {
    const doc = builtHead();
    expect(Object.keys(PUBLIC_PNGS)).toContain(LINK_PREVIEW.image);
    const size = pngSize(PUBLIC_PNGS[LINK_PREVIEW.image]);
    expect(meta(doc, 'property', 'og:image:width')).toBe(String(size.width));
    expect(meta(doc, 'property', 'og:image:height')).toBe(String(size.height));
    expect(size).toEqual({ width: 1200, height: 630 });
  });

  it('puts each tag in the head once, and leaves the rest of the page alone', () => {
    const html = linkPreviewHtml(indexHtml, SITE_URL);
    expect(html.match(/property="og:image"/g)).toHaveLength(1);
    expect(html.match(/rel="canonical"/g)).toHaveLength(1);
    expect(html.replace(/\n\s*<(meta (name|property)="(description|og:|twitter:)|link rel="canonical")[^>]*>/g, '')).toBe(
      indexHtml,
    );
  });
});
