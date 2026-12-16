import React, { useEffect, useState } from 'react';
import type { CompFormat, MultiplayerMode } from '../game/multiplayer';
import { pickRandomAstronomyName } from '../game/astronomyNames';

interface MultiplayerModalProps {
  open: boolean;
  mode: MultiplayerMode;
  compFormat: CompFormat;
  playerName: string;
  initialJoinCode?: string;
  connecting: boolean;
  waitingForPeer: boolean;
  roomCode: string | null;
  error: string | null;
  onChangeName: (name: string) => void;
  onChangeCompFormat: (format: CompFormat) => void;
  onCreateRoom: (mode: MultiplayerMode, compFormat: CompFormat) => void;
  onJoinRoom: (code: string) => void;
  onStartLocalCoop: () => void;
  onCancelRoom: () => void;
  onClose: () => void;
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  open,
  mode,
  compFormat,
  playerName,
  initialJoinCode = '',
  connecting,
  waitingForPeer,
  roomCode,
  error,
  onChangeName,
  onChangeCompFormat,
  onCreateRoom,
  onJoinRoom,
  onStartLocalCoop,
  onCancelRoom,
  onClose,
}) => {
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (initialJoinCode) {
      setJoinCode(initialJoinCode);
    }
  }, [initialJoinCode]);

  if (!open) return null;

  const isCoop = mode === 'coop';
  const isInviteJoin = Boolean(initialJoinCode) && !waitingForPeer;
  const shareUrl = roomCode
    ? `${window.location.origin}${window.location.pathname}?room=${roomCode}&mode=${mode}`
    : '';

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback: ignore if clipboard blocked
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Multiplayer AstroTuxa">
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{isCoop ? 'Modo Colaborativo' : 'Modo Competitivo'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </div>

        <p className="modal-desc">
          {isCoop
            ? 'Cada jogador faz uma jogada por vez no mesmo tabuleiro 6×6 para alcançar a maior pontuação juntos.'
            : 'Cada jogador joga no seu próprio tabuleiro 6×6 em tempo real, acompanhando a pontuação do oponente ao vivo.'}
        </p>

        {waitingForPeer && roomCode ? (
          <div className="waiting-box">
            <span className="waiting-label">Código da Sala</span>
            <div className="room-code-big">{roomCode}</div>
            <p className="waiting-hint">
              Envie o código ou link para o 2º jogador entrar. A partida começa automaticamente!
            </p>
            <div className="waiting-actions">
              <button type="button" className="primary-btn" onClick={handleCopy}>
                {copied ? 'Link copiado ✓' : 'Copiar link de convite'}
              </button>
              <button type="button" className="secondary-btn" onClick={onCancelRoom}>
                Cancelar sala
              </button>
            </div>
          </div>
        ) : isInviteJoin ? (
          <form
            className="mp-form"
            onSubmit={(e) => {
              e.preventDefault();
              onJoinRoom(initialJoinCode.trim().toUpperCase());
            }}
          >
            <div className="invite-room-banner">
              <span className="waiting-label">Convite para Sala</span>
              <span className="room-pill">{initialJoinCode}</span>
            </div>

            <label className="field-label">
              Escolha seu apelido
              <div className="name-input-row">
                <input
                  type="text"
                  className="text-input"
                  maxLength={16}
                  autoFocus
                  placeholder="Ex: Europa, Halley, Sirius..."
                  value={playerName}
                  onChange={(e) => onChangeName(e.target.value)}
                />
                <button
                  type="button"
                  className="shuffle-name-btn"
                  onClick={() => onChangeName(pickRandomAstronomyName(playerName))}
                  title="Sortear nome astronômico"
                  aria-label="Sortear nome astronômico aleatório"
                >
                  🎲
                </button>
              </div>
            </label>

            {error && <div className="error-banner">{error}</div>}

            <button type="submit" className="primary-btn full-width" disabled={connecting}>
              {connecting ? 'Entrando...' : `Entrar na sala ${initialJoinCode}`}
            </button>
          </form>
        ) : (
          <div className="mp-form">
            <label className="field-label">
              Seu apelido
              <div className="name-input-row">
                <input
                  type="text"
                  className="text-input"
                  maxLength={16}
                  placeholder="Ex: Europa, Halley, Sirius..."
                  value={playerName}
                  onChange={(e) => onChangeName(e.target.value)}
                />
                <button
                  type="button"
                  className="shuffle-name-btn"
                  onClick={() => onChangeName(pickRandomAstronomyName(playerName))}
                  title="Sortear nome astronômico"
                  aria-label="Sortear nome astronômico aleatório"
                >
                  🎲
                </button>
              </div>
            </label>

            {!isCoop && (
              <div className="format-picker" role="group" aria-label="Formato competitivo">
                <button
                  type="button"
                  className={`format-pill ${compFormat === 'survival' ? 'is-active' : ''}`}
                  onClick={() => onChangeCompFormat('survival')}
                >
                  Sobrevivência
                </button>
                <button
                  type="button"
                  className={`format-pill ${compFormat === 'blitz' ? 'is-active' : ''}`}
                  onClick={() => onChangeCompFormat('blitz')}
                >
                  ⚡ Blitz 3 min
                </button>
              </div>
            )}

            {error && <div className="error-banner">{error}</div>}

            <div className="mp-section">
              <button
                type="button"
                className="primary-btn full-width"
                disabled={connecting}
                onClick={() => onCreateRoom(mode, compFormat)}
              >
                {connecting ? 'Conectando...' : 'Criar sala online'}
              </button>
            </div>

            <div className="divider">
              <span>ou entrar em uma sala</span>
            </div>

            <form
              className="join-row"
              onSubmit={(e) => {
                e.preventDefault();
                if (joinCode.trim()) onJoinRoom(joinCode.trim().toUpperCase());
              }}
            >
              <input
                type="text"
                className="text-input code-input"
                maxLength={6}
                placeholder="CÓDIGO"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              />
              <button
                type="submit"
                className="secondary-btn"
                disabled={connecting || joinCode.trim().length < 4}
              >
                Entrar
              </button>
            </form>

            {isCoop && (
              <>
                <div className="divider">
                  <span>ou no mesmo aparelho</span>
                </div>
                <button
                  type="button"
                  className="ghost-btn full-width"
                  onClick={onStartLocalCoop}
                >
                  Colaborativo local (2 jogadores aqui)
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
