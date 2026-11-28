import { isNative } from './platform';
import { saveFile } from './files';

/** Israeli numbers: 050-1234567 -> 972501234567. */
export function toWhatsAppNumber(phone: string): string {
  let d = phone.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = '972' + d.slice(1);
  return d;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/**
 * Sends the report to the employer. In the Android app the PDF is attached
 * directly (email app / WhatsApp chat of that number). In the browser the PDF is
 * downloaded and the email / WhatsApp chat opens with the message ready.
 */
export async function sendReport(o: {
  target: 'email' | 'whatsapp';
  to: string;
  subject: string;
  text: string;
  pdf: Blob;
  filename: string;
}) {
  const to = o.target === 'whatsapp' ? toWhatsAppNumber(o.to) : o.to.trim();
  if (isNative()) {
    const [{ Filesystem, Directory }, { TimeClock }] = await Promise.all([import('@capacitor/filesystem'), import('./timeclock')]);
    const { uri } = await Filesystem.writeFile({ path: o.filename, data: await blobToBase64(o.pdf), directory: Directory.Cache });
    await TimeClock.sendReport({ target: o.target, to, subject: o.subject, text: o.text, path: uri });
    return 'attached' as const;
  }
  await saveFile(o.pdf, o.filename);
  const url =
    o.target === 'whatsapp'
      ? `https://wa.me/${to}?text=${encodeURIComponent(o.text)}`
      : `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(o.subject)}&body=${encodeURIComponent(o.text)}`;
  window.open(url, '_blank');
  return 'downloaded' as const;
}
