import { useMemo, useRef } from 'react';
import { Line } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { EdgeLayout } from '../types';
import { genColor } from '../lib/themes';

interface SceneEdgesProps {
  edges: EdgeLayout[];
  selectedId: string | null;
  filterActive: boolean;
  matched: Set<string>;
  dimAll?: boolean;
}

type EdgeRole = 'parent-of-selected' | 'child-of-selected' | 'spouse-of-selected' | 'normal';

const ROLE_COLOR: Record<Exclude<EdgeRole, 'normal'>, string> = {
  'parent-of-selected': '#5eead4',
  'child-of-selected': '#fb7185',
  'spouse-of-selected': '#f4c97a',
};

function roleOf(e: EdgeLayout, selectedId: string | null): EdgeRole {
  if (!selectedId) return 'normal';
  if (e.kind === 'parent' && e.to === selectedId) return 'parent-of-selected';
  if (e.kind === 'parent' && e.from === selectedId) return 'child-of-selected';
  if (e.kind === 'spouse' && (e.from === selectedId || e.to === selectedId)) return 'spouse-of-selected';
  return 'normal';
}

function FlowDots({ edges, color }: { edges: EdgeLayout[]; color: string }) {
  const curves = useMemo(
    () => edges.map((e) => new THREE.CatmullRomCurve3(e.points.map((p) => new THREE.Vector3(p[0], p[1], p[2])))),
    [edges],
  );
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    curves.forEach((c, ci) => {
      for (let d = 0; d < 2; d++) {
        const u = (t * 0.42 + d * 0.5 + ci * 0.21) % 1;
        const p = c.getPoint(u);
        refs.current[ci * 2 + d]?.position.copy(p);
      }
    });
  });
  if (!edges.length) return null;
  return (
    <group>
      {edges.map((e, ci) =>
        [0, 1].map((d) => (
          <mesh
            key={`${e.id}-${d}`}
            ref={(el) => {
              refs.current[ci * 2 + d] = el;
            }}
          >
            <sphereGeometry args={[d === 0 ? 0.085 : 0.06, 10, 10]} />
            <meshBasicMaterial color={color} toneMapped={false} />
          </mesh>
        )),
      )}
    </group>
  );
}

/**
 * All family links as curved 3D lines. When a person is selected, the links to
 * their parents (turquoise), children (rose) and spouse (gold) light up, thicken
 * and carry flowing particles; every other link fades into the background.
 */
export function SceneEdges({ edges, selectedId, filterActive, matched, dimAll = false }: SceneEdgesProps) {
  const decorated = useMemo(
    () =>
      edges.map((e) => ({
        edge: e,
        role: roleOf(e, selectedId),
        bothMatch: matched.has(e.from) && matched.has(e.to),
      })),
    [edges, selectedId, matched],
  );

  const highlighted = decorated.filter((d) => d.role !== 'normal');
  const parentEdges = highlighted.filter((d) => d.role === 'parent-of-selected');
  const childEdges = highlighted.filter((d) => d.role === 'child-of-selected');
  const spouseEdges = highlighted.filter((d) => d.role === 'spouse-of-selected');

  return (
    <group>
      {decorated.map(({ edge, role, bothMatch }) => {
        if (role !== 'normal') {
          const color = ROLE_COLOR[role];
          const spouse = role === 'spouse-of-selected';
          return (
            <group key={edge.id}>
              <Line
                points={edge.points}
                color={color}
                lineWidth={8}
                transparent
                opacity={0.13}
                depthWrite={false}
                toneMapped={false}
              />
              <Line
                points={edge.points}
                color={color}
                lineWidth={spouse ? 2.1 : 2.8}
                transparent
                opacity={0.95}
                dashed={spouse}
                dashSize={0.35}
                gapSize={0.22}
                depthWrite={false}
                toneMapped={false}
              />
            </group>
          );
        }
        // non-highlighted links
        let opacity = 0.46;
        let width = 1.7;
        let color = edge.kind === 'spouse' ? '#e9c896' : genColor(edge.gen);
        if (selectedId) {
          opacity = 0.1;
          width = 1.1;
        } else if (filterActive) {
          opacity = bothMatch ? 0.62 : 0.05;
          width = bothMatch ? 1.9 : 1;
        }
        if (dimAll) opacity *= 0.35;
        return (
          <Line
            key={edge.id}
            points={edge.points}
            color={color}
            lineWidth={width}
            transparent
            opacity={opacity}
            dashed={edge.kind === 'spouse'}
            dashSize={0.28}
            gapSize={0.24}
            depthWrite={false}
            toneMapped={false}
          />
        );
      })}

      {parentEdges.length > 0 && <FlowDots edges={parentEdges.map((d) => d.edge)} color="#99f6e4" />}
      {childEdges.length > 0 && <FlowDots edges={childEdges.map((d) => d.edge)} color="#fda4af" />}
      {spouseEdges.length > 0 && <FlowDots edges={spouseEdges.map((d) => d.edge)} color="#fde68a" />}
    </group>
  );
}
