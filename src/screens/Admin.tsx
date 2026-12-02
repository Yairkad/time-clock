import { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart } from '../components/BarChart';
import { Modal, useDialogs } from '../components/Dialogs';
import { Group, Row, SubHeader } from '../components/SettingsList';
import { useSync, useTeam } from '../data/context';
import { AdminUsersTools } from './settings/AdminSettings';
import type { AdminBusiness, AdminMember, AdminStats, AdminUser, AuditEntry, BusinessRequest, UserEmployer } from '../data/team';
import { useCached } from '../data/useCached';
import { formatDate, HEB_MONTHS, weekdayHe } from '../domain/calc';
import type { Point } from '../domain/stats';
import { isNewer } from '../native/update';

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

/** Before the server update that adds owner_id, every business has a manager. */
const hasOwner = (b: AdminBusiness) => (b.owner_id !== undefined ? !!b.owner_id : !!b.owner_username);
const platformLabel = (p: string) => (p === 'android' ? 'אנדרואיד' : p === 'web' ? 'דפדפן' : p);
const hm = (iso: string) => new Date(iso).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false });

const ACTIONS: Record<string, string> = {
  approve_business: 'אישור עסק',
  reject_business: 'דחיית בקשת עסק',
  suspend_business: 'השבתת עסק',
  resume_business: 'הפעלת עסק',
  delete_business: 'מחיקת עסק',
  reset_password: 'איפוס סיסמה',
  block_user: 'חסימת משתמש',
  unblock_user: 'ביטול חסימה',
  delete_user: 'מחיקת משתמש',
  create_user: 'הוספת משתמש',
  create_business: 'הקמת עסק',
  set_owner: 'הגדרת מנהל',
  remove_owner: 'הסרת מנהל',
  add_member: 'צירוף עובד',
  owner_delete_business: 'מחיקת עסק ע״י המנהל',
};

// Shared cached data ---------------------------------------------------------

function useUsers() {
  const team = useTeam();
  return useCached('admin:users', () => team!.adminUsers(), [] as AdminUser[]);
}
function useBusinesses() {
  const team = useTeam();
  return useCached(
    'admin:businesses',
    async () => {
      const [requests, businesses] = await Promise.all([team!.listRequests(), team!.adminBusinesses()]);
      return { requests, businesses };
    },
    { requests: [] as BusinessRequest[], businesses: [] as AdminBusiness[] },
  );
}

