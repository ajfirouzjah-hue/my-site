import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

let glowTex: THREE.Texture | null = null;

export function getGlowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  glowTex = new THREE.CanvasTexture(canvas);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

/** Deterministic PRNG (mulberry32) so scenes are stable across renders. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface GlowProps {
  position?: [number, number, number];
  scale?: number;
  color?: string;
  opacity?: number;
}

/** Additive soft glow sprite (sun, orbs, lanterns, nebula cores). */
export function Glow({ position = [0, 0, 0], scale = 2, color = '#ffffff', opacity = 0.7 }: GlowProps) {
  const tex = useMemo(() => getGlowTexture(), []);
  return (
    <sprite position={position} scale={[scale, scale, 1]}>
      <spriteMaterial
        map={tex}
        color={color}
        transparent
        opacity={opacity}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
    </sprite>
  );
}

interface StarsProps {
  count?: number;
  radius?: number;
  color?: string;
  size?: number;
  opacity?: number;
  seed?: number;
}

export function Stars({ count = 900, radius = 90, color = '#cfd8ff', size = 0.16, opacity = 0.85, seed = 7 }: StarsProps) {
  const geometry = useMemo(() => {
    const r = rng(seed);
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = r() * Math.PI * 2;
      const phi = Math.acos(2 * r() - 1);
      const rad = radius * (0.55 + r() * 0.45);
      arr[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
      arr[i * 3 + 1] = rad * Math.cos(phi) * 0.75 + 6;
      arr[i * 3 + 2] = rad * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    return geo;
  }, [count, radius, seed]);

  return (
    <points geometry={geometry} frustumCulled={false}>
      <pointsMaterial
        color={color}
        size={size}
        sizeAttenuation
        transparent
        opacity={opacity}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </points>
  );
}

interface FirefliesProps {
  count?: number;
  area?: number;
  height?: number;
  color?: string;
  size?: number;
  seed?: number;
}

/** Slowly drifting luminous particles (dust, fireflies, pollen). */
export function Fireflies({ count = 40, area = 24, height = 10, color = '#ffe6b0', size = 0.22, seed = 11 }: FirefliesProps) {
  const ref = useRef<THREE.Points>(null);
  const data = useMemo(() => {
    const r = rng(seed);
    const base = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    const speed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      base[i * 3] = (r() - 0.5) * area * 2;
      base[i * 3 + 1] = (r() - 0.35) * height;
      base[i * 3 + 2] = (r() - 0.5) * area * 1.5;
      phase[i] = r() * Math.PI * 2;
      speed[i] = 0.25 + r() * 0.6;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3));
    return { base, phase, speed, geo };
  }, [count, area, height, seed]);

  useFrame(({ clock }) => {
    const pts = ref.current;
    if (!pts) return;
    const t = clock.elapsedTime;
    const pos = data.geo.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    for (let i = 0; i < count; i++) {
      arr[i * 3] = data.base[i * 3] + Math.sin(t * data.speed[i] * 0.35 + data.phase[i]) * 1.1;
      arr[i * 3 + 1] = data.base[i * 3 + 1] + Math.sin(t * data.speed[i] + data.phase[i]) * 0.55;
      arr[i * 3 + 2] = data.base[i * 3 + 2] + Math.cos(t * data.speed[i] * 0.3 + data.phase[i]) * 0.9;
    }
    pos.needsUpdate = true;
  });

  return (
    <points ref={ref} geometry={data.geo} frustumCulled={false}>
      <pointsMaterial
        color={color}
        size={size}
        sizeAttenuation
        transparent
        opacity={0.85}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </points>
  );
}

interface NebulaProps {
  seed?: number;
  colors?: string[];
  radius?: number;
  y?: number;
}

/** Soft coloured clouds used by the galaxy / cosmic themes. */
export function Nebula({ seed = 3, colors = ['#7c3aed', '#db2777', '#2563eb'], radius = 20, y = 0 }: NebulaProps) {
  const clouds = useMemo(() => {
    const r = rng(seed);
    return Array.from({ length: 9 }, (_, i) => {
      const a = r() * Math.PI * 2;
      const rad = radius * (0.25 + r() * 0.7);
      return {
        pos: [Math.cos(a) * rad, y + (r() - 0.5) * 9, Math.sin(a) * rad - 4] as [number, number, number],
        scale: 12 + r() * 16,
        color: colors[i % colors.length],
        opacity: 0.1 + r() * 0.1,
      };
    });
  }, [seed, colors, radius, y]);

  return (
    <>
      {clouds.map((c, i) => (
        <Glow key={i} position={c.pos} scale={c.scale} color={c.color} opacity={c.opacity} />
      ))}
    </>
  );
}
