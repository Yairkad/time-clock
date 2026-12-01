import { Building2, Hourglass, LogIn, Plus, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Modal, useDialogs } from '../../components/Dialogs';
import { Group, Row } from '../../components/SettingsList';
import { useData, useSync, useTeam } from '../../data/context';
import type { Employer } from '../../domain/types';
import { businessSetting, type BusinessRequest } from '../../data/team';
import { extractCode, takeInviteCode } from '../../invite';
import { CodeInput } from '../../components/CodeInput';

/** Settings group: the business you own (manager) and businesses you joined (employee). */
export function BusinessesGroup({ go }: { go: (path: string) => void }) {
  const { service } = useData();
  const { status } = useSync();
  const team = useTeam();
  const [dialog, setDialog] = useState<'create' | 'join' | null>(null);
  const [inviteCode, setInviteCode] = useState('');
  const [admin, setAdmin] = useState(false);
  const [request, setRequest] = useState<BusinessRequest | null>(null);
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
        const next = businessSetting(b);
        if (JSON.stringify(cur ?? null) !== JSON.stringify(next)) void service.updateSettings({ business: next });
      })
      .catch(() => {});
    team.isAdmin().then(setAdmin).catch(() => setAdmin(false));
    team.myRequest().then(setRequest).catch(() => setRequest(null));
  }, [signedIn, team, service, dialog]);

  // Opened from an invite link: offer to join with the code filled in.
  useEffect(() => {
    if (!signedIn) return;
    const check = () => {
      const c = takeInviteCode();
      if (c) {
        setInviteCode(c);
        setDialog('join');
      }
    };
    check();
    window.addEventListener('tc-invite', check);
    return () => window.removeEventListener('tc-invite', check);
  }, [signedIn]);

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
              onClick={() => go(`settings/employer/${e.id}`)}
            />
          ))}
          {!owned && request?.status === 'pending' && (
            <Row icon={Hourglass} color="#d97706" title={`בקשה לפתיחת "${request.name}"`} sub="ממתינה לאישור מנהל המערכת" />
          )}
          {!owned && request?.status === 'rejected' && (
            <Row icon={Hourglass} color="#dc2626" title={`הבקשה לפתיחת "${request.name}" נדחתה`} sub="אפשר לשלוח בקשה חדשה" />
          )}
          {!owned && request?.status !== 'pending' && (
            <Row
              icon={Plus}
              title={<span className="accent-text">{admin ? 'פתיחת עסק (מנהל)' : 'בקשה לפתיחת עסק (מנהל)'}</span>}
              onClick={() => setDialog('create')}
              chevron={false}
            />
          )}
          <Row icon={LogIn} title={<span className="accent-text">הצטרפות לעסק בקוד</span>} onClick={() => setDialog('join')} chevron={false} />
        </>
      )}
      {dialog === 'create' && (
        <CreateDialog
          admin={admin}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            go('team');
          }}
        />
      )}
      {dialog === 'join' && <JoinDialog initialCode={inviteCode} onClose={() => setDialog(null)} />}
    </Group>
  );
}

export function CreateDialog({ admin, onClose, onDone }: { admin: boolean; onClose: () => void; onDone: () => void }) {
  const { service } = useData();
  const team = useTeam()!;
  const { toast } = useDialogs();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim()) return toast('יש להזין שם עסק', 'error');
    setBusy(true);
    try {
      if (!admin) {
        const st = service.settings();
        await team.requestBusiness(name, st.profileName || st.defaultEmployeeName);
        toast('הבקשה נשלחה לאישור');
        onClose();
        return;
      }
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
    <Modal title={admin ? 'פתיחת עסק' : 'בקשה לפתיחת עסק'} onClose={onClose}>
      <p className="muted small-text">
        {admin ? '' : 'הבקשה תישלח לאישור מנהל המערכת. '}
        לאחר הפתיחה תקבל קוד הצטרפות לשלוח לעובדים, ותראה רק את השעות שהם רושמים אצלך.
      </p>
      <div className="form">
        <label>
          שם העסק
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </label>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy} onClick={save}>{busy ? '…' : admin ? 'פתיחה' : 'שליחת בקשה'}</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

export function JoinDialog({ onClose, initialCode = '' }: { onClose: () => void; initialCode?: string }) {
  const { service } = useData();
  const team = useTeam()!;
  const { toast } = useDialogs();
  const [code, setCode] = useState(initialCode);
  const [rate, setRate] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const r = rate ? Number(rate) : 0;
    const c = extractCode(code);
    if (!c) return toast('יש להזין את קוד ההצטרפות המלא (3 תווים ו־4 ספרות)', 'error');
    if (!(r >= 0)) return toast('תעריף לא תקין', 'error');
    setBusy(true);
    try {
      const s = service.settings();
      const b = await team.joinBusiness(c, s.profileName || s.defaultEmployeeName);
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
          <CodeInput value={code} onChange={setCode} autoFocus={!code} />
        </label>
        <label>
          תעריף שעתי (₪)
          <input type="number" inputMode="decimal" min="0" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="אופציונלי" />
          <span className="muted small-text">אם המנהל קובע תעריף — התעריף שלו יחליף את זה.</span>
        </label>
      </div>
      <div className="actions">
        <button className="btn primary" disabled={busy} onClick={save}>{busy ? '…' : 'הצטרפות'}</button>
        <button className="btn" onClick={onClose}>ביטול</button>
      </div>
    </Modal>
  );
}

export function LeaveDialog({ employer, onClose }: { employer: Employer; onClose: () => void }) {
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
