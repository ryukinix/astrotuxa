import React, { useEffect, useState } from 'react';
import type { CompAttackOptions } from '../../shared/engine.mjs';
import { getPublicOrigin, type CompFormat, type MultiplayerMode } from '../game/multiplayer';
import { pickRandomAstronomyName } from '../game/astronomyNames';
import { shareOrCopy } from '../game/native';
import type { CpuDifficulty } from '../game/cpu';

export type HubTab = 'comp' | 'coop' | 'cpu';
export type CpuModeType = 'vs-cpu' | 'autoplay';

const ATTACK_ITEMS: {
  key: keyof CompAttackOptions;
  icon: string;
  title: string;
  desc: string;
}[] = [
  {
    key: 'supernovaDebris',
    icon: '☄️',
    title: 'Detritos de Supernova (★+★)',
    desc: 'Envia 1 bloco de detrito destacado para o tabuleiro do rival.',
  },
  {
    key: 'constellationLock',
    icon: '🔒',
    title: 'Trava de Constelação (4+)',
    desc: 'Trava todas as células equivalentes do rival (2–4 turnos), impedindo aglutinação.',
  },
  {
    key: 'hypernovaGravity',
    icon: '🌌',
    title: 'Pulso Gravitacional (★+★+★)',
    desc: 'Hypernova envia 2 detritos e puxa todas as peças do rival para baixo.',
  },
  {
    key: 'overdriveOrbitLock',
    icon: '⚡',
    title: 'Bloqueio de Órbita (Overdrive 5+)',
    desc: 'Trava a Órbita (Hold) do rival por 2 turnos.',
  },
];

interface MultiplayerModalProps {
  open: boolean;
  mode: MultiplayerMode;
  initialTab?: HubTab;
  compFormat: CompFormat;
  compAttacks: CompAttackOptions;
  roomHardMode: boolean;
  playerName: string;
  initialJoinCode?: string;
  connecting: boolean;
  waitingForPeer: boolean;
  roomCode: string | null;
  error: string | null;
  onChangeName: (name: string) => void;
  onChangeCompFormat: (format: CompFormat) => void;
  onChangeCompAttacks: (attacks: CompAttackOptions) => void;
  onChangeRoomHardMode: (hard: boolean) => void;
  onCreateRoom: (
    mode: MultiplayerMode,
    compFormat: CompFormat,
    hardMode: boolean,
    compAttacks: CompAttackOptions,
  ) => void;
  onJoinRoom: (code: string) => void;
  onStartLocalCoop: () => void;
  onStartCpu: (config: {
    mode: CpuModeType;
    difficulty: CpuDifficulty;
    compFormat: CompFormat;
    compAttacks: CompAttackOptions;
    hardMode: boolean;
    speedMs: number;
  }) => void;
  onCancelRoom: () => void;
  onClose: () => void;
}

