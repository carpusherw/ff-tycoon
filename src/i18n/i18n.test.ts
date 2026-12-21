import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { EVENT_IDS } from '../rules/marketEvents';
import { en } from './en';
import { detectLang, formatMoney, isolated, listOf, spacesAround, t, tn, type MsgKey } from './index';
import { I18nProvider, useT } from './I18nProvider';
import { zhHans } from './zhHans';
import { zhHant } from './zhHant';

describe('i18n', () => {
  it('detectLang maps browser languages', () => {
    expect(detectLang(['zh-TW'])).toBe('zh-Hant');
    expect(detectLang(['zh-CN'])).toBe('zh-Hans');
    expect(detectLang(['zh'])).toBe('zh-Hans');
    expect(detectLang(['fr', 'zh-HK'])).toBe('zh-Hant');
    expect(detectLang(['de'])).toBe('en');
    expect(detectLang([])).toBe('en');
  });

  it('detectLang treats Hant script tags and Macau as Traditional', () => {
    expect(detectLang(['zh-MO'])).toBe('zh-Hant');
    expect(detectLang(['zh-Hant-CN'])).toBe('zh-Hant');
    expect(detectLang(['zh-Hans-TW'])).toBe('zh-Hans');
    expect(detectLang(['en-US', 'zh-TW'])).toBe('en');
    expect(detectLang(['fr', 'de'])).toBe('en');
  });

  it('interpolates params', () => {
    expect(t('en', 'log.paid', { customer: 'Acme', amount: '$1' })).toContain('Acme');
    expect(t('zh-Hant', 'log.paid', { customer: 'Acme', amount: '$1' })).toContain('Acme');
  });

  it('Chinese puts a space between Chinese text and a Latin word dropped into it', () => {
    expect(t('zh-Hant', 'staff.listTitle', { dept: 'OP' })).toBe('OP 的員工');
    // Spaces already in the copy, punctuation and numbers are left as they are.
    expect(t('zh-Hant', 'log.hired', { name: 'Mei' })).toBe('已錄用 Mei。');
    expect(t('zh-Hant', 'hire.title', { dept: 'OP' })).toBe('招募 · OP');
  });

  it('spacesAround gives the spaces t would put around a param drawn as an element of its own', () => {
    expect(spacesAround('zh-Hant', 'log.raises', 'name', 'Nora')).toEqual([' ', '']);
    expect(spacesAround('zh-Hant', 'log.raises', 'name', '怡君')).toEqual(['', '']);
    expect(spacesAround('zh-Hans', 'log.hired', 'name', 'Mei')).toEqual([' ', '']);
    expect(spacesAround('zh-Hant', 'staff.listTitle', 'dept', 'OP')).toEqual(['', ' ']);
    expect(spacesAround('en', 'log.raises', 'name', 'Nora')).toEqual(['', '']);
    // An Arabic name: the space goes by its own letters, as t's does inside the isolates.
    expect(spacesAround('zh-Hant', 'log.raises', 'name', 'محمد')).toEqual([' ', '']);
  });

  it('the While-you-were-away card lists the launched products the way each language joins a list', () => {
    const away = (lang: 'en' | 'zh-Hant' | 'zh-Hans', items: string[]) =>
      t(lang, 'card.away', { products: listOf(lang, items) });
    expect(away('en', ['FMS'])).toBe('GoFreight launched FMS.');
    expect(away('en', ['FMS', 'RMS'])).toBe('GoFreight launched FMS and RMS.');
    expect(away('en', ['FMS', 'RMS', 'AI'])).toBe('GoFreight launched FMS, RMS, and AI.');
    expect(away('zh-Hant', ['FMS', 'RMS'])).toBe('GoFreight 推出了 FMS 和 RMS。');
    expect(away('zh-Hant', ['FMS', 'RMS', 'AI'])).toBe('GoFreight 推出了 FMS、RMS 和 AI。');
    expect(away('zh-Hans', ['FMS', 'RMS'])).toBe('GoFreight 推出了 FMS 和 RMS。');
  });

  it('a launch card names the agent and its city', () => {
    expect(t('en', 'card.agent.gofreightFms', { agent: 'Quaybristle Cargo', city: 'Hamburg' }))
      .toBe('Your Hamburg agent, Quaybristle Cargo, switched to GoFreight FMS and recommends it.');
    expect(t('zh-Hant', 'card.agent.gofreightFms', { agent: 'Quaybristle Cargo', city: '漢堡' }))
      .toBe('你在漢堡的國外代理 Quaybristle Cargo 換成了 GoFreight FMS，推薦你也試試。');
  });

  it('the job-ad tooltip puts the hiring verb first and counts the candidates', () => {
    expect(tn('zh-Hant', 'hire.tip', 3, { dept: 'OP' })).toBe('招募 OP：3 位應徵者');
    expect(tn('zh-Hant', 'hire.tip', 3, { dept: '業務' })).toBe('招募業務：3 位應徵者');
    expect(tn('zh-Hans', 'hire.tip', 3, { dept: '操作' })).toBe('招聘操作：3 位候选人');
    expect(tn('en', 'hire.tip', 3, { dept: 'Operations' })).toBe('Post a job ad for Operations: 3 candidates');
    expect(tn('en', 'hire.tip', 1, { dept: 'Operations' })).toBe('Post a job ad for Operations: 1 candidate');
    expect(t('en', 'hire.button', { cost: '$800' })).toBe('Hire · $800');
    expect(t('zh-Hant', 'hire.button', { cost: '$800' })).toBe('招募 · $800');
    expect(t('zh-Hans', 'hire.button', { cost: '$800' })).toBe('招聘 · $800');
  });

  it('leaves unknown placeholders as they are', () => {
    expect(t('en', 'log.paid', { customer: 'Acme' })).toBe('Acme paid {amount}.');
  });

  it('falls back to English for an empty translation', () => {
    const saved = zhHant['log.hired'];
    zhHant['log.hired'] = '';
    try {
      expect(t('zh-Hant', 'log.hired', { name: 'Mei' })).toBe(t('en', 'log.hired', { name: 'Mei' }));
    } finally {
      zhHant['log.hired'] = saved;
    }
  });

  it('no empty translations ship', () => {
    for (const dict of [zhHant, zhHans]) {
      for (const key of Object.keys(en) as (keyof typeof en)[]) {
        expect(typeof dict[key]).toBe('string');
        expect(dict[key].trim()).not.toBe('');
      }
    }
  });

  it('keeps the same placeholders in every language', () => {
    const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(names(zhHant[key]), `zh-Hant ${key}`).toEqual(names(en[key]));
      expect(names(zhHans[key]), `zh-Hans ${key}`).toEqual(names(en[key]));
    }
  });

  it('uses the fixed end-screen and setup copy', () => {
    expect(t('en', 'end.demoCta')).toBe('Book a demo with GoFreight');
    expect(t('zh-Hant', 'end.demoCta')).toBe('預約 GoFreight 產品展示');
    expect(t('zh-Hans', 'setup.title')).toBe('创立你的货代公司');
  });

  it('formats money as whole US dollars', () => {
    expect(formatMoney('en', 12345.6)).toBe('$12,346');
    expect(formatMoney('zh-Hant', 1000)).toContain('1,000');
    expect(formatMoney('zh-Hans', -500)).toContain('500');
  });

  it('shows a plain $ in every language', () => {
    expect(formatMoney('en', 1235)).toBe('$1,235');
    expect(formatMoney('zh-Hant', 1235)).toBe('$1,235');
    expect(formatMoney('zh-Hans', 1235)).toBe('$1,235');
  });

  it('count strings take the plural form for the count in English', () => {
    expect(tn('en', 'dept.tabTasks', 1)).toBe('1 task');
    expect(tn('en', 'dept.tabTasks', 0)).toBe('0 tasks');
    expect(tn('en', 'dept.tabTasks', 2)).toBe('2 tasks');
    expect(tn('en', 'dept.inQueue', 1)).toBe('task');
    expect(tn('en', 'hire.capacityValue', 1)).toBe('1 task');
    expect(tn('en', 'hire.hint', 1)).toBe('1 person answered your job ad!');
    expect(tn('en', 'hire.hint', 3)).toBe('3 people answered your job ad!');
    expect(tn('en', 'staff.chip', 1, { name: 'Mei', open: 0, capacity: 1 })).toBe('Mei, 0 of 1 task open');
    expect(tn('en', 'dept.late', 1)).toBe('1 late');
    expect(tn('en', 'map.shipsAtSea', 1)).toBe('Ships at sea: 1');
    expect(tn('en', 'staff.showAll', 13)).toBe('Show all 13 staff');
  });

  it('Chinese has no plural: one count string for every number', () => {
    for (const lang of ['zh-Hant', 'zh-Hans'] as const) {
      expect(tn(lang, 'dept.tabTasks', 1)).toBe(tn(lang, 'dept.tabTasks', 2).replace('2', '1'));
    }
    expect(tn('zh-Hant', 'dept.tabTasks', 1)).toBe('1 項任務');
    expect(tn('zh-Hans', 'dept.tabTasks', 1)).toBe('1 项任务');
  });

  it('every plural key has both forms in every language', () => {
    const bases = (Object.keys(en) as (keyof typeof en)[]).filter((k) => k.endsWith('.other')).map((k) => k.slice(0, -6));
    expect(bases.length).toBeGreaterThanOrEqual(9);
    for (const base of bases) {
      for (const dict of [en, zhHant, zhHans] as Record<string, string>[]) {
        expect(dict[`${base}.one`], `${base}.one`).toBeTruthy();
        expect(dict[`${base}.other`], `${base}.other`).toBeTruthy();
      }
    }
  });

  it('every event has a name, a headline and a card text in all three languages', () => {
    for (const id of EVENT_IDS) {
      for (const key of [`ev.${id}.name`, `ev.${id}.head`, `card.${id}`]) {
        for (const dict of [en, zhHant, zhHans] as Record<string, string>[]) {
          expect(typeof dict[key], key).toBe('string');
          expect(dict[key].trim(), key).not.toBe('');
        }
      }
    }
  });

  it('no tariff or conflict text names a country', () => {
    const latin = [
      'America', 'American', 'United States', 'US', 'USA', 'China', 'Chinese', 'EU', 'European Union', 'Iran',
      'Iranian', 'Israel', 'Israeli', 'Yemen', 'Yemeni', 'Houthi', 'Saudi', 'Egypt', 'Egyptian', 'Russia', 'Russian',
      'Ukraine', 'Ukrainian', 'Taiwan', 'Taiwanese', 'Japan', 'Japanese', 'Mexico', 'Mexican', 'Canada', 'Canadian',
      'India', 'Indian', 'Somalia', 'Somali', 'Eritrea', 'Djibouti',
    ];
    const han = [
      '美國', '美国', '中國', '中国', '大陸', '大陆', '歐盟', '欧盟', '伊朗', '以色列', '葉門', '也门', '胡塞', '沙烏地', '沙特',
      '埃及', '俄羅斯', '俄罗斯', '烏克蘭', '乌克兰', '台灣', '臺灣', '台湾', '日本', '墨西哥', '加拿大', '印度', '索馬利亞',
      '索马里', '厄利垂亞', '厄立特里亚', '吉布地', '吉布提',
    ];
    const named = new RegExp(`\\b(${latin.join('|')})\\b|${han.join('|')}`);
    const keys = (Object.keys(en) as MsgKey[]).filter(
      (k) => k.startsWith('ev.tariff.') || k.startsWith('ev.conflict.') || k.startsWith('card.tariff') || k === 'card.conflict',
    );
    expect(keys.length).toBeGreaterThanOrEqual(7);
    for (const key of keys) {
      for (const dict of [en, zhHant, zhHans]) expect(dict[key], key).not.toMatch(named);
    }
  });

  it('useT exposes the provider language', () => {
    function Probe() {
      const { lang, t: tr, money } = useT();
      return createElement('p', null, `${lang}|${tr('log.hired', { name: 'Mei' })}|${money(5)}`);
    }
    render(createElement(I18nProvider, { lang: 'zh-Hans', children: createElement(Probe) }));
    expect(screen.getByText(/^zh-Hans\|.*Mei.*\|.*5$/)).toBeInTheDocument();
  });
  it('puts a right-to-left param in as its own isolated run, so the text after it stays on its side', () => {
    const name = 'محمد';
    expect(t('en', 'hire.preview', { name, amount: '$3,200' })).toBe('Hiring \u2068محمد\u2069: −$3,200 / mo');
    expect(t('en', 'hire.hired', { name })).toBe('Hired \u2068محمد\u2069!');
    expect(t('zh-Hant', 'staff.letGoAsk', { name, cost: '$3,200' })).toBe('要資遣 \u2068محمد\u2069 嗎？要付 $3,200，等於一個月的薪資。');
    // A left-to-right name can't be pulled out of place in a left-to-right sentence; it goes in as it is.
    expect(t('en', 'hire.hired', { name: 'สมชาย' })).toBe('Hired สมชาย!');
    expect(t('en', 'hire.hired', { name: 'Émilie' })).toBe('Hired Émilie!');
  });

  describe('a person\'s name in Chinese copy', () => {
    const ar = '\u2068محمد\u2069';
    // Each name: how it reads beside Chinese text, a Chinese or Japanese name with no space, any other with one.
    const cases: [string, string, string][] = [
      ['Taiwanese', '宏仁', '宏仁'],
      ['Japanese', 'さくら', 'さくら'],
      ['Latin', 'Mia', ' Mia '],
      ['accented Latin', 'Émilie', ' Émilie '],
      ['Arabic', 'محمد', ` ${ar} `],
      ['Thai', 'สมชาย', ' สมชาย '],
      ['Korean', '민준', ' 민준 '],
    ];
    const trimEnd = (s: string) => s.replace(/ $/, '');

    it.each(cases)('zh-Hant, a %s name', (_, name, spaced) => {
      expect(t('zh-Hant', 'hire.preview', { name, amount: '$3,200' })).toBe(`錄用${trimEnd(spaced)}：−$3,200 / 月`);
      expect(t('zh-Hant', 'hire.hired', { name })).toBe(`已錄用${trimEnd(spaced)}！`);
      expect(t('zh-Hant', 'staff.letGoAsk', { name, cost: '$3,200' })).toBe(`要資遣${spaced}嗎？要付 $3,200，等於一個月的薪資。`);
      expect(t('zh-Hant', 'log.hired', { name })).toBe(`已錄用${trimEnd(spaced)}。`);
      expect(t('zh-Hant', 'log.letGo', { name, amount: '$3,200' })).toBe(`已資遣${trimEnd(spaced)}，支付 $3,200。`);
    });

    it.each(cases)('zh-Hans, a %s name', (_, name, spaced) => {
      expect(t('zh-Hans', 'hire.preview', { name, amount: '$3,200' })).toBe(`录用${trimEnd(spaced)}：−$3,200 / 月`);
      expect(t('zh-Hans', 'hire.hired', { name })).toBe(`已录用${trimEnd(spaced)}！`);
      expect(t('zh-Hans', 'staff.letGoAsk', { name, cost: '$3,200' })).toBe(`要辞退${spaced}吗？要付 $3,200，相当于一个月的工资。`);
      expect(t('zh-Hans', 'log.hired', { name })).toBe(`已录用${trimEnd(spaced)}。`);
      expect(t('zh-Hans', 'log.letGo', { name, amount: '$3,200' })).toBe(`已辞退${trimEnd(spaced)}，支付 $3,200。`);
    });

    it('an already-isolated Arabic name keeps exactly one pair of marks and reads as the bare name', () => {
      for (const name of [ar, `\u2067محمد\u2069`]) {
        expect(t('en', 'hire.hired', { name })).toBe(`Hired ${name}!`);
        expect(t('zh-Hant', 'hire.hired', { name })).toBe(`已錄用 ${name}！`);
        expect(t('zh-Hans', 'staff.letGoAsk', { name, cost: '$3,200' }))
          .toBe(`要辞退 ${name} 吗？要付 $3,200，相当于一个月的工资。`);
      }
      // Marks nested by someone else are left as they are, and the letter inside them still decides the space.
      const nested = `\u2068${ar}\u2069`;
      expect(t('zh-Hant', 'staff.letGoAsk', { name: nested, cost: '$3,200' }))
        .toBe(`要資遣 ${nested} 嗎？要付 $3,200，等於一個月的薪資。`);
      expect(t('zh-Hant', 'hire.hired', { name: `\u2068\u2068宏仁\u2069\u2069` })).toBe('已錄用\u2068\u2068宏仁\u2069\u2069！');
    });

    it('wrapping twice gives the same text as wrapping once', () => {
      for (const v of ['محمد', 'Mia', '宏仁', `${ar} و ${ar}`, `Hired ${ar}!`]) expect(isolated(isolated(v))).toBe(isolated(v));
      // Two isolates side by side are not one isolate: the whole goes in a pair of its own.
      expect(isolated(`${ar} و ${ar}`)).toBe(`\u2068${ar} و ${ar}\u2069`);
    });

    it('a sentence holding an isolated name, passed in as a param, keeps its inner pair and gets one outer pair', () => {
      const sentence = t('en', 'hire.hired', { name: 'محمد' });
      expect(sentence).toBe(`Hired ${ar}!`);
      // The outer pair starts with "H", so the sentence runs left to right; the name inside stays its own run.
      expect(t('en', 'hire.hired', { name: sentence })).toBe(`Hired \u2068Hired ${ar}!\u2069!`);
      // In Chinese the edge letters are "H" (a space before) and "!" (not a letter: no space after).
      expect(t('zh-Hant', 'staff.letGoAsk', { name: sentence, cost: '$3,200' }))
        .toBe(`要資遣 \u2068Hired ${ar}!\u2069嗎？要付 $3,200，等於一個月的薪資。`);
      const zh = t('zh-Hant', 'hire.hired', { name: 'محمد' });
      expect(zh).toBe(`已錄用 ${ar}！`);
      expect(t('zh-Hans', 'hire.hired', { name: zh })).toBe(`已录用\u2068${zh}\u2069！`);
    });

    it('the hired placeholder keeps its space after the check mark, whatever the name', () => {
      expect(t('zh-Hant', 'hire.slotHired', { name: '宏仁' })).toBe('已錄用 ✓ 宏仁');
      expect(t('zh-Hans', 'hire.slotHired', { name: 'Mia' })).toBe('已录用 ✓ Mia');
    });

    it('English is unchanged', () => {
      expect(t('en', 'hire.preview', { name: '宏仁', amount: '$3,200' })).toBe('Hiring 宏仁: −$3,200 / mo');
      expect(t('en', 'staff.letGoAsk', { name: 'Émilie', cost: '$3,200' })).toBe('Let Émilie go? It costs $3,200, one month of salary.');
      expect(t('en', 'log.letGo', { name: 'สมชาย', amount: '$3,200' })).toBe('Let สมชาย go for $3,200.');
    });
  });
});
