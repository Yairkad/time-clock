import { Building2, LogIn, Plus, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Modal, useDialogs } from '../../components/Dialogs';
import { Group, Row } from '../../components/SettingsList';
import { useData, useSync, useTeam } from '../../data/context';
import type { Employer } from '../../domain/types';

/** Settings group: the business you own (manager) and businesses you joined (employee). */
export function BusinessesGroup({ go }: { go: (path: string) => void }) {
  const { service } = useData();
  const { status } = useSync();
  const team = useTeam();
  const [dialog, setDialog] = useState<'create' | 'join' | null>(null);
  const [leaving, setLeaving] = useState<Employer | null>(null);
  const signedIn = !!team && status.state !== 'signed-out' && status.state !== 'disabled';
  const owned = service.settings().business;
  const joined = service.employers().filter((e) => e.businessId);

  // Refresh the owned business from the server (e.g. created on another device).
  useEffect(() => {
    if (!signedIn || !team) return;
    team
      .ownedBusiness()
      .then((b) => {
        const cur = service.settings().business;
        const next = b ? { id: b.id, name: b.name, code: b.join_code } : null;
        if (JSON.stringify(cur ?? null) !== JSON.stringify(next)) void service.updateSettings({ business: next });
      })
      .catch(() => {});
  }, [signedIn, team, service]);

  if (!team) return null;

  return (
    <Group title="עסקים וצוות">
      {!signedIn ? (
        <Row icon={Users} title="ניהול צוות או הצטרפות לעסק" sub="נדרשת התחברות לחשבון" onClick={() => go('settings/profile')} />
      ) : (
        <>
          {owned && (
            <Row icon={Building2} title={owned.name} sub={`מנהל · קוד הצטרפות ${owned.code}`} onClick={() => go('team')} />
          )}
          {joined.map((e) => (
            <Row
              key={e.id}
              lead={<span className="emp-dot" style={{ background: service.colorOf(e) }} />}
              title={e.name}
              sub="עובד · מנוהל ע״י העסק"
              onClick={() => setLeaving(e)}
            />
          ))}
          {!owned && <Row icon={Plus} title={<span className="accent-text">פתיחת עסק (מנהל)</span>} onClick={() => setDialog('create')} chevron={false} />}
          <Row icon={LogIn} title={<span className="accent-text">הצטרפות לעסק בקוד</span>} onClick={() => setDialog('join')} chevron={false} />
        </>
      )}
      {dialog === 'create' && (
        <CreateDialog
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            go('team');
          }}
        />
      )}
      {dialog === 'join' && <JoinDialog onClose={() => setDialog(null)} />}
      {leaving && <LeaveDialog employer={leaving} onClose={() => setLeaving(null)} />}
    </Group>
  );
}

function CreateDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { service } = useData();
  const team = useTeam()!;
  const { toast } = useDialogs();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim()) return toast('יש להזין שם עסק', 'error');
    setBusy(true);
    try {
      const b = await team.createBusiness(name);
      await service.updateSettings({ business: { id: b.id, name: b.name, code: b.join_code } });
      toast('העסק נפתח');
      onDone();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="פתיחת עסק" onClose={onClose}>
      <p className="muted small-text">תקבל קוד הצטרפות לשלוח לעובדים. תראה רק את השעות שהם רושמים אצלך.</p>
      <div className="form">
        <label>
          שם העסק
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </label>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy} onClick={save}>{busy ? '…' : 'פתיחה'}</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

function JoinDialog({ onClose }: { onClose: () => void }) {
  const { service } = useData();
  const team = useTeam()!;
  const { toast } = useDialogs();
  const [code, setCode] = useState('');
  const [rate, setRate] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const r = Number(rate);
    if (!code.trim()) return toast('יש להזין קוד', 'error');
    if (!rate || !(r >= 0)) return toast('יש להזין תעריף שעתי', 'error');
    setBusy(true);
    try {
      const s = service.settings();
      const b = await team.joinBusiness(code, s.profileName || s.defaultEmployeeName);
      const existing = service.employers().find((e) => e.businessId === b.id);
      const e = existing ?? (await service.addEmployer({ name: b.name, rate: r, businessId: b.id }));
      await service.updateSettings({ activeEmployerId: e.id });
      toast(`הצטרפת ל"${b.name}"`);
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="הצטרפות לעסק" onClose={onClose}>
      <p className="muted small-text">הזן את הקוד שקיבלת מהמעסיק. המעסיק יראה רק את השעות שתרשום אצלו.</p>
      <div className="form">
        <label>
          קוד הצטרפות
          <input className="code-input" dir="ltr" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABC-1234" autoFocus />
        </label>
        <label>
          תעריף שעתי (₪)
          <input type="number" inputMode="decimal" min="0" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} />
        </label>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy} onClick={save}>{busy ? '…' : 'הצטרפות'}</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

function LeaveDialog({ employer, onClose }: { employer: Employer; onClose: () => void }) {
  const { service } = useData();
  const team = useTeam()!;
  const { toast } = useDialogs();
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState(false);
  const leave = async () => {
    setBusy(true);
    try {
      await team.leaveBusiness(employer.businessId!, keep);
      await service.setEmployerBusiness(employer.id, undefined);
      toast(`עזבת את "${employer.name}"`);
      onClose();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={`עזיבת "${employer.name}"`} onClose={onClose}>
      <p>השעות שלך נשארות אצלך. המעסיק יפסיק לראות שעות חדשות.</p>
      <label className="check">
        <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
        המעסיק ימשיך לראות את השעות הקודמות (לצורך שכר)
      </label>
      <div className="actions">
        <button className="btn danger" disabled={busy} onClick={leave}>{busy ? '…' : 'עזיבה'}</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}
