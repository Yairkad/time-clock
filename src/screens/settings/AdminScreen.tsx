import { Ban, Building2, Check, CirclePlay, Trash2, User, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useDialogs } from '../../components/Dialogs';
import { Group, Row, SubHeader } from '../../components/SettingsList';
import { useTeam } from '../../data/context';
import type { AdminBusiness, AdminMember, BusinessRequest } from '../../data/team';
import { formatDate } from '../../domain/calc';
import { ago, AuditTab, DashboardTab, UsersTab } from './AdminUsers';

type Tab = 'dashboard' | 'businesses' | 'users' | 'audit';
const TABS: { id: Tab; label: string }[] = [
  { id: 'dashboard', label: 'לוח בקרה' },
  { id: 'businesses', label: 'עסקים' },
  { id: 'users', label: 'משתמשים' },
  { id: 'audit', label: 'יומן' },
];

/** System admin: businesses, users, usage and the audit log. */
export function AdminScreen({ onBack }: { onBack?: () => void }) {
  const [tab, setTab] = useState<Tab>('dashboard');
  const [detail, setDetail] = useState(false);
  return (
    <div className="settings2">
      {!detail && (
        <>
          {onBack ? <SubHeader title="ניהול מערכת" onBack={onBack} /> : <h2>ניהול מערכת</h2>}
          <div className="segmented admin-tabs">
            {TABS.map((t) => (
              <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>
            ))}
          </div>
        </>
      )}
      {tab === 'businesses' && <BusinessesTab onDetail={setDetail} />}
      {tab === 'users' && <UsersTab onDetail={setDetail} />}
      {tab === 'dashboard' && <DashboardTab go={setTab} />}
      {tab === 'audit' && <AuditTab />}
    </div>
  );
}

