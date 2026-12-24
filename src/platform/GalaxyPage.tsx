import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Billboard, Line, OrbitControls, Stars } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { ArrowLeft, ArrowRight, Compass, MapPin, Orbit, RotateCcw, Search, Sparkles, Users, X } from 'lucide-react';
import { api } from './api';
import { useAuth } from './AuthContext';
import { navigate } from './router';
import { Badge, ErrorBox, fa, Spinner } from './ui';
import { Glow } from '../scene/glow';
import { MemberEditModal } from './MemberEditModal';

interface GalaxyClan {
  id: number;
  name: string;
  surname: string;
  village: string;
  region: 'east' | 'west';
  region_label: string;
  description: string;
  color: string;
  verified: boolean;
  member_count: number;
  total_members: number;
  elder_name?: string | null;
  x: number;
  y: number;
  z: number;
}

interface GalaxyResponse {
  clans: GalaxyClan[];
  planets: { id: number; clan_id: number; name: string; x: number; y: number; z: number }[];
  stats: { clans: number; public_members: number; east: number; west: number };
  links: { clan_a: number; clan_b: number; shared_members: number; note: string }[];
  arms: { region: string; label: string; color: string }[];
}

/* -------------------------------------------------------------------------- */
/*  3D scene helpers                                                           */
/* -------------------------------------------------------------------------- */

function GalaxyCore() {
  return (
    <group>
      <mesh>
        <sphereGeometry args={[0.82, 32, 32]} />
        <meshBasicMaterial color="#ffeccb" toneMapped={false} />
      </mesh>
      <Glow scale={5} color="#f6c177" opacity={0.9} />
      <Glow scale={13} color="#e8b56a" opacity={0.32} />
      <Glow scale={26} color="#b39bfa" opacity={0.14} />
      <Billboard>
        <mesh>
          <ringGeometry args={[1.15, 1.23, 64]} />
          <meshBasicMaterial color="#fff3dd" transparent opacity={0.7} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
      </Billboard>
    </group>
  );
}

function ArmCurves() {
  const arms = useMemo(() => {
    const make = (base: number) => {
      const pts: [number, number, number][] = [];
      for (let i = 0; i <= 90; i++) {
        const t = i / 90;
        const angle = base + t * 4.4;
        const radius = 8 + t * 25;
        pts.push([radius * Math.cos(angle), 0, radius * Math.sin(angle)]);
      }
      return pts;
    };
    return [
      { key: 'east', pts: make(0.2), color: '#e8b56a' },
      { key: 'west', pts: make(Math.PI + 0.2), color: '#5eead4' },
    ];
  }, []);
  return (
    <group>
      {arms.map((a) => (
        <group key={a.key}>
          <Line points={a.pts} color={a.color} lineWidth={5} transparent opacity={0.08} depthWrite={false} toneMapped={false} />
          <Line points={a.pts} color={a.color} lineWidth={1} transparent opacity={0.32} depthWrite={false} toneMapped={false} dashed dashSize={0.5} gapSize={0.35} />
        </group>
      ))}
    </group>
  );
}

