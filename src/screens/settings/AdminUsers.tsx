import { Ban, CirclePlay, Clock, Inbox, KeyRound, Moon, Search, ShieldCheck, Smartphone, Trash2, User } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart } from '../../components/BarChart';
import { Modal, useDialogs } from '../../components/Dialogs';
import { Group, Row, SubHeader } from '../../components/SettingsList';
import { useSync, useTeam } from '../../data/context';
import type { AdminBusiness, AdminStats, AdminUser, AuditEntry, BusinessRequest } from '../../data/team';
import { isNewer } from '../../native/update';
import { formatDate, HEB_MONTHS } from '../../domain/calc';
import type { Point } from '../../domain/stats';

/** "לפני 5 דק׳" style relative time. */
export function ago(iso: string | null | undefined): string {
  if (!iso) return '';
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 2) return 'עכשיו';
  if (min < 60) return `לפני ${min} דק׳`;
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? 'לפני שעה' : `לפני ${h} שעות`;
  const d = Math.round(h / 24);
  if (d < 30) return d === 1 ? 'אתמול' : `לפני ${d} ימים`;
  return formatDate(Date.parse(iso));
}

const platformLabel = (p: string) => (p === 'android' ? 'אנדרואיד' : p === 'web' ? 'דפדפן' : p);

function useLoad<T>(fn: () => Promise<T>, init: T) {
  const { toast } = useDialogs();
  const [data, setData] = useState<T>(init);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    try {
      setData(await fn());
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fn]);
  useEffect(() => void reload(), [reload]);
  return { data, loading, reload };
}

// ---- Users ----------------------------------------------------------------