/** Requests to open a business, and all businesses. */
function BusinessesTab({ onDetail }: { onDetail: (open: boolean) => void }) {
  const team = useTeam();
  const { toast, confirm } = useDialogs();
  const [list, setList] = useState<BusinessRequest[]>([]);
  const [businesses, setBusinesses] = useState<AdminBusiness[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenIdRaw] = useState<string | null>(null);
  const setOpenId = (id: string | null) => {
    setOpenIdRaw(id);
    onDetail(!!id);
  };

  const load = useCallback(async () => {
    if (!team) return;
    try {
      const [reqs, biz] = await Promise.all([team.listRequests(), team.adminBusinesses().catch(() => [])]);
      setList(reqs);
      setBusinesses(biz);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [team, toast]);

  useEffect(() => void load(), [load]);

  const decide = async (r: BusinessRequest, approve: boolean) => {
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
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const opened = businesses.find((b) => b.id === openId);
  if (opened) return <AdminBusinessView b={opened} onBack={() => setOpenId(null)} onChanged={load} />;

  const pending = list.filter((r) => r.status === 'pending');
  const done = list.filter((r) => r.status !== 'pending');
  const who = (r: BusinessRequest) => `${r.display_name || 'ללא שם'} · ${r.username} · ${formatDate(Date.parse(r.created_at))}`;

  return (
    <>
      {loading && <p className="muted center">טוען…</p>}
      <Group title={`בקשות ממתינות · ${pending.length}`}>
        {pending.length === 0 && !loading && <div className="sgroup-pad muted">אין בקשות ממתינות.</div>}
        {pending.map((r) => (
          <Row
            key={r.user_id}
            title={r.name}
            sub={who(r)}
            right={
              <span className="req-actions">
                <button className="btn small-btn primary" onClick={() => decide(r, true)} aria-label="אישור"><Check size={16} /></button>
                <button className="btn small-btn" onClick={() => decide(r, false)} aria-label="דחייה"><X size={16} /></button>
              </span>
            }
          />
        ))}
      </Group>
      <Group title={`עסקים · ${businesses.length}`}>
        {businesses.length === 0 && !loading && <div className="sgroup-pad muted">עדיין אין עסקים.</div>}
        {businesses.map((b) => (
          <Row
            key={b.id}
            icon={b.suspended_at ? Ban : Building2}
            color={b.suspended_at ? '#dc2626' : undefined}
            title={b.suspended_at ? `${b.name} · מושבת` : b.name}
            onClick={() => setOpenId(b.id)}
            sub={[
              `מנהל: ${b.owner_name || b.owner_username}`,
              `${b.employees} עובדים`,
              b.working_now ? `${b.working_now} בעבודה עכשיו` : '',
              b.last_activity ? `רישום אחרון ${ago(b.last_activity)}` : 'אין רישומים',
              b.owner_last_seen ? `המנהל נכנס ${ago(b.owner_last_seen)}` : '',
              `קוד ${b.join_code}`,
              `נפתח ${formatDate(Date.parse(b.created_at))}`,
            ].filter(Boolean).join(' · ')}
            right={b.pending ? <span className="count-badge" title="ממתינים לאישור המנהל">{b.pending}</span> : undefined}
          />
        ))}
      </Group>
      <p className="muted small-text">מוצגים נתונים כלליים בלבד. שעות ושכר של עובדים גלויים רק למנהל העסק.</p>

      {done.length > 0 && (
        <Group title="היסטוריה">
          {done.map((r) => (
            <Row key={r.user_id} title={r.name} sub={`${who(r)} · ${r.status === 'approved' ? 'אושר' : 'נדחה'}`} />
          ))}
        </Group>
      )}
    </>
  );
}

/** One business: its members, suspend/resume and delete. */
function AdminBusinessView({ b, onBack, onChanged }: { b: AdminBusiness; onBack: () => void; onChanged: () => Promise<void> }) {
  const team = useTeam();
  const { toast, confirm } = useDialogs();
  const [members, setMembers] = useState<AdminMember[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!team) return;
    team.adminBusinessMembers(b.id).then(setMembers).catch((e) => {
      setMembers([]);
      toast((e as Error).message, 'error');
    });
  }, [team, b.id, toast]);

  const suspended = !!b.suspended_at;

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

  const active = (members ?? []).filter((m) => m.status === 'active');
  const left = (members ?? []).filter((m) => m.status !== 'active');
  const memberSub = (m: AdminMember) =>
    [m.nickname, m.username, m.status === 'active' ? `הצטרף ${formatDate(Date.parse(m.joined_at))}` : m.left_at ? `עזב ${formatDate(Date.parse(m.left_at))}` : 'עזב']
      .filter(Boolean)
      .join(' · ');

  return (
    <>
      <SubHeader title={b.name} onBack={onBack} backLabel="ניהול מערכת" />
      {suspended && <p className="managed-note">העסק מושבת מאז {formatDate(Date.parse(b.suspended_at!))}.</p>}
      <Group title="פרטים">
        <Row title="מנהל" sub={[b.owner_name, b.owner_username].filter(Boolean).join(' · ')} />
        <Row title="קוד הצטרפות" sub={b.join_code} />
        <Row title="נפתח" sub={formatDate(Date.parse(b.created_at))} />
        <Row title="פעילות" sub={[
          b.last_activity ? `רישום אחרון ${ago(b.last_activity)}` : 'אין רישומים',
          b.owner_last_seen ? `המנהל נכנס ${ago(b.owner_last_seen)}` : 'המנהל לא נכנס מאז העדכון',
        ].join(' · ')} />
      </Group>
      <Group title={`עובדים · ${active.length}`}>
        {members === null && <div className="sgroup-pad muted">טוען…</div>}
        {members !== null && active.length === 0 && <div className="sgroup-pad muted">אין עובדים פעילים.</div>}
        {active.map((m) => (
          <Row key={m.user_id} icon={User} title={m.display_name || m.username} sub={memberSub(m)} />
        ))}
      </Group>
      {left.length > 0 && (
        <Group title={`עזבו · ${left.length}`}>
          {left.map((m) => (
            <Row key={m.user_id} icon={User} title={m.display_name || m.username} sub={memberSub(m)} />
          ))}
        </Group>
      )}
      <Group title="פעולות">
        <Row
          icon={suspended ? CirclePlay : Ban}
          color={suspended ? '#0d9488' : '#d97706'}
          title={suspended ? 'הפעלה מחדש' : 'השבתת העסק'}
          onClick={busy ? undefined : toggle}
          chevron={false}
        />
        <Row icon={Trash2} color="#dc2626" title="מחיקת העסק" danger onClick={busy ? undefined : remove} chevron={false} />
      </Group>
    </>
  );
}
