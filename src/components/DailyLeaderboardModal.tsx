import React, { useEffect, useRef, useState } from 'react';
import {
  fetchDailyLeaderboard,
  getDailyModifierTags,
  submitDailyScore,
  type DailyChallengeInfo,
  type DailyLeaderboardEntry,
} from '../game/daily';
import { pickRandomAstronomyName } from '../game/astronomyNames';

interface DailyLeaderboardModalProps {
  open: boolean;
  dailyInfo: DailyChallengeInfo;
  clientId: string;
  currentScore: number;
  dailyBest: number;
  supernovas: number;
  moves: number;
  defaultName: string;
  onNameChange: (name: string) => void;
  onSynced?: (name: string, score: number) => void;
  onClose: () => void;
}

export const DailyLeaderboardModal: React.FC<DailyLeaderboardModalProps> = ({
  open,
  dailyInfo,
  clientId,
  currentScore,
  dailyBest,
  supernovas,
  moves,
  defaultName,
  onNameChange,
  onSynced,
  onClose,
}) => {
  const [entries, setEntries] = useState<DailyLeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [draftName, setDraftName] = useState(defaultName);

  const bestScoreToday = Math.max(currentScore, dailyBest);
  const latestPropsRef = useRef({
    bestScoreToday,
    clientId,
    defaultName,
    moves,
    supernovas,
    onSynced,
  });
  latestPropsRef.current = {
    bestScoreToday,
    clientId,
    defaultName,
    moves,
    supernovas,
    onSynced,
  };

  useEffect(() => {
    setDraftName(defaultName);
  }, [defaultName]);

  useEffect(() => {
    if (!open) {
      setEditingName(false);
      setStatusMessage(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setStatusMessage(null);

    const loadAndSync = async () => {
      const snap = latestPropsRef.current;
      if (snap.bestScoreToday > 0) {
        const cleanName = snap.defaultName.trim() || pickRandomAstronomyName();
        const synced = await submitDailyScore(dailyInfo.dateKey, {
          name: cleanName,
          score: snap.bestScoreToday,
          supernovas: snap.supernovas,
          moves: snap.moves,
          clientId: snap.clientId,
        });
        if (!cancelled && synced) {
          setEntries(synced);
          setLoading(false);
          snap.onSynced?.(cleanName, snap.bestScoreToday);
          return;
        }
      }
      const list = await fetchDailyLeaderboard(dailyInfo.dateKey);
      if (!cancelled) {
        setEntries(list);
        setLoading(false);
      }
    };

    void loadAndSync();
    return () => {
      cancelled = true;
    };
  }, [open, dailyInfo.dateKey]);

  if (!open) return null;

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingName) return;
    const cleanName = draftName.trim() || pickRandomAstronomyName();
    const prevName = defaultName;
    onNameChange(cleanName);
    setDraftName(cleanName);
    setSavingName(true);
    setStatusMessage(null);

    const updated = await submitDailyScore(dailyInfo.dateKey, {
      name: cleanName,
      previousName: prevName,
      score: bestScoreToday,
      supernovas,
      moves,
      clientId,
    });

    setSavingName(false);
    setEditingName(false);
    if (updated) {
      setEntries(updated);
      if (bestScoreToday > 0) {
        onSynced?.(cleanName, bestScoreToday);
      }
      setStatusMessage('Apelido atualizado!');
    } else {
      setStatusMessage('Apelido salvo localmente.');
    }
  };

  const normalizedSelf = defaultName.trim().toLocaleLowerCase('pt-BR');

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card daily-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>🏆 Top 10 • Diário #{dailyInfo.dayNumber}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </div>

        <div className="daily-leaderboard-panel">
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

          <div className="daily-identity-box">
            {!editingName ? (
              <div className="daily-identity-bar">
                <div className="daily-identity-info">
                  <span className="daily-identity-label">Você:</span>
                  <strong className="daily-identity-name">{defaultName}</strong>
                  {bestScoreToday > 0 && (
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
          ) : entries.length === 0 ? (
            <p className="daily-empty-note">
              Nenhuma pontuação registrada hoje ainda. Jogue o Diário para estrear no Top 10!
            </p>
          ) : (
            <ol className="daily-rank-list">
              {entries.map((entry, idx) => {
                const isSelf =
                  normalizedSelf.length > 0 &&
                  entry.name.toLocaleLowerCase('pt-BR') === normalizedSelf;
                return (
                  <li
                    key={`${entry.name}-${idx}`}
                    className={`daily-rank-row ${isSelf ? 'is-self' : ''}`}
                  >
                    <span className="daily-rank-pos">#{idx + 1}</span>
                    <span className="daily-rank-name">{entry.name}</span>
                    <span className="daily-rank-meta">💥×{entry.supernovas}</span>
                    <strong className="daily-rank-score">
                      {entry.score.toLocaleString('pt-BR')}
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
