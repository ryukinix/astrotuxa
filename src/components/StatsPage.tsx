import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MODE_META,
  fetchGlobalStats,
  type GlobalStatsSummary,
  type ModeStatsSummary,
  type StatsMode,
} from '../game/telemetry';
import { ADVENTURE_STAGES } from '../game/adventure';

interface StatsPageProps {
  onBack: () => void;
}

type SortKey =
  | 'gamesStarted'
  | 'uniquePlayers'
  | 'continuityRate'
  | 'completionRate'
  | 'multiDayRate'
  | 'avgMoves';

type DailyMetricKey = 'gamesStarted' | 'uniquePlayers' | 'supernovas';

const SORT_OPTIONS: Array<{ key: SortKey; label: string }> = [
  { key: 'gamesStarted', label: 'Partidas' },
  { key: 'uniquePlayers', label: 'Jogadores' },
  { key: 'continuityRate', label: 'Continuidade' },
  { key: 'completionRate', label: 'Conclusão' },
  { key: 'multiDayRate', label: 'Retorno Multi-dia' },
  { key: 'avgMoves', label: 'Jogadas/Partida' },
];

function formatNumber(n: number): string {
  return Math.round(n).toLocaleString('pt-BR');
}

function formatPct(n: number): string {
  return `${n.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 1 })}%`;
}

