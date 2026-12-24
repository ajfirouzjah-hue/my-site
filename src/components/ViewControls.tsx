import { Maximize2, Pause, Play, ZoomIn, ZoomOut } from 'lucide-react';
import { useFamilyStore } from '../store/useFamilyStore';

export function ViewControls() {
  const zoom = useFamilyStore((s) => s.zoom);
  const autoRotate = useFamilyStore((s) => s.autoRotate);
  const setAutoRotate = useFamilyStore((s) => s.setAutoRotate);
  const theme = useFamilyStore((s) => s.theme);

  return (
    <div className="view-controls" role="toolbar" aria-label="کنترل‌های دوربین">
      <button type="button" className="ctl-btn" onClick={() => zoom('in')} aria-label="بزرگ‌نمایی" title="بزرگ‌نمایی (+)">
        <ZoomIn size={17} />
      </button>
      <button type="button" className="ctl-btn" onClick={() => zoom('out')} aria-label="کوچک‌نمایی" title="کوچک‌نمایی (−)">
        <ZoomOut size={17} />
      </button>
      <button type="button" className="ctl-btn" onClick={() => zoom('fit')} aria-label="نمای کلی" title="نمای کلی (0)">
        <Maximize2 size={16} />
      </button>
      <span className="ctl-sep" aria-hidden="true" />
      <button
        type="button"
        className={`ctl-btn ${autoRotate && theme !== 'carousel' ? 'is-on' : ''}`}
        onClick={() => setAutoRotate(!autoRotate)}
        aria-label={autoRotate ? 'توقف چرخش خودکار' : 'چرخش خودکار'}
        aria-pressed={autoRotate}
        title={autoRotate ? 'توقف چرخش خودکار' : 'چرخش آرام صحنه'}
        disabled={theme === 'carousel'}
      >
        {autoRotate ? <Pause size={16} /> : <Play size={16} />}
      </button>
    </div>
  );
}
