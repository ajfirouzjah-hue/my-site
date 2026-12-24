import { memo, useCallback, type MouseEvent } from 'react';
import { Briefcase, MapPin } from 'lucide-react';
import type { Person } from '../types';
import type { DirectRelation } from '../lib/genealogy';
import { lifeSpanShort, toPersianDigits } from '../lib/genealogy';
import { Portrait } from './Portrait';
import { cardEls } from '../scene/sceneBridge';
import { useFamilyStore } from '../store/useFamilyStore';

interface PersonCardProps {
  person: Person;
  gen: number;
  relation: DirectRelation;
  selected: boolean;
  matched: boolean;
  filterActive: boolean;
  hasSelection: boolean;
  /** minimal asteroid-mode label: only the name is visible, details appear on hover */
  asteroid?: boolean;
  onSelect: (id: string) => void;
}

const REL_BADGE: Record<Exclude<DirectRelation, 'self' | 'other'>, { male: string; female: string }> = {
  parent: { male: 'پدر', female: 'مادر' },
  child: { male: 'پسر', female: 'دختر' },
  spouse: { male: 'همسر', female: 'همسر' },
  sibling: { male: 'برادر', female: 'خواهر' },
};

/**
 * DOM card positioned in 3D by <CardProjector />.
 * Two display modes share the same selection/highlight logic:
 *  - cards: rich card with photo, dates, occupation, residence and note
 *  - asteroids: a tiny name-only label; hover/focus reveals the details popover
 */
export const PersonCard = memo(function PersonCard({
  person,
  gen,
  relation,
  selected,
  matched,
  filterActive,
  hasSelection,
  asteroid = false,
  onSelect,
}: PersonCardProps) {
  const setRef = useCallback(
    (el: HTMLDivElement | null) => {
      if (el) cardEls.set(person.id, el);
      else cardEls.delete(person.id);
    },
    [person.id],
  );
  const setHover = useFamilyStore((s) => s.setHover);
  const trunkId = useFamilyStore((s) => s.trunkId);
  const isTrunk = trunkId === person.id;

  const filteredOut = filterActive && !matched && !selected;
  const unrelated = hasSelection && !selected && relation === 'other';
  const badge =
    relation !== 'self' && relation !== 'other' && !filteredOut
      ? REL_BADGE[relation][person.gender === 'female' ? 'female' : 'male']
      : null;

  const stateClasses = [
    selected ? 'is-selected' : '',
    relation !== 'self' && relation !== 'other' ? `is-${relation}` : '',
    filteredOut ? 'is-dim' : '',
    unrelated && !filteredOut ? 'is-unrelated' : '',
    filterActive && matched && !selected ? 'is-match' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const handleClick = (e: MouseEvent) => {
    e.stopPropagation();
    onSelect(person.id);
  };

  if (asteroid) {
    return (
      <div
        className="card-slot"
        ref={setRef}
        data-card-id={person.id}
        data-mode="asteroid"
        style={{ transform: 'translate3d(-9999px,-9999px,0)' }}
      >
        <button
          type="button"
          className={`asteroid-label ${stateClasses}`}
          onClick={handleClick}
          onPointerEnter={() => setHover(person.id)}
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(person.id)}
          onBlur={() => setHover(null)}
          aria-pressed={selected}
          aria-label={`${person.name}؛ برای جزئیات بیشتر نگه دارید یا کلیک کنید`}
          dir="rtl"
        >
          <span className="al-dot" aria-hidden="true" />
          <span className="al-name">{person.name}</span>
          {isTrunk && <span className="al-rel al-rel-spouse">تنه</span>}
          {badge && <span className={`al-rel al-rel-${relation}`}>{badge}</span>}
          <span className="asteroid-tip" role="tooltip">
            <span className="at-head">
              <Portrait person={person} className="at-portrait" />
              <span className="at-title">
                <b>{person.name}</b>
                <small>{lifeSpanShort(person)}</small>
              </span>
            </span>
            <span className="at-row">
              <Briefcase size={12} aria-hidden="true" />
              <span>{person.occupation || '—'}</span>
            </span>
            <span className="at-row at-soft">
              <MapPin size={12} aria-hidden="true" />
              <span>{person.residence || '—'}</span>
            </span>
            {person.note && <span className="at-note">{person.note}</span>}
            <span className="at-hint">
              نسل {toPersianDigits(gen + 1)} · برای مشاهده‌ی کامل کلیک کنید
            </span>
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className="card-slot" ref={setRef} data-card-id={person.id} data-mode="card" style={{ transform: 'translate3d(-9999px,-9999px,0)' }}>
      <button
        type="button"
        className={`person-card ${stateClasses}`}
        onClick={handleClick}
        aria-pressed={selected}
        aria-label={`${person.name}، نسل ${toPersianDigits(gen + 1)}`}
        dir="rtl"
      >
        <span className="pc-glow" aria-hidden="true" />
        <span className="pc-gen">نسل {toPersianDigits(gen + 1)}</span>
        {badge && <span className={`pc-rel pc-rel-${relation}`}>{badge}</span>}
        <span className="pc-head">
          <Portrait person={person} className="pc-portrait" />
          <span className="pc-title">
            <span className="pc-name">{person.name}</span>
            {isTrunk && <span className="pc-rel pc-rel-spouse">تنه اصلی</span>}
            <span className="pc-life">{lifeSpanShort(person)}</span>
          </span>
        </span>
        <span className="pc-meta">
          <Briefcase size={11} strokeWidth={1.9} aria-hidden="true" />
          <span>{person.occupation || '—'}</span>
        </span>
        <span className="pc-meta pc-meta-soft">
          <MapPin size={11} strokeWidth={1.9} aria-hidden="true" />
          <span>{person.residence || '—'}</span>
        </span>
        <span className="pc-note">{person.note || 'یادداشتی ثبت نشده است.'}</span>
      </button>
    </div>
  );
});
