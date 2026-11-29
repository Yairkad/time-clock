import { Building2, Check, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useDialogs } from '../../components/Dialogs';
import { Group, Row, SubHeader } from '../../components/SettingsList';
import { useTeam } from '../../data/context';
import type { AdminBusiness, BusinessRequest } from '../../data/team';
import { formatDate } from '../../domain/calc';

/** System admin: approve or reject requests to open a business. */
export function AdminScreen({ onBack }: { onBack?: () => void }) {
  const team = useTeam();
  const { toast, confirm } = useDialogs();
  const [list, setList] = useState<BusinessRequest[]>([]);
  const [businesses, setBusinesses] = useState<AdminBusiness[]>([]);
  const [loading, setLoading] = useState(true);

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

  const pending = list.filter((r) => r.status === 'pending');
  const done = list.filter((r) => r.status !== 'pending');
  const who = (r: BusinessRequest) => `${r.display_name || 'ללא שם'} · ${r.username} · ${formatDate(Date.parse(r.created_at))}`;

  return (
    <div className="settings2">
      {onBack ? <SubHeader title="ניהול מערכת" onBack={onBack} /> : <h2>ניהול מערכת</h2>}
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
            icon={Building2}
            title={b.name}
            sub={[
              `מנהל: ${b.owner_name || b.owner_username}`,
              `${b.employees} עובדים`,
              b.working_now ? `${b.working_now} בעבודה עכשיו` : '',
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
    </div>
  );
}
