import { describe, expect, it } from 'vitest';
import { defaultSettings } from './data/localAdapter';
import { navItems } from './nav';

const ids = (s: Partial<ReturnType<typeof defaultSettings>>, hasEmployers: boolean) =>
  navItems({ ...defaultSettings(), ...s }, hasEmployers).map((n) => n.id);

describe('navigation by role', () => {
  it('regular user: personal screens', () => {
    expect(ids({}, true)).toEqual(['home', 'journal', 'stats', 'settings']);
  });
  it('system admin without own hours: management only', () => {
    expect(ids({ isAdmin: true }, false)).toEqual(['admin', 'settings']);
  });
  it('system admin who also records hours', () => {
    expect(ids({ isAdmin: true }, true)).toEqual(['home', 'journal', 'admin', 'stats', 'settings']);
  });
  it('business manager without own hours', () => {
    expect(ids({ business: { id: 'b', name: 'x', code: 'c' } }, false)).toEqual(['team', 'settings']);
  });
  it('new user with nothing yet keeps the personal screens', () => {
    expect(ids({}, false)).toEqual(['home', 'journal', 'stats', 'settings']);
  });
});
