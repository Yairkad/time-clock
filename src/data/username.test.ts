import { describe, expect, it } from 'vitest';
import { prettyUsername, punyDecode, punyEncode, suggestUsername, usernameToLocal } from './username';

describe('usernames', () => {
  it('punycode matches RFC samples', () => {
    expect(punyEncode('bücher')).toBe('bcher-kva');
    expect(punyDecode('bcher-kva')).toBe('bücher');
  });
  it('matches the reference punycode', () => {
    expect(punyEncode('דנה_כהן')).toBe('_-5hcdb8azac');
  });
  it('round-trips Hebrew', () => {
    for (const s of ['דנה', 'דנה_כהן', 'דני2', 'yossi_כהן']) expect(punyDecode(punyEncode(s))).toBe(s);
  });
  it('English stays as before', () => {
    expect(usernameToLocal('  Yair ')).toBe('yair');
    expect(usernameToLocal('dana.k')).toBe('dana.k');
  });
  it('Hebrew becomes xn-- and shows back', () => {
    const l = usernameToLocal('דנה כהן');
    expect(l).toMatch(/^xn--[a-z0-9._-]+$/);
    expect(usernameToLocal('דנה  כהן')).toBe(l);
    expect(prettyUsername(l + '@timeclock.local')).toBe('דנה כהן');
    expect(prettyUsername('yair')).toBe('yair');
  });
  it('rejects bad names', () => {
    expect(() => usernameToLocal('a')).toThrow();
    expect(() => usernameToLocal('דנה!')).toThrow();
    expect(() => usernameToLocal('xn--abc')).toThrow();
  });
  it('long Hebrew name fits', () => {
    expect(usernameToLocal('אבגדהוזחטיכלמנסעפצקרשתאבגדהוזח').length).toBeLessThanOrEqual(60);
  });
  it('suggests from a name', () => expect(suggestUsername('  Dana Cohen! ')).toBe('dana cohen'));
});
