import type { RealtimeChannel } from '@supabase/supabase-js';
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from '../config';
import { authMessage, toAuthEmail, type SyncAdapter } from './syncAdapter';
import type { BankDetails, PayRules } from '../domain/types';
import { prettyUsername } from './username';

export interface Business {
  id: string;
  name: string;
  join_code: string;
  owner_id: string;
  suspended_at?: string | null;
  pay_rules?: PayRules | null;
}

/** Settings shape of the owned business. */
export const businessSetting = (b: Business | null) =>
  b
    ? { id: b.id, name: b.name, code: b.join_code, ...(b.suspended_at ? { suspended: true } : {}), ...(b.pay_rules ? { payRules: b.pay_rules } : {}) }
    : null;

export interface CorrectionRequest {
  id: number;
  business_id: string;
  user_id: string;
  month: string;
  message: string;
  status: 'open' | 'done';
  created_at: string;
}

export interface Announcement {
  id: number;
  message: string;
  created_at: string;
  /** Business announcements: the business id; app announcements: who receives them. */
  business_id?: string | null;
  audience?: AppAudience;
  include_owner?: boolean;
  user_ids?: string[] | null;
}

export type AppAudience = 'all' | 'managers' | 'business' | 'users';
export interface AppTarget {
  audience: AppAudience;
  businessId?: string;
  includeOwner?: boolean;
  userIds?: string[];
}

export interface ShiftPlan {
  id: string;
  business_id: string;
  user_id: string;
  day: string;
  start_time: string;
  end_time: string;
  note: string;
}

export interface Member {
  user_id: string;
  display_name: string;
  nickname: string;
  status: 'active' | 'left';
  joined_at: string;
  /** The employee's own overtime / Shabbat rules (null = like the business). */
  pay_rules?: PayRules | null;
  /** Bank details the employee shared. */
  bank?: BankDetails | null;
}

export interface TeamShift {
  id: string;
  user_id: string;
  start: number;
  end: number | null;
  rate: number;
  deleted?: boolean;
  approval?: 'approved' | 'pending';
  managerEdited?: boolean;
  /** Previous values while a change is pending ({new:true} for a new entry). */
  pendingPrev?: { new?: boolean; start_ms?: number; end_ms?: number | null; deleted?: boolean } | null;
  note?: string;
  breakMin?: number;
}

type ShiftRowT = {
  id: string; user_id: string; start_ms: number; end_ms: number | null; rate: number; deleted?: boolean;
  approval?: 'approved' | 'pending'; manager_edited?: boolean; pending_prev?: TeamShift['pendingPrev']; note?: string | null; break_min?: number;
};
const toTeamShift = (r: ShiftRowT): TeamShift => ({
  id: r.id,
  user_id: r.user_id,
  start: Number(r.start_ms),
  end: r.end_ms === null ? null : Number(r.end_ms),
  rate: Number(r.rate),
  deleted: r.deleted,
  approval: r.approval ?? 'approved',
  managerEdited: r.manager_edited ?? false,
  pendingPrev: r.pending_prev ?? null,
  note: r.note ?? undefined,
  breakMin: r.break_min ?? 0,
});

