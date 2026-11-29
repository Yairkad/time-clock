import type { Mode } from '../nav';
import { EmployerScreen } from './settings/EmployerScreen';
import { ProfileScreen } from './settings/ProfileScreen';
import { SettingsHome } from './settings/SettingsHome';

/** Settings with sub-screens: settings, settings/profile, settings/employer/<id|new>. */
export function Settings({ path, go, mode, hasPersonal }: { path: string; go: (path: string) => void; mode: Mode; hasPersonal: boolean }) {
  const back = () => go('settings');
  const parts = path.split('/');
  if (parts[1] === 'profile') return <ProfileScreen onBack={back} />;
  if (parts[1] === 'employer' && parts[2]) return <EmployerScreen key={parts[2]} id={parts[2]} onBack={back} />;
  return <SettingsHome go={go} mode={mode} hasPersonal={hasPersonal} />;
}
