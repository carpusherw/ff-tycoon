import { render, screen } from '@testing-library/react';
import { Stars } from './Stars';

/** Each drawn place's kind, in order: `on` solid gold, `todo` a gold outline, `off` grey. */
function places(img: HTMLElement): string[] {
  return [...img.querySelectorAll('svg')].map((svg) => svg.getAttribute('class')!.replace(/^is-/, ''));
}

describe('Stars', () => {
  it("the hiring card's drawing: five places, the potential solid gold and grey after it", () => {
    render(<Stars potential={3} slots={5} label="Can earn 3 stars" />);
    expect(places(screen.getByRole('img'))).toEqual(['on', 'on', 'on', 'off', 'off']);
  });

  it('the hiring drawing at the ends: one star and five stars', () => {
    const { unmount } = render(<Stars potential={1} slots={5} label="one" />);
    expect(places(screen.getByRole('img'))).toEqual(['on', 'off', 'off', 'off', 'off']);
    unmount();
    render(<Stars potential={5} slots={5} label="five" />);
    expect(places(screen.getByRole('img'))).toEqual(['on', 'on', 'on', 'on', 'on']);
  });

  it("the staff drawing: only as many places as the potential, earned ones solid and the rest a gold outline", () => {
    render(<Stars earned={2} potential={4} slots="potential" label="Has earned 2 of 4 stars" />);
    expect(places(screen.getByRole('img'))).toEqual(['on', 'on', 'todo', 'todo']);
  });

  it('the staff drawing with none earned, and with all earned', () => {
    const { unmount } = render(<Stars earned={0} potential={3} slots="potential" label="none" />);
    expect(places(screen.getByRole('img'))).toEqual(['todo', 'todo', 'todo']);
    unmount();
    render(<Stars earned={2} potential={2} slots="potential" label="all" />);
    expect(places(screen.getByRole('img'))).toEqual(['on', 'on']);
  });

  it('is one labelled image for a screen reader, its glyphs hidden and nothing focusable', () => {
    render(<Stars potential={2} slots={5} label="Can earn 2 stars" />);
    const img = screen.getByRole('img', { name: 'Can earn 2 stars' });
    expect(screen.getAllByRole('img')).toHaveLength(1);
    for (const svg of img.querySelectorAll('svg')) {
      expect(svg).toHaveAttribute('aria-hidden', 'true');
      expect(svg).toHaveAttribute('focusable', 'false');
    }
    expect(img).not.toHaveAttribute('tabindex');
    // No digit or star character is written out: the drawing is the only thing on screen.
    expect(img).toHaveTextContent(/^$/);
  });
});
