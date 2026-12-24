import { useId, useMemo } from 'react';
import type { Person } from '../types';

interface PortraitProps {
  person: Person;
  className?: string;
}

const BGS: [string, string][] = [
  ['#f7d9b4', '#e9a96e'],
  ['#bfe6e0', '#6fc0b8'],
  ['#f8c9da', '#e28fb1'],
  ['#dcd3f8', '#a998ea'],
  ['#fbe4a6', '#edbd5e'],
  ['#c9dff8', '#8cb2ea'],
  ['#f6cbbb', '#e2937b'],
  ['#d8ebc9', '#9ecb8b'],
  ['#f3d5e6', '#c58ec2'],
  ['#c7e3f0', '#79b4cf'],
];
const SKINS = ['#f4cba8', '#eab890', '#dda57c', '#cf946a', '#f0c09c'];
const HAIRS = ['#2a1c17', '#3b281d', '#1e1918', '#4a3222', '#5b4030'];
const CLOTHES: [string, string][] = [
  ['#24406a', '#152b4a'],
  ['#7c2f3d', '#551d28'],
  ['#2e5f52', '#1d4037'],
  ['#5a3b7c', '#3c2659'],
  ['#8a5a2b', '#5d3c1a'],
  ['#2b4d6e', '#1b3450'],
  ['#3f4a63', '#283145'],
];
const SCARVES = ['#e8d5b5', '#c56b7c', '#6fa8a0', '#8d7bbd', '#d9a05b', '#7f9cc4', '#d78fa8'];

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic vector portrait. When the person has a photo (URL / data URL)
 * it is used instead, so the sample family works fully offline while users can
 * upload real photos.
 */
