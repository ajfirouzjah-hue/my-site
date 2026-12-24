import { useEffect, useState } from 'react';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { navigate } from '../router';
import { ExplorerShell, type ExplorerClan } from '../../ExplorerShell';
import { useFamilyStore } from '../../store/useFamilyStore';
import { DemoBadge, Spinner } from '../ui';
import { PlatformNav } from '../PlatformApp';
import { Breadcrumb } from '../Breadcrumb';

interface TreeResponse {
  clan: ExplorerClan & { id: number };
  people: any[];
  meta: { total: number; mode: 'full' | 'public' };
}

export function ClanExplorerPage({ id }: { id: string }) {
  const { user, loading: authLoading } = useAuth();
  const [state, setState] = useState<{ loading: boolean; error: string; clan: ExplorerClan | null; mode: string; count: number }>({
    loading: true,
    error: '',
    clan: null,
    mode: 'public',
    count: 0,
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // wait until the refresh-cookie session check finishes, so staff get the full tree on first load
    if (authLoading) return;
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: '' }));
    api<TreeResponse>(`/api/clans/${id}/tree`)
      .then((data) => {
        if (!alive) return;
        useFamilyStore.getState().loadClanPeople(data.people);
        setState({ loading: false, error: '', clan: data.clan, mode: data.meta.mode, count: data.people.length });
      })
      .catch((err) => {
        if (alive) setState({ loading: false, error: err.message || 'خطا در دریافت شجره‌نامه', clan: null, mode: 'public', count: 0 });
      });
    return () => {
      alive = false;
    };
  }, [id, authLoading, user?.id, attempt]);

  if (state.loading || authLoading) {
    return (
      <div className="pf-explorer-loading">
        <Spinner label="در حال آماده‌سازی شجره‌نامه‌ی سه‌بعدی…" />
        <button type="button" className="pf-btn ghost sm" onClick={() => navigate('/clans')}>
          <ArrowRight size={15} /> بازگشت به طوایف
        </button>
      </div>
    );
  }

  if (state.error || !state.clan) {
    return (
      <div className="pf-explorer-loading">
        <div className="pf-error" role="alert">
          {state.error || 'طایفه پیدا نشد.'}
        </div>
        <div className="pf-row gap">
          <button type="button" className="pf-btn gold" onClick={() => setAttempt((n) => n + 1)}>
            <RefreshCw size={15} /> تلاش دوباره
          </button>
          <button type="button" className="pf-btn ghost" onClick={() => navigate('/clans')}>
            بازگشت به طوایف
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pf-explorer-shell">
      <PlatformNav />
      <Breadcrumb items={[{ label: 'طوایف', href: '#/clans' }, { label: state.clan.name }]} />
      {(state.clan as { is_demo?: boolean }).is_demo ? (
        <div className="pf-explorer-demo-note" role="note">
          <DemoBadge /> داده‌های این طایفه تست/نمایشی است و هنوز تأیید نشده؛ برای اطلاع‌رسانی واقعی به آن استناد نکنید.
        </div>
      ) : null}
      <div className="pf-explorer-frame">
        <ExplorerShell readOnly clan={state.clan} onBack={() => navigate('/clans')} onQuickAdded={() => setAttempt((n) => n + 1)} />
      </div>
    </div>
  );
}