function MemberDust({ clans, region }: { clans: GalaxyClan[]; region: string }) {
  const geometry = useMemo(() => {
    const count = clans.length * 5;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    clans.forEach((c, ci) => {
      const base = new THREE.Color(c.color || '#e8b56a');
      for (let k = 0; k < 5; k++) {
        const idx = (ci * 5 + k) * 3;
        const a = ((c.id * 13 + k * 47) % 360) * (Math.PI / 180);
        const r = 0.55 + ((c.id + k * 7) % 9) * 0.08;
        pos[idx] = c.x + Math.cos(a) * r;
        pos[idx + 1] = c.y + Math.sin(a * 1.7) * 0.28;
        pos[idx + 2] = c.z + Math.sin(a) * r;
        const shade = 0.65 + ((k * 11 + c.id) % 7) * 0.05;
        col[idx] = base.r * shade;
        col[idx + 1] = base.g * shade;
        col[idx + 2] = base.b * shade;
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }, [clans]);

  return (
    <points geometry={geometry} frustumCulled={false}>
      <pointsMaterial vertexColors size={0.14} sizeAttenuation transparent opacity={region === 'all' ? 0.85 : 0.35} toneMapped={false} />
    </points>
  );
}

function KinshipLinks({ clans, links, activeIds, selectedId }: { clans: GalaxyClan[]; links: { clan_a: number; clan_b: number; shared_members: number }[]; activeIds: Set<number>; selectedId: number | null }) {
  const byId = useMemo(() => new Map(clans.map((c) => [c.id, c])), [clans]);
  return (
    <group>
      {links.map((l) => {
        const a = byId.get(l.clan_a);
        const b = byId.get(l.clan_b);
        if (!a || !b) return null;
        const involved = selectedId === a.id || selectedId === b.id;
        const active = activeIds.has(a.id) && activeIds.has(b.id);
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2 + 1.6;
        const mz = (a.z + b.z) / 2;
        return (
          <Line
            key={`${l.clan_a}-${l.clan_b}`}
            points={[
              [a.x, a.y, a.z],
              [mx, my, mz],
              [b.x, b.y, b.z],
            ]}
            color={involved ? '#f8dba6' : '#b39bfa'}
            lineWidth={involved ? 2.4 : 0.9}
            transparent
            opacity={involved ? 0.85 : active ? 0.16 : 0.035}
            depthWrite={false}
            toneMapped={false}
          />
        );
      })}
    </group>
  );
}

function Planets({ planets, onHover, onSelect }: { planets: { x: number; y: number; z: number; id: number; clan_id: number; name: string }[]; onHover: (p: any) => void; onSelect: (p: any) => void }) {
  const geo = useMemo(() => {
    const pos = new Float32Array(planets.length * 3);
    const col = new Float32Array(planets.length * 3);
    const palette = ['#f8dba6', '#5eead4', '#fb8fb4', '#b39bfa', '#7cc4ff', '#f6c177', '#ffffff'];
    planets.forEach((p, i) => {
      pos[i * 3] = p.x;
      pos[i * 3 + 1] = p.y;
      pos[i * 3 + 2] = p.z;
      const c = new THREE.Color(palette[p.id % palette.length]);
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }, [planets]);
  return (
    <points geometry={geo} frustumCulled={false} onPointerMove={(e) => { e.stopPropagation(); const p = e.index !== undefined ? planets[e.index] : undefined; if (p) onHover(p); }} onPointerOut={() => onHover(null)} onClick={(e) => { e.stopPropagation(); const p = e.index !== undefined ? planets[e.index] : undefined; if (p) onSelect(p); }}>
      <pointsMaterial vertexColors size={0.3} sizeAttenuation transparent opacity={0.95} toneMapped={false} />
    </points>
  );
}

function ClanStar({
  clan,
  active,
  selected,
  hovered,
  onHover,
  onSelect,
}: {
  clan: GalaxyClan;
  active: boolean;
  selected: boolean;
  hovered: boolean;
  onHover: (id: number | null) => void;
  onSelect: (id: number) => void;
}) {
  const radius = 0.2 + Math.min(0.28, clan.member_count / 130);
  const base = clan.color || '#e8b56a';
  const scale = selected ? 1.45 : hovered ? 1.25 : 1;
  return (
    <group position={[clan.x, clan.y, clan.z]} scale={scale} onPointerOver={(e) => { e.stopPropagation(); onHover(clan.id); }} onPointerOut={() => onHover(null)} onClick={(e) => { e.stopPropagation(); onSelect(clan.id); }}>
      <mesh>
        <icosahedronGeometry args={[radius, 2]} />
        <meshStandardMaterial
          color={clan.color}
          emissive={base}
          emissiveIntensity={selected ? 1.6 : hovered ? 1.1 : 0.75}
          roughness={0.35}
          metalness={0.15}
          transparent
          opacity={active ? 1 : 0.26}
          toneMapped={false}
        />
      </mesh>
      <Glow scale={selected ? 5.2 : hovered ? 4.4 : 3.1} color={base} opacity={active ? (selected ? 0.95 : 0.5) : 0.12} />
      {selected && (
        <Billboard>
          <mesh>
            <ringGeometry args={[radius + 0.4, radius + 0.5, 48]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={0.9} side={THREE.DoubleSide} toneMapped={false} />
          </mesh>
        </Billboard>
      )}
    </group>
  );
}

/** Projects clan stars to pixel positions and writes transforms directly to DOM labels. */
function GalaxyProjector({
  clans,
  els,
  hoveredId,
  selectedId,
  activeIds,
  showLabels = false,
}: {
  clans: GalaxyClan[];
  els: RefObject<Map<number, HTMLButtonElement>>;
  hoveredId: number | null;
  selectedId: number | null;
  activeIds: Set<number>;
  showLabels?: boolean;
}) {
  const { camera, size } = useThree();
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(() => {
    camera.updateMatrixWorld();
    for (const c of clans) {
      const el = els.current.get(c.id);
      if (!el) continue;
      const show = showLabels || c.id === hoveredId || c.id === selectedId;
      v.set(c.x, c.y + 0.78, c.z).project(camera);
      if (!show || v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.02 || Math.abs(v.y) > 1.02) {
        el.style.visibility = 'hidden';
        continue;
      }
      const x = (v.x * 0.5 + 0.5) * size.width;
      const y = (-v.y * 0.5 + 0.5) * size.height;
      el.style.visibility = 'visible';
      el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
      el.style.zIndex = String(c.id === selectedId ? 40 : 35);
    }
  });
  return null;
}

function GalaxyCamera({
  clans,
  focusId,
  focusTick,
  resetTick,
  controlsRef,
}: {
  clans: GalaxyClan[];
  focusId: number | null;
  focusTick: number;
  resetTick: number;
  controlsRef: RefObject<OrbitControlsImpl | null>;
}) {
  const { camera } = useThree();
  const goalTarget = useRef(new THREE.Vector3(0, 0, 0));
  const goalPos = useRef(new THREE.Vector3(0, 26, 46));
  const active = useRef(false);

  useEffect(() => {
    if (!focusId || !focusTick) return;
    const c = clans.find((x) => x.id === focusId);
    if (!c) return;
    const p = new THREE.Vector3(c.x, c.y, c.z);
    goalTarget.current.copy(p);
    goalPos.current.copy(p).add(new THREE.Vector3(0, 6, 13));
    active.current = true;
  }, [focusId, focusTick, clans]);

  useEffect(() => {
    if (!resetTick) return;
    goalTarget.current.set(0, 0, 0);
    goalPos.current.set(0, 26, 46);
    active.current = true;
  }, [resetTick]);

  useFrame((_, dt) => {
    if (!active.current || !controlsRef.current) return;
    const k = 1 - Math.exp(-Math.min(dt, 0.25) * 6);
    camera.position.lerp(goalPos.current, k);
    controlsRef.current.target.lerp(goalTarget.current, k);
    controlsRef.current.update();
    if (camera.position.distanceTo(goalPos.current) < 0.08 && controlsRef.current.target.distanceTo(goalTarget.current) < 0.08) {
      active.current = false;
    }
  });
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Page                                                                       */
/* -------------------------------------------------------------------------- */

export function GalaxyPage() {
  const [data, setData] = useState<GalaxyResponse | null>(null);
  const [error, setError] = useState('');
  const [hovered, setHovered] = useState<number | null>(null);
  const { user } = useAuth();
  const [selected, setSelected] = useState<number | null>(null);
  const [ethnicities, setEthnicities] = useState<{ id: number; name: string; color: string; clan_count: number }[]>([]);
  const [ethId, setEthId] = useState<'all' | number>('all');
  const [query, setQuery] = useState('');
  const [focusId, setFocusId] = useState<number | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const [resetTick, setResetTick] = useState(0);
  const [showLabels, setShowLabels] = useState(false);
  const [planetInfo, setPlanetInfo] = useState<{ id: number; clan_id: number; name: string } | null>(null);
  const [editMemberId, setEditMemberId] = useState<number | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editDesc, setEditDesc] = useState('');
  const [editErr, setEditErr] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const els = useRef(new Map<number, HTMLButtonElement>());
  const controlsRef = useRef<OrbitControlsImpl | null>(null);

  useEffect(() => {
    let alive = true;
    api<GalaxyResponse>(`/api/galaxy${ethId === 'all' ? '' : `?ethnicity_id=${ethId}`}`, { auth: false })
      .then((r) => alive && setData(r))
      .catch((e) => alive && setError(e.message || 'خطا در دریافت کهکشان طوایف'));
    return () => {
      alive = false;
    };
  }, [ethId]);

  useEffect(() => {
    api<{ items: { id: number; name: string; color: string; clan_count: number }[] }>('/api/ethnicities', { auth: false })
      .then((r) => setEthnicities(r.items))
      .catch(() => undefined);
  }, []);

  const clans = data?.clans || [];
  const q = query.trim();
  const matched = useMemo(
    () => new Set(clans.filter((c) => !q || `${c.name} ${c.surname} ${c.village}`.includes(q)).map((c) => c.id)),
    [clans, q],
  );
  const selectedClan = clans.find((c) => c.id === selected) || null;

  const focusClan = useCallback((id: number) => {
    setSelected(id);
    setFocusId(id);
    setFocusTick((t) => t + 1);
  }, []);

  const jumpToMatch = () => {
    const first = clans.find((c) => matched.has(c.id));
    if (first) focusClan(first.id);
  };

  return (
    <div className="pf-page pf-galaxy-page">
      <a className="pf-back-link" href="#/">
        <ArrowLeft size={15} /> بازگشت به صفحه‌ی اصلی
      </a>

      <div className="pf-galaxy-head">
        <div>
          <span className="pf-kicker">
            <Orbit size={15} /> کهکشان اصلی طوایف بندپی
          </span>
          <h1>همه‌ی طوایف، در یک کهکشان قابل پیمایش</h1>
          <p>
            هر ستاره یک طایفه است. بچرخانید، زوم کنید، جستجو کنید و با کلیک روی هر ستاره وارد شجرهنامه‌ی آن طایفه شوید.
          </p>
        </div>
        {data && (
          <div className="pf-galaxy-stats">
            <div>
              <b>{fa(data.stats.clans)}</b>
              <span>طایفه</span>
            </div>
            <div>
              <b>{fa(data.stats.east)} / {fa(data.stats.west)}</b>
              <span>طایفه</span>
            </div>
            <div>
              <b>{fa(data.stats.public_members)}</b>
              <span>عضو عمومی</span>
            </div>
          </div>
        )}
      </div>

      {error ? (
        <ErrorBox message={error} />
      ) : !data ? (
        <Spinner label="در حال ساخت کهکشان طوایف…" />
      ) : (
        <div className="pf-galaxy">
          <div className="pf-galaxy-canvas">
            <Canvas camera={{ position: [0, 26, 46], fov: 50, near: 0.1, far: 300 }} dpr={[1, 2]}>
              <color attach="background" args={['#050914']} />
              <fog attach="fog" args={['#050914', 70, 170]} />
              <ambientLight intensity={0.75} />
              <pointLight position={[0, 6, 10]} intensity={90} distance={80} color="#ffd9a0" />
              <Stars radius={110} depth={60} count={2400} factor={3.4} saturation={0.2} fade speed={0.3} />
              <ArmCurves />
              <KinshipLinks clans={clans} links={data.links || []} activeIds={matched} selectedId={selected} />
              <MemberDust clans={clans} region="all" />
              <Planets planets={data.planets || []} onHover={(p) => setPlanetInfo(p)} onSelect={(p) => { setPlanetInfo(p); setSelected(p.clan_id); }} />
              <GalaxyCore />
              {clans.map((c) => (
                <ClanStar
                  key={c.id}
                  clan={c}
                  active={matched.has(c.id)}
                  selected={selected === c.id}
                  hovered={hovered === c.id}
                  onHover={setHovered}
                  onSelect={focusClan}
                />
              ))}
              <GalaxyProjector clans={clans} els={els} hoveredId={hovered} selectedId={selected} activeIds={matched} showLabels={showLabels} />
              <GalaxyCamera clans={clans} focusId={focusId} focusTick={focusTick} resetTick={resetTick} controlsRef={controlsRef} />
              <OrbitControls
                ref={controlsRef}
                enableDamping
                dampingFactor={0.08}
                minDistance={4}
                maxDistance={120}
                maxPolarAngle={Math.PI * 0.86}
                makeDefault
              />
            </Canvas>
          </div>

          <div className="pf-galaxy-labels">
            {clans.map((c) => (
              <button
                key={c.id}
                type="button"
                ref={(el) => {
                  if (el) els.current.set(c.id, el);
                  else els.current.delete(c.id);
                }}
                className={`pf-galaxy-label ${!matched.has(c.id) ? 'is-dim' : ''} ${selected === c.id ? 'is-selected' : ''} ${hovered === c.id ? 'is-hovered' : ''}`}
                style={{ visibility: 'hidden', ['--star-color' as string]: (c.color || '#e8b56a') }}
                onPointerEnter={() => setHovered(c.id)}
                onPointerLeave={() => setHovered(null)}
                onFocus={() => setHovered(c.id)}
                onBlur={() => setHovered(null)}
                onClick={() => focusClan(c.id)}
                aria-label={`${c.name}، ${c.village}`}
              >
                <span className="pgl-dot" aria-hidden="true" />
                <span className="pgl-name">{c.name}</span>
                <span className="pf-galaxy-tip" role="tooltip">
                  <span className="pgl-tip-head">
                    <b>{c.name}</b>
                    
                  </span>
                  <span className="pgl-tip-row">
                    <MapPin size={12} /> {c.village}
                  </span>
                  <span className="pgl-tip-row">
                    <Users size={12} /> {fa(c.member_count)} عضو عمومی
                  </span>
                  {c.elder_name && <span className="pgl-tip-row">بزرگ خاندان: {c.elder_name}</span>}
                  <span className="pgl-tip-desc">{c.description || 'اطلاعات این طایفه در حال تکمیل است.'}</span>
                  <span className="pgl-tip-hint">کلیک: قاب واطلاعات کامل طایفه</span>
                </span>
              </button>
            ))}
          </div>

          <div className="pf-galaxy-toolbar">
            <div className="pf-galaxy-search">
              <Search size={16} aria-hidden="true" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && jumpToMatch()}
                placeholder="جستجو: نام طایفه، روستا یا نام خانوادگی…"
                aria-label="جستجو در کهکشان طوایف"
              />
              {query && (
                <button type="button" className="pf-btn gold sm" onClick={jumpToMatch}>
                  رفتن به ستاره
                </button>
              )}
            </div>
            <select className="pf-select" value={String(ethId)} onChange={(e) => { setEthId(e.target.value === 'all' ? 'all' : Number(e.target.value)); setSelected(null); }} aria-label="انتخاب قومیت">
              <option value="all">همه‌ی قومیت‌ها</option>
              {ethnicities.map((e) => (
                <option key={e.id} value={e.id}>{e.name} ({e.clan_count} طایفه)</option>
              ))}
            </select>
            {user?.is_super && (
              <button type="button" className="pf-btn ghost sm" onClick={async () => {
                const name = window.prompt('نام قومیت جدید:');
                if (!name) return;
                try { const r = await api<{ ethnicity: { id: number } }>('/api/ethnicities', { method: 'POST', body: { name } }); const list = await api<{ items: any[] }>('/api/ethnicities', { auth: false }); setEthnicities(list.items); setEthId(r.ethnicity.id); } catch (err) { window.alert((err as Error).message); }
              }}>+ قومیت</button>
            )}
            <button type="button" className={`pf-btn sm ${showLabels ? 'gold' : 'ghost'}`} onClick={() => setShowLabels((v) => !v)}>{showLabels ? 'پنهان کردن نام طایفه‌ها' : 'نمایش نام طایفه‌ها'}</button>
            <button type="button" className="pf-btn ghost sm" onClick={() => { setSelected(null); setQuery(''); setEthId('all'); setResetTick((t) => t + 1); }}>
              <RotateCcw size={14} /> نمای کلی
            </button>
          </div>

          <div className="pf-galaxy-legend" aria-hidden="true">
            <span><Sparkles size={12} /> {fa(matched.size)} طایفه در فیلتر فعلی</span>
            <span><i className="is-link" /> خطوط: پیوند فامیلی طوایف</span>
          </div>

          <div className="pf-galaxy-hint" role="status">
            <Compass size={15} /> کشیدن = پیمایش · اسکرول = زوم · کلیک = بررسی طایفه · هاور = اطلاعات سریع
          </div>

          {planetInfo && (
            <div className="pf-galaxy-card">
              <span className="pf-kicker">سیاره‌ی عضو</span>
              <b>{planetInfo.name}</b>
              <small>
                {clans.find((c) => c.id === planetInfo.clan_id)?.name || 'طایفه'} · بزرگ خاندان: {clans.find((c) => c.id === planetInfo.clan_id)?.elder_name || 'ثبت نشده'}
              </small>
              <div className="pf-row gap-sm" style={{ marginTop: 6 }}>
                <button type="button" className="pf-btn gold sm" onClick={() => focusClan(planetInfo.clan_id)}>مشاهده‌ی طایفه</button>
                {user && user.is_super && (
                  <button type="button" className="pf-btn ghost sm" onClick={() => setEditMemberId(planetInfo.id)}>ویرایش کارت</button>
                )}
                <button type="button" className="pf-btn ghost sm" onClick={() => setPlanetInfo(null)}>بستن</button>
              </div>
            </div>
          )}

          {selectedClan && (
            <aside className="pf-galaxy-panel" aria-label="اطلاعات طایفه‌ی انتخاب‌شده">
              <button type="button" className="pf-icon-btn" aria-label="بستن" onClick={() => setSelected(null)}>
                <X size={16} />
              </button>
              <span className="pf-kicker">
                <Orbit size={13} /> ستاره‌ی انتخاب‌شده
              </span>
              <h2>{selectedClan.name}</h2>
              <div className="pf-row gap-sm">
                
                {selectedClan.verified && <Badge tone="green">تأییدشده</Badge>}
              </div>
              <p className="pf-galaxy-panel-desc">{selectedClan.description || 'اطلاعات بیشتری برای این طایفه ثبت نشده است.'}</p>
              <div className="pf-galaxy-panel-meta">
                <span><MapPin size={14} /> {selectedClan.village}</span>
                <span><Users size={14} /> {fa(selectedClan.member_count)} عضو عمومی</span>
                <span><Sparkles size={14} /> {fa(selectedClan.total_members)} عضو ثبت‌شده</span>
              </div>
              {selectedClan.elder_name && <span className="pf-muted">بزرگ خاندان: {selectedClan.elder_name}</span>}
              <button type="button" className="pf-btn gold full" onClick={() => navigate(`/clan/${selectedClan.id}`)}>
                کهکشان طایفه <ArrowRight size={15} />
              </button>
              <button type="button" className="pf-btn ghost full" onClick={() => navigate(`/tribe/${selectedClan.id}`)}>
                صفحه‌ی جامع طایفه
              </button>
              {user && Boolean(user.is_top) && (
                <button type="button" className="pf-btn ghost full" onClick={() => { setEditDesc(selectedClan.description || ''); setEditErr(''); setEditOpen(true); }}>
                  ویرایش سریع طایفه
                </button>
              )}
            </aside>
          )}
        </div>
      )}
      {editMemberId && <MemberEditModal memberId={editMemberId} onClose={() => setEditMemberId(null)} onChanged={() => setResetTick((t) => t + 1)} />}
      {editOpen && selectedClan && (
        <div className="pf-modal-backdrop" onMouseDown={() => setEditOpen(false)} role="presentation">
          <div className="pf-modal" role="dialog" aria-modal="true" aria-label="ویرایش سریع طایفه" onMouseDown={(e) => e.stopPropagation()} dir="rtl">
            <div className="pf-modal-head">
              <div><h3>ویرایش سریع {selectedClan.name}</h3><p>تغییرات بلافاصله در کهکشان و صفحه‌ی طایفه اعمال می‌شود.</p></div>
              <button type="button" className="pf-icon-btn" onClick={() => setEditOpen(false)} aria-label="بستن">✕</button>
            </div>
            <div className="pf-modal-body pf-form">
              <label className="pf-field"><span className="pf-field-label">توضیح طایفه</span><textarea rows={5} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} /></label>
              {editErr && <div className="pf-error">{editErr}</div>}
              <div className="pf-modal-foot" style={{ padding: '10px 0 0', background: 'transparent' }}>
                <button type="button" className="pf-btn ghost" onClick={() => setEditOpen(false)}>انصراف</button>
                <button type="button" className="pf-btn gold" disabled={editSaving} onClick={async () => {
                  setEditSaving(true); setEditErr('');
                  try {
                    await api(`/api/clans/${selectedClan.id}/details`, { method: 'PATCH', body: { description: editDesc } });
                    setData((d) => d ? { ...d, clans: d.clans.map((c) => c.id === selectedClan.id ? { ...c, description: editDesc } : c) } : d);
                    setEditOpen(false);
                  } catch (e) { setEditErr((e as Error).message); } finally { setEditSaving(false); }
                }}>{editSaving ? 'در حال ذخیره…' : 'ذخیره'}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
