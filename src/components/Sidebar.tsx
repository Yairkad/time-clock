import { BarChart3, CalendarDays, Clock, Settings as SettingsIcon, Users, type LucideIcon } from 'lucide-react';
import { useData, useSync } from '../data/context';
import { Avatar } from './Avatar';

interface Item {
  id: string;
  label: string;
  Icon: LucideIcon;
}

/** Desktop navigation (right side in RTL). */
export function Sidebar({ tab, go, activeId, onEmployer }: { tab: string; go: (r: string) => void; activeId: string; onEmployer: (id: string) => void }) {
  const { service } = useData();
  const { status } = useSync();
  const s = service.settings();
  const employers = service.employers();
  const active = service.activeShift();
  const current = service.employer(activeId);
  const name = s.profileName || s.defaultEmployeeName || 'הפרופיל שלי';
  const items: Item[] = [
    { id: 'home', label: 'ראשי', Icon: Clock },
    { id: 'journal', label: 'יומן', Icon: CalendarDays },
    ...(s.business ? [{ id: 'team', label: 'צוות', Icon: Users }] : []),
    { id: 'stats', label: 'סטטיסטיקה', Icon: BarChart3 },
    { id: 'settings', label: 'הגדרות', Icon: SettingsIcon },
  ];
  const syncText =
    status.state === 'disabled' ? 'במכשיר בלבד' :
    status.state === 'signed-out' ? 'לא מחובר' :
    status.state === 'synced' ? `${status.email} · מסונכרן` :
    status.state === 'offline' ? 'אין אינטרנט' :
    status.state === 'error' ? 'שגיאת סנכרון' : 'מסנכרן…';

  return (
    <aside className="sidebar">
      <div className="sb-logo">
        <img src="icon.svg" alt="" />
        <b>שעון נוכחות</b>
      </div>

      {employers.length > 0 && (
        <label className="sb-employer">
          <span className="emp-dot-inline" style={{ background: service.colorOf(current) }} />
          <select value={activeId} aria-label="מעסיק פעיל" onChange={(e) => onEmployer(e.target.value)}>
            {employers.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}{active?.employerId === e.id ? ' ●' : ''}
              </option>
            ))}
          </select>
        </label>
      )}

      <nav className="sb-nav">
        {items.map(({ id, label, Icon }) => (
          <button key={id} className={tab === id ? 'on' : ''} onClick={() => go(id)}>
            <Icon size={19} strokeWidth={tab === id ? 2.4 : 1.9} />
            {label}
          </button>
        ))}
      </nav>

      <button className="sb-me" onClick={() => go('settings/profile')}>
        <Avatar name={name} size={36} />
        <span>
          <b>{name}</b>
          <small className={status.state === 'synced' ? 'ok' : ''}>{syncText}</small>
        </span>
      </button>
    </aside>
  );
}
