import React, { useEffect, useRef, useState } from 'react';
import { ADVENTURE_STAGES } from '../game/adventure';
import { pickRandomAstronomyName } from '../game/astronomyNames';
import {
  fetchDailyLeaderboard,
  getDailyModifierTags,
  submitDailyScore,
  type DailyChallengeInfo,
  type DailyLeaderboardEntry,
} from '../game/daily';
import {
  fetchAdventureStageLeaderboard,
  fetchSoloLeaderboard,
  renameAcrossLeaderboards,
  submitAdventureStageLeaderboard,
  submitSoloLeaderboard,
  type AdventureStageLeaderboardEntry,
  type LeaderboardTab,
  type ScoreLeaderboardEntry,
  type SoloBoardId,
} from '../game/leaderboard';
import type { AdventureProgressMap } from '../game/storage';

interface LeaderboardModalProps {
  open: boolean;
  initialTab: LeaderboardTab;
  initialSoloHard: boolean;
  initialStageId: string;
  dailyInfo: DailyChallengeInfo;
  clientId: string;
  defaultName: string;
  soloBest: { score: number; supernovas: number; moves: number };
  hardBest: { score: number; supernovas: number; moves: number };
  dailyBest: { score: number; supernovas: number; moves: number };
  adventureProgress: AdventureProgressMap;
  onNameChange: (name: string) => void;
  onSynced?: (boardKey: string, name: string, score: number) => void;
  onClose: () => void;
}

type ActiveRow =
  | { kind: 'score'; entry: ScoreLeaderboardEntry }
  | { kind: 'adventure'; entry: AdventureStageLeaderboardEntry };

