import React, { useEffect, useState } from 'react';
import {
  fetchDailyLeaderboard,
  loadDailyHistory,
  submitDailyScore,
  type DailyChallengeInfo,
  type DailyHistoryEntry,
  type DailyLeaderboardEntry,
} from '../game/daily';
import { pickRandomAstronomyName } from '../game/astronomyNames';

interface DailyLeaderboardModalProps {
  open: boolean;
  dailyInfo: DailyChallengeInfo;
  currentScore: number;
  dailyBest: number;
  supernovas: number;
  moves: number;
  defaultName: string;
  onNameChange: (name: string) => void;
  onClose: () => void;
}

export const DailyLeaderboardModal: React.FC<DailyLeaderboardModalProps> = ({
  open,
  dailyInfo,
  currentScore,
  dailyBest,
  supernovas,
  moves,
  defaultName,
  onNameChange,
  onClose,
}) => {
  const [tab, setTab] = useState<'top10' | 'history'>('top10');
  const [entries, setEntries] = useState<DailyLeaderboardEntry[]>([]);
  const [history, setHistory] = useState<DailyHistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitStatus, setSubmitStatus] = useState<string | null>(null);
  const [name, setName] = useState(defaultName);

  useEffect(() => {
    setName(defaultName);
  }, [defaultName]);

  useEffect(() => {
    if (!open) return;
    setSubmitStatus(null);
    setHistory(loadDailyHistory());
    setLoading(true);
    void fetchDailyLeaderboard(dailyInfo.dateKey).then((list) => {
      setEntries(list);
      setLoading(false);
    });
  }, [open, dailyInfo.dateKey]);

  if (!open) return null;

  const submittableScore = Math.max(currentScore, dailyBest);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittableScore <= 0 || submitting) return;
    const cleanName = name.trim() || pickRandomAstronomyName();
    onNameChange(cleanName);
    setSubmitting(true);
    setSubmitStatus(null);
    const updated = await submitDailyScore(dailyInfo.dateKey, {
      name: cleanName,
      score: submittableScore,
      supernovas,
      moves,
    });
    setSubmitting(false);
    if (updated) {
      setEntries(updated);
      setSubmitStatus('Pontuação registrada no Top 10!');
    } else {
      setSubmitStatus('Não foi possível enviar agora.');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card daily-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>✦ Diário #{dailyInfo.dayNumber}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </div>

        <div className="daily-modal-tabs" role="tablist">
          <button
            type="button"
            className={`daily-modal-tab ${tab === 'top10' ? 'active' : ''}`}
            onClick={() => setTab('top10')}
          >
            🏆 Top 10 Hoje
          </button>
          <button
            type="button"
            className={`daily-modal-tab ${tab === 'history' ? 'active' : ''}`}
            onClick={() => {
              setHistory(loadDailyHistory());
              setTab('history');
            }}
          >
            📅 Meu Histórico
          </button>
        </div>

        {tab === 'top10' ? (
          <div className="daily-leaderboard-panel">
            {submittableScore > 0 && (
              <form className="daily-submit-form" onSubmit={handleSubmit}>
                <div className="name-input-row">
                  <input
                    type="text"
                    maxLength={16}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Seu apelido"
                    aria-label="Apelido para o ranking"
                  />
                  <button
                    type="button"
                    className="shuffle-name-btn"
                    title="Sortear nome astronômico"
                    onClick={() => setName(pickRandomAstronomyName(name))}
                  >
                    🎲
                  </button>
                  <button type="submit" className="primary-btn compact-submit-btn" disabled={submitting}>
                    {submitting ? '...' : `Enviar ${submittableScore.toLocaleString('pt-BR')}`}
                  </button>
                </div>
                {submitStatus && <p className="daily-submit-status">{submitStatus}</p>}
              </form>
            )}

            {loading ? (
              <p className="daily-empty-note">Carregando ranking...</p>
            ) : entries.length === 0 ? (
              <p className="daily-empty-note">
                Nenhuma pontuação registrada hoje ainda. Seja o primeiro no Top 10!
              </p>
            ) : (
              <ol className="daily-rank-list">
                {entries.map((entry, idx) => (
                  <li key={`${entry.name}-${idx}`} className="daily-rank-row">
                    <span className="daily-rank-pos">#{idx + 1}</span>
                    <span className="daily-rank-name">{entry.name}</span>
                    <span className="daily-rank-meta">💥×{entry.supernovas}</span>
                    <strong className="daily-rank-score">
                      {entry.score.toLocaleString('pt-BR')}
                    </strong>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ) : (
          <div className="daily-history-panel">
            {history.length === 0 ? (
              <p className="daily-empty-note">
                Você ainda não registrou nenhuma partida no modo Diário.
              </p>
            ) : (
              <ul className="daily-rank-list">
                {history.map((item) => (
                  <li key={item.dateKey} className="daily-rank-row">
                    <span className="daily-rank-pos">#{item.dayNumber}</span>
                    <span className="daily-rank-name">{item.dateKey}</span>
                    <span className="daily-rank-meta">💥×{item.supernovas}</span>
                    <strong className="daily-rank-score">
                      {item.bestScore.toLocaleString('pt-BR')}
                    </strong>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
