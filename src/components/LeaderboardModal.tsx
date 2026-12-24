import React, { useEffect, useRef, useState } from 'react';
import { ADVENTURE_STAGES } from '../game/adventure';
import { pickRandomAstronomyName } from '../game/astronomyNames';
import {
  fetchDailyLeaderboardView,
  getDailyModifierTags,
  submitDailyScoreView,
  type DailyChallengeInfo,
} from '../game/daily';
import {
  ADVENTURE_OVERALL_ID,
  computeAdventureTotals,
  fetchAdventureOverallLeaderboard,
  fetchAdventureStageLeaderboard,
  fetchSoloLeaderboard,
  renameAcrossLeaderboards,
  submitAdventureOverallLeaderboard,
  submitAdventureStageLeaderboard,
  submitSoloLeaderboard,
  type AdventureOverallEntry,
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
  activeStageId: string | null;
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
  | { kind: 'adventure-stage'; entry: AdventureStageLeaderboardEntry }
  | { kind: 'adventure-overall'; entry: AdventureOverallEntry };

interface BoardState {
  rows: ActiveRow[];
  totalPlayers: number;
  selfRank: number | null;
  selfRow: ActiveRow | null;
}

const EMPTY_BOARD: BoardState = {
  rows: [],
  totalPlayers: 0,
  selfRank: null,
  selfRow: null,
};

export const LeaderboardModal: React.FC<LeaderboardModalProps> = ({
  open,
  initialTab,
  initialSoloHard,
  activeStageId,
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
  const [selectedStageId, setSelectedStageId] = useState<string>(ADVENTURE_OVERALL_ID);

  const [boardState, setBoardState] = useState<BoardState>(EMPTY_BOARD);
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
  // Adventure opens on Overall campaign ranking (sum of stars & points), with per-stage selector right below.
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setActiveTab(initialTab);
      setSoloBoard(initialSoloHard ? 'solo-hard' : 'solo');
      setSelectedStageId(ADVENTURE_OVERALL_ID);
      setEditingName(false);
      setStatusMessage(null);
    } else if (!open && prevOpenRef.current) {
      setEditingName(false);
      setStatusMessage(null);
    }
    prevOpenRef.current = open;
  }, [open, initialTab, initialSoloHard]);

  // Load and auto-sync the currently displayed leaderboard tab.
  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setLoading(true);
    setStatusMessage(null);

    const loadCurrentBoard = async () => {
      const snap = latestPropsRef.current;
      const cleanName = snap.defaultName.trim() || pickRandomAstronomyName();
      const lookup = { clientId: snap.clientId, name: cleanName };

      if (activeTab === 'daily') {
        let view =
          snap.dailyBest.score > 0
            ? await submitDailyScoreView(dailyInfo.dateKey, {
                name: cleanName,
                score: snap.dailyBest.score,
                supernovas: snap.dailyBest.supernovas,
                moves: snap.dailyBest.moves,
                clientId: snap.clientId,
              })
            : null;
        if (view && snap.dailyBest.score > 0) {
          snap.onSynced?.(`daily:${dailyInfo.dateKey}`, cleanName, snap.dailyBest.score);
        }
        if (!view) {
          view = await fetchDailyLeaderboardView(dailyInfo.dateKey, lookup);
        }
        if (!cancelled) {
          setBoardState({
            rows: view.entries.map((entry) => ({ kind: 'score', entry })),
            totalPlayers: view.totalPlayers,
            selfRank: view.selfRank,
            selfRow: view.selfEntry ? { kind: 'score', entry: view.selfEntry } : null,
          });
          setLoading(false);
        }
        return;
      }

      if (activeTab === 'solo') {
        const best = soloBoard === 'solo-hard' ? snap.hardBest : snap.soloBest;
        let view =
          best.score > 0
            ? await submitSoloLeaderboard(soloBoard, {
                name: cleanName,
                score: best.score,
                supernovas: best.supernovas,
                moves: best.moves,
                clientId: snap.clientId,
              })
            : null;
        if (view && best.score > 0) {
          snap.onSynced?.(soloBoard, cleanName, best.score);
        }
        if (!view) {
          view = await fetchSoloLeaderboard(soloBoard, lookup);
        }
        if (!cancelled) {
          setBoardState({
            rows: view.entries.map((entry) => ({ kind: 'score', entry })),
            totalPlayers: view.totalPlayers,
            selfRank: view.selfRank,
            selfRow: view.selfEntry ? { kind: 'score', entry: view.selfEntry } : null,
          });
          setLoading(false);
        }
        return;
      }

      // Adventure: Overall campaign ranking (sum of stars & points) OR per-stage ranking
      if (selectedStageId === ADVENTURE_OVERALL_ID) {
        const totals = computeAdventureTotals(snap.adventureProgress);
        let view =
          totals.totalScore > 0 || totals.totalStars > 0
            ? await submitAdventureOverallLeaderboard({
                name: cleanName,
                score: totals.totalScore,
                stars: totals.totalStars,
                stagesCompleted: totals.stagesCompleted,
                clientId: snap.clientId,
              })
            : null;
        if (view && (totals.totalScore > 0 || totals.totalStars > 0)) {
          snap.onSynced?.('adventure:overall', cleanName, totals.totalScore);
        }
        if (!view) {
          view = await fetchAdventureOverallLeaderboard(lookup);
        }
        if (!cancelled) {
          setBoardState({
            rows: view.entries.map((entry) => ({ kind: 'adventure-overall', entry })),
            totalPlayers: view.totalPlayers,
            selfRank: view.selfRank,
            selfRow: view.selfEntry ? { kind: 'adventure-overall', entry: view.selfEntry } : null,
          });
          setLoading(false);
        }
        return;
      }

      const stageProgress = snap.adventureProgress[selectedStageId];
      let view =
        stageProgress?.completed && stageProgress.bestScore > 0
          ? await submitAdventureStageLeaderboard(selectedStageId, {
              name: cleanName,
              score: stageProgress.bestScore,
              stars: stageProgress.stars,
              moves: 0,
              clientId: snap.clientId,
            })
          : null;
      if (view && stageProgress?.completed && stageProgress.bestScore > 0) {
        snap.onSynced?.(`adventure:${selectedStageId}`, cleanName, stageProgress.bestScore);
      }
      if (!view) {
        view = await fetchAdventureStageLeaderboard(selectedStageId, lookup);
      }
      if (!cancelled) {
        setBoardState({
          rows: view.entries.map((entry) => ({ kind: 'adventure-stage', entry })),
          totalPlayers: view.totalPlayers,
          selfRank: view.selfRank,
          selfRow: view.selfEntry ? { kind: 'adventure-stage', entry: view.selfEntry } : null,
        });
        setLoading(false);
      }
    };

    void loadCurrentBoard();
    return () => {
      cancelled = true;
    };
  }, [open, activeTab, soloBoard, selectedStageId, dailyInfo.dateKey]);

  if (!open) return null;

  const { rows, totalPlayers, selfRank, selfRow } = boardState;
  const adventureTotals = computeAdventureTotals(adventureProgress);

  const hasSavedRecordOnActiveBoard = (() => {
    if (activeTab === 'daily') return dailyBest.score > 0;
    if (activeTab === 'solo') {
      return (soloBoard === 'solo-hard' ? hardBest.score : soloBest.score) > 0;
    }
    if (selectedStageId === ADVENTURE_OVERALL_ID) {
      return adventureTotals.totalScore > 0 || adventureTotals.totalStars > 0;
    }
    const stageProg = adventureProgress[selectedStageId];
    return Boolean(stageProg?.completed && stageProg.bestScore > 0);
  })();

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingName) return;
    const cleanName = draftName.trim() || pickRandomAstronomyName();
    const prevName = defaultName;
    const lookup = { clientId, name: cleanName };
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

    let refreshed = false;
    if (activeTab === 'daily') {
      const view =
        dailyBest.score > 0
          ? await submitDailyScoreView(dailyInfo.dateKey, {
              name: cleanName,
              previousName: prevName,
              score: dailyBest.score,
              supernovas: dailyBest.supernovas,
              moves: dailyBest.moves,
              clientId,
            })
          : await fetchDailyLeaderboardView(dailyInfo.dateKey, lookup);
      if (view) {
        setBoardState({
          rows: view.entries.map((entry) => ({ kind: 'score', entry })),
          totalPlayers: view.totalPlayers,
          selfRank: view.selfRank,
          selfRow: view.selfEntry ? { kind: 'score', entry: view.selfEntry } : null,
        });
        if (dailyBest.score > 0) {
          onSynced?.(`daily:${dailyInfo.dateKey}`, cleanName, dailyBest.score);
        }
        refreshed = true;
      }
    } else if (activeTab === 'solo') {
      const best = soloBoard === 'solo-hard' ? hardBest : soloBest;
      const view =
        best.score > 0
          ? await submitSoloLeaderboard(soloBoard, {
              name: cleanName,
              previousName: prevName,
              score: best.score,
              supernovas: best.supernovas,
              moves: best.moves,
              clientId,
            })
          : await fetchSoloLeaderboard(soloBoard, lookup);
      if (view) {
        setBoardState({
          rows: view.entries.map((entry) => ({ kind: 'score', entry })),
          totalPlayers: view.totalPlayers,
          selfRank: view.selfRank,
          selfRow: view.selfEntry ? { kind: 'score', entry: view.selfEntry } : null,
        });
        if (best.score > 0) {
          onSynced?.(soloBoard, cleanName, best.score);
        }
        refreshed = true;
      }
    } else if (selectedStageId === ADVENTURE_OVERALL_ID) {
      const view =
        adventureTotals.totalScore > 0 || adventureTotals.totalStars > 0
          ? await submitAdventureOverallLeaderboard({
              name: cleanName,
              previousName: prevName,
              score: adventureTotals.totalScore,
              stars: adventureTotals.totalStars,
              stagesCompleted: adventureTotals.stagesCompleted,
              clientId,
            })
          : await fetchAdventureOverallLeaderboard(lookup);
      if (view) {
        setBoardState({
          rows: view.entries.map((entry) => ({ kind: 'adventure-overall', entry })),
          totalPlayers: view.totalPlayers,
          selfRank: view.selfRank,
          selfRow: view.selfEntry ? { kind: 'adventure-overall', entry: view.selfEntry } : null,
        });
        if (adventureTotals.totalScore > 0 || adventureTotals.totalStars > 0) {
          onSynced?.('adventure:overall', cleanName, adventureTotals.totalScore);
        }
        refreshed = true;
      }
    } else {
      const stageProg = adventureProgress[selectedStageId];
      const view =
        stageProg?.completed && stageProg.bestScore > 0
          ? await submitAdventureStageLeaderboard(selectedStageId, {
              name: cleanName,
              previousName: prevName,
              score: stageProg.bestScore,
              stars: stageProg.stars,
              moves: 0,
              clientId,
            })
          : await fetchAdventureStageLeaderboard(selectedStageId, lookup);
      if (view) {
        setBoardState({
          rows: view.entries.map((entry) => ({ kind: 'adventure-stage', entry })),
          totalPlayers: view.totalPlayers,
          selfRank: view.selfRank,
          selfRow: view.selfEntry ? { kind: 'adventure-stage', entry: view.selfEntry } : null,
        });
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
  const activeStageObj =
    ADVENTURE_STAGES.find((s) => s.id === selectedStageId) ?? ADVENTURE_STAGES[0];
  const emptyNote =
    activeTab === 'daily'
      ? 'Nenhuma pontuação registrada hoje ainda. Jogue o Diário para estrear no ranking!'
      : activeTab === 'solo'
        ? soloBoard === 'solo-hard'
          ? 'Nenhuma pontuação no Solo Hard ainda. Ative 🔥 Hard e estreie no ranking!'
          : 'Nenhuma pontuação no Solo ainda. Jogue para estrear no ranking!'
        : selectedStageId === ADVENTURE_OVERALL_ID
          ? 'Nenhuma campanha registrada ainda. Conclua fases na Aventura para estrear no ranking geral!'
          : `Nenhuma vitória registrada em ${activeStageObj.icon} ${activeStageObj.name} ainda. Conclua a fase para estrear no ranking!`;

  const showPinnedSelfRow = selfRank !== null && selfRank > rows.length && selfRow !== null;

  const renderRankRow = (row: ActiveRow, rankNum: number, isSelf: boolean, key: string) => (
    <li key={key} className={`daily-rank-row ${isSelf ? 'is-self' : ''}`}>
      <span className="daily-rank-pos">#{rankNum}</span>
      <span className="daily-rank-name">{row.entry.name}</span>
      {row.kind === 'adventure-overall' ? (
        <span
          className="daily-rank-meta adventure-rank-stars"
          aria-label={`${row.entry.stars} estrelas`}
        >
          ★{row.entry.stars}
        </span>
      ) : row.kind === 'adventure-stage' ? (
        <span
          className="daily-rank-meta adventure-rank-stars"
          aria-label={`${row.entry.stars} estrelas`}
        >
          {'★'.repeat(row.entry.stars)}
        </span>
      ) : (
        <span className="daily-rank-meta">💥×{row.entry.supernovas}</span>
      )}
      <strong className="daily-rank-score">{row.entry.score.toLocaleString('pt-BR')}</strong>
    </li>
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card daily-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>🏆 Ranking</h2>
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
                Ver:
              </label>
              <select
                id="adventure-rank-stage"
                className="adventure-stage-select"
                value={selectedStageId}
                onChange={(e) => setSelectedStageId(e.target.value)}
              >
                <option value={ADVENTURE_OVERALL_ID}>
                  🌌 Geral da Campanha
                  {adventureTotals.totalStars > 0 ? ` • ★${adventureTotals.totalStars}/45` : ''}
                </option>
                {ADVENTURE_STAGES.map((stage, idx) => {
                  const prog = adventureProgress[stage.id];
                  const isCurrent = activeStageId === stage.id ? ' (atual)' : '';
                  const starTag = prog?.completed ? ` • ${'★'.repeat(prog.stars)}` : '';
                  return (
                    <option key={stage.id} value={stage.id}>
                      {idx + 1}. {stage.icon} {stage.name}
                      {isCurrent}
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
                  {selfRank !== null && totalPlayers > 0 ? (
                    <span className="daily-rank-pill" title="Sua posição neste ranking">
                      #{selfRank} de {totalPlayers}
                    </span>
                  ) : (
                    hasSavedRecordOnActiveBoard && (
                      <span
                        className="daily-saved-tag"
                        title="Pontuação sincronizada automaticamente"
                      >
                        ✓ Salvo
                      </span>
                    )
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
            <>
              <ol className="daily-rank-list">
                {rows.map((row, idx) => {
                  const rankNum = idx + 1;
                  const isSelf =
                    selfRank !== null
                      ? rankNum === selfRank
                      : normalizedSelf.length > 0 &&
                        row.entry.name.toLocaleLowerCase('pt-BR') === normalizedSelf;
                  return renderRankRow(row, rankNum, isSelf, `${row.entry.name}-${idx}`);
                })}
              </ol>

              {showPinnedSelfRow && selfRow && selfRank !== null && (
                <div className="leaderboard-self-pinned">
                  <span className="leaderboard-self-divider">Sua posição</span>
                  <ol className="daily-rank-list is-pinned">
                    {renderRankRow(selfRow, selfRank, true, `self-${selfRank}`)}
                  </ol>
                </div>
              )}

              <p className="leaderboard-footer-note">
                {totalPlayers > rows.length
                  ? `Exibindo Top ${rows.length} de ${totalPlayers.toLocaleString('pt-BR')} jogadores`
                  : `${totalPlayers.toLocaleString('pt-BR')} ${totalPlayers === 1 ? 'jogador' : 'jogadores'} no ranking`}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
