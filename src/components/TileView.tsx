import React from 'react';
import { STAR_VALUE } from '../../shared/engine.mjs';
import { getTileMeta } from '../game/catalog';

interface TileViewProps {
  value: number;
  isNew?: boolean;
  isMerged?: boolean;
}

function CelestialGlyph({ value }: { value: number }) {
  switch (value) {
    case 1:
      // Cosmic dust cluster
      return (
        <svg className="tile-glyph" viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="11" cy="12" r="2.2" fill="currentColor" opacity="0.7" />
          <circle cx="24" cy="10" r="1.5" fill="currentColor" opacity="0.5" />
          <circle cx="26" cy="24" r="2.4" fill="currentColor" opacity="0.6" />
          <circle cx="13" cy="25" r="1.4" fill="currentColor" opacity="0.45" />
        </svg>
      );
    case 2:
      // Comet with tail
      return (
        <svg className="tile-glyph" viewBox="0 0 36 36" aria-hidden="true">
          <path d="M8 28 L22 14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" opacity="0.45" />
          <path d="M12 28 L24 16" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.3" />
          <circle cx="24" cy="12" r="4" fill="currentColor" opacity="0.65" />
        </svg>
      );
    case 3:
      // Crescent moon
      return (
        <svg className="tile-glyph" viewBox="0 0 36 36" aria-hidden="true">
          <path
            d="M23 9.5A9.5 9.5 0 1 0 26.5 24 7.5 7.5 0 1 1 23 9.5Z"
            fill="currentColor"
            opacity="0.45"
          />
        </svg>
      );
    case 4:
      // Rocky planet with craters
      return (
        <svg className="tile-glyph" viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r="10.5" fill="currentColor" opacity="0.28" />
          <circle cx="14" cy="15" r="2.2" fill="currentColor" opacity="0.35" />
          <circle cx="22" cy="21" r="1.6" fill="currentColor" opacity="0.35" />
        </svg>
      );
    case 5:
      // Ringed gas giant
      return (
        <svg className="tile-glyph" viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r="7.5" fill="currentColor" opacity="0.35" />
          <ellipse
            cx="18"
            cy="18"
            rx="14.5"
            ry="4.2"
            transform="rotate(-22 18 18)"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            opacity="0.6"
          />
        </svg>
      );
    case 6:
      // Red giant with corona flares
      return (
        <svg className="tile-glyph" viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r="9.5" fill="currentColor" opacity="0.35" />
          <circle
            cx="18"
            cy="18"
            r="13"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="3 3"
            opacity="0.55"
          />
        </svg>
      );
    default:
      // Radiant star
      return (
        <svg className="tile-glyph tile-glyph-star" viewBox="0 0 36 36" aria-hidden="true">
          <path
            d="M18 3 L21.2 13.8 L32 17 L21.2 20.2 L18 31 L14.8 20.2 L4 17 L14.8 13.8 Z"
            fill="currentColor"
            opacity="0.42"
          />
        </svg>
      );
  }
}

export const TileView: React.FC<TileViewProps> = ({ value, isNew, isMerged }) => {
  const meta = getTileMeta(value);
  const isStar = value === STAR_VALUE;
  const classes = [
    'tile',
    `tile-v${Math.min(value, STAR_VALUE)}`,
    isStar ? 'tile-star' : '',
    isNew ? 'tile-new' : '',
    isMerged ? 'tile-merged' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} aria-label={`${meta.name} (${meta.label})`}>
      <CelestialGlyph value={value} />
      <span className="tile-label">{meta.label}</span>
    </div>
  );
};
