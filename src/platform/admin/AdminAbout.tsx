import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { ErrorBox, Spinner } from '../ui';
import { AboutEditor } from '../AboutEditor';
import type { AboutContent } from '../pages/AboutPage';

export function AdminAboutTab() {
  const [about, setAbout] = useState<AboutContent | null>(null);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  const load = useCallback(() => {
    setError('');
    // v1.24: «درباره سازنده» is only served to the creator and super admin
    api<{ about: AboutContent }>('/api/about')
      .then((r) => { setAbout(r.about); setReloadTick((t) => t + 1); })
      .catch((e) => setError(e.message || 'خطا در دریافت محتوای صفحه'));
  }, []);
  useEffect(load, [load]);

  if (error) return <ErrorBox message={error} onRetry={load} />;
  if (!about) return <Spinner label="در حال دریافت محتوای صفحه…" />;

  return <div className="pf-tab"><AboutEditor key={reloadTick} initial={about} onSaved={(a) => setAbout(a)} onReload={load} /></div>;
}