export function UsersTab({ onDetail }: { onDetail: (open: boolean) => void }) {
  const team = useTeam();
  const fetchUsers = useCallback(() => (team ? team.adminUsers() : Promise.resolve([])), [team]);
  const { data: users, loading, reload } = useLoad<AdminUser[]>(fetchUsers, []);
  const [q, setQ] = useState('');
  const [openId, setOpenIdRaw] = useState<string | null>(null);
  const setOpenId = (id: string | null) => {
    setOpenIdRaw(id);
    onDetail(!!id);
  };

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return users;
    return users.filter((u) =>
      [u.username, u.display_name, u.owned_business, u.member_of].some((v) => (v ?? '').toLowerCase().includes(t)),
    );
  }, [users, q]);

  const opened = users.find((u) => u.id === openId);
  if (opened) return <UserView u={opened} onBack={() => setOpenId(null)} onChanged={reload} />;

  const sub = (u: AdminUser) =>
    [
      u.username,
      u.owned_business ? `מנהל ${u.owned_business}` : '',
      u.member_of ? `עובד ב${u.member_of}` : '',
      u.last_seen ? `נכנס ${ago(u.last_seen)}` : u.last_sign_in_at ? `התחבר ${ago(u.last_sign_in_at)}` : '',
      u.app_version ? `${u.app_version} · ${platformLabel(u.platform)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');

  return (
    <>
      <label className="admin-search">
        <Search size={16} />
        <input type="search" placeholder="חיפוש לפי שם, משתמש או עסק" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {loading && <p className="muted center">טוען…</p>}
      <Group title={`משתמשים · ${shown.length}`}>
        {!loading && shown.length === 0 && <div className="sgroup-pad muted">לא נמצאו משתמשים.</div>}
        {shown.map((u) => (
          <Row
            key={u.id}
            icon={u.blocked ? Ban : u.is_admin ? ShieldCheck : User}
            color={u.blocked ? '#dc2626' : undefined}
            title={`${u.display_name || u.username}${u.blocked ? ' · חסום' : ''}`}
            sub={sub(u)}
            onClick={() => setOpenId(u.id)}
          />
        ))}
      </Group>
    </>
  );
}

function UserView({ u, onBack, onChanged }: { u: AdminUser; onBack: () => void; onChanged: () => Promise<void> }) {
  const team = useTeam();
  const { sync } = useSync();
  const { toast, confirm } = useDialogs();
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState(false);
  const self = sync?.userId === u.id;

  const run = async (fn: () => Promise<void>, done: string) => {
    if (!team) return;
    setBusy(true);
    try {
      await fn();
      toast(done);
      await onChanged();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleBlock = async () => {
    const ok = await confirm({
      title: u.blocked ? 'ביטול חסימה' : 'חסימת משתמש',
      message: u.blocked
        ? `לבטל את החסימה של ${u.display_name || u.username}? הוא יוכל להתחבר שוב.`
        : `לחסום את ${u.display_name || u.username}? הוא ינותק, לא יוכל להתחבר ולא יוכל לסנכרן. הנתונים שלו נשמרים.`,
      confirmText: u.blocked ? 'ביטול חסימה' : 'חסימה',
      danger: !u.blocked,
    });
    if (ok) await run(() => team!.adminSetBlocked(u.id, !u.blocked), u.blocked ? 'החסימה בוטלה' : 'המשתמש נחסם');
  };

  const remove = async () => {
    const ok = await confirm({
      title: 'מחיקת משתמש',
      message: (
        <>
          <p>למחוק לצמיתות את החשבון של {u.display_name || u.username}?</p>
          <p>
            כל המעסיקים והרישומים שלו ({u.entries}) יימחקו מהענן.
            {u.owned_business ? ` גם העסק "${u.owned_business}" יימחק — העובדים בו נשארים עם השעות שלהם.` : ''}
          </p>
        </>
      ),
      checkboxLabel: 'אני מבין/ה שלא ניתן לשחזר את החשבון',
      confirmText: 'מחיקה סופית',
      danger: true,
    });
    if (!ok || !team) return;
    setBusy(true);
    try {
      await team.adminDeleteUser(u.id);
      toast('המשתמש נמחק');
      onBack();
      await onChanged();
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };

  return (
    <>
      <SubHeader title={u.display_name || u.username} onBack={onBack} backLabel="משתמשים" />
      {u.blocked && <p className="managed-note">המשתמש חסום.</p>}
      <Group title="פרטים">
        <Row title="שם משתמש" sub={u.username} />
        {u.is_admin && <Row title="תפקיד" sub="מנהל מערכת" />}
        <Row title="נרשם" sub={formatDate(Date.parse(u.created_at))} />
        <Row title="פתח את האפליקציה" sub={u.last_seen ? ago(u.last_seen) : 'לא ידוע'} />
        <Row title="התחבר" sub={u.last_sign_in_at ? ago(u.last_sign_in_at) : 'לא ידוע'} />
        <Row title="רישום אחרון" sub={u.last_entry ? ago(u.last_entry) : 'אין רישומים'} />
        <Row icon={Smartphone} color="#64748b" title="גרסה" sub={u.app_version ? `${u.app_version} · ${platformLabel(u.platform)}` : 'לא ידוע (גרסה ישנה)'} />
        <Row title="עסקים" sub={[u.owned_business ? `מנהל: ${u.owned_business}` : '', u.member_of ? `עובד: ${u.member_of}` : ''].filter(Boolean).join(' · ') || 'ללא'} />
        <Row title="נתונים" sub={`${u.employers} מעסיקים · ${u.entries} רישומים`} />
      </Group>
      {!self && (
        <Group title="פעולות">
          <Row icon={KeyRound} color="#0284c7" title="איפוס סיסמה" onClick={busy ? undefined : () => setResetting(true)} chevron={false} />
          <Row
            icon={u.blocked ? CirclePlay : Ban}
            color={u.blocked ? '#0d9488' : '#d97706'}
            title={u.blocked ? 'ביטול חסימה' : 'חסימת משתמש'}
            onClick={busy ? undefined : toggleBlock}
            chevron={false}
          />
          <Row icon={Trash2} color="#dc2626" title="מחיקת משתמש" danger onClick={busy ? undefined : remove} chevron={false} />
        </Group>
      )}
      {resetting && <ResetPasswordDialog u={u} onClose={() => setResetting(false)} />}
    </>
  );
}

function ResetPasswordDialog({ u, onClose }: { u: AdminUser; onClose: () => void }) {
  const team = useTeam();
  const { toast } = useDialogs();
  const [pw, setPw] = useState(() => Math.random().toString(36).slice(2, 10));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!team) return;
    setBusy(true);
    try {
      await team.adminResetPassword(u.id, pw);
      toast('הסיסמה עודכנה — מסור אותה למשתמש');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };
  return (
    <Modal title={`איפוס סיסמה · ${u.username}`} onClose={onClose}>
      <div className="form">
        <label>
          סיסמה חדשה
          <input dir="ltr" value={pw} onChange={(e) => setPw(e.target.value)} />
        </label>
        <p className="muted small-text">מסור למשתמש את הסיסמה. הוא יוכל לשנות אותה בפרופיל.</p>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy || pw.length < 6} onClick={save}>{busy ? '…' : 'איפוס'}</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

// ---- Dashboard ----------------------------------------------------------------

interface DashData {
  stats: AdminStats | null;
  requests: BusinessRequest[];
  businesses: AdminBusiness[];
  users: AdminUser[];
  audit: AuditEntry[];
}

/** Main admin screen: key numbers, what needs attention, trends and recent activity. */
export function DashboardTab({ go }: { go: (tab: 'businesses' | 'users' | 'audit') => void }) {
  const team = useTeam();
  const fetchAll = useCallback(async (): Promise<DashData> => {
    if (!team) return { stats: null, requests: [], businesses: [], users: [], audit: [] };
    const [stats, requests, businesses, users, audit] = await Promise.all([
      team.adminStats(),
      team.listRequests(),
      team.adminBusinesses(),
      team.adminUsers(),
      team.adminAudit(5),
    ]);
    return { stats, requests, businesses, users, audit };
  }, [team]);
  const { data, loading } = useLoad<DashData>(fetchAll, { stats: null, requests: [], businesses: [], users: [], audit: [] });
  if (loading) return <p className="muted center">טוען…</p>;
  const s = data.stats;
  if (!s) return null;

  const points = (key: 'users' | 'entries'): Point[] =>
    (s.monthly ?? []).map((m) => {
      const [y, mo] = m.month.split('-').map(Number);
      return { key: m.month, label: HEB_MONTHS[mo - 1].slice(0, 3), title: `${HEB_MONTHS[mo - 1]} ${y}`, hours: m[key], wage: 0 };
    });
  const tiles: [string, number, string?][] = [
    ['משתמשים', s.users, s.new_30d ? `+${s.new_30d} ב־30 יום` : undefined],
    ['פעילים השבוע', s.active_7d, `${s.active_30d} בחודש`],
    ['עובדים עכשיו', s.working_now],
    ['רישומים השבוע', s.entries_7d, `${s.entries_30d} בחודש`],
    ['עסקים', s.businesses, s.suspended ? `${s.suspended} מושבתים` : undefined],
    ['חסומים', s.blocked],
  ];

  // What needs the admin's attention.
  const DAY = 86_400_000;
  const pendingReqs = data.requests.filter((r) => r.status === 'pending');
  const withPending = data.businesses.filter((b) => b.pending > 0 && !b.suspended_at);
  const suspended = data.businesses.filter((b) => b.suspended_at);
  const idle = data.businesses.filter(
    (b) => !b.suspended_at && Date.now() - Date.parse(b.last_activity ?? b.created_at) > 14 * DAY,
  );
  const outdated = data.users.filter((u) => u.app_version && isNewer(__APP_VERSION__, u.app_version));
  const blocked = data.users.filter((u) => u.blocked);
  const names = (xs: { name: string }[]) => xs.map((x) => x.name).join(', ');
  const attention: { key: string; icon: typeof Ban; color: string; title: string; sub: string; tab: 'businesses' | 'users' }[] = [
    ...(pendingReqs.length ? [{ key: 'req', icon: Inbox, color: '#d97706', title: `${pendingReqs.length} בקשות לפתיחת עסק`, sub: names(pendingReqs), tab: 'businesses' as const }] : []),
    ...(withPending.length ? [{ key: 'pend', icon: Clock, color: '#0284c7', title: `${withPending.length} עסקים עם שינויים שממתינים למנהל`, sub: withPending.map((b) => `${b.name} (${b.pending})`).join(', '), tab: 'businesses' as const }] : []),
    ...(idle.length ? [{ key: 'idle', icon: Moon, color: '#64748b', title: `${idle.length} עסקים ללא פעילות שבועיים`, sub: names(idle), tab: 'businesses' as const }] : []),
    ...(suspended.length ? [{ key: 'susp', icon: Ban, color: '#dc2626', title: `${suspended.length} עסקים מושבתים`, sub: names(suspended), tab: 'businesses' as const }] : []),
    ...(outdated.length ? [{ key: 'old', icon: Smartphone, color: '#7c3aed', title: `${outdated.length} משתמשים בגרסה ישנה`, sub: outdated.map((u) => `${u.display_name || u.username} (${u.app_version})`).join(', '), tab: 'users' as const }] : []),
    ...(blocked.length ? [{ key: 'blk', icon: Ban, color: '#dc2626', title: `${blocked.length} משתמשים חסומים`, sub: blocked.map((u) => u.display_name || u.username).join(', '), tab: 'users' as const }] : []),
  ];
  const recentUsers = data.users.filter((u) => u.last_seen).slice(0, 5);

  return (
    <div className="admin-dash">
      <div className="admin-tiles">
        {tiles.map(([label, v, sub]) => (
          <div key={label} className="admin-tile">
            <small>{label}</small>
            <b>{v}</b>
            {sub && <span>{sub}</span>}
          </div>
        ))}
      </div>
      <div className="admin-cols">
        <Group title="דורש טיפול">
          {attention.length === 0 && <div className="sgroup-pad muted">הכל תקין ✓</div>}
          {attention.map((a) => (
            <Row key={a.key} icon={a.icon} color={a.color} title={a.title} sub={a.sub} onClick={() => go(a.tab)} />
          ))}
        </Group>
        <Group title="פעילות אחרונה">
          {recentUsers.length === 0 && <div className="sgroup-pad muted">עדיין אין נתונים.</div>}
          {recentUsers.map((u) => (
            <Row key={u.id} icon={User} title={u.display_name || u.username} sub={`נכנס ${ago(u.last_seen)}${u.app_version ? ` · ${u.app_version}` : ''}`} onClick={() => go('users')} />
          ))}
        </Group>
        <Group title="רישומים חדשים לפי חודש">
          <div className="sgroup-pad">
            <BarChart points={points('entries')} value={(p) => p.hours} format={(v) => `${v} רישומים`} labelEvery={1} />
          </div>
        </Group>
        <Group title="משתמשים חדשים לפי חודש">
          <div className="sgroup-pad">
            <BarChart points={points('users')} value={(p) => p.hours} format={(v) => `${v} משתמשים`} labelEvery={1} color="#6366f1" />
          </div>
        </Group>
        <Group title="גרסאות מותקנות">
          {s.versions.length === 0 && <div className="sgroup-pad muted">עדיין אין נתונים — מתעדכן כשמשתמשים פותחים את האפליקציה.</div>}
          {s.versions.map((v) => (
            <Row key={`${v.version}-${v.platform}`} icon={Smartphone} color="#64748b" title={`${v.version || 'לא ידוע'} · ${platformLabel(v.platform)}`} right={<b>{v.users}</b>} />
          ))}
        </Group>
        <Group title="פעולות אחרונות">
          {data.audit.length === 0 && <div className="sgroup-pad muted">עדיין אין פעולות.</div>}
          {data.audit.map((a, i) => (
            <Row key={i} title={`${ACTIONS[a.action] ?? a.action}${a.target_name ? ` · ${a.target_name}` : ''}`} sub={ago(a.at)} onClick={() => go('audit')} />
          ))}
        </Group>
      </div>
      <p className="muted small-text">גרסה ופעילות נאספות מגרסה 0.6.2 ואילך.</p>
    </div>
  );
}

// ---- Audit log --------------------------------------------------------------

const ACTIONS: Record<string, string> = {
  approve_business: 'אישור פתיחת עסק',
  reject_business: 'דחיית בקשת עסק',
  suspend_business: 'השבתת עסק',
  resume_business: 'הפעלת עסק מחדש',
  delete_business: 'מחיקת עסק',
  reset_password: 'איפוס סיסמה',
  block_user: 'חסימת משתמש',
  unblock_user: 'ביטול חסימה',
  delete_user: 'מחיקת משתמש',
};

export function AuditTab() {
  const team = useTeam();
  const fetchLog = useCallback(() => (team ? team.adminAudit(200) : Promise.resolve([])), [team]);
  const { data: log, loading } = useLoad<AuditEntry[]>(fetchLog, []);
  return (
    <>
      {loading && <p className="muted center">טוען…</p>}
      <Group title="פעולות מנהל מערכת">
        {!loading && log.length === 0 && <div className="sgroup-pad muted">עדיין אין פעולות.</div>}
        {log.map((a, i) => (
          <Row
            key={i}
            title={`${ACTIONS[a.action] ?? a.action}${a.target_name ? ` · ${a.target_name}` : ''}`}
            sub={[new Date(a.at).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }), a.admin_username, a.details].filter(Boolean).join(' · ')}
          />
        ))}
      </Group>
    </>
  );
}
