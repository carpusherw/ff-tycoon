import { expect, test, type Locator, type Page } from '@playwright/test';
import { formatMoney, t, tn, type Lang } from '../src/i18n';
import { B } from '../src/rules/balance';
import { createGame } from '../src/rules/newGame';
import { DEPTS, type GameState } from '../src/rules/types';
import { stepDay } from '../src/rules/step';
import { buyUpgrade } from '../src/rules/upgrades';
import { COUNTRIES, PORTS, REGIONS, type PortId } from '../src/rules/world';
import { project } from '../src/ui/map/projection';
import {
  crowdedSales,
  cyberattackGame,
  eventGame,
  fullNetwork,
  fullStaff,
  guidedGame,
  lateOperations,
  overheadGame,
  savedGame,
  seedSave,
  softwareGame,
  tourGame,
  wideCompany,
  withOverhead,
} from './saves';

/** The map as drawn: its hit circles, the map's size, whether its phone strip scrolls, and the page's width. */
function mapLayout(page: Page) {
  return page.evaluate(() => {
    const strip = document.querySelector('.map-strip');
    const map = document.querySelector('.world-map')!.getBoundingClientRect();
    return {
      hits: [...document.querySelectorAll('.pin-hit')].map((c) => {
        const r = c.getBoundingClientRect();
        return { port: c.getAttribute('data-hit'), w: r.width, h: r.height };
      }),
      map: { w: map.width, h: map.height },
      scrollWidth: document.documentElement.scrollWidth,
      stripScrolls: strip ? strip.scrollWidth > strip.clientWidth : false,
    };
  });
}

/** One hit circle per port (each pin and each plain port), each at least 32 px across. */
function expectHitTargets(hits: { port: string | null; w: number; h: number }[]) {
  expect(hits).toHaveLength(Object.keys(PORTS).length);
  for (const hit of hits) {
    expect(hit.w, hit.port!).toBeGreaterThanOrEqual(32);
    expect(hit.h, hit.port!).toBeGreaterThanOrEqual(32);
  }
}

/**
 * The page doesn't scroll sideways, and nothing in the game screen reaches past the screen's edge. The game screen
 * clips what overflows it, so the page's own width can't show this; only what sits in a strip that scrolls sideways
 * (the map, the office list), or in the news ticker's scrolling line while that line clips it, may reach past the
 * screen. The line itself is checked like anything else.
 */
async function expectNoSidewaysOverflow(page: Page, what: string): Promise<void> {
  const { scrollWidth, innerWidth, offScreen } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    offScreen: [...document.querySelectorAll('.game *')].flatMap((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return [];
      for (let a = el.parentElement; a && !a.matches('.game'); a = a.parentElement) {
        const style = getComputedStyle(a);
        if (['auto', 'scroll'].includes(style.overflowX)) return [];
        if (a.matches('.news-line.is-scroll') && style.overflowX !== 'visible') return [];
      }
      return r.left < -0.5 || r.right > window.innerWidth + 0.5 ? [`${el.tagName}.${el.getAttribute('class')}: ${r.left}–${r.right}`] : [];
    }),
  }));
  expect(scrollWidth, what).toBeLessThanOrEqual(innerWidth);
  expect(offScreen, what).toEqual([]);
}

for (const locale of ['en-US', 'zh-TW', 'zh-CN']) {
  test.describe(locale, () => {
    test.use({ locale, viewport: { width: 375, height: 812 } });

    test('no horizontal scroll on a phone', async ({ page }) => {
      await page.goto('./');
      await page.locator('.city-list button').first().click();
      await expect(page.locator('.tabs')).toBeVisible();
      await expectNoSidewaysOverflow(page, locale);
    });

    test('the phone map strip keeps every pin and port at least 32 px to tap', async ({ page }) => {
      await page.goto('./');
      await page.locator('.city-list button').first().click();
      await expect(page.locator('.map-strip')).toBeVisible();
      const { hits, map, scrollWidth, stripScrolls } = await mapLayout(page);
      // The map is drawn 1.44× the screen's width and scrolls inside its strip, never the page.
      expect(Math.abs(map.w - 1.44 * 375), `map width ${map.w}`).toBeLessThanOrEqual(1);
      expect(stripScrolls).toBe(true);
      expect(scrollWidth).toBe(375);
      expectHitTargets(hits);
    });
  });
}

test.describe('a landscape phone', () => {
  test.use({ viewport: { width: 740, height: 375 } });

  test('keeps the map short, the tabs and board reachable, and every hit target 32 px', async ({ page }) => {
    await page.goto('./');
    await page.locator('.city-list button').first().click();
    await expect(page.locator('.map-strip')).toBeVisible();
    const { hits, map, scrollWidth } = await mapLayout(page);
    // At most about 40% of the screen's height.
    expect(map.h, `map height ${map.h}`).toBeLessThanOrEqual(0.4 * 375 + 1);
    expect(scrollWidth).toBe(740);
    expectHitTargets(hits);
    // The tabs and the board can still be reached and used.
    const money = page.getByRole('tab', { name: 'Money' });
    await money.scrollIntoViewIfNeeded();
    await expect(money).toBeInViewport();
    await money.click();
    await expect(money).toHaveAttribute('aria-selected', 'true');
    const offices = page.getByRole('tab', { name: 'Offices' });
    await offices.click();
    const hire = page.getByRole('button', { name: /^Hire · / }).first();
    await hire.scrollIntoViewIfNeeded();
    await expect(hire).toBeInViewport();
  });
});

test.describe('a touch on a port dot under a pin', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test('opens that port: Shanghai in a Taipei game', async ({ page }) => {
    // A fixed Taipei game: a fresh one draws its starter agents at random, and one at Shanghai pins it.
    const game = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    expect(game.agents.map((a) => a.portId)).not.toContain('SHA');
    await seedSave(page, game);
    await page.goto('./');
    await page.getByRole('button', { name: 'Continue your company' }).click();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'Pause' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.pin[data-port="SHA"]')).toHaveCount(0);
    // Shanghai's dot sits just under the Taipei pin's head.
    const dot = (await page.locator('.port-btn[data-port="SHA"] circle.port').boundingBox())!;
    await page.touchscreen.tap(dot.x + dot.width / 2, dot.y + dot.height / 2);
    await expect(page.getByRole('dialog', { name: 'Shanghai' })).toBeVisible();
  });
});

test.describe('language follows the browser', () => {
  for (const [locale, title] of [
    ['zh-TW', '創立你的貨代公司'],
    ['zh-CN', '创立你的货代公司'],
  ]) {
    test.describe(locale, () => {
      test.use({ locale });

      test(`shows ${title}`, async ({ page }) => {
        await page.goto('./');
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
      });
    });
  }
});

test.describe('dark mode follows the browser', () => {
  for (const colorScheme of ['dark', 'light'] as const) {
    test.describe(colorScheme, () => {
      test.use({ colorScheme });

      test(`gives the ${colorScheme} theme`, async ({ page }) => {
        await page.goto('./');
        await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
      });
    });
  }
});

test.describe('the Hire tooltip is one line on a laptop', () => {
  for (const locale of ['en-US', 'zh-TW']) {
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 1024, height: 768 },
    ]) {
      test.describe(`${locale} ${viewport.width}×${viewport.height}`, () => {
        test.use({ locale, viewport });

        test('every department', async ({ page }) => {
          await page.goto('./');
          await page.locator('.city-list button').first().click();
          for (const dept of ['sales', 'ops', 'accounting']) {
            await page.locator(`[data-hire-dept="${dept}"]`).hover();
            const tip = page.locator('.tooltip:not([hidden])');
            await expect(tip).toBeVisible();
            const { lines, inner, lineHeight } = await tip.evaluate((el) => {
              const label = el.querySelector('.tooltip-label')!;
              const style = getComputedStyle(el);
              return {
                lines: label.getClientRects().length,
                inner: el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
                lineHeight: parseFloat(getComputedStyle(label).lineHeight),
              };
            });
            // One line box, and the tooltip's content is one line tall.
            expect(lines, dept).toBe(1);
            expect(inner, dept).toBeLessThan(lineHeight * 1.5);
            const box = (await tip.boundingBox())!;
            expect(box.x, dept).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width, dept).toBeLessThanOrEqual(viewport.width);
            await page.mouse.move(0, 0);
            await expect(tip).toBeHidden();
          }
        });
      });
    }
  }
});

const LAPTOP = { width: 1280, height: 800 };
const PHONE = { width: 375, height: 812 };
/** A laptop, a small laptop, and a window just wider than the phone layout's 768 px. */
const LAPTOP_SIZES = [LAPTOP, { width: 1024, height: 768 }, { width: 800, height: 700 }] as const;
const LANGS = [
  ['en-US', 'en'],
  ['zh-TW', 'zh-Hant'],
  ['zh-CN', 'zh-Hans'],
] as const;

/** Continues the seeded save in any language, pauses it, and waits for the web fonts and the layout they bring. */
async function continuePaused(page: Page): Promise<void> {
  await page.goto('./');
  await page.locator('.screen-card > .btn-wide').click();
  const pause = page.locator('.speed-btn').first();
  await pause.click();
  await expect(pause).toHaveAttribute('aria-pressed', 'true');
  await settle(page);
}

/**
 * Fonts loaded, every animation that ends (the sheet sliding up; clouds and waves go on forever) finished, and two
 * frames drawn since.
 */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const ending = document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity);
    await Promise.all(ending.map((a) => a.finished.catch(() => undefined)));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** A label as drawn: the port it names, the box around all its parts, and whatever keeps a player from reading it. */
type Label = Rect & { port: string; problems: string[] };

/** Overlapping by more than half a pixel each way; labels that only touch don't count. */
const intersects = (a: Rect, b: Rect) =>
  a.x + 0.5 < b.x + b.w && b.x + 0.5 < a.x + a.w && a.y + 0.5 < b.y + b.h && b.y + 0.5 < a.y + a.h;

/**
 * Every label the map draws (a pin's bubble with its city and its office or agent line, or a port's name), with
 * what's wrong with it: a part hidden or see-through, a text outside its bubble, a part outside the map (the
 * SVG clips it) or, with `onScreen`, outside the map card on screen, or a part under the ships tag, the legend or
 * the news ticker.
 */
