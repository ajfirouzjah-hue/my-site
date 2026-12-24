import { useMemo } from 'react';
import { useFamilyStore } from '../store/useFamilyStore';
import { computeGenerations, indexPeople, matchesQuery, relationTo } from '../lib/genealogy';
import { computeLayout } from '../lib/layouts';
import { PersonCard } from './PersonCard';
import { useLayoutMode } from '../lib/options';

/**
 * DOM layer holding every person card. Positions come from the 3D scene via
 * <CardProjector />; this layer only handles content and interaction state.
 */
export function CardsLayer() {
  const people = useFamilyStore((s) => s.people);
  const themeId = useFamilyStore((s) => s.theme);
  const selectedId = useFamilyStore((s) => s.selectedId);
  const search = useFamilyStore((s) => s.search);
  const generationFilter = useFamilyStore((s) => s.generationFilter);
  const selectPerson = useFamilyStore((s) => s.selectPerson);
  const asteroid = useFamilyStore((s) => s.displayMode === 'asteroids');

  const mode = useLayoutMode();
  const generations = useMemo(() => computeGenerations(people), [people]);
  const layout = useMemo(() => computeLayout(people, generations, themeId, mode), [people, generations, themeId, mode]);
  const byId = useMemo(() => indexPeople(people), [people]);
  const filterActive = search.trim().length > 0 || generationFilter !== 'all';
  const matched = useMemo(() => {
    const set = new Set<string>();
    for (const p of people) {
      const genOk = generationFilter === 'all' || generations[p.id] === generationFilter;
      if (genOk && matchesQuery(p, search)) set.add(p.id);
    }
    return set;
  }, [people, generations, search, generationFilter]);

  const ring = !asteroid && (themeId === 'solar' || themeId === 'galaxy' || themeId === 'city' || themeId === 'forest');
  const carousel = themeId === 'carousel';
  return (
    <div className={`cards-layer ${ring ? 'is-ring' : ''} ${carousel ? 'is-carousel' : ''} ${asteroid ? 'is-asteroid' : ''}`} aria-label="کارت‌های اعضای خانواده">
      {Object.values(layout.nodes).map((node) => {
        const person = byId.get(node.id);
        if (!person) return null;
        const isSelected = selectedId === node.id;
        const relation = relationTo(people, selectedId, node.id);
        return (
          <PersonCard
            key={node.id}
            person={person}
            gen={generations[node.id] ?? node.gen}
            relation={relation}
            selected={isSelected}
            matched={matched.has(node.id)}
            filterActive={filterActive}
            hasSelection={Boolean(selectedId)}
            asteroid={asteroid}
            onSelect={selectPerson}
          />
        );
      })}
    </div>
  );
}
