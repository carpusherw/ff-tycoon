import { AE } from './AE';
import { AU } from './AU';
import { BR } from './BR';
import { CA } from './CA';
import { CN } from './CN';
import { DE } from './DE';
import { GB } from './GB';
import { ID } from './ID';
import { IN } from './IN';
import { IT } from './IT';
import { JP } from './JP';
import { KR } from './KR';
import { MX } from './MX';
import { NL } from './NL';
import { SG } from './SG';
import { TH } from './TH';
import { TW } from './TW';
import { US } from './US';
import { VN } from './VN';
import { ZA } from './ZA';

/**
 * Given names for hiring candidates, one list per country (the keys of `COUNTRIES`): an office hires from its own
 * country's list. Each list is written the way that country writes names, and a name shows the same in every language
 * of the game. Proper names are not localized.
 */
export const PERSON_NAMES: Record<string, readonly string[]> = {
  TW, CN, SG, KR, JP, US, NL, DE, AU, AE, CA, MX, BR, GB, IT, ZA, VN, IN, ID, TH,
};

/**
 * The language each country's names are written in, as a language tag for the element a name stands in on its own, so
 * it is drawn with that writing's letterforms (a Taiwanese name with Taiwanese ones, not Japanese) in any game language.
 */
export const NAME_LANG: Record<string, string> = {
  TW: 'zh-Hant',
  CN: 'zh-Hans',
  SG: 'en-SG',
  KR: 'ko',
  JP: 'ja',
  US: 'en-US',
  NL: 'nl',
  DE: 'de',
  AU: 'en-AU',
  AE: 'ar',
  CA: 'en-CA',
  MX: 'es-MX',
  BR: 'pt-BR',
  GB: 'en-GB',
  IT: 'it',
  ZA: 'en-ZA',
  VN: 'vi',
  IN: 'en-IN',
  ID: 'id',
  TH: 'th',
};