export interface BusinessRequest {
  user_id: string;
  name: string;
  display_name: string;
  username: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

export interface AdminBusiness {
  id: string;
  name: string;
  join_code: string;
  created_at: string;
  suspended_at: string | null;
  owner_id?: string | null;
  owner_name: string;
  owner_username: string;
  owner_last_seen?: string | null;
  employees: number;
  working_now: number;
  pending: number;
  last_activity: string | null;
}

export interface AdminMember {
  user_id: string;
  display_name: string;
  nickname: string;
  username: string;
  status: 'active' | 'left';
  joined_at: string;
  left_at: string | null;
}

export interface AdminUser {
  id: string;
  username: string;
  display_name: string;
  created_at: string;
  last_sign_in_at: string | null;
  last_seen: string | null;
  app_version: string;
  platform: string;
  blocked: boolean;
  is_admin: boolean;
  owned_business: string | null;
  member_of: string | null;
  employers: number;
  entries: number;
  last_entry: string | null;
}

export interface UserEmployer {
  id: string;
  name: string;
  entries: number;
  business_id: string | null;
}

export interface AdminStats {
  users: number;
  active_7d: number;
  active_30d: number;
  new_30d: number;
  blocked: number;
  businesses: number;
  suspended: number;
  entries_7d: number;
  entries_30d: number;
  working_now: number;
  monthly: { month: string; users: number; entries: number }[] | null;
  versions: { version: string; platform: string; users: number }[];
}

export interface AuditEntry {
  at: string;
  admin_username: string;
  action: string;
  target_name: string;
  details: string;
}

export interface Membership {
  businessId: string;
  name: string;
  status: 'active' | 'left';
}

/** Friendly Hebrew messages for server errors. */
function teamError(e: { message?: string } | null): Error {
  const m = (e?.message ?? '').toLowerCase();
  if (m.includes('invalid code')) return new Error('קוד הצטרפות לא נמצא');
  if (m.includes('already owns')) return new Error('כבר יש עסק בניהול המשתמש הזה');
  if (m.includes('owner is a member')) return new Error('המשתמש עובד בעסק הזה — יש להסיר אותו מהעובדים קודם');
  if (m.includes('employer linked')) return new Error('המעסיק הזה כבר מחובר לעסק אחר');
  if (m.includes('employer not found')) return new Error('המעסיק לא נמצא');
  if (m.includes('user not found')) return new Error('המשתמש לא נמצא');
  if (m.includes('name required')) return new Error('יש להזין שם עסק');
  if (m.includes('approval required')) return new Error('פתיחת עסק דורשת אישור — יש לשלוח בקשה');
  if (m.includes('cannot block yourself') || m.includes('cannot delete yourself')) return new Error('לא ניתן לבצע פעולה זו על החשבון שלך');
  if (m.includes('cannot reset')) return new Error('לא ניתן לאפס את הסיסמה של המשתמש הזה');
  if (m.includes('password too short')) return new Error('הסיסמה חייבת להכיל לפחות 6 תווים');
  if (m.includes('business suspended')) return new Error('העסק מושבת כרגע — לא ניתן להצטרף');
  if (m.includes('owner cannot join')) return new Error('זה העסק שלך — אין צורך להצטרף');
  if (m.includes('not signed in')) return new Error('יש להתחבר לחשבון קודם');
  if (m.includes('does not exist') || m.includes('could not find')) return new Error('תכונת העסקים עוד לא הופעלה בשרת (חסר SQL)');
  if (m.includes('not a member')) return new Error('את/ה לא חבר/ה בעסק הזה');
  if (m.includes('end before start')) return new Error('שעת היציאה חייבת להיות אחרי הכניסה');
  if (m.includes('fetch')) return new Error('אין חיבור לשרת');
  return new Error(e?.message || 'שגיאה');
}

/** Online-only operations for businesses and teams (manager mode). */
export class TeamService {
  constructor(private sync: SyncAdapter) {}

  private get db() {
    if (!this.sync.client || !this.sync.userId) throw new Error('יש להתחבר לחשבון קודם');
    return this.sync.client;
  }

  /** The business this user owns, if any. */
  async ownedBusiness(): Promise<Business | null> {
    const { data, error } = await this.db.from('businesses').select('*').eq('owner_id', this.sync.userId!).maybeSingle();
    if (error) throw teamError(error);
    return data as Business | null;
  }

  async createBusiness(name: string): Promise<Business> {
    const { data, error } = await this.db.rpc('create_business', { p_name: name.trim() });
    if (error) throw teamError(error);
    return data as Business;
  }

  /** Joins by code; returns the business id and name. */
  async joinBusiness(code: string, displayName: string): Promise<{ id: string; name: string }> {
    const { data, error } = await this.db.rpc('join_business', { p_code: code.trim().toUpperCase(), p_display_name: displayName });
    if (error) throw teamError(error);
    const row = (data as { id: string; name: string }[])[0];
    if (!row) throw new Error('קוד הצטרפות לא נמצא');
    return row;
  }

  async leaveBusiness(businessId: string, keepHistory: boolean) {
    const { error } = await this.db.rpc('leave_business', { p_business: businessId, p_keep_history: keepHistory });
    if (error) throw teamError(error);
  }

  async setNickname(businessId: string, userId: string, nickname: string) {
    const { error } = await this.db.rpc('set_member_nickname', { p_business: businessId, p_user: userId, p_nickname: nickname });
    if (error) throw teamError(error);
  }

