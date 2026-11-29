import { useRef, useState, type ReactNode } from 'react';

const ACTIONS_W = 150;

/**
 * Row that slides to reveal actions (swipe toward the left in RTL).
 * A plain tap calls onTap; the reveal state is controlled by the parent so only one row is open.
 */
export function SwipeRow({
  open, onOpen, onClose, onTap, actions, children, className = '',
}: {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onTap: () => void;
  actions: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const start = useRef<{ x: number; y: number; base: number } | null>(null);
  const horizontal = useRef<boolean | null>(null);
  const moved = useRef(false);
  const [drag, setDrag] = useState<number | null>(null);

  const offset = drag ?? (open ? -ACTIONS_W : 0);

  const down = (x: number, y: number) => {
    start.current = { x, y, base: open ? -ACTIONS_W : 0 };
    horizontal.current = null;
    moved.current = false;
  };
  const move = (x: number, y: number, prevent: () => void) => {
    if (!start.current) return;
    const dx = x - start.current.x;
    const dy = y - start.current.y;
    if (horizontal.current === null && Math.abs(dx) + Math.abs(dy) > 6) horizontal.current = Math.abs(dx) > Math.abs(dy);
    if (!horizontal.current) return;
    prevent();
    moved.current = true;
    setDrag(Math.max(-ACTIONS_W - 30, Math.min(0, start.current.base + dx)));
  };
  const up = () => {
    if (!start.current) return;
    if (moved.current && drag !== null) {
      if (drag < -ACTIONS_W / 2) onOpen();
      else onClose();
    }
    start.current = null;
    setDrag(null);
  };

  return (
    <div className={`swipe ${className}`}>
      {offset !== 0 && (
        <div className="swipe-actions" style={{ width: ACTIONS_W }}>
          {actions}
        </div>
      )}
      <div
        className="swipe-content"
        style={{ transform: `translateX(${offset}px)`, transition: drag === null ? 'transform .2s ease' : 'none' }}
        onTouchStart={(e) => down(e.touches[0].clientX, e.touches[0].clientY)}
        onTouchMove={(e) => move(e.touches[0].clientX, e.touches[0].clientY, () => {})}
        onTouchEnd={up}
        onMouseDown={(e) => down(e.clientX, e.clientY)}
        onMouseMove={(e) => e.buttons === 1 && move(e.clientX, e.clientY, () => e.preventDefault())}
        onMouseUp={up}
        onMouseLeave={() => start.current && up()}
        onClick={() => {
          if (moved.current) return;
          if (open) onClose();
          else onTap();
        }}
      >
        {children}
      </div>
    </div>
  );
}