function useDecide(reload: () => Promise<void>) {
  const team = useTeam();
  const { toast, confirm } = useDialogs();
  return async (r: BusinessRequest, approve: boolean) => {
    const ok = await confirm({
      title: approve ? 'אישור פתיחת עסק' : 'דחיית הבקשה',
      message: `${approve ? 'לאשר' : 'לדחות'} את הבקשה של ${r.display_name || r.username} לפתוח את "${r.name}"?`,
      confirmText: approve ? 'אישור' : 'דחייה',
      danger: !approve,
    });
    if (!ok || !team) return;
    try {
      await team.decideRequest(r.user_id, approve);
      toast(approve ? 'העסק נפתח' : 'הבקשה נדחתה');
      await reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
}

function RequestActions({ r, decide }: { r: BusinessRequest; decide: (r: BusinessRequest, ok: boolean) => void }) {
  return (
    <span className="req-actions">
      <button className="btn small-btn primary" onClick={() => decide(r, true)}>אישור</button>
      <button className="btn small-btn" onClick={() => decide(r, false)}>דחייה</button>
    </span>
  );
}

// ---- לוח בקרה ----------------------------------------------------------------

export function AdminDashboard({ go }: { go: (r: string) => void }) {
  const team = useTeam();
  const { sync } = useSync();
  const s = useCached('admin:stats', () => team!.adminStats(), null as AdminStats | null);
  const biz = useBusinesses();
  const users = useUsers();
  const audit = useCached('admin:audit5', () => team!.adminAudit(3), [] as AuditEntry[]);
  const [series, setSeries] = useState<'entries' | 'users'>('entries');
  const decide = useDecide(async () => {
    await Promise.all([biz.reload(), s.reload(), audit.reload()]);
  });
  const me = users.data.find((u) => u.id === sync?.userId);
  const st = s.data;

  const points: Point[] = (st?.monthly ?? []).map((m) => {
    const [y, mo] = m.month.split('-').map(Number);
    return { key: m.month, label: HEB_MONTHS[mo - 1].slice(0, 3), title: `${HEB_MONTHS[mo - 1]} ${y}`, hours: m[series], wage: 0 };
  });

  const DAY = 86_400_000;
  const pendingReqs = biz.data.requests.filter((r) => r.status === 'pending');
  const withPending = biz.data.businesses.filter((b) => b.pending > 0 && !b.suspended_at);
  const idle = biz.data.businesses.filter((b) => !b.suspended_at && Date.now() - Date.parse(b.last_activity ?? b.created_at) > 14 * DAY);
  const suspended = biz.data.businesses.filter((b) => b.suspended_at);
  const outdated = users.data.filter((u) => u.app_version && isNewer(__APP_VERSION__, u.app_version));
  const blocked = users.data.filter((u) => u.blocked);
  const nameOf = (u: AdminUser) => u.display_name || u.username;
  const notes: { key: string; title: string; sub: string; to: string }[] = [
    ...(withPending.length ? [{ key: 'p', title: `${withPending.length} עסקים עם שינויים שממתינים למנהל`, sub: withPending.map((b) => `${b.name} (${b.pending})`).join(', '), to: 'businesses' }] : []),
    ...(idle.length ? [{ key: 'i', title: `${idle.length} עסקים ללא פעילות שבועיים`, sub: idle.map((b) => b.name).join(', '), to: 'businesses' }] : []),
    ...(suspended.length ? [{ key: 's', title: `${suspended.length} עסקים מושבתים`, sub: suspended.map((b) => b.name).join(', '), to: 'businesses' }] : []),
    ...(outdated.length ? [{ key: 'o', title: `${outdated.length} משתמשים בגרסה ישנה`, sub: outdated.map(nameOf).join(', '), to: 'users?f=old' }] : []),
    ...(blocked.length ? [{ key: 'b', title: `${blocked.length} משתמשים חסומים`, sub: blocked.map(nameOf).join(', '), to: 'users?f=blocked' }] : []),
  ];
  const nothing = !pendingReqs.length && !notes.length;

  return (
    <div className="settings2 admin">
      <div className="page-head">
        <h2>שלום{me?.display_name ? ` ${me.display_name}` : ''}</h2>
        <span className="muted">{new Date().toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      </div>
      {st && (
        <div className="admin-tiles four">
          <div className="admin-tile"><small>משתמשים</small><b>{st.users}</b>{st.new_30d > 0 && <span>+{st.new_30d} ב־30 יום</span>}</div>
          <div className="admin-tile"><small>פעילים השבוע</small><b>{st.active_7d}</b><span>{st.active_30d} בחודש</span></div>
          <div className="admin-tile"><small>עסקים</small><b>{st.businesses}</b>{st.suspended > 0 && <span>{st.suspended} מושבתים</span>}</div>
          <div className="admin-tile"><small>עובדים עכשיו</small><b>{st.working_now}</b></div>
        </div>
      )}
      {s.loading && <p className="muted center">טוען…</p>}
      <div className="admin-cols">
        <div>
          <Group title="דורש טיפול">
            {nothing && !biz.loading && <div className="sgroup-pad muted">אין משהו שדורש טיפול.</div>}
            {pendingReqs.map((r) => (
              <Row key={r.user_id} title={`בקשה לפתיחת עסק: ${r.name}`} sub={`${r.display_name || r.username} · ${ago(r.created_at)}`} right={<RequestActions r={r} decide={decide} />} />
            ))}
            {notes.map((n) => (
              <Row key={n.key} title={n.title} sub={n.sub} onClick={() => go(n.to)} />
            ))}
          </Group>
          <Group title="פעולות אחרונות" action={{ label: 'ליומן המלא', onClick: () => go('audit') }}>
            {audit.data.length === 0 && !audit.loading && <div className="sgroup-pad muted">עדיין אין פעולות.</div>}
            {audit.data.map((a, i) => (
              <Row key={i} title={`${ACTIONS[a.action] ?? a.action}${a.target_name ? ` · ${a.target_name}` : ''}`} right={<small className="muted">{ago(a.at)}</small>} />
            ))}
          </Group>
        </div>
        {st && (
          <Group title="פעילות לפי חודש">
            <div className="sgroup-pad">
              <div className="segmented small">
                <button className={series === 'entries' ? 'on' : ''} onClick={() => setSeries('entries')}>רישומים</button>
                <button className={series === 'users' ? 'on' : ''} onClick={() => setSeries('users')}>משתמשים חדשים</button>
              </div>
              <BarChart points={points} value={(p) => p.hours} format={(v) => `${v} ${series === 'entries' ? 'רישומים' : 'משתמשים'}`} labelEvery={1} height={150} />
            </div>
          </Group>
        )}
      </div>
    </div>
  );
}

// ---- יומן פעולות ---------------------------------------------------------------

export function AdminAudit({ go }: { go: (r: string) => void }) {
  const team = useTeam();
  const { data, loading } = useCached('admin:audit', () => team!.adminAudit(300), [] as AuditEntry[]);
  const days = useMemo(() => {
    const out: { label: string; items: AuditEntry[] }[] = [];
    const today = new Date().toDateString();
    const yesterday = new Date(Date.now() - 86_400_000).toDateString();
    for (const a of data) {
      const d = new Date(a.at).toDateString();
      const label = d === today ? 'היום' : d === yesterday ? 'אתמול' : `${weekdayHe(Date.parse(a.at))} ${formatDate(Date.parse(a.at))}`;
      if (out.at(-1)?.label !== label) out.push({ label, items: [] });
      out.at(-1)!.items.push(a);
    }
    return out;
  }, [data]);
  return (
    <div className="settings2 admin">
      <SubHeader title="יומן פעולות" onBack={() => go('dash')} backLabel="לוח בקרה" />
      {loading && <p className="muted center">טוען…</p>}
      {!loading && data.length === 0 && <p className="muted center">עדיין אין פעולות.</p>}
      {days.map((d) => (
        <Group key={d.label} title={d.label}>
          {d.items.map((a, i) => (
            <div key={i} className="audit-row">
              <span>{ACTIONS[a.action] ?? a.action}{a.target_name && <> · <b>{a.target_name}</b></>}</span>
              <time>{hm(a.at)}</time>
            </div>
          ))}
        </Group>
      ))}
    </div>
  );
}

// ---- עסקים -----------------------------------------------------------------

export function AdminBusinesses({ path, go }: { path: string; go: (r: string) => void }) {
  const { data, loading, reload } = useBusinesses();
  const decide = useDecide(reload);
  const [creating, setCreating] = useState(false);
  const [bq, setBq] = useState('');
  const openId = path.split('/')[1];
  const opened = data.businesses.find((b) => b.id === openId);
  if (openId && opened) return <BusinessView b={opened} onBack={() => go('businesses')} onChanged={reload} />;

  const pending = data.requests.filter((r) => r.status === 'pending');
  const done = data.requests.filter((r) => r.status !== 'pending');
  const t = bq.trim().toLowerCase();
  const shownBiz = data.businesses.filter((b) => !t || [b.name, b.owner_name, b.owner_username, b.join_code].some((v) => (v ?? '').toLowerCase().includes(t)));

  return (
    <div className="settings2 admin">
      <div className="page-head">
        <h2>עסקים · {data.businesses.length}</h2>
        <button className="btn small-btn primary" onClick={() => setCreating(true)}>עסק חדש</button>
      </div>
      {creating && <CreateBusinessDialog onClose={() => setCreating(false)} onDone={(id) => { setCreating(false); void reload().then(() => go(`businesses/${id}`)); }} />}
      {loading && <p className="muted center">טוען…</p>}
      {pending.length > 0 && (
        <Group title={`בקשות ממתינות · ${pending.length}`}>
          {pending.map((r) => (
            <Row key={r.user_id} title={r.name} sub={`${r.display_name || r.username} · ${ago(r.created_at)}`} right={<RequestActions r={r} decide={decide} />} />
          ))}
        </Group>
      )}
      {data.businesses.length > 5 && (
        <input className="admin-search" type="search" placeholder="חיפוש עסק, מנהל או קוד" value={bq} onChange={(e) => setBq(e.target.value)} />
      )}
      <Group>
        {!loading && data.businesses.length === 0 && <div className="sgroup-pad muted">עדיין אין עסקים.</div>}
        {!loading && data.businesses.length > 0 && shownBiz.length === 0 && <div className="sgroup-pad muted">לא נמצאו עסקים.</div>}
        {shownBiz.map((b) => (
          <Row
            key={b.id}
            title={<>{b.name}{b.suspended_at && <span className="tag bad">מושבת</span>}{b.pending > 0 && <span className="tag warn">{b.pending} ממתינים</span>}</>}
            sub={[
              hasOwner(b) ? b.owner_name || b.owner_username : 'ללא מנהל',
              `${b.employees} עובדים`,
              b.working_now ? `${b.working_now} בעבודה` : '',
              b.last_activity ? `פעילות ${ago(b.last_activity)}` : 'אין פעילות',
            ].filter(Boolean).join(' · ')}
            onClick={() => go(`businesses/${b.id}`)}
          />
        ))}
      </Group>
      {done.length > 0 && (
        <Group title="בקשות קודמות">
          {done.map((r) => (
            <Row key={r.user_id} title={r.name} sub={`${r.display_name || r.username} · ${r.status === 'approved' ? 'אושר' : 'נדחה'} · ${formatDate(Date.parse(r.created_at))}`} />
          ))}
        </Group>
      )}
      <p className="muted small-text">שעות ושכר של עובדים גלויים רק למנהל העסק.</p>
    </div>
  );
}

function BusinessView({ b, onBack, onChanged }: { b: AdminBusiness; onBack: () => void; onChanged: () => Promise<void> }) {
  const team = useTeam();
  const { toast, confirm } = useDialogs();
  const members = useCached(`admin:members:${b.id}`, () => team!.adminBusinessMembers(b.id), [] as AdminMember[]);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<'owner' | 'member' | null>(null);
  const changed = async () => {
    setDialog(null);
    await Promise.all([onChanged(), members.reload()]);
  };
  const suspended = !!b.suspended_at;

  const newCode = async () => {
    if (!team || !(await confirm({ title: 'קוד הצטרפות חדש', message: `הקוד ${b.join_code} יפסיק לעבוד. עובדים קיימים נשארים.`, confirmText: 'יצירת קוד חדש' }))) return;
    try {
      const code = await team.regenerateCode(b.id);
      toast(`הקוד החדש: ${code}`);
      await onChanged();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const toggle = async () => {
    const ok = await confirm({
      title: suspended ? 'הפעלת העסק מחדש' : 'השבתת העסק',
      message: suspended
        ? `להפעיל מחדש את "${b.name}"? המנהל יקבל שוב גישה לצוות ולנתונים.`
        : `להשבית את "${b.name}"? המנהל לא יראה את הצוות ולא יוכל לאשר, ועובדים חדשים לא יוכלו להצטרף. העובדים ממשיכים לרשום שעות, ואפשר להפעיל מחדש בכל עת.`,
      confirmText: suspended ? 'הפעלה' : 'השבתה',
      danger: !suspended,
    });
    if (!ok || !team) return;
    setBusy(true);
    try {
      await team.adminSetSuspended(b.id, !suspended);
      toast(suspended ? 'העסק הופעל מחדש' : 'העסק הושבת');
      await onChanged();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const ok = await confirm({
      title: 'מחיקת העסק',
      message: (
        <>
          <p>למחוק לצמיתות את "{b.name}"?</p>
          <p>העסק, החברויות, האישורים והתעריפים של המנהל יימחקו. כל עובד נשאר עם השעות שלו כמעסיק פרטי רגיל.</p>
        </>
      ),
      checkboxLabel: 'אני מבין/ה שלא ניתן לשחזר את העסק',
      confirmText: 'מחיקה סופית',
      danger: true,
    });
    if (!ok || !team) return;
    setBusy(true);
    try {
      await team.adminDeleteBusiness(b.id);
      toast('העסק נמחק');
      onBack();
      await onChanged();
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };

  const active = members.data.filter((m) => m.status === 'active');
  const left = members.data.filter((m) => m.status !== 'active');
  const memberRow = (m: AdminMember) => (
    <Row
      key={m.user_id}
      title={m.display_name || m.username}
      sub={[m.nickname, m.username, m.status === 'active' ? `הצטרף ${formatDate(Date.parse(m.joined_at))}` : m.left_at ? `עזב ${formatDate(Date.parse(m.left_at))}` : 'עזב'].filter(Boolean).join(' · ')}
    />
  );

  return (
    <div className="settings2 admin">
      <SubHeader title={b.name} onBack={onBack} backLabel="עסקים" />
      {suspended && <p className="managed-note">העסק מושבת מאז {formatDate(Date.parse(b.suspended_at!))}.</p>}
      <Group>
        <Row
          title="מנהל"
          right={<span className={hasOwner(b) ? 'muted' : 'accent-text'}>{hasOwner(b) ? [b.owner_name, b.owner_username].filter(Boolean).join(' · ') : 'הגדרת מנהל'}</span>}
          onClick={() => setDialog('owner')}
        />
        <Row title="קוד הצטרפות" sub="לחיצה ליצירת קוד חדש" right={<span className="muted" dir="ltr">{b.join_code}</span>} onClick={busy ? undefined : newCode} chevron={false} />
        <Row title="נפתח" right={<span className="muted">{formatDate(Date.parse(b.created_at))}</span>} />
        <Row title="רישום אחרון" right={<span className="muted">{b.last_activity ? ago(b.last_activity) : 'אין'}</span>} />
        {hasOwner(b) && <Row title="המנהל נכנס" right={<span className="muted">{b.owner_last_seen ? ago(b.owner_last_seen) : 'לא ידוע'}</span>} />}
      </Group>
      <Group title={`עובדים · ${active.length}`}>
        {members.loading && <div className="sgroup-pad muted">טוען…</div>}
        {!members.loading && active.length === 0 && <div className="sgroup-pad muted">אין עובדים פעילים.</div>}
        {active.map(memberRow)}
        <Row title={<span className="accent-text">צירוף עובד</span>} onClick={() => setDialog('member')} chevron={false} />
      </Group>
      {dialog === 'owner' && <OwnerDialog b={b} memberIds={active.map((m) => m.user_id)} onClose={() => setDialog(null)} onDone={changed} />}
      {dialog === 'member' && <AddMemberDialog b={b} memberIds={active.map((m) => m.user_id)} onClose={() => setDialog(null)} onDone={changed} />}
      {left.length > 0 && <Group title={`עזבו · ${left.length}`}>{left.map(memberRow)}</Group>}
      <Group>
        <Row title={suspended ? 'הפעלה מחדש' : 'השבתת העסק'} onClick={busy ? undefined : toggle} chevron={false} />
        <Row title="מחיקת העסק" danger onClick={busy ? undefined : remove} chevron={false} />
      </Group>
    </div>
  );
}

// ---- משתמשים ---------------------------------------------------------------

type Filter = 'all' | 'owners' | 'blocked' | 'old';

export function AdminUsers({ path, go }: { path: string; go: (r: string) => void }) {
  const { data: users, loading, reload } = useUsers();
  const biz = useBusinesses();
  const [q, setQ] = useState('');
  const initial = (new URLSearchParams(path.split('?')[1] ?? '').get('f') as Filter | null) ?? 'all';
  const [filter, setFilter] = useState<Filter>(initial);
  const openId = path.split('?')[0].split('/')[1];
  const opened = users.find((u) => u.id === openId);
  const [adding, setAdding] = useState(false);

  const isOld = (u: AdminUser) => !!u.app_version && isNewer(__APP_VERSION__, u.app_version);
  const filters: [Filter, string, (u: AdminUser) => boolean][] = [
    ['all', 'הכל', () => true],
    ['owners', 'מנהלי עסק', (u) => !!u.owned_business],
    ['blocked', 'חסומים', (u) => u.blocked],
    ['old', 'גרסה ישנה', isOld],
  ];
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    const f = filters.find(([k]) => k === filter)![2];
    return users.filter(f).filter((u) => !t || [u.username, u.display_name, u.owned_business, u.member_of].some((v) => (v ?? '').toLowerCase().includes(t)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [users, q, filter]);

  if (openId && opened) return <UserView u={opened} onBack={() => go('users')} onChanged={reload} />;

  const role = (u: AdminUser) =>
    u.is_admin ? 'מנהל מערכת' : u.owned_business ? `מנהל · ${u.owned_business}` : u.member_of ? `עובד · ${u.member_of}` : 'פרטי';

  return (
    <div className="settings2 admin">
      <div className="page-head">
        <h2>משתמשים · {users.length}</h2>
      </div>
      {adding && <CreateUserDialog onClose={() => setAdding(false)} onDone={() => { setAdding(false); void reload(); }} />}
      <AdminUsersTools users={users} businesses={biz.data.businesses} onAddUser={() => setAdding(true)} />
      <input className="admin-search" type="search" placeholder="חיפוש משתמש או עסק" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chips">
        {filters.map(([k, label, f]) => (
          <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>
            {label} {users.filter(f).length}
          </button>
        ))}
      </div>
      {loading && <p className="muted center">טוען…</p>}
      <Group>
        {!loading && shown.length === 0 && <div className="sgroup-pad muted">לא נמצאו משתמשים.</div>}
        {shown.map((u) => (
          <Row
            key={u.id}
            title={<>{u.display_name || u.username}{u.blocked && <span className="tag bad">חסום</span>}{isOld(u) && <span className="tag">{u.app_version}</span>}</>}
            sub={[role(u), u.last_seen ? ago(u.last_seen) : u.last_sign_in_at ? ago(u.last_sign_in_at) : ''].filter(Boolean).join(' · ')}
            onClick={() => go(`users/${u.id}`)}
          />
        ))}
      </Group>
    </div>
  );
}

function UserView({ u, onBack, onChanged }: { u: AdminUser; onBack: () => void; onChanged: () => Promise<void> }) {
  const team = useTeam();
  const { sync } = useSync();
  const { toast, confirm } = useDialogs();
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState(false);
  const self = sync?.userId === u.id;
  const name = u.display_name || u.username;

  const run = async (fn: () => Promise<void>, done: string) => {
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
        ? `לבטל את החסימה של ${name}? הוא יוכל להתחבר שוב.`
        : `לחסום את ${name}? הוא ינותק, לא יוכל להתחבר ולא יוכל לסנכרן. הנתונים שלו נשמרים.`,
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
          <p>למחוק לצמיתות את החשבון של {name}?</p>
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

  const info: [string, string][] = [
    ['שם משתמש', u.username],
    ['תפקיד', u.is_admin ? 'מנהל מערכת' : u.owned_business ? `מנהל ${u.owned_business}` : u.member_of ? `עובד ב${u.member_of}` : 'פרטי'],
    ['נרשם', formatDate(Date.parse(u.created_at))],
    ['פתח את האפליקציה', u.last_seen ? ago(u.last_seen) : 'לא ידוע'],
    ['רישום אחרון', u.last_entry ? ago(u.last_entry) : 'אין'],
    ['גרסה', u.app_version ? `${u.app_version} · ${platformLabel(u.platform)}` : 'לא ידוע'],
    ['נתונים', `${u.employers} מעסיקים · ${u.entries} רישומים`],
  ];

  return (
    <div className="settings2 admin">
      <SubHeader title={name} onBack={onBack} backLabel="משתמשים" />
      {u.blocked && <p className="managed-note">המשתמש חסום.</p>}
      <Group>
        {info.map(([k, v]) => (
          <Row key={k} title={k} right={<span className="muted">{v}</span>} />
        ))}
      </Group>
      {!self && (
        <Group>
          <Row title="איפוס סיסמה" onClick={busy ? undefined : () => setResetting(true)} chevron={false} />
          <Row title={u.blocked ? 'ביטול חסימה' : 'חסימת משתמש'} onClick={busy ? undefined : toggleBlock} chevron={false} />
          <Row title="מחיקת משתמש" danger onClick={busy ? undefined : remove} chevron={false} />
        </Group>
      )}
      {resetting && <ResetPasswordDialog u={u} onClose={() => setResetting(false)} />}
    </div>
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

// ---- Dialogs: create user / business, manager, add employee --------------------

const tempPassword = () => Math.random().toString(36).slice(2, 10);

function useAction(onDone: () => void) {
  const { toast } = useDialogs();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      toast(done);
      onDone();
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };
  return { busy, run };
}

function CreateUserDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const team = useTeam();
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [pw, setPw] = useState(tempPassword);
  const { busy, run } = useAction(onDone);
  return (
    <Modal title="הוספת משתמש" onClose={onClose}>
      <div className="form">
        <label>
          שם משתמש (באנגלית)
          <input dir="auto" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="בעברית או באנגלית" />
        </label>
        <label>
          שם
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          סיסמה זמנית
          <input dir="ltr" value={pw} onChange={(e) => setPw(e.target.value)} />
        </label>
        <p className="muted small-text">מסור למשתמש את שם המשתמש והסיסמה. הוא יוכל לשנות את הסיסמה בפרופיל.</p>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy || !username.trim() || pw.length < 6} onClick={() => run(() => team!.adminCreateUser(username, name, pw), 'המשתמש נוסף')}>
          {busy ? '…' : 'הוספה'}
        </button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

function CreateBusinessDialog({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const team = useTeam();
  const { data: users } = useUsers();
  const [name, setName] = useState('');
  const [owner, setOwner] = useState('');
  const newId = useRef('');
  const { busy, run } = useAction(() => onDone(newId.current));
  const free = users.filter((u) => !u.owned_business && !u.blocked);
  return (
    <Modal title="עסק חדש" onClose={onClose}>
      <div className="form">
        <label>
          שם העסק
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <UserPicker label="מנהל" users={free} value={owner} onChange={setOwner} noneLabel="ללא מנהל כרגע" />
      </div>
      <div className="actions">
        <button
          className="btn primary"
          disabled={busy || !name.trim()}
          onClick={() => run(async () => { newId.current = await team!.adminCreateBusiness(name, owner || null); }, 'העסק הוקם')}
        >
          {busy ? '…' : 'הקמה'}
        </button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

function OwnerDialog({ b, memberIds, onClose, onDone }: { b: AdminBusiness; memberIds: string[]; onClose: () => void; onDone: () => void }) {
  const team = useTeam();
  const { data: users } = useUsers();
  const [owner, setOwner] = useState(b.owner_id ?? '');
  const { busy, run } = useAction(onDone);
  const options = users.filter((u) => u.id === b.owner_id || (!u.owned_business && !u.blocked && !memberIds.includes(u.id)));
  return (
    <Modal title={`מנהל · ${b.name}`} onClose={onClose}>
      <div className="form">
        <UserPicker label="מנהל העסק" users={options} value={owner} onChange={setOwner} noneLabel="ללא מנהל" />
        <p className="muted small-text">המנהל רואה את הצוות, מאשר שינויים ומפיק דוחות. מנהל קודם מאבד את הגישה.</p>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy || owner === (b.owner_id ?? '')} onClick={() => run(() => team!.adminSetOwner(b.id, owner || null), 'המנהל עודכן')}>
          {busy ? '…' : 'שמירה'}
        </button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

function AddMemberDialog({ b, memberIds, onClose, onDone }: { b: AdminBusiness; memberIds: string[]; onClose: () => void; onDone: () => void }) {
  const team = useTeam();
  const { data: users } = useUsers();
  const [user, setUser] = useState('');
  const [employer, setEmployer] = useState('');
  const [employers, setEmployers] = useState<UserEmployer[] | null>(null);
  const [rate, setRate] = useState('');
  const { busy, run } = useAction(onDone);
  const options = users.filter((u) => u.id !== b.owner_id && !memberIds.includes(u.id) && !u.blocked);

  // The chosen user's own employers: one of them can be linked, with its past hours.
  useEffect(() => {
    setEmployer('');
    setEmployers(null);
    if (!user || !team) return;
    let live = true;
    team.adminUserEmployers(user).then((list) => live && setEmployers(list)).catch(() => live && setEmployers([]));
    return () => {
      live = false;
    };
  }, [user, team]);
  const linkable = (employers ?? []).filter((e) => !e.business_id || e.business_id === b.id);

  return (
    <Modal title={`צירוף עובד · ${b.name}`} onClose={onClose}>
      <div className="form">
        <UserPicker label="עובד" users={options} value={user} onChange={setUser} />
        {user && employers === null && <p className="muted small-text">טוען מעסיקים…</p>}
        {user && employers !== null && linkable.length > 0 && (
          <div className="picker">
            <span className="picker-label">השעות של העובד</span>
            <div className="picker-list" role="listbox">
              <button type="button" role="option" aria-selected={employer === ''} className={employer === '' ? 'on' : ''} onClick={() => setEmployer('')}>
                <b>מעסיק חדש בשם העסק</b>
                <small>מתחיל מאפס</small>
              </button>
              {linkable.map((e) => (
                <button type="button" role="option" aria-selected={employer === e.id} key={e.id} className={employer === e.id ? 'on' : ''} onClick={() => setEmployer(e.id)}>
                  <b>{e.name}</b>
                  <small>{e.entries} רישומים יעברו לעסק</small>
                </button>
              ))}
            </div>
          </div>
        )}
        {!employer && (
          <label>
            תעריף לשעה (₪)
            <input type="number" inputMode="decimal" min="0" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="אפשר גם בהמשך" />
          </label>
        )}
        <p className="muted small-text">
          {employer
            ? 'המעסיק הקיים של העובד יחובר לעסק, והמנהל יראה גם את השעות שכבר נרשמו בו.'
            : 'העסק יופיע אצל העובד כמעסיק חדש, והשעות שירשום מעכשיו יגיעו למנהל.'}
        </p>
      </div>
      <div className="actions">
        <button
          className="btn primary"
          disabled={busy || !user || employers === null}
          onClick={() => run(() => team!.adminAddMember(b.id, user, Number(rate) || 0, employer || null), 'העובד צורף')}
        >
          {busy ? '…' : 'צירוף'}
        </button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

/** In-app user list with search (instead of the system dropdown). */
function UserPicker({ label, users, value, onChange, noneLabel }: { label: string; users: AdminUser[]; value: string; onChange: (id: string) => void; noneLabel?: string }) {
  const [q, setQ] = useState('');
  const t = q.trim().toLowerCase();
  const shown = users.filter((u) => !t || u.username.toLowerCase().includes(t) || u.display_name.toLowerCase().includes(t));
  return (
    <div className="picker">
      <span className="picker-label">{label}</span>
      {users.length > 6 && <input className="picker-search" type="search" placeholder="חיפוש משתמש" value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="picker-list" role="listbox">
        {noneLabel && (
          <button type="button" role="option" aria-selected={value === ''} className={value === '' ? 'on' : ''} onClick={() => onChange('')}>
            <span className="muted">{noneLabel}</span>
          </button>
        )}
        {shown.map((u) => (
          <button type="button" role="option" aria-selected={value === u.id} key={u.id} className={value === u.id ? 'on' : ''} onClick={() => onChange(u.id)}>
            <b>{u.display_name || u.username}</b>
            {u.display_name && <small dir="auto">{u.username}</small>}
          </button>
        ))}
        {shown.length === 0 && <div className="picker-empty muted">אין משתמשים מתאימים.</div>}
      </div>
    </div>
  );
}
