import { useEffect, useState } from 'react';
import { SyncBadge, SyncPanel } from './components/SyncPanel';
import { useDialogs } from './components/Dialogs';
import { useData, useSync, useTeam } from './data/context';
import { applyPendingActions, clearLegacyNotification, scheduleLongShiftReminder, setManagerWatch, setUserWatch, syncNativeState, TimeClock } from './native/timeclock';
import { SUPABASE_KEY, SUPABASE_URL } from './config';
import { isNative } from './native/platform';
import { UpdateDialog } from './components/UpdateDialog';
import { checkForUpdate, isNewer, type UpdateInfo } from './native/update';
import { Home } from './screens/Home';
import { Journal } from './screens/Journal';
import { Settings } from './screens/Settings';
import { Stats } from './screens/Stats';
import { Onboarding } from './screens/Onboarding';
import { AdminAudit, AdminBusinesses, AdminDashboard, AdminUsers } from './screens/Admin';
import { BizApprovals, BizReports, BizToday } from './screens/Business';
import { BizSchedule } from './screens/Schedule';
import { isStandalone, Landing, landingSeen } from './screens/Landing';
import { RoleSwitch } from './components/RoleSwitch';
import { ALL_ROUTES, availableModes, modeOfRoute, navItems, resolveMode, type Mode } from './nav';
import { Sidebar } from './components/Sidebar';
import { useDesktop } from './useDesktop';
import { Team } from './screens/Team';
import { businessSetting } from './data/team';
import { APK_URL, captureInvite, captureInviteCode } from './invite';

/** Full route, e.g. "settings/employer/<id>"; the first segment is the tab. */
const fromHash = (): string => {
  const h = decodeURIComponent(location.hash.slice(1));
  const root = h.split(/[/?]/)[0];
  return ALL_ROUTES.includes(root) ? h : '';
};
const MODE_KEY = 'tc-mode';

// An invite link ("#join/<code>") is kept for the join dialog, then opens settings.
const launchedFromInvite = captureInvite();
const onboardingAtLaunch = (service: { employers: () => unknown[]; settings: () => { onboarded: boolean } }) =>
  service.employers().length === 0 && !service.settings().onboarded;
if (launchedFromInvite) history.replaceState(null, '', '#settings');

