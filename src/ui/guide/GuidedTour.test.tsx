import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import type { Speed } from '../../app/clock';
import type { Lang } from '../../i18n';
import { I18nProvider } from '../../i18n/I18nProvider';
import { createGame } from '../../rules/newGame';
import { GuidedTour } from './GuidedTour';
import { TOUR_STEPS, tourSteps } from './tour';

const state = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', tutorial: true });

function tour({
  step,
  touchOnly = false,
  lastSpeed = 1,
  lang = 'en',
  strict = false,
}: {
  step: number;
  touchOnly?: boolean;
  lastSpeed?: Exclude<Speed, 0>;
  lang?: Lang;
  strict?: boolean;
}) {
  const onStep = vi.fn();
  const onSkip = vi.fn();
  const onStart = vi.fn();
  render(
    <I18nProvider lang={lang}>
      <GuidedTour
        state={state}
        step={step}
        touchOnly={touchOnly}
        lastSpeed={lastSpeed}
        onStep={onStep}
        onSkip={onSkip}
        onStart={onStart}
      />
    </I18nProvider>,
    { wrapper: strict ? StrictMode : undefined },
  );
  return { onStep, onSkip, onStart, bubble: screen.getByRole('dialog') };
}

describe('tourSteps', () => {
  it('has six steps, the map first and the clock last; a touch-only device skips the shortcuts', () => {
    expect(TOUR_STEPS.map((s) => s.id)).toEqual(['map', 'departments', 'owner', 'hire', 'shortcuts', 'clock']);
    expect(tourSteps(false)).toBe(TOUR_STEPS);
    expect(tourSteps(true).map((s) => s.id)).toEqual(['map', 'departments', 'owner', 'hire', 'clock']);
  });
});

describe('GuidedTour', () => {
  it("fills in the agents, the job ad's price and the candidates, and shows keys as keycaps", () => {
    const { bubble } = tour({ step: 3 });
    expect(bubble).toHaveAccessibleName('Step 4 of 6');
    expect(bubble).toHaveTextContent(
      "When a department can't keep up, hire. A job ad costs $800 and brings 3 candidates.",
    );

    cleanup();
    const owner = tour({ step: 2 }).bubble;
    expect([...owner.querySelectorAll('kbd')].map((k) => k.textContent)).toEqual(['S', 'O', 'A']);
    expect(owner).not.toHaveTextContent('[S]');
  });

  it('reads in Chinese, the step count too', () => {
    const { bubble } = tour({ step: 0, lang: 'zh-Hant' });
    expect(bubble).toHaveAccessibleName('第 1 步，共 6 步');
    expect(bubble).toHaveTextContent(
      '這是你的版圖。藍色圖釘是你一開始就有的 2 家國外代理，所以你現在就能處理往返他們國家的貨。',
    );
    expect(within(bubble).getByRole('button', { name: '下一步' })).toBeInTheDocument();
    expect(within(bubble).getByRole('button', { name: '跳過教學' })).toBeInTheDocument();
  });

  it('Next has focus as the tour opens, ahead of Skip tutorial, also when effects run twice (development)', () => {
    const { bubble } = tour({ step: 0, strict: true });
    expect(document.activeElement).toBe(within(bubble).getByRole('button', { name: 'Next' }));
  });

  it('Back, Next and Skip tutorial report the step to show, or the skip', () => {
    const { onStep, onSkip, bubble } = tour({ step: 2 });
    fireEvent.click(within(bubble).getByRole('button', { name: 'Back' }));
    expect(onStep).toHaveBeenLastCalledWith(1);
    fireEvent.click(within(bubble).getByRole('button', { name: 'Next' }));
    expect(onStep).toHaveBeenLastCalledWith(3);
    fireEvent.click(within(bubble).getByRole('button', { name: 'Skip tutorial' }));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it('on the last step Start, Enter and Space play at the last speed, and 1, 3 and 5 at theirs', () => {
    const { onStart, onStep, bubble } = tour({ step: 5, lastSpeed: 3 });
    expect(screen.getByText('Step 6 of 6')).toBeInTheDocument();
    fireEvent.click(within(bubble).getByRole('button', { name: 'Start' }));
    expect(onStart).toHaveBeenLastCalledWith(3);
    fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' });
    expect(onStart).toHaveBeenLastCalledWith(3);
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    expect(onStart).toHaveBeenLastCalledWith(3);
    for (const v of [1, 3, 5] as const) {
      fireEvent.keyDown(document.body, { key: String(v), code: `Digit${v}` });
      expect(onStart).toHaveBeenLastCalledWith(v);
    }
    expect(onStep).not.toHaveBeenCalled();
  });

  it('before the last step Space and the speed keys do nothing', () => {
    const { onStart, onStep } = tour({ step: 1 });
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    fireEvent.keyDown(document.body, { key: '3', code: 'Digit3' });
    expect(onStart).not.toHaveBeenCalled();
    expect(onStep).not.toHaveBeenCalled();
  });

  it('a touch-only device reads tap wording, with no keycaps', () => {
    const { bubble } = tour({ step: 4, touchOnly: true });
    expect(bubble).toHaveAccessibleName('Step 5 of 5');
    expect(bubble).toHaveTextContent('The clock is paused. Tap 1× to start.');
    expect(bubble.querySelector('kbd')).toBeNull();
  });
});
