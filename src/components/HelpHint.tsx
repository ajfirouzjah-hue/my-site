import { MousePointerClick, X } from 'lucide-react';
import { useFamilyStore } from '../store/useFamilyStore';

/** Slim onboarding pill shown in the dock slot (above the theme switcher). */
export function HelpHint() {
  const dismissHelp = useFamilyStore((s) => s.dismissHelp);
  const displayMode = useFamilyStore((s) => s.displayMode);

  return (
    <div className="help-hint" role="status">
      <MousePointerClick size={16} aria-hidden="true" />
      {displayMode === 'asteroids' ? (
        <span>
          <b>حالت سیارک‌ها:</b> برای دیدن جزئیات، نشانگر را روی نام نگه دارید؛ با کلیک، بزرگ‌نمایی و خطوط والد و فرزند روشن می‌شوند.
        </span>
      ) : (
        <span>
          روی کارت‌ها کلیک کنید تا <b>بزرگ‌نمایی</b> و خطوط <b>والد و فرزند</b> روشن شوند.
        </span>
      )}
      <button type="button" className="icon-btn ghost sm" onClick={dismissHelp} aria-label="بستن راهنما">
        <X size={14} />
      </button>
    </div>
  );
}
