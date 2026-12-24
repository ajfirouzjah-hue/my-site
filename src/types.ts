export type Gender = 'male' | 'female';

export interface Person {
  id: string;
  name: string;
  gender: Gender;
  /** ISO date, e.g. 1972-02-11 */
  birth?: string;
  /** ISO date; null/undefined for living people */
  death?: string | null;
  /** data URL or remote URL; empty => generated vector portrait */
  photo?: string;
  residence?: string;
  occupation?: string;
  note?: string;
  parents: string[];
  spouses: string[];
  /** sibling ordering hint inside a generation */
  order?: number;
}

export type ThemeId =
  | 'tree-vertical'
  | 'tree-horizontal'
  | 'solar'
  | 'galaxy'
  | 'timeline'
  | 'city'
  | 'forest'
  | 'carousel';

export interface ThemeConfig {
  id: ThemeId;
  /** false = archived legacy view, hidden from the UI (v1.2) */
  enabled?: boolean;
  label: string;
  short: string;
  description: string;
  accent: string;
  accent2: string;
  bg: string;
  fog: string;
  fogNear: number;
  fogFar: number;
  cameraDir: [number, number, number];
  focusDistance: number;
  icon: string;
}

export interface NodeLayout {
  id: string;
  gen: number;
  /** anchor (orb / tree / tower top) */
  pos: [number, number, number];
  /** card center */
  cardPos: [number, number, number];
  baseAngle?: number;
  radius?: number;
  towerHeight?: number;
  treeScale?: number;
  towerBaseY?: number;
}

export interface EdgeLayout {
  id: string;
  from: string;
  to: string;
  kind: 'parent' | 'spouse';
  points: [number, number, number][];
  gen: number;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface LayoutResult {
  nodes: Record<string, NodeLayout>;
  edges: EdgeLayout[];
  bounds: Bounds;
  meta: {
    sunY?: number;
    orbits?: { r: number; rx?: number; rz?: number; y: number; gen: number }[];
    terraces?: { r?: number; rx?: number; rz?: number; y: number; gen: number }[];
    axisY?: number;
    ticks?: { x: number; year: number }[];
    lanes?: { gen: number; y: number }[];
    pond?: [number, number, number];
    plazaR?: number;
    carousel?: { radius: number; count: number; order: string[] };
    coreY?: number;
    [key: string]: unknown;
  };
}

export type EditorState =
  | { mode: 'new' }
  | { mode: 'edit'; id: string }
  | { mode: 'child'; relationTo: string }
  | { mode: 'spouse'; relationTo: string }
  | null;

export type ViewCommandType = 'in' | 'out' | 'fit' | 'reset';

export type DisplayMode = 'cards' | 'asteroids';
