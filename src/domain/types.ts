/** Fields shared by every synced record. */
export interface BaseRecord {
  id: string;
  createdAt: number;
  updatedAt: number;
  /** Soft-delete marker, so deletions can be synced. */
  deleted: boolean;
}

export interface RateEntry {
  /** Effective from this date (YYYY-MM-DD), inclusive. */
  from: string;
  rate: number;
}

/** Overtime and Shabbat pay (Israeli defaults: 8.6h day, 2h at 125%, then 150%; Shabbat 150%). */
export interface PayRules {
  overtime?: boolean;
  /** Regular hours per day before overtime. */
  dayHours?: number;
  /** Hours at the first overtime rate. */
  ot1Hours?: number;
  ot1?: number;
  ot2?: number;
  shabbat?: boolean;
  shabbatRate?: number;
}

/** Where to transfer the wage. */
export interface BankDetails {
  holder?: string;
  bank?: string;
  branch?: string;
  account?: string;
}

export interface Employer extends BaseRecord {
  name: string;
  employeeName: string;
  /** Rate history, sorted ascending by `from`. */
  rates: RateEntry[];
  /** Set when this employer is a business the user joined (manager mode). */
  businessId?: string;
  /** The manager sets the rate (read-only for the employee). */
  ratesLocked?: boolean;
  /** Display color (hex) used to tell employers apart. */
  color?: string;
  /** Where reports are sent (optional). */
  contactEmail?: string;
  contactPhone?: string;
  /** Overtime / Shabbat rules (set by the manager for a managed employer). */
  payRules?: PayRules | null;
}

export interface Shift extends BaseRecord {
  employerId: string;
  /** Epoch ms. */
  start: number;
  /** Epoch ms, or null while the shift is active. */
  end: number | null;
  /** The hourly rate frozen for this shift. */
  rate: number;
  note?: string;
  /** Manager mode: manual changes wait for the manager ('pending'). Set by the server. */
  approval?: 'approved' | 'pending';
  /** Manager mode: the manager corrected this entry. Set by the server. */
  managerEdited?: boolean;
  /** Unpaid break inside the entry, in minutes. */
  breakMin?: number;
  /** Manager mode: the manager's last decision on this entry (set by the server). */
  decision?: 'approved' | 'rejected' | 'edited' | 'added' | 'deleted' | null;
  decisionAt?: number | null;
}

export interface Settings {
  activeEmployerId: string | null;
  /** Legacy: replaced by profileName. */
  defaultEmployeeName: string;
  /** The user's full name; appears as the employee on reports. */
  profileName: string;
  /** Hours that make a full work day (home progress ring). */
  dailyTargetHours: number;
  /** Onboarding finished (or skipped). */
  onboarded: boolean;
  /** Cached: this account is the system admin. */
  isAdmin?: boolean;
  /** How the user said they use the app (onboarding). */
  role?: 'self' | 'employee' | 'manager';
  /** The business this user owns (manager mode), cached for the Team tab. */
  business?: { id: string; name: string; code: string; suspended?: boolean; payRules?: PayRules | null } | null;
  /** Months approved (locked) by managers, as "businessId:YYYY-MM". */
  lockedMonths?: string[];
  /** Manager decisions up to this time were already shown to the employee. */
  seenDecisionsAt?: number;
  /** Greeting and encouraging lines on the home screen (default on). */
  cheer?: boolean;
  /** Remind to clock out after this many hours (0 = off). */
  longShiftHours?: number;
  /** Bank details for wage transfers (printed on my reports). */
  bank?: BankDetails | null;
  /** Share the bank details with the businesses I joined (for payroll). */
  shareBank?: boolean;
  /** Announcements already read (ids, "b:<id>" / "a:<id>"). */
  readAnnouncements?: string[];
  updatedAt: number;
}

export interface Snapshot {
  employers: Employer[];
  shifts: Shift[];
  settings: Settings;
}

export interface BackupFile {
  app: 'time-clock';
  version: 1;
  exportedAt: string;
  data: Snapshot;
}

export interface Period {
  /** YYYY-MM-DD inclusive */
  from: string;
  /** YYYY-MM-DD inclusive */
  to: string;
}
