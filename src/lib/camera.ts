// Camera settings shared by the store, the camera rig and the «تنظیم دوربین» panel.
export const DEFAULT_GALAXY_ANGLE = 30; // elevation of the clan-galaxy camera above the plane (degrees)
export const DEFAULT_TREE_ANGLE = 3; // elevation of the tree camera (matches the original cameraDir [0, 0.05, 1])
export const DEFAULT_CAMERA_ZOOM = 1; // 1 = fitted view, > 1 closer, < 1 farther
export const MIN_CAMERA_ANGLE = 0;
export const MAX_CAMERA_ANGLE = 75;
export const MIN_CAMERA_ZOOM = 0.5;
export const MAX_CAMERA_ZOOM = 2;

export const clampCameraAngle = (v: number, fallback: number): number =>
  Math.max(MIN_CAMERA_ANGLE, Math.min(MAX_CAMERA_ANGLE, Math.round(Number.isFinite(v) ? v : fallback)));

export const clampCameraZoom = (v: number, fallback: number = DEFAULT_CAMERA_ZOOM): number =>
  Math.max(MIN_CAMERA_ZOOM, Math.min(MAX_CAMERA_ZOOM, Math.round((Number.isFinite(v) ? v : fallback) * 20) / 20));

export function defaultAngleFor(theme: string): number {
  return theme === 'galaxy' ? DEFAULT_GALAXY_ANGLE : DEFAULT_TREE_ANGLE;
}
