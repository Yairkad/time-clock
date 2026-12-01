import { Check, LogOut, Trash2, TriangleAlert } from 'lucide-react';
import { LeaveDialog } from './Businesses';
import { useState } from 'react';
import { useDialogs } from '../../components/Dialogs';
import { Group, Row, SubHeader } from '../../components/SettingsList';
import { useData } from '../../data/context';
import { EMPLOYER_COLORS } from '../../data/service';
import { currentRate, dateKeyToDisplay, DEFAULT_PAY_RULES, formatRate, hasPayRules, sortRates, toDateKey } from '../../domain/calc';
import type { PayRules } from '../../domain/types';

/** Create (id = 'new') or edit an employer. */
export function EmployerScreen({ id, onBack }: { id: string; onBack: () => void }) {
  const { service } = useData();
  const { toast, confirm } = useDialogs();
  const employer = id === 'new' ? undefined : service.employer(id);
  const today = toDateKey(Date.now());
  const [name, setName] = useState(employer?.name ?? '');
  const [color, setColor] = useState(employer ? service.colorOf(employer) : service.nextEmployerColor());
  const [rate, setRate] = useState(employer ? String(currentRate(employer)) : '');
  const [rateFrom, setRateFrom] = useState(today);
  const [contactEmail, setContactEmail] = useState(employer?.contactEmail ?? '');
  const [contactPhone, setContactPhone] = useState(employer?.contactPhone ?? '');
  const [leaving, setLeaving] = useState(false);
  const [rules, setRules] = useState<PayRules>(employer?.payRules ?? {});

  if (id !== 'new' && !employer) {
    return (
      <div className="settings2">
        <SubHeader onBack={onBack} />
        <div className="empty small">המעסיק לא נמצא.</div>
      </div>
    );
  }

  const isActive = employer && service.settings().activeEmployerId === employer.id;
  const rateChanged = employer && Number(rate) !== currentRate(employer);
  const affected = employer && rateChanged && rateFrom ? service.entriesFrom(employer.id, rateFrom) : 0;

  const save = async () => {
    const r = Number(rate);
    if (!name.trim()) return toast('יש להזין שם מעסיק', 'error');
    if (!rate || !(r >= 0)) return toast('יש להזין תעריף תקין', 'error');
    if (contactEmail.trim() && !/^\S+@\S+\.\S+$/.test(contactEmail.trim())) return toast('כתובת מייל לא תקינה', 'error');
    if (employer) {
      const effRate = employer.ratesLocked ? currentRate(employer) : r;
      await service.updateEmployer(employer.id, { name, rate: effRate, rateFrom: rateFrom || today, color, contactEmail, contactPhone, payRules: hasPayRules(rules) ? rules : null });
    } else {
      const e = await service.addEmployer({ name, rate: r, color, contactEmail, contactPhone });
      if (hasPayRules(rules)) await service.updateEmployer(e.id, { name, rate: r, rateFrom: today, color, contactEmail, contactPhone, payRules: rules });
    }
    toast('נשמר');
    onBack();
  };

  const remove = async () => {
    if (!employer) return;
    if (employer.businessId) {
      toast('מעסיק מנוהל: יש לעזוב את העסק קודם (כפתור "עזיבת העסק" למטה)', 'error');
      return;
    }
    const count = service.shifts(employer.id).length;
    const active = service.activeShift()?.employerId === employer.id;
    const ok = await confirm({
      title: `מחיקת "${employer.name}"`,
      message: (
        <>
          <p>פעולה זו תמחק את המעסיק ואת כל היסטוריית השעות שלו ({count} רישומים).</p>
          {active && <p className="warn"><TriangleAlert size={16} /> קיים רישום פעיל אצל מעסיק זה.</p>}
          <p>מומלץ לייצא גיבוי לפני המחיקה.</p>
        </>
      ),
      checkboxLabel: 'אני מבין/ה שכל השעות של מעסיק זה יימחקו',
      confirmText: 'מחיקה סופית',
      danger: true,
    });
    if (ok) {
      await service.deleteEmployer(employer.id);
      toast('המעסיק נמחק');
      onBack();
    }
  };

  return (
    <div className="settings2">
      <SubHeader title={employer ? employer.name : 'מעסיק חדש'} onBack={onBack} />
      {employer?.businessId && <p className="managed-note">מנוהל ע״י העסק — המנהל רואה את השעות שנרשמות כאן.</p>}

      <Group title="פרטים">
        <div className="sgroup-pad form">
          <label>
            שם המעסיק / העסק
            <input value={name} onChange={(e) => setName(e.target.value)} autoFocus={!employer} />
          </label>
          <div>
            <div className="field-label">צבע</div>
            <div className="swatches" role="radiogroup" aria-label="צבע">
              {EMPLOYER_COLORS.map((c) => (
                <button
                  key={c}
                  className={`swatch-btn ${c === color ? 'on' : ''}`}
                  style={{ background: c }}
                  role="radio"
                  aria-checked={c === color}
                  aria-label={c}
                  onClick={() => setColor(c)}
                >
                  {c === color && <Check size={16} color="#fff" />}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Group>

      <Group title="תעריף">
        <div className="sgroup-pad form">
          <label>
            תעריף שעתי (₪)
            <input type="number" inputMode="decimal" min="0" step="0.01" value={rate} disabled={!!employer?.ratesLocked} onChange={(e) => setRate(e.target.value)} />
            {employer?.ratesLocked && <span className="muted small-text">התעריף נקבע ע״י המנהל.</span>}
          </label>
          {rateChanged && !employer?.ratesLocked && (
            <label>
              התעריף החדש בתוקף מתאריך
              <input type="date" value={rateFrom} onChange={(e) => setRateFrom(e.target.value)} />
              <span className="muted small-text">
                רישומים לפני {rateFrom ? dateKeyToDisplay(rateFrom) : 'התאריך'} נשארים בתעריף הקודם.
                {affected > 0 && ` ${affected} רישומים מתאריך זה ואילך יעודכנו לתעריף החדש.`}
              </span>
            </label>
          )}
          {employer && employer.rates.length > 1 && (
            <div className="rate-history">
              <div className="field-label">היסטוריית תעריפים</div>
              <ul>
                {sortRates(employer.rates).map((r, i) => (
                  <li key={r.from}>
                    {i === 0 ? 'מההתחלה' : `מ־${dateKeyToDisplay(r.from)}`}: {formatRate(r.rate)}
                    {i > 0 && (
                      <button
                        className="link"
                        onClick={async () => {
                          if (await confirm({ title: 'הסרת תעריף', message: 'להסיר את התעריף מההיסטוריה? הרישומים בתקופה שלו יחושבו לפי התעריף הקודם.' })) {
                            await service.removeRate(employer.id, r.from);
                          }
                        }}
                      >
                        הסר
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </Group>

      <PayRulesGroup
        value={employer?.businessId ? employer.payRules ?? {} : rules}
        onChange={setRules}
        readOnly={!!employer?.businessId}
        note={employer?.businessId ? 'נקבע ע״י המנהל.' : undefined}
      />

      <Group title="שליחת דוחות">
        <div className="sgroup-pad form">
          <label>
            מייל
            <input type="email" dir="ltr" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="אופציונלי" />
          </label>
          <label>
            וואטסאפ
            <input type="tel" dir="ltr" inputMode="tel" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} placeholder="050-0000000" />
          </label>
        </div>
      </Group>

      <button className="btn primary wide" onClick={save}>שמירה</button>

      {employer && (
        <Group>
          {!isActive && (
            <Row
              icon={Check}
              title="הגדר כמעסיק פעיל"
              onClick={() => service.updateSettings({ activeEmployerId: employer.id })}
              chevron={false}
            />
          )}
          {employer.businessId ? (
            <Row icon={LogOut} color="#dc2626" title="עזיבת העסק" danger onClick={() => setLeaving(true)} chevron={false} />
          ) : (
            <Row icon={Trash2} color="#dc2626" title="מחיקת מעסיק" danger onClick={remove} chevron={false} />
          )}
        </Group>
      )}
      {leaving && employer && <LeaveDialog employer={employer} onClose={() => setLeaving(false)} />}
    </div>
  );
}

/** Overtime and Shabbat pay (Israeli defaults). Shared with the business manager's settings. */
export function PayRulesGroup({ value, onChange, readOnly, note, bare }: {
  value: PayRules; onChange: (r: PayRules) => void; readOnly?: boolean; note?: string; bare?: boolean;
}) {
  const r = { ...DEFAULT_PAY_RULES, ...value };
  const set = (patch: Partial<PayRules>) => onChange({ ...value, ...patch });
  const num = (v: string) => (v === '' ? undefined : Number(v));
  const body = (
    <div className="sgroup-pad form">
      {note && <span className="muted small-text">{note}</span>}
      <SwitchRow
        title="שעות נוספות"
        sub={`אחרי ${r.dayHours} שעות ביום: ${r.ot1Hours} שעות ב־125%, ומעבר לזה 150%`}
        checked={!!value.overtime}
        disabled={readOnly}
        onChange={(v) => set({ overtime: v })}
      />
      {value.overtime && !readOnly && (
        <div className="pay-sub">
          <label>
            שעות רגילות ביום
            <input type="number" inputMode="decimal" step="0.1" min="1" value={value.dayHours ?? ''} placeholder={String(r.dayHours)} onChange={(e) => set({ dayHours: num(e.target.value) })} />
          </label>
          <label>
            שעות ב־125%
            <input type="number" inputMode="decimal" step="0.5" min="0" value={value.ot1Hours ?? ''} placeholder={String(r.ot1Hours)} onChange={(e) => set({ ot1Hours: num(e.target.value) })} />
          </label>
        </div>
      )}
      <SwitchRow
        title="תוספת שבת"
        sub="150% על שעות ביום שבת"
        checked={!!value.shabbat}
        disabled={readOnly}
        onChange={(v) => set({ shabbat: v })}
      />
    </div>
  );
  return bare ? body : <Group title="שעות נוספות ושבת">{body}</Group>;
}

/** A settings row with an on/off switch. */
export function SwitchRow({ title, sub, checked, disabled, onChange }: {
  title: string; sub?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <label className={`switch-row ${disabled ? 'disabled' : ''}`}>
      <span>
        {title}
        {sub && <small>{sub}</small>}
      </span>
      <input type="checkbox" className="switch" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
