import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DisplayMode, EditorState, Person, ThemeId, ViewCommandType } from '../types';
import { SAMPLE_PEOPLE } from '../data/family';
import { normalizePeople } from '../lib/genealogy';
import { DEFAULT_GALAXY_ANGLE, DEFAULT_TREE_ANGLE, DEFAULT_CAMERA_ZOOM, clampCameraAngle, clampCameraZoom, defaultAngleFor } from '../lib/camera';

interface FamilyState {
  people: Person[];
  selectedId: string | null;
  hoverId: string | null;
  theme: ThemeId;
  search: string;
  generationFilter: number | 'all';
  panelOpen: boolean;
  editor: EditorState;
  infoOpen: boolean;
  helpDismissed: boolean;
  autoRotate: boolean;
  /** elevation angle (degrees above the galaxy plane) used ONLY by the clan-galaxy theme */
  galaxyAngle: number;
  /** elevation angle (degrees) used by the tree themes (v1.19 camera settings) */
  treeAngle: number;
  /** zoom multiplier per theme (1 = fitted view, > 1 closer) — persisted */
  zoomByTheme: Record<string, number>;
  /** whether the small «تنظیم دوربین» panel is open (not persisted) */
  cameraPanelOpen: boolean;
  /** 'cards' = full rich cards, 'asteroids' = minimal name labels over 3D asteroids with hover details */
  displayMode: DisplayMode;
  /** where the current people came from: demo sample or a platform clan (not persisted) */
  source: 'demo' | 'clan';
  /** people picked for relation comparison via the checkbox next to each name */
  compareIds: string[];
  toggleCompare: (id: string) => void;
  clearCompare: () => void;
  /** surname / place card filters chosen from the name-click panel */
  surnameFilters: string[];
  placeFilters: string[];
  filterPanelOpen: boolean;
  toggleSurnameFilter: (v: string) => void;
  togglePlaceFilter: (v: string) => void;
  clearCardFilters: () => void;
  setFilterPanelOpen: (open: boolean) => void;
  /** person chosen (with tick) as the new trunk / main branch root */
  trunkId: string | null;
  setTrunk: (id: string | null) => void;
  /** bumped whenever the camera should re-focus the selected person */
  focusTick: number;
  viewCommand: { type: ViewCommandType | 'theme'; tick: number };

  selectPerson: (id: string | null) => void;
  setTheme: (theme: ThemeId) => void;
  setSearch: (q: string) => void;
  setGenerationFilter: (g: number | 'all') => void;
  setHover: (id: string | null) => void;
  openEditor: (editor: EditorState) => void;
  closeEditor: () => void;
  savePerson: (person: Person, isNew: boolean) => void;
  deletePerson: (id: string) => void;
  replacePeople: (people: Person[]) => void;
  loadClanPeople: (people: Person[]) => void;
  resetSample: () => void;
  setDisplayMode: (mode: DisplayMode) => void;
  zoom: (type: ViewCommandType) => void;
  setAutoRotate: (v: boolean) => void;
  setGalaxyAngle: (deg: number) => void;
  setTreeAngle: (deg: number) => void;
  setCameraZoom: (theme: string, zoom: number) => void;
  resetCamera: (theme: string) => void;
  setCameraPanelOpen: (open: boolean) => void;
  setInfoOpen: (v: boolean) => void;
  dismissHelp: () => void;
}

function initialTheme(): ThemeId {
  if (typeof window !== 'undefined' && window.innerWidth < 720) return 'carousel';
  return 'tree-vertical';
}

