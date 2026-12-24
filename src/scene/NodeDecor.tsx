import { useMemo, useRef } from 'react';
import { Billboard } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { NodeLayout, ThemeId } from '../types';
import { Glow } from './glow';

interface NodeDecorProps {
  node: NodeLayout;
  themeId: ThemeId;
  color: string;
  selected: boolean;
  dimmed: boolean;
  /** asteroid display mode: show a floating rock instead of the theme's default marker */
  asteroid?: boolean;
}

function hashNum(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function Orb({ color, selected, dimmed }: { color: string; selected: boolean; dimmed: boolean }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const s = selected ? 1.28 + Math.sin(clock.elapsedTime * 3.2) * 0.12 : 1;
    ref.current.scale.setScalar(s);
  });
  return (
    <>
      <mesh ref={ref}>
        <sphereGeometry args={[0.17, 20, 20]} />
        <meshBasicMaterial color={color} transparent opacity={dimmed ? 0.28 : 1} toneMapped={false} />
      </mesh>
      <Glow scale={selected ? 2.6 : 1.5} color={color} opacity={dimmed ? 0.12 : selected ? 0.95 : 0.65} />
      {selected && (
        <Billboard>
          <mesh>
            <ringGeometry args={[0.42, 0.5, 48]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.9} side={THREE.DoubleSide} toneMapped={false} />
          </mesh>
        </Billboard>
      )}
    </>
  );
}

/**
 * Asteroid display mode: an irregular low-poly rock per person. Deterministic
 * displacement from the person id keeps every asteroid unique and stable.
 */
