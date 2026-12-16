import { formatMoney, t, type Lang } from '../i18n';
import type { I18n } from '../i18n/I18nProvider';
import { renderMsg } from './format';

function i18n(lang: Lang): I18n {
  return { lang, t: (key, params) => t(lang, key, params), money: (n) => formatMoney(lang, n) } as I18n;
}

describe('renderMsg', () => {
  it('renders a handling request with its ports as cities', () => {
    const msg = { key: 'log.handlingRequest', params: { agent: 'Brinequoll Lines', from: 'SHA', to: 'TPE' } } as const;
    expect(renderMsg(i18n('en'), msg)).toBe('Brinequoll Lines sent you a shipment to handle: Shanghai → Taipei.');
    expect(renderMsg(i18n('zh-Hant'), msg)).toBe('國外代理 Brinequoll Lines 交給你一票指定貨：上海 → 台北。');
    expect(renderMsg(i18n('zh-Hans'), msg)).toBe('国外代理 Brinequoll Lines 交给你一票指定货：上海 → 台北。');
  });

  it('renders an upgrade param as the upgrade name', () => {
    const msg = { key: 'log.upgradeBought', params: { upgrade: 'espresso' } } as const;
    expect(renderMsg(i18n('en'), msg)).toBe('Bought Espresso machine.');
    expect(renderMsg(i18n('zh-Hant'), msg)).toBe('購買了義式咖啡機。');
    expect(renderMsg(i18n('zh-Hans'), msg)).toBe('购买了意式咖啡机。');
    const policy = { key: 'log.policyOn', params: { upgrade: 'overtime' } } as const;
    expect(renderMsg(i18n('en'), policy)).toBe('Switched on the Overtime policy.');
  });

  it('renders lost paperwork with the task named, and the overhead notice with its city', () => {
    const lost = { key: 'log.paperworkLost', params: { task: 'invoice', customer: 'Acme Toys' } } as const;
    expect(renderMsg(i18n('en'), lost)).toBe('The Acme Toys invoice got lost in a spreadsheet. It goes back to the queue.');
    expect(renderMsg(i18n('zh-Hant'), lost)).toBe('試算表裡的文件遺失了：Acme Toys 的帳單回到佇列重做。');
    expect(renderMsg(i18n('zh-Hans'), lost)).toBe('电子表格里的文件丢失了：Acme Toys 的账单回到队列重做。');
    const charges = { key: 'log.paperworkLost', params: { task: 'charges', customer: 'Brinequoll Lines' } } as const;
    expect(renderMsg(i18n('zh-Hant'), charges)).toBe('試算表裡的文件遺失了：Brinequoll Lines 的 Local Charge 回到佇列重做。');

    const noticed = { key: 'log.overheadNoticed', params: { city: 'TPE', pct: 5 } } as const;
    expect(renderMsg(i18n('en'), noticed))
      .toBe('Taipei is outgrowing its spreadsheets: spreadsheet overhead makes every task there 5% more work. An FMS would fix it.');
    expect(renderMsg(i18n('zh-Hant'), noticed)).toBe('台北的試算表快撐不住了：維護試算表的隱形成本讓每項任務的工作量多 5%。導入 FMS 就能解決。');
    expect(renderMsg(i18n('zh-Hans'), noticed)).toBe('台北的电子表格快撑不住了：维护电子表格的隐性成本让每项任务的工作量多 5%。用上 FMS 就能解决。');
  });

  it('renders an event card: ports as a list of cities, places and events by name, effects as a list', () => {
    const typhoon = { key: 'card.typhoon', params: { n: 3, ports: 'TPE,SHA', days: 2 } } as const;
    expect(renderMsg(i18n('en'), typhoon)).toBe(
      'In 3 days the typhoon closes Taipei and Shanghai for 2 days. Ships bound there wait offshore, and ships due to leave wait in port.',
    );
    expect(renderMsg(i18n('zh-Hant'), typhoon)).toBe(
      '颱風 3 天後襲擊台北和上海，港口關閉 2 天。要進港的船會在外海等候，要出港的船則留在港內。',
    );
    const heading = { key: 'news.you.heading.other', params: { n: 3, port: 'RTM' } } as const;
    expect(renderMsg(i18n('en'), heading)).toBe('3 of your ships are heading for Rotterdam.');
    expect(renderMsg(i18n('zh-Hans'), heading)).toBe('你有 3 艘船正驶往鹿特丹。');

    const stuck = { key: 'card.stuck', params: { canal: 'suez', days: 6 } } as const;
    expect(renderMsg(i18n('en'), stuck)).toMatch(/^The Suez Canal is closed from today, for 6 days\./);
    const pirates = { key: 'ev.pirates.head', params: { ship: 'Puffin Bay', waters: 'aden' } } as const;
    expect(renderMsg(i18n('en'), pirates)).toBe('Pirates board the Puffin Bay in the Gulf of Aden');
    expect(renderMsg(i18n('zh-Hant'), pirates)).toBe('海盜在亞丁灣登上 Puffin Bay');
    const none = { key: 'news.you.none', params: { place: 'panama' } } as const;
    expect(renderMsg(i18n('en'), none)).toBe('None of your ships use the Panama Canal.');
    const over = { key: 'news.over', params: { event: 'strike' } } as const;
    expect(renderMsg(i18n('en'), over)).toBe('Port strike is over');
    expect(renderMsg(i18n('zh-Hant'), over)).toBe('港口罷工結束了');

    const peak = { key: 'news.you.effects', params: { effects: 'requests:+30%,margin:+15%' } } as const;
    expect(renderMsg(i18n('en'), peak)).toBe('Requests +30% and margin +15% in every office.');
    expect(renderMsg(i18n('zh-Hant'), peak)).toBe('每間辦公室的詢價 +30% 和每票毛利 +15%。');
    const rateWar = { key: 'news.you.effects', params: { effects: 'margin:−20%' } } as const;
    expect(renderMsg(i18n('en'), rateWar)).toBe('Margin −20% in every office.');
    expect(renderMsg(i18n('zh-Hans'), rateWar)).toBe('每个办公室的每票毛利 −20%。');
  });
});