function formatDuration(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  if (mins < 60) return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

function formatShortDay(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  return `${parts[2]}/${parts[1]}`;
}

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function modeLabel(mode: StatsMode): string {
  const meta = MODE_META[mode];
  return meta ? `${meta.icon} ${meta.label}` : mode;
}

export const StatsPage: React.FC<StatsPageProps> = ({ onBack }) => {
  const [data, setData] = useState<GlobalStatsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('gamesStarted');
  const [dailyMetric, setDailyMetric] = useState<DailyMetricKey>('gamesStarted');
  const [selectedDayIndex, setSelectedDayIndex] = useState<number | null>(null);

  const stageMap = useMemo(() => {
    const map = new Map<string, { name: string; icon: string }>();
    for (const st of ADVENTURE_STAGES) {
      map.set(st.id, { name: st.name, icon: st.icon });
    }
    return map;
  }, []);

  const loadStats = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const summary = await fetchGlobalStats();
      setData(summary);
    } catch {
      setError('Não foi possível carregar as estatísticas globais agora.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadStats(false);
  }, [loadStats]);

  const sortedModes = useMemo<ModeStatsSummary[]>(() => {
    if (!data) return [];
    return data.modes.slice().sort((a, b) => {
      const diff = b[sortKey] - a[sortKey];
      if (diff !== 0) return diff;
      return b.gamesStarted - a.gamesStarted;
    });
  }, [data, sortKey]);

  const dailyMax = useMemo(() => {
    if (!data) return 1;
    let maxVal = 0;
    for (const pt of data.daily) {
      const val = pt[dailyMetric];
      if (val > maxVal) maxVal = val;
    }
    return Math.max(1, maxVal);
  }, [data, dailyMetric]);

  const dailyTotal14d = useMemo(() => {
    if (!data) return 0;
    return data.daily.reduce((acc, pt) => acc + pt[dailyMetric], 0);
  }, [data, dailyMetric]);

  const activeDayPoint =
    data && selectedDayIndex !== null && data.daily[selectedDayIndex]
      ? data.daily[selectedDayIndex]
      : data
        ? data.daily[data.daily.length - 1]
        : null;

  return (
    <div className="app-shell stats-shell">
      <div className="starfield" aria-hidden="true" />

      <main className="stats-page">
        <header className="stats-header">
          <div className="stats-header-left">
            <div className="brand-heading">
              <h1 className="brand-title">ASTROTUXA</h1>
              <span className="stats-badge">ESTATÍSTICAS GLOBAIS</span>
            </div>
            {data && (
              <div className="stats-live-pill" aria-live="polite">
                <span className="stats-live-dot" aria-hidden="true" />
                {data.live.activeRooms > 0 ? (
                  <span>
                    {data.live.activeRooms} {data.live.activeRooms === 1 ? 'sala' : 'salas'} online ·{' '}
                    {data.live.activePlayers}{' '}
                    {data.live.activePlayers === 1 ? 'jogador' : 'jogadores'}
                    {data.live.activeSpectators > 0
                      ? ` · ${data.live.activeSpectators} esp.`
                      : ''}
                  </span>
                ) : (
                  <span>Servidor online · uptime {formatDuration(data.live.uptimeSec)}</span>
                )}
              </div>
            )}
          </div>

          <div className="stats-header-actions">
            <button
              type="button"
              className="ghost-btn stats-btn"
              onClick={() => void loadStats(true)}
              disabled={refreshing}
            >
              {refreshing ? 'Atualizando...' : '↻ Atualizar'}
            </button>
            <button type="button" className="primary-btn stats-btn" onClick={onBack}>
              ← Voltar ao Jogo
            </button>
          </div>
        </header>

        {loading && !data && (
          <section className="stats-panel stats-state-box">
            <p className="stats-state-text">Carregando telemetria cósmica...</p>
          </section>
        )}

        {error && !data && (
          <section className="stats-panel stats-state-box">
            <p className="stats-state-text is-error">{error}</p>
            <button
              type="button"
              className="primary-btn stats-btn"
              onClick={() => void loadStats(false)}
            >
              Tentar novamente
            </button>
          </section>
        )}

        {data && (
          <>
            {data.totals.gamesStarted === 0 && (
              <section className="stats-panel stats-empty-banner">
                <strong>Coleta ativa!</strong> Ainda não há partidas registradas desde o início do
                monitoramento ({formatTimestamp(data.startedAt)}). Assim que partidas forem jogadas,
                as métricas aparecerão aqui automaticamente.
              </section>
            )}

            <section className="stats-kpi-grid" aria-label="Resumo global">
              <article className="stats-kpi-card">
                <span className="stats-kpi-label">Partidas Executadas</span>
                <strong className="stats-kpi-value">{formatNumber(data.totals.gamesStarted)}</strong>
                <span className="stats-kpi-sub">
                  {formatNumber(data.totals.gamesCompleted)} concluídas (
                  {formatPct(data.totals.completionRate)})
                </span>
              </article>

              <article className="stats-kpi-card">
                <span className="stats-kpi-label">Jogadores Únicos</span>
                <strong className="stats-kpi-value">
                  {formatNumber(data.totals.uniquePlayers)}
                </strong>
                <span className="stats-kpi-sub">
                  {formatNumber(data.totals.multiDayPlayers)} voltaram em outro dia (
                  {formatPct(data.totals.multiDayRate)})
                </span>
              </article>

              <article className="stats-kpi-card is-accent">
                <span className="stats-kpi-label">Taxa de Continuidade</span>
                <strong className="stats-kpi-value">
                  {formatPct(data.totals.continuityRate)}
                </strong>
                <span className="stats-kpi-sub">
                  média de {data.totals.avgGamesPerPlayer.toLocaleString('pt-BR')} partidas/jogador
                </span>
              </article>

              <article className="stats-kpi-card">
                <span className="stats-kpi-label">Total de Jogadas</span>
                <strong className="stats-kpi-value">{formatNumber(data.totals.totalMoves)}</strong>
                <span className="stats-kpi-sub">
                  média de {data.totals.avgMovesPerGame.toLocaleString('pt-BR')} jogadas/partida
                </span>
              </article>

              <article className="stats-kpi-card">
                <span className="stats-kpi-label">Supernovas Detonadas</span>
                <strong className="stats-kpi-value">
                  💥 {formatNumber(data.totals.totalSupernovas)}
                </strong>
                <span className="stats-kpi-sub">
                  {formatNumber(data.totals.totalHypernovas)} hipernovas · combo máx ×
                  {Math.max(1, data.totals.maxComboEver)}
                </span>
              </article>

              <article className="stats-kpi-card">
                <span className="stats-kpi-label">Tempo Total Jogado</span>
                <strong className="stats-kpi-value">
                  {formatDuration(data.totals.totalDurationSec)}
                </strong>
                <span className="stats-kpi-sub">
                  recorde global: {formatNumber(data.totals.bestScoreEver)} pts
                </span>
              </article>
            </section>

            <section className="stats-highlights-grid" aria-label="Destaques por modo">
              <article className="stats-highlight-card">
                <span className="stats-highlight-eyebrow">👥 Mais Jogadores Únicos</span>
                {data.highlights.mostPopularByPlayers ? (
                  <>
                    <strong className="stats-highlight-mode">
                      {modeLabel(data.highlights.mostPopularByPlayers.mode)}
                    </strong>
                    <span className="stats-highlight-meta">
                      {formatNumber(data.highlights.mostPopularByPlayers.uniquePlayers)} jogadores ·{' '}
                      {formatNumber(data.highlights.mostPopularByPlayers.gamesStarted)} partidas
                    </span>
                  </>
                ) : (
                  <span className="stats-highlight-meta">Sem dados ainda</span>
                )}
              </article>

              <article className="stats-highlight-card">
                <span className="stats-highlight-eyebrow">🎮 Modo Mais Executado</span>
                {data.highlights.mostPopularByGames ? (
                  <>
                    <strong className="stats-highlight-mode">
                      {modeLabel(data.highlights.mostPopularByGames.mode)}
                    </strong>
                    <span className="stats-highlight-meta">
                      {formatNumber(data.highlights.mostPopularByGames.gamesStarted)} partidas (
                      {formatPct(data.highlights.mostPopularByGames.sharePct)} do total)
                    </span>
                  </>
                ) : (
                  <span className="stats-highlight-meta">Sem dados ainda</span>
                )}
              </article>

              <article className="stats-highlight-card">
                <span className="stats-highlight-eyebrow">🔁 Maior Taxa de Continuidade</span>
                {data.highlights.highestContinuity ? (
                  <>
                    <strong className="stats-highlight-mode">
                      {modeLabel(data.highlights.highestContinuity.mode)}
                    </strong>
                    <span className="stats-highlight-meta">
                      {formatPct(data.highlights.highestContinuity.continuityRate)} jogaram 2+ vezes
                      ({data.highlights.highestContinuity.avgGamesPerPlayer.toLocaleString('pt-BR')}
                      /jog.)
                    </span>
                  </>
                ) : (
                  <span className="stats-highlight-meta">Sem dados ainda</span>
                )}
              </article>

              <article className="stats-highlight-card">
                <span className="stats-highlight-eyebrow">🏁 Maior Taxa de Conclusão</span>
                {data.highlights.highestCompletion ? (
                  <>
                    <strong className="stats-highlight-mode">
                      {modeLabel(data.highlights.highestCompletion.mode)}
                    </strong>
                    <span className="stats-highlight-meta">
                      {formatPct(data.highlights.highestCompletion.completionRate)} finalizadas até
                      o fim
                    </span>
                  </>
                ) : (
                  <span className="stats-highlight-meta">Sem dados ainda</span>
                )}
              </article>
            </section>

            <section className="stats-panel">
              <div className="stats-section-head">
                <div>
                  <h2 className="stats-section-title">Comparativo por Modo de Jogo</h2>
                  <p className="stats-section-desc">
                    Distribuição de partidas, jogadores únicos, continuidade (replay) e conclusão.
                  </p>
                </div>
                <div className="stats-pill-group" role="group" aria-label="Ordenar modos">
                  {SORT_OPTIONS.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      className={`stats-pill-btn ${sortKey === opt.key ? 'is-active' : ''}`}
                      onClick={() => setSortKey(opt.key)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="stats-modes-list">
                {sortedModes.map((m) => {
                  const meta = MODE_META[m.mode];
                  return (
                    <div
                      key={m.mode}
                      className={`stats-mode-row ${m.gamesStarted === 0 ? 'is-inactive' : ''}`}
                    >
                      <div className="stats-mode-identity">
                        <div className="stats-mode-title-line">
                          <span className="stats-mode-name">
                            {meta.icon} {meta.label}
                          </span>
                          <span className="stats-mode-share">{formatPct(m.sharePct)}</span>
                        </div>
                        <div className="stats-bar-track" aria-hidden="true">
                          <div
                            className="stats-bar-fill"
                            style={{
                              width: `${Math.max(m.gamesStarted > 0 ? 4 : 0, Math.min(100, m.sharePct))}%`,
                              backgroundColor: meta.accent,
                            }}
                          />
                        </div>
                      </div>

                      <div className="stats-mode-metrics">
                        <div className="stats-metric-cell">
                          <span className="stats-metric-k">Partidas</span>
                          <strong className="stats-metric-v">{formatNumber(m.gamesStarted)}</strong>
                        </div>
                        <div className="stats-metric-cell">
                          <span className="stats-metric-k">Jogadores</span>
                          <strong className="stats-metric-v">{formatNumber(m.uniquePlayers)}</strong>
                        </div>
                        <div className="stats-metric-cell">
                          <span className="stats-metric-k">Continuidade</span>
                          <strong className="stats-metric-v is-cyan">
                            {formatPct(m.continuityRate)}
                          </strong>
                        </div>
                        <div className="stats-metric-cell">
                          <span className="stats-metric-k">Conclusão</span>
                          <strong className="stats-metric-v">{formatPct(m.completionRate)}</strong>
                        </div>
                        <div className="stats-metric-cell">
                          <span className="stats-metric-k">Multi-dia</span>
                          <strong className="stats-metric-v">{formatPct(m.multiDayRate)}</strong>
                        </div>
                        <div className="stats-metric-cell">
                          <span className="stats-metric-k">Méd. Jogadas</span>
                          <strong className="stats-metric-v">
                            {m.avgMoves.toLocaleString('pt-BR')}
                          </strong>
                        </div>
                        <div className="stats-metric-cell">
                          <span className="stats-metric-k">Méd. Tempo</span>
                          <strong className="stats-metric-v">
                            {m.avgDurationSec > 0 ? formatDuration(m.avgDurationSec) : '—'}
                          </strong>
                        </div>
                        <div className="stats-metric-cell">
                          <span className="stats-metric-k">Recorde</span>
                          <strong className="stats-metric-v is-gold">
                            {m.bestScore > 0 ? formatNumber(m.bestScore) : '—'}
                          </strong>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <p className="stats-footnote">
                <strong>Continuidade:</strong> % de jogadores únicos do modo que executaram 2+
                partidas nele. <strong>Conclusão:</strong> % de partidas encerradas naturalmente sem
                abandono. <strong>Multi-dia:</strong> % de jogadores que retornaram em 2+ dias
                distintos.
              </p>
            </section>

            <section className="stats-panel">
              <div className="stats-section-head">
                <div>
                  <h2 className="stats-section-title">Atividade nos Últimos 14 Dias</h2>
                  <p className="stats-section-desc">
                    Total no período: <strong>{formatNumber(dailyTotal14d)}</strong>{' '}
                    {dailyMetric === 'gamesStarted'
                      ? 'partidas'
                      : dailyMetric === 'uniquePlayers'
                        ? 'jogadores-dia'
                        : 'supernovas'}
                    {activeDayPoint && (
                      <>
                        {' '}
                        · {formatShortDay(activeDayPoint.dateKey)}:{' '}
                        <strong>{formatNumber(activeDayPoint.gamesStarted)}</strong> partidas,{' '}
                        <strong>{formatNumber(activeDayPoint.uniquePlayers)}</strong> jogadores,{' '}
                        <strong>{formatNumber(activeDayPoint.supernovas)}</strong> supernovas
                      </>
                    )}
                  </p>
                </div>
                <div className="stats-pill-group" role="group" aria-label="Métrica diária">
                  <button
                    type="button"
                    className={`stats-pill-btn ${dailyMetric === 'gamesStarted' ? 'is-active' : ''}`}
                    onClick={() => setDailyMetric('gamesStarted')}
                  >
                    Partidas
                  </button>
                  <button
                    type="button"
                    className={`stats-pill-btn ${dailyMetric === 'uniquePlayers' ? 'is-active' : ''}`}
                    onClick={() => setDailyMetric('uniquePlayers')}
                  >
                    Jogadores
                  </button>
                  <button
                    type="button"
                    className={`stats-pill-btn ${dailyMetric === 'supernovas' ? 'is-active' : ''}`}
                    onClick={() => setDailyMetric('supernovas')}
                  >
                    Supernovas
                  </button>
                </div>
              </div>

              <div className="stats-chart" role="img" aria-label="Gráfico de atividade diária">
                {data.daily.map((pt, idx) => {
                  const val = pt[dailyMetric];
                  const pct = val > 0 ? Math.max(6, Math.round((val / dailyMax) * 100)) : 2;
                  const isSelected =
                    selectedDayIndex === idx ||
                    (selectedDayIndex === null && idx === data.daily.length - 1);
                  return (
                    <button
                      key={pt.dateKey}
                      type="button"
                      className={`stats-chart-col ${isSelected ? 'is-selected' : ''}`}
                      onClick={() => setSelectedDayIndex(idx)}
                      onMouseEnter={() => setSelectedDayIndex(idx)}
                      title={`${formatShortDay(pt.dateKey)}: ${val}`}
                    >
                      <span className="stats-chart-val">{val > 0 ? val : ''}</span>
                      <span className="stats-chart-bar-wrap">
                        <span
                          className={`stats-chart-bar ${val === 0 ? 'is-zero' : ''}`}
                          style={{ height: `${pct}%` }}
                        />
                      </span>
                      <span className="stats-chart-day">{formatShortDay(pt.dateKey)}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="stats-bottom-grid">
              <article className="stats-panel">
                <h2 className="stats-section-title">Plataformas</h2>
                <p className="stats-section-desc">Origem das partidas entre Navegador, PWA e App Android.</p>
                <div className="stats-platform-list">
                  {[
                    { key: 'web' as const, label: '🌐 Web (Navegador)', accent: '#4de2ff' },
                    { key: 'pwa' as const, label: '📱 PWA Instalado', accent: '#7cf59b' },
                    { key: 'android' as const, label: '🤖 App Android', accent: '#ffd452' },
                  ].map((item) => {
                    const entry = data.platforms[item.key];
                    return (
                      <div key={item.key} className="stats-platform-row">
                        <div className="stats-platform-head">
                          <span>{item.label}</span>
                          <span>
                            {formatNumber(entry.games)} partidas · {formatNumber(entry.players)}{' '}
                            jog. ({formatPct(entry.sharePct)})
                          </span>
                        </div>
                        <div className="stats-bar-track" aria-hidden="true">
                          <div
                            className="stats-bar-fill"
                            style={{
                              width: `${Math.max(entry.games > 0 ? 4 : 0, Math.min(100, entry.sharePct))}%`,
                              backgroundColor: item.accent,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>

              <article className="stats-panel">
                <h2 className="stats-section-title">Fases da Aventura</h2>
                <p className="stats-section-desc">
                  Fases mais jogadas e taxa de vitória nas tentativas concluídas.
                </p>
                {data.adventureStages.length === 0 ? (
                  <p className="stats-empty-small">Nenhuma fase da Aventura registrada ainda.</p>
                ) : (
                  <ul className="stats-stage-list">
                    {data.adventureStages.map((st) => {
                      const info = stageMap.get(st.stageId);
                      return (
                        <li key={st.stageId} className="stats-stage-row">
                          <span className="stats-stage-name">
                            {info ? `${info.icon} ${info.name}` : st.stageId}
                          </span>
                          <span className="stats-stage-meta">
                            {formatNumber(st.starts)} {st.starts === 1 ? 'tentativa' : 'tentativas'}
                          </span>
                          <strong className="stats-stage-win">
                            {st.winRate !== null ? `${formatPct(st.winRate)} vit.` : '—'}
                          </strong>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </article>
            </section>

            <footer className="stats-footer">
              <span>Coleta iniciada em {formatTimestamp(data.startedAt)}</span>
              <span>Último evento: {formatTimestamp(data.updatedAt)}</span>
              <span>Telemetria 100% anônima — nenhum dado pessoal é armazenado.</span>
            </footer>
          </>
        )}
      </main>
    </div>
  );
};
