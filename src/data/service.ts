import { combine, findOverlaps, rateOn, splitAtMidnight, toDateKey, totals, uuid, withRate } from '../domain/calc';
import type { BackupFile, Employer, PayRules, Settings, Shift, Snapshot } from '../domain/types';
import type { DataAdapter } from './adapter';

export class ServiceError extends Error {}

/** Employer colors: fixed order, validated for color-vision deficiency on white. */
export const EMPLOYER_COLORS = ['#0d9488', '#d97706', '#6366f1', '#e11d48', '#65a30d', '#0284c7', '#7c3aed', '#ca8a04'];

/** Business operations on top of a DataAdapter. */
export class TimeClockService {
  constructor(private adapter: DataAdapter) {}

  private get s() {
    return this.adapter.getSnapshot();
  }

  employers(): Employer[] {
    return this.s.employers.filter((e) => !e.deleted).sort((a, b) => a.createdAt - b.createdAt);
  }

  shifts(employerId?: string): Shift[] {
    return this.s.shifts
      .filter((x) => !x.deleted && (!employerId || x.employerId === employerId))
      .sort((a, b) => b.start - a.start);
  }

  activeShift(): Shift | undefined {
    return this.s.shifts.find((x) => !x.deleted && x.end === null);
  }

  employer(id: string | null | undefined): Employer | undefined {
    return this.s.employers.find((e) => e.id === id && !e.deleted);
  }

  settings(): Settings {
    return this.s.settings;
  }

  async updateSettings(patch: Partial<Settings>) {
    await this.adapter.putSettings({ ...this.s.settings, ...patch, updatedAt: Date.now() });
  }

  // ---- Employers ----

  /** Name shown as the employee on reports. */
  employeeNameFor(e: Employer): string {
    return this.s.settings.profileName || e.employeeName || this.s.settings.defaultEmployeeName || '';
  }

  /** Next unused color from the fixed palette. */
  nextEmployerColor(): string {
    const used = new Set(this.employers().map((e) => e.color));
    return EMPLOYER_COLORS.find((c) => !used.has(c)) ?? EMPLOYER_COLORS[this.employers().length % EMPLOYER_COLORS.length];
  }

  colorOf(e: Employer | undefined): string {
    if (!e) return EMPLOYER_COLORS[0];
    if (e.color) return e.color;
    const i = this.employers().findIndex((x) => x.id === e.id);
    return EMPLOYER_COLORS[Math.max(0, i) % EMPLOYER_COLORS.length];
  }

  async addEmployer(input: { name: string; employeeName?: string; rate: number; color?: string; contactEmail?: string; contactPhone?: string; businessId?: string }): Promise<Employer> {
    const now = Date.now();
    const e: Employer = {
      id: uuid(),
      createdAt: now,
      updatedAt: now,
      deleted: false,
      name: input.name.trim(),
      employeeName: input.employeeName?.trim() ?? '',
      color: input.color ?? this.nextEmployerColor(),
      businessId: input.businessId,
      contactEmail: input.contactEmail?.trim() || undefined,
      contactPhone: input.contactPhone?.trim() || undefined,
      // The first rate applies to all past dates too (useful for retroactive entries).
      rates: [{ from: '1970-01-01', rate: input.rate }],
    };
    await this.adapter.putEmployers([e]);
    if (!this.employer(this.s.settings.activeEmployerId)) await this.updateSettings({ activeEmployerId: e.id });
    return e;
  }

  async updateEmployer(
    id: string,
    input: { name: string; employeeName?: string; rate: number; rateFrom: string; color?: string; contactEmail?: string; contactPhone?: string; payRules?: PayRules | null },
  ) {
    const e = this.employer(id);
    if (!e) throw new ServiceError('המעסיק לא נמצא');
    const rates = rateOn(e, input.rateFrom) === input.rate ? e.rates : withRate(e.rates, input.rateFrom, input.rate);
    const updated = {
      ...e,
      name: input.name.trim(),
      employeeName: input.employeeName?.trim() ?? e.employeeName,
      color: input.color ?? e.color,
      contactEmail: input.contactEmail?.trim() || undefined,
      contactPhone: input.contactPhone?.trim() || undefined,
      // A managed employer's pay rules come from the business.
      payRules: e.businessId ? e.payRules : input.payRules === undefined ? e.payRules : input.payRules,
      rates,
      updatedAt: Date.now(),
    };
    await this.adapter.putEmployers([updated]);
    await this.applyRates(updated);
  }

