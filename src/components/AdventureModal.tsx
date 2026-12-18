import React, { useEffect, useState } from 'react';
import {
  ADVENTURE_STAGES,
  getStageModifierTags,
  isStageUnlocked,
  type AdventureStage,
} from '../game/adventure';
import type { AdventureProgressMap } from '../game/storage';

interface AdventureModalProps {
  open: boolean;
  progress: AdventureProgressMap;
  activeStageId: string | null;
  onSelectStage: (stage: AdventureStage) => void;
  onClose: () => void;
}

interface NodeCoord {
  x: number;
  y: number;
}

// Winding cosmic S-curve across a 320x770 SVG viewport (15 celestial entities: Earth -> Antares)
const MAP_NODES: NodeCoord[] = [
  { x: 64, y: 54 },   // 0: Terra
  { x: 164, y: 74 },  // 1: Lua
  { x: 258, y: 112 }, // 2: Marte
  { x: 244, y: 184 }, // 3: Saturno
  { x: 132, y: 204 }, // 4: Júpiter
  { x: 64, y: 266 },  // 5: Nebulosa de Órion
  { x: 174, y: 304 }, // 6: Nebulosa do Caranguejo
  { x: 256, y: 358 }, // 7: Via Láctea
  { x: 158, y: 416 }, // 8: Andrômeda
  { x: 74, y: 468 },  // 9: Sagitário A*
  { x: 172, y: 516 }, // 10: Próxima Centauri
  { x: 256, y: 572 }, // 11: Sirius
  { x: 158, y: 626 }, // 12: Rigel
  { x: 72, y: 676 },  // 13: Betelgeuse
  { x: 178, y: 724 }, // 14: Antares
];

