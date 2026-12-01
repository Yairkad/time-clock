import { saveFile } from '../native/files';
import {
  bankLine, formatDate, formatDecimalHours, formatTotal, roundShekel, formatHM, formatMoney, groupByDay, periodLabel, toDateKey, toTimeStr, totals,
  weekdayHe,
} from '../domain/calc';
import type { BankDetails, Employer, Period, Shift } from '../domain/types';

export interface ReportInput {
  employer: Employer;
  /** Name printed as the employee. */
  employeeName: string;
  period: Period;
  /** Closed shifts in the period. */
  shifts: Shift[];
  includeWage: boolean;
  /** true: every start/end entry; false: one row per day. */
  detailed: boolean;
  /** The employee's bank details for the transfer. */
  bank?: BankDetails | null;
}

type Cell = string | number;
type Col = { title: string; kind?: 'decimal' | 'money' | 'strong' };
interface Table {
  cols: Col[];
  rows: Cell[][];
  /** Row starts a new day (for the PDF divider). */
  dayStart: boolean[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The report table, in detailed (entry) or daily-summary form. */
export function reportTable(input: ReportInput): Table {
  const w = input.includeWage;
  const grouped = groupByDay(input.shifts.filter((s) => s.end !== null), 'asc');
  if (!input.detailed) {
    const days = grouped.filter((g) => g.dayTotalMs !== undefined);
    return {
      cols: [
        { title: 'תאריך' }, { title: 'יום' }, { title: 'סה"כ שעות', kind: 'strong' }, { title: 'שעות עשרוניות', kind: 'decimal' },
        ...(w ? [{ title: 'שכר', kind: 'money' } as Col] : []),
      ],
      rows: days.map((g) => [
        formatDate(g.shift.start), weekdayHe(g.shift.start), formatHM(g.dayTotalMs!), Number(formatDecimalHours(g.dayTotalMs!)),
        ...(w ? [round2(g.dayWage!)] : []),
      ]),
      dayStart: days.map(() => true),
    };
  }
  return {
    cols: [
      { title: 'תאריך' }, { title: 'התחלה' }, { title: 'סיום' }, { title: 'סה"כ ליום', kind: 'strong' },
      { title: 'שעות עשרוניות', kind: 'decimal' }, ...(w ? [{ title: 'שכר ליום', kind: 'money' } as Col] : []),
    ],
    rows: grouped.map(({ shift: s, firstOfDay, dayTotalMs, dayWage }) => [
      firstOfDay ? `${weekdayHe(s.start)} ${formatDate(s.start)}` : '',
      toTimeStr(s.start),
      toTimeStr(s.end!) + (toDateKey(s.end! - 1) !== toDateKey(s.start) ? ' (+1)' : ''),
      dayTotalMs !== undefined ? formatHM(dayTotalMs) : '',
      dayTotalMs !== undefined ? Number(formatDecimalHours(dayTotalMs)) : '',
      ...(w ? [dayWage !== undefined ? round2(dayWage) : ''] : []),
    ]),
    dayStart: grouped.map((g) => g.firstOfDay),
  };
}

export function fileBase(input: ReportInput) {
  const safe = input.employer.name.replace(/[\\/:*?"<>|]/g, '').trim() || 'report';
  return `${safe}_${input.period.from}_${input.period.to}`;
}

export function download(blob: Blob, filename: string) {
  return saveFile(blob, filename);
}

function sheetRows(input: ReportInput): Cell[][] {
  const t = reportTable(input);
  return [t.cols.map((c) => c.title), ...t.rows];
}

function summaryRows(input: ReportInput): (string | number)[][] {
  const t = totals(input.shifts, input.employer.payRules);
  return [
    ['ימי עבודה', t.days],
    ['סך שעות', formatHM(t.ms)],
    ['סך שעות עשרוניות', Number(formatDecimalHours(t.ms))],
    ...(t.overtimeMs ? [['מתוכן שעות נוספות', formatHM(t.overtimeMs)]] : []),
    ...(input.includeWage && t.extra ? [['תוספת שעות נוספות / שבת', round2(t.extra)]] : []),
    ...(input.includeWage ? [['סך לתשלום', roundShekel(t.wage)]] : []),
  ];
}

function headerRows(input: ReportInput): (string | number)[][] {
  return [
    ['מעסיק', input.employer.name],
    ['עובד', input.employeeName],
    ['תקופה', periodLabel(input.period)],
    ...(input.includeWage && bankLine(input.bank) ? [['פרטי חשבון להעברה', bankLine(input.bank)]] : []),
  ];
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function exportCsv(input: ReportInput) {
  const lines = [
    ...headerRows(input),
    [],
    ...sheetRows(input),
    [],
    ...summaryRows(input),
  ].map((r) => r.map(csvCell).join(','));
  // UTF-8 BOM so Excel detects Hebrew correctly.
  await download(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `${fileBase(input)}.csv`);
}

export async function exportXlsx(input: ReportInput) {
  const XLSX = await import('xlsx');
  const aoa = [...headerRows(input), [], ...sheetRows(input), [], ...summaryRows(input)];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = reportTable(input).cols.map(() => ({ wch: 15 }));
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, ws, 'דוח שעות');
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  await download(
    new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `${fileBase(input)}.xlsx`,
  );
}

const esc = (s: string | number) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const ROWS_FIRST_PAGE = 22;
const ROWS_PER_PAGE = 30;

interface PdfDoc {
  title: string;
  meta: [string, string][];
  table: Table;
  /** Summary rows; a row with `total` is highlighted. */
  summary: { label: string; value: string; total?: boolean }[];
}

const fmtCell = (v: Cell, col: Col) => {
  if (v === '') return '';
  if (col.kind === 'money') return esc(formatMoney(Number(v)));
  if (col.kind === 'decimal') return Number(v).toFixed(2);
  if (col.kind === 'strong') return `<b>${esc(v)}</b>`;
  return esc(v);
};

/** Builds printable A4 page elements (RTL HTML) for any report table. */
function buildDocPages(doc: PdfDoc): HTMLElement[] {
  const { table } = doc;
  const rows = table.rows.map((cells, i) => ({ cells, dayStart: table.dayStart[i] }));
  const chunks: typeof rows[] = [rows.slice(0, ROWS_FIRST_PAGE)];
  for (let i = ROWS_FIRST_PAGE; i < rows.length; i += ROWS_PER_PAGE) chunks.push(rows.slice(i, i + ROWS_PER_PAGE));
  const generated = new Date();
  return chunks.map((chunk, idx) => {
    const page = document.createElement('div');
    page.className = 'pdf-page';
    const last = idx === chunks.length - 1;
    page.innerHTML = `
      ${idx === 0 ? `
        <h1>${esc(doc.title)}</h1>
        <table class="pdf-meta">
          ${doc.meta.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v || '—')}</td></tr>`).join('')}
        </table>` : ''}
      <table class="pdf-table">
        <thead><tr>${table.cols.map((c) => `<th>${esc(c.title)}</th>`).join('')}</tr></thead>
        <tbody>
          ${chunk.map((r) => `<tr class="${r.dayStart ? 'day-start' : ''}">
            ${r.cells.map((v, ci) => `<td>${fmtCell(v, table.cols[ci])}</td>`).join('')}
          </tr>`).join('')}
          ${chunk.length === 0 ? `<tr><td colspan="${table.cols.length}">אין רישומים בתקופה</td></tr>` : ''}
        </tbody>
      </table>
      ${last ? `
        <table class="pdf-summary">
          ${doc.summary.map((r) => `<tr${r.total ? ' class="total"' : ''}><th>${esc(r.label)}</th><td>${esc(r.value)}</td></tr>`).join('')}
        </table>` : ''}
      <div class="pdf-footer">
        <span>הופק ב־${formatDate(generated.getTime())} ${toTimeStr(generated.getTime())}</span>
        <span>עמוד ${idx + 1} מתוך ${chunks.length}</span>
      </div>`;
    return page;
  });
}

function buildPages(input: ReportInput): HTMLElement[] {
  const t = totals(input.shifts, input.employer.payRules);
  return buildDocPages({
    title: 'דוח שעות עבודה',
    meta: headerRows(input).map(([k, v]) => [String(k), String(v)] as [string, string]),
    table: reportTable(input),
    summary: [
      { label: 'ימי עבודה', value: String(t.days) },
      { label: 'סך שעות', value: formatHM(t.ms) },
      { label: 'סך שעות עשרוניות', value: formatDecimalHours(t.ms) },
      ...(t.overtimeMs ? [{ label: 'מתוכן שעות נוספות', value: formatHM(t.overtimeMs) }] : []),
      ...(input.includeWage && t.extra ? [{ label: 'תוספת שעות נוספות / שבת', value: formatMoney(t.extra) }] : []),
      ...(input.includeWage ? [{ label: 'סך לתשלום', value: formatTotal(t.wage), total: true }] : []),
    ],
  });
}

async function renderPdf(pages: HTMLElement[]): Promise<Blob> {
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')]);
  const host = document.createElement('div');
  host.className = 'pdf-host';
  document.body.appendChild(host);
  try {
    pages.forEach((p) => host.appendChild(p));
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    for (let i = 0; i < pages.length; i++) {
      const canvas = await html2canvas(pages[i], { scale: 2, backgroundColor: '#ffffff' });
      if (i > 0) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 210, 297);
    }
    return pdf.output('blob');
  } finally {
    host.remove();
  }
}

// ---- Team report (manager) ----

export interface TeamReportRow {
  name: string;
  nickname: string;
  days: number;
  ms: number;
  wage: number;
  pending: number;
  /** With pay rules: overtime hours and the overtime / Shabbat part of the wage. */
  overtimeMs?: number;
  extra?: number;
  bank?: BankDetails | null;
}

export interface TeamReportInput {
  businessName: string;
  period: Period;
  rows: TeamReportRow[];
  includeWage: boolean;
}

function teamTable(input: TeamReportInput): Table {
  const w = input.includeWage;
  const ot = input.rows.some((r) => r.overtimeMs || r.extra);
  const bank = w && input.rows.some((r) => bankLine(r.bank));
  return {
    cols: [
      { title: 'עובד' }, { title: 'תפקיד' }, { title: 'ימי עבודה' }, { title: 'סה"כ שעות', kind: 'strong' },
      { title: 'שעות עשרוניות', kind: 'decimal' },
      ...(ot ? [{ title: 'שעות נוספות' } as Col] : []),
      ...(w && ot ? [{ title: 'תוספת נוספות/שבת', kind: 'money' } as Col] : []),
      ...(w ? [{ title: 'שכר', kind: 'money' } as Col] : []), { title: 'ממתינים לאישור' },
      ...(bank ? [{ title: 'פרטי חשבון' } as Col] : []),
    ],
    rows: input.rows.map((r) => [
      r.name, r.nickname, r.days, formatHM(r.ms), Number(formatDecimalHours(r.ms)),
      ...(ot ? [r.overtimeMs ? formatHM(r.overtimeMs) : ''] : []),
      ...(w && ot ? [round2(r.extra ?? 0)] : []),
      ...(w ? [roundShekel(r.wage)] : []), r.pending || '',
      ...(bank ? [bankLine(r.bank)] : []),
    ]),
    dayStart: input.rows.map(() => true),
  };
}

const teamBase = (input: TeamReportInput) =>
  `${input.businessName.replace(/[\\/:*?"<>|]/g, '').trim() || 'team'}_צוות_${input.period.from}_${input.period.to}`;

export async function exportTeam(input: TeamReportInput, format: 'pdf' | 'xlsx' | 'csv') {
  const table = teamTable(input);
  const totalMs = input.rows.reduce((a, r) => a + r.ms, 0);
  const totalWage = input.rows.reduce((a, r) => a + r.wage, 0);
  const meta: [string, string][] = [['עסק', input.businessName], ['תקופה', periodLabel(input.period)]];
  const summary = [
    { label: 'עובדים', value: String(input.rows.length) },
    { label: 'סך שעות', value: formatHM(totalMs) },
    { label: 'סך שעות עשרוניות', value: formatDecimalHours(totalMs) },
    ...(input.includeWage ? [{ label: 'סך לתשלום', value: formatTotal(totalWage), total: true }] : []),
  ];
  if (format === 'pdf') {
    await download(await renderPdf(buildDocPages({ title: 'דוח צוות', meta, table, summary })), `${teamBase(input)}.pdf`);
    return;
  }
  const aoa: Cell[][] = [...meta, [], table.cols.map((c) => c.title), ...table.rows, [], ...summary.map((r) => [r.label, r.value])];
  if (format === 'csv') {
    const lines = aoa.map((r) => r.map(csvCell).join(','));
    await download(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `${teamBase(input)}.csv`);
    return;
  }
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = table.cols.map(() => ({ wch: 16 }));
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, ws, 'דוח צוות');
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  await download(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${teamBase(input)}.xlsx`);
}

/**
 * Generates a PDF by rendering RTL HTML pages to canvas, which keeps
 * Hebrew shaping and direction correct without embedding fonts.
 */
export async function exportPdf(input: ReportInput) {
  await download(await buildPdfBlob(input), `${fileBase(input)}.pdf`);
}

export async function buildPdfBlob(input: ReportInput): Promise<Blob> {
  return renderPdf(buildPages(input));
}

export interface PayrollEntry {
  start: number;
  end: number;
  breakMin?: number;
  rate: number;
}

/** Payroll workbook: a summary sheet plus one sheet of entries per employee. */
export async function exportPayroll(input: TeamReportInput & { entries: Record<string, PayrollEntry[]>; ids: string[] }) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  const table = teamTable({ ...input, includeWage: true });
  const summary = XLSX.utils.aoa_to_sheet([
    ['עסק', input.businessName], ['תקופה', periodLabel(input.period)], [],
    table.cols.map((c) => c.title), ...table.rows,
  ]);
  summary['!cols'] = table.cols.map(() => ({ wch: 16 }));
  XLSX.utils.book_append_sheet(wb, summary, 'סיכום');
  const used = new Set<string>();
  input.rows.forEach((r, i) => {
    const list = [...(input.entries[input.ids[i]] ?? [])].sort((a, b) => a.start - b.start);
    const rows = list.map((e) => {
      const ms = Math.max(0, e.end - e.start - (e.breakMin ?? 0) * 60_000);
      return [formatDate(e.start), weekdayHe(e.start), toTimeStr(e.start), toTimeStr(e.end), e.breakMin ?? 0, formatHM(ms), Number(formatDecimalHours(ms)), e.rate, round2((ms / 3_600_000) * e.rate)];
    });
    const ws = XLSX.utils.aoa_to_sheet([
      ['עובד', r.name], ['תפקיד', r.nickname], ...(bankLine(r.bank) ? [['פרטי חשבון להעברה', bankLine(r.bank)]] : []), [],
      ['תאריך', 'יום', 'כניסה', 'יציאה', 'הפסקה (דק׳)', 'שעות', 'שעות עשרוניות', 'תעריף', 'שכר בסיס'],
      ...rows, [],
      ['סה"כ שעות', formatHM(r.ms)], ...(r.overtimeMs ? [['מתוכן נוספות', formatHM(r.overtimeMs)]] : []),
      ...(r.extra ? [['תוספת נוספות/שבת', round2(r.extra)]] : []), ['סה"כ לתשלום', roundShekel(r.wage)],
    ]);
    ws['!cols'] = Array.from({ length: 9 }, () => ({ wch: 13 }));
    // Sheet names: max 31 chars, unique, no []:*?/\
    let name = (r.name.replace(/[[\]:*?/\\]/g, '') || 'עובד').slice(0, 28);
    while (used.has(name)) name = `${name.slice(0, 26)}_${used.size}`;
    used.add(name);
    XLSX.utils.book_append_sheet(wb, ws, name);
  });
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  await download(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${teamBase(input)}_שכר.xlsx`);
}
