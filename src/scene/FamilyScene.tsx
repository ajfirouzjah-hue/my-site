import { Suspense, useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { useFamilyStore } from '../store/useFamilyStore';
import { computeGenerations, matchesQuery } from '../lib/genealogy';
import { computeLayout } from '../lib/layouts';
import { THEME_MAP } from '../lib/themes';
import { ThemeEnvironment } from './Environments';
import { SceneNodes } from './SceneNodes';
import { CameraRig } from './CameraRig';
import { CardProjector } from './CardProjector';
import { useLayoutMode } from '../lib/options';

export function FamilyScene() {
  const people = useFamilyStore((s) => s.people);
  const themeId = useFamilyStore((s) => s.theme);
  const selectedId = useFamilyStore((s) => s.selectedId);
  const search = useFamilyStore((s) => s.search);
  const generationFilter = useFamilyStore((s) => s.generationFilter);
  const focusTick = useFamilyStore((s) => s.focusTick);
  const viewCommand = useFamilyStore((s) => s.viewCommand);
  const autoRotate = useFamilyStore((s) => s.autoRotate);
  const asteroid = useFamilyStore((s) => s.displayMode === 'asteroids');
  const selectPerson = useFamilyStore((s) => s.selectPerson);

  const mode = useLayoutMode();
  const theme = THEME_MAP[themeId];
  const generations = useMemo(() => computeGenerations(people), [people]);
  const layout = useMemo(() => computeLayout(people, generations, themeId, mode), [people, generations, themeId, mode]);
  const filterActive = search.trim().length > 0 || generationFilter !== 'all';
  const matched = useMemo(() => {
    const set = new Set<string>();
    for (const p of people) {
      const genOk = generationFilter === 'all' || generations[p.id] === generationFilter;
      if (genOk && matchesQuery(p, search)) set.add(p.id);
    }
    return set;
  }, [people, generations, search, generationFilter]);

  return (
    <Canvas
      className="scene-canvas"
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: true }}
      camera={{ fov: 30, near: 0.1, far: 460, position: [0, 6, 44] }}
      onPointerMissed={() => selectPerson(null)}
    >
      <color attach="background" args={[theme.bg]} />
      <fog attach="fog" args={[theme.fog, theme.fogNear, theme.fogFar]} />
      <Suspense fallback={null}>
        <ThemeEnvironment themeId={themeId} layout={layout} theme={theme} />
        <SceneNodes
          people={people}
          generations={generations}
          layout={layout}
          themeId={themeId}
          selectedId={selectedId}
          matched={matched}
          filterActive={filterActive}
          asteroid={asteroid}
          onSelect={selectPerson}
        />
        <CameraRig
          layout={layout}
          theme={theme}
          themeId={themeId}
          selectedId={selectedId}
          focusTick={focusTick}
          viewCommand={viewCommand}
          autoRotate={autoRotate}
        />
        <CardProjector layout={layout} themeId={themeId} selectedId={selectedId} />
      </Suspense>
    </Canvas>
  );
}