  /** The manager approved (locked) the month of this entry. */
  isLocked(employerId: string, start: number): boolean {
    const e = this.employer(employerId);
    if (!e?.businessId) return false;
    return (this.s.settings.lockedMonths ?? []).includes(`${e.businessId}:${toDateKey(start).slice(0, 7)}`);
  }

  private assertUnlocked(employerId: string, start: number) {
    if (this.isLocked(employerId, start)) throw new ServiceError('החודש אושר ע״י המנהל — לא ניתן לשנות');
  }

  /** Links/unlinks an employer to a business (manager mode). */
  async setEmployerBusiness(id: string, businessId: string | undefined) {
    const e = this.employer(id);
    if (!e) return;
    await this.adapter.putEmployers([{ ...e, businessId, updatedAt: Date.now() }]);
  }

  /** How many entries a rate change from `from` would affect. */
  entriesFrom(employerId: string, from: string): number {
    return this.shifts(employerId).filter((x) => toDateKey(x.start) >= from).length;
  }

  /** Re-prices the employer's entries by the rate in effect on each entry's date. */
  private async applyRates(e: Employer) {
    const now = Date.now();
    const changed = this.shifts(e.id)
      .filter((x) => x.rate !== rateOn(e, toDateKey(x.start)))
      .map((x) => ({ ...x, rate: rateOn(e, toDateKey(x.start)), updatedAt: now }));
    if (changed.length) await this.adapter.putShifts(changed);
  }

  async removeRate(id: string, from: string) {
    const e = this.employer(id);
    if (!e || e.rates.length <= 1) return;
    const updated = { ...e, rates: e.rates.filter((r) => r.from !== from), updatedAt: Date.now() };
    await this.adapter.putEmployers([updated]);
    await this.applyRates(updated);
  }

  /** Deletes the employer and all its shifts. */
  async deleteEmployer(id: string) {
    const e = this.employer(id);
    if (!e) return;
    const now = Date.now();
    const shifts = this.shifts(id).map((x) => ({ ...x, deleted: true, updatedAt: now }));
    if (shifts.length) await this.adapter.putShifts(shifts);
    await this.adapter.putEmployers([{ ...e, deleted: true, updatedAt: now }]);
    if (this.s.settings.activeEmployerId === id) {
      await this.updateSettings({ activeEmployerId: this.employers()[0]?.id ?? null });
    }
  }

  // ---- Shifts ----

  /** Starts a shift now. Only one active shift is allowed overall. */
  /** Starts a shift at `at` (default now; the widget passes the tap time). */
  async startShift(employerId: string, at = Date.now()): Promise<Shift> {
    const e = this.employer(employerId);
    if (!e) throw new ServiceError('יש לבחור מעסיק');
    const active = this.activeShift();
    if (active) {
      const other = this.employer(active.employerId);
      throw new ServiceError(
        active.employerId === employerId
          ? 'כבר קיים רישום פעיל אצל מעסיק זה'
          : `בעבודה כרגע אצל "${other?.name ?? 'מעסיק אחר'}". יש לסיים אותה קודם.`,
      );
    }
    const now = Date.now();
    const shift: Shift = {
      id: uuid(),
      createdAt: now,
      updatedAt: now,
      deleted: false,
      employerId,
      start: at,
      end: null,
      rate: rateOn(e, toDateKey(at)),
    };
    await this.adapter.putShifts([shift]);
    return shift;
  }

  async endShift(id: string, at = Date.now()) {
    const shift = this.s.shifts.find((x) => x.id === id);
    if (!shift || shift.end !== null) return;
    const now = Date.now();
    await this.adapter.putShifts(this.splitRecord(shift, shift.start, Math.max(at, shift.start), shift.note, now));
  }

  /**
   * Builds the records for an interval, split at midnight: the first piece keeps
   * `base` (its id), the following days become new records.
   */
  private splitRecord(base: Shift, start: number, end: number, note: string | undefined, now: number, breakMin = base.breakMin ?? 0): Shift[] {
    const parts = splitAtMidnight(start, end);
    if (parts.length === 0) parts.push({ start, end });
    return parts.map((p, i) => ({
      ...base,
      ...(i > 0 ? { id: uuid(), createdAt: now } : {}),
      start: p.start,
      end: p.end,
      rate: this.suggestedRate(base.employerId, toDateKey(p.start)),
      note,
      // The break belongs to the first day's part.
      breakMin: i === 0 ? Math.min(breakMin, Math.floor((p.end - p.start) / 60_000)) : 0,
      updatedAt: now,
    }));
  }

