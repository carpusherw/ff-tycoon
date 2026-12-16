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

  it("the accident's second headline, boxes lost in heavy seas, has a picture of its own; the first keeps the fire", () => {
    const drawn = (props: Parameters<typeof EventPicture>[0]) => {
      const { container, unmount } = render(<EventPicture {...props} />);
      const html = container.innerHTML;
      unmount();
      return html;
    };
    const fire = drawn({ event: 'accident' });
    expect(drawn({ event: 'accident', head: 'ev.accident.head' })).toBe(fire);
    const overboard = drawn({ event: 'accident', head: 'ev.accident.head2' });
    expect(overboard).not.toBe(fire);
    expect(overboard).toMatch(/viewBox="0 0 420 140"/);
    expect(overboard).not.toMatch(/<text|#|rgb\(/);
    for (const event of EVENT_IDS) expect(drawn({ event }), event).not.toBe(overboard);
    // Another event's headline changes nothing.
    expect(drawn({ event: 'duck', head: 'ev.accident.head2' })).toBe(drawn({ event: 'duck' }));
  });
});