function drawnLabels(page: Page, onScreen: boolean): Promise<Label[]> {
  return page.evaluate((onScreen) => {
    const rect = (el: Element) => el.getBoundingClientRect();
    const inside = (r: DOMRect, outer: DOMRect) =>
      r.left >= outer.left - 0.5 && r.right <= outer.right + 0.5 && r.top >= outer.top - 0.5 && r.bottom <= outer.bottom + 0.5;
    const meets = (a: DOMRect, b: DOMRect) =>
      a.left + 0.5 < b.right && b.left + 0.5 < a.right && a.top + 0.5 < b.bottom && b.top + 0.5 < a.bottom;
    const map = rect(document.querySelector('.map-card .world-map')!);
    const card = rect(document.querySelector('.map-card')!);
    // The tag and the legend are always drawn; the ticker only in a game with market events.
    const covers = ['.map-tag', '.map-legend', '.news-ticker'].flatMap((s) => {
      const cover = document.querySelector(s);
      if (!cover && s !== '.news-ticker') throw new Error(`no ${s} on the map card`);
      return cover ? [[s, rect(cover)] as const] : [];
    });
    return [...document.querySelectorAll('.map-card [data-label-for]')].map((label) => {
      const port = label.getAttribute('data-label-for')!;
      const parts = label.matches('text') ? [label] : [...label.querySelectorAll('.pin-bubble, .pin-city, .pin-sub')];
      const bubble = label.querySelector('.pin-bubble');
      const problems: string[] = [];
      if (!label.matches('text') && !label.querySelector('.pin-city')) problems.push('no city text');
      for (const part of parts) {
        const what = part.getAttribute('class');
        const r = rect(part);
        if (r.width === 0 || r.height === 0) problems.push(`${what} is empty`);
        if (!part.checkVisibility({ opacityProperty: true, visibilityProperty: true })) problems.push(`${what} is hidden`);
        if (!inside(r, map)) problems.push(`${what} is outside the map`);
        if (onScreen && !inside(r, card)) problems.push(`${what} is off the map card`);
        if (bubble && part !== bubble && !inside(r, rect(bubble))) problems.push(`${what} is outside its bubble`);
        for (const [cover, c] of covers) if (meets(r, c)) problems.push(`${what} is under ${cover}`);
      }
      const rs = parts.map(rect);
      const x = Math.min(...rs.map((r) => r.left));
      const y = Math.min(...rs.map((r) => r.top));
      return { port, x, y, w: Math.max(...rs.map((r) => r.right)) - x, h: Math.max(...rs.map((r) => r.bottom)) - y, problems };
    });
  }, onScreen);
}

/** Every label readable, and no two overlapping. */
function expectReadable(labels: Label[]) {
  for (const label of labels) expect(label.problems, label.port).toEqual([]);
  for (const [i, a] of labels.entries()) {
    for (const b of labels.slice(i + 1)) expect(intersects(a, b), `${a.port} and ${b.port} overlap`).toBe(false);
  }
}

/** The legend's office and agent counts, in the language on screen. */
async function expectLegend(page: Page, lang: Lang, offices: number, agents: number): Promise<void> {
  const legend = page.locator('.map-legend > span');
  await expect(legend.nth(0)).toHaveText(t(lang, 'map.offices', { n: offices }));
  await expect(legend.nth(1)).toHaveText(t(lang, 'map.agents', { n: agents }));
}

/** Clicks the middle of an element, as a player aims at a port's dot. */
async function clickMiddle(page: Page, target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

/** The text sits on one line, and the element's content box is one line tall. */
async function expectOneLine(target: Locator, what: string): Promise<void> {
  const { lines, inner, lineHeight } = await target.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const style = getComputedStyle(el);
    return {
      lines: new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size,
      inner: el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
      lineHeight: parseFloat(style.lineHeight),
    };
  });
  expect(lines, what).toBe(1);
  expect(inner, what).toBeLessThan(lineHeight * 1.5);
}

/** The popup's two buttons (or the "Signed … ✓" line in the Sign agent button's place), each one line tall. */
async function expectButtonsOneLine(popup: Locator): Promise<void> {
  const buttons = popup.locator('.pop-actions .pop-btn');
  await expect(buttons).toHaveCount(2);
  for (const button of await buttons.all()) await expectOneLine(button, (await button.textContent())!);
}

const popupBox = async (popup: Locator): Promise<Rect> => {
  const r = (await popup.boundingBox())!;
  return { x: r.x, y: r.y, w: r.width, h: r.height };
};

test.describe('a big network on the map', () => {
  for (const [locale, lang] of LANGS) {
    test.describe(locale, () => {
      test.use({ locale });

      test.describe('laptop', () => {
        test.use({ viewport: LAPTOP });

        test('every pin label shows and no two labels overlap', async ({ page }) => {
          await seedSave(page, fullNetwork());
          await continuePaused(page);
          await expect(page.getByTestId('pin-office')).toHaveCount(4);
          await expect(page.getByTestId('pin-agent')).toHaveCount(Object.keys(PORTS).length - 4);
          // 22 agents: the three at the new offices' ports stay, under the office pins.
          await expectLegend(page, lang, 4, Object.keys(PORTS).length - 1);
          const labels = await drawnLabels(page, true);
          expect(labels.map((b) => b.port).sort(), lang).toEqual(Object.keys(PORTS).sort());
          expectReadable(labels);
        });
      });

      test.describe('phone', () => {
        test.use({ viewport: PHONE });

        test('the strip labels that show do not overlap', async ({ page }) => {
          await seedSave(page, fullNetwork());
          await continuePaused(page);
          await expect(page.locator('.map-strip')).toBeVisible();
          await expectLegend(page, lang, 4, Object.keys(PORTS).length - 1);
          // The strip scrolls, so a label may be off screen; it must still be readable on the map once scrolled to.
          const labels = await drawnLabels(page, false);
          expect(labels.length, lang).toBeGreaterThan(0);
          expectReadable(labels);
        });

        test('no horizontal scroll with three tabs and four offices in the switcher', async ({ page }) => {
          await seedSave(page, fullNetwork());
          await continuePaused(page);
          await expect(page.locator('.tabs [role="tab"]')).toHaveCount(3);
          await expect(page.locator('.office-switch')).toBeVisible();
          await expect(page.locator('.office-switch .office-tab')).toHaveCount(4);
          await expectNoSidewaysOverflow(page, lang);
        });
      });
    });
  }
});

test.describe('the pin popup', () => {
  for (const [locale, lang] of LANGS) {
    test.describe(locale, () => {
      test.use({ locale });

      test.describe('laptop', () => {
        test.use({ viewport: LAPTOP });

        test('buttons stay one line, and signing leaves the box as it was', async ({ page }) => {
          // Day 500 of the Shanghai run: over $150,000 in cash, and Durban not covered yet.
          await seedSave(page, savedGame(500));
          await continuePaused(page);
          await clickMiddle(page, page.locator('.port-btn[data-port="DUR"] circle.port'));
          const popup = page.locator('.pin-pop.is-anchored');
          await expect(popup).toBeVisible();
          await expect(popup.locator('.pop-actions button:disabled')).toHaveCount(0);
          await settle(page);
          await expectButtonsOneLine(popup);
          const before = await popupBox(popup);
          expect(before.w * before.h, lang).toBeGreaterThan(0);

          await popup.locator('.btn-agent').click();
          await expect(popup.locator('.pop-actions .pop-signed')).toBeVisible();
          await settle(page);
          await expectButtonsOneLine(popup);
          const after = await popupBox(popup);
          for (const side of ['x', 'y', 'w', 'h'] as const) {
            expect(Math.abs(after[side] - before[side]), `${side}: ${before[side]} → ${after[side]}`).toBeLessThanOrEqual(1);
          }
        });
      });

      test.describe('phone', () => {
        test.use({ viewport: PHONE });

        test('a bottom sheet under the map, with one-line buttons', async ({ page }) => {
          await seedSave(page, savedGame(500));
          await continuePaused(page);
          await clickMiddle(page, page.locator('.port-btn[data-port="DUR"] circle.port'));
          const sheet = page.locator('.pin-pop.is-sheet');
          await expect(sheet).toBeVisible();
          await settle(page);
          await expectButtonsOneLine(sheet);
          const { card, pop, backdrop, innerWidth, innerHeight } = await page.evaluate(() => {
            const rect = (selector: string) => {
              const r = document.querySelector(selector)!.getBoundingClientRect();
              return { top: r.top, right: r.right, bottom: r.bottom, left: r.left };
            };
            return {
              card: rect('.map-card'),
              pop: rect('.pin-pop'),
              backdrop: rect('.pop-backdrop'),
              innerWidth: window.innerWidth,
              innerHeight: window.innerHeight,
            };
          });
          // Across the foot of the screen and below the map card; its backdrop covers only what's below the card too.
          expect(pop.left, lang).toBe(0);
          expect(pop.right, lang).toBe(innerWidth);
          expect(Math.abs(pop.bottom - innerHeight), lang).toBeLessThanOrEqual(1);
          expect(pop.top, lang).toBeGreaterThanOrEqual(card.bottom - 0.5);
          expect(backdrop.top, lang).toBeGreaterThanOrEqual(card.bottom - 0.5);

          await sheet.locator('.btn-agent').click();
          await expect(sheet.locator('.pop-actions .pop-signed')).toBeVisible();
          await expectButtonsOneLine(sheet);
        });
      });
    });
  }
});

test.describe('a laptop map keeps every pin and port at least 32 px to tap', () => {
  for (const viewport of LAPTOP_SIZES) {
    test.describe(`${viewport.width}×${viewport.height}`, () => {
      test.use({ viewport });

      test('in a new game', async ({ page }) => {
        await page.goto('./');
        await page.locator('.city-list button').first().click();
        await expect(page.locator('.world-map')).toBeVisible();
        await expect(page.locator('.map-strip')).toHaveCount(0);
        await settle(page);
        const { hits, scrollWidth } = await mapLayout(page);
        expect(scrollWidth).toBe(viewport.width);
        expectHitTargets(hits);
      });
    });
  }
});

test.describe("a click on a port's own spot on a laptop map opens that port", () => {
  for (const viewport of LAPTOP_SIZES) {
    test.describe(`${viewport.width}×${viewport.height}`, () => {
      test.use({ viewport });

      test('every port in a Taipei game, Shanghai under the Taipei pin and Rotterdam beside Felixstowe among them', async ({
        page,
      }) => {
        // A fixed Taipei game, with its starter agents at Rotterdam and Hamburg.
        const game = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
        expect(game.agents.map((a) => a.portId).sort()).toEqual(['HAM', 'RTM']);
        await seedSave(page, game);
        await continuePaused(page);
        const svg = page.locator('svg.world-map');
        for (const port of (Object.keys(PORTS) as PortId[]).filter((p) => p !== 'TPE')) {
          // Where the port is: a plain port's dot, or the tip of its pin.
          const [x, y] = await svg.evaluate((el, at) => {
            const m = (el as SVGSVGElement).getScreenCTM()!;
            return [m.a * at[0] + m.c * at[1] + m.e, m.b * at[0] + m.d * at[1] + m.f];
          }, project(PORTS[port].lon, PORTS[port].lat));
          await page.mouse.click(x, y);
          const popup = page.getByRole('dialog', { name: t('en', PORTS[port].cityKey) });
          await expect(popup, port).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(popup, port).toBeHidden();
        }
      });
    });
  }
});

test.describe('the crowded Southeast Asia pins each open their own popup', () => {
  const CLUSTER = ['SIN', 'SGN', 'LCH', 'JKT'] as const;
  for (const [device, use] of [
    ...LAPTOP_SIZES.map((viewport) => [`laptop ${viewport.width}×${viewport.height}`, { viewport }] as const),
    ['phone', { viewport: PHONE, hasTouch: true, isMobile: true }] as const,
  ]) {
    test.describe(device, () => {
      test.use(use);

      test('from a press at the middle of each pin head', async ({ page }) => {
        await seedSave(page, fullNetwork());
        await continuePaused(page);
        for (const port of CLUSTER) {
          const head = page.locator(`.pin[data-port="${port}"] .pin-focus`);
          await head.scrollIntoViewIfNeeded();
          const box = (await head.boundingBox())!;
          const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
          if (device === 'phone') await page.touchscreen.tap(x, y);
          else await page.mouse.click(x, y);
          const popup = page.getByRole('dialog', { name: t('en', PORTS[port].cityKey) });
          await expect(popup, port).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(popup, port).toBeHidden();
        }
      });
    });
  }
});

