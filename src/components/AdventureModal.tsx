import React from 'react';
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

export const AdventureModal: React.FC<AdventureModalProps> = ({
  open,
  progress,
  activeStageId,
  onSelectStage,
  onClose,
}) => {
  if (!open) return null;

  const totalStars = ADVENTURE_STAGES.reduce(
    (sum, s) => sum + (progress[s.id]?.stars ?? 0),
    0,
  );
  const maxStars = ADVENTURE_STAGES.length * 3;
  const completedCount = ADVENTURE_STAGES.filter((s) => progress[s.id]?.completed).length;

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Modo Aventura — Expedição Cósmica"
    >
      <div className="modal-card adventure-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>🪐 Expedição Cósmica</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </div>

        <div className="adventure-summary-bar">
          <span>
            Fases: <strong>{completedCount}/{ADVENTURE_STAGES.length}</strong>
          </span>
          <span className="adventure-stars-total">
            ★ <strong>{totalStars}/{maxStars}</strong>
          </span>
        </div>

        <div className="adventure-stage-list">
          {ADVENTURE_STAGES.map((stage, idx) => {
            const unlocked = isStageUnlocked(idx, progress);
            const stProg = progress[stage.id];
            const isActive = activeStageId === stage.id;
            const tags = getStageModifierTags(stage);
            const showZoneHeader = idx === 0 || ADVENTURE_STAGES[idx - 1].zone !== stage.zone;

            return (
              <React.Fragment key={stage.id}>
                {showZoneHeader && (
                  <div className="adventure-zone-header">{stage.zone}</div>
                )}
                <button
                  type="button"
                  className={`adventure-stage-card ${!unlocked ? 'is-locked' : ''} ${
                    stProg?.completed ? 'is-completed' : ''
                  } ${isActive ? 'is-active' : ''}`}
                  disabled={!unlocked}
                  onClick={() => unlocked && onSelectStage(stage)}
                >
                  <div className="adventure-stage-left">
                    <span className="adventure-stage-icon" aria-hidden="true">
                      {unlocked ? stage.icon : '🔒'}
                    </span>
                    <div className="adventure-stage-info">
                      <div className="adventure-stage-title-row">
                        <strong>
                          {idx + 1}. {stage.name}
                        </strong>
                        {stage.maxMoves && (
                          <span className="adventure-moves-cap">{stage.maxMoves} jog.</span>
                        )}
                      </div>
                      <p className="adventure-stage-obj">{stage.objectiveSummary}</p>
                      {tags.length > 0 && (
                        <div className="adventure-stage-tags">
                          {tags.map((tag) => (
                            <span key={tag} className="adventure-mod-tag">
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="adventure-stage-right" aria-label={unlocked ? `${stProg?.stars ?? 0} de 3 estrelas` : 'Fase bloqueada'}>
                    {unlocked ? (
                      <span className="adventure-stage-stars">
                        {[1, 2, 3].map((n) => (
                          <span
                            key={n}
                            className={`adv-star ${(stProg?.stars ?? 0) >= n ? 'is-earned' : ''}`}
                          >
                            ★
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span className="adventure-locked-label">Bloqueada</span>
                    )}
                  </div>
                </button>
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
};
