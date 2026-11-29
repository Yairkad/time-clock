import { AdminScreen } from './settings/AdminScreen';
import { EmployerScreen } from './settings/EmployerScreen';
import { ProfileScreen } from './settings/ProfileScreen';
import { SettingsHome } from './settings/SettingsHome';

/** Settings with sub-screens: settings, settings/profile, settings/employer/<id|new>. */
export function Settings({ path, go }: { path: string; go: (path: string) => void }) {
  const back = () => go('settings');
  const parts = path.split('/');
  if (parts[1] === 'profile') return <ProfileScreen onBack={back} />;
  if (parts[1] === 'admin') return <AdminScreen onBack={back} />;
  if (parts[1] === 'employer' && parts[2]) return <EmployerScreen key={parts[2]} id={parts[2]} onBack={back} />;
  return <SettingsHome go={go} />;
}
