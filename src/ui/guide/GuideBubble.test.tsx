import { fireEvent, render, screen } from '@testing-library/react';
import type { GuideTargetId } from '../../rules/guidance';
import { GuideBubble, guideAttr } from './GuideBubble';

/** Gives `el` a box on screen at x, y with width w and height h. */
function place(el: Element, x: number, y: number, w: number, h: number) {
  el.getBoundingClientRect = () => ({ x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, toJSON: () => ({}) }) as DOMRect;
}

/** jsdom lays nothing out: every element reports the bubble's size, a 340 × 120 card. */
function bubbleSize() {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(340);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(120);
}

function Bubble({
  targets,
  onEscape = () => {},
  onOk = () => {},
  passThrough,
  avoid,
}: {
  targets: GuideTargetId[];
  onEscape?: () => void;
  onOk?: () => void;
  passThrough?: boolean;
  avoid?: string;
}) {
  return (
    <GuideBubble
      targets={targets}
      label="Step 3 of 6"
      onEscape={onEscape}
      passThrough={passThrough}
      avoid={avoid}
      actions={
        <>
          <button type="button">Back</button>
          <button type="button" onClick={onOk}>
            Next
          </button>
        </>
      }
    >
      You work in one department at a time.
    </GuideBubble>
  );
}

