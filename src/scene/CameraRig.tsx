import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { LayoutResult, ThemeConfig, ThemeId, ViewCommandType } from '../types';
import { useFamilyStore } from '../store/useFamilyStore';

interface CameraRigProps {
  layout: LayoutResult;
  theme: ThemeConfig;
  themeId: ThemeId;
  selectedId: string | null;
  focusTick: number;
  viewCommand: { type: ViewCommandType | 'theme'; tick: number };
  autoRotate: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);

function basisFromDir(dir: THREE.Vector3) {
  const forward = dir.clone().negate().normalize();
  const right = new THREE.Vector3().crossVectors(forward, UP);
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
  right.normalize();
  const camUp = new THREE.Vector3().crossVectors(right, forward).normalize();
  return { forward, right, camUp };
}

export function CameraRig({ layout, theme, themeId, selectedId, focusTick, viewCommand, autoRotate }: CameraRigProps) {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera, size } = useThree();
  const persp = camera as THREE.PerspectiveCamera;
  const goalPos = useRef(new THREE.Vector3(0, 6, 34));
  const goalTarget = useRef(new THREE.Vector3(0, 0, 0));
  const active = useRef(false);
  const initialized = useRef(false);

  const isMobile = size.width < 900;
  const isCarousel = themeId === 'carousel';
  // v1.6: tree/horizontal views are flat navigable diagrams: drag pans (mouse/touch),
  // wheel/pinch zooms, rotation and auto-rotate are disabled.
  // v1.10: tree/horizontal are fixed navigable diagrams (pan+zoom, no rotation);
  // the clan galaxy is the only rotating view.
  const flatPan = themeId === 'tree-vertical' || themeId === 'tree-horizontal';
  const galaxySpin = themeId === 'galaxy';
  // v1.18: the clan galaxy uses its own configurable elevation angle (default matches the
  // reference screenshot); every other theme keeps its own cameraDir untouched.
  const galaxyAngle = useFamilyStore((s) => s.galaxyAngle);
  const treeAngle = useFamilyStore((s) => s.treeAngle);
  const cameraZoom = useFamilyStore((s) => s.zoomByTheme[themeId] ?? 1);
  const isTreeView = themeId === 'tree-vertical' || themeId === 'tree-horizontal';
  // v1.19: the «تنظیم دوربین» panel adjusts the elevation of the active view (galaxy or tree)
  // and a zoom multiplier; both are persisted in the store and applied on every (re)fit.
  const dirFor = () => {
    if (themeId === 'galaxy' || isTreeView) {
      const el = THREE.MathUtils.degToRad(themeId === 'galaxy' ? galaxyAngle : treeAngle);
      return new THREE.Vector3(0, Math.sin(el), Math.cos(el)).normalize();
    }
    return new THREE.Vector3(...theme.cameraDir).normalize();
  };
  const isRing = themeId === 'solar' || themeId === 'galaxy' || themeId === 'city' || themeId === 'forest';
  const fovForTheme = isCarousel ? 36 : isRing ? 22 : 30;

  const fitView = (instant = false) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const W = Math.max(1, size.width);
    const H = Math.max(1, size.height);
    if (Math.abs(persp.fov - fovForTheme) > 0.01) {
      persp.fov = fovForTheme;
      persp.updateProjectionMatrix();
    }
    if (isCarousel) {
      const aspect = W / H;
      const dist = aspect < 0.8 ? 52 : 35;
      goalTarget.current.set(0, 1.7, 3.6);
      goalPos.current.set(0, 4.9, 3.6 + dist);
    } else {
      const dir = dirFor();
      const { forward, right, camUp } = basisFromDir(dir);
      // Fit the real projected card centres (not an AABB): binary-search the
      // smallest camera distance at which every card, with its fixed pixel size,
      // stays inside the usable area between the top bar and the bottom dock.
      const b = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
      for (const n of Object.values(layout.nodes)) {
        b.minX = Math.min(b.minX, n.cardPos[0]);
        b.maxX = Math.max(b.maxX, n.cardPos[0]);
        b.minY = Math.min(b.minY, n.cardPos[1]);
        b.maxY = Math.max(b.maxY, n.cardPos[1]);
        b.minZ = Math.min(b.minZ, n.cardPos[2]);
        b.maxZ = Math.max(b.maxZ, n.cardPos[2]);
      }
      const center = new THREE.Vector3((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
      const topInset = isMobile ? 146 : 110;
      const bottomInset = isMobile ? 134 : 150;
      const sideInset = isMobile ? 6 : 16;
      const availW = Math.max(200, W - sideInset * 2);
      const availH = Math.max(200, H - topInset - bottomInset);
      const isRing = themeId === 'solar' || themeId === 'galaxy' || themeId === 'city' || themeId === 'forest';
      const compact = W < 720;
      const cardW = compact ? 120 : isRing ? Math.min(152, Math.max(128, W * 0.105)) : Math.min(184, Math.max(112, W * 0.119));
      const cardH = compact ? 72 : isRing ? 96 : 104;
      const tanV = Math.tan(THREE.MathUtils.degToRad(fovForTheme) / 2);
      const halfW = Math.max(70, (availW - cardW) / 2 - 4);
      const halfH = Math.max(50, (availH - cardH) / 2 - 4);
      const v = new THREE.Vector3();
      const fits = (d: number): boolean => {
        for (const n of Object.values(layout.nodes)) {
          v.set(n.cardPos[0] - center.x, n.cardPos[1] - center.y, n.cardPos[2] - center.z);
          const depth = d + v.dot(forward);
          if (depth <= 1.5) return false;
          const px = ((v.dot(right) / depth) * (H / 2)) / tanV;
          const py = ((v.dot(camUp) / depth) * (H / 2)) / tanV;
          if (Math.abs(px) > halfW || Math.abs(py) > halfH) return false;
        }
        return true;
      };
      let lo = 6;
      let hi = 170;
      for (let i = 0; i < 30; i++) {
        const mid = (lo + hi) / 2;
        if (fits(mid)) hi = mid;
        else lo = mid;
      }
      let dist = hi;
      // On narrow screens, fitting the whole width would shrink world spacing
      // below the card width, so cap the distance to keep a minimum pixels-per-world
      // and let the user pan horizontally (vertical extents still fit by design).
      if (W / H < 0.85) {
        const minPx = compact
          ? themeId === 'tree-vertical'
            ? 25
            : themeId === 'tree-horizontal'
              ? 21.5
              : themeId === 'timeline'
                ? 21
                : 14
          : themeId === 'tree-vertical'
            ? 26
            : themeId === 'tree-horizontal'
              ? 23
              : themeId === 'timeline'
                ? 23
                : 15.5;
        dist = Math.min(dist, H / (2 * minPx * tanV));
      }
      // v1.19: user zoom multiplier (1 = fitted view; larger = closer, smaller = farther)
      const zoomFactor = THREE.MathUtils.clamp(Number.isFinite(cameraZoom) ? cameraZoom : 1, 0.5, 2);
      dist = THREE.MathUtils.clamp(dist / zoomFactor, 4, 250);
      // The usable area's centre sits (topInset - bottomInset)/2 px below the screen centre.
      const shiftPx = (topInset - bottomInset) / 2;
      const wpp = (2 * dist * tanV) / H;
      center.addScaledVector(camUp, shiftPx * wpp);
      goalTarget.current.copy(center);
      goalPos.current.copy(center).addScaledVector(dir, dist);
    }
    if (instant) {
      camera.position.copy(goalPos.current);
      controls.target.copy(goalTarget.current);
      controls.update();
      active.current = false;
    } else {
      active.current = true;
    }
  };

  const focusSelected = () => {
    const controls = controlsRef.current;
    if (!controls || !selectedId || isCarousel) return;
    const node = layout.nodes[selectedId];
    if (!node) return;
    const dir = dirFor();
    const { forward, right, camUp } = basisFromDir(dir);

    // Frame the selected person together with their direct family (parents,
    // spouse, children) so the highlighted parent/child lines stay on screen.
    const people = useFamilyStore.getState().people;
    const me = people.find((p) => p.id === selectedId);
    const familyIds = new Set<string>([selectedId]);
    if (me) {
      for (const pid of me.parents) familyIds.add(pid);
      for (const sid of me.spouses) familyIds.add(sid);
      for (const p of people) if (p.parents.includes(selectedId)) familyIds.add(p.id);
    }
    const pts = [...familyIds].map((id) => layout.nodes[id]).filter(Boolean);
    if (!pts.length) return;

    const W = Math.max(1, size.width);
    const H = Math.max(1, size.height);
    const compact = W < 720;
    const cardW = compact ? 120 : isRing ? 152 : 176;
    const cardH = compact ? 72 : isRing ? 96 : 104;

    const center = new THREE.Vector3();
    for (const n of pts) center.add(new THREE.Vector3(...n.cardPos));
    center.multiplyScalar(1 / pts.length);

    // usable area minus the detail panel (desktop, left) or bottom sheet (mobile)
    const top = isMobile ? 146 : 110;
    const left = isMobile ? 8 : 392;
    const rightPx = isMobile ? 8 : 16;
    const bottom = isMobile ? Math.min(H * 0.58, H - top - 150) : 150;
    const availW = Math.max(180, W - left - rightPx);
    const availH = Math.max(160, H - top - bottom);
    const halfW = Math.max(50, availW / 2 - cardW / 2 - 8);
    const halfH = Math.max(40, availH / 2 - cardH / 2 - 8);
    const tanV = Math.tan(THREE.MathUtils.degToRad(persp.fov) / 2);
    const v = new THREE.Vector3();
    const fits = (d: number): boolean => {
      for (const n of pts) {
        v.set(n.cardPos[0] - center.x, n.cardPos[1] - center.y, n.cardPos[2] - center.z);
        const depth = d + v.dot(forward);
        if (depth <= 1.5) return false;
        const px = ((v.dot(right) / depth) * (H / 2)) / tanV;
        const py = ((v.dot(camUp) / depth) * (H / 2)) / tanV;
        if (Math.abs(px) > halfW || Math.abs(py) > halfH) return false;
      }
      return true;
    };
    let lo = 5;
    let hi = 220;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
    // zoom in slightly for a clear close-up, but never closer than a comfortable minimum
    let dist = Math.max(compact ? 14 : 12, hi * (pts.length > 1 ? 0.9 : 0.86));
    if (isRing) dist = Math.max(dist, 26);
    const wpp = (2 * dist * tanV) / H;
    const ox = (left - rightPx) / 2; // px offset of the usable-area centre from screen centre (+ = right)
    const oyDown = (top - bottom) / 2; // px offset (+ = down)
    const target = center.clone().addScaledVector(right, -ox * wpp).addScaledVector(camUp, oyDown * wpp);
    goalTarget.current.copy(target);
    goalPos.current.copy(target).addScaledVector(dir, dist);
    active.current = true;
  };

  // initial camera placement
  useEffect(() => {
    if (!controlsRef.current) return;
    fitView(true);
    initialized.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // view commands: theme/fit/reset => fit, in/out => dolly
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || !initialized.current) return;
    if (viewCommand.type === 'in' || viewCommand.type === 'out') {
      const offset = camera.position.clone().sub(controls.target);
      const factor = viewCommand.type === 'in' ? 0.76 : 1.3;
      const len = THREE.MathUtils.clamp(offset.length() * factor, 5, 115);
      offset.setLength(len);
      goalTarget.current.copy(controls.target);
      goalPos.current.copy(controls.target).add(offset);
      active.current = true;
    } else {
      fitView(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewCommand.tick]);

  // focus animation on card selection / search jump
  useEffect(() => {
    if (!focusTick || !selectedId || !initialized.current) return;
    focusSelected();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTick]);

  useFrame((_, dt) => {
    const controls = controlsRef.current;
    if (!controls) return;
    if (active.current) {
      const k = 1 - Math.exp(-Math.min(dt, 0.25) * 6.5);
      camera.position.lerp(goalPos.current, k);
      controls.target.lerp(goalTarget.current, k);
      if (camera.position.distanceTo(goalPos.current) < 0.04 && controls.target.distanceTo(goalTarget.current) < 0.03) {
        camera.position.copy(goalPos.current);
        controls.target.copy(goalTarget.current);
        active.current = false;
      }
      controls.update();
    }
    controls.autoRotate = galaxySpin && !active.current;
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      rotateSpeed={0.55}
      zoomSpeed={0.8}
      panSpeed={0.9}
      // v1.17: pass every navigation prop explicitly in BOTH modes. Previously the tree-only
      // props were spread conditionally, so after tree → galaxy the OrbitControls instance kept
      // enableRotate=false / pan-only mouseButtons and the clan galaxy felt frozen.
      enableRotate={!flatPan}
      enablePan
      enableZoom
      screenSpacePanning={flatPan}
      mouseButtons={
        flatPan
          ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
          : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
      }
      touches={
        flatPan
          ? { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN }
          : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }
      }
      minDistance={4}
      maxDistance={260}
      maxPolarAngle={Math.PI * 0.92}
      minPolarAngle={0.08}
      autoRotateSpeed={0.55}
      onStart={() => {
        active.current = false;
      }}
    />
  );
}
