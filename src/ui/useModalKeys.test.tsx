import { fireEvent, render } from '@testing-library/react';
import { useRef } from 'react';
import { useModalKeys } from './useModalKeys';

function Modal({ onEscape }: { onEscape: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useModalKeys(true, ref, onEscape);
  return (
    <div ref={ref} role="dialog">
      <button type="button">OK</button>
    </div>
  );
}

describe('useModalKeys', () => {
  it('Esc calls onEscape, unless something else already handled that Esc', () => {
    const onEscape = vi.fn();
    render(<Modal onEscape={onEscape} />);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onEscape).toHaveBeenCalledTimes(1);

    // A popover that closed on this Esc (and so let this dialog through) has marked it handled.
    const handled = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    handled.preventDefault();
    document.body.dispatchEvent(handled);
    expect(onEscape).toHaveBeenCalledTimes(1);
  });
});