  /** The manager deletes their own business; employees keep their hours. */
  async ownerDeleteBusiness(businessId: string) {
    const { error } = await this.db.rpc('owner_delete_business', { p_business: businessId });
    if (error) throw teamError(error);
  }

  /** A new join code; the old one stops working (members stay). */
  async regenerateCode(businessId: string): Promise<string> {
    const { data, error } = await this.db.rpc('regenerate_join_code', { p_business: businessId });
    if (error) throw teamError(error);
    return data as string;
  }

  async renameBusiness(businessId: string, name: string) {
    const { error } = await this.db.from('businesses').update({ name: name.trim() }).eq('id', businessId);
    if (error) throw teamError(error);
  }

  /** Members and their (non-deleted) shifts at the business from `sinceMs`, plus any open shift. */
  async teamData(businessId: string, sinceMs: number): Promise<{ members: Member[]; shifts: TeamShift[] }> {
    const [m, s] = await Promise.all([
      this.db.from('business_members').select('*').eq('business_id', businessId),
      this.db
        .from('shifts')
        .select('*')
        .eq('business_id', businessId)
        .eq('deleted', false)
        .or(`start_ms.gte.${sinceMs},end_ms.is.null`)
        .order('start_ms', { ascending: false })
        .limit(5000),
    ]);
    if (m.error) throw teamError(m.error);
    if (s.error) throw teamError(s.error);
    return {
      members: (m.data ?? []) as Member[],
      shifts: (s.data ?? []).map((r) => toTeamShift(r as ShiftRowT)),
    };
  }

  /** One employee's entries in a range, including pending deletions (for review). */
  async memberShifts(businessId: string, userId: string, fromMs: number, toMs: number): Promise<TeamShift[]> {
    const { data, error } = await this.db
      .from('shifts')
      .select('*')
      .eq('business_id', businessId)
      .eq('user_id', userId)
      .gte('start_ms', fromMs)
      .lt('start_ms', toMs)
      .or('deleted.eq.false,approval.eq.pending')
      .order('start_ms', { ascending: true })
      .limit(5000);
    if (error) throw teamError(error);
    return (data ?? []).map((r) => toTeamShift(r as ShiftRowT));
  }

  /** All changes waiting for the manager, oldest first. */
  async pendingShifts(businessId: string): Promise<TeamShift[]> {
    const { data, error } = await this.db
      .from('shifts')
      .select('*')
      .eq('business_id', businessId)
      .eq('approval', 'pending')
      .order('start_ms', { ascending: true })
      .limit(500);
    if (error) throw teamError(error);
    return (data ?? []).map((r) => toTeamShift(r as ShiftRowT));
  }

  /** Every employee's entries in a range (for reports). */
  async periodShifts(businessId: string, fromMs: number, toMs: number): Promise<TeamShift[]> {
    const { data, error } = await this.db
      .from('shifts')
      .select('*')
      .eq('business_id', businessId)
      .eq('deleted', false)
      .gte('start_ms', fromMs)
      .lt('start_ms', toMs)
      .limit(20000);
    if (error) throw teamError(error);
    return (data ?? []).map((r) => toTeamShift(r as ShiftRowT));
  }

  /** Pending changes per employee. */
  async pendingCounts(businessId: string): Promise<Record<string, number>> {
    const { data, error } = await this.db.from('shifts').select('user_id').eq('business_id', businessId).eq('approval', 'pending').limit(2000);
    if (error) return {};
    const out: Record<string, number> = {};
    for (const r of data ?? []) out[r.user_id] = (out[r.user_id] ?? 0) + 1;
    return out;
  }

  async approve(id: string) {
    const { error } = await this.db.rpc('approve_shift', { p_id: id });
    if (error) throw teamError(error);
  }

  async reject(id: string) {
    const { error } = await this.db.rpc('reject_shift', { p_id: id });
    if (error) throw teamError(error);
  }

  async editShift(id: string, start: number, end: number | null, breakMin?: number) {
    const args: Record<string, unknown> = { p_id: id, p_start: start, p_end: end };
    if (breakMin !== undefined) args.p_break = breakMin;
    const { error } = await this.db.rpc('manager_edit_shift', args);
    if (error) throw teamError(error);
  }