export function App() {
  const { service } = useData();
  const { toast } = useDialogs();
  const desktop = useDesktop();
  const modes = availableModes(service.settings(), service.employers().length > 0);
  const [preferred, setPreferred] = useState<string | null>(() => (launchedFromInvite ? 'personal' : localStorage.getItem(MODE_KEY)));
  const mode = resolveMode(preferred, modes);
  const nav = navItems(mode);
  const [onboarding, setOnboarding] = useState(() => service.employers().length === 0 && !service.settings().onboarded);
  // An invite link always shows the landing page in the browser (install / open in the app).
  const [showLanding, setShowLanding] = useState(
    () => !isNative() && !isStandalone() && ((onboardingAtLaunch(service) && !landingSeen()) || launchedFromInvite),
  );
  const [route, setRoute] = useState<string>(fromHash);
  const tab = route.split(/[/?]/)[0];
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

  // Reminder for an entry that was left running.
  const longShiftHours = service.settings().longShiftHours ?? 10;
  useEffect(() => {
    void scheduleLongShiftReminder(active?.start ?? null, longShiftHours, activeEmployerName);
  }, [active?.id, active?.start, longShiftHours, activeEmployerName]);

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

  // Invite links opened in the installed app: timeclock://join/<code>.
  useEffect(() => {
    if (!isNative()) return;
    const open = (url?: string) => {
      const m = url?.match(/^timeclock:\/\/join\/([^/?#]+)/i);
      if (!m || !captureInviteCode(decodeURIComponent(m[1]))) return;
      if (modes.includes('personal')) choose('personal');
      go('settings');
      window.dispatchEvent(new Event('tc-invite'));
    };
    let sub: Promise<{ remove: () => Promise<void> }> | null = null;
    void import('@capacitor/app').then(({ App: CapApp }) => {
      void CapApp.getLaunchUrl().then((r) => open(r?.url));
      sub = CapApp.addListener('appUrlOpen', (e) => open(e.url));
    });
    return () => void sub?.then((h) => h.remove());
  }, []);

    // Every signed-in user: announcements arrive as phone notifications (Android background check).
  const { sync: syncEngine } = useSync();
  useEffect(() => {
    if (!isNative() || !team) return;
    if (syncStatus.state === 'signed-out') return void setUserWatch({ user: null });
    const user = syncEngine?.userId;
    if (!user || syncStatus.state === 'disabled') return;
    void team.myNotifyToken().then((token) => {
      if (token) void setUserWatch({ user, url: SUPABASE_URL, key: SUPABASE_KEY, token });
    });
  }, [team, syncStatus.state, syncEngine?.userId]);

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
    // Report right away after an update, otherwise at most every 30 minutes.
    const [lastAt, lastVersion] = (localStorage.getItem('tc-presence') || '0').split('|');
    if (lastVersion !== __APP_VERSION__ || Date.now() - Number(lastAt) > 30 * 60_000) {
      localStorage.setItem('tc-presence', `${Date.now()}|${__APP_VERSION__}`);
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

  const choose = (m: Mode) => {
    localStorage.setItem(MODE_KEY, m);
    setPreferred(m);
  };
  const switchMode = (m: Mode) => {
    choose(m);
    go(navItems(m)[0].id);
  };

  // A route of another role (e.g. a notification opening "team/…") switches to that role;
  // a screen that isn't available in this role → its first screen.
  useEffect(() => {
    const root = route.split(/[/?]/)[0];
    const owner = modeOfRoute(root);
    if (owner && owner !== mode && modes.includes(owner)) return choose(owner);
    if (root === 'settings' || root === 'audit' && mode === 'admin' || root === 'stats' && mode === 'personal') return;
    if (!nav.some((n) => n.id === root)) go(nav[0].id);
  }, [route, mode, modes.join()]);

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
    const onHash = () => {
      if (captureInvite()) {
        if (modes.includes('personal')) choose('personal');
        location.hash = 'settings';
        return;
      }
      setRoute(fromHash());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Signed out with the device wiped: back to the very start (no tabs).
  useEffect(() => {
    const restart = () => {
      setPreferred(null);
      setRoute('');
      setOnboarding(true);
      if (!isNative() && !isStandalone()) setShowLanding(true);
    };
    window.addEventListener('tc-start-over', restart);
    return () => window.removeEventListener('tc-start-over', restart);
  }, []);

  // "Home page and app download" from settings.
  useEffect(() => {
    const show = () => setShowLanding(true);
    window.addEventListener('tc-show-landing', show);
    return () => window.removeEventListener('tc-show-landing', show);
  }, []);

  // The admin can require a minimum version.
  const [minVersion, setMinVersion] = useState<string | null>(() => localStorage.getItem('tc-min-version'));
  useEffect(() => {
    if (!team) return;
    void team.config('min_version').then((v) => {
      if (v === null) return;
      localStorage.setItem('tc-min-version', v);
      setMinVersion(v);
    });
  }, [team, syncStatus.state]);
  const mustUpdate = !!minVersion && isNewer(minVersion, __APP_VERSION__);

  const go = (r: string) => {
    location.hash = r;
    setRoute(r);
    window.scrollTo(0, 0);
  };

  if (mustUpdate) {
    return (
      <div className="app">
        <div className="empty force-update">
          <h2>נדרש עדכון</h2>
          <p>הגרסה שמותקנת ({__APP_VERSION__}) ישנה מדי. יש לעדכן לגרסה {minVersion} ומעלה כדי להמשיך.</p>
          <button className="btn primary" onClick={() => window.dispatchEvent(new Event('tc-check-update'))}>עדכון עכשיו</button>
          {isNative() && <a className="link" href={APK_URL}>הורדה ידנית</a>}
        </div>
        {update && <UpdateDialog info={update} onClose={() => setUpdate(null)} />}
      </div>
    );
  }

  // First visit in a browser: landing page with an install button.
  if (showLanding) {
    return (
      <Landing
        onContinue={() => {
          // Already set up: the "sign in" shortcut has nothing to do.
          if (service.settings().onboarded || service.employers().length) localStorage.removeItem('tc-start-login');
          setShowLanding(false);
        }}
      />
    );
  }

  // First run: no employers and onboarding not done. Stays on until onboarding finishes,
  // even after the first employer is created mid-flow.
  if (onboarding && !service.settings().onboarded) {
    return (
      <div className="app">
        <Onboarding />
      </div>
    );
  }

  // Manager / admin screens show server data: without an account they would only show a stale
  // local copy (and actions would fail), so ask to sign in again.
  const needsSignIn = mode !== 'personal' && syncStatus.state === 'signed-out';
  const screen = needsSignIn ? (
    <div className="signin-gate">
      <div className="card">
        <h2>נדרשת התחברות</h2>
        <p className="muted">{mode === 'admin' ? 'ניהול המערכת' : 'ניהול העסק'} זמין רק כשמחוברים לחשבון. התחבר שוב כדי להמשיך.</p>
        <SyncPanel />
      </div>
    </div>
  ) : (
    <>
      {mode === 'personal' && tab === 'home' && <Home goEmployers={() => go('settings/employer/new')} goStats={() => go('stats')} goTeam={() => go('team')} goJournal={() => go('journal')} />}
      {tab === 'stats' && <Stats onBack={() => history.length > 1 ? history.back() : go('home')} />}
      {mode === 'personal' && tab === 'journal' && <Journal />}
      {tab === 'settings' && <Settings path={route} go={go} mode={mode} hasPersonal={modes.includes('personal')} />}
      {mode === 'business' && (
        <>
          {tab === 'today' && <BizToday go={go} />}
          {tab === 'approvals' && <BizApprovals />}
          {tab === 'team' && <Team path={route} go={go} />}
          {tab === 'reports' && <BizReports go={go} />}
          {tab === 'schedule' && <BizSchedule go={go} />}
        </>
      )}
      {mode === 'admin' && (
        <>
          {tab === 'dash' && <AdminDashboard go={go} />}
          {tab === 'businesses' && <AdminBusinesses path={route} go={go} />}
          {tab === 'users' && <AdminUsers path={route} go={go} />}
          {tab === 'audit' && <AdminAudit go={go} />}
        </>
      )}
    </>
  );

  if (desktop) {
    return (
      <div className="app desk">
        <Sidebar tab={tab} go={go} items={nav} mode={mode} modes={modes} onSwitch={switchMode} activeId={activeId} onEmployer={(id) => void service.updateSettings({ activeEmployerId: id })} />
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
        <RoleSwitch mode={mode} modes={modes} onSwitch={switchMode} variant="top" />
        {mode === 'personal' && employers.length > 0 && (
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
          <button key={t.id} className={tab === t.id || (tab === 'audit' && t.id === 'dash') || (tab === 'schedule' && t.id === 'today') ? 'on' : ''} onClick={() => go(t.id)}>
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
