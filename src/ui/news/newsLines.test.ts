import { formatMoney, t, tn, type Lang } from '../../i18n';
import type { I18n } from '../../i18n/I18nProvider';
import { B } from '../../rules/balance';
import type { EventId } from '../../rules/marketEvents';
import { createGame } from '../../rules/newGame';
import { dismissCard } from '../../rules/software';
import { stepDay } from '../../rules/step';
import { ship } from '../../rules/testShips';
import type { GameState, NewsCard } from '../../rules/types';
import { departNow, lateDays } from '../../rules/voyage';
import { renderMsg } from '../format';
import { eventNow, newsGroups, tickerLines } from './newsLines';

const E = B.events;

function i18n(lang: Lang): I18n {
  return {
    lang,
    t: (key, params) => t(lang, key, params),
    tn: (base, n, params) => tn(lang, base, n, params),
    money: (n) => formatMoney(lang, n),
  } as I18n;
}
const en = i18n('en');

/** A game with events on and `schedule` as its only events, the day before `day`, with cash to last. */
function game(day: number, schedule: { event: EventId; day: number }[], eventsSeed = 1): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', events: true });
  s.cash = 10_000_000;
  s.day = day - 1;
  s.events!.schedule = schedule;
  s.events!.rngState = eventsSeed;
  s.customers.push({ id: 'c1', name: 'Acme Toys', officeId: 'o1', status: 'active' });
  return s;
}

/** Plays `days` days as a player who reads every card at once. */
function play(s: GameState, days = 1): void {
  for (let i = 0; i < days; i++) {
    stepDay(s);
    s.pauseReasons = s.pauseReasons.filter((r) => r !== 'yearEnd');
    while (s.cards.length > 0) dismissCard(s);
  }
}

/** A sold ship sailing Taipei → Rotterdam since `departDay`, so a ship event has one to pick. */
function sailing(s: GameState, departDay: number) {
  const [sh] = ship(s, 1, 'origin', { fromPortId: 'TPE', toPortId: 'RTM', destination: { kind: 'agent', agentId: s.agents[0].id } });
  const today = s.day;
  s.day = departDay;
  departNow(s, sh, []);
  s.day = today;
  return sh;
}

const live = (s: GameState) => s.events!.live;

