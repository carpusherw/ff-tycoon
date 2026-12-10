import { onTestFinished, vi } from 'vitest';

/**
 * Test helper: makes `:focus-visible` follow Chromium's rule for the rest of the test. After a key press any focus
 * matches it, including one the page makes (a dialog giving focus back); after a pointer press it doesn't. jsdom
 * only matches it for Tab, so without this a test can't see what a browser does after Escape.
 */
export function focusVisibleLikeChromium() {
  let keyboard = false;
  const onKey = () => {
    keyboard = true;
  };
  const onPointer = () => {
    keyboard = false;
  };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onPointer, true);
  const matches = Element.prototype.matches;
  const spy = vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
    return selector === ':focus-visible' ? keyboard && this === document.activeElement : matches.call(this, selector);
  });
  onTestFinished(() => {
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onPointer, true);
    spy.mockRestore();
  });
}
