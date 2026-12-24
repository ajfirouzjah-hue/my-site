import { Camera, RotateCcw, X } from 'lucide-react';
import { useFamilyStore } from '../store/useFamilyStore';
import { toPersianDigits } from '../lib/genealogy';
import { MIN_CAMERA_ANGLE, MAX_CAMERA_ANGLE, MIN_CAMERA_ZOOM, MAX_CAMERA_ZOOM } from '../lib/camera';

/** Small floating panel toggled by the «تنظیم دوربین» button next to «کارت‌ها / سیارک‌ها». */
export function CameraPanel() {
  const open = useFamilyStore((s) => s.cameraPanelOpen);
  const theme = useFamilyStore((s) => s.theme);
  const galaxyAngle = useFamilyStore((s) => s.galaxyAngle);
  const treeAngle = useFamilyStore((s) => s.treeAngle);
  const zoom = useFamilyStore((s) => s.zoomByTheme[s.theme] ?? 1);
  const setGalaxyAngle = useFamilyStore((s) => s.setGalaxyAngle);
  const setTreeAngle = useFamilyStore((s) => s.setTreeAngle);
  const setCameraZoom = useFamilyStore((s) => s.setCameraZoom);
  const resetCamera = useFamilyStore((s) => s.resetCamera);
  const setCameraPanelOpen = useFamilyStore((s) => s.setCameraPanelOpen);

  if (!open) return null;

  const isGalaxy = theme === 'galaxy';
  const angle = isGalaxy ? galaxyAngle : treeAngle;
  const setAngle = (v: number) => (isGalaxy ? setGalaxyAngle(v) : setTreeAngle(v));
  const themeLabel = isGalaxy ? 'کهکشان طایفه' : 'درخت شاخه‌وبرگ';
  const zoomPct = Math.round(zoom * 100);

  return (
    <aside id="pf-camera-panel" className="pf-camera-panel" role="dialog" aria-label="تنظیم دوربین">
      <div className="pf-camera-head">
        <Camera size={15} aria-hidden="true" />
        <b>تنظیم دوربین</b>
        <button type="button" className="pf-camera-close" onClick={() => setCameraPanelOpen(false)} aria-label="بستن تنظیم دوربین" title="بستن">
          <X size={15} />
        </button>
      </div>
      <div className="pf-camera-theme">نمای فعال: {themeLabel}</div>

      <label className="pf-camera-row">
        <span className="pf-camera-row-head">زاویه دوربین <b>{toPersianDigits(Math.round(angle))}°</b></span>
        <input
          type="range"
          min={MIN_CAMERA_ANGLE}
          max={MAX_CAMERA_ANGLE}
          step={1}
          value={Math.round(angle)}
          onChange={(e) => setAngle(Number(e.target.value))}
          aria-label="زاویه دوربین"
        />
      </label>

      <label className="pf-camera-row">
        <span className="pf-camera-row-head">میزان بزرگنمایی <b>{toPersianDigits(zoomPct)}٪</b></span>
        <input
          type="range"
          min={MIN_CAMERA_ZOOM * 100}
          max={MAX_CAMERA_ZOOM * 100}
          step={5}
          value={zoomPct}
          onChange={(e) => setCameraZoom(theme, Number(e.target.value) / 100)}
          aria-label="میزان بزرگنمایی"
        />
      </label>

      <div className="pf-camera-foot">
        <small>این تنظیمات به‌صورت دائمی در مرورگر ذخیره می‌شود و همیشه حفظ می‌گردد.</small>
        <button type="button" className="pf-btn ghost sm" onClick={() => resetCamera(theme)}>
          <RotateCcw size={12} /> بازنشانی
        </button>
      </div>
    </aside>
  );
}