describe('tickerLines and newsGroups', () => {
  it('announcements, running events, endings and launches each have their line, newest first', () => {
    const s = game(400, [
      { event: 'strike', day: 400 },
      { event: 'congestion', day: 403 },
    ]);
    play(s);
    const strike = live(s)[0];
    const strikeHead = renderMsg(en, { key: 'ev.strike.head', params: { port: strike.portIds.join(',') } });
    // An announcement: its headline and the days until it starts.
    expect(tickerLines(en, s)).toEqual([{ id: expect.any(String), text: strikeHead, when: 'in 10 days' }]);
    const city = renderMsg(en, { key: 'news.fx.strike', params: { port: strike.portIds.join(',') } }).split(':')[0];
    expect(newsGroups(en, s)).toEqual({
      coming: [{ id: strike.id, eventId: strike.id, title: `Port strike · ${city}`, detail: `Day ${strike.startDay}`, when: 'in 10 days' }],
      now: [],
    });

    play(s, 3);
    const congestion = live(s)[1];
    const congestionHead = renderMsg(en, { key: 'ev.congestion.head', params: { port: congestion.portIds.join(',') } });
    // Newest first.
    expect(tickerLines(en, s).map((l) => [l.text, l.when])).toEqual([
      [congestionHead, `in ${congestion.startDay - s.day} days`],
      [strikeHead, 'in 7 days'],
    ]);

    // Running: "started", under the title the list gives it, and the days left, counted to its end.
    while (s.day < strike.startDay) play(s);
    const left = strike.endDay - s.day + 1;
    expect(tickerLines(en, s).find((l) => l.text === `Port strike · ${city}: started`)?.when).toBe(`${left} days left`);
    const strikeRow = newsGroups(en, s).now.find((r) => r.id === strike.id);
    expect(strikeRow).toEqual({ id: strike.id, eventId: strike.id, title: `Port strike · ${city}`, detail: `${city}: strike`, when: `${left} days left` });

    // Over: its last line in the ticker, with no timing; the list has no row for it, under "Now" or anywhere.
    while (live(s).some((e) => e.id === strike.id)) play(s);
    expect(tickerLines(en, s)).toContainEqual({ id: expect.any(String), text: `Port strike · ${city}: over`, when: null });
    const rows = [...newsGroups(en, s).coming, ...newsGroups(en, s).now];
    expect(rows.some((r) => r.id === strike.id || r.title.includes('Port strike'))).toBe(false);

    // A GoFreight launch: its line, no timing, newest first.
    s.events!.news.unshift({ day: s.day, untilDay: s.day + E.news.launch - 1, msg: { key: 'card.news.gofreightFms' }, eventId: null });
    expect(tickerLines(en, s)[0]).toEqual({ id: expect.any(String), text: 'Startup GoFreight launches a cloud FMS.', when: null });
    expect(newsGroups(en, s).now).toContainEqual({
      id: expect.any(String), eventId: null, title: 'Startup GoFreight launches a cloud FMS.', detail: null, when: null,
    });
    // Ids are unique, so React can key the lines.
    const ids = tickerLines(en, s).map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("a line keeps its id when a newer line comes; two lines of one event on one day differ", () => {
    const s = game(400, [{ event: 'strike', day: 400 }]);
    play(s);
    const strike = live(s)[0];
    const [first] = tickerLines(en, s);
    s.events!.news.unshift({ day: s.day, untilDay: s.day + E.news.launch - 1, msg: { key: 'card.news.gofreightFms' }, eventId: null });
    expect(tickerLines(en, s).map((l) => l.id)).toContain(first.id);
    s.events!.news.unshift({ day: s.day, untilDay: s.day, msg: { key: 'news.started', params: { event: 'strike' } }, eventId: strike.id });
    const ids = tickerLines(en, s).map((l) => l.id);
    expect(ids).toContain(first.id);
    expect(new Set(ids).size).toBe(3);
  });

  it('a ship event on a ship already late reads the delay its card gave, in the ticker and the list, every day', () => {
    // A Taipei → Rotterdam ship turns round Africa for a conflict in the Red Sea, then has an accident.
    const s = game(400, [{ event: 'conflict', day: 400 }, { event: 'accident', day: 420 }]);
    const sh = sailing(s, 398);
    play(s);
    expect(live(s)[0]).toMatchObject({ event: 'conflict', gate: 'redSea' });
    play(s, 19);
    expect(lateDays(s.shipments.find((x) => x.id === sh.id)!)).toBeGreaterThan(0);
    // The game's own ships sail too; one sent round Africa as well may be the one the accident picks.
    const lateBefore = new Map(s.shipments.filter((x) => x.status === 'atSea').map((x) => [x.id, lateDays(x)]));
    stepDay(s);
    const card = s.cards.find((c): c is Extract<NewsCard, { kind: 'event' }> => c.kind === 'event' && c.event === 'accident')!;
    const promised = card.body.params!.days as number;
    while (s.cards.length > 0) dismissCard(s);
    s.pauseReasons = [];
    const ev = live(s).find((e) => e.event === 'accident')!;
    expect(ev.shipmentIds).toHaveLength(1);
    const [hit] = ev.shipmentIds;
    expect(lateBefore.get(hit)).toBeGreaterThan(0);
    expect(lateDays(s.shipments.find((x) => x.id === hit)!)).toBe(lateBefore.get(hit)! + promised);
    const said = `Late by ${promised} days`;
    let days = 0;
    while (live(s).includes(ev)) {
      expect(tickerLines(en, s).find((l) => l.text.includes(ev.ship!))?.when, `day ${s.day}`).toBe(said);
      expect(newsGroups(en, s).now.find((r) => r.id === ev.id)?.when, `day ${s.day}`).toBe(said);
      days += 1;
      play(s);
    }
    expect(days).toBeGreaterThanOrEqual(promised);
  });

  it("a ship event's row reads how late its ship is; a demand event's names its effects", () => {
    const s = game(400, [{ event: 'accident', day: 400 }]);
    const sh = sailing(s, 395);
    const due = sh.arriveDay!;
    play(s);
    const ev = live(s)[0];
    const late = s.shipments.find((x) => x.id === sh.id)!.arriveDay! - due;
    expect(late).toBeGreaterThanOrEqual(E.accident.late[0]);
    const row = newsGroups(en, s).now[0];
    expect(row).toEqual({ id: ev.id, eventId: ev.id, title: `Ship accident · ${ev.ship}`, detail: null, when: `Late by ${late} days` });
    expect(tickerLines(en, s)[0].when).toBe(`Late by ${late} days`);

    const peak = game(400, [{ event: 'peak', day: 400 }]);
    play(peak);
    const p = live(peak)[0];
    expect(newsGroups(en, peak).coming).toEqual([
      { id: p.id, eventId: p.id, title: 'Peak season', detail: `Day ${p.startDay}`, when: 'in 14 days' },
    ]);
    while (peak.day < p.startDay) play(peak);
    expect(newsGroups(en, peak).now).toEqual([
      { id: p.id, eventId: p.id, title: 'Peak season', detail: 'Requests +30% and margin +15%', when: '60 days left' },
    ]);
    expect(newsGroups(i18n('zh-Hant'), peak).now[0].detail).toBe('詢價 +30% 和每票毛利 +15%');
  });

  it("an event's Now line is its row's detail and timing, in every language, and says it's over once it is", () => {
    const s = game(400, [{ event: 'strike', day: 400 }]);
    play(s);
    const ev = live(s)[0];
    const city = renderMsg(en, { key: 'news.fx.strike', params: { port: ev.portIds.join(',') } }).split(':')[0];
    expect(eventNow(en, s, ev)).toEqual({ detail: `Day ${ev.startDay}`, when: 'in 10 days' });
    expect(eventNow(i18n('zh-Hant'), s, ev)).toEqual({ detail: `第 ${ev.startDay} 天`, when: '10 天後' });
    while (s.day < ev.startDay + 2) play(s);
    const left = ev.endDay - s.day + 1;
    const row = newsGroups(en, s).now.find((r) => r.id === ev.id)!;
    expect(eventNow(en, s, ev)).toEqual({ detail: row.detail, when: row.when });
    expect(eventNow(en, s, ev)).toEqual({ detail: `${city}: strike`, when: `${left} days left` });
    // Over: the news' own words for it, as its last ticker line says them.
    while (live(s).some((e) => e.id === ev.id)) play(s);
    expect(eventNow(en, s, ev)).toEqual({ detail: `Port strike · ${city}: over`, when: null });

    // A tariff never says how long its slump will last.
    const tariff = game(400, [{ event: 'tariff', day: 400 }]);
    play(tariff);
    const tr = live(tariff)[0];
    while (tariff.day < tr.turnDay!) play(tariff);
    expect(eventNow(en, tariff, tr)).toEqual({ detail: 'Requests −25%', when: 'nobody knows how long' });
  });

  it("once a ship event or a bankruptcy is over its Now line has nothing to say: the news never tells their end", () => {
    const s = game(400, [{ event: 'accident', day: 400 }]);
    sailing(s, 395);
    play(s);
    const ev = live(s)[0];
    expect(eventNow(en, s, ev).when).toBe(`Late by ${ev.late} days`);
    while (live(s).some((e) => e.id === ev.id)) play(s);
    expect(eventNow(en, s, ev)).toEqual({ detail: null, when: null });
    const bankrupt = { ...ev, id: 'gone', event: 'bankrupt' as const, ship: null, carrier: 'Blue Gull Lines', late: null };
    expect(eventNow(en, s, bankrupt)).toEqual({ detail: null, when: null });
  });

  it("a cyberattack's row says what it does, in the words its card uses", () => {
    const s = game(400, [{ event: 'cyber', day: 400 }]);
    play(s);
    const ev = live(s)[0];
    const row = { id: ev.id, eventId: ev.id, title: `Cyberattack on a carrier · ${ev.carrier}`, when: `${ev.endDay - s.day + 1} days left` };
    expect(newsGroups(en, s).now).toEqual([{ ...row, detail: 'Booking tasks make no progress' }]);
    expect(newsGroups(i18n('zh-Hant'), s).now[0].detail).toBe('訂艙任務卡住不動');
    expect(newsGroups(i18n('zh-Hans'), s).now[0].detail).toBe('订舱任务卡住不动');
  });

  it('a tariff never shows how long its slump will last, or that it will be paused or extended', () => {
    for (const kind of ['paused', 'extended', null] as const) {
      let seed = 1;
      let s: GameState;
      for (;;) {
        s = game(400, [{ event: 'tariff', day: 400 }], seed++);
        play(s);
        if ((live(s)[0].twist?.kind ?? null) === kind) break;
      }
      const ev = live(s)[0];
      // Twins: one without the twist, one whose slump lasts 37 days longer. Until the twist's day, or the end, every
      // line, row and timing reads the same in all three, in every language.
      const plain = structuredClone(s);
      plain.events!.live[0].twist = null;
      const longer = structuredClone(plain);
      longer.events!.live[0].endDay += 37;
      const last = (ev.twist?.day ?? ev.endDay + 1) - 1;
      const seen = new Set<string>();
      while (s.day <= last) {
        for (const lang of ['en', 'zh-Hant', 'zh-Hans'] as const) {
          const read = (st: GameState) => ({ ticker: tickerLines(i18n(lang), st), list: newsGroups(i18n(lang), st) });
          expect(read(plain)).toEqual(read(s));
          expect(read(longer)).toEqual(read(s));
        }
        const timing = tickerLines(en, s)[0].when!;
        seen.add(timing.replace(/\d+ days?/, 'n days'));
        if (s.day >= ev.turnDay!) {
          expect(timing).toBe('nobody knows how long');
          expect(newsGroups(en, s).now[0].when).toBe('nobody knows how long');
          expect(newsGroups(en, s).now[0].detail).toBe('Requests −25%');
        } else {
          // Before the slump: when the tariffs take effect, which the card already gave. The ticker reads it under
          // its headline ("A new round of tariffs is announced · in n days"); the list's row says what happens then.
          const n = ev.turnDay! - s.day;
          expect(timing).toBe(tn('en', 'news.inDays', n));
          expect(newsGroups(en, s).now[0].when).toBe(tn('en', 'news.takesEffect', n));
          expect(newsGroups(i18n('zh-Hant'), s).now[0].when).toBe(`${n} 天後生效`);
          expect(newsGroups(i18n('zh-Hans'), s).now[0].when).toBe(`${n} 天后生效`);
          expect(newsGroups(en, s).now[0].detail).toBe('Requests +40%');
        }
        play(s);
        play(plain);
        play(longer);
      }
      expect(seen).toEqual(new Set(['in n days', 'nobody knows how long']));
    }
  });

  it('a pandemic counts the days left of the half it is in, as its card gives them: n on the first day, 1 on the last', () => {
    const s = game(1200, [{ event: 'pandemic', day: 1200 }]);
    play(s);
    const ev = live(s)[0];
    expect(tickerLines(en, s)[0].when).toBe(tn('en', 'news.inDays', ev.startDay - s.day));
    while (s.day < ev.startDay) play(s);
    // Each running day's row, and the ticker's timing, which always matches it.
    const days = new Map<number, { when: string | null; detail: string | null }>();
    while (live(s).length > 0) {
      const row = newsGroups(en, s).now[0];
      expect(tickerLines(en, s)[0].when, `day ${s.day}`).toBe(row.when);
      days.set(s.day, { when: row.when, detail: row.detail });
      play(s);
    }
    const { crash, boom } = E.pandemic;
    expect([ev.turnDay! - ev.startDay, ev.endDay - ev.turnDay! + 1]).toEqual([crash, boom]);
    const crashRow = { detail: 'Requests −50%' };
    const boomRow = { detail: 'Requests +50% and margin +150%' };
    expect(days.get(ev.startDay)).toEqual({ ...crashRow, when: '75 days left' });
    expect(days.get(ev.turnDay! - 1)).toEqual({ ...crashRow, when: '1 day left' });
    expect(days.get(ev.turnDay!)).toEqual({ ...boomRow, when: '180 days left' });
    expect(days.get(ev.endDay)).toEqual({ ...boomRow, when: '1 day left' });
    // Every day between counts down by one.
    const counts = [...days.values()].map((d) => Number(/\d+/.exec(d.when!)![0]));
    expect(counts).toEqual([...Array.from({ length: crash }, (_, i) => crash - i), ...Array.from({ length: boom }, (_, i) => boom - i)]);
  });

  it('with events off, or nothing to say, there are no lines and no rows', () => {
    const off = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    expect(tickerLines(en, off)).toEqual([]);
    expect(newsGroups(en, off)).toEqual({ coming: [], now: [] });
    const quiet = game(400, []);
    play(quiet);
    expect(tickerLines(en, quiet)).toEqual([]);
  });
});