  /** Overlapping shifts (across all employers) for a proposed interval. */
  overlaps(interval: { id?: string; start: number; end: number | null }): Shift[] {
    return findOverlaps(interval, this.shifts());
  }

  validateInterval(start: number, end: number | null) {
    if (Number.isNaN(start) || (end !== null && Number.isNaN(end))) throw new ServiceError('תאריך או שעה לא תקינים');
    if (end !== null && end <= start) throw new ServiceError('שעת היציאה חייבת להיות אחרי שעת הכניסה (לפחות דקה)');
    if (end !== null && end - start > 24 * 3_600_000) throw new ServiceError('רישום לא יכול להיות ארוך מ־24 שעות');
    if (start > Date.now() + 60_000) throw new ServiceError('לא ניתן להזין רישום שמתחיל בעתיד');
  }

  async addShift(input: { employerId: string; start: number; end: number; note?: string; breakMin?: number }) {
    const e = this.employer(input.employerId);
    if (!e) throw new ServiceError('יש לבחור מעסיק');
    this.validateInterval(input.start, input.end);
    this.assertUnlocked(e.id, input.start);
    const now = Date.now();
    const base: Shift = {
      id: uuid(),
      createdAt: now,
      updatedAt: now,
      deleted: false,
      employerId: e.id,
      start: input.start,
      end: input.end,
      rate: 0,
      note: undefined,
    };
    const records = this.splitRecord(base, input.start, input.end, input.note?.trim() || undefined, now, input.breakMin ?? 0);
    await this.adapter.putShifts(records);
    return records[0];
  }

  async updateShift(id: string, patch: { start: number; end: number | null; note?: string; breakMin?: number }) {
    const shift = this.s.shifts.find((x) => x.id === id && !x.deleted);
    if (!shift) throw new ServiceError('הרישום לא נמצא');
    if (patch.end === null && shift.end !== null) throw new ServiceError('יש להזין שעת יציאה');
    this.assertUnlocked(shift.employerId, shift.start);
    this.assertUnlocked(shift.employerId, patch.start);
    this.validateInterval(patch.start, patch.end);
    const note = patch.note?.trim() || undefined;
    const now = Date.now();
    await this.adapter.putShifts(
      patch.end === null
        ? [{ ...shift, start: patch.start, end: null, rate: this.suggestedRate(shift.employerId, toDateKey(patch.start)), note, breakMin: patch.breakMin ?? shift.breakMin, updatedAt: now }]
        : this.splitRecord(shift, patch.start, patch.end, note, now, patch.breakMin ?? shift.breakMin ?? 0),
    );
  }

  async deleteShift(id: string) {
    const shift = this.s.shifts.find((x) => x.id === id);
    if (!shift) return;
    this.assertUnlocked(shift.employerId, shift.start);
    await this.adapter.putShifts([{ ...shift, deleted: true, updatedAt: Date.now() }]);
  }

  /** Manager decisions on this user's entries not yet shown (newest first), including rejected new entries. */
  unseenDecisions(): Shift[] {
    const seen = this.settings().seenDecisionsAt ?? 0;
    return this.s.shifts
      .filter((x) => x.decision && x.decision !== 'approved' && (x.decisionAt ?? 0) > seen)
      .sort((a, b) => (b.decisionAt ?? 0) - (a.decisionAt ?? 0));
  }

  async markDecisionsSeen() {
    const last = Math.max(0, ...this.s.shifts.map((x) => x.decisionAt ?? 0));
    await this.updateSettings({ seenDecisionsAt: last });
  }

  /** Totals for an employer's entries under its pay rules. */
  totalsFor(employerId: string, shifts: Shift[]) {
    return totals(shifts, this.employer(employerId)?.payRules);
  }

  /** Rate to suggest for a date when adding/editing. */
  suggestedRate(employerId: string, dateKey: string): number {
    const e = this.employer(employerId);
    return e ? rateOn(e, dateKey) : 0;
  }

  // ---- Backup ----

  exportBackup(): BackupFile {
    return { app: 'time-clock', version: 1, exportedAt: new Date().toISOString(), data: this.s };
  }

  async importBackup(raw: unknown) {
    const b = raw as Partial<BackupFile>;
    const d = b?.data as Snapshot | undefined;
    if (b?.app !== 'time-clock' || !d || !Array.isArray(d.employers) || !Array.isArray(d.shifts) || !d.settings) {
      throw new ServiceError('קובץ הגיבוי אינו תקין');
    }
    await this.adapter.replaceAll(d);
  }
}

export { combine };