test.describe('the Hire button stays put', () => {
  for (const viewport of [LAPTOP, PHONE]) {
    test.describe(`${viewport.width} px`, () => {
      test.use({ viewport });

      test('with the owner in Operations or elsewhere, with or without a late badge or an overhead tag', async ({ page }) => {
        // Taipei's Operations has a late task and nobody in it, and Taipei has spreadsheet overhead; Singapore is a
        // second office with nobody at all and no overhead.
        await seedSave(page, withOverhead(lateOperations()));
        await continuePaused(page);
        if (viewport === PHONE) await page.getByRole('tab', { name: /^Operations/ }).click();
        const ops = page.getByRole('region', { name: 'Operations', exact: true });
        const hire = ops.locator('[data-hire-dept="ops"]');
        const tools = ops.locator('.dept-tools');
        const late = ops.locator('.dept-late');
        const tag = ops.locator('.fx-tag.is-overhead');
        // Where the owner works, the owner's own chip is the staff row's first slot.
        const here = ops.locator('.staff > li').first().locator('.chip.is-owner');
        const xs: number[] = [];
        const record = async () => {
          xs.push((await hire.boundingBox())!.x);
          // The late badge, Upgrades and Hire stay on one line.
          const row = (await tools.boundingBox())!;
          expect(row.height, 'tools row height').toBeLessThanOrEqual(32);
        };

        await expect(late).toBeVisible();
        await expect(tag).toHaveText(/^Spreadsheet overhead \+\d+%$/);
        // The tag is a button that opens Software, and adds no sideways scroll.
        await expect(tag).toHaveRole('button');
        await expectNoSidewaysOverflow(page, 'overhead tag');
        await expect(here).toHaveCount(0);
        await record();
        await page.keyboard.press('o');
        await expect(here).toBeVisible();
        await expect(late).toBeVisible();
        await record();
        await page.keyboard.press(']');
        await expect(page.locator('.office-tab[aria-pressed="true"]')).toContainText('Singapore');
        await expect(late).toHaveCount(0);
        await expect(tag).toHaveCount(0);
        await expect(here).toHaveCount(0);
        await record();
        await page.keyboard.press('o');
        await expect(here).toBeVisible();
        await record();
        // Its header upgrades open beside it (a popover on the laptop) without moving it.
        if (viewport === LAPTOP) {
          await ops.getByRole('button', { name: 'Operations upgrades' }).click();
          await expect(page.getByRole('dialog', { name: 'Operations upgrades' })).toBeVisible();
          await record();
          await page.keyboard.press('Escape');
        }

        for (const x of xs) expect(Math.abs(x - xs[0]), `x positions ${xs.join(', ')}`).toBeLessThanOrEqual(0.5);
      });
    });
  }
});

test.describe("a phone with the software screen, a launch card or the hiring dialog's four slots open", () => {
  for (const [locale, lang] of LANGS) {
    test.describe(locale, () => {
      test.use({ locale, viewport: PHONE });

      test('never scrolls sideways', async ({ page }) => {
        // GoFreight FMS's launch day, with its card up; with the recruiter a job ad brings four candidates, not three.
        const game = softwareGame();
        expect(buyUpgrade(game, 'recruiter', null)).toEqual({ ok: true });
        await seedSave(page, game);
        await page.goto('./');
        await page.locator('.screen-card > .btn-wide').click();
        const card = page.getByRole('dialog', { name: t(lang, 'card.launchTitle', { product: 'GoFreight FMS' }) });
        await expect(card).toBeVisible();
        await settle(page);
        await expectNoSidewaysOverflow(page, `${lang} launch card`);

        await card.getByRole('button', { name: t(lang, 'card.see') }).click();
        const software = page.locator('.sw-dialog');
        await expect(software).toBeVisible();
        await settle(page);
        await expectNoSidewaysOverflow(page, `${lang} software screen`);
        await page.keyboard.press('Escape');
        await expect(software).toBeHidden();

        await page.locator('[data-hire-dept]').first().click();
        await expect(page.locator('.cands > li')).toHaveCount(4);
        // Each candidate's Potential row, its five star places in sight.
        for (const candidate of await page.locator('.cands > li').all()) {
          await expect(candidate.locator('.stat-potential .stars svg')).toHaveCount(5);
          await expect(candidate.locator('.stat-potential .stars')).toBeVisible();
        }
        await settle(page);
        await expectNoSidewaysOverflow(page, `${lang} hiring dialog with its stars`);
      });
    });
  }
});

test.describe("the hiring card's stat rows", () => {
  for (const [locale, lang] of LANGS) {
    for (const viewport of [LAPTOP, PHONE]) {
      test.describe(`${locale}, ${viewport.width} px`, () => {
        test.use({ locale, viewport });
        const phone = viewport === PHONE;

        test('the dots and stars start at one edge, and each value ends at the right edge, on one line', async ({ page }) => {
          await seedSave(page, savedGame(30));
          await continuePaused(page);
          await page.locator('[data-hire-dept="sales"]').first().click();
          await expect(page.locator('.cands > li.cand')).toHaveCount(3);
          await settle(page);
          for (const card of await page.locator('.cands > li.cand').all()) {
            const rows = await card.locator('.stat').evaluateAll((all) =>
              all.map((row) => {
                const box = (sel: string) => row.querySelector(sel)?.getBoundingClientRect() ?? null;
                return { row: row.getBoundingClientRect(), label: box('dt')!, marks: box('.pips, .stars')!, value: box('.stat-value') };
              }),
            );
            // Speed, Capacity, Win rate and Potential.
            expect(rows).toHaveLength(4);
            for (const { row, label, marks, value } of rows) {
              expect(Math.abs(marks.left - rows[0].marks.left), `${lang} dots' edge`).toBeLessThanOrEqual(0.5);
              if (value) expect(Math.abs(value.right - row.right), `${lang} value's edge`).toBeLessThanOrEqual(0.5);
              if (phone) {
                // The label on a line of its own, the dots under it from the row's left edge.
                expect(marks.top, `${lang} label above`).toBeGreaterThanOrEqual(label.bottom - 0.5);
                expect(Math.abs(marks.left - row.left), `${lang} dots at the left`).toBeLessThanOrEqual(0.5);
              } else {
                expect(marks.left, `${lang} dots after the label`).toBeGreaterThan(label.right);
              }
            }
          }
          await expectEachOneLine(page.locator('.cands .stat dt'), `${lang} stat labels`);
          await expectEachOneLine(page.locator('.cands .stat-value'), `${lang} stat values`);
          await expectNoSidewaysOverflow(page, `${lang} hiring card`);
        });
      });
    }
  }
});

/** Each element's text is one line tall; at least one of them shows. */
async function expectEachOneLine(items: Locator, what: string): Promise<void> {
  const all = await items.all();
  expect(all.length, what).toBeGreaterThan(0);
  for (const item of all) await expectOneLine(item, `${what}: ${await item.textContent()}`);
}

test.describe('a wide company: an office at every port, the GoFreight set and upgrades', () => {
  for (const [locale, lang] of LANGS) {
    test.describe(locale, () => {
      test.use({ locale });

      for (const viewport of [LAPTOP, PHONE]) {
        test.describe(`${viewport.width} px`, () => {
          test.use({ viewport });
          const phone = viewport === PHONE;

          test('every price, preview line and money line is one line, and Hire stays put', async ({ page }) => {
            await seedSave(page, wideCompany());
            await continuePaused(page);
            await expect(page.locator('.office-switch .office-tab')).toHaveCount(Object.keys(PORTS).length);

            // The money, in the side panel or the phone's Money tab: each label and each figure on one line.
            if (phone) await page.locator('[data-tab="money"]').click();
            await expectEachOneLine(page.locator('.money-rows .money-row > *'), `${lang} money`);
            if (phone) await page.locator('[data-tab="offices"]').click();

            // The software screen's prices, and the figures in a switch's preview. (The company total under the list
            // is a sentence, which may wrap on a phone.)
            await page.locator('.sw-btn').click();
            const software = page.locator('.sw-dialog');
            await expect(software).toBeVisible();
            await settle(page);
            await expect(software.locator('.sw-price')).toHaveCount(6);
            await expectEachOneLine(software.locator('.sw-price'), `${lang} software`);
            await software.locator('[data-product="legacyFms"] .sw-actions button').click();
            const preview = page.locator('.small-dialog[role="dialog"]');
            await expect(preview).toBeVisible();
            await settle(page);
            await expectEachOneLine(preview.locator('.amt'), `${lang} switch preview`);
            await page.keyboard.press('Escape');
            await expect(preview).toBeHidden();
            await page.keyboard.press('Escape');
            await expect(software).toBeHidden();

            // The upgrades' prices: the company's, then the office's.
            for (const button of ['.top-btns .top-btn button', '.office-ups button']) {
              await page.locator(button).click();
              const dialog = page.locator('.up-dialog');
              await expect(dialog).toBeVisible();
              await settle(page);
              await expectEachOneLine(dialog.locator('.up-cost:not(:empty)'), `${lang} upgrades`);
              await page.keyboard.press('Escape');
              await expect(dialog).toBeHidden();
            }

            // Only Sales is in a cut-over, so only its header has a tag; Hire sits in the same place in every header,
            // and each tools row stays one line.
            const places: number[] = [];
            for (const [i, dept] of (['sales', 'ops', 'accounting'] as const).entries()) {
              if (phone) await page.locator('.dept-tab').nth(i).click();
              const column = page.locator('section.dept').filter({ has: page.locator(`[data-hire-dept="${dept}"]`) });
              await expect(column.locator('.fx-tag.is-cutover'), dept).toHaveCount(dept === 'sales' ? 1 : 0);
              const box = (await column.boundingBox())!;
              const hire = (await column.locator(`[data-hire-dept="${dept}"]`).boundingBox())!;
              places.push(box.x + box.width - hire.x);
              const tools = (await column.locator('.dept-tools').boundingBox())!;
              expect(tools.height, `${dept} tools row height`).toBeLessThanOrEqual(32);
            }
            for (const x of places) expect(Math.abs(x - places[0]), `Hire places ${places.join(', ')}`).toBeLessThanOrEqual(0.5);
          });

          test('the Open office line shows the rent alone, on one line, with the whole suite subscribed', async ({ page }) => {
            // Every port but Durban has an office. Software is billed per shipment, so a new office adds only rent.
            await seedSave(page, wideCompany('DUR'));
            await continuePaused(page);
            await clickMiddle(page, page.locator('.port-btn[data-port="DUR"] circle.port'));
            const popup = page.locator('.pin-pop');
            await expect(popup).toBeVisible();
            await settle(page);
            const rent = Math.round(B.offices.baseRent * COUNTRIES[REGIONS[PORTS.DUR.regionId].country].rentMult);
            const line = popup.locator('[data-row="open"] .pop-rent');
            await expect(line).toHaveText(t(lang, 'pop.rent', { rent: formatMoney(lang, rent) }));
            await expectOneLine(line, lang);
            await expectButtonsOneLine(popup);
          });
        });
      }
    });
  }
});

