import {
  BarChart3, Building, CalendarDays, ChartColumn, Clock, LayoutDashboard, ListChecks,
  Settings as SettingsIcon, Users, type LucideIcon,
} from 'lucide-react';
import type { Settings } from './domain/types';

export type Mode = 'personal' | 'business' | 'admin';

export interface NavItem {
  id: string;
  label: string;
  Icon: LucideIcon;
  /** Shown only in the desktop sidebar. */
  deskOnly?: boolean;
}

export const MODE_LABEL: Record<Mode, { title: string; sub: (s: Settings) => string }> = {
  admin: { title: 'ניהול מערכת', sub: () => 'עסקים ומשתמשים' },
  business: { title: 'ניהול עסק', sub: (s) => s.business?.name ?? '' },
  personal: { title: 'השעות שלי', sub: () => 'שעון ויומן אישי' },
};

/** Roles this account has. Someone with no management role always has the personal screens. */
export function availableModes(s: Settings, hasEmployers: boolean): Mode[] {
  const modes: Mode[] = [];
  if (s.isAdmin) modes.push('admin');
  if (s.business) modes.push('business');
  if (hasEmployers || modes.length === 0) modes.push('personal');
  return modes;
}

/** The mode to show: the last chosen one if still available, else the first. */
export function resolveMode(preferred: string | null, modes: Mode[]): Mode {
  return modes.includes(preferred as Mode) ? (preferred as Mode) : modes[0];
}

const SETTINGS: NavItem = { id: 'settings', label: 'הגדרות', Icon: SettingsIcon };

export function navItems(mode: Mode): NavItem[] {
  if (mode === 'admin') {
    return [
      { id: 'dash', label: 'לוח בקרה', Icon: LayoutDashboard },
      { id: 'businesses', label: 'עסקים', Icon: Building },
      { id: 'users', label: 'משתמשים', Icon: Users },
      SETTINGS,
    ];
  }
  if (mode === 'business') {
    return [
      { id: 'today', label: 'היום', Icon: LayoutDashboard },
      { id: 'approvals', label: 'אישורים', Icon: ListChecks },
      { id: 'team', label: 'עובדים', Icon: Users },
      { id: 'reports', label: 'דוחות', Icon: ChartColumn },
      { id: 'schedule', label: 'סידור עבודה', Icon: CalendarDays, deskOnly: true },
      SETTINGS,
    ];
  }
  return [
    { id: 'home', label: 'ראשי', Icon: Clock },
    { id: 'journal', label: 'יומן', Icon: CalendarDays },
    { id: 'stats', label: 'סטטיסטיקה', Icon: BarChart3, deskOnly: true },
    SETTINGS,
  ];
}

/** Which mode a route belongs to (settings and stats belong to whichever is current). */
export function modeOfRoute(root: string): Mode | null {
  if (['dash', 'businesses', 'users', 'audit'].includes(root)) return 'admin';
  if (['today', 'approvals', 'team', 'reports', 'schedule'].includes(root)) return 'business';
  if (['home', 'journal'].includes(root)) return 'personal';
  return null;
}

export const ALL_ROUTES = ['home', 'journal', 'stats', 'settings', 'dash', 'businesses', 'users', 'audit', 'today', 'approvals', 'team', 'reports', 'schedule'];
