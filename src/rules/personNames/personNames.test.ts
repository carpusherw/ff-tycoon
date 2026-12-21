import { COUNTRIES } from '../world';
import { NAME_LANG, PERSON_NAMES } from './index';

const HAN = /^\p{Script=Han}+$/u;
/** How each country writes names; every country not listed writes them in Latin letters. */
const WRITING: Record<string, RegExp> = {
  TW: HAN,
  CN: HAN,
  JP: /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+$/u,
  KR: /^\p{Script=Hangul}+$/u,
  TH: /^\p{Script=Thai}+$/u,
  AE: /^\p{Script=Arabic}+$/u,
};
/** Latin letters (accented ones included), with a single space, hyphen or apostrophe between parts. */
const LATIN = /^\p{Script=Latin}+(?:[ '’-]\p{Script=Latin}+)*$/u;

const countries = Object.keys(COUNTRIES);

describe('PERSON_NAMES', () => {
  it('has a list for every country, and only for those', () => {
    expect(Object.keys(PERSON_NAMES).sort()).toEqual([...countries].sort());
  });

  it.each(countries)('%s has 300 different names, none empty or with spaces around it', (cc) => {
    const list = PERSON_NAMES[cc];
    expect(list.length).toBeGreaterThanOrEqual(300);
    expect(new Set(list).size).toBe(list.length);
    for (const name of list) {
      expect(name).not.toBe('');
      expect(name).toBe(name.trim());
      // One written form per name, so two lists never hold the same name spelled two ways.
      expect(name).toBe(name.normalize('NFC'));
    }
  });

  it.each(countries)('%s names are written the way the country writes them', (cc) => {
    const writing = WRITING[cc] ?? LATIN;
    expect(PERSON_NAMES[cc].filter((name) => !writing.test(name))).toEqual([]);
  });

  it('a Latin-letter name has one or two words and no digits or initials', () => {
    const latin = countries.filter((cc) => !WRITING[cc]);
    for (const cc of latin) {
      for (const name of PERSON_NAMES[cc]) {
        expect(name.split(' ').length, `${cc} ${name}`).toBeLessThanOrEqual(2);
        expect(name, `${cc} ${name}`).toMatch(/^\p{Lu}/u);
        expect(name, `${cc} ${name}`).not.toMatch(/\p{Lu}\.|\d/u);
      }
    }
  });

  it('every country has the language tag its names are written in', () => {
    expect(Object.keys(NAME_LANG).sort()).toEqual([...countries].sort());
    expect(NAME_LANG).toMatchObject({ TW: 'zh-Hant', CN: 'zh-Hans', JP: 'ja', KR: 'ko', TH: 'th', AE: 'ar' });
    for (const tag of Object.values(NAME_LANG)) expect(Intl.getCanonicalLocales(tag)).toEqual([tag]);
  });
});