test.describe('a huge fortune keeps every Money line on one line', () => {
  /** The wide company (every Money line has a figure) with $999,999,999 received in the last 30 days and as much cash. */
  const rich = () => {
    const s = wideCompany();
    s.stats.revenue = s.stats.revenue.filter((r) => r.day <= s.day - B.daysPerMonth);
    s.stats.revenue.push({ day: s.day, invoices: 999_999_999, charges: 0 });
    s.cash = 999_999_999;
    return s;
  };
  /** The same company with costs as big: the owner's salary and the home office's rent at $999,999,999 a month each. */
  const costly = () => {
    const s = rich();
    s.employees[0].salary = 999_999_999;
    s.offices[0].rent = 999_999_999;
    return s;
  };

  for (const [locale, lang] of LANGS) {
    test.describe(locale, () => {
      test.use({ locale });

      for (const viewport of [LAPTOP, PHONE]) {
        test.describe(`${viewport.width} px`, () => {
          test.use({ viewport });

          for (const [name, state] of [
            ['received and cash', rich],
            ['costs', costly],
          ] as const) {
            test(`huge ${name}: every row one line, every figure whole`, async ({ page }) => {
              await seedSave(page, state());
              await continuePaused(page);
              if (viewport === PHONE) await page.locator('[data-tab="money"]').click();
              await settle(page);
              const rows = page.locator('.money-rows .money-row');
              await expect(rows).toHaveCount(7);
              await expect(rows.first().locator('dd')).toHaveText(`+${formatMoney(lang, 999_999_999)}`);
              await expect(rows.last().locator('dd')).toHaveText(formatMoney(lang, 999_999_999));
              for (const row of await rows.all()) {
                const what = `${lang} ${name}: ${await row.textContent()}`;
                await expectOneLine(row.locator('dt'), what);
                await expectOneLine(row.locator('dd'), what);
                // Label and figure side by side, and the figure shows whole, inside its row.
                const fit = await row.evaluate((el) => {
                  const dd = el.querySelector('dd')!;
                  const r = el.getBoundingClientRect();
                  const l = el.querySelector('dt')!.getBoundingClientRect();
                  const d = dd.getBoundingClientRect();
                  return {
                    sideBySide: d.left >= l.right - 0.5 && d.top < l.bottom && l.top < d.bottom,
                    clipped: dd.scrollWidth > dd.clientWidth,
                    inside: d.left >= r.left - 0.5 && d.right <= r.right + 0.5,
                  };
                });
                expect(fit, what).toEqual({ sideBySide: true, clipped: false, inside: true });
              }
              await expectNoSidewaysOverflow(page, `${lang} ${name}`);
            });
          }
        });
      }
    });
  }
});

/**
 * Every row's Buy (or its "Bought ✓" stand-in) in a popover as the player meets it: scrolled into view (a capped list
 * scrolls inside itself), the point at its middle is inside the window and is that button or something in it, not a
 * clipped-off spot or something drawn over it. Returns the rows that fail.
 */
function unreachableRows(pop: Locator): Promise<string[]> {
  return pop.evaluate((el) =>
    [...el.querySelectorAll('.up-item')].flatMap((row) => {
      const side = row.querySelector('.up-side > :last-child')!;
      side.scrollIntoView({ block: 'nearest' });
      const r = side.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const hit = x >= 0 && x < innerWidth && y >= 0 && y < innerHeight ? document.elementFromPoint(x, y) : null;
      return hit && side.contains(hit) ? [] : [row.querySelector('.up-title')!.textContent!];
    }),
  );
}

/**
 * The popover's box lies inside the window, and inside every ancestor that clips: on a window wider than the screen,
 * the screen sits in the middle and cuts off whatever leaves it, well inside the window.
 */
async function expectInWindow(pop: Locator, page: Page, what: string): Promise<void> {
  const box = (await pop.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  expect(box.x, `${what} left`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${what} right`).toBeLessThanOrEqual(width);
  expect(box.y, `${what} top`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${what} bottom`).toBeLessThanOrEqual(height);
  const cut = await pop.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const sides: string[] = [];
    for (let a = el.parentElement; a; a = a.parentElement) {
      const style = getComputedStyle(a);
      const c = a.getBoundingClientRect();
      const name = a.className || a.tagName;
      if (style.overflowX !== 'visible') {
        if (r.left < c.left - 0.5) sides.push(`left, by ${Math.round(c.left - r.left)} px, at ${name}`);
        if (r.right > c.right + 0.5) sides.push(`right, by ${Math.round(r.right - c.right)} px, at ${name}`);
      }
      if (style.overflowY !== 'visible') {
        if (r.top < c.top - 0.5) sides.push(`top, by ${Math.round(c.top - r.top)} px, at ${name}`);
        if (r.bottom > c.bottom + 0.5) sides.push(`bottom, by ${Math.round(r.bottom - c.bottom)} px, at ${name}`);
      }
    }
    return sides;
  });
  expect(cut, `${what} cut off`).toEqual([]);
}

/** A new game with money for everything, continued and paused. */
async function richGame(page: Page): Promise<void> {
  const game = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  game.cash = 1_000_000;
  await seedSave(page, game);
  await continuePaused(page);
}

test.describe("every department's upgrades popover opens on screen, whole", () => {
  // The laptop sizes, a common short laptop window, a shorter one where the page scrolls, and windows wider than the
  // screen, where the screen's own left edge is what cuts the leftmost column's popover.
  const WIDE = [
    { width: 1728, height: 1000 },
    { width: 1920, height: 1080 },
    { width: 2560, height: 1300 },
  ];
  for (const viewport of [...LAPTOP_SIZES, { width: 1280, height: 720 }, { width: 1280, height: 600 }, ...WIDE]) {
    test.describe(`${viewport.width}×${viewport.height}`, () => {
      test.use({ viewport });

      test('Sales, Operations and Accounting, without moving Hire, before and after buying', async ({ page }) => {
        await richGame(page);
        for (const dept of ['Sales', 'Operations', 'Accounting']) {
          const column = page.getByRole('region', { name: dept, exact: true });
          const hire = column.locator('[data-hire-dept]');
          const before = (await hire.boundingBox())!.x;
          await column.getByRole('button', { name: `${dept} upgrades` }).click();
          const pop = page.getByRole('dialog', { name: `${dept} upgrades` });
          await expect(pop).toBeVisible();
          await settle(page);
          const box = (await pop.boundingBox())!;
          await expectInWindow(pop, page, `${dept} popover`);
          expect(await unreachableRows(pop), `${dept} rows cut off`).toEqual([]);
          expect(Math.abs((await hire.boundingBox())!.x - before), `${dept} Hire`).toBeLessThanOrEqual(0.5);

          // Buying each item keeps the popover where it is, every row still in reach.
          const buys = pop.getByRole('button', { name: 'Buy' });
          for (let n = await buys.count(); n > 0; n--) await buys.first().click();
          await settle(page);
          expect(await pop.boundingBox(), `${dept} popover after buying`).toEqual(box);
          expect(await unreachableRows(pop), `${dept} rows cut off after buying`).toEqual([]);
          await page.keyboard.press('Escape');
          await expect(pop).toBeHidden();
        }
        await expectNoSidewaysOverflow(page, 'popovers');
      });
    });
  }

  test.describe('1280×400, too short for the Sales list on either side of its button', () => {
    test.use({ viewport: { width: 1280, height: 400 } });

    test('the list stops at the window and scrolls inside itself to every row', async ({ page }) => {
      await richGame(page);
      await page.getByRole('button', { name: 'Sales upgrades' }).click();
      const pop = page.getByRole('dialog', { name: 'Sales upgrades' });
      await expect(pop).toBeVisible();
      await settle(page);
      await expectInWindow(pop, page, 'Sales popover');
      expect(await pop.evaluate((el) => el.scrollHeight > el.clientHeight), 'Sales popover scrolls').toBe(true);
      expect(await unreachableRows(pop), 'Sales rows out of reach').toEqual([]);
      await expectInWindow(pop, page, 'Sales popover after scrolling it');
    });
  });

  test.describe('1280×1080 made 1280×720 while it is open', () => {
    test.use({ viewport: { width: 1280, height: 1080 } });

    test('the open Sales list moves above its button and stays whole', async ({ page }) => {
      await richGame(page);
      await page.getByRole('button', { name: 'Sales upgrades' }).click();
      const pop = page.getByRole('dialog', { name: 'Sales upgrades' });
      await expect(pop).toBeVisible();
      await settle(page);
      await expectInWindow(pop, page, 'Sales popover at 1080');
      await page.setViewportSize({ width: 1280, height: 720 });
      await settle(page);
      await expectInWindow(pop, page, 'Sales popover at 720');
      expect(await unreachableRows(pop), 'Sales rows cut off at 720').toEqual([]);
    });
  });

  test.describe('1280×480, where the page scrolls', () => {
    test.use({ viewport: { width: 1280, height: 480 } });

    test('scrolling the page with the Sales list open keeps the list in the window', async ({ page }) => {
      await richGame(page);
      const button = page.getByRole('button', { name: 'Sales upgrades' });
      // The button near the window's bottom: the list opens above it.
      const scrollBy = async (to: number) => {
        const { y } = (await button.boundingBox())!;
        await page.evaluate((dy) => window.scrollBy(0, dy), y - to);
      };
      await scrollBy(420);
      await button.click();
      const pop = page.getByRole('dialog', { name: 'Sales upgrades' });
      await expect(pop).toBeVisible();
      await settle(page);
      await expectInWindow(pop, page, 'Sales popover, button low');
      // Scrolled as far down as the page goes, the button moves up the window.
      const before = (await button.boundingBox())!.y;
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await settle(page);
      expect((await button.boundingBox())!.y, 'the page scrolled').toBeLessThan(before - 50);
      await expectInWindow(pop, page, 'Sales popover after scrolling the page');
      expect(await unreachableRows(pop), 'Sales rows out of reach after scrolling the page').toEqual([]);
    });
  });
});

/**
 * A person's card (or the department's list) lies inside the window, and each of `buttons` is where the player can
 * press it: the point at its middle is that button, not a spot cut off or something drawn over it. The card is fixed
 * to the window, over the panels it opens from, so the window is the edge that counts.
 */
