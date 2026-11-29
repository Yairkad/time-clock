import { useEffect, useState } from 'react';
import { SyncBadge } from './components/SyncPanel';
import { useDialogs } from './components/Dialogs';
import { useData, useSync, useTeam } from './data/context';
import { applyPendingActions, clearLegacyNotification, setManagerWatch, syncNativeState, TimeClock } from './native/timeclock';
import { SUPABASE_KEY, SUPABASE_URL } from './config';
import { isNative } from './native/platform';
import { UpdateDialog } from './components/UpdateDialog';
import { checkForUpdate, type UpdateInfo } from './native/update';
import { Home } from './screens/Home';
import { Journal } from './screens/Journal';
import { Settings } from './screens/Settings';
import { Stats } from './screens/Stats';
import { Onboarding } from './screens/Onboarding';
import { AdminScreen } from './screens/settings/AdminScreen';
import { navItems } from './nav';
import { Sidebar } from './components/Sidebar';
import { useDesktop } from './useDesktop';
import { Team } from './screens/Team';
import { businessSetting } from './data/team';

type Tab = 'home' | 'journal' | 'team' | 'admin' | 'stats' | 'settings';

/** Full route, e.g. "settings/employer/<id>"; the first segment is the tab. */
const fromHash = (): string => {
  const h = decodeURIComponent(location.hash.slice(1));
  const root = h.split('/')[0];
  return ['home', 'journal', 'team', 'admin', 'stats', 'settings'].includes(root) ? h : 'home';
};

