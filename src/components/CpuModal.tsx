import React, { useState } from 'react';
import type { CompFormat } from '../game/multiplayer';
import type { CpuDifficulty } from '../game/cpu';

export type CpuModeType = 'vs-cpu' | 'autoplay';

interface CpuModalProps {
  open: boolean;
  onStartCpu: (config: {
    mode: CpuModeType;
    difficulty: CpuDifficulty;
    compFormat: CompFormat;
    hardMode: boolean;
    speedMs: number;
  }) => void;
  onClose: () => void;
}

export const CpuModal: React.FC<CpuModalProps> = ({ open, onStartCpu, onClose }) => {
  const [mode, setMode] = useState<CpuModeType>('vs-cpu');
  const [difficulty, setDifficulty] = useState<CpuDifficulty>('medium');
  const [compFormat, setCompFormat] = useState<CompFormat>('survival');
  const [hardMode, setHardMode] = useState(false);
  const [speedMs, setSpeedMs] = useState(500);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-card cpu-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>🤖 Modo CPU (Offline)</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </div>

        <div className="mp-form">
          <div className="format-picker" role="group" aria-label="Tipo de modo CPU">
            <button
              type="button"
              className={`format-pill ${mode === 'vs-cpu' ? 'is-active' : ''}`}
              onClick={() => setMode('vs-cpu')}
            >
              ⚔️ Competitivo vs CPU
            </button>
            <button
              type="button"
              className={`format-pill ${mode === 'autoplay' ? 'is-active' : ''}`}
              onClick={() => setMode('autoplay')}
            >
              👁️ Auto-Play
            </button>
          </div>

          <p className="puzzles-intro">
            {mode === 'vs-cpu'
              ? 'Jogue contra a IA com a mesma sequência de peças e perturbação de Supernova.'
              : 'Assista a CPU jogar automaticamente no tabuleiro principal em tempo real.'}
          </p>

          <label className="field-label">Dificuldade da IA</label>
          <div className="format-picker format-picker-3" role="group" aria-label="Dificuldade CPU">
            <button
              type="button"
              className={`format-pill ${difficulty === 'easy' ? 'is-active' : ''}`}
              onClick={() => setDifficulty('easy')}
            >
              Fácil
            </button>
            <button
              type="button"
              className={`format-pill ${difficulty === 'medium' ? 'is-active' : ''}`}
              onClick={() => setDifficulty('medium')}
            >
              Médio
            </button>
            <button
              type="button"
              className={`format-pill ${difficulty === 'hard' ? 'is-active' : ''}`}
              onClick={() => setDifficulty('hard')}
            >
              Difícil
            </button>
          </div>

          {mode === 'vs-cpu' ? (
            <>
              <label className="field-label">Formato</label>
              <div className="format-picker" role="group" aria-label="Formato vs CPU">
                <button
                  type="button"
                  className={`format-pill ${compFormat === 'survival' ? 'is-active' : ''}`}
                  onClick={() => setCompFormat('survival')}
                >
                  Sobrevivência
                </button>
                <button
                  type="button"
                  className={`format-pill ${compFormat === 'blitz' ? 'is-active' : ''}`}
                  onClick={() => setCompFormat('blitz')}
                >
                  ⚡ Blitz 3 min
                </button>
              </div>
            </>
          ) : (
            <>
              <label className="field-label">Velocidade do Auto-Play</label>
              <div className="format-picker format-picker-3" role="group" aria-label="Velocidade">
                <button
                  type="button"
                  className={`format-pill ${speedMs === 1000 ? 'is-active' : ''}`}
                  onClick={() => setSpeedMs(1000)}
                >
                  1.0s
                </button>
                <button
                  type="button"
                  className={`format-pill ${speedMs === 500 ? 'is-active' : ''}`}
                  onClick={() => setSpeedMs(500)}
                >
                  0.5s
                </button>
                <button
                  type="button"
                  className={`format-pill ${speedMs === 250 ? 'is-active' : ''}`}
                  onClick={() => setSpeedMs(250)}
                >
                  0.25s
                </button>
              </div>
            </>
          )}

          <div className="format-picker" role="group" aria-label="Hard Mode CPU">
            <button
              type="button"
              className={`format-pill ${!hardMode ? 'is-active' : ''}`}
              onClick={() => setHardMode(false)}
            >
              Padrão
            </button>
            <button
              type="button"
              className={`format-pill ${hardMode ? 'is-active is-hard' : ''}`}
              onClick={() => setHardMode(true)}
            >
              🔥 Hard (Duplas ×2)
            </button>
          </div>

          <button
            type="button"
            className="primary-btn full-width"
            onClick={() => onStartCpu({ mode, difficulty, compFormat, hardMode, speedMs })}
          >
            {mode === 'vs-cpu' ? 'Iniciar Duelo vs CPU' : 'Iniciar Auto-Play'}
          </button>
        </div>
      </div>
    </div>
  );
};
