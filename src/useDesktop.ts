import { useEffect, useState } from 'react';

const QUERY = '(min-width: 1024px)';

/** True on wide screens, where the app uses the sidebar layout. */
export function useDesktop(): boolean {
  const [desk, setDesk] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(QUERY).matches);
  useEffect(() => {
    const m = matchMedia(QUERY);
    const on = () => setDesk(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return desk;
}