async function expectWholeCard(pop: Locator, page: Page, what: string, buttons: Locator): Promise<void> {
  const box = (await pop.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  expect(box.x, `${what} left`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${what} right`).toBeLessThanOrEqual(width);
  expect(box.y, `${what} top`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${what} bottom`).toBeLessThanOrEqual(height);
  const blocked = await buttons.evaluateAll((els) =>
    els.flatMap((b) => {
      const r = b.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const hit = x >= 0 && x < innerWidth && y >= 0 && y < innerHeight ? document.elementFromPoint(x, y) : null;
      return hit && b.contains(hit) ? [] : [b.textContent!];
    }),
  );
  expect(blocked, `${what}: buttons out of reach`).toEqual([]);
}

test.describe("a person's card stays whole on screen while it asks to let them go", () => {
  // A common short laptop window, one just tall enough to keep the fixed-height screen, and a small phone. The
  // lowest chips sit at the bottom of the window, or below where the screen cuts the board off, where only the
  // keyboard reaches them.
  for (const viewport of [{ width: 1280, height: 720 }, { width: 1280, height: 600 }, { width: 375, height: 667 }]) {
    for (const [locale] of LANGS.slice(0, 2)) {
      test.describe(`${viewport.width}×${viewport.height}, ${locale}`, () => {
        test.use({ viewport, locale });

        test("from every department's last chip and its full list, without the card jumping", async ({ page }) => {
          await seedSave(page, withOverhead(fullStaff()));
          await continuePaused(page);
          for (const [i, dept] of DEPTS.entries()) {
            if (viewport.width < 500) await page.locator('.dept-tabs [role=tab]').nth(i).click();
            const column = page.locator('section.dept').filter({ has: page.locator(`[data-hire-dept="${dept}"]`) });
            await column.locator('ul.staff .chip:not(.is-owner):not(.chip-more)').last().focus();
            await page.keyboard.press('Enter');
            const card = column.locator('.staff-wrap > .staff-pop');
            const letGo = card.locator('.let-go');
            await expect(letGo).toHaveCount(1);
            await settle(page);
            await expectWholeCard(card, page, `${dept} card`, letGo);
            const before = (await card.boundingBox())!;

            await letGo.focus();
            await page.keyboard.press('Enter');
            const asked = card.locator('.let-go-ask').getByRole('button');
            await expect(asked.first()).toBeFocused();
            await settle(page);
            await expectWholeCard(card, page, `${dept} card asking`, asked);
            await expectNoSidewaysOverflow(page, `${dept} card asking`);
            // It grows away from the row, keeping the edge next to it: its top below the row, its bottom above it.
            const after = (await card.boundingBox())!;
            const sameTop = Math.abs(after.y - before.y) < 1;
            const sameBottom = Math.abs(after.y + after.height - (before.y + before.height)) < 1;
            expect(sameTop || sameBottom, `${dept} card kept its side: ${JSON.stringify({ before, after })}`).toBe(true);
            await page.keyboard.press('Escape');
            await expect(letGo).toBeFocused();
            await page.keyboard.press('Escape');
            await expect(card).toHaveCount(0);

            await column.locator('.chip-more').focus();
            await page.keyboard.press('Enter');
            const list = column.locator('.staff-list');
            const last = list.locator('.let-go').last();
            await last.focus();
            await settle(page);
            await expectWholeCard(list, page, `${dept} list`, last);
            await page.keyboard.press('Enter');
            const listAsked = list.locator('.let-go-ask').getByRole('button');
            await expect(listAsked.first()).toBeFocused();
            await settle(page);
            await expectWholeCard(list, page, `${dept} list asking`, listAsked);
            await page.keyboard.press('Escape');
            await page.keyboard.press('Escape');
            await expect(list).toHaveCount(0);
          }
        });
      });
    }
  }
});

test.describe('the full staff list says how many people are still below', () => {
  for (const viewport of [LAPTOP, PHONE]) {
    for (const [locale, lang] of LANGS) {
      test.describe(`${viewport.width} px, ${locale}`, () => {
        test.use({ viewport, locale });

        test('the bar counts them, brings up the next person, and goes at the end', async ({ page }) => {
          await seedSave(page, fullStaff());
          await continuePaused(page);
          const column = page.locator('section.dept').filter({ has: page.locator('[data-hire-dept="sales"]') });
          await column.locator('.chip-more').click();
          const list = column.locator('.staff-list');
          const bar = list.locator('.staff-below');
          const people = list.locator(':scope > ul > li');
          await settle(page);
          const total = await people.count();
          // Everyone whose name isn't above the bar yet.
          const below = () =>
            list.evaluate((el) => {
              const foot = el.querySelector('.staff-below')!.getBoundingClientRect().top;
              return [...el.querySelectorAll(':scope > ul > li')].filter((li) => li.querySelector('h3')!.getBoundingClientRect().bottom > foot + 1).length;
            });
          const first = await below();
          expect(first).toBeGreaterThan(total / 2);
          await expect(bar).toHaveText(tn(lang, 'staff.below', first));
          // It sits on the list's foot, as wide as the list inside its edge.
          const box = (await list.boundingBox())!;
          const barBox = (await bar.boundingBox())!;
          expect(Math.abs(barBox.y + barBox.height - (box.y + box.height - 2))).toBeLessThan(1);
          expect(Math.abs(barBox.width - (box.width - 4))).toBeLessThan(1);
          await expectNoSidewaysOverflow(page, 'the full staff list');

          // By the pointer: the locator's own click first scrolls a sticky element's list.
          await page.mouse.click(barBox.x + barBox.width / 2, barBox.y + barBox.height / 2);
          const nextTop = async () => (await people.nth(1).boundingBox())!.y - box.y;
          await expect.poll(async () => Math.abs((await nextTop()) - 12)).toBeLessThan(1);

          // To the end: the bar goes, and the last person's Let go is in reach.
          await list.evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: 'instant' }));
          await expect(bar).toHaveCount(0);
          const last = list.locator('.let-go').last();
          await expectWholeCard(list, page, 'the list at its end', last);
          // Back up, it returns.
          await list.evaluate((el) => el.scrollTo({ top: 0, behavior: 'instant' }));
          await expect(bar).toHaveText(tn(lang, 'staff.below', first));
        });
      });
    }
  }

  // Too short for even one person's card above the bar: the one filling the list isn't "below".
  for (const viewport of [{ width: 1280, height: 400 }, { width: 375, height: 420 }]) {
    test.describe(`${viewport.width}×${viewport.height}`, () => {
      test.use({ viewport });

      test('a click on the bar takes one off the count each time, and Esc still closes the list at its end', async ({ page }) => {
        await seedSave(page, fullStaff());
        await continuePaused(page);
        const column = page.locator('section.dept').filter({ has: page.locator('[data-hire-dept="sales"]') });
        await column.locator('.chip-more').click();
        const list = column.locator('.staff-list');
        const bar = list.locator('.staff-below');
        const people = list.locator(':scope > ul > li');
        await settle(page);
        const second = (await people.nth(1).boundingBox())!;
        const barBox = (await bar.boundingBox())!;
        expect(second.height, "a person's card is taller than the room above the bar").toBeGreaterThan(barBox.y - (await list.boundingBox())!.y);
        const total = await people.count();
        for (let i = 1; i < total; i++) {
          await expect(bar).toHaveText(tn('en', 'staff.below', total - i));
          await page.mouse.click(barBox.x + barBox.width / 2, barBox.y + barBox.height / 2);
          // The list glides to the next person, or to its end.
          await expect
            .poll(() =>
              people.nth(i).evaluate((li) => {
                const el = li.closest('.staff-list')!;
                const atEnd = el.scrollHeight - el.clientHeight - el.scrollTop < 1;
                return atEnd || Math.abs(li.getBoundingClientRect().top - el.getBoundingClientRect().top - 12) < 1;
              }),
            )
            .toBe(true);
        }
        await expect(bar).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(list).toHaveCount(0);
      });
    });
  }
});

test.describe("buying in the Office upgrades dialog never changes its height, and a track's levels stay one line", () => {
  for (const [locale, lang] of LANGS) {
    test.describe(locale, () => {
      test.use({ locale });

      for (const viewport of [LAPTOP, PHONE]) {
        test.describe(`${viewport.width} px`, () => {
          test.use({ viewport });

          test('office equipment I to III, the website I and II, and the espresso machine', async ({ page }) => {
            const game = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
            game.cash = 1_000_000;
            await seedSave(page, game);
            await continuePaused(page);
            await page.locator('.office-ups button').click();
            const dialog = page.locator('.up-dialog');
            await expect(dialog).toBeVisible();
            await settle(page);
            const item = (id: 'officeEquipment' | 'website' | 'espresso') =>
              dialog.locator('.up-item').filter({ has: page.getByText(t(lang, `upgrade.${id}.name`), { exact: true }) });
            const height = async () => (await dialog.boundingBox())!.height;
            const start = await height();
            const heights: number[] = [];

            for (const id of ['officeEquipment', 'officeEquipment', 'officeEquipment', 'website', 'website', 'espresso'] as const) {
              await item(id).getByRole('button', { name: t(lang, 'upgrades.buy') }).click();
              await settle(page);
              heights.push(await height());
            }
            for (const h of heights) {
              expect(Math.abs(h - start), `${lang} heights ${start}, ${heights.join(', ')}`).toBeLessThanOrEqual(0.5);
            }

            // Both tracks are whole: every level filled, "All levels ✓", and each level's effect and tag one line.
            for (const id of ['officeEquipment', 'website'] as const) {
              await expect(item(id).locator('.up-pip:not(.is-owned)')).toHaveCount(0);
              await expect(item(id).locator('.is-bought')).toHaveText(t(lang, 'upgrades.maxed'));
              await expectEachOneLine(item(id).locator('.up-level-effect, .up-level-tag'), `${lang} ${id}`);
            }
            await expectNoSidewaysOverflow(page, `${lang} office upgrades`);
          });
        });
      }
    });
  }
});

test.describe('the office upgrades window switches offices in place', () => {
  for (const viewport of [LAPTOP, PHONE]) {
    test.describe(`${viewport.width} px`, () => {
      test.use({ viewport });

      test('Shift+U, then ] names the other office; Escape leaves it on the board', async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', (e) => errors.push(e.message));
        // Shanghai and Durban, Shanghai on screen.
        await seedSave(page, overheadGame());
        await continuePaused(page);
        const pressed = page.locator('.office-tab[aria-pressed="true"]');
        await expect(pressed).toContainText('Shanghai');
        await page.keyboard.press('Shift+U');
        const dialog = page.getByRole('dialog', { name: 'Shanghai office upgrades' });
        await expect(dialog).toBeVisible();
        // The board's office row under the window's header: both offices by name, Shanghai pressed, and the arrows.
        const offices = dialog.getByRole('group', { name: 'Offices' });
        await expect(offices.locator('.office-tab')).toHaveText([/Shanghai/, /Durban/]);
        await expect(offices.locator('.office-tab[aria-pressed="true"]')).toContainText('Shanghai');
        await expect(offices.getByRole('button', { name: 'Previous office' })).toBeVisible();
        await expect(offices.getByRole('button', { name: 'Next office' })).toBeVisible();
        await settle(page);
        await expectNoSidewaysOverflow(page, 'office upgrades with its office row');

        await page.keyboard.press(']');
        const durban = page.getByRole('dialog', { name: 'Durban office upgrades' });
        await expect(durban).toBeVisible();
        await expect(durban.locator('.office-tab[aria-pressed="true"]')).toContainText('Durban');
        await expect(durban.locator('.office-tab[aria-pressed="true"]')).toBeFocused();
        await settle(page);
        await expectNoSidewaysOverflow(page, 'office upgrades after ]');
        // A click on a chip selects that office, as on the board.
        await durban.locator('.office-tab', { hasText: 'Shanghai' }).click();
        await expect(page.getByRole('dialog', { name: 'Shanghai office upgrades' })).toBeVisible();
        await page.keyboard.press(']');
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(pressed).toContainText('Durban');
        expect(errors).toEqual([]);
      });
    });
  }
});

// ---------- First-time guidance: the tour's bubble and a note's ----------

/** A browser that has never played: no settings and no save, so a new game takes the tour. */
const NEVER_PLAYED = { cookies: [], origins: [] };
/** A real phone: 375 px wide and touch only, so the tour has five steps and the clock is the last. */
const TOUCH_PHONE = { viewport: PHONE, hasTouch: true, isMobile: true };

/** The open guide bubble's box and its anchor's: the first element its first target names. */
async function bubbleAndAnchor(page: Page, target: string): Promise<[Rect, Rect]> {
  await settle(page);
  const rect = async (l: Locator): Promise<Rect> => {
    const { x, y, width, height } = (await l.boundingBox())!;
    return { x, y, w: width, h: height };
  };
  return [await rect(page.locator('.guide-bubble')), await rect(page.locator(`[data-guide="${target}"]`).first())];
}

