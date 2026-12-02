import { Download, Megaphone, ShieldAlert, Trash2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Modal, useDialogs } from '../../components/Dialogs';
import { useTeam } from '../../data/context';
import type { AdminBusiness, AdminUser, Announcement, AppAudience } from '../../data/team';
import { useCached } from '../../data/useCached';
import { formatDate } from '../../domain/calc';
import { download } from '../../export/report';

/** System admin, Users tab: add user, message, minimum version, export. */
export function AdminUsersTools({ users, businesses, onAddUser }: { users: AdminUser[]; businesses: AdminBusiness[]; onAddUser: () => void }) {
  const team = useTeam();
  const { toast } = useDialogs();
  const [dialog, setDialog] = useState<'version' | 'broadcast' | null>(null);
  const [busy, setBusy] = useState(false);
  const minVersion = useCached('admin:min_version', async () => (await team!.config('min_version')) ?? '', '');

  const exportAll = async () => {
    if (!team) return;
    setBusy(true);
    try {
      const [us, bs] = await Promise.all([team.adminUsers(), team.adminBusinesses()]);
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();
      wb.Workbook = { Views: [{ RTL: true }] };
      const u = XLSX.utils.aoa_to_sheet([
        ['שם משתמש', 'שם', 'נוצר', 'נראה לאחרונה', 'גרסה', 'פלטפורמה', 'חסום', 'מנהל עסק', 'עובד ב', 'מעסיקים', 'רישומים', 'רישום אחרון'],
        ...us.map((x) => [
          x.username, x.display_name, x.created_at?.slice(0, 10) ?? '', x.last_seen?.slice(0, 10) ?? '', x.app_version, x.platform,
          x.blocked ? 'כן' : '', x.owned_business ?? '', x.member_of ?? '', x.employers, x.entries, x.last_entry?.slice(0, 10) ?? '',
        ]),
      ]);
      const b = XLSX.utils.aoa_to_sheet([
        ['עסק', 'קוד', 'מנהל', 'נפתח', 'מושבת', 'עובדים', 'בעבודה עכשיו', 'ממתינים', 'פעילות אחרונה'],
        ...bs.map((x) => [
          x.name, x.join_code, x.owner_name || x.owner_username, x.created_at.slice(0, 10), x.suspended_at ? 'כן' : '',
          x.employees, x.working_now, x.pending, x.last_activity?.slice(0, 10) ?? '',
        ]),
      ]);
      XLSX.utils.book_append_sheet(wb, u, 'משתמשים');
      XLSX.utils.book_append_sheet(wb, b, 'עסקים');
      const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      await download(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `time-clock-system_${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="tool-buttons">
        <button className="btn primary" onClick={onAddUser}><UserPlus size={17} /> הוספת משתמש</button>
        <button className="btn" onClick={() => setDialog('broadcast')}><Megaphone size={17} /> הודעה למשתמשים</button>
      </div>
      <div className="sys-row">
        <button className="sys-chip" onClick={() => setDialog('version')}>
          <ShieldAlert size={15} /> גרסה מינימלית: <b dir="ltr">{minVersion.data || 'ללא'}</b>
        </button>
        <button className="sys-chip" disabled={busy} onClick={exportAll}><Download size={15} /> {busy ? 'מפיק…' : 'ייצוא ל־Excel'}</button>
      </div>
      {dialog === 'version' && <MinVersionDialog initial={minVersion.data} onClose={() => setDialog(null)} onSaved={() => void minVersion.reload()} />}
      {dialog === 'broadcast' && <BroadcastDialog users={users} businesses={businesses} onClose={() => setDialog(null)} />}
    </>
  );
}

function MinVersionDialog({ initial, onClose, onSaved }: { initial: string; onClose: () => void; onSaved: () => void }) {
  const team = useTeam();
  const { toast } = useDialogs();
  const [v, setV] = useState(initial);
  const save = async () => {
    const t = v.trim();
    if (t && !/^\d+\.\d+\.\d+$/.test(t)) return toast('גרסה בפורמט 1.2.3', 'error');
    try {
      await team!.setConfig('min_version', t);
      toast(t ? `מגרסה ${t} — גרסאות ישנות יחויבו לעדכן` : 'החובה לעדכן בוטלה');
      onSaved();
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return (
    <Modal title="גרסה מינימלית" onClose={onClose}>
      <div className="form">
        <label>
          גרסה (ריק = ללא חובה)
          <input dir="ltr" value={v} onChange={(e) => setV(e.target.value)} placeholder={__APP_VERSION__} autoFocus />
        </label>
        <span className="muted small-text">משתמש עם גרסה ישנה יותר יראה מסך עדכון ולא יוכל להמשיך. הגרסה הנוכחית: {__APP_VERSION__}.</span>
      </div>
      <div className="actions">
        <button className="btn primary" onClick={save}>שמירה</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

const AUDIENCES: [AppAudience, string][] = [
  ['all', 'כל המשתמשים'],
  ['managers', 'מנהלי עסקים'],
  ['business', 'עסק מסוים'],
  ['users', 'משתמשים מסוימים'],
];

function BroadcastDialog({ users, businesses, onClose }: { users: AdminUser[]; businesses: AdminBusiness[]; onClose: () => void }) {
  const team = useTeam();
  const { toast, confirm } = useDialogs();
  const [msg, setMsg] = useState('');
  const [audience, setAudience] = useState<AppAudience>('all');
  const [businessId, setBusinessId] = useState('');
  const [includeOwner, setIncludeOwner] = useState(true);
  const [picked, setPicked] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const { data, reload } = useCached('admin:app-ann2', () => team!.appAnnouncements(), [] as Announcement[]);

  const nameOf = (id: string) => {
    const u = users.find((x) => x.id === id);
    return u ? u.display_name || u.username : 'משתמש';
  };
  const describe = (a: Announcement) =>
    a.audience === 'managers' ? 'מנהלי עסקים'
    : a.audience === 'business' ? `${businesses.find((b) => b.id === a.business_id)?.name ?? 'עסק'}${a.include_owner ? ' + מנהל' : ''}`
    : a.audience === 'users' ? ((a.user_ids?.length ?? 0) <= 2 ? (a.user_ids ?? []).map(nameOf).join(', ') : `${a.user_ids?.length} משתמשים`)
    : 'כולם';

  const t = q.trim().toLowerCase();
  const shownUsers = users.filter((u) => !t || [u.username, u.display_name].some((v) => (v ?? '').toLowerCase().includes(t))).slice(0, 30);

  const post = async () => {
    if (!msg.trim()) return;
    if (audience === 'business' && !businessId) return toast('יש לבחור עסק', 'error');
    if (audience === 'users' && !picked.length) return toast('יש לבחור לפחות משתמש אחד', 'error');
    setBusy(true);
    try {
      await team!.postAppAnnouncement(msg, { audience, businessId, includeOwner, userIds: picked });
      setMsg('');
      toast('ההודעה נשלחה');
      await reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: number) => {
    if (!(await confirm({ title: 'מחיקת הודעה', message: 'למחוק את ההודעה? היא תיעלם אצל כל מי שקיבל אותה.', confirmText: 'מחיקה', danger: true }))) return;
    await team!.deleteAppAnnouncement(id).catch((e) => toast((e as Error).message, 'error'));
    await reload();
  };

  return (
    <Modal title="הודעה למשתמשים" onClose={onClose}>
      <div className="form">
        <div>
          <div className="field-label">למי לשלוח?</div>
          <div className="chip-pick">
            {AUDIENCES.map(([k, label]) => (
              <button key={k} type="button" className={audience === k ? 'on' : ''} onClick={() => setAudience(k)}>{label}</button>
            ))}
          </div>
        </div>
        {audience === 'business' && (
          <>
            <label>
              עסק
              <select value={businessId} onChange={(e) => setBusinessId(e.target.value)}>
                <option value="">בחירת עסק…</option>
                {businesses.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.employees} עובדים)</option>)}
              </select>
            </label>
            <label className="check">
              <input type="checkbox" checked={includeOwner} onChange={(e) => setIncludeOwner(e.target.checked)} />
              גם מנהל העסק יקבל
            </label>
          </>
        )}
        {audience === 'users' && (
          <div>
            <input type="search" placeholder="חיפוש משתמש" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="chip-pick user-pick">
              {shownUsers.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  className={picked.includes(u.id) ? 'on' : ''}
                  onClick={() => setPicked((p) => (p.includes(u.id) ? p.filter((x) => x !== u.id) : [...p, u.id]))}
                >
                  {u.display_name || u.username}
                </button>
              ))}
            </div>
            {picked.length > 0 && <span className="muted small-text">נבחרו {picked.length}: {picked.map(nameOf).join(', ')}</span>}
          </div>
        )}
        <label>
          הודעה
          <textarea rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} />
        </label>
        <span className="muted small-text">ההודעה תופיע באפליקציה, ובאנדרואיד גם כהתראה בטלפון.</span>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy || !msg.trim()} onClick={post}>{busy ? '…' : 'שליחה'}</button>
        <button className="btn" onClick={onClose}>סגירה</button>
      </div>
      {data.length > 0 && (
        <ul className="ann-list">
          {data.map((a) => (
            <li key={a.id}>
              <span>{a.message}<small className="muted"> · {describe(a)} · {formatDate(Date.parse(a.created_at))}</small></span>
              <button className="icon-btn" aria-label="מחיקה" onClick={() => void remove(a.id)}><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
