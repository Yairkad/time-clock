import { Download, Megaphone, ShieldAlert, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Modal, useDialogs } from '../../components/Dialogs';
import { Group, Row } from '../../components/SettingsList';
import { useTeam } from '../../data/context';
import type { Announcement } from '../../data/team';
import { useCached } from '../../data/useCached';
import { formatDate } from '../../domain/calc';
import { download } from '../../export/report';

/** System admin: minimum app version, messages to all users, data export. */
export function AdminSystemGroup() {
  const team = useTeam();
  const { toast } = useDialogs();
  const [dialog, setDialog] = useState<'version' | 'broadcast' | null>(null);
  const [busy, setBusy] = useState(false);
  const minVersion = useCached('admin:min_version', async () => (await team!.config('min_version')) ?? '', '');

  const exportAll = async () => {
    if (!team) return;
    setBusy(true);
    try {
      const [users, businesses] = await Promise.all([team.adminUsers(), team.adminBusinesses()]);
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();
      wb.Workbook = { Views: [{ RTL: true }] };
      const u = XLSX.utils.aoa_to_sheet([
        ['שם משתמש', 'שם', 'נוצר', 'נראה לאחרונה', 'גרסה', 'פלטפורמה', 'חסום', 'מנהל עסק', 'עובד ב', 'מעסיקים', 'רישומים', 'רישום אחרון'],
        ...users.map((x) => [
          x.username, x.display_name, x.created_at?.slice(0, 10) ?? '', x.last_seen?.slice(0, 10) ?? '', x.app_version, x.platform,
          x.blocked ? 'כן' : '', x.owned_business ?? '', x.member_of ?? '', x.employers, x.entries, x.last_entry?.slice(0, 10) ?? '',
        ]),
      ]);
      const b = XLSX.utils.aoa_to_sheet([
        ['עסק', 'קוד', 'מנהל', 'נפתח', 'מושבת', 'עובדים', 'בעבודה עכשיו', 'ממתינים', 'פעילות אחרונה'],
        ...businesses.map((x) => [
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
    <Group title="מערכת">
      <Row
        icon={ShieldAlert}
        color="#dc2626"
        title="גרסה מינימלית"
        sub="גרסה ישנה יותר תחייב עדכון"
        right={<span className="muted">{minVersion.data || 'ללא'}</span>}
        onClick={() => setDialog('version')}
      />
      <Row icon={Megaphone} color="#d97706" title="הודעה לכל המשתמשים" onClick={() => setDialog('broadcast')} />
      <Row icon={Download} color="#0284c7" title={busy ? 'מפיק…' : 'ייצוא נתוני המערכת (Excel)'} sub="משתמשים ועסקים, ללא שעות ושכר" onClick={busy ? undefined : exportAll} chevron={false} />
      {dialog === 'version' && <MinVersionDialog initial={minVersion.data} onClose={() => setDialog(null)} onSaved={() => void minVersion.reload()} />}
      {dialog === 'broadcast' && <BroadcastDialog onClose={() => setDialog(null)} />}
    </Group>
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

function BroadcastDialog({ onClose }: { onClose: () => void }) {
  const team = useTeam();
  const { toast, confirm } = useDialogs();
  const [msg, setMsg] = useState('');
  const [audience, setAudience] = useState<'all' | 'managers'>('all');
  const { data, reload } = useCached('admin:app-ann', () => team!.appAnnouncements(), [] as Announcement[]);
  const post = async () => {
    if (!msg.trim()) return;
    try {
      await team!.postAppAnnouncement(msg, audience);
      setMsg('');
      toast('ההודעה נשלחה');
      await reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const remove = async (id: number) => {
    if (!(await confirm({ title: 'מחיקת הודעה', message: 'למחוק את ההודעה?', confirmText: 'מחיקה', danger: true }))) return;
    await team!.deleteAppAnnouncement(id).catch((e) => toast((e as Error).message, 'error'));
    await reload();
  };
  return (
    <Modal title="הודעה לכל המשתמשים" onClose={onClose}>
      <div className="form">
        <div className="segmented small">
          <button className={audience === 'all' ? 'on' : ''} onClick={() => setAudience('all')}>כולם</button>
          <button className={audience === 'managers' ? 'on' : ''} onClick={() => setAudience('managers')}>מנהלי עסקים</button>
        </div>
        <label>
          הודעה
          <textarea rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} autoFocus />
        </label>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={!msg.trim()} onClick={post}>שליחה</button>
        <button className="btn" onClick={onClose}>סגירה</button>
      </div>
      {data.length > 0 && (
        <ul className="ann-list">
          {data.map((a) => (
            <li key={a.id}>
              <span>{a.message}<small className="muted"> · {a.audience === 'managers' ? 'מנהלים' : 'כולם'} · {formatDate(Date.parse(a.created_at))}</small></span>
              <button className="icon-btn" aria-label="מחיקה" onClick={() => void remove(a.id)}><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
