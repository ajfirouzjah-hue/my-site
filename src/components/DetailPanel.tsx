import { useMemo, useState, type ReactNode } from 'react';
import { Briefcase, Cake, Heart, MapPin, Pencil, Plus, StickyNote, Trash2, UserPlus, X } from 'lucide-react';
import { useFamilyStore } from '../store/useFamilyStore';
import {
  computeGenerations,
  formatGregorian,
  formatJalali,
  getChildren,
  getParents,
  getSiblings,
  getSpouses,
  indexPeople,
  lifeYears,
  relativesOf,
  relativesWithinDepth,
  describeRelation,
  toPersianDigits,
} from '../lib/genealogy';
import { Portrait } from './Portrait';
import type { Person } from '../types';

interface DetailPanelProps {
  notify: (message: string, kind?: 'info' | 'error') => void;
  /** platform clan explorer is read-only; editing happens in the admin panel */
  readOnly?: boolean;
  /** platform clan mode: open the quick-add-member modal linked to this person */
  onQuickAdd?: (personId: string, mode?: 'child' | 'parent') => void;
  onEditCard?: (personId: string) => void;
}

interface RelChipProps {
  person: Person;
  label: string;
  picked?: boolean;
  onToggle?: () => void;
  onClick: () => void;
  depth?: number;
}

function RelChip({ person, label, picked = false, onToggle, onClick, depth }: RelChipProps) {
  return (
    <div className="rel-item">
      {onToggle && (
        <input
          type="checkbox"
          className="rel-pick"
          checked={picked}
          onChange={onToggle}
          onClick={(e) => e.stopPropagation()}
          aria-label={`انتخاب ${person.name} برای بررسی نسبت‌ها`}
          title="انتخاب برای بررسی نسبت‌ها"
        />
      )}
      <button type="button" className={`rel-chip ${picked ? 'is-picked' : ''}`} onClick={onClick} title={`رفتن به ${person.name}`}>
        <Portrait person={person} className="rel-avatar" />
        <span className="rel-text">
          <span className="rel-name">{person.name}</span>
          <span className="rel-label">{label}{depth && depth > 3 ? ` · فاصله ${toPersianDigits(depth)}` : ''}</span>
        </span>
      </button>
    </div>
  );
}

function RelGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rel-group">
      <h4>{title}</h4>
      <div className="rel-list">{children}</div>
    </div>
  );
}

