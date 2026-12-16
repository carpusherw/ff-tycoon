import { AGENT_NAMES, CARRIER_NAMES, COMPANY_NAMES, SHIP_NAMES } from './names';

/** The coined word of a name: its first word ("Brinequoll" in "Brinequoll Shipping"). */
const coined = (name: string) => name.split(' ')[0].toLowerCase();

describe('AGENT_NAMES', () => {
  it('has at least 30 different names, enough for an agent in every region', () => {
    expect(AGENT_NAMES.length).toBeGreaterThanOrEqual(30);
    expect(new Set(AGENT_NAMES).size).toBe(AGENT_NAMES.length);
    expect(new Set(AGENT_NAMES.map(coined)).size).toBe(AGENT_NAMES.length);
  });

  it('shares no coined word with a customer company', () => {
    const companyWords = new Set(COMPANY_NAMES.flatMap((n) => n.toLowerCase().split(' ')));
    expect(AGENT_NAMES.filter((n) => companyWords.has(coined(n)))).toEqual([]);
  });
});

describe('SHIP_NAMES and CARRIER_NAMES', () => {
  it('ship and carrier names are unique and never repeat an agent\'s or a company\'s name', () => {
    expect(SHIP_NAMES.length).toBeGreaterThanOrEqual(24);
    expect(SHIP_NAMES.slice(0, 2)).toEqual(['Marigold Star', 'Puffin Bay']);
    expect(CARRIER_NAMES.length).toBeGreaterThanOrEqual(6);
    expect(CARRIER_NAMES[0]).toBe('Quillfathom Lines');

    const all = [...SHIP_NAMES, ...CARRIER_NAMES];
    expect(new Set(all).size).toBe(all.length);
    // A carrier's own word is never another carrier's, so two carriers can't be mixed up in the news.
    expect(new Set(CARRIER_NAMES.map(coined)).size).toBe(CARRIER_NAMES.length);

    // Neither a whole name nor an invented word of an agent or a customer company turns up again.
    const taken = new Set([...AGENT_NAMES, ...COMPANY_NAMES].map((n) => n.toLowerCase()));
    const takenWords = new Set([...AGENT_NAMES, ...COMPANY_NAMES].map(coined));
    expect(all.filter((n) => taken.has(n.toLowerCase()))).toEqual([]);
    expect(all.filter((n) => n.toLowerCase().split(' ').some((w) => takenWords.has(w)))).toEqual([]);
  });
});