test.describe('no horizontal scroll at 375 px with a tour bubble or a note bubble, in all three languages', () => {
  test.use({ ...TOUCH_PHONE, storageState: NEVER_PLAYED });

  for (const [locale, lang] of LANGS) {
    test.describe(locale, () => {
      test.use({ locale });

      test('every tour step, then the day-60 note', async ({ page }) => {
        await page.goto('./');
        await page.locator('.city-list button').first().click();
        const bubble = page.locator('.guide-bubble');
        for (let n = 1; n <= 5; n++) {
          await expect(bubble).toHaveAttribute('aria-label', t(lang, 'guide.step', { n, total: 5 }));
          await settle(page);
          await expectNoSidewaysOverflow(page, `${lang} tour step ${n}`);
          // Next, and on the last step Start.
          await bubble.locator('.guide-actions .btn').last().click();
        }
        await expect(bubble).toHaveCount(0);

        // A day-59 guided game plays into day 60, where department upgrades come in with their note.
        await seedSave(page, guidedGame(59));
        await page.goto('./');
        await page.getByRole('button', { name: t(lang, 'setup.continue') }).click();
        await expect(page.getByRole('dialog', { name: t(lang, 'guide.new') })).toBeVisible();
        await settle(page);
        await expectNoSidewaysOverflow(page, `${lang} day-60 note`);
      });
    });
  }
});

test.describe('a bubble never covers what it points at', () => {
  test.use({ storageState: NEVER_PLAYED });

  for (const [what, device, total] of [
    ['1280 px', { viewport: LAPTOP }, 6],
    ['375 px, touch', TOUCH_PHONE, 5],
  ] as const) {
    test.describe(what, () => {
      test.use(device);

      test('tour steps 1 (the map), 3 (you) and the last (the clock), and the day-60 note', async ({ page }) => {
        await page.goto('./');
        await page.getByRole('button', { name: /^Taipei/ }).click();
        const bubble = page.locator('.guide-bubble');
        const checks: Record<number, string> = { 1: 'map', 3: 'ownerChip', [total]: 'speed' };
        for (let n = 1; n <= total; n++) {
          await expect(bubble).toHaveAttribute('aria-label', `Step ${n} of ${total}`);
          if (checks[n]) {
            const [box, anchor] = await bubbleAndAnchor(page, checks[n]);
            const why = `step ${n}: bubble ${JSON.stringify(box)}, ${checks[n]} ${JSON.stringify(anchor)}`;
            expect(intersects(box, anchor), why).toBe(false);
          }
          if (n < total) await bubble.getByRole('button', { name: 'Next' }).click();
        }

        await seedSave(page, guidedGame(59));
        await page.goto('./');
        await page.getByRole('button', { name: 'Continue your company' }).click();
        await expect(page.getByRole('dialog', { name: 'New' })).toBeVisible();
        const [box, anchor] = await bubbleAndAnchor(page, 'deptUpgrades');
        const why = `note: bubble ${JSON.stringify(box)}, button ${JSON.stringify(anchor)}`;
        expect(intersects(box, anchor), why).toBe(false);
      });
    });
  }
});

test.describe('on a phone, tour step 1', () => {
  test.use(TOUCH_PHONE);

  test("shows the office pin and both starter agents' pins inside the map strip", async ({ page }) => {
    // Taipei, seed 1: agents in Rotterdam and Hamburg, off the strip's left edge when it centres Taipei, and close
    // enough to fit beside it.
    const game = tourGame();
    expect(game.agents.map((a) => a.portId).sort()).toEqual(['HAM', 'RTM']);
    await seedSave(page, game);
    await page.goto('./');
    await page.getByRole('button', { name: 'Continue your company' }).click();
    await expect(page.getByRole('dialog', { name: 'Step 1 of 5' })).toBeVisible();
    await settle(page);
    // The strip may still be gliding into place.
    await expect(async () => expectPinsInStrip(page)).toPass({ timeout: 3000 });
    expect(await page.locator('.map-strip').getAttribute('class')).toBe('map-strip');
  });

  test("agents too far apart to share the strip's window: the whole map fits in it, at the strip's height", async ({ page }) => {
    // Taipei, seed 6: agents in New York and Genoa, near the map's two ends.
    const game = tourGame(6);
    expect(game.agents.map((a) => a.portId).sort()).toEqual(['GOA', 'NYC']);
    await seedSave(page, game);
    await page.goto('./');
    await page.getByRole('button', { name: 'Continue your company' }).click();
    await expect(page.getByRole('dialog', { name: 'Step 1 of 5' })).toBeVisible();
    await settle(page);
    await expectPinsInStrip(page);
    const fitted = await page.evaluate(() => {
      const strip = document.querySelector('.map-strip')!;
      return { scrolls: strip.scrollWidth > strip.clientWidth, height: strip.getBoundingClientRect().height };
    });
    expect(fitted.scrolls).toBe(false);
    await expectNoSidewaysOverflow(page, 'step 1');

    // The next step: the close view again, centred on Taipei, at the same height.
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByRole('dialog', { name: 'Step 2 of 5' })).toBeVisible();
    const close = await page.evaluate(() => {
      const strip = document.querySelector('.map-strip')!;
      return { scrolls: strip.scrollWidth > strip.clientWidth, height: strip.getBoundingClientRect().height };
    });
    expect(close.scrolls).toBe(true);
    expect(close.height).toBeCloseTo(fitted.height, 1);
    await expectNoSidewaysOverflow(page, 'step 2');
  });
});

/** The office pin and every agent pin (their heads) are whole and inside the map strip. */
async function expectPinsInStrip(page: Page): Promise<void> {
  const { strip, office, agents } = await page.evaluate(() => {
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    };
    return {
      strip: box(document.querySelector('.map-strip')!),
      office: [...document.querySelectorAll('[data-testid="pin-office"] .pin-shape')].map(box),
      agents: [...document.querySelectorAll('[data-guide="agentPin"]')].map(box),
    };
  });
  expect(office).toHaveLength(1);
  expect(agents).toHaveLength(2);
  for (const [what, pin] of [office[0], ...agents].map((p, i) => [i === 0 ? 'office' : `agent ${i}`, p] as const)) {
    expect(pin.left, `${what} pin's left edge`).toBeGreaterThanOrEqual(strip.left);
    expect(pin.right, `${what} pin's right edge`).toBeLessThanOrEqual(strip.right);
    expect(pin.top, `${what} pin's top edge`).toBeGreaterThanOrEqual(strip.top);
    expect(pin.bottom, `${what} pin's bottom edge`).toBeLessThanOrEqual(strip.bottom);
  }
}

/**
 * The day the careful player's company gets the tallest event card of the 22 (the pandemic's, with the tip on where to
 * let staff go: measured in all three languages, on the phone and the laptop), with five more events announced the
 * same day behind it. The ticker then has six lines, the newest the rubber duck spill's, its longest headline, and
 * the news list rows of both kinds. The save opens with the cards up and the clock held for them.
 */
function newsDay(): GameState {
  const s = eventGame('pandemic');
  const day = s.events!.schedule[0].day;
  for (const event of ['strike', 'stuck', 'tariff', 'cyber', 'duck'] as const) s.events!.schedule.push({ event, day });
  stepDay(s);
  if (s.cards.length !== 6) throw new Error(`${s.cards.length} cards, not 6`);
  return s;
}

/** Continues the seeded save, whose event card is up, and waits for its layout. */
async function continueToCard(page: Page): Promise<Locator> {
  await page.goto('./');
  await page.locator('.screen-card > .btn-wide').click();
  const card = page.locator('[role="dialog"]:has(.news-you)');
  await expect(card).toBeVisible();
  await settle(page);
  return card;
}

/** The element lies inside the window from side to side. */
async function expectInWidth(target: Locator, page: Page, what: string): Promise<void> {
  const box = (await target.boundingBox())!;
  expect(box.x, `${what} left`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${what} right`).toBeLessThanOrEqual(page.viewportSize()!.width);
}

test.describe('no page scroll at 375 px with the news ticker, the news list and the tallest event card open', () => {
  for (const [locale, lang] of LANGS) {
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      test.describe(`${locale}, ${reducedMotion === 'reduce' ? 'reduced motion' : 'motion'}`, () => {
        test.use({ locale, reducedMotion, viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

        test('the card, then the ticker, then the list as a sheet', async ({ page }) => {
          const game = newsDay();
          await seedSave(page, game);
          const card = await continueToCard(page);
          await expect(card.locator('h2')).toHaveText(t(lang, 'ev.pandemic.head'));
          await expect(card.locator('.confirm-note')).toHaveText(t(lang, 'news.letGoTip'));
          await expectNoSidewaysOverflow(page, `${lang} card`);
          await expectInWidth(card, page, `${lang} card`);
          for (let i = 0; i < game.cards.length; i++) await card.getByRole('button', { name: t(lang, 'guide.gotIt') }).tap();
          await expect(card).toHaveCount(0);
          // Pause, the first speed button, in any language.
          await page.locator('.speed-btn').first().tap();

          const ticker = page.locator('.news-ticker');
          await expect(ticker).toHaveAttribute('aria-label', new RegExp(`^${t(lang, 'news.title')}: `));
          if (reducedMotion === 'reduce') {
            // One still line, the newest, and "+N" for the others.
            await expect(ticker.locator('.news-track')).toHaveCount(0);
            await expect(ticker.locator('.news-more')).toHaveText(t(lang, 'news.more', { n: 5 }));
          } else {
            await expect(ticker.locator('.news-track')).toHaveCount(2);
          }
          await settle(page);
          await expectNoSidewaysOverflow(page, `${lang} ticker`);
          await expectInWidth(ticker, page, `${lang} ticker`);

          await ticker.tap();
          const sheet = page.getByRole('dialog', { name: t(lang, 'news.title') });
          await expect(sheet.locator('.news-item')).not.toHaveCount(0);
          await settle(page);
          await expectNoSidewaysOverflow(page, `${lang} news list`);
          await expectInWidth(sheet, page, `${lang} news list`);
        });
      });
    }
  }
});

test.describe("the tallest event card's button is on screen", () => {
  for (const viewport of [{ width: 1280, height: 720 }, { width: 375, height: 667 }]) {
    for (const [locale, lang] of LANGS) {
      test.describe(`${viewport.width}×${viewport.height}, ${locale}`, () => {
        test.use({ viewport, locale });

        test('and puts the card away', async ({ page }) => {
          const game = eventGame('pandemic');
          stepDay(game);
          await seedSave(page, game);
          const card = await continueToCard(page);
          const gotIt = card.getByRole('button', { name: t(lang, 'guide.gotIt') });
          await expectWholeCard(card, page, `${lang} pandemic card`, gotIt);
          await gotIt.click();
          await expect(card).toHaveCount(0);
        });
      });
    }
  }
});

/**
 * What lies under the news ticker on screen: each pin's shape, port spot and label (a pin's bubble or a port's name)
 * whose box meets the ticker's, by its port.
 */
function underTicker(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const box = document.querySelector('.news-ticker');
    if (!box) throw new Error('no news ticker on the map card');
    const ticker = box.getBoundingClientRect();
    const parts = '.map-card .pin-shape, .map-card circle.port, .map-card .pin-bubble, .map-card .port-label';
    return [...document.querySelectorAll(parts)].flatMap((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return [];
      const meets = r.left < ticker.right && ticker.left < r.right && r.top < ticker.bottom && ticker.top < r.bottom;
      if (!meets) return [];
      const owner = el.closest('[data-port], [data-label-for], [data-dot-for], .port-btn');
      const port =
        owner?.getAttribute('data-port') ??
        owner?.getAttribute('data-label-for') ??
        owner?.getAttribute('data-dot-for') ??
        owner?.getAttribute('aria-label');
      return [`${el.getAttribute('class')} of ${port}`];
    });
  });
}

/**
 * Checks `underTicker` across the map: on a phone at five places along its strip, which scrolls sideways under the
 * ticker; on a laptop once.
 */
async function expectNothingUnderTicker(page: Page, what: string): Promise<void> {
  const strip = page.locator('.map-strip');
  if ((await strip.count()) === 0) {
    expect(await underTicker(page), what).toEqual([]);
    return;
  }
  for (const share of [0, 0.25, 0.5, 0.75, 1]) {
    await strip.evaluate((el, share) => (el.scrollLeft = share * (el.scrollWidth - el.clientWidth)), share);
    await settle(page);
    expect(await underTicker(page), `${what}, strip scrolled ${share * 100}%`).toEqual([]);
  }
}

test.describe("the news ticker covers no port's pin, spot or label", () => {
  // Two phones, laptop windows under 1024 px (where the map reaches higher), the first one at 1024 px, and laptops
  // from a short window where the page scrolls to a full one.
  for (const viewport of [
    PHONE,
    { width: 375, height: 667 },
    { width: 390, height: 844 },
    { width: 800, height: 700 },
    { width: 1023, height: 700 },
    { width: 1024, height: 768 },
    { width: 1280, height: 600 },
    { width: 1280, height: 720 },
    LAPTOP,
  ]) {
    for (const [locale, lang] of LANGS) {
      test.describe(`${viewport.width}×${viewport.height}, ${locale}`, () => {
        test.use({ viewport, locale });

        test('with a pin at every port, and in a new game with its ports plain', async ({ page }) => {
          await seedSave(page, fullNetwork());
          await continuePaused(page);
          await expect(page.locator('.news-ticker')).toBeVisible();
          await expectNothingUnderTicker(page, `${lang}: a pin at every port`);

          const fresh = await page.context().newPage();
          await seedSave(fresh, createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', events: true }));
          await continuePaused(fresh);
          await expect(fresh.locator('.news-ticker')).toBeVisible();
          await expectNothingUnderTicker(fresh, `${lang}: a new game`);
          if (viewport.width === 1280 && viewport.height === 800) {
            // The ticker over the map's top edge adds nothing to a full laptop window's page.
            await settle(fresh);
            expect(await pageHeight(fresh), `${lang}: a new game's page`).toBeLessThanOrEqual(800);
          }
        });
      });
    }
  }
});

