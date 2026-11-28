import { useState } from 'react';
import type { Point } from '../domain/stats';

interface Props {
  points: Point[];
  value: (p: Point) => number;
  format: (v: number) => string;
  height?: number;
  color?: string;
  /** Which indexes get an axis label (default: a few evenly spaced). */
  labelEvery?: number;
  /** Fixed readout text when nothing is selected. */
  hint?: string;
}

const W = 320;

/**
 * Minimal RTL bar chart: first point on the right. Tap/hover a bar to read its value.
 * One series, one axis; thin rounded bars with a 2px gap.
 */
export function BarChart({ points, value, format, height = 120, color = '#0d9488', labelEvery, hint }: Props) {
  const [sel, setSel] = useState<number | null>(null);
  const n = points.length;
  const max = Math.max(...points.map(value), 0.0001);
  const gap = 2;
  const bw = Math.max(1, (W - gap * (n - 1)) / n);
  const plotH = height - 16;
  const every = labelEvery ?? (n > 20 ? 10 : 1);
  const xOf = (i: number) => W - (i + 1) * (bw + gap) + gap;
  const shown = sel !== null ? points[sel] : null;

  return (
    <div className="bar-chart">
      <div className="readout">
        {shown ? (
          <>
            {shown.title}: <b>{format(value(shown))}</b>
          </>
        ) : (
          <span className="muted">{hint ?? 'לחיצה על עמודה להצגת ערך'}</span>
        )}
      </div>
      <svg viewBox={`0 0 ${W} ${height}`} width="100%" role="img" onMouseLeave={() => setSel(null)}>
        <line x1={0} x2={W} y1={plotH} y2={plotH} stroke="#e5e7eb" />
        {points.map((p, i) => {
          const v = value(p);
          const h = (v / max) * (plotH - 4);
          const x = xOf(i);
          return (
            <g key={p.key} onMouseEnter={() => setSel(i)} onClick={() => setSel(i)}>
              {/* hit target larger than the mark */}
              <rect x={x - gap / 2} y={0} width={bw + gap} height={plotH} fill="transparent" />
              {v > 0 && (
                <rect
                  x={x}
                  y={plotH - h}
                  width={bw}
                  height={h}
                  rx={Math.min(4, bw / 2)}
                  fill={color}
                  opacity={sel === null || sel === i ? 1 : 0.45}
                />
              )}
              {(i % every === 0 || i === n - 1) && (
                <text x={x + bw / 2} y={height - 3} fontSize={9} fill="#6b7280" textAnchor="middle">
                  {p.label}
                </text>
              )}
              <title>{`${p.title}: ${format(v)}`}</title>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
