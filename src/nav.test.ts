import { describe, expect, it } from 'vitest';
import { defaultSettings } from './data/localAdapter';
import { availableModes, modeOfRoute, navItems, resolveMode } from './nav';

const modes = (s: Partial<ReturnType<typeof defaultSettings>>, hasEmployers: boolean) =>
  availableModes({ ...defaultSettings(), ...s }, hasEmployers);
const biz = { id: 'b', name: 'x', code: 'c' };

describe('roles', () => {
  it('regular user: personal only', () => expect(modes({}, true)).toEqual(['personal']));
  it('new user with nothing yet: personal', () => expect(modes({}, false)).toEqual(['personal']));
  it('admin only', () => expect(modes({ isAdmin: true }, false)).toEqual(['admin']));
  it('admin who also manages a business and records hours', () =>
    expect(modes({ isAdmin: true, business: biz }, true)).toEqual(['admin', 'business', 'personal']));
  it('business manager without own hours', () => expect(modes({ business: biz }, false)).toEqual(['business']));
  it('keeps the chosen mode only while available', () => {
    expect(resolveMode('business', ['admin', 'business'])).toBe('business');
    expect(resolveMode('business', ['admin'])).toBe('admin');
    expect(resolveMode(null, ['personal'])).toBe('personal');
  });
});

describe('navigation', () => {
  it('each mode has its own screens', () => {
    expect(navItems('admin').map((n) => n.id)).toEqual(['dash', 'businesses', 'users', 'settings']);
    expect(navItems('business').map((n) => n.id)).toEqual(['today', 'approvals', 'team', 'reports', 'schedule', 'settings']);
    expect(navItems('personal').map((n) => n.id)).toEqual(['home', 'journal', 'stats', 'settings']);
  });
  it('routes map back to their mode', () => {
    expect(modeOfRoute('team')).toBe('business');
    expect(modeOfRoute('audit')).toBe('admin');
    expect(modeOfRoute('settings')).toBeNull();
  });
});
