/** A box in window coordinates. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The part of the window where `el` can show: the window, cut down by every ancestor that clips its overflow on
 * that side. The game's screen is one: on a window wider than the screen it sits in the middle and clips at its own
 * edges, not the window's.
 */
export function visibleBox(el: Element): Box {
  const box: Box = { left: 0, top: 0, right: document.documentElement.clientWidth, bottom: window.innerHeight };
  for (let a = el.parentElement; a; a = a.parentElement) {
    const style = getComputedStyle(a);
    const clipsX = style.overflowX !== '' && style.overflowX !== 'visible';
    const clipsY = style.overflowY !== '' && style.overflowY !== 'visible';
    if (!clipsX && !clipsY) continue;
    const r = a.getBoundingClientRect();
    if (clipsX) [box.left, box.right] = [Math.max(box.left, r.left), Math.min(box.right, r.right)];
    if (clipsY) [box.top, box.bottom] = [Math.max(box.top, r.top), Math.min(box.bottom, r.bottom)];
  }
  return box;
}