test.describe('a cyberattack holds every booking without making the page taller than the game screen', () => {
  for (const viewport of [LAPTOP, { width: 375, height: 667 }]) {
    for (const [what, more] of [['a small company', 0], ['a big company, 80 more bookings in Operations', 80]] as const) {
      test.describe(`${viewport.width}×${viewport.height}, ${what}`, () => {
        test.use({ viewport });

        test('with its Operations list on screen', async ({ page }) => {
          await seedSave(page, cyberattackGame(more));
          await continuePaused(page);
          if (viewport.width < 500) await page.locator('.dept-tabs [role=tab]').nth(DEPTS.indexOf('ops')).click();
          const held = page.locator('li.task.is-held');
          await expect(held.first()).toBeAttached();
          // The long list is full: its 80 most urgent tasks are drawn, every one a held booking, and a line counts the rest.
          if (more > 0) {
            expect(await held.count()).toBe(80);
            await expect(page.locator('.dept').filter({ has: held }).locator('.tasks-more')).toHaveText(/^\+\d+ more tasks$/);
          }
          await settle(page);
          const { page: tall, screen } = await page.evaluate(() => ({
            page: document.documentElement.scrollHeight,
            screen: Math.ceil(document.querySelector('.game')!.getBoundingClientRect().height),
          }));
          expect(tall, 'the page is as tall as the game screen').toBeLessThanOrEqual(screen);
        });
      });
    }
  }
});

/**
 * Scrolls the page (and any list it sits in) until all of `el` shows: it lies inside the window, and a tap on its
 * middle lands on it, so nothing clips or covers it.
 */
async function expectReachable(el: Locator, what: string): Promise<void> {
  await el.scrollIntoViewIfNeeded();
  const { box, hit, innerWidth, innerHeight } = await el.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      box: r.toJSON() as DOMRect,
      hit: at !== null && node.contains(at),
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
    };
  });
  expect(box.top, `${what} top`).toBeGreaterThanOrEqual(-0.5);
  expect(box.bottom, `${what} bottom`).toBeLessThanOrEqual(innerHeight + 0.5);
  expect(box.left, `${what} left`).toBeGreaterThanOrEqual(-0.5);
  expect(box.right, `${what} right`).toBeLessThanOrEqual(innerWidth + 0.5);
  expect(hit, `${what} can be tapped`).toBe(true);
}

/** Focused, a task list scrolls down with Page Down, and its page stays where it is. */
async function expectKeysScroll(list: Locator): Promise<void> {
  await list.focus();
  const page = list.page();
  const before = await page.evaluate(() => window.scrollY);
  await page.keyboard.press('PageDown');
  await expect.poll(() => list.evaluate((el) => el.scrollTop), 'the list scrolled').toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY), 'the page stayed').toBe(before);
}

/**
 * A finger put down at (`x`, `y`), moved up by `dy` px (down when negative) in ten steps a frame apart, held still
 * and lifted, so the page doesn't fling on. The touches go in as touch events: Chromium's synthesized scroll gestures
 * of the touch kind scroll nothing in headless Linux.
 */
async function swipe(page: Page, x: number, y: number, dy: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  // The touches are stamped ahead of the clock, so a swipe sent right after another starts after that one's end.
  let time = Math.max(Date.now() / 1000, (lastTouch.get(page) ?? 0) + 0.1);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at: number | null, after = 0.016) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: at === null ? [] : [{ x, y: at }],
      timestamp: (time += after),
    });
  await touch('touchStart', y);
  for (let i = 1; i <= 10; i++) await touch('touchMove', y - (dy * i) / 10);
  await touch('touchMove', y - dy, 0.2);
  await touch('touchEnd', null);
  lastTouch.set(page, time);
  await cdp.detach();
}
const lastTouch = new WeakMap<Page, number>();

/** The page's position once what was just done has been drawn: two frames later. */
async function scrollYDrawn(page: Page): Promise<number> {
  await settle(page);
  return scrollY(page);
}

const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

/** The page's own height: what the window scrolls through. */
function pageHeight(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollHeight);
}

test.describe('a window tall enough for the board keeps the page locked, each list filling its column', () => {
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 1280, height: 1080 },
    { width: 375, height: 1000 },
  ]) {
    const phone = viewport.width <= 768;
    test.describe(`${viewport.width}×${viewport.height}`, () => {
      test.use(phone ? { viewport, hasTouch: true, isMobile: true } : { viewport });

      test('the page never scrolls, and the keyboard scrolls the Sales list', async ({ page }) => {
        await seedSave(page, crowdedSales(30));
        await continuePaused(page);
        expect(await pageHeight(page)).toBe(viewport.height);
        const column = page.getByRole('region', { name: 'Sales', exact: true });
        const list = column.locator('.dept-tasks');
        // The list reaches down to the column's bottom padding.
        const gap = await column.evaluate((el) => {
          const list = el.querySelector('.dept-tasks')!.getBoundingClientRect();
          return el.getBoundingClientRect().bottom - parseFloat(getComputedStyle(el).paddingBottom) - list.bottom;
        });
        expect(Math.abs(gap), 'room left under the list').toBeLessThanOrEqual(8);
        await expectKeysScroll(list);
      });
    });
  }
});

test.describe('a short window: the page scrolls to every part of the board, and a growing list never moves it', () => {
  const HEIGHTS = [480, 600, 667, 720, 844];
  const SIZES = [
    ...[375, 390, 1280].flatMap((width) => HEIGHTS.map((height) => ({ width, height }))),
    { width: 800, height: 700 },
  ];
  const DEPT_NAMES = ['Sales', 'Operations', 'Accounting'];
  for (const viewport of SIZES) {
    const phone = viewport.width <= 768;
    test.describe(`${viewport.width}×${viewport.height}`, () => {
      test.use(phone ? { viewport, hasTouch: true, isMobile: true } : { viewport });

      test("every department's buttons and staff, two task cards of a list, and the money and the log", async ({
        page,
      }) => {
        await seedSave(page, crowdedSales(30));
        await continuePaused(page);
        for (const [i, dept] of DEPT_NAMES.entries()) {
          if (phone) {
            const tab = page.locator('.dept-tab').nth(i);
            await expectReachable(tab, `${dept} tab`);
            await tab.click();
          }
          const column = page.getByRole('region', { name: dept, exact: true });
          for (const button of await column.getByRole('button').all()) {
            await expectReachable(button, `${dept}: ${await button.textContent()}`);
          }
          await expectReachable(column.locator('.staff'), `${dept} staff`);
        }
        // Sales' 30 tasks: the list shows whole cards at once, two on a phone and one on a laptop, all of it in the
        // window, and the keyboard scrolls it.
        if (phone) await page.locator('.dept-tab').first().click();
        const list = page.getByRole('region', { name: 'Sales', exact: true }).locator('.dept-tasks');
        await expectReachable(list, 'Sales list');
        const cards = list.locator('.task');
        const last = (await cards.nth(phone ? 1 : 0).boundingBox())!;
        const room = (await list.boundingBox())!.height;
        expect(room, 'Sales list room').toBeGreaterThanOrEqual(last.y + last.height - (await cards.first().boundingBox())!.y);
        await expectKeysScroll(list);

        // The money and the log: the side column on a laptop, their own tabs on a phone.
        if (phone) {
          for (const name of ['Money', 'Log']) {
            const tab = page.getByRole('tab', { name, exact: true });
            await expectReachable(tab, `${name} tab`);
            await tab.click();
            await expectReachable(page.getByRole('tabpanel').locator('.card').first(), `${name} card`);
          }
        } else {
          await expectReachable(page.locator('.money-panel'), 'Money');
          // The log card, whole, with room for a few lines under its heading.
          const log = page.locator('.side .log');
          await expectReachable(log, 'log');
          expect((await log.boundingBox())!.height, 'log room').toBeGreaterThanOrEqual(150);
        }
        await expectNoSidewaysOverflow(page, 'a short window');
      });

      test('the page is as tall with 30 tasks in a list as with none', async ({ page }) => {
        await seedSave(page, crowdedSales(30));
        await continuePaused(page);
        const crowded = await pageHeight(page);
        const other = await page.context().newPage();
        await seedSave(other, crowdedSales(0));
        await continuePaused(other);
        expect(await pageHeight(other)).toBe(crowded);
        await other.close();
      });

      if (phone) {
        test('a finger on an empty task list scrolls the page', async ({ page }) => {
          await seedSave(page, crowdedSales(30));
          await continuePaused(page);
          await page.locator('.dept-tab').nth(1).click();
          const list = page.getByRole('region', { name: 'Operations', exact: true }).locator('.dept-tasks');
          await list.scrollIntoViewIfNeeded();
          const box = (await list.boundingBox())!;
          const before = await scrollY(page);
          expect(before, 'the page is scrolled down to the list').toBeGreaterThan(0);
          // The finger moves down the list: the page scrolls back up.
          await swipe(page, box.x + box.width / 2, box.y + 10, -Math.min(100, box.height - 20));
          await expect.poll(() => scrollY(page)).toBeLessThan(before);
        });

        test('a finger moving up a list of two tasks, which fits it exactly, scrolls the page down', async ({ page }) => {
          await seedSave(page, crowdedSales(2));
          await continuePaused(page);
          const list = page.getByRole('region', { name: 'Sales', exact: true }).locator('.dept-tasks');
          expect(await list.evaluate((el) => el.scrollHeight - el.clientHeight), 'the list has nothing to scroll').toBe(0);
          // The page 60 px short of its end, so the list shows and the page can still go down.
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight - innerHeight - 60));
          const before = await scrollY(page);
          const box = (await list.boundingBox())!;
          await swipe(page, box.x + box.width / 2, Math.min(box.y + box.height, viewport.height) - 20, 40);
          await expect.poll(() => scrollY(page)).toBeGreaterThan(before);
        });

        test('a finger moving down a list of 30 tasks at its top scrolls the page up', async ({ page }) => {
          await seedSave(page, crowdedSales(30));
          await continuePaused(page);
          const list = page.getByRole('region', { name: 'Sales', exact: true }).locator('.dept-tasks');
          await list.scrollIntoViewIfNeeded();
          const before = await scrollY(page);
          expect(before, 'the page is scrolled down to the list').toBeGreaterThan(0);
          const box = (await list.boundingBox())!;
          await swipe(page, box.x + box.width / 2, box.y + 10, -Math.min(100, box.height - 20));
          await expect.poll(() => scrollY(page)).toBeLessThan(before);
          expect(await list.evaluate((el) => el.scrollTop), 'the list stayed at its top').toBe(0);
        });
      }
    });
  }
});