export function Portrait({ person, className }: PortraitProps) {
  const rawId = useId();
  const gid = `pt${rawId.replace(/[^a-zA-Z0-9]/g, '')}`;
  const h = useMemo(() => hash(person.id + person.name), [person.id, person.name]);

  if (person.photo) {
    return (
      <span className={`portrait ${className ?? ''}`}>
        <img src={person.photo} alt={person.name} draggable={false} />
      </span>
    );
  }

  const bg = BGS[h % BGS.length];
  const skin = SKINS[(h >>> 3) % SKINS.length];
  const isFemale = person.gender === 'female';
  const birthYear = person.birth ? Number(person.birth.slice(0, 4)) : 1980;
  const elderly = birthYear < 1966;
  const hair = elderly ? (h % 2 === 0 ? '#b8b3ad' : '#8f8a86') : HAIRS[(h >>> 5) % HAIRS.length];
  const cloth = CLOTHES[(h >>> 7) % CLOTHES.length];
  const scarf = SCARVES[(h >>> 9) % SCARVES.length];
  const hasScarf = isFemale && (elderly || h % 5 === 0);
  const hasGlasses = h % 4 === 0;
  const hasBeard = !isFemale && h % 3 === 0;
  const skinShade = '#00000018';

  return (
    <span className={`portrait ${className ?? ''}`}>
      <svg viewBox="0 0 100 100" role="img" aria-label={person.name} preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={bg[0]} />
            <stop offset="1" stopColor={bg[1]} />
          </linearGradient>
        </defs>
        <rect width="100" height="100" fill={`url(#${gid})`} />
        <circle cx="50" cy="42" r="38" fill="#ffffff" opacity="0.14" />
        <circle cx="18" cy="20" r="9" fill="#ffffff" opacity="0.1" />
        <circle cx="86" cy="78" r="14" fill="#000000" opacity="0.06" />

        {/* long hair behind the head */}
        {isFemale && !hasScarf && (
          <path
            d="M27 46 C25 26 36 15 50 15 C64 15 75 26 73 46 C76 60 75 73 70 84 C66 75 66 62 66 52 L34 52 C34 62 34 75 30 84 C25 73 24 60 27 46 Z"
            fill={hair}
          />
        )}

        {/* shoulders / clothing */}
        <path d="M10 102 C12 80 29 71 50 71 C71 71 88 80 90 102 Z" fill={cloth[0]} />
        <path d="M10 102 C12 86 22 78 34 74 L40 86 L50 79 L60 86 L66 74 C78 78 88 86 90 102 Z" fill={cloth[1]} opacity="0.55" />
        <path d="M42 73 L50 83 L58 73 C55 72 45 72 42 73 Z" fill="#ffffff" opacity="0.28" />

        {/* neck */}
        <path d="M42.5 58 H57.5 V68 C57.5 73 42.5 73 42.5 68 Z" fill={skin} />
        <path d="M42.5 62 C46 67 54 67 57.5 62 V68 C57.5 73 42.5 73 42.5 68 Z" fill={skinShade} />

        {/* scarf drape */}
        {hasScarf && (
          <path d="M30 74 C36 82 64 82 70 74 L77 100 L23 100 Z" fill={scarf} />
        )}

        {/* ears */}
        <circle cx="33.2" cy="46" r="3.6" fill={skin} />
        <circle cx="66.8" cy="46" r="3.6" fill={skin} />
        {isFemale && !hasScarf && (
          <>
            <circle cx="33" cy="50" r="1.25" fill="#f4c542" />
            <circle cx="67" cy="50" r="1.25" fill="#f4c542" />
          </>
        )}

        {/* head */}
        <ellipse cx="50" cy="44" rx="16.6" ry="19.6" fill={skin} />

        {/* hair / scarf on top */}
        {hasScarf ? (
          <>
            <path
              d="M29 46 C26 23 39 14 50 14 C62 14 74 23 71 46 C70 53 69 58 66 62 C66 52 65 42 62 34 C57 27 43 27 38 34 C35 42 34 52 34 62 C31 58 30 53 29 46 Z"
              fill={scarf}
            />
            <path d="M34 62 C34 70 38 77 44 81 M66 62 C66 70 62 77 56 81" stroke="#00000022" strokeWidth="1.2" fill="none" strokeLinecap="round" />
          </>
        ) : (
          <path
            d={
              isFemale
                ? 'M32 43 C30 25 41 17 50 17 C61 17 70 25 67 43 C63 32 57 28 50 28 C42 28 36 33 32 43 Z'
                : 'M33 41 C32 26 42 19 50 19 C60 19 68 27 67 42 C63 33 56 30 50 30 C43 30 37 33 33 41 Z'
            }
            fill={hair}
          />
        )}

        {/* beard */}
        {hasBeard && (
          <path
            d="M34.5 47 C35 62 41 69 50 69 C59 69 65 62 65.5 47 C62 57 57 60.5 50 60.5 C43 60.5 38 57 34.5 47 Z"
            fill={hair}
          />
        )}

        {/* eyebrows */}
        <path d="M39.6 39.6 Q43.5 37.4 47.2 39.4" stroke={elderly ? '#7d7671' : hair} strokeWidth="1.5" fill="none" strokeLinecap="round" />
        <path d="M52.8 39.4 Q56.5 37.4 60.4 39.6" stroke={elderly ? '#7d7671' : hair} strokeWidth="1.5" fill="none" strokeLinecap="round" />

        {/* eyes */}
        <circle cx="43.5" cy="45" r="1.9" fill="#2a1b15" />
        <circle cx="56.5" cy="45" r="1.9" fill="#2a1b15" />
        <circle cx="44.1" cy="44.4" r="0.6" fill="#ffffff" />
        <circle cx="57.1" cy="44.4" r="0.6" fill="#ffffff" />

        {/* glasses */}
        {hasGlasses && (
          <g stroke="#2c2c38" strokeWidth="1.15" fill="#ffffff" fillOpacity="0.12">
            <circle cx="43.5" cy="45.2" r="5.3" />
            <circle cx="56.5" cy="45.2" r="5.3" />
            <path d="M48.8 45 H51.2 M38.2 44.5 L33.6 43.2 M61.8 44.5 L66.4 43.2" fill="none" strokeLinecap="round" />
          </g>
        )}

        {/* nose */}
        <path d="M50 46.5 Q48.6 51.4 50.7 52.4" stroke={skinShade} strokeWidth="1.4" fill="none" strokeLinecap="round" />

        {/* cheeks */}
        <ellipse cx="39.2" cy="52" rx="3.4" ry="2" fill="#e8837a" opacity="0.3" />
        <ellipse cx="60.8" cy="52" rx="3.4" ry="2" fill="#e8837a" opacity="0.3" />

        {/* smile */}
        <path d="M45.2 55.8 Q50 59.6 54.8 55.8" stroke="#9c4a44" strokeWidth="1.55" fill="none" strokeLinecap="round" />

        {/* age lines */}
        {elderly && (
          <g stroke="#00000026" strokeWidth="0.9" fill="none" strokeLinecap="round">
            <path d="M38 36.2 Q42 34.6 46 36.2" />
            <path d="M54 36.2 Q58 34.6 62 36.2" />
            <path d="M43.5 53.6 Q44.2 55 43.4 56.4 M56.5 53.6 Q55.8 55 56.6 56.4" />
          </g>
        )}
      </svg>
    </span>
  );
}
