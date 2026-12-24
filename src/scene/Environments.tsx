import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import type { LayoutResult, ThemeConfig, ThemeId } from '../types';
import { Fireflies, Glow, Nebula, Stars, getGlowTexture, rng } from './glow';
import { genColor } from '../lib/themes';

interface EnvProps {
  themeId: ThemeId;
  layout: LayoutResult;
  theme: ThemeConfig;
}

/* ------------------------------------------------------------------ */
/*  Shared bits                                                        */
/* ------------------------------------------------------------------ */

function GroundDisc({
  y,
  radius,
  color = '#0b1324',
  opacity = 1,
}: {
  y: number;
  radius: number;
  color?: string;
  opacity?: number;
}) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, y, 0]} receiveShadow>
      <circleGeometry args={[radius, 72]} />
      <meshStandardMaterial color={color} roughness={0.92} metalness={0.08} transparent={opacity < 1} opacity={opacity} />
    </mesh>
  );
}

function GlowDisc({ y, radius, color, opacity = 0.2 }: { y: number; radius: number; color: string; opacity?: number }) {
  const tex = useMemo(() => getGlowTexture(), []);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, y, 0]}>
      <circleGeometry args={[radius, 48]} />
      <meshBasicMaterial
        map={tex}
        color={color}
        transparent
        opacity={opacity}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
}

function FlatRing({ y, radius, color, opacity = 0.2, width = 0.04 }: { y: number; radius: number; color: string; opacity?: number; width?: number }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, y, 0]}>
      <ringGeometry args={[Math.max(0.01, radius - width), radius + width, 128]} />
      <meshBasicMaterial color={color} transparent opacity={opacity} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

/* ------------------------------------------------------------------ */
/*  1. Vertical tree                                                   */
/* ------------------------------------------------------------------ */