function renderCelestialBody(stageId: string, unlocked: boolean) {
  const dim = unlocked ? 1 : 0.45;

  switch (stageId) {
    case 'earth':
      return (
        <g opacity={dim}>
          <circle r="19" fill="url(#body-earth)" stroke="#67e8f9" strokeWidth="1.4" />
          <path
            d="M -9 -8 Q -3 -12 3 -6 Q 9 -2 5 6 Q -1 8 -6 3 Z"
            fill="#34d399"
            opacity="0.88"
          />
          <path
            d="M 5 -11 Q 12 -9 11 -2 Q 7 -1 4 -6 Z"
            fill="#22c55e"
            opacity="0.85"
          />
          <ellipse cx="-6" cy="-7" rx="6" ry="3" fill="#ffffff" opacity="0.28" transform="rotate(-28 -6 -7)" />
        </g>
      );
    case 'moon':
      return (
        <g opacity={dim}>
          <circle r="16" fill="url(#body-moon)" stroke="#cbd5e1" strokeWidth="1.2" />
          <circle cx="-5" cy="-4" r="3.2" fill="#64748b" opacity="0.55" />
          <circle cx="5" cy="4" r="4" fill="#64748b" opacity="0.48" />
          <circle cx="4" cy="-6" r="2" fill="#475569" opacity="0.5" />
        </g>
      );
    case 'mars':
      return (
        <g opacity={dim}>
          <circle r="17" fill="url(#body-mars)" stroke="#fb923c" strokeWidth="1.2" />
          <path d="M -11 3 Q 0 7 11 1" stroke="#7c2d12" strokeWidth="2.4" fill="none" opacity="0.55" />
          <ellipse cx="0" cy="-14" rx="5" ry="2.2" fill="#f8fafc" opacity="0.82" />
        </g>
      );
    case 'saturn':
      return (
        <g opacity={dim}>
          <ellipse
            rx="27"
            ry="8"
            fill="none"
            stroke="#fde68a"
            strokeWidth="3.2"
            opacity="0.72"
            transform="rotate(-18)"
          />
          <circle r="16" fill="url(#body-saturn)" stroke="#fcd34d" strokeWidth="1.1" />
          <path
            d="M -25 7 A 27 8 -18 0 0 25 -7"
            fill="none"
            stroke="#fbbf24"
            strokeWidth="3.2"
            opacity="0.92"
          />
        </g>
      );
    case 'jupiter':
      return (
        <g opacity={dim}>
          <circle r="19.5" fill="url(#body-jupiter)" stroke="#fdba74" strokeWidth="1.2" />
          <path d="M -17 -5 Q 0 -8 17 -5" stroke="#c2410c" strokeWidth="2.6" fill="none" opacity="0.55" />
          <path d="M -18 2 Q 0 5 18 2" stroke="#9a3412" strokeWidth="2.4" fill="none" opacity="0.5" />
          <ellipse cx="6" cy="5" rx="4.5" ry="2.8" fill="#dc2626" opacity="0.85" />
        </g>
      );
    case 'orion-nebula':
      return (
        <g opacity={dim}>
          <circle r="21" fill="url(#body-orion)" />
          <circle cx="-5" cy="-3" r="2.2" fill="#ffffff" />
          <circle cx="5" cy="4" r="1.8" fill="#7be8ff" />
          <circle cx="2" cy="-6" r="1.5" fill="#fde68a" />
        </g>
      );
    case 'crab-nebula':
      return (
        <g opacity={dim}>
          <circle r="20" fill="url(#body-crab)" />
          <path
            d="M -11 -6 Q 0 -13 11 -5 M -12 5 Q 0 13 10 6"
            stroke="#5eead4"
            strokeWidth="1.4"
            fill="none"
            opacity="0.75"
          />
          <circle r="4" fill="#ffffff" />
        </g>
      );
    case 'milky-way':
      return (
        <g opacity={dim}>
          <ellipse rx="23" ry="11" fill="url(#body-milky)" transform="rotate(-22)" />
          <ellipse
            rx="18"
            ry="6.5"
            fill="none"
            stroke="#93c5fd"
            strokeWidth="1.4"
            strokeDasharray="6 4"
            transform="rotate(-22)"
            opacity="0.85"
          />
          <circle r="5" fill="#fef08a" />
        </g>
      );
    case 'andromeda':
      return (
        <g opacity={dim}>
          <ellipse rx="23" ry="10.5" fill="url(#body-andromeda)" transform="rotate(24)" />
          <ellipse
            rx="17"
            ry="6"
            fill="none"
            stroke="#d8b4fe"
            strokeWidth="1.5"
            strokeDasharray="7 4"
            transform="rotate(24)"
            opacity="0.85"
          />
          <circle r="4.5" fill="#ffffff" />
        </g>
      );
    case 'sagittarius-a':
      return (
        <g opacity={dim}>
          <circle r="21" fill="url(#body-bh-glow)" />
          <ellipse
            rx="23"
            ry="7.5"
            fill="none"
            stroke="#fb923c"
            strokeWidth="2.8"
            transform="rotate(-16)"
            opacity="0.92"
          />
          <circle r="11" fill="#02040a" stroke="#facc15" strokeWidth="1.5" />
        </g>
      );
    case 'proxima-centauri':
      return (
        <g opacity={dim}>
          <circle r="20" fill="url(#body-proxima-halo)" />
          <circle r="15" fill="url(#body-proxima)" stroke="#fb923c" strokeWidth="1.2" />
          <path d="M 12 -9 Q 20 -13 17 -3" fill="none" stroke="#fde047" strokeWidth="1.6" opacity="0.85" />
        </g>
      );
    case 'sirius':
      return (
        <g opacity={dim}>
          <circle r="21" fill="url(#body-sirius-halo)" />
          <path d="M 0 -20 L 4 -4 L 20 0 L 4 4 L 0 20 L -4 4 L -20 0 L -4 -4 Z" fill="#e0f2fe" opacity="0.7" />
          <circle r="12" fill="url(#body-sirius)" stroke="#bae6fd" strokeWidth="1.3" />
          {/* Sirius B white dwarf companion */}
          <circle cx="16" cy="-12" r="3.4" fill="#e0f2fe" stroke="#38bdf8" strokeWidth="1" />
        </g>
      );
    case 'rigel':
      return (
        <g opacity={dim}>
          <circle r="22" fill="url(#body-rigel-halo)" />
          <circle r="16.5" fill="url(#body-rigel)" stroke="#60a5fa" strokeWidth="1.4" />
          <path d="M 0 -22 L 2.5 -5 L 22 0 L 2.5 5 L 0 22 L -2.5 5 L -22 0 L -2.5 -5 Z" fill="#bfdbfe" opacity="0.55" />
        </g>
      );
    case 'betelgeuse':
      return (
        <g opacity={dim}>
          <circle r="22" fill="url(#body-betelgeuse-halo)" />
          <circle r="18" fill="url(#body-betelgeuse)" stroke="#f97316" strokeWidth="1.4" />
          <circle cx="-5" cy="-4" r="4" fill="#fef08a" opacity="0.45" />
          <circle cx="6" cy="5" r="3.5" fill="#991b1b" opacity="0.5" />
        </g>
      );
    default:
      // Antares — crimson supergiant + Antares B blue companion
      return (
        <g opacity={dim}>
          <circle r="24" fill="url(#body-antares-halo)" />
          <circle r="18.5" fill="url(#body-antares)" stroke="#fca5a5" strokeWidth="1.5" />
          <circle cx="-4" cy="-5" r="5" fill="#fef08a" opacity="0.55" />
          <ellipse rx="25" ry="7" fill="none" stroke="#f87171" strokeWidth="1.4" strokeDasharray="5 4" transform="rotate(-20)" opacity="0.72" />
          {/* Antares B blue companion */}
          <circle cx="19" cy="-11" r="4" fill="#93c5fd" stroke="#ffffff" strokeWidth="1" />
        </g>
      );
  }
}

