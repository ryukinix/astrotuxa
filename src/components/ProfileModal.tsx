import React, { useState } from 'react';
import type { ProfileStats } from '../game/storage';
import { loadDailyHistory } from '../game/daily';
import { getStarSystemForSupernovas } from '../game/starSystems';

interface ProfileModalProps {
  open: boolean;
  bestScore: number;
  hardBestScore: number;
  dailyStreak: number;
  puzzlesSolvedCount: number;
  totalPuzzlesCount: number;
  stats: ProfileStats;
  onOpenStats?: () => void;
  onClose: () => void;
}

interface AchievementDef {
  id: string;
  icon: string;
  title: string;
  desc: string;
  unlocked: boolean;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  open,
  bestScore,
  hardBestScore,
  dailyStreak,
  puzzlesSolvedCount,
  totalPuzzlesCount,
  stats,
  onOpenStats,
  onClose,
}) => {
  const [tab, setTab] = useState<'overview' | 'history'>('overview');

  if (!open) return null;

  const history = loadDailyHistory();
  const furthestSector = getStarSystemForSupernovas(stats.maxSupernovasInRun);

  const achievements: AchievementDef[] = [
    {
      id: 'supernova',
      icon: '💥',
      title: 'Primeira Supernova',
      desc: 'Detone sua primeira Supernova 3×3',
      unlocked: stats.totalSupernovas >= 1,
    },
    {
      id: 'constellation',
      icon: '✦',
      title: 'Arquiteto de Constelações',
      desc: 'Forme 5 Constelações (4+ peças)',
      unlocked: stats.totalConstellations >= 5,
    },
    {
      id: 'cross',
      icon: '✚',
      title: 'Mestre da Cruz ×2',
      desc: 'Faça uma Constelação de 5+ peças',
      unlocked: stats.crossCount >= 1,
    },
    {
      id: 'combo',
      icon: '⚡',
      title: 'Reação em Cadeia',
      desc: 'Alcance um Combo ×3 ou maior',
      unlocked: stats.maxCombo >= 3,
    },
    {
      id: 'galactic',
      icon: '✵',
      title: 'Núcleo Galáctico',
      desc: 'Alcance 6+ Supernovas em uma partida',
      unlocked: stats.maxSupernovasInRun >= 6,
    },
    {
      id: 'hard-master',
      icon: '🔥',
      title: 'Mestre do Hard Mode',
      desc: 'Faça 500+ pontos no Hard Mode',
      unlocked: hardBestScore >= 500,
    },
    {
      id: 'daily-streak',
      icon: '📅',
      title: 'Astrônomo Fiel',
      desc: 'Alcance 3+ dias seguidos no Diário',
      unlocked: dailyStreak >= 3,
    },
    {
      id: 'puzzles',
      icon: '🧩',
      title: 'Estrategista Cósmico',
      desc: `Resolva todos os ${totalPuzzlesCount} Desafios`,
      unlocked: puzzlesSolvedCount >= totalPuzzlesCount,
    },
  ];

  const unlockedCount = achievements.filter((a) => a.unlocked).length;

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-card profile-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>🏆 Perfil Cósmico</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            ✕
          </button>
        </div>

        <div className="daily-modal-tabs" role="tablist">
          <button
            type="button"
            className={`daily-modal-tab ${tab === 'overview' ? 'active' : ''}`}
            onClick={() => setTab('overview')}
          >
            Recordes & Conquistas
          </button>
          <button
            type="button"
            className={`daily-modal-tab ${tab === 'history' ? 'active' : ''}`}
            onClick={() => setTab('history')}
          >
            📅 Histórico Diário
          </button>
        </div>

        {tab === 'overview' ? (
          <>
            <div className="profile-stats-grid">
              <div className="profile-stat-box">
                <span className="profile-stat-label">Recorde Padrão</span>
                <strong className="profile-stat-val">{bestScore.toLocaleString('pt-BR')}</strong>
              </div>
              <div className="profile-stat-box is-hard">
                <span className="profile-stat-label">🔥 Recorde Hard</span>
                <strong className="profile-stat-val">{hardBestScore.toLocaleString('pt-BR')}</strong>
              </div>
              <div className="profile-stat-box">
                <span className="profile-stat-label">Streak Diário</span>
                <strong className="profile-stat-val">🔥 {dailyStreak}d</strong>
              </div>
              <div className="profile-stat-box">
                <span className="profile-stat-label">Supernovas</span>
                <strong className="profile-stat-val">💥 {stats.totalSupernovas}</strong>
              </div>
              <div className="profile-stat-box">
                <span className="profile-stat-label">Maior Combo</span>
                <strong className="profile-stat-val">×{Math.max(1, stats.maxCombo)}</strong>
              </div>
              <div className="profile-stat-box">
                <span className="profile-stat-label">Setor Máximo</span>
                <strong className="profile-stat-val profile-stat-sm">
                  {furthestSector.icon} {furthestSector.name}
                </strong>
              </div>
            </div>

            <h3 className="profile-section-title">
              Conquistas ({unlockedCount}/{achievements.length})
            </h3>
            <div className="achievements-grid">
              {achievements.map((a) => (
                <div key={a.id} className={`achievement-item ${a.unlocked ? 'is-unlocked' : ''}`}>
                  <span className="achievement-icon" aria-hidden="true">
                    {a.unlocked ? a.icon : '🔒'}
                  </span>
                  <div className="achievement-copy">
                    <strong>{a.title}</strong>
                    <span>{a.desc}</span>
                  </div>
                </div>
              ))}
            </div>
          </>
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

        {onOpenStats && (
          <div className="profile-global-stats-footer">
            <button
              type="button"
              className="ghost-btn profile-global-stats-btn"
              onClick={() => {
                onClose();
                onOpenStats();
              }}
            >
              📊 Estatísticas Globais
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