  async addMemberShift(businessId: string, userId: string, start: number, end: number, breakMin: number, note: string) {
    const { error } = await this.db.rpc('manager_add_shift', {
      p_business: businessId, p_user: userId, p_start: start, p_end: end, p_break: breakMin, p_note: note,
    });
    if (error) throw teamError(error);
  }

  async deleteMemberShift(id: string) {
    const { error } = await this.db.rpc('manager_delete_shift', { p_id: id });
    if (error) throw teamError(error);
  }

  /** Approves many changes in one call (falls back to one by one before SQL phase 10). */
  async approveMany(ids: string[]) {
    const { error } = await this.db.rpc('approve_shifts', { p_ids: ids });
    if (!error) return;
    if (!/could not find|does not exist/i.test(error.message)) throw teamError(error);
    for (const id of ids) await this.approve(id);
  }

  async setMonthApprovals(businessId: string, userIds: string[], month: string, approved: boolean) {
    const { error } = await this.db.rpc('set_month_approvals', { p_business: businessId, p_users: userIds, p_month: month, p_approved: approved });
    if (error) throw teamError(error);
  }

  async removeMember(businessId: string, userId: string, keepHistory: boolean) {
    const { error } = await this.db.rpc('remove_member', { p_business: businessId, p_user: userId, p_keep_history: keepHistory });
    if (error) throw teamError(error);
  }

  async setMemberPayRules(businessId: string, userId: string, rules: PayRules | null) {
    const { error } = await this.db.rpc('set_member_pay_rules', { p_business: businessId, p_user: userId, p_rules: rules });
    if (error) throw teamError(error);
  }

  /** Shares my bank details with every business I joined (null stops sharing). */
  async updateMyBank(bank: BankDetails | null) {
    const { error } = await this.db.rpc('update_my_bank', { p_bank: bank });
    if (error) throw teamError(error);
  }

  async setPayRules(businessId: string, rules: PayRules | null) {
    const { error } = await this.db.rpc('set_business_pay_rules', { p_business: businessId, p_rules: rules });
    if (error) throw teamError(error);
  }

  // ---- Correction requests ----

  async requestCorrection(businessId: string, month: string, message: string) {
    const { error } = await this.db.rpc('request_correction', { p_business: businessId, p_month: month, p_message: message });
    if (error) throw teamError(error);
  }

  async correctionRequests(businessId: string): Promise<CorrectionRequest[]> {
    const { data, error } = await this.db
      .from('correction_requests').select('*').eq('business_id', businessId).eq('status', 'open').order('created_at');
    if (error) return [];
    return (data ?? []) as CorrectionRequest[];
  }

  async myCorrectionRequests(): Promise<CorrectionRequest[]> {
    const { data, error } = await this.db
      .from('correction_requests').select('*').eq('user_id', this.sync.userId!).order('created_at', { ascending: false }).limit(50);
    if (error) return [];
    return (data ?? []) as CorrectionRequest[];
  }

  async resolveCorrection(id: number, unlock: boolean) {
    const { error } = await this.db.rpc('resolve_correction', { p_id: id, p_unlock: unlock });
    if (error) throw teamError(error);
  }

  // ---- Announcements ----

  async businessAnnouncements(businessIds: string[]): Promise<Announcement[]> {
    if (!businessIds.length) return [];
    const { data, error } = await this.db
      .from('business_announcements').select('*').in('business_id', businessIds).order('created_at', { ascending: false }).limit(30);
    if (error) return [];
    return (data ?? []) as Announcement[];
  }

  async postAnnouncement(businessId: string, message: string) {
    const { error } = await this.db.from('business_announcements').insert({ business_id: businessId, message: message.trim() });
    if (error) throw teamError(error);
  }

  async deleteAnnouncement(id: number) {
    const { error } = await this.db.from('business_announcements').delete().eq('id', id);
    if (error) throw teamError(error);
  }

  /** Secret for the background announcement check (null before SQL phase 12). */
  async myNotifyToken(): Promise<string | null> {
    const { data, error } = await this.db.rpc('my_notify_token');
    return error ? null : (data as string);
  }

