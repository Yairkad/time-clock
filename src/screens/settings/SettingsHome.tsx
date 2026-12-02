import { Bell, Clock, Smile, Download, Info, Plus, RefreshCw, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { Avatar } from '../../components/Avatar';
import { Modal, useDialogs } from '../../components/Dialogs';
import { Group, Row } from '../../components/SettingsList';
import { useData, useSync, useTeam } from '../../data/context';
import { currentRate, formatDate, formatRate, hasPayRules } from '../../domain/calc';
import type { PayRules } from '../../domain/types';
import { PayRulesGroup } from './EmployerScreen';
import { AdminSystemGroup } from './AdminSettings';
import { useCached } from '../../data/useCached';
import type { Announcement } from '../../data/team';
import { Trash2 } from 'lucide-react';
import { download } from '../../export/report';
import { BusinessesGroup, CreateDialog } from './Businesses';
import type { Mode } from '../../nav';
import { shareInvite } from '../Team';

export function SettingsHome({ go, mode, hasPersonal }: { go: (path: string) => void; mode: Mode; hasPersonal: boolean }) {
  const { service } = useData();
  const { status } = useSync();
  const { confirm, toast } = useDialogs();
  const fileRef = useRef<HTMLInputElement>(null);
  const [editTarget, setEditTarget] = useState(false);
  const [editLong, setEditLong] = useState(false);
  const [creating, setCreating] = useState(false);
  const settings = service.settings();
  const employers = service.employers();
  const name = settings.profileName || settings.defaultEmployeeName;

  const exportBackup = async () => {
    const b = service.exportBackup();
    const stamp = b.exportedAt.slice(0, 16).replace(/[:T]/g, '-');
    await download(new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' }), `time-clock-backup_${stamp}.json`);
  };

  const importBackup = async (file: File) => {
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      return toast('הקובץ אינו JSON תקין', 'error');
    }
    const d = (data as { data?: { employers?: unknown[]; shifts?: unknown[] } })?.data;
    const ok = await confirm({
      title: 'שחזור מגיבוי',
      message: (
        <>
          <p>כל הנתונים הנוכחיים יוחלפו בנתוני הגיבוי.</p>
          {d && <p>הגיבוי כולל {d.employers?.length ?? 0} מעסיקים ו־{d.shifts?.length ?? 0} רישומים.</p>}
        </>
      ),
      checkboxLabel: 'אני מבין/ה שהנתונים הנוכחיים יוחלפו',
      confirmText: 'שחזור',
      danger: true,
    });
    if (!ok) return;
    try {
      await service.importBackup(data);
      toast('הנתונים שוחזרו');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const syncLine =
    status.state === 'disabled' ? 'נשמר במכשיר בלבד' :
    status.state === 'signed-out' ? 'לא מחובר — לחץ להתחברות' :
    `${status.email} · ${status.state === 'synced' ? 'מסונכרן' : status.state === 'offline' ? 'אין אינטרנט' : status.state === 'error' ? 'שגיאת סנכרון' : 'מסנכרן…'}`;

  return (
    <div className="settings2">
      <h2>הגדרות</h2>

      <button className="profile-card" onClick={() => go('settings/profile')}>
        <Avatar name={name || '?'} size={48} />
        <span className="srow-text">
          <b>{name || 'הוספת שם'}</b>
          <small>{syncLine}</small>
        </span>
        <span className="srow-chev-wrap">‹</span>
      </button>

      {mode !== 'personal' ? (
        <ManagementSettings go={go} mode={mode} hasPersonal={hasPersonal} onCreate={() => setCreating(true)} />
      ) : (
      <>
      <Group title="מעסיקים ותעריפים">
        {employers.map((e) => (
          <Row
            key={e.id}
            lead={<span className="emp-dot" style={{ background: service.colorOf(e) }} />}
            title={e.name}
            sub={`${formatRate(currentRate(e))} לשעה`}
            right={e.id === settings.activeEmployerId ? <span className="badge">פעיל</span> : undefined}
            onClick={() => go(`settings/employer/${e.id}`)}
          />
        ))}
        <Row icon={Plus} title={<span className="accent-text">הוספת מעסיק</span>} onClick={() => go('settings/employer/new')} chevron={false} />
      </Group>

      <BusinessesGroup go={go} />

      <Group title="כללי">
        <Row
          icon={Clock}
          color="#6366f1"
          title="יום עבודה מלא"
          sub="היעד היומי בעיגול שסביב הטיימר"
          right={<span className="muted">{settings.dailyTargetHours} שעות</span>}
          onClick={() => setEditTarget(true)}
        />
        <Row
          icon={Smile}
          color="#16a34a"
          title="ברכה ומשפטי עידוד"
          sub="במסך הראשי, ליד כפתור השעון"
          right={<span className="muted">{settings.cheer !== false ? 'פעיל' : 'כבוי'}</span>}
          onClick={() => void service.updateSettings({ cheer: settings.cheer === false })}
          chevron={false}
        />
        <Row
          icon={Bell}
          color="#d97706"
          title="תזכורת לרישום שלא נסגר"
          sub="התראה כשהרישום פתוח יותר מדי זמן"
          right={<span className="muted">{(settings.longShiftHours ?? 10) > 0 ? `אחרי ${settings.longShiftHours ?? 10} שעות` : 'כבוי'}</span>}
          onClick={() => setEditLong(true)}
        />
      </Group>

      <Group title="נתונים">
        <Row icon={Download} color="#0284c7" title="ייצוא גיבוי" sub="קובץ JSON עם כל הנתונים" onClick={exportBackup} />
        <Row icon={Upload} color="#0284c7" title="שחזור מגיבוי" onClick={() => fileRef.current?.click()} />
      </Group>
      </>
      )}

      <Group title="אודות">
        <Row icon={Info} color="#64748b" title="גרסה" right={<span className="muted">{__APP_VERSION__}</span>} />
        <Row icon={RefreshCw} color="#64748b" title="בדיקת עדכונים" onClick={() => window.dispatchEvent(new Event('tc-check-update'))} />
      </Group>

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void importBackup(f);
        }}
      />
      {editTarget && <TargetDialog onClose={() => setEditTarget(false)} />}
      {editLong && <LongShiftDialog onClose={() => setEditLong(false)} />}
      {creating && <CreateDialog admin onClose={() => setCreating(false)} onDone={() => { setCreating(false); go('today'); }} />}
    </div>
  );
}

/** Settings for the management roles: only what applies to them. */
function ManagementSettings({ go, mode, hasPersonal, onCreate }: { go: (p: string) => void; mode: Mode; hasPersonal: boolean; onCreate: () => void }) {
  const { service } = useData();
  const team = useTeam();
  const { toast, confirm } = useDialogs();
  const [renaming, setRenaming] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [annOpen, setAnnOpen] = useState(false);
  const b = service.settings().business;

  const newCode = async () => {
    if (!b || !team) return;
    const ok = await confirm({
      title: 'יצירת קוד הצטרפות חדש',
      message: `הקוד ${b.code} יפסיק לעבוד מיד. עובדים שכבר הצטרפו נשארים — רק מצטרפים חדשים יצטרכו את הקוד החדש.`,
      confirmText: 'יצירת קוד חדש',
    });
    if (!ok) return;
    try {
      const code = await team.regenerateCode(b.id);
      await service.updateSettings({ business: { ...b, code } });
      toast(`הקוד החדש: ${code}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const remove = async () => {
    if (!b || !team) return;
    const ok = await confirm({
      title: 'מחיקת העסק',
      message: (
        <>
          <p>למחוק לצמיתות את "{b.name}"?</p>
          <p>הצוות, האישורים והתעריפים שקבעת יימחקו. כל עובד נשאר עם השעות שלו כמעסיק פרטי.</p>
        </>
      ),
      checkboxLabel: 'אני מבין/ה שלא ניתן לשחזר את העסק',
      confirmText: 'מחיקה סופית',
      danger: true,
    });
    if (!ok) return;
    try {
      await team.ownerDeleteBusiness(b.id);
      await service.updateSettings({ business: null });
      toast('העסק נמחק');
      go('settings');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <>
      {mode === 'business' && b && (
        <Group title="העסק">
          <Row title="שם העסק" right={<span className="muted">{b.name}</span>} onClick={b.suspended ? undefined : () => setRenaming(true)} />
          <Row
            title="קוד הצטרפות לעובדים"
            right={<span className="muted" dir="ltr">{b.code}</span>}
            onClick={() => void navigator.clipboard?.writeText(b.code).then(() => toast('הקוד הועתק'))}
            chevron={false}
          />
          <Row title={<span className="accent-text">הזמנת עובד</span>} onClick={() => void shareInvite(b.name, b.code, toast)} chevron={false} />
          {!b.suspended && <Row title="יצירת קוד חדש" sub="אם הקוד הגיע למי שלא צריך — הישן יפסיק לעבוד" onClick={newCode} chevron={false} />}
          {!b.suspended && (
            <Row
              title="שעות נוספות ושבת"
              right={<span className="muted">{hasPayRules(b.payRules) ? [b.payRules?.overtime && 'נוספות', b.payRules?.shabbat && 'שבת'].filter(Boolean).join(' + ') : 'כבוי'}</span>}
              onClick={() => setPayOpen(true)}
            />
          )}
          {!b.suspended && <Row title="הודעות לעובדים" onClick={() => setAnnOpen(true)} />}
          {!b.suspended && <Row title="מחיקת העסק" danger onClick={remove} chevron={false} />}
        </Group>
      )}
      {mode === 'admin' && <AdminSystemGroup />}
      {renaming && b && <RenameBusinessDialog id={b.id} initial={b.name} onClose={() => setRenaming(false)} />}
      {payOpen && b && <BusinessPayDialog onClose={() => setPayOpen(false)} />}
      {annOpen && b && <AnnouncementsDialog businessId={b.id} onClose={() => setAnnOpen(false)} />}
      {(!hasPersonal || (mode === 'admin' && !b)) && (
        <Group title="עוד">
          {!hasPersonal && (
            <Row title="רישום שעות לעצמי" sub="מוסיף שעון ויומן אישיים" onClick={() => go('settings/employer/new')} />
          )}
          {mode === 'admin' && !b && <Row title="פתיחת עסק משלי" onClick={onCreate} />}
        </Group>
      )}
    </>
  );
}

function RenameBusinessDialog({ id, initial, onClose }: { id: string; initial: string; onClose: () => void }) {
  const { service } = useData();
  const team = useTeam();
  const { toast } = useDialogs();
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!team || !name.trim()) return;
    setBusy(true);
    try {
      await team.renameBusiness(id, name);
      const cur = service.settings().business;
      if (cur) await service.updateSettings({ business: { ...cur, name: name.trim() } });
      toast('שם העסק עודכן');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };
  return (
    <Modal title="שם העסק" onClose={onClose}>
      <div className="form">
        <label>
          שם העסק
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy || !name.trim() || name.trim() === initial} onClick={save}>{busy ? '…' : 'שמירה'}</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

function TargetDialog({ onClose }: { onClose: () => void }) {
  const { service } = useData();
  const [v, setV] = useState(String(service.settings().dailyTargetHours));
  const save = async () => {
    const n = Number(v);
    if (!(n > 0 && n <= 24)) return;
    await service.updateSettings({ dailyTargetHours: n });
    onClose();
  };
  return (
    <Modal title="יום עבודה מלא" onClose={onClose}>
      <div className="form">
        <label>
          שעות ביום
          <input type="number" inputMode="decimal" min="1" max="24" step="0.5" value={v} onChange={(e) => setV(e.target.value)} autoFocus />
        </label>
      </div>
      <div className="actions">
        <button className="btn primary" onClick={save}>שמירה</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

function LongShiftDialog({ onClose }: { onClose: () => void }) {
  const { service } = useData();
  const [v, setV] = useState(String(service.settings().longShiftHours ?? 10));
  const save = async () => {
    const n = Number(v);
    if (!(n >= 0 && n <= 24)) return;
    await service.updateSettings({ longShiftHours: n });
    onClose();
  };
  return (
    <Modal title="תזכורת לרישום שלא נסגר" onClose={onClose}>
      <div className="form">
        <label>
          להזכיר אחרי (שעות, 0 = כבוי)
          <input type="number" inputMode="decimal" min="0" max="24" step="0.5" value={v} onChange={(e) => setV(e.target.value)} autoFocus />
        </label>
      </div>
      <div className="actions">
        <button className="btn primary" onClick={save}>שמירה</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

function BusinessPayDialog({ onClose }: { onClose: () => void }) {
  const { service } = useData();
  const team = useTeam();
  const { toast } = useDialogs();
  const b = service.settings().business!;
  const [rules, setRules] = useState<PayRules>(b.payRules ?? {});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!team) return;
    setBusy(true);
    try {
      const next = hasPayRules(rules) ? rules : null;
      await team.setPayRules(b.id, next);
      await service.updateSettings({ business: { ...b, payRules: next } });
      toast('נשמר — חל על כל העובדים');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
      setBusy(false);
    }
  };
  return (
    <Modal title="שעות נוספות ושבת" onClose={onClose}>
      <p className="muted small-text">הכללים חלים על כל העובדים בעסק: בחישוב השכר אצלך ובאפליקציה שלהם.</p>
      <PayRulesGroup value={rules} onChange={setRules} bare />
      <div className="actions">
        <button className="btn primary" disabled={busy} onClick={save}>{busy ? '…' : 'שמירה'}</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

function AnnouncementsDialog({ businessId, onClose }: { businessId: string; onClose: () => void }) {
  const team = useTeam();
  const { toast, confirm } = useDialogs();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const { data, reload } = useCached(`biz:${businessId}:ann`, () => team!.businessAnnouncements([businessId]), [] as Announcement[]);
  const post = async () => {
    if (!team || !msg.trim()) return;
    setBusy(true);
    try {
      await team.postAnnouncement(businessId, msg);
      setMsg('');
      toast('ההודעה נשלחה לעובדים');
      await reload();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: number) => {
    if (!team || !(await confirm({ title: 'מחיקת הודעה', message: 'למחוק את ההודעה?', confirmText: 'מחיקה', danger: true }))) return;
    await team.deleteAnnouncement(id).catch((e) => toast((e as Error).message, 'error'));
    await reload();
  };
  return (
    <Modal title="הודעות לעובדים" onClose={onClose}>
      <div className="form">
        <label>
          הודעה חדשה
          <textarea rows={3} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="למשל: ביום שישי העסק סגור" autoFocus />
        </label>
        <span className="muted small-text">ההודעה תופיע במסך הראשי אצל כל העובדים.</span>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy || !msg.trim()} onClick={post}>{busy ? '…' : 'שליחה'}</button>
        <button className="btn" onClick={onClose}>סגירה</button>
      </div>
      {data.length > 0 && (
        <ul className="ann-list">
          {data.map((a) => (
            <li key={a.id}>
              <span>{a.message}<small className="muted"> · {formatDate(Date.parse(a.created_at))}</small></span>
              <button className="icon-btn" aria-label="מחיקה" onClick={() => void remove(a.id)}><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
