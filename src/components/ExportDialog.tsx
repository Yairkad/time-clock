import { FileSpreadsheet, FileText, Mail, MessageCircle, Sheet } from 'lucide-react';
import { useState } from 'react';
import { periodLabel } from '../domain/calc';
import type { BankDetails, Employer, Period, Shift } from '../domain/types';
import { buildPdfBlob, exportCsv, exportPdf, exportXlsx, fileBase, type ReportInput } from '../export/report';
import { formatHM, formatTotal, totals } from '../domain/calc';
import { sendReport } from '../native/sendReport';
import { Modal, useDialogs } from './Dialogs';
import { useData } from '../data/context';

/** Export the journal's current period as PDF / Excel / CSV. */
export function ExportDialog({ employer, period, shifts, onClose, employeeName: nameOverride, bank }: {
  employer: Employer; period: Period; shifts: Shift[]; onClose: () => void;
  /** Manager exporting an employee's report: the employee's name. */
  employeeName?: string;
  /** Manager export: the employee's shared bank details (own reports use mine). */
  bank?: BankDetails | null;
}) {
  const { toast } = useDialogs();
  const [includeWage, setIncludeWage] = useState(true);
  const [detailed, setDetailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const closed = shifts.filter((s) => s.end !== null);
  const { service } = useData();
  const employeeName = nameOverride ?? service.employeeNameFor(employer);
  const input: ReportInput = {
    employer, employeeName, period, shifts: closed, includeWage, detailed,
    bank: nameOverride !== undefined ? bank : service.settings().bank,
  };

  const run = async (kind: string, fn: () => unknown) => {
    setBusy(kind);
    try {
      await fn();
    } catch (e) {
      console.error(e);
      toast('שגיאה בהפקת הקובץ', 'error');
    } finally {
      setBusy(null);
    }
  };

  const send = (target: 'email' | 'whatsapp') =>
    run(target, async () => {
      const t = totals(closed, employer.payRules);
      const subject = `דוח שעות${employeeName ? ` — ${employeeName}` : ''} — ${periodLabel(period)}`;
      const text = [
        `דוח שעות ${periodLabel(period)}${employeeName ? ` — ${employeeName}` : ''}`,
        `סה"כ ${formatHM(t.ms)} שעות · ${t.days} ימי עבודה${includeWage ? ` · ${formatTotal(t.wage)}` : ''}`,
        'הדוח המלא מצורף כ-PDF.',
      ].join('\n');
      const res = await sendReport({
        target,
        to: target === 'email' ? employer.contactEmail! : employer.contactPhone!,
        subject,
        text,
        pdf: await buildPdfBlob(input),
        filename: `${fileBase(input)}.pdf`,
      });
      if (res === 'downloaded') toast('הקובץ ירד — יש לצרף אותו להודעה שנפתחה');
    });

  return (
    <Modal title="ייצוא דוח" onClose={onClose}>
      <p className="muted">
        {employer.name} · {periodLabel(period)} · {closed.length} רישומים
      </p>
      <label className="check">
        <input type="checkbox" checked={includeWage} onChange={(e) => setIncludeWage(e.target.checked)} />
        כולל חישוב שכר
      </label>
      <label className="check">
        <input type="checkbox" checked={detailed} onChange={(e) => setDetailed(e.target.checked)} />
        כולל פירוט כניסה/יציאה
      </label>
      <p className="muted small-text">{detailed ? 'כל רישום בשורה, עם סה"כ ליום.' : 'שורה אחת לכל יום: סה"כ שעות.'}</p>
      <div className="export-buttons">
        <button className="btn primary" disabled={!!busy} onClick={() => run('pdf', () => exportPdf(input))}>
          <FileText size={18} /> {busy === 'pdf' ? 'מפיק…' : 'PDF'}
        </button>
        <button className="btn" disabled={!!busy} onClick={() => run('xlsx', () => exportXlsx(input))}>
          <FileSpreadsheet size={18} /> {busy === 'xlsx' ? 'מפיק…' : 'Excel'}
        </button>
        <button className="btn" disabled={!!busy} onClick={() => run('csv', () => exportCsv(input))}>
          <Sheet size={18} /> CSV
        </button>
      </div>
      <div className="send-section">
        <h3>שליחה למעסיק</h3>
        {employer.contactEmail || employer.contactPhone ? (
          <div className="export-buttons">
            {employer.contactEmail && (
              <button className="btn" disabled={!!busy} onClick={() => send('email')}>
                <Mail size={18} /> {busy === 'email' ? 'מכין…' : 'מייל'}
              </button>
            )}
            {employer.contactPhone && (
              <button className="btn" disabled={!!busy} onClick={() => send('whatsapp')}>
                <MessageCircle size={18} /> {busy === 'whatsapp' ? 'מכין…' : 'וואטסאפ'}
              </button>
            )}
          </div>
        ) : (
          <p className="muted small-text">להוספת מייל או וואטסאפ של המעסיק: הגדרות ← מעסיקים ← עריכה.</p>
        )}
      </div>
    </Modal>
  );
}
