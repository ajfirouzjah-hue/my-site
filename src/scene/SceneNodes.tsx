import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { LayoutResult, Person, ThemeId } from '../types';
import { relationTo } from '../lib/genealogy';
import { genColor } from '../lib/themes';
import { NodeDecor } from './NodeDecor';
import { SceneEdges } from './SceneEdges';
import { bridge } from './sceneBridge';

interface SceneNodesProps {
  people: Person[];
  generations: Record<string, number>;
  layout: LayoutResult;
  themeId: ThemeId;
  selectedId: string | null;
  matched: Set<string>;
  filterActive: boolean;
  asteroid?: boolean;
  onSelect: (id: string) => void;
}

/**
 * Carousel theme: the 3D ring (nodes + edges) rotates to bring the selected
 * person's card to the front. The DOM cards are projected separately and read
 * the current rotation from the scene bridge.
 */
function CarouselStage({ people, layout, selectedId, matched, filterActive, asteroid = false }: SceneNodesProps) {
  const group = useRef<THREE.Group>(null);
  const rotRef = useRef(0);
  const target = selectedId ? -(layout.nodes[selectedId]?.baseAngle ?? 0) : null;

  useEffect(() => {
    rotRef.current = 0;
    bridge.carouselRot = 0;
    return () => {
      bridge.carouselRot = 0;
    };
  }, []);

  useFrame((_, dt) => {
    const step = Math.min(dt, 0.25);
    if (target !== null) {
      const diff = Math.atan2(Math.sin(target - rotRef.current), Math.cos(target - rotRef.current));
      rotRef.current += diff * (1 - Math.exp(-step * 5.2));
      if (Math.abs(diff) < 0.002) rotRef.current = target;
    } else {
      rotRef.current += step * 0.085;
    }
    if (group.current) group.current.rotation.y = rotRef.current;
    bridge.carouselRot = rotRef.current;
  });

  return (
    <group ref={group}>
      <SceneEdges edges={layout.edges} selectedId={selectedId} filterActive={filterActive} matched={matched} />
      {Object.values(layout.nodes).map((node) => {
        const isSelected = selectedId === node.id;
        const relation = relationTo(people, selectedId, node.id);
        const dimmed =
          (filterActive && !matched.has(node.id) && !isSelected) || (Boolean(selectedId) && !isSelected && relation === 'other');
        return (
          <group key={node.id} position={node.pos}>
            <NodeDecor node={node} themeId="carousel" color={genColor(node.gen)} selected={isSelected} dimmed={dimmed} asteroid={asteroid} />
          </group>
        );
      })}
    </group>
  );
}

export function SceneNodes(props: SceneNodesProps) {
  const { people, layout, themeId, selectedId, matched, filterActive, asteroid = false } = props;
  if (themeId === 'carousel') {
    return <CarouselStage {...props} />;
  }

  return (
    <group>
      <SceneEdges edges={layout.edges} selectedId={selectedId} filterActive={filterActive} matched={matched} />
      {Object.values(layout.nodes).map((node) => {
        const isSelected = selectedId === node.id;
        const relation = relationTo(people, selectedId, node.id);
        const dimmed =
          (filterActive && !matched.has(node.id) && !isSelected) || (Boolean(selectedId) && !isSelected && relation === 'other');
        return (
          <group key={node.id} position={node.pos}>
            <NodeDecor node={node} themeId={themeId} color={genColor(node.gen)} selected={isSelected} dimmed={dimmed} asteroid={asteroid} />
          </group>
        );
      })}
    </group>
  );
}
