import { ArrowRight } from 'lucide-react';
import { PeriodPicker, usePeriod } from '../components/PeriodPicker';
import { BarChart } from '../components/BarChart';
import { useActiveEmployer, useData } from '../data/context';
import { formatHM, formatMoney, inPeriod, periodLabel, totals } from '../domain/calc';
import { dailyPoints, monthlyPoints } from '../domain/stats';

const hm = (h: number) => formatHM(h * 3_600_000);
const CATEGORICAL = ['#0d9488', '#d97706', '#6366f1', '#db2777', '#65a30d', '#0284c7', '#7c3aed', '#64748b'];

export function Stats({ onBack }: { onBack: () => void }) {
  const { service } = useData();
  const employer = useActiveEmployer();
  const [period, setPeriod] = usePeriod();
  if (!employer) return null;

  const shifts = service.shifts(employer.id);
  const days = dailyPoints(shifts, period);
  const months = monthlyPoints(shifts);
  const worked = days.filter((d) => d.hours > 0);
  const avg = worked.length ? worked.reduce((a, d) => a + d.hours, 0) / worked.length : 0;
  const employers = service.employers();
  const perEmployer = employers.map((e, i) => ({
    e,
    color: CATEGORICAL[i % CATEGORICAL.length],
    t: totals(service.shifts(e.id).filter((s) => inPeriod(s, period))),
  }));
  const maxMs = Math.max(...perEmployer.map((x) => x.t.ms), 1);

  return (
    <div className="stats">
      <div className="toolbar">
        <button className="btn" onClick={onBack}>
          <ArrowRight size={18} /> חזרה
        </button>
        <h2>סטטיסטיקה — {employer.name}</h2>
      </div>
      <PeriodPicker value={period} onChange={setPeriod} />

      <section className="card">
        <h3>שעות לפי יום · {periodLabel(period)}</h3>
        <BarChart points={days} value={(p) => p.hours} format={hm} height={130} />
        <p className="small-text">
          ממוצע ליום עבודה: <b>{hm(avg)}</b> · {worked.length} ימי עבודה
        </p>
      </section>

      <section className="card">
        <h3>שעות לפי חודש · 12 חודשים</h3>
        <BarChart points={months} value={(p) => p.hours} format={hm} />
      </section>

      <section className="card">
        <h3>שכר לפי חודש · 12 חודשים</h3>
        <BarChart points={months} value={(p) => p.wage} format={formatMoney} height={100} />
      </section>

      {employers.length > 1 && (
        <section className="card">
          <h3>לפי מעסיק · {periodLabel(period)}</h3>
          {perEmployer.map(({ e, color, t }) => (
            <div className="hbar" key={e.id}>
              <span className="hbar-name">
                <i className="swatch" style={{ background: color }} />
                {e.name}
              </span>
              <div className="hbar-track">
                <div style={{ width: `${(t.ms / maxMs) * 100}%`, background: color }} />
              </div>
              <b>{formatHM(t.ms)}</b>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
