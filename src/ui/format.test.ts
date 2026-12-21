import { formatMoney, t, type Lang } from '../i18n';
import type { I18n } from '../i18n/I18nProvider';
import { firstLetter, renderMsg } from './format';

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
    // A start or an end names the event as the news list does, its place included; a line stored without its place
    // (an event that acts everywhere, or a save from before the place was kept) still reads.
    const started = { key: 'news.startedAt', params: { event: 'strike', where: 'PUS' } } as const;
    expect(renderMsg(i18n('en'), started)).toBe('Port strike · Busan: started');
    expect(renderMsg(i18n('zh-Hant'), started)).toBe('港口罷工 · 釜山：已開始');
    expect(renderMsg(i18n('zh-Hans'), started)).toBe('港口罢工 · 釜山：已开始');
    const over = { key: 'news.overAt', params: { event: 'typhoon', where: 'SHA,TPE' } } as const;
    expect(renderMsg(i18n('en'), over)).toBe('Typhoon · Shanghai and Taipei: over');
    expect(renderMsg(i18n('zh-Hant'), over)).toBe('颱風 · 上海和台北：已結束');
    const strait = { key: 'news.overAt', params: { event: 'monster', where: 'malacca' } } as const;
    expect(renderMsg(i18n('en'), strait)).toBe('Sea monster sighted in a strait · Strait of Malacca: over');
    expect(renderMsg(i18n('zh-Hant'), strait)).toBe('海峽驚見海怪 · 麻六甲海峽：已結束');
    const carrier = { key: 'news.overAt', params: { event: 'cyber', where: 'Wrenhollow Shipping' } } as const;
    expect(renderMsg(i18n('en'), carrier)).toBe('Cyberattack on a carrier · Wrenhollow Shipping: over');
    const peakStarted = { key: 'news.started', params: { event: 'peak' } } as const;
    expect(renderMsg(i18n('en'), peakStarted)).toBe('Peak season: started');
    expect(renderMsg(i18n('zh-Hans'), peakStarted)).toBe('旺季：已开始');
    const oldOver = { key: 'news.over', params: { event: 'strike' } } as const;
    expect(renderMsg(i18n('en'), oldOver)).toBe('Port strike: over');
    expect(renderMsg(i18n('zh-Hant'), oldOver)).toBe('港口罷工：已結束');

    // The cards' counts, and what they say when there is nothing to count.
    const atSea = { key: 'news.you.atSea.other', params: { n: 24 } } as const;
    expect(renderMsg(i18n('en'), atSea)).toBe('24 of your ships at sea could be theirs.');
    expect(renderMsg(i18n('en'), { key: 'news.you.atSeaNone' })).toBe('None of your ships at sea can be theirs.');
    expect(renderMsg(i18n('en'), { key: 'news.you.noBookings' })).toMatch(/^You have no bookings open now\./);
    expect(renderMsg(i18n('en'), { key: 'card.cyber', params: { days: 5 } })).toMatch(/their deadlines move 5 days later\.$/);

    const peak = { key: 'news.you.effects', params: { effects: 'requests:+30%,margin:+15%' } } as const;
    expect(renderMsg(i18n('en'), peak)).toBe('Requests +30% and margin +15% in every office.');
    expect(renderMsg(i18n('zh-Hant'), peak)).toBe('每間辦公室的詢價 +30% 和每票毛利 +15%。');
    const rateWar = { key: 'news.you.effects', params: { effects: 'margin:−20%' } } as const;
    expect(renderMsg(i18n('en'), rateWar)).toBe('Margin −20% in every office.');
    expect(renderMsg(i18n('zh-Hans'), rateWar)).toBe('每个办公室的每票毛利 −20%。');
  });
});

describe('firstLetter', () => {
  it('is the first whole written character of a name', () => {
    expect(firstLetter('Émilie')).toBe('É');
    // The same letter written as E plus a combining accent stays whole.
    expect(firstLetter('E\u0301milie')).toBe('E\u0301');
    expect(firstLetter('Ngọc Lan')).toBe('N');
    expect(firstLetter('محمد')).toBe('م');
    expect(firstLetter('怡君')).toBe('怡');
    expect(firstLetter('민준')).toBe('민');
    // A Thai consonant with the vowel written above it is one character.
    expect(firstLetter('ปิยะ')).toBe('ปิ');
    expect(firstLetter('สมชาย')).toBe('ส');
    expect(firstLetter('')).toBe('');
  });

  it("skips a Thai vowel written before its consonant, as Thai initials do", () => {
    expect(firstLetter('เพ็ญศรี')).toBe('พ็');
    expect(firstLetter('ไพโรจน์')).toBe('พ');
  });
});

describe('renderMsg with the year end raises', () => {
  it('shows the total and the biggest raise as money in every language', () => {
    const msg = { key: 'log.raises', params: { total: 4200, name: 'Nora', amount: 600 } } as const;
    expect(renderMsg(i18n('en'), msg)).toBe('Raises from this month: +$4,200 / mo · biggest: Nora +$600 / mo');
    expect(renderMsg(i18n('zh-Hant'), msg)).toBe('本月起調薪：每月 +$4,200 · 加最多的是 Nora：每月 +$600');
    expect(renderMsg(i18n('zh-Hans'), msg)).toBe('本月起调薪：每月 +$4,200 · 加得最多的是 Nora：每月 +$600');
  });

  it('sets a Chinese name against the text with no space', () => {
    const msg = { key: 'log.raises', params: { total: 4200, name: '怡君', amount: 600 } } as const;
    expect(renderMsg(i18n('zh-Hant'), msg)).toBe('本月起調薪：每月 +$4,200 · 加最多的是怡君：每月 +$600');
  });
});

describe('renderMsg with a person', () => {
  it('keeps an Arabic name isolated in a log line', () => {
    const msg = { key: 'log.letGo', params: { name: 'فاطمة', amount: 3200 } } as const;
    expect(renderMsg(i18n('en'), msg)).toBe('Let \u2068فاطمة\u2069 go for $3,200.');
  });
});
