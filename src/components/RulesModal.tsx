import React from 'react';
import { STAR_VALUE } from '../../shared/engine.mjs';
import { TILE_CATALOG } from '../game/catalog';
import { TileView } from './TileView';

interface RulesModalProps {
  open: boolean;
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  const levels = [1, 2, 3, 4, 5, 6, STAR_VALUE];

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Regras do AstroTuxa">
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Como jogar AstroTuxa</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </div>

        <ul className="rules-list">
          <li>
            A cada jogada, uma peça aleatória (<strong>simples ou dupla</strong>) aparece no <strong>cursor na parte inferior</strong>. Toque no cursor para <strong>girar</strong> peças duplas, ou <strong>arraste a partir do cursor</strong> (ou toque no grid) para fixá-la no tabuleiro <strong>6×6</strong>.
          </li>
          <li>
            <strong>Aglutinação (3+ conectadas):</strong> ao agrupar <strong>3 ou mais</strong> peças iguais em linha, <strong>L</strong> ou <strong>T</strong>, todas se fundem usando a <strong>última peça jogada como pivô</strong>, evoluindo para o próximo nível (<code>1→2→…→6</code>).
          </li>
          <li>
            Alinhar 3 ou mais peças <strong>6</strong> forma uma <strong>Estrela (★)</strong> no pivô. Combos em cadeia acontecem automaticamente!
          </li>
          <li>
            <strong>Supernova 3×3:</strong> quando duas <strong>Estrelas (★)</strong> se encontram lado a lado, explodem o espaço <strong>3×3</strong> ao redor destruindo todas as peças na área — a soma de todas as peças destruídas é multiplicada por <strong>7</strong>!
          </li>
          <li>
            Ao preencher todas as 36 casas do tabuleiro, o jogo acaba.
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
            <strong>Colaborativo:</strong> 2 jogadores alternam um movimento por vez no mesmo tabuleiro.
          </div>
          <div>
            <strong>Competitivo:</strong> cada jogador joga seu próprio tabuleiro e acompanha a pontuação do oponente ao vivo.
          </div>
        </div>

        <button type="button" className="primary-btn full-width" onClick={onClose}>
          Entendi, vamos jogar!
        </button>
      </div>
    </div>
  );
};
