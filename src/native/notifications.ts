import { isNative } from './platform';

const ACTIVE_ID = 1001;
const CHANNEL = 'active-entry';
let ready: Promise<boolean> | null = null;

async function setup(): Promise<boolean> {
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  let perm = await LocalNotifications.checkPermissions();
  if (perm.display === 'prompt' || perm.display === 'prompt-with-rationale') {
    perm = await LocalNotifications.requestPermissions();
  }
  if (perm.display !== 'granted') return false;
  await LocalNotifications.createChannel({
    id: CHANNEL,
    name: 'רישום פעיל',
    description: 'מוצג כל עוד יש רישום שעות פתוח',
    importance: 2, // low: no sound
    visibility: 1,
  });
  return true;
}

let queue: Promise<void> = Promise.resolve();
let latest = 0;

async function apply(active: { employerName: string; startLabel: string } | null, gen: number) {
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  // `cancel` only affects scheduled ones; a notification already in the shade must be removed explicitly.
  await LocalNotifications.cancel({ notifications: [{ id: ACTIVE_ID }] });
  await LocalNotifications.removeDeliveredNotificationsById({ ids: [ACTIVE_ID] });
  if (!active) return;
  ready ??= setup();
  if (!(await ready) || gen !== latest) return; // a newer state arrived meanwhile
  await LocalNotifications.schedule({
    notifications: [
      {
        id: ACTIVE_ID,
        channelId: CHANNEL,
        title: `בעבודה — ${active.employerName}`,
        body: `מ־${active.startLabel} · לחיצה לפתיחה`,
        ongoing: true,
        autoCancel: false,
        smallIcon: 'ic_stat_clock',
      },
    ],
  });
}

/**
 * Shows a persistent notification while an entry is open; removes it otherwise.
 * Calls are serialized so a late "show" can never override a later "remove".
 */
export function syncActiveNotification(active: { employerName: string; startLabel: string } | null): Promise<void> {
  if (!isNative()) return Promise.resolve();
  const gen = ++latest;
  queue = queue
    .then(() => (gen === latest ? apply(active, gen) : undefined))
    .catch((e) => console.warn('notification failed', e));
  return queue;
}
