import { ChevronLeft, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export function Group({ title, action, children }: { title?: string; action?: { label: string; onClick: () => void }; children: ReactNode }) {
  return (
    <div className="sgroup">
      {(title || action) && (
        <div className="sgroup-title">
          {title}
          {action && <button className="link-btn" onClick={action.onClick}>{action.label} ›</button>}
        </div>
      )}
      <div className="sgroup-body">{children}</div>
    </div>
  );
}

interface RowProps {
  icon?: LucideIcon;
  /** Icon tint (hex). */
  color?: string;
  /** Custom leading element instead of an icon. */
  lead?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  right?: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  chevron?: boolean;
}

export function Row({ icon: Icon, color = '#0f766e', lead, title, sub, right, onClick, danger, chevron = !!onClick }: RowProps) {
  const content = (
    <>
      {lead ??
        (Icon && (
          <span className="srow-icon" style={{ background: `${color}1f`, color }}>
            <Icon size={18} />
          </span>
        ))}
      <span className="srow-text">
        <span className={danger ? 'srow-title danger-text' : 'srow-title'}>{title}</span>
        {sub && <small>{sub}</small>}
      </span>
      {right}
      {chevron && <ChevronLeft size={18} className="srow-chev" />}
    </>
  );
  return onClick ? (
    <button className="srow" onClick={onClick}>
      {content}
    </button>
  ) : (
    <div className="srow">{content}</div>
  );
}

/** Back link + title for settings sub-screens. */
export function SubHeader({ title, onBack, backLabel = 'הגדרות' }: { title?: string; onBack: () => void; backLabel?: string }) {
  return (
    <div className="subhead">
      <button className="link-back" onClick={onBack}>
        <ChevronLeft size={18} className="flip" /> {backLabel}
      </button>
      {title && <h2>{title}</h2>}
    </div>
  );
}
