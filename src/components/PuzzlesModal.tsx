import React from 'react';
import { CURATED_PUZZLES, type CuratedPuzzle } from '../game/puzzles';

interface PuzzlesModalProps {
  open: boolean;
  solvedIds: string[];
  activePuzzleId: string | null;
  onSelectPuzzle: (puzzle: CuratedPuzzle) => void;
  onClose: () => void;
}

export const PuzzlesModal: React.FC<PuzzlesModalProps> = ({
  open,
  solvedIds,
  activePuzzleId,
  onSelectPuzzle,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-card puzzles-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>🧩 Desafios Cósmicos ({solvedIds.length}/{CURATED_PUZZLES.length})</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </div>

        <p className="puzzles-intro">
          Tabuleiros curados offline para treinar Constelações, Combos, Nebulosa e Hard Mode.
        </p>

        <div className="puzzles-list">
          {CURATED_PUZZLES.map((puzzle) => {
            const solved = solvedIds.includes(puzzle.id);
            const active = activePuzzleId === puzzle.id;
            return (
              <button
                key={puzzle.id}
                type="button"
                className={`puzzle-card-btn ${solved ? 'is-solved' : ''} ${active ? 'is-active' : ''}`}
                onClick={() => onSelectPuzzle(puzzle)}
              >
                <div className="puzzle-card-top">
                  <span className="puzzle-card-title">
                    {solved ? '✅ ' : '○ '}
                    {puzzle.title}
                  </span>
                  <span className={`puzzle-diff diff-${puzzle.difficulty.toLowerCase()}`}>
                    {puzzle.difficulty}
                  </span>
                </div>
                <span className="puzzle-card-obj">{puzzle.objective}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
