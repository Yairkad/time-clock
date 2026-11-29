import { BarChart3, CalendarDays, Clock, Settings as SettingsIcon, ShieldCheck, Users, type LucideIcon } from 'lucide-react';
import type { Settings } from './domain/types';

export interface NavItem {
  id: string;
  label: string;
  Icon: LucideIcon;
  /** Shown only in the desktop sidebar. */
  deskOnly?: boolean;
}

/**
 * Navigation depends on how the user uses the app:
 * - personal screens (clock, journal, stats) only for someone who records hours
 *   (a system admin or a manager without own employers doesn't get them)
 * - "צוות" for a business owner, "ניהול מערכת" for the system admin.
 */
export function navItems(s: Settings, hasEmployers: boolean): NavItem[] {
  const personal = hasEmployers || (!s.isAdmin && !s.business);
  return [
    ...(personal ? [{ id: 'home', label: 'ראשי', Icon: Clock }, { id: 'journal', label: 'יומן', Icon: CalendarDays }] : []),
    ...(s.business ? [{ id: 'team', label: 'צוות', Icon: Users }] : []),
    ...(s.isAdmin ? [{ id: 'admin', label: 'ניהול מערכת', Icon: ShieldCheck }] : []),
    ...(personal ? [{ id: 'stats', label: 'סטטיסטיקה', Icon: BarChart3, deskOnly: true }] : []),
    { id: 'settings', label: 'הגדרות', Icon: SettingsIcon },
  ];
}