export function Asteroid({ seed, color, selected, dimmed, scale = 1 }: { seed: string; color: string; selected: boolean; dimmed: boolean; scale?: number }) {
  const group = useRef<THREE.Group>(null);
  const mesh = useRef<THREE.Mesh>(null);
  const h = useMemo(() => hashNum(seed), [seed]);
  const { geometry, rock, variant } = useMemo(() => {
    const variant = h % 5;
    const geo =
      variant === 0
        ? new THREE.IcosahedronGeometry(0.62, 1)
        : variant === 1
          ? new THREE.DodecahedronGeometry(0.58, 0)
          : variant === 2
            ? new THREE.OctahedronGeometry(0.66, 1)
            : variant === 3
              ? new THREE.IcosahedronGeometry(0.5, 2)
              : new THREE.ConeGeometry(0.5, 0.95, 6, 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    const rand = (n: number) => {
      const x = Math.sin(n * 127.1 + h * 0.017) * 43758.5453;
      return x - Math.floor(x);
    };
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const n = Math.sin(v.x * 5.3 + h) * Math.cos(v.y * 6.1 - h * 0.3) * Math.sin(v.z * 4.7 + h * 0.7);
      const f = 1 + n * 0.26 + (rand(i) - 0.5) * 0.16;
      v.multiplyScalar(f);
      pos.setXYZ(i, v.x, v.y * 0.86, v.z);
    }
    geo.computeVertexNormals();
    const rocks = ['#8d8177', '#9a8a7a', '#7e7b88', '#a3937f', '#74788a', '#93857a', '#86766c', '#b08968', '#6d7f8c', '#9c7c8f', '#7f8f6d'];
    return { geometry: geo, rock: rocks[h % rocks.length], variant };
  }, [h]);
  useFrame(({ clock }, dt) => {
    if (mesh.current) {
      mesh.current.rotation.y += Math.min(dt, 0.1) * (selected ? 0.55 : 0.16);
      mesh.current.rotation.x = Math.sin(clock.elapsedTime * 0.3 + h) * 0.18;
    }
    if (group.current) {
      const s = selected ? 1.12 + Math.sin(clock.elapsedTime * 3.2) * 0.05 : 1;
      group.current.scale.setScalar(scale * s);
    }
  });
  return (
    <group ref={group}>
      <mesh ref={mesh} geometry={geometry}>
        <meshStandardMaterial
          color={rock}
          roughness={0.92}
          metalness={0.08}
          flatShading
          emissive={color}
          emissiveIntensity={selected ? 0.35 : 0.06}
          transparent={dimmed}
          opacity={dimmed ? 0.3 : 1}
        />
      </mesh>
      <Glow scale={selected ? 3.4 : 2.0} color={color} opacity={dimmed ? 0.12 : selected ? 0.85 : 0.42} />
      <mesh rotation={[Math.PI / 2.5, 0.35, variant * 0.4]}>
        <torusGeometry args={[variant === 1 ? 1.12 : 0.96, variant === 3 ? 0.03 : 0.018, 8, 48]} />
        <meshBasicMaterial color={color} transparent opacity={dimmed ? 0.08 : selected ? 0.85 : 0.42} toneMapped={false} />
      </mesh>
      {variant === 1 && (
        <mesh rotation={[Math.PI / 1.7, -0.4, 0.3]}>
          <torusGeometry args={[1.28, 0.012, 8, 48]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={dimmed ? 0.04 : 0.28} toneMapped={false} />
        </mesh>
      )}
      {variant === 2 && (
        <>
          <mesh position={[0.82, 0.28, 0.1]}>
            <sphereGeometry args={[0.1, 12, 12]} />
            <meshStandardMaterial color="#cfc6b8" roughness={0.9} emissive={color} emissiveIntensity={0.2} transparent={dimmed} opacity={dimmed ? 0.3 : 1} />
          </mesh>
          <mesh position={[-0.76, -0.22, 0.24]}>
            <sphereGeometry args={[0.07, 12, 12]} />
            <meshStandardMaterial color="#b9b3c9" roughness={0.9} emissive={color} emissiveIntensity={0.2} transparent={dimmed} opacity={dimmed ? 0.3 : 1} />
          </mesh>
        </>
      )}
      {variant === 4 && (
        <mesh position={[0, -0.55, 0]} rotation={[0, 0, 0]}>
          <sphereGeometry args={[0.34, 12, 12]} />
          <meshStandardMaterial color={rock} roughness={0.95} flatShading emissive={color} emissiveIntensity={0.08} transparent={dimmed} opacity={dimmed ? 0.3 : 1} />
        </mesh>
      )}
      {selected && (
        <Billboard>
          <mesh>
            <ringGeometry args={[1.1, 1.22, 48]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.85} side={THREE.DoubleSide} toneMapped={false} />
          </mesh>
        </Billboard>
      )}
    </group>
  );
}

function CityTower({ node, color, selected, dimmed }: { node: NodeLayout; color: string; selected: boolean; dimmed: boolean }) {
  const h = node.towerHeight ?? 2;
  const lit = useMemo(() => {
    const n = hashNum(node.id);
    const rows = Math.max(3, Math.min(9, Math.floor(h / 0.42)));
    const wins: { x: number; y: number; on: boolean }[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < 2; c++) {
        wins.push({ x: c === 0 ? -0.15 : 0.15, y: -h + 0.5 + r * 0.42, on: ((n >> ((r * 2 + c) % 30)) & 1) === 1 });
      }
    }
    return wins;
  }, [node.id, h]);
  const W = 0.62;
  return (
    <group>
      {/* body */}
      <mesh position={[0, -h / 2, 0]}>
        <boxGeometry args={[W, h, W]} />
        <meshStandardMaterial
          color="#26365e"
          roughness={0.5}
          metalness={0.45}
          emissive={color}
          emissiveIntensity={selected ? 0.45 : 0.22}
          transparent={dimmed}
          opacity={dimmed ? 0.35 : 1}
        />
      </mesh>
      {/* crown + base */}
      <mesh position={[0, 0.04, 0]}>
        <boxGeometry args={[W + 0.12, 0.1, W + 0.12]} />
        <meshStandardMaterial color="#2b385c" metalness={0.6} roughness={0.35} emissive={color} emissiveIntensity={selected ? 0.5 : 0.15} transparent={dimmed} opacity={dimmed ? 0.4 : 1} />
      </mesh>
      <mesh position={[0, -h + 0.04, 0]}>
        <boxGeometry args={[W + 0.2, 0.09, W + 0.2]} />
        <meshStandardMaterial color="#151d33" roughness={0.7} metalness={0.3} transparent={dimmed} opacity={dimmed ? 0.4 : 1} />
      </mesh>
      {/* windows (front face +z) */}
      {lit.map((w, i) => (
        <mesh key={i} position={[w.x, w.y, W / 2 + 0.006]}>
          <planeGeometry args={[0.13, 0.2]} />
          <meshBasicMaterial color={w.on ? '#ffd98a' : '#31406a'} transparent opacity={dimmed ? 0.15 : w.on ? 0.95 : 0.55} toneMapped={false} />
        </mesh>
      ))}
      {/* antenna */}
      <mesh position={[0, 0.42, 0]}>
        <cylinderGeometry args={[0.018, 0.026, 0.72, 6]} />
        <meshStandardMaterial color="#7d8bb0" metalness={0.7} roughness={0.3} transparent={dimmed} opacity={dimmed ? 0.35 : 1} />
      </mesh>
      <group position={[0, 0.8, 0]}>
        <Orb color={color} selected={selected} dimmed={dimmed} />
      </group>
      {selected && <Glow position={[0, 0.1, 0]} scale={4.2} color={color} opacity={0.35} />}
    </group>
  );
}

