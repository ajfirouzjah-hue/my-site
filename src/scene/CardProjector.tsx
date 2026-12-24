import { useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { LayoutResult, ThemeId } from '../types';
import { bridge, cardEls } from './sceneBridge';
import { useFamilyStore } from '../store/useFamilyStore';

interface CardProjectorProps {
  layout: LayoutResult;
  themeId: ThemeId;
  selectedId: string | null;
}

/**
 * Projects every person's 3D card anchor into screen space once per frame and
 * writes the transform directly to its DOM wrapper (no React re-renders).
 * Also handles depth ordering, near-plane culling and the carousel's
 * front-arc visibility.
 */
export function CardProjector({ layout, themeId, selectedId }: CardProjectorProps) {
  const { camera, size } = useThree();
  const v = useMemo(() => new THREE.Vector3(), []);
  const camSpace = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const persp = camera as THREE.PerspectiveCamera;
    camera.updateMatrixWorld();
    persp.matrixWorldInverse.copy(camera.matrixWorld).invert();

    const w = size.width;
    const h = size.height;
    const isCarousel = themeId === 'carousel';
    const hoverId = useFamilyStore.getState().hoverId;
    const minFront = w < 720 ? 0.93 : 0.86;
    const rot = bridge.carouselRot;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);

    for (const node of Object.values(layout.nodes)) {
      const el = cardEls.get(node.id);
      if (!el) continue;
      let [x, y, z] = node.cardPos;
      let frontness = 1;
      if (isCarousel) {
        const wx = x * cosR + z * sinR;
        const wz = -x * sinR + z * cosR;
        x = wx;
        z = wz;
        frontness = wz / (node.radius || 1);
      }
      v.set(x, y, z);
      camSpace.copy(v).applyMatrix4(persp.matrixWorldInverse);
      if (camSpace.z > -0.8) {
        el.style.visibility = 'hidden';
        continue;
      }
      const isSelected = node.id === selectedId;
      if (isCarousel && !isSelected && frontness < minFront) {
        el.style.visibility = 'hidden';
        continue;
      }
      v.project(persp);
      const sx = (v.x * 0.5 + 0.5) * w;
      const sy = (-v.y * 0.5 + 0.5) * h;
      if (sx < -260 || sx > w + 260 || sy < -220 || sy > h + 220) {
        el.style.visibility = 'hidden';
        continue;
      }
      const dist = -camSpace.z;
      const scale = isCarousel ? 0.82 + 0.18 * THREE.MathUtils.clamp((frontness + 1) / 2, 0, 1) : 1;
      el.style.visibility = 'visible';
      el.style.transform =
        scale === 1
          ? `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`
          : `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) scale(${scale.toFixed(3)}) translate(-50%, -50%)`;
      el.style.zIndex = String(isSelected ? 9000 : node.id === hoverId ? 8500 : Math.max(1, Math.round(5000 - dist * 45)));
    }
  });

  return null;
}