function VerticalEnv({ layout, theme }: EnvProps) {
  const baseY = layout.bounds.minY - 2.5;
  const topY = layout.bounds.maxY + 1.2;
  const trunkH = Math.max(6, topY - baseY);
  return (
    <>
      <ambientLight intensity={0.65} />
      <directionalLight position={[8, 18, 12]} intensity={1.4} color="#ffe8c8" />
      <pointLight position={[0, 2, 10]} intensity={90} distance={40} color={theme.accent} />
      <Stars count={450} radius={95} size={0.13} opacity={0.55} />
      <GroundDisc y={baseY} radius={31} color="#0a1120" />
      <GlowDisc y={baseY + 0.03} radius={19} color={theme.accent} opacity={0.2} />
      {[8, 14, 20, 26].map((r, i) => (
        <FlatRing key={r} y={baseY + 0.05} radius={r} color={i % 2 ? theme.accent2 : theme.accent} opacity={0.18} width={0.035} />
      ))}
      {/* stylised trunk behind the family */}
      <mesh position={[0, baseY + trunkH / 2 - 0.6, -3.6]}>
        <cylinderGeometry args={[0.42, 0.95, trunkH + 2.4, 14]} />
        <meshStandardMaterial color="#2b2233" roughness={0.85} metalness={0.1} />
      </mesh>
      <mesh position={[0, baseY + 0.25, -3.6]}>
        <cylinderGeometry args={[1.15, 1.5, 0.5, 18]} />
        <meshStandardMaterial color="#221a29" roughness={0.9} />
      </mesh>
      <Glow position={[0, baseY + 0.7, -2.5]} scale={11} color={theme.accent} opacity={0.22} />
      <Fireflies count={34} area={22} height={Math.max(10, topY - baseY)} color="#ffe2ae" size={0.2} seed={5} />
      <Nebula seed={9} colors={['#3b82f6', '#8b5cf6', theme.accent]} radius={26} y={4} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  2. Horizontal tree                                                 */
/* ------------------------------------------------------------------ */

function HorizontalEnv({ layout, theme }: EnvProps) {
  const floorY = layout.bounds.minY - 2.6;
  const height = layout.bounds.maxY - layout.bounds.minY + 6;
  const beams = useMemo(() => {
    const byGen = new Map<number, number[]>();
    for (const n of Object.values(layout.nodes)) {
      const list = byGen.get(n.gen) ?? [];
      list.push(n.pos[0]);
      byGen.set(n.gen, list);
    }
    return [...byGen.entries()].map(([gen, xs]) => ({
      gen,
      x: xs.reduce((a, b) => a + b, 0) / xs.length,
    }));
  }, [layout]);
  const midY = (layout.bounds.minY + layout.bounds.maxY) / 2;
  return (
    <>
      <ambientLight intensity={0.68} />
      <directionalLight position={[10, 16, 12]} intensity={1.4} color="#e6f3ff" />
      <pointLight position={[0, 3, 12]} intensity={80} distance={40} color={theme.accent} />
      <Stars count={450} radius={95} size={0.13} opacity={0.55} seed={13} />
      <GroundDisc y={floorY} radius={34} color="#07131f" />
      <GlowDisc y={floorY + 0.03} radius={22} color={theme.accent} opacity={0.16} />
      {[10, 17, 24, 31].map((r, i) => (
        <FlatRing key={r} y={floorY + 0.05} radius={r} color={i % 2 ? theme.accent2 : theme.accent} opacity={0.15} />
      ))}
      {beams.map((b) => (
        <group key={b.gen}>
          <mesh position={[b.x, midY, -3.2]}>
            <cylinderGeometry args={[0.035, 0.035, height, 8]} />
            <meshBasicMaterial color={theme.accent} transparent opacity={0.32} toneMapped={false} />
          </mesh>
          <Glow position={[b.x, midY, -3.2]} scale={3.2} color={genColor(b.gen)} opacity={0.25} />
          <FlatRing y={floorY + 0.06} radius={0.01} color={theme.accent} opacity={0} />
          <mesh position={[b.x, floorY + 0.08, -3.2]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[1.2, 1.3, 48]} />
            <meshBasicMaterial color={genColor(b.gen)} transparent opacity={0.55} side={THREE.DoubleSide} toneMapped={false} />
          </mesh>
        </group>
      ))}
      <Fireflies count={30} area={22} height={12} color="#dbeafe" size={0.19} seed={17} />
      <Nebula seed={21} colors={['#0ea5e9', '#6366f1', theme.accent2]} radius={26} y={4} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  3. Solar system                                                    */
/* ------------------------------------------------------------------ */

function SolarEnv({ layout, theme }: EnvProps) {
  const sunY = (layout.meta.sunY as number | undefined) ?? 0;
  const sunZ = (layout.meta.sunZ as number | undefined) ?? 1.9;
  const orbits = (layout.meta.orbits as { r: number; rx?: number; rz?: number; cz?: number; y: number; gen: number }[] | undefined) ?? [];
  return (
    <>
      <ambientLight intensity={0.32} />
      <pointLight position={[0, sunY, sunZ]} intensity={460} distance={95} decay={2} color="#ffcf7a" />
      <directionalLight position={[-12, 14, 10]} intensity={0.5} color="#9bb8ff" />
      <Stars count={1100} radius={105} size={0.17} opacity={0.9} seed={3} />
      <Nebula seed={6} colors={['#f97316', '#7c3aed', '#0ea5e9']} radius={34} y={sunY} />
      {/* sun */}
      <mesh position={[0, sunY, sunZ]}>
        <sphereGeometry args={[1.35, 40, 40]} />
        <meshBasicMaterial color="#ffe1a0" toneMapped={false} />
      </mesh>
      <Glow position={[0, sunY, sunZ]} scale={8} color="#ffd27a" opacity={0.95} />
      <Glow position={[0, sunY, sunZ]} scale={16} color="#ff9d3c" opacity={0.5} />
      <Glow position={[0, sunY, sunZ]} scale={32} color="#ff7a1a" opacity={0.22} />
      {/* elliptical orbit rings */}
      {orbits.map((o) => {
        const rx = o.rx ?? o.r;
        const rz = o.rz ?? o.r;
        const pts: [number, number, number][] = [];
        for (let i = 0; i <= 120; i++) {
          const a = (i / 120) * Math.PI * 2;
          pts.push([rx * Math.cos(a), o.y, (o.cz ?? 0) + rz * Math.sin(a)]);
        }
        return (
          <group key={o.gen}>
            <Line points={pts} color={genColor(o.gen)} lineWidth={7} transparent opacity={0.1} depthWrite={false} toneMapped={false} />
            <Line points={pts} color={genColor(o.gen)} lineWidth={1.5} transparent opacity={0.55} depthWrite={false} toneMapped={false} />
          </group>
        );
      })}
      <Fireflies count={36} area={24} height={7} color="#ffe9c2" size={0.17} seed={29} />
      <GlowDisc y={sunY - 1.6} radius={22} color="#f59e0b" opacity={0.12} />
      <pointLight position={[0, 8, 12]} intensity={50} distance={40} color={theme.accent} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  4. Galaxy                                                          */
/* ------------------------------------------------------------------ */

function GalaxyParticles({ y }: { y: number }) {
  const ref = useRef<THREE.Points>(null);
  const geometry = useMemo(() => {
    const count = 3600;
    const r = rng(77);
    const arr = new Float32Array(count * 3);
    const cols = new Float32Array(count * 3);
    const palette = ['#a78bfa', '#f472b6', '#60a5fa', '#fde68a', '#c4b5fd'].map((c) => new THREE.Color(c));
    const white = new THREE.Color('#ffffff');
    const arms = 3;
    for (let i = 0; i < count; i++) {
      const arm = i % arms;
      const rr = Math.pow(r(), 0.62) * 30 + 1.2;
      const spread = (r() - 0.5) * (0.55 + rr * 0.035);
      const angle = arm * ((Math.PI * 2) / arms) + rr * 0.24 + spread;
      arr[i * 3] = Math.cos(angle) * rr + (r() - 0.5) * 1.2;
      arr[i * 3 + 1] = (r() - 0.5) * (1.1 + rr * 0.09);
      arr[i * 3 + 2] = Math.sin(angle) * rr + (r() - 0.5) * 1.2;
      const c = palette[i % palette.length].clone().lerp(white, Math.max(0, 0.55 - rr / 30));
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return geo;
  }, []);

  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 0.012;
  });

  return (
    <points ref={ref} geometry={geometry} position={[0, y, 0]} frustumCulled={false}>
      <pointsMaterial
        vertexColors
        size={0.42}
        sizeAttenuation
        transparent
        opacity={0.95}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </points>
  );
}

function GalaxyEnv({ layout, theme }: EnvProps) {
  const coreY = (layout.meta.coreY as number | undefined) ?? 0;
  const coreZ = (layout.meta.coreZ as number | undefined) ?? 1.9;
  return (
    <>
      <ambientLight intensity={0.5} />
      <directionalLight position={[8, 16, 10]} intensity={1.2} color="#e9d5ff" />
      <pointLight position={[0, coreY + 2, coreZ + 6]} intensity={120} distance={48} color={theme.accent} />
      <Stars count={1300} radius={110} size={0.18} opacity={0.9} seed={41} />
      <Nebula seed={12} colors={['#7c3aed', '#db2777', '#2563eb', '#f59e0b']} radius={28} y={coreY + 1} />
      <group position={[0, coreY + 1.4, coreZ]} scale={[1.04, 1, 0.92]}>
        <GalaxyParticles y={0} />
      </group>
      <Glow position={[0, coreY + 0.9, coreZ]} scale={9} color="#ffe4b5" opacity={0.95} />
      <Glow position={[0, coreY + 0.9, coreZ]} scale={22} color="#c084fc" opacity={0.45} />
      <Glow position={[0, coreY + 0.9, coreZ]} scale={42} color="#6366f1" opacity={0.22} />
      <Glow position={[-12, coreY + 1.5, coreZ - 2]} scale={26} color="#db2777" opacity={0.18} />
      <Glow position={[13, coreY + 1.5, coreZ + 1]} scale={26} color="#2563eb" opacity={0.18} />
      <Fireflies count={28} area={22} height={0.8} color="#f5d0fe" size={0.17} seed={33} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  5. 3D timeline                                                     */
/* ------------------------------------------------------------------ */

function TimelineEnv({ layout, theme }: EnvProps) {
  const lanes = (layout.meta.lanes as { gen: number; y: number; z: number; minYear: number | null; maxYear: number | null; count: number; rightX: number }[] | undefined) ?? [];
  const slotGap = (layout.meta.slotGap as number | undefined) ?? 6;
  const topY = layout.bounds.maxY + 1.5;
  const bottomY = layout.bounds.minY - 0.6;
  const floorY = bottomY - 1.4;
  const xMax = Math.max(22, ...lanes.map((l) => l.rightX + 4));
  const columns = [-3, -2, -1, 0, 1, 2, 3];

  return (
    <>
      <ambientLight intensity={0.68} />
      <directionalLight position={[8, 18, 12]} intensity={1.35} color="#e7fff6" />
      <pointLight position={[0, 2, 12]} intensity={80} distance={44} color={theme.accent} />
      <Stars count={420} radius={100} size={0.13} opacity={0.5} seed={51} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, floorY, -2]}>
        <planeGeometry args={[76, 48]} />
        <meshStandardMaterial color="#081420" roughness={0.95} />
      </mesh>
      <gridHelper args={[74, 30, '#1d4d5a', '#11283a']} position={[0, floorY + 0.02, -2]} material-transparent material-opacity={0.5} />
      <GlowDisc y={floorY + 0.05} radius={25} color={theme.accent} opacity={0.13} />

      {/* vertical time columns (one per chronological slot) */}
      {columns.map((k) => (
        <Line
          key={k}
          points={[
            [k * slotGap, bottomY, -3.6],
            [k * slotGap, topY, -3.6],
          ]}
          color={theme.accent}
          lineWidth={1}
          transparent
          opacity={0.1}
        />
      ))}

      {/* chronological lane guides behind each generation */}
      {lanes.map((l) => (
        <group key={l.gen}>
          <Line
            points={[
              [-xMax, l.y, l.z - 2.4],
              [xMax, l.y, l.z - 2.4],
            ]}
            color={genColor(l.gen)}
            lineWidth={1.4}
            transparent
            opacity={0.34}
            dashed
            dashSize={0.6}
            gapSize={0.4}
          />
          {/* subtle light strip under each lane */}
          <mesh position={[0, l.y - 1.25, l.z - 1.6]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[xMax * 2, 0.5]} />
            <meshBasicMaterial color={genColor(l.gen)} transparent opacity={0.07} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
          </mesh>
        </group>
      ))}

      {/* direction of time: older on the right, newer on the left (RTL) */}
      <group position={[0, bottomY, 0]}>
        <Line
          points={[
            [xMax, 0, 0],
            [-xMax, 0, 0],
          ]}
          color={theme.accent}
          lineWidth={1.6}
          transparent
          opacity={0.55}
        />
        <Line
          points={[
            [-xMax + 1.1, 0.45, 0],
            [-xMax, 0, 0],
            [-xMax + 1.1, -0.45, 0],
          ]}
          color={theme.accent}
          lineWidth={1.8}
          transparent
          opacity={0.8}
        />
        {columns.map((k) => (
          <mesh key={k} position={[k * slotGap, 0, 0]} rotation={[0, 0, Math.PI / 4]}>
            <planeGeometry args={[0.28, 0.28]} />
            <meshBasicMaterial color={genColor(k + 3)} toneMapped={false} side={THREE.DoubleSide} />
          </mesh>
        ))}
      </group>
      <Fireflies count={26} area={22} height={12} color="#bbf7d0" size={0.18} seed={57} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  6. City of generations                                             */
/* ------------------------------------------------------------------ */

function EllipseRing({ y, rx, rz, color, opacity = 0.2, width = 0.05 }: { y: number; rx: number; rz: number; color: string; opacity?: number; width?: number }) {
  const r = Math.max(0.05, rx);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, y, 0]} scale={[1, Math.max(0.05, rz) / r, 1]}>
      <ringGeometry args={[Math.max(0.01, r - width), r + width, 128]} />
      <meshBasicMaterial color={color} transparent opacity={opacity} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

function CityEnv({ layout, theme }: EnvProps) {
  const terraces = (layout.meta.terraces as { rx: number; rz: number; y: number; cz: number; gen: number }[] | undefined) ?? [];
  const plazaRx = (layout.meta.plazaRx as number | undefined) ?? 37;
  const plazaRz = (layout.meta.plazaRz as number | undefined) ?? 23;
  const plazaCz = (layout.meta.plazaCz as number | undefined) ?? 0;
  const groundY = (layout.meta.groundY as number | undefined) ?? -3.8;
  const terrace0 = (layout.meta.terrace0 as { rx: number; rz: number; y: number; cz: number } | undefined) ?? { rx: 14.2, rz: 6.6, y: -3.35, cz: 0 };
  const skyline = useMemo(() => {
    const r = rng(101);
    return Array.from({ length: 28 }, (_, i) => {
      const x = -54 + i * 4 + (r() - 0.5) * 2;
      const h = 5 + r() * 15;
      return { x, h, z: -34 - r() * 11, w: 2.6 + r() * 2.2, color: i % 3 === 0 ? '#0d1730' : '#0b1428' };
    });
  }, []);
  const lamps = useMemo(() => {
    const arr: { x: number; z: number; c: string }[] = [];
    const n = 20;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.1;
      arr.push({ x: Math.cos(a) * (plazaRx - 1.4), z: plazaCz + Math.sin(a) * (plazaRz - 1.4), c: i % 2 ? '#ffd48a' : '#8fd3ff' });
    }
    return arr;
  }, [plazaRx, plazaRz, plazaCz]);

  return (
    <>
      <ambientLight intensity={0.58} />
      <hemisphereLight args={['#b9c9ff', '#1b1630', 0.75]} />
      <directionalLight position={[-14, 26, 16]} intensity={1.3} color="#cfe0ff" />
      <pointLight position={[0, 12, plazaCz + 14]} intensity={130} distance={62} color={theme.accent} />
      <Stars count={650} radius={118} size={0.16} opacity={0.75} seed={61} />
      {/* moon */}
      <mesh position={[-26, 27, -40]}>
        <sphereGeometry args={[2.5, 32, 32]} />
        <meshBasicMaterial color="#e6efff" toneMapped={false} />
      </mesh>
      <Glow position={[-26, 27, -40]} scale={14} color="#bcd4ff" opacity={0.4} />

      {/* distant skyline */}
      {skyline.map((b, i) => (
        <mesh key={i} position={[b.x, groundY + b.h / 2, b.z]}>
          <boxGeometry args={[b.w, b.h, 3]} />
          <meshStandardMaterial color={b.color} roughness={0.85} metalness={0.2} />
        </mesh>
      ))}

      {/* plaza */}
      <mesh position={[0, groundY - 0.25, plazaCz]} scale={[1, 1, plazaRz / plazaRx]}>
        <cylinderGeometry args={[plazaRx, plazaRx + 0.8, 0.5, 80]} />
        <meshStandardMaterial color="#0c1324" roughness={0.75} metalness={0.35} />
      </mesh>
      <GlowDisc y={groundY + 0.03} radius={plazaRz * 1.45} color={theme.accent} opacity={0.14} />
      {[0.46, 0.72, 0.96].map((f, i) => (
        <group key={f} position={[0, 0, plazaCz]}>
          <EllipseRing y={groundY + 0.05} rx={plazaRx * f} rz={plazaRz * f} color={i % 2 ? theme.accent : theme.accent2} opacity={0.24} width={0.07} />
        </group>
      ))}
      {/* radial streets */}
      {Array.from({ length: 14 }, (_, i) => {
        const a = (i / 14) * Math.PI * 2;
        const x1 = Math.cos(a) * plazaRx * 0.2;
        const z1 = plazaCz + Math.sin(a) * plazaRz * 0.2;
        const x2 = Math.cos(a) * plazaRx * 0.95;
        const z2 = plazaCz + Math.sin(a) * plazaRz * 0.95;
        return <Line key={i} points={[[x1, groundY + 0.06, z1], [x2, groundY + 0.06, z2]]} color="#2b3a5c" lineWidth={1} transparent opacity={0.55} />;
      })}

      {/* ground terrace for the founding generation */}
      <group position={[0, 0, terrace0.cz]}>
        <mesh position={[0, terrace0.y - 0.16, 0]} scale={[1, 1, terrace0.rz / terrace0.rx]}>
          <cylinderGeometry args={[terrace0.rx, terrace0.rx + 0.3, 0.32, 56]} />
          <meshStandardMaterial color="#121a30" roughness={0.65} metalness={0.35} emissive={genColor(0)} emissiveIntensity={0.08} />
        </mesh>
        <EllipseRing y={terrace0.y - 0.005} rx={terrace0.rx} rz={terrace0.rz} color={genColor(0)} opacity={0.75} width={0.09} />
      </group>

      {/* generation terraces (elliptical) */}
      {terraces.map((t) => (
        <group key={t.gen} position={[0, 0, t.cz]}>
          <mesh position={[0, t.y - 0.16, 0]} scale={[1, 1, t.rz / t.rx]}>
            <cylinderGeometry args={[t.rx, t.rx + 0.4, 0.32, 80]} />
            <meshStandardMaterial color="#121a30" roughness={0.65} metalness={0.35} emissive={genColor(t.gen)} emissiveIntensity={0.08} />
          </mesh>
          <EllipseRing y={t.y - 0.005} rx={t.rx} rz={t.rz} color={genColor(t.gen)} opacity={0.8} width={0.1} />
          <EllipseRing y={t.y + 0.02} rx={t.rx - 0.55} rz={t.rz - 0.55} color={genColor(t.gen)} opacity={0.25} width={0.04} />
        </group>
      ))}

      {/* street lamps around the plaza */}
      {lamps.map((l, i) => (
        <group key={i} position={[l.x, groundY, l.z]}>
          <mesh position={[0, 0.7, 0]}>
            <cylinderGeometry args={[0.035, 0.05, 1.4, 6]} />
            <meshStandardMaterial color="#3a4664" metalness={0.6} roughness={0.4} />
          </mesh>
          <mesh position={[0, 1.45, 0]}>
            <sphereGeometry args={[0.13, 12, 12]} />
            <meshBasicMaterial color={l.c} toneMapped={false} />
          </mesh>
          <Glow position={[0, 1.45, 0]} scale={1.8} color={l.c} opacity={0.65} />
        </group>
      ))}

      <Fireflies count={34} area={24} height={14} color="#fde68a" size={0.18} seed={67} />
    </>
  );
}

function ForestEnv({ layout, theme }: EnvProps) {
  const pond = (layout.meta.pond as [number, number, number] | undefined) ?? [-20.5, 0.05, 15.5];
  const rings = (layout.meta.gardenRings as { rx: number; rz: number }[] | undefined) ?? [];
  const flowers = useMemo(() => {
    const r = rng(303);
    const count = 150;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const palette = ['#f9a8d4', '#fde68a', '#ffffff', '#c4b5fd', '#fca5a5'].map((c) => new THREE.Color(c));
    for (let i = 0; i < count; i++) {
      const a = r() * Math.PI * 2;
      const rad = 4 + r() * 0.92;
      pos[i * 3] = Math.cos(a) * rad * 34;
      pos[i * 3 + 1] = 0.16 + r() * 0.12;
      pos[i * 3 + 2] = Math.sin(a) * rad * 24;
      const c = palette[i % palette.length];
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
  }, []);

  return (
    <>
      <ambientLight intensity={0.58} />
      <hemisphereLight args={['#bfe8ff', '#0c2a20', 0.78]} />
      <directionalLight position={[12, 22, 12]} intensity={1.4} color="#d9f0ff" />
      <pointLight position={[0, 7, 14]} intensity={85} distance={48} color="#ffe0a3" />
      <Stars count={520} radius={110} size={0.14} opacity={0.6} seed={71} />
      <GroundDisc y={0} radius={40} color="#08221b" />
      <GlowDisc y={0.03} radius={24} color={theme.accent} opacity={0.13} />
      {rings.map((r, i) => (
        <EllipseRing key={i} y={0.06} rx={r.rx} rz={r.rz} color={i % 2 ? '#d9b36c' : '#6ee7b7'} opacity={0.32} width={0.08} />
      ))}

      {/* pond in the foreground */}
      <group position={[pond[0], 0, pond[2]]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
          <circleGeometry args={[3.4, 48]} />
          <meshStandardMaterial color="#0d4a55" roughness={0.12} metalness={0.65} emissive="#083b45" emissiveIntensity={0.6} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.055, 0]}>
          <ringGeometry args={[3.3, 3.58, 64]} />
          <meshStandardMaterial color="#3f6b5c" roughness={0.9} />
        </mesh>
        <Glow position={[0, 0.35, 0]} scale={5.5} color="#67e8f9" opacity={0.24} />
      </group>

      {/* stepping stones from the pond toward the garden */}
      {Array.from({ length: 7 }, (_, i) => {
        const t = i / 7;
        const x = pond[0] * (1 - t) + -6 * t + Math.sin(i * 1.7) * 0.8;
        const z = pond[2] * (1 - t) + 4 * t;
        return (
          <mesh key={i} position={[x, 0.07, z]} rotation={[-Math.PI / 2, 0, i * 0.5]}>
            <circleGeometry args={[0.95 - i * 0.05, 18]} />
            <meshStandardMaterial color="#2c3b3a" roughness={0.95} />
          </mesh>
        );
      })}

      <points geometry={flowers} frustumCulled={false}>
        <pointsMaterial vertexColors size={0.26} sizeAttenuation transparent opacity={0.95} toneMapped={false} />
      </points>

      {/* soft mist */}
      <Glow position={[-12, 1.2, -10]} scale={24} color="#34d399" opacity={0.13} />
      <Glow position={[13, 1.4, 6]} scale={22} color="#fbbf24" opacity={0.11} />
      <Fireflies count={50} area={26} height={9} color="#fef08a" size={0.24} seed={73} />
    </>
  );
}

function CarouselEnv({ layout, theme }: EnvProps) {
  const R = (layout.meta.carousel as { radius: number } | undefined)?.radius ?? 12;
  const bulbs = useMemo(() => {
    const arr: { x: number; y: number; z: number; c: string }[] = [];
    const n = 34;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      arr.push({
        x: Math.sin(a) * (R + 2.4),
        y: 0.45,
        z: Math.cos(a) * (R + 2.4),
        c: i % 3 === 0 ? theme.accent2 : theme.accent,
      });
    }
    return arr;
  }, [R, theme]);
  const curtains = useMemo(() => Array.from({ length: 18 }, (_, i) => i), []);

  return (
    <>
      <ambientLight intensity={0.62} />
      <directionalLight position={[4, 14, 16]} intensity={1.25} color="#ffe9d2" />
      <pointLight position={[0, 9, 12]} intensity={140} distance={40} color="#ffd9a0" />
      <pointLight position={[-12, 5, 2]} intensity={70} distance={30} color="#f472b6" />
      <pointLight position={[12, 5, 2]} intensity={70} distance={30} color="#a78bfa" />
      <Stars count={420} radius={95} size={0.13} opacity={0.5} seed={83} />
      <Nebula seed={88} colors={['#7c3aed', '#db2777', theme.accent]} radius={24} y={5} />

      {/* stage */}
      <mesh position={[0, -0.38, 0]}>
        <cylinderGeometry args={[R + 4.6, R + 5.2, 0.6, 80]} />
        <meshStandardMaterial color="#1a1126" roughness={0.28} metalness={0.62} />
      </mesh>
      <mesh position={[0, -0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[R + 4.0, R + 4.5, 96]} />
        <meshBasicMaterial color={theme.accent} transparent opacity={0.55} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <mesh position={[0, -0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[R - 1.6, R - 1.5, 96]} />
        <meshBasicMaterial color={theme.accent} transparent opacity={0.32} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <GlowDisc y={0.0} radius={R * 0.8} color={theme.accent} opacity={0.16} />

      {/* bulbs */}
      {bulbs.map((b, i) => (
        <group key={i} position={[b.x, b.y, b.z]}>
          <mesh>
            <sphereGeometry args={[0.12, 12, 12]} />
            <meshBasicMaterial color={b.c} toneMapped={false} />
          </mesh>
          <Glow position={[0, 0, 0]} scale={1.5} color={b.c} opacity={0.6} />
        </group>
      ))}

      {/* velvet curtains behind the stage */}
      {curtains.map((i) => (
        <mesh key={i} position={[-24 + i * 2.8, 8.6, -18 - (i % 2) * 0.4]}>
          <boxGeometry args={[2.55, 21, 0.35]} />
          <meshStandardMaterial color={i % 2 === 0 ? '#25102f' : '#35122b'} roughness={0.92} />
        </mesh>
      ))}
      <mesh position={[0, 18.6, -17.6]}>
        <boxGeometry args={[52, 2.4, 0.8]} />
        <meshStandardMaterial color="#1d0c25" roughness={0.9} />
      </mesh>
      <mesh position={[0, 17.3, -17.2]}>
        <boxGeometry args={[52, 0.12, 0.2]} />
        <meshBasicMaterial color={theme.accent} transparent opacity={0.5} toneMapped={false} />
      </mesh>
      <Fireflies count={34} area={18} height={11} color="#ffe4b5" size={0.2} seed={89} />
    </>
  );
}

/* ------------------------------------------------------------------ */

export function ThemeEnvironment(props: EnvProps) {
  switch (props.themeId) {
    case 'tree-vertical':
      return <VerticalEnv {...props} />;
    case 'tree-horizontal':
      return <HorizontalEnv {...props} />;
    case 'solar':
      return <SolarEnv {...props} />;
    case 'galaxy':
      return <GalaxyEnv {...props} />;
    case 'timeline':
      return <TimelineEnv {...props} />;
    case 'city':
      return <CityEnv {...props} />;
    case 'forest':
      return <ForestEnv {...props} />;
    case 'carousel':
      return <CarouselEnv {...props} />;
    default:
      return null;
  }
}
