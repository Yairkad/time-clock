import { ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useData } from '../data/context';
import { MODE_LABEL, type Mode } from '../nav';

/** Switches between the account's roles (shown only when it has more than one). */
export function RoleSwitch({ mode, modes, onSwitch, variant }: { mode: Mode; modes: Mode[]; onSwitch: (m: Mode) => void; variant: 'top' | 'side' }) {
  const { service } = useData();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  if (modes.length < 2) return null;
  const s = service.settings();
  return (
    <div className={`role-switch ${variant}`} ref={ref}>
      <button className="role-chip" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        {MODE_LABEL[mode].title}
        <ChevronDown size={16} />
      </button>
      {open && (
        <div className="role-menu" role="menu">
          <div className="role-menu-title">מעבר בין תפקידים</div>
          {modes.map((m) => (
            <button
              key={m}
              role="menuitem"
              className={m === mode ? 'on' : ''}
              onClick={() => {
                setOpen(false);
                onSwitch(m);
              }}
            >
              <b>{MODE_LABEL[m].title}</b>
              <small>{MODE_LABEL[m].sub(s)}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
