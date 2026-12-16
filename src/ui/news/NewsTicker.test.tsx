import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../i18n/I18nProvider';
import css from '../styles.css?raw';
import { NewsTicker } from './NewsTicker';
import type { TickerLine } from './newsLines';

const LINES: TickerLine[] = [
  { id: 'a', text: 'Dock workers at Rotterdam threaten to strike', when: 'in 10 days' },
  { id: 'b', text: 'Peak season has started', when: '42 days left' },
  { id: 'c', text: 'Startup GoFreight launches a cloud FMS.', when: null },
];

function motion(reduced: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: reduced && q === '(prefers-reduced-motion: reduce)',
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

function mount(lines: TickerLine[], onOpen = vi.fn()) {
  render(
    <I18nProvider lang="en">
      <NewsTicker lines={lines} open={false} fresh={false} onOpen={onOpen} />
    </I18nProvider>,
  );
  return onOpen;
}

/** The CSS rule for exactly `selector`. */
function rule(selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

describe('NewsTicker', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('its name is the newest headline and its timing', () => {
    motion(false);
    const onOpen = mount(LINES);
    const ticker = screen.getByRole('button', { name: 'News: Dock workers at Rotterdam threaten to strike · in 10 days' });
    expect(ticker).toHaveAttribute('aria-keyshortcuts', 'N');
    expect(ticker).not.toHaveAttribute('aria-live');
    expect(ticker).toHaveAttribute('data-guide', 'news');
    // Two copies of the whole line for the loop, the second hidden from screen readers.
    const tracks = ticker.querySelectorAll('.news-track');
    expect(tracks).toHaveLength(2);
    expect(tracks[0]).not.toHaveAttribute('aria-hidden');
    expect(tracks[1]).toHaveAttribute('aria-hidden', 'true');
    for (const track of tracks) {
      expect([...track.querySelectorAll('.news-text')].map((e) => e.textContent)).toEqual(LINES.map((l) => l.text));
      expect([...track.querySelectorAll('.news-when')].map((e) => e.textContent)).toEqual(['· in 10 days', '· 42 days left']);
    }
    fireEvent.click(ticker);
    expect(onOpen).toHaveBeenCalledTimes(1);
    // A line with no timing names itself alone.
    mount([LINES[2]]);
    expect(screen.getByRole('button', { name: 'News: Startup GoFreight launches a cloud FMS.' })).toBeInTheDocument();
  });

  it('its speed comes from the width of its text, so a long list scrolls no faster', () => {
    motion(false);
    const widths = new Map<string, number>([['a', 600], ['b', 1800]]);
    for (const [id, w] of widths) {
      const spy = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(w);
      const { unmount } = render(
        <I18nProvider lang="en">
          <NewsTicker lines={id === 'a' ? LINES.slice(0, 1) : LINES} open={false} fresh={false} onOpen={() => {}} />
        </I18nProvider>,
      );
      const track = document.querySelector<HTMLElement>('.news-track')!;
      const seconds = parseFloat(track.style.animationDuration);
      widths.set(id, w / seconds);
      unmount();
      spy.mockRestore();
    }
    expect(widths.get('a')).toBeCloseTo(widths.get('b')!, 5);
  });

  it('when its lines change, the scrolling line goes on from where it is instead of jumping', () => {
    motion(false);
    // Each track's loop as the browser runs it: its time into the loop, in ms (a CSS animation's currentTime).
    const loops = new Map<Element, { currentTime: number }>();
    Object.defineProperty(Element.prototype, 'getAnimations', {
      configurable: true,
      value(this: Element) {
        if (!this.classList.contains('news-track')) return [];
        if (!loops.has(this)) loops.set(this, { currentTime: 0 });
        return [loops.get(this)!];
      },
    });
    let width = 1000;
    const spy = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(() => width);
    const view = (lines: TickerLine[]) => (
      <I18nProvider lang="en">
        <NewsTicker lines={lines} open={false} fresh={false} onOpen={() => {}} />
      </I18nProvider>
    );
    const { rerender } = render(view(LINES.slice(0, 2)));
    const tracks = [...document.querySelectorAll('.news-track')];
    expect(parseFloat((tracks[0] as HTMLElement).style.animationDuration)).toBe(25);
    // Three loops and 10 s in: 400 px along a 1000 px line.
    for (const t of tracks) t.getAnimations()[0].currentTime = 3 * 25_000 + 10_000;
    width = 1600;
    rerender(view(LINES));
    // 400 px along the new 1600 px line: 10 s into its 40 s loop.
    expect(parseFloat((tracks[0] as HTMLElement).style.animationDuration)).toBe(40);
    for (const t of tracks) expect(t.getAnimations()[0].currentTime).toBeCloseTo(10_000, 5);
    // A line shorter than where it was takes up from the same place on the loop.
    for (const t of tracks) t.getAnimations()[0].currentTime = 30_000;
    width = 500;
    rerender(view(LINES.slice(0, 1)));
    // 1200 px along 1600 is 700 px past the end of a 500 px line twice over: 200 px along, 5 s into its 12.5 s loop.
    expect(parseFloat((tracks[0] as HTMLElement).style.animationDuration)).toBe(12.5);
    for (const t of tracks) expect(t.getAnimations()[0].currentTime).toBeCloseTo(5_000, 5);
    spy.mockRestore();
    delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
  });

  it('with reduced motion it shows one line and +N', () => {
    motion(true);
    mount(LINES);
    const ticker = screen.getByRole('button', { name: 'News: Dock workers at Rotterdam threaten to strike · in 10 days' });
    expect(ticker.querySelectorAll('.news-track')).toHaveLength(0);
    expect([...ticker.querySelectorAll('.news-text')].map((e) => e.textContent)).toEqual([LINES[0].text]);
    expect(ticker.querySelector('.news-when')).toHaveTextContent('· in 10 days');
    expect(ticker.querySelector('.news-more')).toHaveTextContent('+2');
    // One line has nothing waiting.
    mount([LINES[1]]);
    expect(screen.getByRole('button', { name: 'News: Peak season has started · 42 days left' }).querySelector('.news-more')).toBeNull();
  });

  it('a quiet ticker keeps its place', () => {
    motion(false);
    mount([]);
    const quiet = screen.getByRole('button', { name: 'News: No news today.' });
    expect(quiet).toHaveClass('news-ticker', 'is-quiet');
    expect(quiet.querySelector('.news-badge')).toHaveTextContent('News');
    expect(quiet.querySelector('.news-text')).toHaveTextContent('No news today.');
    expect(quiet.querySelector('.news-track')).toBeNull();
    // One fixed height, quiet or not, so the line never moves anything.
    expect(rule('.news-ticker')).toMatch(/height: 30px/);
    expect(css).not.toMatch(/\.news-ticker\.is-quiet\s*\{[^}]*height/);
  });

  it('stops under a pointer that hovers and when focused, but not after a tap', () => {
    expect(rule('.news-ticker:focus-visible .news-track')).toMatch(/animation-play-state: paused/);
    // A tap leaves :hover on a touch screen, which would stop the line until the next tap elsewhere.
    const hovering = css.match(/@media \(hover: hover\) \{\s*\.news-ticker:hover \.news-track \{[^}]*\}/);
    expect(hovering?.[0]).toMatch(/animation-play-state: paused/);
    expect(css.split('.news-ticker:hover').length - 1).toBe(1);
  });
});
