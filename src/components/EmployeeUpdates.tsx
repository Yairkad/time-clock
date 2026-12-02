import { Bell, Megaphone, X } from 'lucide-react';
import { useData, useSync, useTeam } from '../data/context';
import type { Announcement } from '../data/team';
import { useCached } from '../data/useCached';
import { formatDate, toTimeStr } from '../domain/calc';
import type { Shift } from '../domain/types';

const DECISION: Record<string, string> = {
  rejected: 'דחה את השינוי שלך',
  edited: 'תיקן רישום',
  added: 'הוסיף רישום',
  deleted: 'מחק רישום',
};

const when = (s: Shift) => `${formatDate(s.start)} ${toTimeStr(s.start)}${s.end ? `–${toTimeStr(s.end)}` : ''}`;

/** Employee home: what the manager did to my entries, and announcements from my businesses / the admin. */
export function EmployeeUpdates() {
  const { service } = useData();
  const team = useTeam();
  const { status } = useSync();
  const signedIn = !!team && status.state !== 'signed-out' && status.state !== 'disabled';
  const bizIds = service.employers().filter((e) => e.businessId).map((e) => e.businessId!);
  const { data: ann } = useCached(
    signedIn ? `ann2:${bizIds.join(',')}` : null,
    async () => {
      const [b, a, readKeys] = await Promise.all([team!.businessAnnouncements(bizIds), team!.appAnnouncements(), team!.readAnnouncementKeys()]);
      // Dismissals made on this device before syncing existed go up once.
      const local = service.settings().readAnnouncements ?? [];
      const missing = local.filter((k) => !readKeys.includes(k));
      if (missing.length) void team!.markAnnouncementsRead(missing).catch(() => {});
      return {
        items: [...b.map((x) => ({ ...x, key: `b:${x.id}` })), ...a.map((x) => ({ ...x, key: `a:${x.id}` }))],
        readKeys,
      };
    },
    { items: [] as (Announcement & { key: string })[], readKeys: [] as string[] },
  );
  // Dismissed here or on any other device.
  const read = new Set([...(service.settings().readAnnouncements ?? []), ...ann.readKeys]);
  const unreadAnn = ann.items.filter((a) => !read.has(a.key));
  const decisions = service.unseenDecisions();
  if (!decisions.length && !unreadAnn.length) return null;

  const bizName = (id?: string) => service.employers().find((e) => e.businessId === id)?.name ?? 'מנהל המערכת';
  const dismissAnn = (key: string) => {
    void service.updateSettings({ readAnnouncements: [...(service.settings().readAnnouncements ?? []), key].slice(-200) });
    void team?.markAnnouncementsRead([key]).catch(() => {});
  };

  return (
    <section className="card updates">
      {unreadAnn.map((a) => (
        <div className="update-row" key={a.key}>
          <Megaphone size={18} className="update-icon" />
          <div>
            <b>{a.key.startsWith('b:') ? bizName(a.business_id ?? undefined) : 'הודעת מערכת'}</b>
            <p>{a.message}</p>
            <small className="muted">{formatDate(Date.parse(a.created_at))}</small>
          </div>
          <button className="icon-btn" aria-label="סגירה" onClick={() => dismissAnn(a.key)}><X size={16} /></button>
        </div>
      ))}
      {decisions.length > 0 && (
        <div className="update-row">
          <Bell size={18} className="update-icon" />
          <div>
            <b>עדכונים מהמנהל</b>
            <ul className="update-list">
              {decisions.slice(0, 5).map((s) => (
                <li key={s.id}>
                  {service.employer(s.employerId)?.name ?? ''}: {DECISION[s.decision!] ?? 'עדכן רישום'} · {when(s)}
                </li>
              ))}
              {decisions.length > 5 && <li className="muted">ועוד {decisions.length - 5}…</li>}
            </ul>
          </div>
          <button className="icon-btn" aria-label="סימון כנקרא" onClick={() => void service.markDecisionsSeen()}><X size={16} /></button>
        </div>
      )}
    </section>
  );
}
