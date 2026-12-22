/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Where the game is served, ending in "/". The build's base path, the link-preview tags and the end-to-end checks'
 * address all follow it. A move to another address changes this line; leaving GitHub Pages also needs a new deploy
 * step in place of `.github/workflows/deploy.yml`, and the README and the design doc name the address in their links.
 */
export const SITE_URL = 'https://carpusherw.github.io/ff-tycoon/';

/** The path the game is served under at `siteUrl`: Vite's base. */
export function basePathOf(siteUrl: string): string {
  return new URL(siteUrl).pathname;
}

/** The path the game is served under, "/" at the root of a site. */
export const BASE_PATH = basePathOf(SITE_URL);

/** What a shared link to the game shows on LinkedIn, Slack and chat apps. */
export const LINK_PREVIEW = {
  title: 'FF Tycoon',
  description:
    'A short management game where you run a freight forwarding company for ten years. See how much you can earn!',
  /** The picture, in `public/`, so it's served at the site's address. */
  image: 'link-preview.png',
  imageWidth: 1200,
  imageHeight: 630,
  imageAlt:
    'FF Tycoon: a cartoon world map with cargo ships sailing between ports, offices and partner agents, and the line "Run a freight forwarding company for ten years". GoFreight\'s logo sits in the corner.',
};

function escapeAttr(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** `html` with the link-preview tags added at the end of its head, for the site at `siteUrl`. */
export function linkPreviewHtml(html: string, siteUrl: string): string {
  const p = LINK_PREVIEW;
  const image = siteUrl + p.image;
  const metas: [string, string, string][] = [
    ['name', 'description', p.description],
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', p.title],
    ['property', 'og:title', p.title],
    ['property', 'og:description', p.description],
    ['property', 'og:url', siteUrl],
    ['property', 'og:image', image],
    ['property', 'og:image:width', String(p.imageWidth)],
    ['property', 'og:image:height', String(p.imageHeight)],
    ['property', 'og:image:alt', p.imageAlt],
    ['name', 'twitter:card', 'summary_large_image'],
    ['name', 'twitter:title', p.title],
    ['name', 'twitter:description', p.description],
    ['name', 'twitter:image', image],
  ];
  const tags = [
    ...metas.map(([attr, key, value]) => `<meta ${attr}="${key}" content="${escapeAttr(value)}" />`),
    `<link rel="canonical" href="${escapeAttr(siteUrl)}" />`,
  ];
  if (!html.includes('</head>')) throw new Error('index.html has no </head> for the link-preview tags');
  // Each tag on its own line, indented one step past </head>.
  return html.replace(/([ \t]*)<\/head>/, (_, indent: string) =>
    [...tags.map((tag) => `${indent}  ${tag}\n`), `${indent}</head>`].join(''),
  );
}

/** Adds the link-preview tags to index.html, in the dev server and the build. */
function linkPreview(siteUrl: string): Plugin {
  return { name: 'ff-tycoon:link-preview', transformIndexHtml: (html) => linkPreviewHtml(html, siteUrl) };
}

export default defineConfig({
  base: BASE_PATH,
  plugins: [react(), linkPreview(SITE_URL)],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['src/setupTests.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
    // Vitest empties CSS by default; the stylesheet keeps its text so tokens.test.ts can check its colors.
    css: { include: [/styles\.css/] },
  },
});