/** All of `el` lies in the window, or, where it's taller or wider than the window, as much as fits. */
async function expectShown(el: Locator, page: Page, what: string): Promise<void> {
  const box = (await el.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  const shownW = Math.min(box.x + box.width, width) - Math.max(box.x, 0);
  const shownH = Math.min(box.y + box.height, height) - Math.max(box.y, 0);
  // The target's scroll margin (10 px) may keep a little of a target taller than the window off its edge.
  expect(shownW, `${what} width shown`).toBeGreaterThanOrEqual(Math.min(box.width, width - 10) - 1);
  expect(shownH, `${what} height shown`).toBeGreaterThanOrEqual(Math.min(box.height, height - 10) - 1);
}

test.describe('on a short window, every tour bubble sits inside the window, beside its target brought into view', () => {
  test.use({ storageState: NEVER_PLAYED });

  for (const [what, device, total] of [
    ['375×667, touch', { viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true }, 5],
    ['1280×600', { viewport: { width: 1280, height: 600 } }, 6],
    ['800×700', { viewport: { width: 800, height: 700 } }, 6],
  ] as const) {
    test.describe(what, () => {
      test.use(device);

      test('every step', async ({ page }) => {
        await page.goto('./');
        await page.getByRole('button', { name: /^Taipei/ }).click();
        const bubble = page.locator('.guide-bubble');
        for (let n = 1; n <= total; n++) {
          await expect(bubble).toHaveAttribute('aria-label', `Step ${n} of ${total}`);
          await settle(page);
          await expectInWindow(bubble, page, `step ${n} bubble`);
          await expectShown(page.locator('.guide-ring').first(), page, `step ${n} target`);
          await bubble.locator('.guide-actions .btn').last().click();
        }
      });
    });
  }
});

test.describe('a 375×667 phone scrolled down to the board', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

  test("the department upgrades sheet sits on the window's bottom edge", async ({ page }) => {
    await richGame(page);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await page.evaluate(() => window.scrollY), 'the page scrolled').toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Sales upgrades' }).click();
    const sheet = page.getByRole('dialog', { name: 'Sales upgrades' });
    await expect(sheet).toBeVisible();
    await settle(page);
    const box = (await sheet.boundingBox())!;
    expect(Math.abs(box.y + box.height - 667), 'sheet bottom').toBeLessThanOrEqual(1);
    await expectInWindow(sheet, page, 'sheet');
  });
});

test.describe('the page stays put behind an open sheet or dialog', () => {
  test.describe('a 375×667 phone', () => {
    test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });

    test("the port sheet: a swipe on its dim area moves nothing, and the dim area keeps to the map's bottom", async ({
      page,
    }) => {
      await richGame(page);
      await page.evaluate(() => window.scrollTo(0, 120));
      const dot = (await page.locator('.port-btn[data-port="SHA"] circle.port').boundingBox())!;
      await page.touchscreen.tap(dot.x + dot.width / 2, dot.y + dot.height / 2);
      await expect(page.getByRole('dialog', { name: 'Shanghai' })).toBeVisible();
      await settle(page);
      const at = await scrollY(page);
      const dimTop = async () => (await page.locator('.pop-backdrop').boundingBox())!.y;
      const mapBottom = async () => {
        const b = (await page.locator('.map-card').boundingBox())!;
        return b.y + b.height;
      };
      expect(Math.abs((await dimTop()) - (await mapBottom())), 'dim area at the map').toBeLessThanOrEqual(1);
      const sheet = (await page.getByRole('dialog', { name: 'Shanghai' }).boundingBox())!;
      const dimY = ((await dimTop()) + sheet.y) / 2;
      await swipe(page, 187, dimY, 150);
      expect(await scrollYDrawn(page), 'the page stayed').toBe(at);
      expect(Math.abs((await dimTop()) - (await mapBottom())), 'dim area still at the map').toBeLessThanOrEqual(1);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name: 'Shanghai' })).toBeHidden();
      expect(await scrollY(page), 'the page where it was after closing').toBe(at);
      // The control: with the sheet closed, the same swipe moves the page, and has once it has been drawn.
      await swipe(page, 187, dimY, 150);
      expect(await scrollYDrawn(page), 'the same swipe with no sheet open').toBeGreaterThan(at);
    });

    test('the department upgrades sheet: a swipe on the dark area moves nothing', async ({ page }) => {
      await richGame(page);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.getByRole('button', { name: 'Sales upgrades' }).click();
      const sheet = page.getByRole('dialog', { name: 'Sales upgrades' });
      await expect(sheet).toBeVisible();
      await settle(page);
      const at = await scrollY(page);
      expect(at, 'the page scrolled').toBeGreaterThan(0);
      const darkY = (await sheet.boundingBox())!.y / 2;
      await swipe(page, 187, darkY, -150);
      expect(await scrollYDrawn(page), 'the page stayed').toBe(at);
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
      expect(await scrollY(page), 'the page where it was after closing').toBe(at);
      // The control: with the sheet closed, the same swipe moves the page, and has once it has been drawn.
      await swipe(page, 187, darkY, -150);
      expect(await scrollYDrawn(page), 'the same swipe with no sheet open').toBeLessThan(at);
    });

    test("an event card that comes up on a page scrolled down: a swipe moves nothing, and Got it leaves the page where it was", async ({
      page,
    }) => {
      // The strike is announced tomorrow. The page's clock is held, so the day passes only when the test runs it, after
      // the page has been scrolled down to the board.
      const start = new Date('2027-01-01T00:00:00Z');
      await seedSave(page, eventGame('strike'));
      await page.clock.install({ time: start });
      await page.goto('./');
      await page.clock.pauseAt(new Date(start.getTime() + 60_000));
      await page.locator('.screen-card > .btn-wide').click();
      await page.locator('.speed-btn').last().click();
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const at = await scrollY(page);
      expect(at, 'the page scrolled').toBeGreaterThan(0);
      await page.clock.runFor(B.dayMs / 5);
      const card = page.locator('[role="dialog"]:has(.news-you)');
      await expect(card).toBeVisible();
      // The card holds the game; the page's clock runs on again, so its frames are drawn.
      await page.clock.resume();
      await settle(page);
      expect(await scrollY(page), 'the card came up without moving the page').toBe(at);
      const darkY = (await card.boundingBox())!.y / 2;
      await swipe(page, 187, darkY, -150);
      expect(await scrollYDrawn(page), 'the page stayed').toBe(at);
      await card.getByRole('button', { name: t('en', 'guide.gotIt') }).tap();
      await expect(card).toBeHidden();
      await settle(page);
      expect(await scrollY(page), 'the page where it was after Got it').toBe(at);
      // The control: with the card put away, the same swipe moves the page, and has once it has been drawn.
      await swipe(page, 187, darkY, -150);
      expect(await scrollYDrawn(page), 'the same swipe with no card open').toBeLessThan(at);
    });

    test('the news sheet on a page scrolled down: a swipe on the dark area moves nothing, and closing it leaves the page', async ({
      page,
    }) => {
      await seedSave(page, createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', events: true }));
      await continuePaused(page);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const at = await scrollY(page);
      expect(at, 'the page scrolled').toBeGreaterThan(0);
      // By its key: a tap on the ticker, at the top of the map, would scroll the page up to it first.
      await page.keyboard.press('n');
      const sheet = page.getByRole('dialog', { name: t('en', 'news.title') });
      await expect(sheet).toBeVisible();
      await settle(page);
      expect(await scrollY(page), 'the sheet came up without moving the page').toBe(at);
      const darkY = (await sheet.boundingBox())!.y / 2;
      await swipe(page, 187, darkY, -150);
      expect(await scrollYDrawn(page), 'the page stayed').toBe(at);
      await sheet.getByRole('button', { name: t('en', 'pop.close') }).tap();
      await expect(sheet).toBeHidden();
      await settle(page);
      expect(await scrollY(page), 'the page where it was after closing').toBe(at);
      await swipe(page, 187, darkY, -150);
      expect(await scrollYDrawn(page), 'the same swipe with no sheet open').toBeLessThan(at);
    });
  });

  test.describe('a 1280×600 laptop', () => {
    test.use({ viewport: { width: 1280, height: 600 } });

    test('the shortcuts dialog: the wheel moves nothing, and nothing moves sideways', async ({ page }) => {
      await richGame(page);
      await page.evaluate(() => window.scrollTo(0, 150));
      const at = await scrollY(page);
      expect(at).toBe(150);
      const hire = page.locator('[data-hire-dept="ops"]');
      const x = (await hire.boundingBox())!.x;
      // By its key: a click on the top bar's button would scroll the page up to it first.
      await page.keyboard.press('?');
      const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
      await expect(dialog).toBeVisible();
      await settle(page);
      expect((await hire.boundingBox())!.x, 'no sideways jump').toBe(x);
      await page.mouse.move(40, 300);
      await page.mouse.wheel(0, 100);
      expect(await scrollYDrawn(page), 'the page stayed').toBe(at);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      expect(await scrollY(page), 'the page where it was after closing').toBe(at);
      expect((await hire.boundingBox())!.x, 'no sideways jump after closing').toBe(x);
      // The control: with the dialog closed, the same wheel moves the page, and has once it has been drawn.
      await page.mouse.wheel(0, 100);
      expect(await scrollYDrawn(page), 'the same wheel with no dialog open').toBeGreaterThan(at);
    });
  });
});