describe('GuideBubble', () => {
  beforeEach(() => {
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('innerHeight', 800);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('it is a dialog that takes focus and keeps Tab inside, and Esc calls onEscape', () => {
    const onEscape = vi.fn();
    render(
      <>
        <button type="button">Outside</button>
        <Bubble targets={['speed']} onEscape={onEscape} />
      </>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Step 3 of 6' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveTextContent('You work in one department at a time.');
    // The first action takes focus.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Back' }));

    screen.getByRole('button', { name: 'Next' }).focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Back' }));
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Next' }));

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it('it outlines every target and anchors on the first', () => {
    bubbleSize();
    render(
      <>
        <button type="button" {...guideAttr('ownerChip')}>
          You
        </button>
        <button type="button" {...guideAttr('workHere')}>
          Work here
        </button>
        <button type="button" {...guideAttr('workHere')}>
          Work here
        </button>
        <Bubble targets={['ownerChip', 'workHere']} />
      </>,
    );
    const [chip, work1, work2] = document.querySelectorAll('[data-guide]');
    place(chip, 100, 400, 80, 30);
    place(work1, 500, 400, 90, 30);
    place(work2, 900, 400, 90, 30);
    // Measures again on a resize.
    fireEvent(window, new Event('resize'));

    const rings = [...document.querySelectorAll<HTMLElement>('.guide-ring')];
    expect(rings).toHaveLength(3);
    // Each ring sits 5 px outside its target.
    expect(rings.map((r) => [r.style.left, r.style.top, r.style.width])).toEqual([
      ['95px', '395px', '90px'],
      ['495px', '395px', '100px'],
      ['895px', '395px', '100px'],
    ]);

    // The right has the most room but would cover a Work here, so it sits above the row, 14 px clear of the rings,
    // its arrow on the chip's middle.
    const bubble = screen.getByRole('dialog');
    expect(bubble).toHaveAttribute('data-side', 'top');
    const left = parseFloat(bubble.style.left);
    expect(parseFloat(bubble.style.top)).toBe(395 - 14 - 120);
    expect(parseFloat(bubble.style.getPropertyValue('--ax'))).toBe(140 - left);
    expect(bubble.querySelector('.guide-arrow')).not.toBeNull();
  });

  it('when no side of the first target is clear, it sits beside them all and still points at the first', () => {
    vi.stubGlobal('innerWidth', 375);
    vi.stubGlobal('innerHeight', 812);
    bubbleSize();
    render(
      <>
        <button type="button" {...guideAttr('ownerChip')}>
          You
        </button>
        <button type="button" {...guideAttr('workHere')}>
          Work here
        </button>
        <button type="button" {...guideAttr('workHere')}>
          Work here
        </button>
        <Bubble targets={['ownerChip', 'workHere']} />
      </>,
    );
    const [chip, above, below] = document.querySelectorAll('[data-guide]');
    // A narrow screen: the chip sits between two others, so a bubble above or below it would cover one.
    place(chip, 20, 400, 80, 30);
    place(above, 200, 250, 100, 30);
    place(below, 250, 560, 100, 30);
    fireEvent(window, new Event('resize'));

    const bubble = screen.getByRole('dialog');
    // Above all three, 14 px clear of the top ring, kept 10 px from the screen's edges...
    expect(bubble).toHaveAttribute('data-side', 'top');
    expect(parseFloat(bubble.style.top)).toBe(245 - 14 - 120);
    const left = parseFloat(bubble.style.left);
    expect(left).toBe(15);
    // ...with its arrow over the chip's middle, not over another target.
    expect(parseFloat(bubble.style.getPropertyValue('--ax'))).toBe(60 - left);
  });

  it('it also keeps clear of what `avoid` matches, which gets no outline', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(500);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(200);
    render(
      <>
        <ul className="cands">
          <li>
            <dl {...guideAttr('candidateStats')} />
          </li>
        </ul>
        <Bubble targets={['candidateStats']} avoid=".cands" />
      </>,
    );
    // The first card's stats, in a row of three cards across the middle of a laptop screen.
    place(document.querySelector('.cands')!, 300, 248, 680, 287);
    place(document.querySelector('[data-guide]')!, 313, 352, 192, 85);
    fireEvent(window, new Event('resize'));

    expect(document.querySelectorAll('.guide-ring')).toHaveLength(1);
    // The right of the stats has the most room, but it's over the other cards: the bubble goes under the row,
    // 14 px clear of it, its arrow as near the stats' middle as its corner allows.
    const bubble = screen.getByRole('dialog');
    expect(bubble).toHaveAttribute('data-side', 'bottom');
    expect(parseFloat(bubble.style.top)).toBe(248 + 287 + 14);
    expect(parseFloat(bubble.style.left)).toBe(640 - 250);
    expect(parseFloat(bubble.style.getPropertyValue('--ax'))).toBe(26);
  });

  it('short of room for its gap, it sits as near as the screen allows, if that still covers nothing', () => {
    vi.stubGlobal('innerHeight', 720);
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(500);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(211);
    render(
      <>
        <ul className="cands">
          <li>
            <dl {...guideAttr('candidateStats')} />
          </li>
        </ul>
        <Bubble targets={['candidateStats']} avoid=".cands" />
      </>,
    );
    // A shorter laptop screen: under the cards there are 216 px, less than the bubble and its 14 px gap.
    place(document.querySelector('.cands')!, 300, 208, 680, 286);
    place(document.querySelector('[data-guide]')!, 313, 312, 192, 85);
    fireEvent(window, new Event('resize'));

    // Still under the cards, 10 px from the screen's bottom edge and clear of them, rather than over the other cards.
    const bubble = screen.getByRole('dialog');
    expect(bubble).toHaveAttribute('data-side', 'bottom');
    expect(parseFloat(bubble.style.top)).toBe(720 - 10 - 211);
    expect(parseFloat(bubble.style.left)).toBe(640 - 250);
  });

  it('a pin scrolled out of its strip, even partly, gets no ring; the map it sits in keeps its own', () => {
    bubbleSize();
    render(
      <>
        <div className="strip" style={{ overflowX: 'auto' }}>
          <div className="map" {...guideAttr('map')}>
            <svg>
              <g {...guideAttr('agentPin')} />
              <g {...guideAttr('agentPin')} />
              <g {...guideAttr('agentPin')} />
            </svg>
          </div>
        </div>
        <Bubble targets={['map', 'agentPin']} />
      </>,
    );
    const strip = document.querySelector('.strip')!;
    const [map, inside, cut, gone] = document.querySelectorAll('[data-guide]');
    // A 340 px strip onto a 600 px map scrolled 75 px.
    place(strip, 17, 190, 340, 216);
    place(map, -58, 190, 600, 216);
    place(inside, 100, 250, 28, 28);
    place(cut, 345, 250, 28, 28);
    place(gone, 400, 250, 28, 28);
    fireEvent(window, new Event('resize'));

    // The map (cut by the strip too) keeps its ring; only the pin wholly inside the strip gets one.
    const rings = [...document.querySelectorAll<HTMLElement>('.guide-ring')];
    expect(rings).toHaveLength(2);
    expect(rings.filter((r) => r.classList.contains('is-round')).map((r) => r.style.left)).toEqual(['97px']);
  });

  it('with no target on screen it shows centered without an arrow', () => {
    const onEscape = vi.fn();
    render(<Bubble targets={['officeUpgrades']} onEscape={onEscape} />);
    const bubble = screen.getByRole('dialog', { name: 'Step 3 of 6' });
    expect(bubble).toHaveClass('is-centered');
    expect(bubble).not.toHaveAttribute('data-side');
    expect(bubble.querySelector('.guide-arrow')).toBeNull();
    expect(document.querySelectorAll('.guide-ring')).toHaveLength(0);
    // Still left with one key.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it('passThrough lets the anchor take clicks and nothing else', () => {
    bubbleSize();
    const onSpeed = vi.fn();
    const { rerender } = render(
      <>
        <div {...guideAttr('speed')}>
          <button type="button" onClick={onSpeed}>
            1×
          </button>
        </div>
        <Bubble targets={['speed']} />
      </>,
    );
    place(document.querySelector('[data-guide="speed"]')!, 400, 20, 160, 30);
    fireEvent(window, new Event('resize'));

    // Without passThrough the layer takes every click, the anchor's too: it has no hole to click through.
    const layer = document.querySelector<HTMLElement>('.guide-layer')!;
    expect(layer).not.toHaveClass('is-pass');
    expect(layer.querySelector('.guide-catch')).toBeNull();

    rerender(
      <>
        <div {...guideAttr('speed')}>
          <button type="button" onClick={onSpeed}>
            1×
          </button>
        </div>
        <Bubble targets={['speed']} passThrough />
      </>,
    );
    // With it the layer lets clicks through only where its catcher has a hole: around the anchor, 5 px out.
    expect(layer).toHaveClass('is-pass');
    const catcher = layer.querySelector('.guide-catch')!;
    const d = catcher.getAttribute('d')!;
    expect(d.startsWith('M0,0H1280V800H0Z')).toBe(true);
    // Exactly one hole, the anchor's box grown by 5 px.
    expect(d.match(/M/g)).toHaveLength(2);
    expect(d).toContain('M395,15h170v40h-170Z');
    fireEvent.click(screen.getByRole('button', { name: '1×' }));
    expect(onSpeed).toHaveBeenCalledTimes(1);
  });
});