export function DetailPanel({ notify, readOnly = false, onQuickAdd, onEditCard }: DetailPanelProps) {
  const people = useFamilyStore((s) => s.people);
  const selectedId = useFamilyStore((s) => s.selectedId);
  const panelOpen = useFamilyStore((s) => s.panelOpen);
  const selectPerson = useFamilyStore((s) => s.selectPerson);
  const openEditor = useFamilyStore((s) => s.openEditor);
  const deletePerson = useFamilyStore((s) => s.deletePerson);

  const person = selectedId ? people.find((p) => p.id === selectedId) : undefined;
  const generations = useMemo(() => computeGenerations(people), [people]);

  const [relTab, setRelTab] = useState<'near' | 'far'>('near');
  const compareIds = useFamilyStore((s) => s.compareIds);
  const toggleCompare = useFamilyStore((s) => s.toggleCompare);
  const clearCompare = useFamilyStore((s) => s.clearCompare);
  const trunkId = useFamilyStore((s) => s.trunkId);
  const setTrunk = useFamilyStore((s) => s.setTrunk);
  const allRel = useMemo(() => (person ? relativesWithinDepth(people, person.id, 5) : []), [people, person]);

  const relations = useMemo(() => {
    if (!person) return null;
    const byId = indexPeople(people);
    const parents = getParents(people, person.id);
    const spouses = getSpouses(people, person.id);
    const children = getChildren(people, person.id);
    const siblings = getSiblings(people, person.id);
    const direct = new Set<string>([person.id, ...parents.map((p) => p.id), ...spouses.map((p) => p.id), ...children.map((p) => p.id), ...siblings.map((p) => p.id)]);
    const others = relativesOf(people, person.id).filter((r) => !direct.has(r.person.id) && byId.has(r.person.id));
    return { parents, spouses, children, siblings, others };
  }, [person, people]);

  if (!person || !relations) return null;

  const gen = generations[person.id] ?? 0;
  const living = !person.death;
  const birthJ = formatJalali(person.birth);
  const birthG = person.birth ? formatGregorian(person.birth) : '—';
  const deathJ = formatJalali(person.death);
  const deathG = person.death ? formatGregorian(person.death) : '';

  const remove = () => {
    if (window.confirm(`«${person.name}» از شجره‌نامه حذف شود؟ این کار قابل بازگشت نیست.`)) {
      deletePerson(person.id);
      notify(`${person.name} حذف شد.`);
    }
  };

  return (
    <aside className={`detail-panel ${panelOpen ? 'is-open' : ''}`} aria-label={`جزئیات ${person.name}`} aria-hidden={!panelOpen}>
      <div className="panel-handle" aria-hidden="true" />
      <div className="panel-scroll">
        <div className="panel-head">
          <Portrait person={person} className="panel-portrait" />
          <div className="panel-title">
            <span className="panel-kicker">نسل {toPersianDigits(gen + 1)} · {person.gender === 'female' ? 'بانو' : 'آقا'}</span>
            <h2>{person.name}</h2>
            <p>{person.occupation || 'بدون شغل ثبت‌شده'}</p>
          </div>
          <button type="button" className="icon-btn ghost panel-close" onClick={() => selectPerson(null)} aria-label="بستن جزئیات">
            <X size={18} />
          </button>
        </div>

        <div className="panel-badges">
          <span className="pill gold">{living ? 'در قید حیات' : 'آرام گرفته'}</span>
          {lifeYears(person) && <span className="pill">{lifeYears(person)}</span>}
          {person.residence && (
            <span className="pill soft">
              <MapPin size={12} /> {person.residence}
            </span>
          )}
        </div>

        {person.note && (
          <blockquote className="panel-note">
            <StickyNote size={15} aria-hidden="true" />
            <span>{person.note}</span>
          </blockquote>
        )}

        <div className="facts">
          <div className="fact">
            <span className="fact-ico birth">
              <Cake size={16} />
            </span>
            <div>
              <span className="fact-label">تولد</span>
              <span className="fact-value">{birthJ}</span>
              <span className="fact-sub">{birthG}</span>
            </div>
          </div>
          <div className="fact">
            <span className={`fact-ico ${living ? 'alive' : 'death'}`}>
              <Heart size={16} />
            </span>
            <div>
              <span className="fact-label">{living ? 'وضعیت' : 'فوت'}</span>
              <span className="fact-value">{living ? 'در قید حیات' : deathJ}</span>
              <span className="fact-sub">{living ? '—' : deathG}</span>
            </div>
          </div>
          <div className="fact">
            <span className="fact-ico work">
              <Briefcase size={16} />
            </span>
            <div>
              <span className="fact-label">شغل</span>
              <span className="fact-value">{person.occupation || '—'}</span>
            </div>
          </div>
          <div className="fact">
            <span className="fact-ico home">
              <MapPin size={16} />
            </span>
            <div>
              <span className="fact-label">محل زندگی</span>
              <span className="fact-value">{person.residence || '—'}</span>
            </div>
          </div>
        </div>

        <div className="panel-relations">
          <div className="panel-rel-tabs" role="tablist" aria-label="خویشاوندان بر اساس نسل">
            <button type="button" role="tab" aria-selected={relTab === 'near'} className={relTab === 'near' ? 'is-active' : ''} onClick={() => setRelTab('near')}>
              خویشاوندان تا ۳ نسل ({toPersianDigits(allRel.filter((r) => r.depth <= 3).length)})
            </button>
            <button type="button" role="tab" aria-selected={relTab === 'far'} className={relTab === 'far' ? 'is-active' : ''} onClick={() => setRelTab('far')}>
              نسل ۴ و ۵ ({toPersianDigits(allRel.filter((r) => r.depth > 3).length)})
            </button>
          </div>
          {(() => {
            const list = allRel.filter((r) => (relTab === 'near' ? r.depth <= 3 : r.depth > 3));
            const groups: { title: string; rows: typeof list }[] = [
              { title: 'والدین', rows: list.filter((r) => r.label === 'پدر' || r.label === 'مادر') },
              { title: 'همسر', rows: list.filter((r) => r.label === 'همسر') },
              { title: 'فرزندان', rows: list.filter((r) => r.label === 'پسر' || r.label === 'دختر') },
              { title: 'خواهر و برادر', rows: list.filter((r) => r.label === 'برادر' || r.label === 'خواهر') },
              { title: 'سایر خویشاوندان', rows: list.filter((r) => !['پدر', 'مادر', 'همسر', 'پسر', 'دختر', 'برادر', 'خواهر'].includes(r.label)) },
            ];
            if (list.length === 0) {
              return <p className="rel-empty">{relTab === 'near' ? 'هنوز پیوندی برای این فرد ثبت نشده است.' : 'خویشاوندی در نسل‌های ۴ و ۵ ثبت نشده است.'}</p>;
            }
            return groups.filter((g) => g.rows.length > 0).map((g) => (
              <RelGroup key={g.title} title={g.title}>
                {g.rows.map((r) => (
                  <RelChip key={r.person.id} person={r.person} label={r.label} depth={r.depth} onClick={() => selectPerson(r.person.id)} />
                ))}
              </RelGroup>
            ));
          })()}
        </div>

        {readOnly && (onQuickAdd || onEditCard) && (
          <div className="panel-actions">
            {onQuickAdd && (
              <>
                <button type="button" className="btn primary wide" onClick={() => onQuickAdd(person.id, 'child')}>
                  <UserPlus size={15} /> افزودن فرد به جلوتر (فرزند / نسل بعد)
                </button>
                <button type="button" className="btn glass wide" onClick={() => onQuickAdd(person.id, 'parent')}>
                  <Plus size={15} /> افزودن فرد به عقب‌تر (والد / نسل قبل)
                </button>
              </>
            )}
            {onEditCard && (
              <button type="button" className="btn glass wide" onClick={() => onEditCard(person.id)}>
                <Pencil size={15} /> ویرایش کارت
              </button>
            )}
            <p className="rel-empty" style={{ margin: 0 }}>
              عضو جدید بلافاصله ساخته می‌شود، در جستجو پیدا می‌شود و به همین فرد در کهکشان طایفه متصل می‌گردد.
            </p>
          </div>
        )}
        {!readOnly && (
        <div className="panel-actions">
          <button type="button" className="btn primary wide" onClick={() => openEditor({ mode: 'edit', id: person.id })}>
            <Pencil size={15} /> ویرایش کارت
          </button>
          <div className="panel-actions-row">
            <button type="button" className="btn glass" onClick={() => openEditor({ mode: 'child', relationTo: person.id })}>
              <UserPlus size={15} /> افزودن فرزند
            </button>
            <button type="button" className="btn glass" onClick={() => openEditor({ mode: 'spouse', relationTo: person.id })}>
              <Plus size={15} /> افزودن همسر
            </button>
          </div>
          <button type="button" className="btn danger-ghost wide" onClick={remove}>
            <Trash2 size={14} /> حذف این فرد
          </button>
        </div>
        )}
      </div>
    </aside>
  );
}