export function App() {
  const { service } = useData();
  const { toast } = useDialogs();
  const desktop = useDesktop();
  const nav = navItems(service.settings(), service.employers().length > 0);
  const [onboarding] = useState(() => service.employers().length === 0 && !service.settings().onboarded);
  const [route, setRoute] = useState<string>(fromHash);
  const tab = route.split('/')[0] as Tab;
  const employers = service.employers();
  const activeId = service.employer(service.settings().activeEmployerId)?.id ?? employers[0]?.id ?? '';
  const active = service.activeShift();

  const activeEmployerName = active ? service.employer(active.employerId)?.name ?? '' : '';

  // Mirror state to the Android widget + "at work" notification.
  const currentEmployer = service.employer(activeId);
  useEffect(() => {
    void syncNativeState({
      employerId: currentEmployer?.id ?? null,
      employerName: currentEmployer?.name ?? '',
      employerColor: service.colorOf(currentEmployer),
      activeEmployerColor: active ? service.colorOf(service.employer(active.employerId)) : '',
      activeStart: active?.start ?? null,
      activeEmployerName,
    });
  }, [currentEmployer?.id, currentEmployer?.name, currentEmployer?.color, active?.id, active?.start, activeEmployerName]);

  // Employee side of manager mode: refresh months the manager approved (locked).
  const team = useTeam();
  const { status: syncStatus } = useSync();
  useEffect(() => {
    if (!team || syncStatus.state === 'signed-out' || syncStatus.state === 'disabled') return;
    if (!service.employers().some((e) => e.businessId)) return;
    const refresh = () =>
      void team.myLockedMonths().then((m) => {
        const cur = service.settings().lockedMonths ?? [];
        if (m.join() !== cur.join()) void service.updateSettings({ lockedMonths: m });
      });
    refresh();
    const onVis = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [team, syncStatus.state, syncStatus.lastSyncAt, service]);

  // Manager: background check for pending approvals + monthly report reminder (Android, no Firebase).
  const ownedBusinessId = service.settings().business?.id ?? null;
  useEffect(() => {
    if (!isNative() || !team) return;
    if (!ownedBusinessId || syncStatus.state === 'signed-out' || syncStatus.state === 'disabled') {
      if (syncStatus.state === 'signed-out' || !ownedBusinessId) void setManagerWatch({ business: null });
      return;
    }
    void team.notifyToken(ownedBusinessId).then((token) => {
      if (token) void setManagerWatch({ business: ownedBusinessId, url: SUPABASE_URL, key: SUPABASE_KEY, token });
    });
  }, [team, ownedBusinessId, syncStatus.state]);

  // Notification taps open a screen (e.g. the Team tab).
  useEffect(() => {
    if (!isNative()) return;
    const open = (r: string | null) => r && go(r);
    void TimeClock.takeLaunchRoute().then((r) => open(r.route));
    const sub = TimeClock.addListener('route', (e) => open(e.route));
    return () => void sub.then((h) => h.remove());
  }, []);

  // Cache whether this account is the system admin (drives the admin-only layout).
  useEffect(() => {
    if (!team) return;
    if (syncStatus.state === 'signed-out') {
      if (service.settings().isAdmin) void service.updateSettings({ isAdmin: false });
      return;
    }
    if (syncStatus.state === 'disabled') return;
    void team
      .isAdmin()
      .then((a) => {
        if (a !== !!service.settings().isAdmin) void service.updateSettings({ isAdmin: a });
      })
      .catch(() => {});
    // Activity and app version for the system admin's view (throttled).
    const last = Number(localStorage.getItem('tc-presence') || 0);
    if (Date.now() - last > 30 * 60_000) {
      localStorage.setItem('tc-presence', String(Date.now()));
      void team.touchPresence(__APP_VERSION__, isNative() ? 'android' : 'web').catch(() => {});
    }
    // The owned business may have been opened, suspended or deleted elsewhere.
    void team
      .ownedBusiness()
      .then((b) => {
        const next = businessSetting(b);
        if (JSON.stringify(service.settings().business ?? null) !== JSON.stringify(next)) void service.updateSettings({ business: next });
      })
      .catch(() => {});
  }, [team, syncStatus.state, service]);

  // A screen that isn't available in this layout (e.g. "ראשי" for the admin) → first available one.
  useEffect(() => {
    const root = route.split('/')[0];
    if (root === 'settings' || root === 'stats' && nav.some((n) => n.id === 'stats')) return;
    if (!nav.some((n) => n.id === root)) go(nav[0].id);
  }, [route, nav.map((n) => n.id).join()]);

  // Apply start/stop taps from the widget / notification (on launch, resume, or live).
  useEffect(() => {
    if (!isNative()) return;
    void clearLegacyNotification();
    void applyPendingActions(service);
    const subs: Promise<{ remove: () => Promise<void> }>[] = [TimeClock.addListener('actions', () => void applyPendingActions(service))];
    void import('@capacitor/app').then(({ App: CapApp }) => {
      subs.push(CapApp.addListener('resume', () => void applyPendingActions(service)));
    });
    return () => subs.forEach((s) => void s.then((h) => h.remove()));
  }, [service]);

  // Check GitHub Releases for a newer APK on launch and whenever the app returns to the foreground
  // (at most every 10 minutes), so an open-in-background app still learns about new versions.
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  useEffect(() => {
    let last = 0;
    const autoCheck = () => {
      if (Date.now() - last < 10 * 60_000) return;
      last = Date.now();
      void checkForUpdate().then((u) => u && setUpdate((cur) => cur ?? u));
    };
    autoCheck();
    const onVisible = () => document.visibilityState === 'visible' && autoCheck();
    document.addEventListener('visibilitychange', onVisible);
    let resumeSub: Promise<{ remove: () => Promise<void> }> | null = null;
    if (isNative()) resumeSub = import('@capacitor/app').then(({ App: CapApp }) => CapApp.addListener('resume', autoCheck));
    // "בדיקת עדכונים" in settings.
    const onCheck = async () => {
      if (isNative()) {
        const u = await checkForUpdate();
        if (u) setUpdate(u);
        else toast('מותקנת הגרסה העדכנית');
      } else {
        const reg = await navigator.serviceWorker?.getRegistration();
        await reg?.update();
        if (reg?.waiting || reg?.installing) {
          toast('נמצאה גרסה חדשה — טוען…');
          setTimeout(() => location.reload(), 1200);
        } else toast('מותקנת הגרסה העדכנית');
      }
    };
    const handler = () => void onCheck();
    window.addEventListener('tc-check-update', handler);
    return () => {
      window.removeEventListener('tc-check-update', handler);
      document.removeEventListener('visibilitychange', onVisible);
      void resumeSub?.then((h) => h.remove());
    };
  }, []);

  useEffect(() => {
    const onHash = () => setRoute(fromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = (r: string) => {
    location.hash = r;
    setRoute(r);
    window.scrollTo(0, 0);
  };

  // First run: no employers and onboarding not done. Stays on until onboarding finishes,
  // even after the first employer is created mid-flow.
  if (onboarding && !service.settings().onboarded) {
    return (
      <div className="app">
        <Onboarding />
      </div>
    );
  }

  const screen = (
    <>
      {tab === 'home' && <Home goEmployers={() => go('settings/employer/new')} goStats={() => go('stats')} goTeam={() => go('team')} goJournal={() => go('journal')} />}
      {tab === 'stats' && <Stats onBack={() => history.length > 1 ? history.back() : go('home')} />}
      {tab === 'journal' && <Journal />}
      {tab === 'settings' && <Settings path={route} go={go} />}
      {tab === 'team' && <Team path={route} go={go} />}
      {tab === 'admin' && <AdminScreen />}
    </>
  );

  if (desktop) {
    return (
      <div className="app desk">
        <Sidebar tab={tab} go={go} activeId={activeId} onEmployer={(id) => void service.updateSettings({ activeEmployerId: id })} />
        <main className="content desk-main">{screen}</main>
        {update && <UpdateDialog info={update} onClose={() => setUpdate(null)} />}
      </div>
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          שעון נוכחות <SyncBadge onClick={() => go('settings/profile')} />
        </div>
        {employers.length > 0 && (
          <div className="employer-pick">
          <span className="emp-dot-head" style={{ background: service.colorOf(currentEmployer) }} />
          <select
            className="employer-select"
            value={activeId}
            aria-label="מעסיק פעיל"
            onChange={(e) => service.updateSettings({ activeEmployerId: e.target.value })}
          >
            {employers.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}{active?.employerId === e.id ? ' ●' : ''}
              </option>
            ))}
          </select>
          </div>
        )}
      </header>

      <nav className="tabs">
        {nav.filter((t) => !t.deskOnly).map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => go(t.id)}>
            <t.Icon className="tab-icon" size={22} strokeWidth={t.id === tab ? 2.4 : 1.8} />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>

      <main className="content">{screen}</main>
      {update && <UpdateDialog info={update} onClose={() => setUpdate(null)} />}
    </div>
  );
}
