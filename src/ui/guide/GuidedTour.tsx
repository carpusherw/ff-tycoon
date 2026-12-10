import { useEffect, useRef, type ReactNode } from 'react';
import type { Speed } from '../../app/clock';
import { useT } from '../../i18n/I18nProvider';
import { B } from '../../rules/balance';
import type { GameState } from '../../rules/types';
import { Kbd } from '../Kbd';
import type { HotkeyMap } from '../useHotkeys';
import { GuideBubble } from './GuideBubble';
import { tourSteps } from './tour';

type PlaySpeed = Exclude<Speed, 0>;

export interface GuidedTourProps {
  state: GameState;
  /** The step on screen, from 0. */
  step: number;
  touchOnly: boolean;
  /** The phone layout, where a step may outline other targets. */
  narrow?: boolean;
  /** What Start, Enter and Space play at. */
  lastSpeed: PlaySpeed;
  onStep: (n: number) => void;
  onSkip: () => void;
  onStart: (v: PlaySpeed) => void;
  /** Called after the tour closes when the element focused before it is gone. */
  onClosed?: () => void;
}

/** A step's text, with each `[X]` drawn as a keycap. */
function withKeycaps(text: string): ReactNode[] {
  return text.split(/\[([^\]]+)\]/).map((part, i) => (i % 2 === 1 ? <Kbd key={i} k={part} /> : part));
}

/**
 * The opening tour of a guided new game: one bubble per step, each pointing at a part of the real screen. Back,
 * Next (Start on the last step) and Skip tutorial; Enter and → go on, ← goes back, Esc skips. The last step lets
 * the speed buttons be clicked through it, and Space or 1 / 3 / 5 start the clock from there too.
 */
export function GuidedTour({
  state,
  step,
  touchOnly,
  narrow = false,
  lastSpeed,
  onStep,
  onSkip,
  onStart,
  onClosed,
}: GuidedTourProps) {
  const { t, money } = useT();
  const steps = tourSteps(touchOnly);
  const at = Math.min(Math.max(step, 0), steps.length - 1);
  const current = steps[at];
  const last = at === steps.length - 1;
  const targets = (narrow && current.narrowTargets) || current.targets;
  const back = () => {
    if (at > 0) onStep(at - 1);
  };
  const forward = () => (last ? onStart(lastSpeed) : onStep(at + 1));

  // Next (or Start) takes focus as the tour opens, ahead of Skip tutorial, which comes first in the row; and again
  // whenever focus has fallen out of the bubble (Back is gone on step 1), so Enter always has somewhere to go.
  const primaryRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    primaryRef.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const button = primaryRef.current;
    const inside = button?.closest('[role="dialog"]')?.contains(document.activeElement);
    if (button && !inside) button.focus({ preventScroll: true });
  }, [at]);

  // The arrows, which aren't game keys: → is Next (Start on the last step), ← is Back.
  const arrows = useRef({ back, forward });
  useEffect(() => {
    arrows.current = { back, forward };
  });
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      if (e.key === 'ArrowRight') arrows.current.forward();
      else arrows.current.back();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // Enter on a focused button is left to the button, so it goes on once.
  const play = (v: PlaySpeed) => () => onStart(v);
  const keys: HotkeyMap = last
    ? { enter: forward, space: play(lastSpeed), '1': play(1), '3': play(3), '5': play(5) }
    : { enter: forward };
  const textKey = (touchOnly && current.touchTextKey) || current.textKey;
  const text = t(textKey, {
    n: state.agents.length,
    cost: money(B.hiring.jobAdCost),
    candidates: B.hiring.candidatesPerRoll,
  });
  const label = t('guide.step', { n: at + 1, total: steps.length });

  return (
    <GuideBubble
      targets={targets}
      label={label}
      onEscape={onSkip}
      keys={keys}
      passThrough={last}
      onClosed={onClosed}
      actions={
        <>
          <button type="button" className="guide-skip" onClick={onSkip}>
            {t('guide.skip')}
          </button>
          {at > 0 && (
            <button type="button" className="btn btn-soft" onClick={back}>
              {t('guide.back')}
            </button>
          )}
          <button ref={primaryRef} type="button" className="btn" onClick={forward}>
            {t(last ? 'guide.start' : 'guide.next')}
          </button>
        </>
      }
    >
      <div className="guide-head">
        <span className="guide-step" aria-hidden="true">
          {label}
        </span>
      </div>
      <p>{withKeycaps(text)}</p>
    </GuideBubble>
  );
}
