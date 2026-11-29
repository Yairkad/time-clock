import type { ReactNode } from 'react';

/**
 * Circular progress toward the daily target. Past 100% the ring stays full
 * and an amber arc shows the overtime portion.
 */
export function ProgressRing({ fraction, color, size = 236, children }: { fraction: number; color: string; size?: number; children: ReactNode }) {
  const stroke = 12;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const main = Math.min(1, Math.max(0, fraction));
  const over = Math.min(1, Math.max(0, fraction - 1));
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--track)" strokeWidth={stroke} />
          {main > 0.002 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${c * main} ${c}`}
            style={{ transition: 'stroke-dasharray .6s ease' }}
          />
          )}
          {over > 0 && (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke="#d97706"
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={`${c * over} ${c}`}
            />
          )}
        </g>
      </svg>
      <div className="ring-center">{children}</div>
    </div>
  );
}