function buildCurvedArrowPath(from: NodeCoord, to: NodeCoord): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy) || 1;
  const startPad = 23;
  const endPad = 27;
  const sx = from.x + (dx / dist) * startPad;
  const sy = from.y + (dy / dist) * startPad;
  const ex = to.x - (dx / dist) * endPad;
  const ey = to.y - (dy / dist) * endPad;

  const mx = (sx + ex) / 2;
  const my = (sy + ey) / 2;
  const nx = -dy / dist;
  const ny = dx / dist;
  const bend = Math.min(18, dist * 0.14);
  const cx = mx + nx * bend;
  const cy = my + ny * bend;

  return `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
}

export const AdventureModal: React.FC<AdventureModalProps> = ({
  open,
  progress,
  activeStageId,
  onSelectStage,
  onClose,
}) => {
  const getDefaultSelectedIndex = () => {
    if (activeStageId) {
      const activeIdx = ADVENTURE_STAGES.findIndex((s) => s.id === activeStageId);
      if (activeIdx >= 0) return activeIdx;
    }
    let furthestUnlocked = 0;
    for (let i = 0; i < ADVENTURE_STAGES.length; i++) {
      if (isStageUnlocked(i, progress)) {
        furthestUnlocked = i;
      }
    }
    return furthestUnlocked;
  };

  const [cursorIndex, setCursorIndex] = useState<number>(getDefaultSelectedIndex);

  useEffect(() => {
    if (open) {
      setCursorIndex(getDefaultSelectedIndex());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeStageId]);

  if (!open) return null;

  const totalStars = ADVENTURE_STAGES.reduce(
    (sum, s) => sum + (progress[s.id]?.stars ?? 0),
    0,
  );
  const maxStars = ADVENTURE_STAGES.length * 3;
  const completedCount = ADVENTURE_STAGES.filter((s) => progress[s.id]?.completed).length;

  const selectedStage = ADVENTURE_STAGES[cursorIndex] ?? ADVENTURE_STAGES[0];
  const selectedUnlocked = isStageUnlocked(cursorIndex, progress);
  const selectedProgress = progress[selectedStage.id];
  const selectedTags = getStageModifierTags(selectedStage);
  const prevStageName = cursorIndex > 0 ? ADVENTURE_STAGES[cursorIndex - 1].name : '';

  const cursorCoord = MAP_NODES[cursorIndex] ?? MAP_NODES[0];

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Modo Aventura — Mapa Galáctico"
    >
      <div className="modal-card adventure-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>🌌 Mapa Galáctico</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </div>

        <div className="adventure-summary-bar">
          <span>
            Entidades: <strong>{completedCount}/{ADVENTURE_STAGES.length}</strong>
          </span>
          <span className="adventure-stars-total">
            ★ <strong>{totalStars}/{maxStars}</strong>
          </span>
        </div>

        <div className="galactic-map-scroll">
          <svg
            className="galactic-map-svg"
            viewBox="0 0 320 770"
            role="img"
            aria-label="Mapa galáctico interativo da Terra até Antares"
          >
            <defs>
              <radialGradient id="body-earth" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#60a5fa" />
                <stop offset="55%" stopColor="#1d4ed8" />
                <stop offset="100%" stopColor="#0f172a" />
              </radialGradient>
              <radialGradient id="body-moon" cx="32%" cy="28%" r="72%">
                <stop offset="0%" stopColor="#f1f5f9" />
                <stop offset="60%" stopColor="#94a3b8" />
                <stop offset="100%" stopColor="#334155" />
              </radialGradient>
              <radialGradient id="body-mars" cx="34%" cy="28%" r="72%">
                <stop offset="0%" stopColor="#fdba74" />
                <stop offset="50%" stopColor="#ea580c" />
                <stop offset="100%" stopColor="#7c2d12" />
              </radialGradient>
              <radialGradient id="body-saturn" cx="35%" cy="30%" r="72%">
                <stop offset="0%" stopColor="#fef3c7" />
                <stop offset="55%" stopColor="#d97706" />
                <stop offset="100%" stopColor="#78350f" />
              </radialGradient>
              <radialGradient id="body-jupiter" cx="35%" cy="30%" r="72%">
                <stop offset="0%" stopColor="#ffedd5" />
                <stop offset="55%" stopColor="#ea580c" />
                <stop offset="100%" stopColor="#7c2d12" />
              </radialGradient>
              <radialGradient id="body-orion" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#f0abfc" stopOpacity="0.95" />
                <stop offset="45%" stopColor="#8b5cf6" stopOpacity="0.7" />
                <stop offset="80%" stopColor="#38bdf8" stopOpacity="0.3" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="body-crab" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#fef08a" stopOpacity="0.95" />
                <stop offset="48%" stopColor="#14b8a6" stopOpacity="0.72" />
                <stop offset="82%" stopColor="#f97316" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#0f172a" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="body-milky" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#fef08a" stopOpacity="0.95" />
                <stop offset="50%" stopColor="#60a5fa" stopOpacity="0.65" />
                <stop offset="100%" stopColor="#1e3a8a" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="body-andromeda" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
                <stop offset="48%" stopColor="#a855f7" stopOpacity="0.68" />
                <stop offset="100%" stopColor="#3b0764" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="body-bh-glow" cx="50%" cy="50%" r="50%">
                <stop offset="45%" stopColor="#f59e0b" stopOpacity="0.75" />
                <stop offset="78%" stopColor="#ea580c" stopOpacity="0.3" />
                <stop offset="100%" stopColor="#000000" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="body-proxima-halo" cx="50%" cy="50%" r="50%">
                <stop offset="50%" stopColor="#ef4444" stopOpacity="0.6" />
                <stop offset="100%" stopColor="#ef4444" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="body-proxima" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#fde047" />
                <stop offset="45%" stopColor="#f97316" />
                <stop offset="100%" stopColor="#991b1b" />
              </radialGradient>
              <radialGradient id="body-sirius-halo" cx="50%" cy="50%" r="50%">
                <stop offset="35%" stopColor="#38bdf8" stopOpacity="0.68" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="body-sirius" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="55%" stopColor="#7dd3fc" />
                <stop offset="100%" stopColor="#0284c7" />
              </radialGradient>
              <radialGradient id="body-rigel-halo" cx="50%" cy="50%" r="50%">
                <stop offset="40%" stopColor="#3b82f6" stopOpacity="0.7" />
                <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="body-rigel" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#eff6ff" />
                <stop offset="50%" stopColor="#60a5fa" />
                <stop offset="100%" stopColor="#1e3a8a" />
              </radialGradient>
              <radialGradient id="body-betelgeuse-halo" cx="50%" cy="50%" r="50%">
                <stop offset="45%" stopColor="#f97316" stopOpacity="0.7" />
                <stop offset="100%" stopColor="#7c2d12" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="body-betelgeuse" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#fef08a" />
                <stop offset="48%" stopColor="#ea580c" />
                <stop offset="100%" stopColor="#7f1d1d" />
              </radialGradient>
              <radialGradient id="body-antares-halo" cx="50%" cy="50%" r="50%">
                <stop offset="42%" stopColor="#ef4444" stopOpacity="0.82" />
                <stop offset="76%" stopColor="#f59e0b" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#000000" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="body-antares" cx="34%" cy="30%" r="72%">
                <stop offset="0%" stopColor="#fff7ed" />
                <stop offset="35%" stopColor="#fb923c" />
                <stop offset="72%" stopColor="#dc2626" />
                <stop offset="100%" stopColor="#7f1d1d" />
              </radialGradient>

              <marker
                id="arrow-unlocked"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 9 5 L 0 9 z" fill="#4de2ff" />
              </marker>
              <marker
                id="arrow-locked"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 9 5 L 0 9 z" fill="#475569" />
              </marker>
            </defs>

            {/* Subtle starfield inside map */}
            <g fill="#ffffff" opacity="0.35">
              <circle cx="26" cy="34" r="1.2" />
              <circle cx="116" cy="24" r="1" />
              <circle cx="288" cy="48" r="1.4" />
              <circle cx="42" cy="152" r="1.1" />
              <circle cx="294" cy="244" r="1.3" />
              <circle cx="30" cy="344" r="1.2" />
              <circle cx="286" cy="444" r="1.4" />
              <circle cx="212" cy="488" r="1.1" />
              <circle cx="122" cy="146" r="1" />
              <circle cx="198" cy="242" r="1.2" />
            </g>

            {/* Directional orbital arrows connecting entity i -> i+1 */}
            {ADVENTURE_STAGES.slice(0, -1).map((stage, idx) => {
              const from = MAP_NODES[idx];
              const to = MAP_NODES[idx + 1];
              const nextUnlocked = isStageUnlocked(idx + 1, progress);
              const d = buildCurvedArrowPath(from, to);

              return (
                <path
                  key={`arrow-${stage.id}`}
                  d={d}
                  fill="none"
                  stroke={nextUnlocked ? '#4de2ff' : '#475569'}
                  strokeWidth={nextUnlocked ? 2.2 : 1.6}
                  strokeDasharray={nextUnlocked ? undefined : '4 5'}
                  opacity={nextUnlocked ? 0.9 : 0.5}
                  markerEnd={nextUnlocked ? 'url(#arrow-unlocked)' : 'url(#arrow-locked)'}
                />
              );
            })}

            {/* Animated Targeting Cursor on the currently selected celestial entity */}
            <g
              className="galactic-cursor"
              transform={`translate(${cursorCoord.x}, ${cursorCoord.y})`}
              pointerEvents="none"
            >
              <circle className="galactic-cursor-ring" r="27" fill="none" />
              <circle className="galactic-cursor-ring-inner" r="22" fill="none" />
              <path
                d="M 0 -31 L 0 -24 M 0 24 L 0 31 M -31 0 L -24 0 M 24 0 L 31 0"
                stroke="#ffd452"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </g>

            {/* Celestial entity spheres */}
            {ADVENTURE_STAGES.map((stage, idx) => {
              const pos = MAP_NODES[idx];
              const unlocked = isStageUnlocked(idx, progress);
              const stProg = progress[stage.id];
              const isSelected = idx === cursorIndex;

              return (
                <g
                  key={stage.id}
                  className={`galactic-node ${unlocked ? 'is-unlocked' : 'is-locked'} ${
                    isSelected ? 'is-selected' : ''
                  }`}
                  transform={`translate(${pos.x}, ${pos.y})`}
                  onClick={() => setCursorIndex(idx)}
                  role="button"
                  tabIndex={0}
                  aria-label={`${idx + 1}. ${stage.name}${unlocked ? '' : ' (bloqueada)'}`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setCursorIndex(idx);
                    }
                  }}
                >
                  <circle r="28" fill="transparent" />

                  {renderCelestialBody(stage.id, unlocked)}

                  {!unlocked && (
                    <text
                      x="0"
                      y="5"
                      textAnchor="middle"
                      fontSize="13"
                      fill="#e2e8f0"
                      pointerEvents="none"
                    >
                      🔒
                    </text>
                  )}

                  <text
                    x="0"
                    y="38"
                    textAnchor="middle"
                    className={`galactic-node-label ${isSelected ? 'is-selected' : ''}`}
                    pointerEvents="none"
                  >
                    {stage.name}
                  </text>

                  {stProg?.completed && (
                    <text
                      x="0"
                      y="50"
                      textAnchor="middle"
                      className="galactic-node-stars"
                      pointerEvents="none"
                    >
                      {'★'.repeat(stProg.stars)}
                      {'☆'.repeat(3 - stProg.stars)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        {/* Selected Celestial Entity Inspector & Launch Bar */}
        <div className="galactic-inspector">
          <div className="galactic-inspector-head">
            <div>
              <div className="galactic-inspector-title">
                <strong>
                  {cursorIndex + 1}. {selectedStage.icon} {selectedStage.name}
                </strong>
                {selectedStage.maxMoves && (
                  <span className="adventure-moves-cap">{selectedStage.maxMoves} jog.</span>
                )}
              </div>
              <span className="galactic-inspector-zone">{selectedStage.zone}</span>
            </div>

            <div
              className="adventure-stage-stars"
              aria-label={`${selectedProgress?.stars ?? 0} de 3 estrelas`}
            >
              {[1, 2, 3].map((n) => (
                <span
                  key={n}
                  className={`adv-star ${(selectedProgress?.stars ?? 0) >= n ? 'is-earned' : ''}`}
                >
                  ★
                </span>
              ))}
            </div>
          </div>

          <p className="galactic-inspector-obj">
            <strong>Objetivo:</strong> {selectedStage.objectiveSummary}
          </p>
          <p className="galactic-inspector-sub">{selectedStage.subtitle}</p>

          {selectedTags.length > 0 && (
            <div className="adventure-stage-tags">
              {selectedTags.map((tag) => (
                <span key={tag} className="adventure-mod-tag">
                  {tag}
                </span>
              ))}
            </div>
          )}

          <button
            type="button"
            className="primary-btn full-width galactic-launch-btn"
            disabled={!selectedUnlocked}
            onClick={() => selectedUnlocked && onSelectStage(selectedStage)}
          >
            {selectedUnlocked
              ? selectedProgress?.completed
                ? `Rejogar ${selectedStage.name}`
                : `Iniciar em ${selectedStage.name} →`
              : `🔒 Conclua ${prevStageName} para desbloquear`}
          </button>
        </div>
      </div>
    </div>
  );
};