  /** Announcements I dismissed on any device. */
  async readAnnouncementKeys(): Promise<string[]> {
    const { data, error } = await this.db.from('user_notify').select('read_keys').eq('user_id', this.sync.userId!).maybeSingle();
    return error ? [] : ((data?.read_keys as string[] | undefined) ?? []);
  }

  async markAnnouncementsRead(keys: string[]) {
    await this.db.rpc('mark_announcements_read', { p_keys: keys });
  }

  async appAnnouncements(): Promise<Announcement[]> {
    const { data, error } = await this.db.from('app_announcements').select('*').order('created_at', { ascending: false }).limit(20);
    if (error) return [];
    return (data ?? []) as Announcement[];
  }

  async postAppAnnouncement(message: string, t: AppTarget) {
    const row: Record<string, unknown> = { message: message.trim(), audience: t.audience };
    if (t.audience === 'business') Object.assign(row, { business_id: t.businessId, include_owner: !!t.includeOwner });
    if (t.audience === 'users') row.user_ids = t.userIds ?? [];
    const { error } = await this.db.from('app_announcements').insert(row);
    if (error) throw teamError(error);
  }

  async deleteAppAnnouncement(id: number) {
    const { error } = await this.db.from('app_announcements').delete().eq('id', id);
    if (error) throw teamError(error);
  }

  // ---- App config ----

  /** Readable without signing in (e.g. the minimum version). */
  async config(key: string): Promise<string | null> {
    const client = this.sync.client;
    if (!client) return null;
    const { data, error } = await client.from('app_config').select('value').eq('key', key).maybeSingle();
    if (error) return null;
    return (data?.value as string | undefined) ?? null;
  }

  async setConfig(key: string, value: string) {
    const { error } = await this.db.from('app_config').upsert({ key, value });
    if (error) throw teamError(error);
  }

  // ---- Work schedule ----

  async plans(businessId: string, fromDay: string, toDay: string): Promise<ShiftPlan[]> {
    const { data, error } = await this.db
      .from('shift_plans').select('*').eq('business_id', businessId).gte('day', fromDay).lte('day', toDay).order('day').order('start_time');
    if (error) throw teamError(error);
    return (data ?? []) as ShiftPlan[];
  }

  async myPlans(fromDay: string, toDay: string): Promise<ShiftPlan[]> {
    const { data, error } = await this.db
      .from('shift_plans').select('*').eq('user_id', this.sync.userId!).gte('day', fromDay).lte('day', toDay).order('day').order('start_time');
    if (error) return [];
    return (data ?? []) as ShiftPlan[];
  }

  async savePlan(p: Omit<ShiftPlan, 'id'> & { id?: string }) {
    const { error } = await this.db.from('shift_plans').upsert(p);
    if (error) throw teamError(error);
  }

  async deletePlan(id: string) {
    const { error } = await this.db.from('shift_plans').delete().eq('id', id);
    if (error) throw teamError(error);
  }

  async memberRates(businessId: string, userId: string): Promise<{ from: string; rate: number }[]> {
    const { data, error } = await this.db.from('business_members').select('rates').eq('business_id', businessId).eq('user_id', userId).maybeSingle();
    if (error) throw teamError(error);
    return ((data?.rates as { from: string; rate: number }[] | undefined) ?? []).map((r) => ({ from: r.from, rate: Number(r.rate) }));
  }

  async setMemberRate(businessId: string, userId: string, from: string, rate: number) {
    const { error } = await this.db.rpc('set_member_rate', { p_business: businessId, p_user: userId, p_from: from, p_rate: rate });
    if (error) throw teamError(error);
  }

  /** Approved months of a business, as "userId:YYYY-MM". */
  async approvedMonths(businessId: string): Promise<Set<string>> {
    const { data, error } = await this.db.from('month_approvals').select('user_id,month').eq('business_id', businessId);
    if (error) return new Set();
    return new Set((data ?? []).map((r) => `${r.user_id}:${r.month}`));
  }

  async setMonthApproval(businessId: string, userId: string, month: string, approved: boolean) {
    const { error } = await this.db.rpc('set_month_approval', { p_business: businessId, p_user: userId, p_month: month, p_approved: approved });
    if (error) throw teamError(error);
  }