export const useFamilyStore = create<FamilyState>()(
  persist(
    (set) => ({
      people: SAMPLE_PEOPLE,
      selectedId: null,
      hoverId: null,
      theme: initialTheme(),
      search: '',
      generationFilter: 'all',
      panelOpen: false,
      editor: null,
      infoOpen: false,
      helpDismissed: false,
      autoRotate: false,
      galaxyAngle: DEFAULT_GALAXY_ANGLE,
      treeAngle: DEFAULT_TREE_ANGLE,
      zoomByTheme: {},
      cameraPanelOpen: false,
      displayMode: 'asteroids',
      source: 'demo',
      compareIds: [],
      surnameFilters: [],
      placeFilters: [],
      filterPanelOpen: false,
      trunkId: null,
      focusTick: 0,
      viewCommand: { type: 'fit', tick: 0 },

      selectPerson: (id) =>
        set((s) => ({
          selectedId: id,
          panelOpen: Boolean(id),
          focusTick: id ? s.focusTick + 1 : s.focusTick,
        })),

      setTheme: (theme) =>
        set((s) => ({
          theme,
          selectedId: null,
          panelOpen: false,
          viewCommand: { type: 'theme', tick: s.viewCommand.tick + 1 },
        })),

      setSearch: (search) => set({ search }),
      setGenerationFilter: (generationFilter) => set({ generationFilter }),
      setHover: (hoverId) => set({ hoverId }),

      openEditor: (editor) => set({ editor }),
      closeEditor: () => set({ editor: null }),

      savePerson: (person, isNew) =>
        set((s) => {
          const cleaned: Person = {
            ...person,
            name: person.name.trim() || 'بی‌نام',
            parents: [...new Set(person.parents)].filter((pid) => pid !== person.id),
            spouses: [...new Set(person.spouses)].filter((sid) => sid !== person.id),
          };
          let next: Person[] = isNew
            ? [...s.people, cleaned]
            : s.people.map((p) => (p.id === cleaned.id ? cleaned : p));

          // mirror removals & additions of spouse links on the other side
          next = next.map((p) => {
            if (p.id === cleaned.id) return p;
            const had = p.spouses.includes(cleaned.id);
            const should = cleaned.spouses.includes(p.id);
            if (had && !should) return { ...p, spouses: p.spouses.filter((x) => x !== cleaned.id) };
            if (!had && should) return { ...p, spouses: [...p.spouses, cleaned.id] };
            return p;
          });
          // drop dangling references to people that no longer exist
          const ids = new Set(next.map((p) => p.id));
          next = next.map((p) => ({
            ...p,
            parents: p.parents.filter((x) => ids.has(x)),
            spouses: p.spouses.filter((x) => ids.has(x)),
          }));
          return { people: normalizePeople(next), editor: null };
        }),

      deletePerson: (id) =>
        set((s) => ({
          people: normalizePeople(
            s.people
              .filter((p) => p.id !== id)
              .map((p) => ({
                ...p,
                parents: p.parents.filter((x) => x !== id),
                spouses: p.spouses.filter((x) => x !== id),
              })),
          ),
          selectedId: s.selectedId === id ? null : s.selectedId,
          panelOpen: s.selectedId === id ? false : s.panelOpen,
          editor: s.editor && s.editor.mode === 'edit' && s.editor.id === id ? null : s.editor,
          viewCommand: { type: 'theme', tick: s.viewCommand.tick + 1 },
        })),

      replacePeople: (people) =>
        set((s) => ({
          people: normalizePeople(people),
          source: 'demo',
          compareIds: [],
          surnameFilters: [],
          placeFilters: [],
          filterPanelOpen: false,
          trunkId: null,
          selectedId: null,
          panelOpen: false,
          search: '',
          generationFilter: 'all',
          editor: null,
          viewCommand: { type: 'theme', tick: s.viewCommand.tick + 1 },
        })),

      loadClanPeople: (people) =>
        set((s) => ({
          people: normalizePeople(people),
          source: 'clan',
          compareIds: [],
          surnameFilters: [],
          placeFilters: [],
          filterPanelOpen: false,
          trunkId: null,
          selectedId: null,
          panelOpen: false,
          search: '',
          generationFilter: 'all',
          editor: null,
          viewCommand: { type: 'theme', tick: s.viewCommand.tick + 1 },
        })),

      setDisplayMode: (displayMode) => set({ displayMode }),

      toggleCompare: (id) =>
        set((s) => ({
          compareIds: s.compareIds.includes(id) ? s.compareIds.filter((x) => x !== id) : [...s.compareIds, id].slice(-8),
        })),

      clearCompare: () => set({ compareIds: [] }),

      toggleSurnameFilter: (v) =>
        set((s) => ({ surnameFilters: s.surnameFilters.includes(v) ? s.surnameFilters.filter((x) => x !== v) : [...s.surnameFilters, v] })),
      togglePlaceFilter: (v) =>
        set((s) => ({ placeFilters: s.placeFilters.includes(v) ? s.placeFilters.filter((x) => x !== v) : [...s.placeFilters, v] })),
      clearCardFilters: () => set({ surnameFilters: [], placeFilters: [] }),
      setFilterPanelOpen: (filterPanelOpen) => set({ filterPanelOpen }),
      setTrunk: (trunkId) => set({ trunkId }),

      resetSample: () =>
        set((s) => ({
          people: SAMPLE_PEOPLE,
          source: 'demo',
          compareIds: [],
          surnameFilters: [],
          placeFilters: [],
          filterPanelOpen: false,
          trunkId: null,
          selectedId: null,
          panelOpen: false,
          search: '',
          generationFilter: 'all',
          editor: null,
          viewCommand: { type: 'theme', tick: s.viewCommand.tick + 1 },
        })),

      zoom: (type) => set((s) => ({ viewCommand: { type, tick: s.viewCommand.tick + 1 } })),
      setAutoRotate: (autoRotate) => set({ autoRotate }),
      setGalaxyAngle: (deg) =>
        set((s) => ({
          galaxyAngle: clampCameraAngle(deg, DEFAULT_GALAXY_ANGLE),
          viewCommand: { type: 'fit', tick: s.viewCommand.tick + 1 },
        })),
      setTreeAngle: (deg) =>
        set((s) => ({
          treeAngle: clampCameraAngle(deg, DEFAULT_TREE_ANGLE),
          viewCommand: { type: 'fit', tick: s.viewCommand.tick + 1 },
        })),
      setCameraZoom: (theme, zoom) =>
        set((s) => ({
          zoomByTheme: { ...s.zoomByTheme, [theme]: clampCameraZoom(zoom) },
          viewCommand: { type: 'fit', tick: s.viewCommand.tick + 1 },
        })),
      resetCamera: (theme) =>
        set((s) => ({
          ...(theme === 'galaxy' ? { galaxyAngle: DEFAULT_GALAXY_ANGLE } : { treeAngle: DEFAULT_TREE_ANGLE }),
          zoomByTheme: { ...s.zoomByTheme, [theme]: DEFAULT_CAMERA_ZOOM },
          viewCommand: { type: 'fit', tick: s.viewCommand.tick + 1 },
        })),
      setCameraPanelOpen: (cameraPanelOpen) => set({ cameraPanelOpen }),
      setInfoOpen: (infoOpen) => set({ infoOpen }),
      dismissHelp: () => set({ helpDismissed: true }),
    }),
    {
      name: 'nasab-family-v1',
      version: 1,
      partialize: (s) => ({
        people: s.source === 'demo' ? s.people : undefined,
        theme: s.theme,
        helpDismissed: s.helpDismissed,
        autoRotate: s.autoRotate,
        galaxyAngle: s.galaxyAngle,
        treeAngle: s.treeAngle,
        zoomByTheme: s.zoomByTheme,
        displayMode: s.displayMode,
      }),
      merge: (persisted, current) => {
        const p = (persisted || {}) as Partial<FamilyState>;
        const people = Array.isArray(p.people) && p.people.length ? normalizePeople(p.people) : current.people;
        return {
          ...current,
          ...p,
          people: p.people ? people : current.people,
          source: 'demo' as const,
          displayMode: p.displayMode === 'cards' ? 'cards' : 'asteroids',
          galaxyAngle: typeof p.galaxyAngle === 'number' ? clampCameraAngle(p.galaxyAngle, current.galaxyAngle) : current.galaxyAngle,
          treeAngle: typeof p.treeAngle === 'number' ? clampCameraAngle(p.treeAngle, current.treeAngle) : current.treeAngle,
          zoomByTheme: (() => {
            const src = (p.zoomByTheme && typeof p.zoomByTheme === 'object' ? p.zoomByTheme : {}) as Record<string, unknown>;
            const out: Record<string, number> = {};
            for (const [k, v] of Object.entries(src)) if (typeof v === 'number' && Number.isFinite(v)) out[k] = clampCameraZoom(v);
            return out;
          })(),
          cameraPanelOpen: false,
          selectedId: null,
          panelOpen: false,
          editor: null,
          search: '',
          generationFilter: 'all',
          viewCommand: { type: 'fit', tick: 0 },
          focusTick: 0,
        };
      },
    },
  ),
);

/** Guard against accidental empty imports in persisted state. */
export function safePeople(people: Person[]): Person[] {
  return people.length ? people : SAMPLE_PEOPLE;
}
