import type { CSSProperties } from 'react';
import { Crown } from 'lucide-react';

const AVATAR_PALETTES = [
  { bg: '#e0f2fe', text: '#0369a1' }, // sky
  { bg: '#f3e8ff', text: '#7e22ce' }, // purple
  { bg: '#ffe4e6', text: '#be123c' }, // rose
  { bg: '#fef3c7', text: '#b45309' }, // amber
  { bg: '#d1fae5', text: '#047857' }, // emerald
  { bg: '#e0e7ff', text: '#4338ca' }, // indigo
  { bg: '#ccfbf1', text: '#0f766e' }, // teal
  { bg: '#fae8ff', text: '#a21caf' }, // fuchsia
];

function getPalette(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash << 5) - hash + name.charCodeAt(i);
    hash |= 0;
  }
  return AVATAR_PALETTES[Math.abs(hash) % AVATAR_PALETTES.length];
}

export function Avatar({
  name,
  photo,
  size = 32,
  isOrganiser = false,
  style,
}: {
  name: string;
  photo?: string | null;
  size?: number;
  isOrganiser?: boolean;
  style?: CSSProperties;
}) {
  const isOrg = isOrganiser || /organiser|organizer/i.test(name.trim());
  const palette = isOrg ? { bg: '#fef3c7', text: '#b45309' } : getPalette(name || '?');
  const initial = isOrg ? null : ([...(name || '?').trim()][0] ?? '?').toUpperCase();

  if (photo) {
    return (
      <span
        className="avatar avatar-img"
        style={{
          width: size,
          height: size,
          minWidth: size,
          borderRadius: '50%',
          overflow: 'hidden',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          border: '1px solid var(--hairline)',
          backgroundColor: 'var(--surface-soft)',
          ...style,
        }}
        aria-hidden
      >
        <img
          src={photo}
          alt={name}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      </span>
    );
  }

  return (
    <span
      className="avatar"
      style={{
        width: size,
        height: size,
        minWidth: size,
        borderRadius: '50%',
        backgroundColor: palette.bg,
        color: palette.text,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: Math.round(size * 0.42),
        fontWeight: 600,
        userSelect: 'none',
        flexShrink: 0,
        ...style,
      }}
      aria-hidden
    >
      {isOrg ? <Crown size={Math.round(size * 0.52)} /> : initial}
    </span>
  );
}

export default Avatar;
