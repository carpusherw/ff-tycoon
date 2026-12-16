import { render } from '@testing-library/react';
import { EVENT_IDS } from '../../rules/marketEvents';
import { EventPicture } from './EventPicture';

describe('EventPicture', () => {
  it('every event has a picture, without text or a fixed color', () => {
    for (const event of EVENT_IDS) {
      const { container, unmount } = render(<EventPicture event={event} />);
      const svg = container.querySelector('svg');
      expect(svg, event).not.toBeNull();
      expect(svg?.getAttribute('viewBox'), event).toBe('0 0 420 140');
      expect(svg?.getAttribute('aria-hidden'), event).toBe('true');
      expect(svg?.childElementCount, event).toBeGreaterThan(0);
      expect(container.querySelector('text'), event).toBeNull();
      expect(container.innerHTML, event).not.toMatch(/#|rgb\(/);
      unmount();
    }
  });
});