  /** Employee side: months approved by managers, as "businessId:YYYY-MM". */
  async myLockedMonths(): Promise<string[]> {
    const { data, error } = await this.db.from('month_approvals').select('business_id,month').eq('user_id', this.sync.userId!);
    if (error) return [];
    return (data ?? []).map((r) => `${r.business_id}:${r.month}`);
  }

  /** The system admin approves who may open a business. */
  async isAdmin(): Promise<boolean> {
    const { data } = await this.db.from('app_admins').select('user_id').eq('user_id', this.sync.userId!).maybeSingle();
    return !!data;
  }

  async requestBusiness(name: string, displayName: string) {
    const { error } = await this.db.rpc('request_business', { p_name: name.trim(), p_display_name: displayName });
    if (error) throw teamError(error);
  }

  async myRequest(): Promise<BusinessRequest | null> {
    const { data } = await this.db.from('business_requests').select('*').eq('user_id', this.sync.userId!).maybeSingle();
    return (data as BusinessRequest | null) ?? null;
  }

  async listRequests(): Promise<BusinessRequest[]> {
    const { data, error } = await this.db.from('business_requests').select('*').order('created_at', { ascending: false });
    if (error) throw teamError(error);
    return ((data ?? []) as BusinessRequest[]).map((r) => ({ ...r, username: prettyUsername(r.username) }));
  }

  /** Admin overview of all businesses (aggregates only). */
  async adminBusinesses(): Promise<AdminBusiness[]> {
    const { data, error } = await this.db.rpc('admin_businesses');
    if (error) throw teamError(error);
    return ((data ?? []) as AdminBusiness[]).map((b) => ({ ...b, owner_username: prettyUsername(b.owner_username) }));
  }

  async adminCreateBusiness(name: string, ownerId: string | null): Promise<string> {
    const { data, error } = await this.db.rpc('admin_create_business', { p_name: name.trim(), p_owner: ownerId });
    if (error) throw teamError(error);
    return data as string;
  }

  async adminSetOwner(businessId: string, ownerId: string | null) {
    const { error } = await this.db.rpc('admin_set_business_owner', { p_business: businessId, p_owner: ownerId });
    if (error) throw teamError(error);
  }

  /** Adds an employee: links one of their employers (with its past hours), or creates a new one. */
  async adminAddMember(businessId: string, userId: string, rate: number, employerId: string | null = null) {
    const { error } = await this.db.rpc('admin_add_member', { p_business: businessId, p_user: userId, p_rate: rate, p_employer: employerId });
    if (error) throw teamError(error);
  }

  async adminUserEmployers(userId: string): Promise<UserEmployer[]> {
    const { data, error } = await this.db.rpc('admin_user_employers', { p_user: userId });
    if (error) throw teamError(error);
    return (data ?? []) as UserEmployer[];
  }

