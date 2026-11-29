import type { RealtimeChannel } from '@supabase/supabase-js';
import type { SyncAdapter } from './syncAdapter';

export interface Business {
  id: string;
  name: string;
  join_code: string;
  owner_id: string;
}

export interface Member {
  user_id: string;
  display_name: string;
  nickname: string;
  status: 'active' | 'left';
  joined_at: string;
}

export interface TeamShift {
  id: string;
  user_id: string;
  start: number;
  end: number | null;
  rate: number;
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
  if (m.includes('already owns')) return new Error('כבר יש לך עסק');
  if (m.includes('owner cannot join')) return new Error('זה העסק שלך — אין צורך להצטרף');
  if (m.includes('not signed in')) return new Error('יש להתחבר לחשבון קודם');
  if (m.includes('does not exist') || m.includes('could not find')) return new Error('תכונת העסקים עוד לא הופעלה בשרת (חסר SQL)');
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
    const { data, error } = await this.db.from('businesses').select('id,name,join_code,owner_id').eq('owner_id', this.sync.userId!).maybeSingle();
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

  async renameBusiness(businessId: string, name: string) {
    const { error } = await this.db.from('businesses').update({ name: name.trim() }).eq('id', businessId);
    if (error) throw teamError(error);
  }

  /** Members and their (non-deleted) shifts at the business from `sinceMs`, plus any open shift. */
  async teamData(businessId: string, sinceMs: number): Promise<{ members: Member[]; shifts: TeamShift[] }> {
    const [m, s] = await Promise.all([
      this.db.from('business_members').select('user_id,display_name,nickname,status,joined_at').eq('business_id', businessId),
      this.db
        .from('shifts')
        .select('id,user_id,start_ms,end_ms,rate')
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
      shifts: (s.data ?? []).map((r: { id: string; user_id: string; start_ms: number; end_ms: number | null; rate: number }) => ({
        id: r.id,
        user_id: r.user_id,
        start: Number(r.start_ms),
        end: r.end_ms === null ? null : Number(r.end_ms),
        rate: Number(r.rate),
      })),
    };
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
  subscribe(businessId: string, onChange: () => void): () => void {
    const client = this.sync.client;
    if (!client) return () => {};
    const ch: RealtimeChannel = client
      .channel('team-' + businessId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shifts', filter: `business_id=eq.${businessId}` }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'business_members', filter: `business_id=eq.${businessId}` }, onChange)
      .subscribe();
    return () => void client.removeChannel(ch);
  }
}