export const LeaderboardModal: React.FC<LeaderboardModalProps> = ({
  open,
  initialTab,
  initialSoloHard,
  initialStageId,
  dailyInfo,
  clientId,
  defaultName,
  soloBest,
  hardBest,
  dailyBest,
  adventureProgress,
  onNameChange,
  onSynced,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<LeaderboardTab>(initialTab);
  const [soloBoard, setSoloBoard] = useState<SoloBoardId>(initialSoloHard ? 'solo-hard' : 'solo');
  const [selectedStageId, setSelectedStageId] = useState<string>(initialStageId);

  const [rows, setRows] = useState<ActiveRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [draftName, setDraftName] = useState(defaultName);

  const prevOpenRef = useRef(false);

  const latestPropsRef = useRef({
    clientId,
    defaultName,
    soloBest,
    hardBest,
    dailyBest,
    adventureProgress,
    onSynced,
  });
  latestPropsRef.current = {
    clientId,
    defaultName,
    soloBest,
    hardBest,
    dailyBest,
    adventureProgress,
    onSynced,
  };

  useEffect(() => {
    setDraftName(defaultName);
  }, [defaultName]);

  // Synchronize initial tab/sub-selection on modal open transition.
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setActiveTab(initialTab);
      setSoloBoard(initialSoloHard ? 'solo-hard' : 'solo');
      setSelectedStageId(initialStageId);
      setEditingName(false);
      setStatusMessage(null);
    } else if (!open && prevOpenRef.current) {
      setEditingName(false);
      setStatusMessage(null);
    }
    prevOpenRef.current = open;
  }, [open, initialTab, initialSoloHard, initialStageId]);

  // Load and auto-sync the currently displayed leaderboard tab.
  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setLoading(true);
    setStatusMessage(null);

    const loadCurrentBoard = async () => {
      const snap = latestPropsRef.current;
      const cleanName = snap.defaultName.trim() || pickRandomAstronomyName();

      if (activeTab === 'daily') {
        let list: DailyLeaderboardEntry[] | null = null;
        if (snap.dailyBest.score > 0) {
          list = await submitDailyScore(dailyInfo.dateKey, {
            name: cleanName,
            score: snap.dailyBest.score,
            supernovas: snap.dailyBest.supernovas,
            moves: snap.dailyBest.moves,
            clientId: snap.clientId,
          });
          if (list) {
            snap.onSynced?.(`daily:${dailyInfo.dateKey}`, cleanName, snap.dailyBest.score);
          }
        }
        if (!list) {
          list = await fetchDailyLeaderboard(dailyInfo.dateKey);
        }
        if (!cancelled) {
          setRows(list.map((entry) => ({ kind: 'score', entry })));
          setLoading(false);
        }
        return;
      }

      if (activeTab === 'solo') {
        const best = soloBoard === 'solo-hard' ? snap.hardBest : snap.soloBest;
        let list: ScoreLeaderboardEntry[] | null = null;
        if (best.score > 0) {
          list = await submitSoloLeaderboard(soloBoard, {
            name: cleanName,
            score: best.score,
            supernovas: best.supernovas,
            moves: best.moves,
            clientId: snap.clientId,
          });
          if (list) {
            snap.onSynced?.(soloBoard, cleanName, best.score);
          }
        }
        if (!list) {
          list = await fetchSoloLeaderboard(soloBoard);
        }
        if (!cancelled) {
          setRows(list.map((entry) => ({ kind: 'score', entry })));
          setLoading(false);
        }
        return;
      }

      // Adventure per-stage leaderboard
      const stageProgress = snap.adventureProgress[selectedStageId];
      let list: AdventureStageLeaderboardEntry[] | null = null;
      if (stageProgress?.completed && stageProgress.bestScore > 0) {
        list = await submitAdventureStageLeaderboard(selectedStageId, {
          name: cleanName,
          score: stageProgress.bestScore,
          stars: stageProgress.stars,
          moves: 0,
          clientId: snap.clientId,
        });
        if (list) {
          snap.onSynced?.(`adventure:${selectedStageId}`, cleanName, stageProgress.bestScore);
        }
      }
      if (!list) {
        list = await fetchAdventureStageLeaderboard(selectedStageId);
      }
      if (!cancelled) {
        setRows(list.map((entry) => ({ kind: 'adventure', entry })));
        setLoading(false);
      }
    };

    void loadCurrentBoard();
    return () => {
      cancelled = true;
    };
  }, [open, activeTab, soloBoard, selectedStageId, dailyInfo.dateKey]);

  if (!open) return null;

  const hasSavedRecordOnActiveBoard = (() => {
    if (activeTab === 'daily') return dailyBest.score > 0;
    if (activeTab === 'solo') {
      return (soloBoard === 'solo-hard' ? hardBest.score : soloBest.score) > 0;
    }
    const stageProg = adventureProgress[selectedStageId];
    return Boolean(stageProg?.completed && stageProg.bestScore > 0);
  })();

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingName) return;
    const cleanName = draftName.trim() || pickRandomAstronomyName();
    const prevName = defaultName;
    onNameChange(cleanName);
    setDraftName(cleanName);
    setSavingName(true);
    setStatusMessage(null);

    const renamed = await renameAcrossLeaderboards({
      name: cleanName,
      previousName: prevName,
      clientId,
      dateKey: dailyInfo.dateKey,
    });

    // Refresh the currently visible board immediately with the new name
    let refreshed = false;
    if (activeTab === 'daily') {
      const list =
        dailyBest.score > 0
          ? await submitDailyScore(dailyInfo.dateKey, {
              name: cleanName,
              previousName: prevName,
              score: dailyBest.score,
              supernovas: dailyBest.supernovas,
              moves: dailyBest.moves,
              clientId,
            })
          : await fetchDailyLeaderboard(dailyInfo.dateKey);
      if (list) {
        setRows(list.map((entry) => ({ kind: 'score', entry })));
        if (dailyBest.score > 0) {
          onSynced?.(`daily:${dailyInfo.dateKey}`, cleanName, dailyBest.score);
        }
        refreshed = true;
      }
    } else if (activeTab === 'solo') {
      const best = soloBoard === 'solo-hard' ? hardBest : soloBest;
      const list =
        best.score > 0
          ? await submitSoloLeaderboard(soloBoard, {
              name: cleanName,
              previousName: prevName,
              score: best.score,
              supernovas: best.supernovas,
              moves: best.moves,
              clientId,
            })
          : await fetchSoloLeaderboard(soloBoard);
      if (list) {
        setRows(list.map((entry) => ({ kind: 'score', entry })));
        if (best.score > 0) {
          onSynced?.(soloBoard, cleanName, best.score);
        }
        refreshed = true;
      }
    } else {
      const stageProg = adventureProgress[selectedStageId];
      const list =
        stageProg?.completed && stageProg.bestScore > 0
          ? await submitAdventureStageLeaderboard(selectedStageId, {
              name: cleanName,
              previousName: prevName,
              score: stageProg.bestScore,
              stars: stageProg.stars,
              moves: 0,
              clientId,
            })
          : await fetchAdventureStageLeaderboard(selectedStageId);
      if (list) {
        setRows(list.map((entry) => ({ kind: 'adventure', entry })));
        if (stageProg?.completed && stageProg.bestScore > 0) {
          onSynced?.(`adventure:${selectedStageId}`, cleanName, stageProg.bestScore);
        }
        refreshed = true;
      }
    }

    setSavingName(false);
    setEditingName(false);
    setStatusMessage(renamed || refreshed ? 'Apelido atualizado!' : 'Apelido salvo localmente.');
  };

  const normalizedSelf = defaultName.trim().toLocaleLowerCase('pt-BR');
  const activeStageObj = ADVENTURE_STAGES.find((s) => s.id === selectedStageId) ?? ADVENTURE_STAGES[0];
  const emptyNote =
    activeTab === 'daily'
      ? 'Nenhuma pontuação registrada hoje ainda. Jogue o Diário para estrear no Top 10!'
      : activeTab === 'solo'
        ? soloBoard === 'solo-hard'
          ? 'Nenhuma pontuação no Solo Hard ainda. Ative 🔥 Hard e estreie no Top 10!'
          : 'Nenhuma pontuação no Solo ainda. Jogue para estrear no Top 10!'
        : `Nenhuma vitória registrada em ${activeStageObj.icon} ${activeStageObj.name} ainda. Conclua a fase para estrear no Top 10!`;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card daily-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>🏆 Ranking Top 10</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </div>

        <div className="daily-leaderboard-panel">
          <div className="leaderboard-tabs" role="tablist" aria-label="Modo do ranking">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'solo'}
              className={`leaderboard-tab ${activeTab === 'solo' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('solo')}
            >
              Solo
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'adventure'}
              className={`leaderboard-tab ${activeTab === 'adventure' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('adventure')}
            >
              Aventura
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'daily'}
              className={`leaderboard-tab ${activeTab === 'daily' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('daily')}
            >
              Diário #{dailyInfo.dayNumber}
            </button>
          </div>

          {activeTab === 'solo' && (
            <div className="leaderboard-subtabs" role="group" aria-label="Dificuldade Solo">
              <button
                type="button"
                className={`leaderboard-subtab ${soloBoard === 'solo' ? 'is-active' : ''}`}
                onClick={() => setSoloBoard('solo')}
              >
                Clássico
              </button>
              <button
                type="button"
                className={`leaderboard-subtab is-hard ${soloBoard === 'solo-hard' ? 'is-active' : ''}`}
                onClick={() => setSoloBoard('solo-hard')}
              >
                🔥 Hard
              </button>
            </div>
          )}

          {activeTab === 'adventure' && (
            <div className="adventure-stage-picker">
              <label htmlFor="adventure-rank-stage" className="adventure-stage-picker-label">
                Fase:
              </label>
              <select
                id="adventure-rank-stage"
                className="adventure-stage-select"
                value={selectedStageId}
                onChange={(e) => setSelectedStageId(e.target.value)}
              >
                {ADVENTURE_STAGES.map((stage, idx) => {
                  const prog = adventureProgress[stage.id];
                  const starTag = prog?.completed ? ` • ${'★'.repeat(prog.stars)}` : '';
                  return (
                    <option key={stage.id} value={stage.id}>
                      {idx + 1}. {stage.icon} {stage.name}
                      {starTag}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {activeTab === 'daily' && (
            <div className="daily-phenomenon-card">
              <div className="daily-phenomenon-card-head">
                <span>{dailyInfo.phenomenon.icon}</span>
                <span>{dailyInfo.phenomenon.name}</span>
              </div>
              <p className="daily-phenomenon-card-desc">{dailyInfo.phenomenon.description}</p>
              <div className="daily-strip-tags">
                {getDailyModifierTags(dailyInfo).map((tag) => (
                  <span key={tag} className="adventure-mod-tag">
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="daily-identity-box">
            {!editingName ? (
              <div className="daily-identity-bar">
                <div className="daily-identity-info">
                  <span className="daily-identity-label">Você:</span>
                  <strong className="daily-identity-name">{defaultName}</strong>
                  {hasSavedRecordOnActiveBoard && (
                    <span className="daily-saved-tag" title="Pontuação sincronizada automaticamente">
                      ✓ Salvo
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="daily-rename-btn"
                  onClick={() => {
                    setDraftName(defaultName);
                    setEditingName(true);
                    setStatusMessage(null);
                  }}
                >
                  ✏️ Renomear
                </button>
              </div>
            ) : (
              <form className="daily-submit-form" onSubmit={handleRenameSubmit}>
                <div className="name-input-row">
                  <input
                    type="text"
                    maxLength={16}
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="Novo apelido"
                    aria-label="Novo apelido para o ranking"
                    autoFocus
                  />
                  <button
                    type="button"
                    className="shuffle-name-btn"
                    title="Sortear nome astronômico"
                    onClick={() => setDraftName(pickRandomAstronomyName(draftName))}
                  >
                    🎲
                  </button>
                  <button
                    type="submit"
                    className="primary-btn compact-submit-btn"
                    disabled={savingName}
                  >
                    {savingName ? '...' : 'Salvar'}
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => {
                      setDraftName(defaultName);
                      setEditingName(false);
                    }}
                    aria-label="Cancelar"
                  >
                    ✕
                  </button>
                </div>
              </form>
            )}
            {statusMessage && <p className="daily-submit-status">{statusMessage}</p>}
          </div>

          {loading ? (
            <p className="daily-empty-note">Carregando ranking...</p>
          ) : rows.length === 0 ? (
            <p className="daily-empty-note">{emptyNote}</p>
          ) : (
            <ol className="daily-rank-list">
              {rows.map((row, idx) => {
                const isSelf =
                  normalizedSelf.length > 0 &&
                  row.entry.name.toLocaleLowerCase('pt-BR') === normalizedSelf;
                return (
                  <li
                    key={`${row.entry.name}-${idx}`}
                    className={`daily-rank-row ${isSelf ? 'is-self' : ''}`}
                  >
                    <span className="daily-rank-pos">#{idx + 1}</span>
                    <span className="daily-rank-name">{row.entry.name}</span>
                    {row.kind === 'adventure' ? (
                      <span
                        className="daily-rank-meta adventure-rank-stars"
                        aria-label={`${row.entry.stars} estrelas`}
                      >
                        {'★'.repeat(row.entry.stars)}
                      </span>
                    ) : (
                      <span className="daily-rank-meta">💥×{row.entry.supernovas}</span>
                    )}
                    <strong className="daily-rank-score">
                      {row.entry.score.toLocaleString('pt-BR')}
                    </strong>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
};