function ForestTree({ node, color, selected, dimmed }: { node: NodeLayout; color: string; selected: boolean; dimmed: boolean }) {
  const s = node.treeScale ?? 1;
  const group = useRef<THREE.Group>(null);
  const leaf = useMemo(() => new THREE.Color('#35a67a').lerp(new THREE.Color(color), 0.34).getStyle(), [color]);
  const leaf2 = useMemo(() => new THREE.Color('#2a8a66').lerp(new THREE.Color(color), 0.22).getStyle(), [color]);
  useFrame(({ clock }) => {
    if (!group.current) return;
    const target = selected ? 1.1 + Math.sin(clock.elapsedTime * 2.2) * 0.015 : 1;
    group.current.scale.lerp(new THREE.Vector3(target, target, target), 0.12);
  });
  return (
    <group>
      {/* base ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.94, 0]}>
        <ringGeometry args={[0.55 * s, 0.68 * s, 32]} />
        <meshBasicMaterial color={leaf} transparent opacity={dimmed ? 0.12 : 0.45} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <group ref={group}>
        {/* trunk */}
        <mesh position={[0, -0.15, 0]}>
          <cylinderGeometry args={[0.14 * s, 0.24 * s, 1.8 * s, 10]} />
          <meshStandardMaterial color="#3a2a22" roughness={0.9} transparent={dimmed} opacity={dimmed ? 0.3 : 1} />
        </mesh>
        {/* foliage */}
        <mesh position={[0, 0.55 * s, 0]}>
          <icosahedronGeometry args={[0.92 * s, 1]} />
          <meshStandardMaterial
            color={leaf}
            roughness={0.85}
            flatShading
            emissive={color}
            emissiveIntensity={selected ? 0.4 : 0.14}
            transparent={dimmed}
            opacity={dimmed ? 0.28 : 1}
          />
        </mesh>
        <mesh position={[-0.52 * s, 0.12 * s, 0.12 * s]}>
          <icosahedronGeometry args={[0.62 * s, 1]} />
          <meshStandardMaterial color={leaf2} roughness={0.85} flatShading transparent={dimmed} opacity={dimmed ? 0.28 : 1} />
        </mesh>
        <mesh position={[0.5 * s, 0.18 * s, -0.08 * s]}>
          <icosahedronGeometry args={[0.58 * s, 1]} />
          <meshStandardMaterial color={leaf2} roughness={0.85} flatShading transparent={dimmed} opacity={dimmed ? 0.28 : 1} />
        </mesh>
        <mesh position={[0.06 * s, 0.98 * s, 0.05 * s]}>
          <icosahedronGeometry args={[0.55 * s, 1]} />
          <meshStandardMaterial color={leaf} roughness={0.8} flatShading transparent={dimmed} opacity={dimmed ? 0.28 : 1} />
        </mesh>
        {/* firefly in the crown */}
        <group position={[0, 0.62 * s, 0.55 * s]}>
          <Orb color={color} selected={selected} dimmed={dimmed} />
        </group>
      </group>
      {selected && <Glow position={[0, 0.5 * s, 0.3]} scale={4.6 * s} color={color} opacity={0.32} />}
    </group>
  );
}

