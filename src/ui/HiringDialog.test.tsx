import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { getStorage, loadGame, saveGame } from '../app/persistence';
import { createGameStore, type GameStore } from '../app/store';
import { I18nProvider } from '../i18n/I18nProvider';
import { nextDayEffects, salaryOf } from '../rules/effects';
import { endTour, revealPart } from '../rules/guidance';
import { createGame } from '../rules/newGame';
import { hireCandidate, startHiring } from '../rules/staff';
import type { DeptKey } from '../rules/types';
import { setPolicy } from '../rules/upgrades';
import { HiringDialog } from './HiringDialog';

function storeHiring(dept: DeptKey, cash?: number): GameStore {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  startHiring(s, nextDayEffects(s), 'o1', dept);
  if (cash !== undefined) s.cash = cash;
  return createGameStore(s);
}

function mount(store: GameStore) {
  return render(
    <I18nProvider lang="en">
      <HiringDialog store={store} />
    </I18nProvider>,
  );
}

/** The candidate slots, in roll order (the upgrade rows under them are list items too). */
const candSlots = () => [...screen.getByRole('dialog').querySelectorAll<HTMLElement>('.cands > li')];

describe('HiringDialog', () => {
  it('the hiring dialog offers the recruiter and job board, and a recruiter roll shows four slots with key 4', () => {
    const store = storeHiring('ops');
    mount(store);
    const dialog = screen.getByRole('dialog', { name: 'Hiring · Operations' });
    const row = (name: string) => within(dialog).getByText(name).closest('li')!;
    expect(candSlots()).toHaveLength(3);
    expect(row('Recruiter partnership')).toHaveTextContent('4 candidates per job ad instead of 3');
    expect(row('Recruiter partnership')).toHaveTextContent('+ $300 / mo');
    expect(row('Job board account')).toHaveTextContent('Re-rolls $200 instead of $400');
    expect(row('Job board account')).toHaveTextContent('$1,500');

    const cash = store.getState().cash;
    fireEvent.click(within(row('Recruiter partnership')).getByRole('button', { name: 'Buy' }));
    expect(row('Recruiter partnership')).toHaveTextContent('Bought ✓');
    fireEvent.click(within(row('Job board account')).getByRole('button', { name: 'Buy' }));
    expect(row('Job board account')).toHaveTextContent('Bought ✓');
    expect(store.getState().cash).toBe(cash - 1500);
    expect(store.getState().upgrades.map((u) => [u.upgradeId, u.officeId])).toEqual([
      ['recruiter', null],
      ['jobBoard', null],
    ]);

    // The open roll keeps its three; the next roll has four, and costs the job board's price.
    expect(candSlots()).toHaveLength(3);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Re-roll · $200' }));
    expect(store.getState().cash).toBe(cash - 1500 - 200);
    expect(store.getState().hiring!.rollSize).toBe(4);
    expect(candSlots()).toHaveLength(4);
    expect(dialog).toHaveTextContent('4 people answered your job ad!');
    const fourth = store.getState().hiring!.candidates[3];
    const hire4 = within(candSlots()[3]).getByRole('button', { name: 'Hire' });
    expect(hire4).toHaveAttribute('aria-keyshortcuts', '4');
    fireEvent.keyDown(document.body, { key: '4', code: 'Digit4' });
    expect(store.getState().employees.at(-1)!.name).toBe(fourth.name);
    expect(candSlots()).toHaveLength(4);
  });

  it('before department upgrades appear a roll has three slots and no offers row', () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', tutorial: true });
    endTour(s);
    s.day = 30;
    startHiring(s, nextDayEffects(s), 'o1', 'ops');
    const store = createGameStore(s);
    const { unmount } = mount(store);
    const dialog = screen.getByRole('dialog', { name: 'Hiring · Operations' });
    expect(candSlots()).toHaveLength(3);
    expect(within(dialog).queryByRole('heading', { name: 'Upgrades' })).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Recruiter partnership')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Job board account')).not.toBeInTheDocument();
    unmount();

    // On the day they appear, the offers come with them.
    act(() => store.update((d) => revealPart(d, 'deptUpgrades', { note: true })));
    mount(store);
    expect(within(screen.getByRole('dialog', { name: 'Hiring · Operations' })).getByText('Recruiter partnership')).toBeInTheDocument();
  });

  it('a short re-roll shows the job board price it would charge', () => {
    const store = storeHiring('sales');
    store.update((s) => {
      s.upgrades.push({ upgradeId: 'jobBoard', officeId: null, level: 1, startDay: 0, endDay: null });
      s.cash = 199;
    });
    mount(store);
    expect(screen.getByRole('button', { name: /Re-roll · \$200/ })).toBeDisabled();
    act(() => store.update((s) => void (s.cash = 200)));
    expect(screen.getByRole('button', { name: /Re-roll · \$200/ })).toBeEnabled();
  });

  it('re-roll disabled with a reason when cash is short', () => {
    mount(storeHiring('sales', 100));
    const dialog = screen.getByRole('dialog', { name: 'Hiring · Sales' });
    expect(within(dialog).getByRole('button', { name: /Re-roll · \$400/ })).toBeDisabled();
    expect(within(dialog).getByText("You can't afford that.")).toBeInTheDocument();
  });

  it('re-roll replaces the candidates and charges the cost', () => {
    const store = storeHiring('sales');
    const before = store.getState();
    mount(store);
    fireEvent.click(screen.getByRole('button', { name: /Re-roll/ }));

    const after = store.getState();
    expect(after.cash).toBe(before.cash - 400);
    expect(after.hiring?.candidates.map((c) => c.candidateId)).not.toEqual(
      before.hiring?.candidates.map((c) => c.candidateId),
    );
  });

  it('hire adds the employee, and hiring all three keeps the dialog open for a re-roll', () => {
    const store = storeHiring('ops');
    const first = store.getState().hiring!.candidates[0];
    mount(store);
    expect(screen.getAllByRole('button', { name: 'Hire' })).toHaveLength(3);

    fireEvent.click(screen.getAllByRole('button', { name: 'Hire' })[0]);
    const s = store.getState();
    expect(s.employees).toHaveLength(2);
    expect(s.employees[1]).toMatchObject({ name: first.name, dept: 'ops', salary: first.salary });
    expect(s.hiring?.candidates).toHaveLength(2);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Hire' })).toHaveLength(2);

    fireEvent.click(screen.getAllByRole('button', { name: 'Hire' })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Hire' })[0]);
    expect(store.getState().employees).toHaveLength(4);
    const dialog = screen.getByRole('dialog');
    expect(store.getState().hiring?.candidates).toEqual([]);
    expect(within(dialog).queryAllByRole('button', { name: 'Hire' })).toHaveLength(0);
    expect(within(dialog).getAllByText(/^Hired ✓/)).toHaveLength(3);
    const reroll = within(dialog).getByRole('button', { name: /^Re-roll/ });
    expect(reroll).toBeEnabled();
    // The Hire button just pressed is gone and none is left, so focus waits on Re-roll.
    expect(document.activeElement).toBe(reroll);

    fireEvent.click(reroll);
    expect(store.getState().hiring?.candidates).toHaveLength(3);
    expect(within(dialog).getAllByRole('button', { name: 'Hire' })).toHaveLength(3);
    expect(within(dialog).queryByText(/^Hired ✓/)).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(store.getState().hiring).toBeNull();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it("hiring all three with no cash left for a re-roll keeps focus inside the dialog, on Close", () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    s.cash = 800; // exactly the job ad: nothing left for a re-roll
    startHiring(s, nextDayEffects(s), 'o1', 'ops');
    const store = createGameStore(s);
    mount(store);
    const dialog = screen.getByRole('dialog');
    for (let i = 0; i < 3; i++) fireEvent.click(within(dialog).getAllByRole('button', { name: 'Hire' })[0]);
    expect(store.getState().hiring?.candidates).toEqual([]);
    expect(within(dialog).getByRole('button', { name: /^Re-roll/ })).toBeDisabled();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close' }));
  });

  it('an all-hired session says so (also after a reload) instead of counting zero people', () => {
    const store = storeHiring('sales');
    for (const c of [...store.getState().hiring!.candidates]) store.update((s) => hireCandidate(s, c.candidateId));
    mount(store);
    expect(within(screen.getByRole('dialog')).getByRole('status')).toHaveTextContent(
      'Everyone here is hired. Re-roll for new candidates, or close.',
    );
  });

  it('after a hire it confirms the name, keeps focus inside, and Re-roll still works', () => {
    const store = storeHiring('sales');
    const first = store.getState().hiring!.candidates[0];
    mount(store);
    const dialog = screen.getByRole('dialog');
    fireEvent.click(screen.getAllByRole('button', { name: 'Hire' })[0]);
    expect(within(dialog).getByRole('status')).toHaveTextContent(`Hired ${first.name}!`);
    expect(document.activeElement).toBe(screen.getAllByRole('button', { name: 'Hire' })[0]);

    const cash = store.getState().cash;
    fireEvent.click(screen.getByRole('button', { name: /Re-roll/ }));
    expect(store.getState().cash).toBe(cash - 400);
    expect(screen.getAllByRole('button', { name: 'Hire' })).toHaveLength(3);
    expect(within(dialog).getByRole('status')).toHaveTextContent('3 people answered your job ad!');
  });

  it('sales candidates show win rate, ops candidates don\'t', () => {
    const sales = mount(storeHiring('sales'));
    expect(screen.getAllByText('Win rate')).toHaveLength(3);
    expect(screen.getAllByText('Speed')).toHaveLength(3);
    sales.unmount();

    mount(storeHiring('ops'));
    expect(screen.queryByText('Win rate')).not.toBeInTheDocument();
    expect(screen.getAllByText('Capacity')).toHaveLength(3);
  });

  it('shows each salary and a cash-flow preview for the candidate in focus', () => {
    const store = storeHiring('sales');
    const [a, b] = store.getState().hiring!.candidates;
    mount(store);
    const money = (n: number) => `$${n.toLocaleString('en-US')}`;
    expect(screen.getByText(`Hiring ${a.name}: −${money(a.salary)} / mo`)).toBeInTheDocument();

    fireEvent.focus(screen.getAllByRole('button', { name: 'Hire' })[1]);
    expect(screen.getByText(`Hiring ${b.name}: −${money(b.salary)} / mo`)).toBeInTheDocument();
    expect(screen.getAllByText(`${money(b.salary)} / mo`).length).toBeGreaterThanOrEqual(1);
  });

  it("with Overtime on, a $3,200 candidate's card and preview both read $3,520, what payroll charges", () => {
    const store = storeHiring('ops');
    store.update((s) => {
      expect(setPolicy(s, 'overtime', true)).toEqual({ ok: true });
      s.hiring!.candidates[0].salary = 3200;
    });
    const a = store.getState().hiring!.candidates[0];
    mount(store);
    expect(screen.getByText(`Hiring ${a.name}: −$3,520 / mo`)).toBeInTheDocument();
    // The candidate's own card says the same.
    expect(candSlots()[0].querySelector('.salary')).toHaveTextContent('$3,520 / mo');
    // So does every other card: each reads its base salary through Overtime.
    const rest = store.getState().hiring!.candidates.slice(1);
    rest.forEach((c, i) => {
      expect(candSlots()[i + 1].querySelector('.salary')).toHaveTextContent(
        `$${Math.round(c.salary * 1.1).toLocaleString('en-US')} / mo`,
      );
    });

    // Payroll for the hire, with Overtime on all month, charges the same.
    const s = structuredClone(store.getState());
    expect(hireCandidate(s, a.candidateId)).toEqual({ ok: true });
    expect(salaryOf(nextDayEffects(s), s.employees.at(-1)!)).toBe(3520);
  });

  it('Tab wraps around inside the dialog, and Escape closes it wherever focus is', () => {
    const store = storeHiring('sales');
    mount(store);
    const dialog = screen.getByRole('dialog');
    const close = within(dialog).getByRole('button', { name: 'Close' });
    // The last stop is the job board's Buy, under the candidates.
    const last = within(dialog).getAllByRole('button', { name: 'Buy' }).at(-1)!;

    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);

    // Focus can still end up on the page body (a click on the backdrop); Tab brings it back in.
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: 'Tab' });
    expect(document.activeElement).toBe(close);

    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(store.getState().hiring).toBeNull();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('a hired candidate leaves a placeholder in its slot, so the others keep their places', () => {
    const store = storeHiring('ops');
    const [a, b, c] = store.getState().hiring!.candidates;
    mount(store);
    const slots = () => candSlots();
    const cardName = (li: HTMLElement) => within(li).queryByRole('heading')?.textContent;

    fireEvent.click(within(slots()[0]).getByRole('button', { name: 'Hire' }));
    expect(slots()).toHaveLength(3);
    expect(slots()[0]).toHaveTextContent(`Hired ✓ ${a.name}`);
    expect(within(slots()[0]).queryByRole('button')).not.toBeInTheDocument();
    expect(slots().map(cardName)).toEqual([undefined, b.name, c.name]);

    // Keys go by slot: 1 is the hired slot now and does nothing; 3 hires the third candidate.
    const hiredSoFar = store.getState().employees.length;
    fireEvent.keyDown(document.body, { key: '1', code: 'Digit1' });
    expect(store.getState().employees).toHaveLength(hiredSoFar);
    fireEvent.keyDown(document.body, { key: '3', code: 'Digit3' });
    expect(store.getState().employees.at(-1)?.name).toBe(c.name);
    expect(slots().map(cardName)).toEqual([undefined, b.name, undefined]);
    expect(slots()[2]).toHaveTextContent(`Hired ✓ ${c.name}`);
    expect(within(slots()[1]).getByRole('button', { name: 'Hire' })).toHaveAttribute('aria-keyshortcuts', '2');
  });

  it('a partly hired session keeps its slots across a save and reload', () => {
    const first = storeHiring('sales');
    const [a, b, c] = first.getState().hiring!.candidates;
    const view = mount(first);
    fireEvent.keyDown(document.body, { key: '2', code: 'Digit2' });
    expect(first.getState().employees.at(-1)?.name).toBe(b.name);
    expect(saveGame(getStorage(), first.getState())).toBe(true);
    view.unmount();

    const loaded = loadGame(getStorage());
    expect(loaded).not.toBeNull();
    const store = createGameStore(loaded!);
    mount(store);
    const slots = () => candSlots();
    const cardName = (li: HTMLElement) => within(li).queryByRole('heading')?.textContent;
    expect(slots().map(cardName)).toEqual([a.name, undefined, c.name]);
    expect(slots()[1]).toHaveTextContent(`Hired ✓ ${b.name}`);

    const staff = store.getState().employees.length;
    fireEvent.keyDown(document.body, { key: '2', code: 'Digit2' });
    expect(store.getState().employees).toHaveLength(staff);
    fireEvent.keyDown(document.body, { key: '3', code: 'Digit3' });
    expect(store.getState().employees.at(-1)?.name).toBe(c.name);
    fireEvent.keyDown(document.body, { key: '1', code: 'Digit1' });
    expect(store.getState().employees.at(-1)?.name).toBe(a.name);
    // All three are hired: the dialog stays open, every slot a placeholder.
    expect(store.getState().hiring?.candidates).toEqual([]);
    expect(slots().map(cardName)).toEqual([undefined, undefined, undefined]);
    expect(saveGame(getStorage(), store.getState())).toBe(true);
    expect(loadGame(getStorage())?.hiring).toEqual(store.getState().hiring);
    localStorage.clear();
  });

  it('re-roll fills every slot with a fresh roll', () => {
    const store = storeHiring('sales');
    mount(store);
    fireEvent.click(screen.getAllByRole('button', { name: 'Hire' })[0]);
    fireEvent.click(screen.getByRole('button', { name: /Re-roll/ }));
    const names = store.getState().hiring!.candidates.map((c) => c.name);
    const slots = candSlots();
    expect(slots.map((li) => within(li).getByRole('heading').textContent)).toEqual(names);
    expect(screen.queryByText(/Hired ✓/)).not.toBeInTheDocument();
  });

  it('Close ends the session without a refund', () => {
    const store = storeHiring('accounting');
    const cash = store.getState().cash;
    mount(store);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(store.getState().hiring).toBeNull();
    expect(store.getState().cash).toBe(cash);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  describe("names in the office's own writing", () => {
    /** A sales roll in a new office of `regionId`, its candidates given these names in this order. */
    function storeAbroad(regionId: string, portId: string, names: string[]): GameStore {
      const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
      s.offices.push({ id: 'o9', portId, regionId, rent: 0 });
      startHiring(s, nextDayEffects(s), 'o9', 'sales');
      s.hiring!.candidates.forEach((c, i) => (c.name = names[i]));
      return createGameStore(s);
    }

    it('an Arabic name stands isolated in its own language, and the line under it keeps the money on its side', () => {
      const store = storeAbroad('AE', 'DXB', ['محمد', 'فاطمة', 'عائشة']);
      mount(store);
      const card = candSlots()[0];
      const name = within(card).getByRole('heading', { level: 3 }).querySelector('bdi')!;
      expect(name).toHaveTextContent('محمد');
      expect(name).toHaveAttribute('lang', 'ar');
      expect(card.querySelector('.cand-avatar')!.textContent).toBe('م');
      expect(card.querySelector('.cand-avatar')).toHaveAttribute('lang', 'ar');
      const s = store.getState();
      const pay = salaryOf(nextDayEffects(s), { salary: s.hiring!.candidates[0].salary, officeId: 'o9', dept: 'sales', isOwner: false });
      expect(screen.getByRole('dialog').querySelector('.hire-preview')!.textContent).toBe(
        `Hiring \u2068محمد\u2069: −$${pay.toLocaleString('en-US')} / mo`,
      );

      fireEvent.click(within(card).getByRole('button', { name: 'Hire' }));
      expect(screen.getByRole('status').textContent).toBe('Hired \u2068محمد\u2069!');
      expect(candSlots()[0].querySelector('.cand-hired')!.textContent).toBe('مHired ✓ \u2068محمد\u2069');
    });

    it("a Thai name's avatar letter is a whole character", () => {
      mount(storeAbroad('TH', 'LCH', ['ปิยะนุช', 'เพ็ญศรี', 'สมชาย']));
      const avatars = candSlots().map((li) => li.querySelector('.cand-avatar')!);
      expect(avatars.map((a) => a.textContent)).toEqual(['ปิ', 'พ็', 'ส']);
      for (const a of avatars) expect(a).toHaveAttribute('lang', 'th');
    });

    it('a Taipei roll is in traditional Chinese, set as such whatever the game language', () => {
      const store = storeHiring('ops');
      for (const c of store.getState().hiring!.candidates) expect(c.name).toMatch(/^\p{Script=Han}+$/u);
      mount(store);
      for (const li of candSlots()) expect(li.querySelector('h3 bdi')).toHaveAttribute('lang', 'zh-Hant');
    });

    it('a Japanese office sets its names in Japanese', () => {
      mount(storeAbroad('JP', 'TYO', ['美咲', '翔太', 'さくら']));
      expect(candSlots().map((li) => li.querySelector('h3 bdi')!.getAttribute('lang'))).toEqual(['ja', 'ja', 'ja']);
    });
  });

  describe('Potential', () => {
    /** A roll whose candidates can earn these many stars, in slot order. */
    function storeWithPotential(dept: DeptKey, potentials: number[]): GameStore {
      const store = storeHiring(dept);
      store.update((s) => {
        s.hiring!.candidates.forEach((c, i) => {
          c.potential = potentials[i];
        });
      });
      return store;
    }
    const rowLabels = (li: HTMLElement) => [...li.querySelectorAll('.stats dt')].map((dt) => dt.textContent);
    const starsOf = (li: HTMLElement) => within(li).getByRole('img');
    /** Taps a candidate's stars, as a finger would, and returns the tooltip it opened. */
    const tap = (li: HTMLElement) => {
      const stars = starsOf(li);
      fireEvent.pointerDown(stars, { pointerType: 'touch' });
      fireEvent.pointerUp(stars, { pointerType: 'touch' });
      return screen.getByRole('tooltip');
    };

    it('each open candidate has a Potential row under capacity, the stars drawn with no number', () => {
      mount(storeWithPotential('ops', [3, 1, 5]));
      const slots = candSlots();
      for (const li of slots) expect(rowLabels(li)).toEqual(['Speed', 'Capacity', 'Potential']);
      expect(slots.map((li) => starsOf(li).getAttribute('aria-label'))).toEqual([
        'Can earn 3 stars',
        'Can earn 1 star',
        'Can earn 5 stars',
      ]);
      // Five places each, the potential in gold.
      expect(slots.map((li) => starsOf(li).querySelectorAll('.is-on').length)).toEqual([3, 1, 5]);
      for (const li of slots) {
        expect(starsOf(li).querySelectorAll('svg')).toHaveLength(5);
        // The row writes nothing next to the stars.
        expect(starsOf(li).closest('dd')).toHaveTextContent(/^$/);
      }
    });

    it("a Sales candidate's Potential row sits under win rate", () => {
      mount(storeWithPotential('sales', [2, 2, 2]));
      for (const li of candSlots()) expect(rowLabels(li)).toEqual(['Speed', 'Capacity', 'Win rate', 'Potential']);
    });

    it('a tap on the stars says in words what they mean, with the one-star wording at 1', () => {
      mount(storeWithPotential('ops', [3, 1, 5]));
      const [a, b, c] = candSlots();
      expect(tap(a)).toHaveTextContent(
        /^Can earn 3 stars\. With each star they work faster and can hold more tasks\.$/,
      );
      expect(tap(b)).toHaveTextContent(/^Can earn 1 star\. With it they work faster and can hold more tasks\.$/);
      expect(screen.getAllByRole('tooltip')).toHaveLength(1);
      expect(tap(c)).toHaveTextContent(/^Can earn 5 stars\. With each star/);
      // Each star image is described by its own tooltip.
      expect(starsOf(c).getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id);
    });

    it("a Sales candidate's adds that they win more quotes", () => {
      mount(storeWithPotential('sales', [4, 1, 2]));
      const [a, b] = candSlots();
      expect(tap(a)).toHaveTextContent(
        /^Can earn 4 stars\. With each star they work faster, can hold more tasks and win more quotes\.$/,
      );
      expect(tap(b)).toHaveTextContent(
        /^Can earn 1 star\. With it they work faster, can hold more tasks and win more quotes\.$/,
      );
    });

    it('no figure but the star count is ever in the words, in any language', () => {
      for (const lang of ['en', 'zh-Hant', 'zh-Hans'] as const) {
        for (const dept of ['ops', 'sales'] as const) {
          const potentials = [1, 3, 5];
          const { unmount } = render(
            <I18nProvider lang={lang}>
              <HiringDialog store={storeWithPotential(dept, potentials)} />
            </I18nProvider>,
          );
          candSlots().forEach((li, i) => {
            const words = tap(li).textContent!;
            expect(words, words).toContain(String(potentials[i]));
            expect(words.replace(String(potentials[i]), ''), words).not.toMatch(/\d/);
          });
          unmount();
        }
      }
    });

    it('reads in Traditional Chinese', () => {
      render(
        <I18nProvider lang="zh-Hant">
          <HiringDialog store={storeWithPotential('sales', [3, 1, 2])} />
        </I18nProvider>,
      );
      const [a, b] = candSlots();
      expect(rowLabels(a).at(-1)).toBe('潛力');
      expect(starsOf(a)).toHaveAccessibleName('最多能升到 3 星');
      expect(tap(a)).toHaveTextContent('最多能升到 3 星。每升一星，做事更快、能接更多任務，報價也更容易成交。');
      expect(tap(b)).toHaveTextContent('最多能升到 1 星。升星後做事更快、能接更多任務，報價也更容易成交。');
    });

    it('the stars add no Tab stop and the number keys still hire', () => {
      const store = storeWithPotential('ops', [3, 1, 5]);
      mount(store);
      const dialog = screen.getByRole('dialog');
      for (const li of candSlots()) {
        expect(starsOf(li)).not.toHaveAttribute('tabindex');
        expect(starsOf(li).closest('[tabindex]')).toBe(dialog);
      }
      const second = store.getState().hiring!.candidates[1];
      fireEvent.keyDown(document.body, { key: '2', code: 'Digit2' });
      expect(store.getState().employees.at(-1)!.name).toBe(second.name);
    });

    it("a hired slot's hidden card keeps the Potential row, so the slot keeps its size", () => {
      const store = storeWithPotential('ops', [3, 1, 5]);
      mount(store);
      fireEvent.click(within(candSlots()[0]).getByRole('button', { name: 'Hire' }));
      const ghost = candSlots()[0].querySelector('.cand-ghost')!;
      expect(ghost).toHaveAttribute('aria-hidden', 'true');
      expect([...ghost.querySelectorAll('.stats dt')].map((dt) => dt.textContent)).toEqual([
        'Speed',
        'Capacity',
        'Potential',
      ]);
      expect(ghost.querySelectorAll('.stars .is-on')).toHaveLength(3);
    });
  });

  it("each stat row is its label, then the dots (or the stars) and the value, which the card lines up in columns", () => {
    mount(storeHiring('sales'));
    for (const slot of candSlots()) {
      const rows = [...slot.querySelectorAll('dl.stats > .stat')];
      expect(rows).toHaveLength(4);
      for (const row of rows) {
        expect([...row.children].map((c) => c.tagName)).toEqual(['DT', 'DD']);
        const dd = row.querySelector('dd')!;
        if (row.matches('.stat-potential')) {
          // The stars only, no value.
          expect(dd.querySelector('.stars')).not.toBeNull();
          expect(dd.querySelector('.stat-value')).toBeNull();
        } else {
          expect([...dd.children].map((c) => c.className)).toEqual(['pips', 'stat-value']);
        }
      }
    }
  });

  describe('the reading-a-candidate note over the dialog', () => {
    const statsTargets = () => [...document.querySelectorAll('[data-guide="candidateStats"]')];

    it("marks the first open candidate's whole stat block as its target", () => {
      const store = storeHiring('ops');
      mount(store);
      expect(statsTargets()).toHaveLength(1);
      const [target] = statsTargets();
      expect(target.closest('li')).toBe(candSlots()[0]);
      // Every row: the stats and the stars.
      expect(target).toBe(candSlots()[0].querySelector('dl.stats'));
      expect([...target.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual(['Speed', 'Capacity', 'Potential']);
      // Once the first is hired, the next open one is the target.
      fireEvent.click(within(candSlots()[0]).getByRole('button', { name: 'Hire' }));
      expect(statsTargets()).toHaveLength(1);
      expect(statsTargets()[0].closest('li')).toBe(candSlots()[1]);
    });

    it("while the note is up the dialog is inert, so its buttons can't take focus; after, they work again", () => {
      // jsdom lets content inside `inert` take focus; a browser doesn't. Makes `focus()` a no-op there, as in a browser.
      const focus = HTMLElement.prototype.focus;
      const spy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, o?: FocusOptions) {
        if (!this.closest('[inert]')) focus.call(this, o);
      });
      try {
        const store = storeHiring('ops');
        const view = render(
          <I18nProvider lang="en">
            <HiringDialog store={store} noteOpen />
          </I18nProvider>,
        );
        const dialog = document.querySelector<HTMLElement>('.hire')!;
        expect(dialog.closest('[inert]')).not.toBeNull();
        const buttons = () => [
          within(candSlots()[0]).getByRole('button', { name: 'Hire' }),
          within(dialog).getByRole('button', { name: /^Re-roll/ }),
          within(dialog).getByRole('button', { name: 'Close' }),
        ];
        document.body.focus();
        for (const button of buttons()) {
          button.focus();
          expect(document.activeElement).toBe(document.body);
        }

        view.rerender(
          <I18nProvider lang="en">
            <HiringDialog store={store} noteOpen={false} />
          </I18nProvider>,
        );
        // Inert goes before focus comes back, so the dialog takes it.
        expect(dialog.closest('[inert]')).toBeNull();
        expect(document.activeElement).toBe(dialog);
        for (const button of buttons()) {
          button.focus();
          expect(document.activeElement).toBe(button);
        }
        const cash = store.getState().cash;
        fireEvent.click(within(dialog).getByRole('button', { name: /^Re-roll/ }));
        expect(store.getState().cash).toBeLessThan(cash);
      } finally {
        spy.mockRestore();
      }
    });

    it('while the note is up the keys wait; once it goes, focus is back in the dialog', () => {
      const store = storeHiring('ops');
      const view = render(
        <I18nProvider lang="en">
          <HiringDialog store={store} noteOpen />
        </I18nProvider>,
      );
      const before = store.getState();
      fireEvent.keyDown(document.body, { key: '1', code: 'Digit1' });
      fireEvent.keyDown(document.body, { key: 'r', code: 'KeyR' });
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(store.getState().employees).toHaveLength(before.employees.length);
      expect(store.getState().cash).toBe(before.cash);
      expect(store.getState().hiring).not.toBeNull();

      document.body.focus();
      view.rerender(
        <I18nProvider lang="en">
          <HiringDialog store={store} noteOpen={false} />
        </I18nProvider>,
      );
      expect(document.activeElement).toBe(screen.getByRole('dialog'));
      fireEvent.keyDown(document.body, { key: '1', code: 'Digit1' });
      expect(store.getState().employees).toHaveLength(before.employees.length + 1);
    });
  });
});