export const MultiplayerModal: React.FC<MultiplayerModalProps> = ({
  open,
  mode,
  initialTab,
  compFormat,
  compAttacks,
  roomHardMode,
  playerName,
  initialJoinCode = '',
  connecting,
  waitingForPeer,
  roomCode,
  error,
  onChangeName,
  onChangeCompFormat,
  onChangeCompAttacks,
  onChangeRoomHardMode,
  onCreateRoom,
  onJoinRoom,
  onStartLocalCoop,
  onStartCpu,
  onCancelRoom,
  onClose,
}) => {
  const [tab, setTab] = useState<HubTab>(initialTab ?? mode);
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [copied, setCopied] = useState(false);
  const [attacksModalOpen, setAttacksModalOpen] = useState(false);

  // CPU options
  const [cpuType, setCpuType] = useState<CpuModeType>('vs-cpu');
  const [cpuDifficulty, setCpuDifficulty] = useState<CpuDifficulty>('medium');
  const [cpuSpeedMs, setCpuSpeedMs] = useState(500);

  useEffect(() => {
    if (open) {
      setTab(initialTab ?? mode);
      setJoinCode(initialJoinCode);
      setAttacksModalOpen(false);
    }
  }, [open, initialTab, mode, initialJoinCode]);

  useEffect(() => {
    if (initialJoinCode) {
      setJoinCode(initialJoinCode);
    }
  }, [initialJoinCode]);

  if (!open) return null;

  const isCoop = tab === 'coop';
  const isCpu = tab === 'cpu';
  const activeOnlineMode: MultiplayerMode = isCoop ? 'coop' : 'comp';
  const isInviteJoin = Boolean(initialJoinCode) && !waitingForPeer;
  const shareUrl = roomCode ? `${getPublicOrigin()}/?room=${roomCode}&mode=${activeOnlineMode}` : '';
  const enabledAttackCount = ATTACK_ITEMS.filter((item) => compAttacks[item.key]).length;
  const toggleAttack = (key: keyof CompAttackOptions) => {
    onChangeCompAttacks({ ...compAttacks, [key]: !compAttacks[key] });
  };
  const setAllAttacks = (value: boolean) => {
    onChangeCompAttacks({
      supernovaDebris: value,
      constellationLock: value,
      hypernovaGravity: value,
      overdriveOrbitLock: value,
    });
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    const outcome = await shareOrCopy({
      title: `AstroTuxa — Sala ${roomCode}`,
      text: `Entre na minha sala ${roomCode} no AstroTuxa!`,
      url: shareUrl,
    });
    if (outcome !== 'failed') {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Multiplayer e CPU"
    >
      <div className="modal-card rules-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{isInviteJoin ? 'Entrar na Sala' : 'Multiplayer & CPU'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </div>

        {!waitingForPeer && !isInviteJoin && (
          <div className="format-picker format-picker-3 hub-tabs" role="tablist">
            <button
              type="button"
              className={`format-pill ${tab === 'comp' ? 'is-active' : ''}`}
              onClick={() => setTab('comp')}
            >
              Competitivo
            </button>
            <button
              type="button"
              className={`format-pill ${tab === 'coop' ? 'is-active' : ''}`}
              onClick={() => setTab('coop')}
            >
              Colaborativo
            </button>
            <button
              type="button"
              className={`format-pill ${tab === 'cpu' ? 'is-active' : ''}`}
              onClick={() => setTab('cpu')}
            >
              🤖 CPU
            </button>
          </div>
        )}

        {waitingForPeer && roomCode ? (
          <div className="waiting-box">
            <span className="waiting-label">Código da Sala</span>
            <div className="room-code-big">{roomCode}</div>
            <p className="waiting-hint">
              Envie o código ou link para o 2º jogador entrar. A partida começa automaticamente!
            </p>
            <div className="waiting-actions">
              <button type="button" className="primary-btn" onClick={handleCopy}>
                {copied ? 'Link copiado ✓' : 'Compartilhar link'}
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
        ) : isCpu ? (
          <div className="mp-form">
            <div className="format-picker" role="group" aria-label="Tipo de modo CPU">
              <button
                type="button"
                className={`format-pill ${cpuType === 'vs-cpu' ? 'is-active' : ''}`}
                onClick={() => setCpuType('vs-cpu')}
              >
                ⚔️ Competitivo vs CPU
              </button>
              <button
                type="button"
                className={`format-pill ${cpuType === 'autoplay' ? 'is-active' : ''}`}
                onClick={() => setCpuType('autoplay')}
              >
                👁️ Auto-Play
              </button>
            </div>

            <label className="field-label">Dificuldade da IA</label>
            <div className="format-picker format-picker-3" role="group" aria-label="Dificuldade CPU">
              <button
                type="button"
                className={`format-pill ${cpuDifficulty === 'easy' ? 'is-active' : ''}`}
                onClick={() => setCpuDifficulty('easy')}
              >
                Fácil
              </button>
              <button
                type="button"
                className={`format-pill ${cpuDifficulty === 'medium' ? 'is-active' : ''}`}
                onClick={() => setCpuDifficulty('medium')}
              >
                Médio
              </button>
              <button
                type="button"
                className={`format-pill ${cpuDifficulty === 'hard' ? 'is-active' : ''}`}
                onClick={() => setCpuDifficulty('hard')}
              >
                Difícil
              </button>
            </div>

            {cpuType === 'vs-cpu' ? (
              <div className="format-picker" role="group" aria-label="Formato vs CPU">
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
            ) : (
              <div className="format-picker format-picker-3" role="group" aria-label="Velocidade">
                <button
                  type="button"
                  className={`format-pill ${cpuSpeedMs === 1000 ? 'is-active' : ''}`}
                  onClick={() => setCpuSpeedMs(1000)}
                >
                  1.0s
                </button>
                <button
                  type="button"
                  className={`format-pill ${cpuSpeedMs === 500 ? 'is-active' : ''}`}
                  onClick={() => setCpuSpeedMs(500)}
                >
                  0.5s
                </button>
                <button
                  type="button"
                  className={`format-pill ${cpuSpeedMs === 250 ? 'is-active' : ''}`}
                  onClick={() => setCpuSpeedMs(250)}
                >
                  0.25s
                </button>
              </div>
            )}

            <div className="format-picker" role="group" aria-label="Dificuldade Hard Mode">
              <button
                type="button"
                className={`format-pill ${!roomHardMode ? 'is-active' : ''}`}
                onClick={() => onChangeRoomHardMode(false)}
              >
                Padrão
              </button>
              <button
                type="button"
                className={`format-pill ${roomHardMode ? 'is-active is-hard' : ''}`}
                onClick={() => onChangeRoomHardMode(true)}
              >
                🔥 Hard (Duplas ×2)
              </button>
            </div>

            {cpuType === 'vs-cpu' && (
              <button
                type="button"
                className="ghost-btn full-width attack-options-trigger"
                onClick={() => setAttacksModalOpen(true)}
              >
                <span>⚔️ Opções de ataque</span>
                <span className="attack-count-pill">
                  {enabledAttackCount}/{ATTACK_ITEMS.length}
                </span>
              </button>
            )}

            <button
              type="button"
              className="primary-btn full-width"
              onClick={() =>
                onStartCpu({
                  mode: cpuType,
                  difficulty: cpuDifficulty,
                  compFormat,
                  compAttacks,
                  hardMode: roomHardMode,
                  speedMs: cpuSpeedMs,
                })
              }
            >
              {cpuType === 'vs-cpu' ? 'Iniciar Duelo vs CPU' : 'Iniciar Auto-Play'}
            </button>
          </div>
        ) : (
          <form
            className="mp-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (connecting) return;
              const trimmedCode = joinCode.trim().toUpperCase();
              if (trimmedCode) {
                onJoinRoom(trimmedCode);
              } else {
                onCreateRoom(activeOnlineMode, compFormat, roomHardMode, compAttacks);
              }
            }}
          >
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

            <div className="format-picker" role="group" aria-label="Dificuldade da sala">
              <button
                type="button"
                className={`format-pill ${!roomHardMode ? 'is-active' : ''}`}
                onClick={() => onChangeRoomHardMode(false)}
              >
                Padrão
              </button>
              <button
                type="button"
                className={`format-pill ${roomHardMode ? 'is-active is-hard' : ''}`}
                onClick={() => onChangeRoomHardMode(true)}
              >
                🔥 Hard (Duplas ×2)
              </button>
            </div>

            {!isCoop && (
              <button
                type="button"
                className="ghost-btn full-width attack-options-trigger"
                onClick={() => setAttacksModalOpen(true)}
              >
                <span>⚔️ Opções de ataque</span>
                <span className="attack-count-pill">
                  {enabledAttackCount}/{ATTACK_ITEMS.length}
                </span>
              </button>
            )}

            <label className="field-label">
              Código da sala (opcional — vazio cria nova)
              <input
                type="text"
                className="text-input code-input"
                maxLength={6}
                placeholder="CÓDIGO"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              />
            </label>

            {error && <div className="error-banner">{error}</div>}

            <button type="submit" className="primary-btn full-width" disabled={connecting}>
              {connecting ? 'Conectando...' : 'Criar ou entrar sala'}
            </button>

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
          </form>
        )}
      </div>

      {attacksModalOpen && (
        <div
          className="modal-backdrop attack-submodal-backdrop"
          onClick={(e) => {
            e.stopPropagation();
            setAttacksModalOpen(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-label="Opções de ataque competitivo"
        >
          <div className="modal-card rules-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>⚔️ Opções de Ataque</h2>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setAttacksModalOpen(false)}
                aria-label="Fechar opções de ataque"
              >
                ✕
              </button>
            </div>

            <div className="attack-toggle-list">
              {ATTACK_ITEMS.map((item) => {
                const enabled = compAttacks[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    className={`attack-toggle-row ${enabled ? 'is-on' : 'is-off'}`}
                    onClick={() => toggleAttack(item.key)}
                  >
                    <div className="attack-toggle-copy">
                      <span className="attack-toggle-title">
                        {item.icon} {item.title}
                      </span>
                      <span className="attack-toggle-desc">{item.desc}</span>
                    </div>
                    <span className={`attack-switch-pill ${enabled ? 'is-on' : ''}`}>
                      {enabled ? 'ON' : 'OFF'}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="attack-modal-footer">
              <button
                type="button"
                className="ghost-btn"
                onClick={() => setAllAttacks(enabledAttackCount < ATTACK_ITEMS.length)}
              >
                {enabledAttackCount < ATTACK_ITEMS.length ? 'Ativar todos' : 'Desativar todos'}
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => setAttacksModalOpen(false)}
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
