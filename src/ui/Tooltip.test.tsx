import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { focusVisibleLikeChromium } from './focusVisibleLikeChromium';
import { Tooltip, TOOLTIP_DELAY_MS } from './Tooltip';

const tipOf = (button: HTMLElement) => {
  const id = button.getAttribute('aria-describedby');
  return id ? document.getElementById(id) : null;
};

describe('Tooltip', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows on hover after a short delay, linked from the button by aria-describedby', () => {
    vi.useFakeTimers();
    render(
      <Tooltip text="Pause" keys={['Space']}>
        <button type="button" aria-keyshortcuts="Space">
          ❚❚
        </button>
      </Tooltip>,
    );
    const button = screen.getByRole('button');
    expect(button).not.toHaveAttribute('title');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    fireEvent.pointerEnter(button.parentElement!, { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS - 50);
    });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(50);
    });
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent('Pause (Space)');
    expect(tip.querySelector('kbd')).toHaveTextContent(/^Space$/);
    expect(tipOf(button)).toBe(tip);
    expect(button).toHaveAttribute('aria-keyshortcuts', 'Space');

    fireEvent.pointerLeave(button.parentElement!, { pointerType: 'mouse' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('shows at once on keyboard focus and hides on blur', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Tooltip text="3×" keys={['3']}>
          <button type="button">3×</button>
        </Tooltip>
        <button type="button">next</button>
      </>,
    );
    await user.tab();
    expect(screen.getByRole('tooltip')).toHaveTextContent('3× (3)');
    expect(tipOf(screen.getByRole('button', { name: '3×' }))).toBe(screen.getByRole('tooltip'));
    await user.tab();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('focus moved by the page, not by Tab, does not show it', async () => {
    focusVisibleLikeChromium();
    const user = userEvent.setup();
    render(
      <>
        <Tooltip text="Hire" keys={['Shift', 'O']}>
          <button type="button">Hire</button>
        </Tooltip>
        <button type="button">other</button>
      </>,
    );
    const hire = screen.getByRole('button', { name: 'Hire' });
    // A dialog closed with Escape gives focus back to its opener.
    screen.getByRole('button', { name: 'other' }).focus();
    await user.keyboard('{Escape}');
    act(() => hire.focus());
    expect(document.activeElement).toBe(hire);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    // A Tab earlier doesn't count for a later focus the page makes.
    await user.tab();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    act(() => hire.focus());
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    // Shift+Tab is a Tab too.
    act(() => screen.getByRole('button', { name: 'other' }).focus());
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(hire);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Hire');
  });

  it('Escape dismisses it while the button keeps focus', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip text="Settings">
        <button type="button">gear</button>
      </Tooltip>,
    );
    await user.tab();
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('button'));
  });

  it('works on a disabled button: the wrapper takes the hover', () => {
    vi.useFakeTimers();
    render(
      <Tooltip text="Re-roll the candidates" keys={['R']}>
        <button type="button" disabled>
          Re-roll
        </button>
      </Tooltip>,
    );
    const button = screen.getByRole('button');
    fireEvent.pointerEnter(button.parentElement!, { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    });
    expect(screen.getByRole('tooltip').querySelector('kbd')).toHaveTextContent(/^R$/);
    expect(tipOf(button)).toBe(screen.getByRole('tooltip'));
  });

  it('keeps a button\'s own description and adds its own', () => {
    render(
      <>
        <span id="why">Not enough cash</span>
        <Tooltip text="Re-roll" keys={['R']}>
          <button type="button" aria-describedby="why">
            Re-roll
          </button>
        </Tooltip>
      </>,
    );
    const ids = screen.getByRole('button').getAttribute('aria-describedby')!.split(' ');
    expect(ids[0]).toBe('why');
    expect(document.getElementById(ids[1])).toHaveAttribute('role', 'tooltip');
  });

  it('shows keys as keycaps after the label, alternatives split by a slash, and a hint line below', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip text="Keyboard shortcuts" keys={['?', '/', 'Shift']} hint="Only you can switch departments.">
        <button type="button">keys</button>
      </Tooltip>,
    );
    await user.tab();
    const tip = screen.getByRole('tooltip');
    const caps = [...tip.querySelectorAll('kbd')];
    expect(caps.map((k) => k.textContent)).toEqual(['?', '/', '⇧']);
    // A key shown as a symbol keeps its name for screen readers.
    expect(caps[2]).toHaveAttribute('aria-label', 'Shift');
    expect(caps[0]).not.toHaveAttribute('aria-label');
    expect(tip.querySelector('.tooltip-label')).toHaveTextContent('Keyboard shortcuts (? / / / ⇧)');
    expect(tip.querySelector('.tooltip-hint')).toHaveTextContent('Only you can switch departments.');
  });

  it('a lazy tooltip is in the page, and describes, only while it shows; a plain one stays for screen readers', () => {
    vi.useFakeTimers();
    render(
      <>
        <Tooltip text="Has earned 2 of 5 stars" lazy>
          <span role="img" aria-label="Has earned 2 of 5 stars" tabIndex={0}>
            ★★
          </span>
        </Tooltip>
        <Tooltip text="Pause">
          <button type="button">❚❚</button>
        </Tooltip>
      </>,
    );
    const picture = screen.getByRole('img');
    expect(document.querySelectorAll('[role="tooltip"]')).toHaveLength(1);
    expect(picture).not.toHaveAttribute('aria-describedby');
    expect(screen.getByRole('button')).toHaveAccessibleDescription('Pause');

    fireEvent.pointerEnter(picture.parentElement!, { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    });
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent('Has earned 2 of 5 stars');
    expect(tipOf(picture)).toBe(tip);
    fireEvent.pointerLeave(picture.parentElement!, { pointerType: 'mouse' });
    expect(document.querySelectorAll('[role="tooltip"]')).toHaveLength(1);
    expect(picture).not.toHaveAttribute('aria-describedby');
  });

  it('no text means no tooltip', () => {
    vi.useFakeTimers();
    render(
      <Tooltip text={null}>
        <button type="button">Operations · $800</button>
      </Tooltip>,
    );
    fireEvent.pointerEnter(screen.getByRole('button').parentElement!, { pointerType: 'mouse' });
    act(() => {
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    });
    expect(screen.queryByRole('tooltip', { hidden: true })).not.toBeInTheDocument();
    expect(screen.getByRole('button')).not.toHaveAttribute('aria-describedby');
  });

  it('a tap does nothing on a button: the tap is its click', () => {
    render(
      <Tooltip text="Pause">
        <button type="button">❚❚</button>
      </Tooltip>,
    );
    const wrap = screen.getByRole('button').parentElement!;
    fireEvent.pointerDown(wrap, { pointerType: 'touch' });
    fireEvent.pointerUp(wrap, { pointerType: 'touch' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  describe('with tap on (for a picture, not a button)', () => {
    const picture = () => (
      <>
        <Tooltip text="Can earn 3 stars. With each star they work faster." tap>
          <span role="img" aria-label="Can earn 3 stars" />
        </Tooltip>
        <button type="button">elsewhere</button>
      </>
    );

    it('a tap shows it and it stays after the finger lifts; a second tap hides it', () => {
      render(picture());
      const img = screen.getByRole('img');
      const wrap = img.parentElement!;
      fireEvent.pointerDown(img, { pointerType: 'touch' });
      fireEvent.pointerUp(img, { pointerType: 'touch' });
      fireEvent.pointerLeave(wrap, { pointerType: 'touch' });
      expect(screen.getByRole('tooltip')).toHaveTextContent('Can earn 3 stars. With each star they work faster.');
      expect(tipOf(img)).toBe(screen.getByRole('tooltip'));
      fireEvent.pointerDown(img, { pointerType: 'touch' });
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    it('a tap anywhere else hides it, and so does Escape', () => {
      render(picture());
      const img = screen.getByRole('img');
      fireEvent.pointerDown(img, { pointerType: 'touch' });
      expect(screen.getByRole('tooltip')).toBeInTheDocument();
      fireEvent.pointerDown(screen.getByRole('button', { name: 'elsewhere' }), { pointerType: 'touch' });
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

      fireEvent.pointerDown(img, { pointerType: 'touch' });
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    it('a mouse still hovers it as for a button', () => {
      vi.useFakeTimers();
      render(picture());
      const wrap = screen.getByRole('img').parentElement!;
      fireEvent.pointerEnter(wrap, { pointerType: 'mouse' });
      act(() => {
        vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
      });
      expect(screen.getByRole('tooltip')).toBeInTheDocument();
      fireEvent.pointerLeave(wrap, { pointerType: 'mouse' });
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
  });
});
