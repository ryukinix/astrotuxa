import React from 'react';
import { NEBULA_VALUE, STAR_VALUE } from '../../shared/engine.mjs';
import { getTileMeta } from '../game/catalog';

interface TileViewProps {
  value: number;
  isNew?: boolean;
  isMerged?: boolean;
}

/**
 * Clean sci-fi vector cosmic emblems rendered subtly behind the central tile number
 * so every tier (1..6, Star ★, Nebula ✦) has distinct astronomical identity without
 * sacrificing fast puzzle readability.
 */
function CelestialGlyph({ value }: { value: number }) {
  switch (value) {
    case 1:
      // Cosmic dust & orbital speck ring
      return (
        <svg className="tile-glyph" viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="24" r="15" fill="none" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 4" opacity="0.45" />
          <circle cx="13" cy="14" r="2.4" fill="currentColor" opacity="0.72" />
          <circle cx="35" cy="13" r="1.7" fill="currentColor" opacity="0.55" />
          <circle cx="34" cy="34" r="2.6" fill="currentColor" opacity="0.65" />
          <circle cx="15" cy="34" r="1.6" fill="currentColor" opacity="0.48" />
        </svg>
      );
    case 2:
      // Sweeping comet with dual plasma tail
      return (
        <svg className="tile-glyph" viewBox="0 0 48 48" aria-hidden="true">
          <path d="M9 39 L29 19" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" opacity="0.34" />
          <path d="M13 40 L31 22" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.52" />
          <path d="M8 34 L25 17" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" opacity="0.28" />
          <circle cx="32" cy="16" r="5.5" fill="currentColor" opacity="0.55" />
          <circle cx="32" cy="16" r="9" fill="none" stroke="currentColor" strokeWidth="1.1" opacity="0.3" />
        </svg>
      );
    case 3:
      // Crescent moon with orbital arc & craters
      return (
        <svg className="tile-glyph" viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="24" r="17" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.22" />
          <path
            d="M30.5 11.5A13 13 0 1 0 35 33.5 10.5 10.5 0 1 1 30.5 11.5Z"
            fill="currentColor"
            opacity="0.44"
          />
          <circle cx="17" cy="21" r="2.1" fill="currentColor" opacity="0.25" />
          <circle cx="21" cy="30" r="1.5" fill="currentColor" opacity="0.22" />
        </svg>
      );
    case 4:
      // Rocky planet with atmospheric band & moonlet
      return (
        <svg className="tile-glyph" viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="24" r="13.5" fill="currentColor" opacity="0.3" />
          <path d="M12 21 Q24 17 36 21" fill="none" stroke="currentColor" strokeWidth="1.8" opacity="0.36" />
          <path d="M13 28 Q24 31 35 28" fill="none" stroke="currentColor" strokeWidth="1.4" opacity="0.28" />
          <circle cx="18" cy="19" r="2.4" fill="currentColor" opacity="0.32" />
          <circle cx="37" cy="11" r="2.2" fill="currentColor" opacity="0.55" />
        </svg>
      );
    case 5:
      // Ringed gas giant (Saturn-style tilted double ring)
      return (
        <svg className="tile-glyph" viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="24" r="10.5" fill="currentColor" opacity="0.34" />
          <ellipse
            cx="24"
            cy="24"
            rx="19.5"
            ry="5.6"
            transform="rotate(-22 24 24)"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            opacity="0.62"
          />
          <ellipse
            cx="24"
            cy="24"
            rx="16"
            ry="4.2"
            transform="rotate(-22 24 24)"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.1"
            opacity="0.38"
          />
        </svg>
      );
    case 6:
      // Red dwarf / protostar with solar corona & flares
      return (
        <svg className="tile-glyph tile-glyph-pulse" viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="24" r="12" fill="currentColor" opacity="0.34" />
          <circle
            cx="24"
            cy="24"
            r="16.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeDasharray="4 3"
            opacity="0.62"
          />
          <path
            d="M24 4 L24 9 M24 39 L24 44 M4 24 L9 24 M39 24 L44 24"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            opacity="0.55"
          />
        </svg>
      );
    case NEBULA_VALUE:
      // Wildcard Nebula spiral vortex
      return (
        <svg className="tile-glyph tile-glyph-nebula" viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="24" r="15" fill="none" stroke="currentColor" strokeWidth="1.4" strokeDasharray="6 4" opacity="0.6" />
          <path
            d="M24 9 C33 9 39 16 37 25 C35 32 28 36 21 35 C15 34 12 28 14 22"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            opacity="0.65"
          />
          <path
            d="M24 39 C15 39 9 32 11 23 C13 16 20 12 27 13 C33 14 36 20 34 26"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            opacity="0.45"
          />
        </svg>
      );
    default:
      // Radiant Star (★)
      return (
        <svg className="tile-glyph tile-glyph-star" viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="24" r="14" fill="currentColor" opacity="0.22" />
          <path
            d="M24 4 L28 19 L43 24 L28 29 L24 44 L20 29 L5 24 L20 19 Z"
            fill="currentColor"
            opacity="0.48"
          />
          <path
            d="M11 11 L19 19 M37 11 L29 19 M11 37 L19 29 M37 37 L29 29"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity="0.5"
          />
        </svg>
      );
  }
}

export const TileView: React.FC<TileViewProps> = ({ value, isNew, isMerged }) => {
  const meta = getTileMeta(value);
  const isStar = value === STAR_VALUE;
  const isNebula = value === NEBULA_VALUE;
  const classes = [
    'tile',
    isNebula ? 'tile-nebula' : `tile-v${Math.min(value, STAR_VALUE)}`,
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