function CarouselPedestal({ color, selected, dimmed, asteroid = false, seed = 'carousel' }: { color: string; selected: boolean; dimmed: boolean; asteroid?: boolean; seed?: string }) {
  return (
    <group>
      <mesh position={[0, -0.33, 0]}>
        <cylinderGeometry args={[0.62, 0.74, 0.34, 28]} />
        <meshStandardMaterial
          color="#241a36"
          metalness={0.55}
          roughness={0.35}
          emissive={color}
          emissiveIntensity={selected ? 0.35 : 0.08}
          transparent={dimmed}
          opacity={dimmed ? 0.35 : 1}
        />
      </mesh>
      <mesh position={[0, -0.15, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.5, 0.64, 40]} />
        <meshBasicMaterial color={selected ? '#ffffff' : color} transparent opacity={dimmed ? 0.15 : selected ? 0.95 : 0.55} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <mesh position={[0, -0.15, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.5, 32]} />
        <meshBasicMaterial color={color} transparent opacity={dimmed ? 0.08 : selected ? 0.35 : 0.14} toneMapped={false} />
      </mesh>
      <group position={[0, asteroid ? 0.55 : 0.2, 0]}>
        {asteroid ? <Asteroid seed={seed} color={color} selected={selected} dimmed={dimmed} scale={0.85} /> : <Orb color={color} selected={selected} dimmed={dimmed} />}
      </group>
      {selected && <Glow position={[0, 0.6, 0]} scale={5.5} color={color} opacity={0.3} />}
    </group>
  );
}

/**
 * Visual marker for a person at its anchor. Tree/solar/galaxy/timeline themes
 * use a glowing orb; city builds a tower, forest grows a tree and carousel adds
 * a pedestal. Selection adds a billboard ring and a stronger glow.
 */
function BranchLeaf({ node, color, selected, dimmed }: { node: NodeLayout; color: string; selected: boolean; dimmed: boolean }) {
  const from = new THREE.Vector3(-node.pos[0], 0, -node.pos[2]);
  const dir = from.clone().negate();
  const len = dir.length();
  const mid = from.clone().multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return (
    <group>
      {len > 0.08 && (
        <mesh position={mid} quaternion={quat}>
          <cylinderGeometry args={[0.04, 0.085, len, 6]} />
          <meshStandardMaterial color="#6b4f36" roughness={0.95} transparent opacity={dimmed ? 0.28 : 0.88} />
        </mesh>
      )}
      <mesh position={[0.26, 0.2, 0.1]} rotation={[0.4, 0.3, 0.7]} scale={[1.15, 0.32, 0.72]}>
        <sphereGeometry args={[0.55, 12, 8]} />
        <meshStandardMaterial color="#57a877" roughness={0.82} emissive={color} emissiveIntensity={selected ? 0.55 : 0.14} transparent opacity={dimmed ? 0.22 : 0.94} />
      </mesh>
      <mesh position={[-0.3, 0.24, -0.08]} rotation={[-0.3, 0.5, -0.6]} scale={[0.95, 0.26, 0.6]}>
        <sphereGeometry args={[0.55, 12, 8]} />
        <meshStandardMaterial color="#3f8f66" roughness={0.86} emissive={color} emissiveIntensity={selected ? 0.4 : 0.1} transparent opacity={dimmed ? 0.2 : 0.9} />
      </mesh>
      <Orb color={color} selected={selected} dimmed={dimmed} />
    </group>
  );
}

export function NodeDecor({ node, themeId, color, selected, dimmed, asteroid = false }: NodeDecorProps) {
  if (asteroid) {
    if (themeId === 'carousel') {
      return <CarouselPedestal color={color} selected={selected} dimmed={dimmed} asteroid seed={node.id} />;
    }
    return <Asteroid seed={node.id} color={color} selected={selected} dimmed={dimmed} />;
  }
  switch (themeId) {
    case 'tree-vertical':
      return <BranchLeaf node={node} color={color} selected={selected} dimmed={dimmed} />;
    case 'city':
      return <CityTower node={node} color={color} selected={selected} dimmed={dimmed} />;
    case 'forest':
      return <ForestTree node={node} color={color} selected={selected} dimmed={dimmed} />;
    case 'carousel':
      return <CarouselPedestal color={color} selected={selected} dimmed={dimmed} />;
    default:
      return <Orb color={color} selected={selected} dimmed={dimmed} />;
  }
}