  /** Creates an account (regular sign-up on a separate client, so the admin stays signed in). */
  async adminCreateUser(username: string, displayName: string, password: string) {
    const email = toAuthEmail(username);
    const temp = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'tc-admin-create' },
    });
    const { data, error } = await temp.auth.signUp({ email, password, options: { data: { display_name: displayName.trim() } } });
    if (error) throw new Error(authMessage(error.message));
    if (!data.user || (data.user.identities && data.user.identities.length === 0)) throw new Error('שם המשתמש תפוס');
    await temp.auth.signOut({ scope: 'local' }).catch(() => {});
    await this.db.rpc('admin_note_user_created', { p_user: data.user.id });
  }

  async adminBusinessMembers(businessId: string): Promise<AdminMember[]> {
    const { data, error } = await this.db.rpc('admin_business_members', { p_business: businessId });
    if (error) throw teamError(error);
    return ((data ?? []) as AdminMember[]).map((m) => ({ ...m, username: prettyUsername(m.username) }));
  }

  async adminSetSuspended(businessId: string, suspended: boolean) {
    const { error } = await this.db.rpc('admin_set_business_suspended', { p_business: businessId, p_suspended: suspended });
    if (error) throw teamError(error);
  }

  /** Deletes the business; employees keep their hours as a personal employer. */
  async adminDeleteBusiness(businessId: string) {
    const { error } = await this.db.rpc('admin_delete_business', { p_business: businessId });
    if (error) throw teamError(error);
  }

  async adminUsers(): Promise<AdminUser[]> {
    const { data, error } = await this.db.rpc('admin_users');
    if (error) throw teamError(error);
    return ((data ?? []) as AdminUser[]).map((u) => ({ ...u, username: prettyUsername(u.username) }));
  }

  async adminStats(): Promise<AdminStats | null> {
    const { data, error } = await this.db.rpc('admin_stats');
    if (error) throw teamError(error);
    return ((data ?? [])[0] as AdminStats | undefined) ?? null;
  }

  async adminAudit(limit = 100): Promise<AuditEntry[]> {
    const { data, error } = await this.db.rpc('admin_audit_log', { p_limit: limit });
    if (error) throw teamError(error);
    return ((data ?? []) as AuditEntry[]).map((a) => ({ ...a, admin_username: prettyUsername(a.admin_username) }));
  }

  async adminResetPassword(userId: string, password: string) {
    const { error } = await this.db.rpc('admin_reset_password', { p_user: userId, p_password: password });
    if (error) throw teamError(error);
  }

  /** Manager: new password for an employee of the business. */
  async managerResetPassword(businessId: string, userId: string, password: string) {
    const { error } = await this.db.rpc('manager_reset_password', { p_business: businessId, p_user: userId, p_password: password });
    if (error) throw teamError(error);
  }

  async adminSetBlocked(userId: string, blocked: boolean) {
    const { error } = await this.db.rpc('admin_set_user_blocked', { p_user: userId, p_blocked: blocked });
    if (error) throw teamError(error);
  }

  async adminDeleteUser(userId: string) {
    const { error } = await this.db.rpc('admin_delete_user', { p_user: userId });
    if (error) throw teamError(error);
  }

  /** Records that this user opened the app (for the admin's activity and version view). */
  async touchPresence(version: string, platform: string) {
    await this.db.rpc('touch_presence', { p_version: version, p_platform: platform });
  }

  async decideRequest(userId: string, approve: boolean) {
    const { error } = await this.db.rpc('decide_business_request', { p_user: userId, p_approve: approve });
    if (error) throw teamError(error);
  }

  /** Secret for the background pending-count check (owner only). */
  async notifyToken(businessId: string): Promise<string | null> {
    const { data, error } = await this.db.from('business_secrets').select('notify_token').eq('business_id', businessId).maybeSingle();
    if (error) return null;
    return (data?.notify_token as string | undefined) ?? null;
  }

  /** Last entry per member (for "last seen"). */
  async lastSeen(businessId: string): Promise<Record<string, number>> {
    const { data, error } = await this.db
      .from('shifts')
      .select('user_id,end_ms,start_ms')
      .eq('business_id', businessId)
      .eq('deleted', false)
      .order('start_ms', { ascending: false })
      .limit(500);
    if (error) throw teamError(error);
    const out: Record<string, number> = {};
    for (const r of data ?? []) {
      const t = Number(r.end_ms ?? r.start_ms);
      if (!(r.user_id in out)) out[r.user_id] = t;
    }
    return out;
  }

  /** Live updates for the team screen. */
  /** One realtime channel per business, shared by every screen that listens. */
  private channels = new Map<string, { ch: RealtimeChannel; listeners: Set<() => void> }>();

  subscribe(businessId: string, onChange: () => void): () => void {
    const client = this.sync.client;
    if (!client) return () => {};
    let entry = this.channels.get(businessId);
    if (!entry) {
      const listeners = new Set<() => void>();
      const fire = () => listeners.forEach((l) => l());
      const ch: RealtimeChannel = client
        .channel('team-' + businessId)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'shifts', filter: `business_id=eq.${businessId}` }, fire)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'business_members', filter: `business_id=eq.${businessId}` }, fire)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'month_approvals', filter: `business_id=eq.${businessId}` }, fire)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'correction_requests', filter: `business_id=eq.${businessId}` }, fire)
        .subscribe();
      entry = { ch, listeners };
      this.channels.set(businessId, entry);
    }
    entry.listeners.add(onChange);
    return () => {
      const e = this.channels.get(businessId);
      if (!e) return;
      e.listeners.delete(onChange);
      if (e.listeners.size === 0) {
        this.channels.delete(businessId);
        void client.removeChannel(e.ch);
      }
    };
  }
}
