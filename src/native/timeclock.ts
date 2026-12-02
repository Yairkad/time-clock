import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { TimeClockService } from '../data/service';
import { isNative } from './platform';

interface PendingAction {
  type: 'start' | 'end';
  at: number;
  employerId?: string;
}

interface TimeClockPlugin {
  setState(o: { employerId: string | null; employerName: string; employerColor: string; activeStart: number | null; activeEmployerName: string; activeEmployerColor: string }): Promise<void>;
  takePendingActions(): Promise<{ actions: PendingAction[] }>;
  sendReport(o: { target: 'email' | 'whatsapp'; to: string; subject: string; text: string; path: string }): Promise<void>;
  addListener(event: 'actions', fn: () => void): Promise<PluginListenerHandle>;
  addListener(event: 'route', fn: (e: { route: string }) => void): Promise<PluginListenerHandle>;
  takeLaunchRoute(): Promise<{ route: string | null }>;
  setManagerWatch(o: { business: string | null; url?: string; key?: string; token?: string }): Promise<void>;
  setUserWatch(o: { user: string | null; url?: string; key?: string; token?: string }): Promise<void>;
}

export const TimeClock = registerPlugin<TimeClockPlugin>('TimeClock');

let permissionAsked = false;

/** Mirrors the current state to the native widget + "at work" notification. */
export async function syncNativeState(state: {
  employerId: string | null;
  employerName: string;
  employerColor: string;
  activeStart: number | null;
  activeEmployerName: string;
  activeEmployerColor: string;
}) {
  if (!isNative()) return;
  try {
    if (state.activeStart && !permissionAsked) {
      permissionAsked = true;
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const p = await LocalNotifications.checkPermissions();
      if (p.display !== 'granted') await LocalNotifications.requestPermissions();
    }
    await TimeClock.setState(state);
  } catch (e) {
    console.warn('native state failed', e);
  }
}

/** Removes the notification shown by older versions (before the native one). */
export async function clearLegacyNotification() {
  if (!isNative()) return;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    await LocalNotifications.cancel({ notifications: [{ id: 1001 }] });
    await LocalNotifications.removeDeliveredNotificationsById({ ids: [1001] });
  } catch {
    /* ignore */
  }
}

let running: Promise<void> | null = null;

/** Applies start/stop taps made in the widget or notification while the app was closed. */
export function applyPendingActions(service: TimeClockService): Promise<void> {
  if (!isNative()) return Promise.resolve();
  running ??= (async () => {
    try {
      const { actions } = await TimeClock.takePendingActions();
      for (const a of actions ?? []) {
        const active = service.activeShift();
        if (a.type === 'start' && !active && a.employerId && service.employer(a.employerId)) {
          await service.startShift(a.employerId, a.at);
        } else if (a.type === 'end' && active && a.at >= active.start) {
          await service.endShift(active.id, a.at);
        }
      }
    } catch (e) {
      console.warn('pending actions failed', e);
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Starts/stops the manager's background check for pending approvals (Android). */
export async function setManagerWatch(o: { business: string | null; url?: string; key?: string; token?: string }) {
  if (!isNative()) return;
  try {
    if (o.business) {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const p = await LocalNotifications.checkPermissions();
      if (p.display !== 'granted') await LocalNotifications.requestPermissions();
    }
    await TimeClock.setManagerWatch(o);
  } catch (e) {
    console.warn('manager watch failed', e);
  }
}

const LONG_SHIFT_ID = 1002;

/** Android: a reminder when the running entry passes `hours` (cancelled when it ends or the setting is off). */
export async function scheduleLongShiftReminder(activeStart: number | null, hours: number, employerName: string) {
  if (!isNative()) return;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    await LocalNotifications.cancel({ notifications: [{ id: LONG_SHIFT_ID }] });
    if (!activeStart || !(hours > 0)) return;
    const at = activeStart + hours * 3_600_000;
    if (at <= Date.now()) return;
    const p = await LocalNotifications.checkPermissions();
    if (p.display !== 'granted' && (await LocalNotifications.requestPermissions()).display !== 'granted') return;
    await LocalNotifications.schedule({
      notifications: [{
        id: LONG_SHIFT_ID,
        title: 'שכחת לסיים את הרישום?',
        body: `הרישום אצל ${employerName} פתוח כבר ${hours} שעות.`,
        schedule: { at: new Date(at), allowWhileIdle: true },
      }],
    });
  } catch {
    /* notifications unavailable */
  }
}

/** Starts/stops the background check for announcements (Android). */
export async function setUserWatch(o: { user: string | null; url?: string; key?: string; token?: string }) {
  if (!isNative()) return;
  try {
    if (o.user) {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const p = await LocalNotifications.checkPermissions();
      if (p.display !== 'granted') await LocalNotifications.requestPermissions();
    }
    await TimeClock.setUserWatch(o);
  } catch (e) {
    console.warn('user watch failed', e);
  }
}
