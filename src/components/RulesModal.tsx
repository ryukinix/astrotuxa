import React from 'react';
import { STAR_VALUE } from '../../shared/engine.mjs';
import { TILE_CATALOG } from '../game/catalog';
import { TileView } from './TileView';

interface RulesModalProps {
  open: boolean;
  puzzlesSolvedCount: number;
  totalPuzzlesCount: number;
  onOpenPuzzles: () => void;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({
  open,
  puzzlesSolvedCount,
  totalPuzzlesCount,
  onOpenPuzzles,
  onClose,
}) => {
  if (!open) return null;

  const levels = [1, 2, 3, 4, 5, 6, STAR_VALUE];

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Regras do AstroTuxa"
    >
      <div className="modal-card rules-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Como jogar AstroTuxa</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </div>

        <ul className="rules-list">
          <li>
            <strong>Encaixe & Rotação:</strong> arraste do cursor inferior ou toque no grid{' '}
            <strong>6×6</strong>. Toque na peça dupla (ou tecla <code>R</code> / scroll) para girar.
          </li>
          <li>
            <strong>Aglutinação 3+ &amp; Constelações:</strong> conecte <strong>3+</strong> peças
            iguais na horizontal/vertical (reta, <strong>L</strong>, <strong>T</strong>,{' '}
            <strong>Cruz</strong>, <strong>Quadrado 2×2</strong> ou <strong>S/Z</strong>) para
            evoluir no pivô (<code>1→…→6→★</code>). Grupos de <strong>4 peças = ×1,5</strong> e{' '}
            <strong>5+ peças = ×2</strong>. Com <strong>6+ peças</strong>, forma um{' '}
            <strong>Duplo Núcleo</strong>: nascem <strong>2 peças evoluídas</strong> lado a lado (e{' '}
            <code>6× [6]</code> gera <code>★+★</code> → Supernova)!
          </li>
          <li>
            <strong>Supernova 3×3 &amp; Hipernova:</strong> encostar duas <strong>Estrelas (★)</strong>{' '}
            explode a área 3×3 (<strong>soma × 7</strong>). Conectar <strong>3+ Estrelas (★)</strong>{' '}
            dispara uma <strong>Hipernova</strong> em cruz completa (linha + coluna inteiras,{' '}
            <strong>soma × 10</strong>)!
          </li>
          <li>
            <strong>Momentum &amp; Anomalia ×2:</strong> fundir peças em turnos consecutivos ativa{' '}
            <strong>Momentum ×1,25</strong> (3+ turnos) e <strong>Overdrive ×1,5</strong> (5+ turnos).
            Após cada Supernova surge uma <strong>Anomalia Gravitacional (×2)</strong> por 5 turnos —
            faça o pivô cair nela para dobrar os pontos!
          </li>
          <li>
            <strong>Órbita (◎ / tecla H):</strong> guarde ou troque a peça atual{' '}
            <strong>a qualquer momento</strong> da jogada — clique na Órbita,{' '}
            <strong>arraste a peça até ela</strong> ou pressione <code>H</code>.
          </li>
          <li>
            <strong>🔥 Hard Mode:</strong> trava a rotação das peças, mas{' '}
            <strong>duplica (×2)</strong> toda a pontuação obtida com peças duplas (incluindo
            Supernovas!). Possui recorde próprio.
          </li>
        </ul>

        <div className="evolution-strip">
          {levels.map((lvl) => (
            <div className="evolution-item" key={lvl}>
              <div className="evolution-tile-box">
                <TileView value={lvl} />
              </div>
              <span>{TILE_CATALOG[lvl].shortName}</span>
            </div>
          ))}
        </div>

        <div className="rules-modes">
          <div>
            <strong>🪐 Aventura:</strong> expedição em 15 entidades estelares (da Terra até
            Antares) com objetivos próprios e dinâmicas extras (crateras, gravidade, detritos).
          </div>
          <div>
            <strong>✦ Diário:</strong> mesma sequência para todos no dia, com{' '}
            <strong>Top 10</strong> no servidor e <strong>Streak 🔥</strong> no Perfil.
          </div>
          <div>
            <strong>Multiplayer & CPU:</strong> jogue em dupla (Colaborativo), dispute online
            (Sobrevivência ou ⚡ Blitz 3 min), ou jogue offline contra a IA (ou assista o Auto-Play).
          </div>
        </div>

        <button
          type="button"
          className="secondary-btn full-width rules-puzzles-btn"
          onClick={() => {
            onClose();
            onOpenPuzzles();
          }}
        >
          🧩 Treino & Desafios Offline ({puzzlesSolvedCount}/{totalPuzzlesCount})
        </button>

        <div className="rules-ext-links">
          <a
            className="rules-github-link"
            href="https://github.com/ryukinix/astrotuxa"
            target="_blank"
            rel="noopener noreferrer"
          >
            <svg
              className="github-icon"
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M12 0.5C5.65 0.5 0.5 5.65 0.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.17 1.18a10.98 10.98 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.58.23 2.75.11 3.04.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.06.78 2.14 0 1.54-.01 2.79-.01 3.17 0 .31.21.67.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35 0.5 12 0.5Z" />
            </svg>
            <span>Código aberto no GitHub • ryukinix/astrotuxa</span>
          </a>
          <a
            className="rules-feedback-link"
            href="https://chat.manoel.dev"
            target="_blank"
            rel="noopener noreferrer"
          >
            <span aria-hidden="true">💬</span>
            <span>Feedback e sugestões • chat.manoel.dev</span>
          </a>
        </div>

        <button type="button" className="primary-btn full-width" onClick={onClose}>
          Entendi, vamos jogar!
        </button>
      </div>
    </div>
  );
};
