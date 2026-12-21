/** Every star place on screen, whatever the drawing. */
const MAX_STARS = 5;
/** One star's outline, in a 24 × 24 box. */
export const STAR = 'M12 2.8l2.75 5.95 6.5.72-4.86 4.4 1.36 6.43L12 17.04l-5.75 3.26 1.36-6.43-4.86-4.4 6.5-.72z';

export interface StarsProps {
  /** Stars earned so far; only the staff drawing (`slots="potential"`) shows them. */
  earned?: number;
  /** How many stars the person can earn, 1–5. */
  potential: number;
  /**
   * `5`: the hiring card's drawing, five places with the potential in solid gold and grey after it.
   * `'potential'`: the staff drawing, as many places as the potential, earned ones solid and the rest a gold outline.
   */
  slots: typeof MAX_STARS | 'potential';
  /** What a screen reader says for the whole drawing ("Can earn 3 stars"). */
  label: string;
  /** Set by a wrapping `Tooltip`, which describes the drawing. */
  'aria-describedby'?: string;
}

/** A row of stars, read as one labelled image; the glyphs themselves are hidden from screen readers. */
export function Stars({ earned = 0, potential, slots, label, 'aria-describedby': describedBy }: StarsProps) {
  const kinds =
    slots === 'potential'
      ? Array.from({ length: potential }, (_, i) => (i < earned ? 'is-on' : 'is-todo'))
      : Array.from({ length: MAX_STARS }, (_, i) => (i < potential ? 'is-on' : 'is-off'));
  return (
    <span className="stars" role="img" aria-label={label} aria-describedby={describedBy}>
      {kinds.map((kind, i) => (
        <svg key={i} className={kind} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d={STAR} />
        </svg>
      ))}
    </span>
  );
}
