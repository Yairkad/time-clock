import { Check, LogOut, Trash2, TriangleAlert } from 'lucide-react';
import { LeaveDialog } from './Businesses';
import { useState } from 'react';
import { useDialogs } from '../../components/Dialogs';
import { Group, Row, SubHeader } from '../../components/SettingsList';
import { useData } from '../../data/context';
import { EMPLOYER_COLORS } from '../../data/service';
import { currentRate, dateKeyToDisplay, formatMoney, sortRates, toDateKey } from '../../domain/calc';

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
      await service.updateEmployer(employer.id, { name, rate: effRate, rateFrom: rateFrom || today, color, contactEmail, contactPhone });
    } else {
      await service.addEmployer({ name, rate: r, color, contactEmail, contactPhone });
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
                    {i === 0 ? 'מההתחלה' : `מ־${dateKeyToDisplay(r.from)}`}: {formatMoney(r.rate)}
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
