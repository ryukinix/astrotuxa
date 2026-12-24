import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_COMP_ATTACKS,
  GRID_SIZE,
  applyGravityDown,
  clearOneDebrisTile,
  createInitialState,
  createSeededRng,
  createSeededRngFromState,
  injectDebrisTile,
  placeTile,
  rotatePiece,
  sanitizeCompAttacks,
  swapHoldPiece,
  type CellCoord,
  type CompAttackOptions,
  type ConstellationEvent,
  type CursorPiece,
  type GameState,
  type GravityDirection,
  type MergingTile,
  type PlacedCell,
  type SupernovaEvent,
} from '../shared/engine.mjs';
import {
  applyIncomingCompAttack,
  buildOutgoingCompAttacks,
  deserializeBoard,
  getWebSocketUrl,
  serializeBoard,
  type CompFormat,
  type MultiplayerMode,
  type RemoteMoveFx,
  type RemotePlayer,
  type ServerMessage,
} from './game/multiplayer';
import {
  loadAdventureProgress,
  loadBestScore,
  loadHardBestScore,
  loadMuted,
  loadOnboarded,
  loadPlayerName,
  loadProfileStats,
  loadSolvedPuzzleIds,
  markOnboarded,
  markPuzzleSolved,
  saveAdventureStageResult,
  saveBestScore,
  saveHardBestScore,
  saveMuted,
  savePlayerName,
  updateProfileStats,
  type AdventureProgressMap,
  type ProfileStats,
} from './game/storage';
import {
  playAnomalySound,
  playConstellationSound,
  playHypernovaSound,
  playMergeSound,
  playMoveSound,
  playSectorAdvanceSound,
  playSupernovaSound,
} from './game/sound';
import { resolvePointerTarget } from './game/placementSnap';
import { pickRandomAstronomyName } from './game/astronomyNames';
import {
  applyDailyTurnDynamics,
  buildShareSummary,
  computeDailyStreak,
  createDailyEventRng,
  createDailyInitialState,
  getDailyChallengeInfo,
  getDailyModifierTags,
  getNextDailyGravityInfo,
  loadDailyBest,
  loadDailyHistory,
  recordDailyHistoryEntry,
  saveDailyBest,
  submitDailyScore,
} from './game/daily';
import {
  CURATED_PUZZLES,
  createPuzzleInitialState,
  type CuratedPuzzle,
} from './game/puzzles';
import {
  CPU_DIFFICULTY_LABEL,
  CPU_THINK_MS,
  chooseCpuAction,
  type CpuDifficulty,
} from './game/cpu';
import {
  ADVENTURE_STAGES,
  computeStageStars,
  createAdventureInitialState,
  createInitialAdventureMetrics,
  evaluateStageObjective,
  getStageModifierTags,
  updateAdventureMetrics,
  type AdventureMetrics,
  type AdventureStage,
} from './game/adventure';
import { getStarSystemForSupernovas } from './game/starSystems';
import {
  parseInviteUrl,
  registerAndroidBackHandler,
  registerAppPauseHandler,
  registerAppResumeHandler,
  registerDeepLinkHandler,
  shareOrCopy,
  triggerHaptic,
} from './game/native';
import {
  clearActiveSession,
  extractRngState,
  hasRestorableProgress,
  isPersistableMode,
  loadActiveSession,
  saveActiveSession,
  type SavedGameSession,
} from './game/session';
import {
  createRunId,
  detectPlatform,
  getOrCreateClientId,
  sendTelemetryEvent,
  type StatsMode,
  type StatsOutcome,
} from './game/telemetry';
import { BoardView, type CursorPos } from './components/BoardView';
import { TileView } from './components/TileView';
import { MultiplayerModal, type CpuModeType } from './components/MultiplayerModal';
import { RulesModal } from './components/RulesModal';
import {
  computeAdventureTotals,
  resolveHeaderRecord,
  submitAdventureOverallLeaderboard,
  submitAdventureStageLeaderboard,
  submitSoloLeaderboard,
  type LeaderboardTab,
  type SoloBoardId,
} from './game/leaderboard';
import { LeaderboardModal } from './components/LeaderboardModal';
import { ProfileModal } from './components/ProfileModal';
import { PuzzlesModal } from './components/PuzzlesModal';
import { AdventureModal } from './components/AdventureModal';
import { ConfirmModal } from './components/ConfirmModal';

type ActiveMode =
  | 'solo'
  | 'adventure'
  | 'daily'
  | 'puzzle'
  | 'vs-cpu'
  | 'autoplay'
  | 'coop-local'
  | 'coop-online'
  | 'comp-online';

type BannerTone = 'default' | 'combo' | 'const' | 'star' | 'super' | 'hyper' | 'anomaly';

interface FxState {
  mergedCells: CellCoord[];
  mergingTiles: MergingTile[];
  placedCells: PlacedCell[];
  explosions: SupernovaEvent[];
  constellations: ConstellationEvent[];
  moveSeq: number;
  bannerSeq: number;
  lastBanner: string | null;
  bannerTone: BannerTone;
}

const EMPTY_FX: FxState = {
  mergedCells: [],
  mergingTiles: [],
  placedCells: [],
  explosions: [],
  constellations: [],
  moveSeq: 0,
  bannerSeq: 0,
  lastBanner: null,
  bannerTone: 'default',
};

function CursorPiecePreview({ piece, compact = false }: { piece: CursorPiece; compact?: boolean }) {
  if (piece.kind === 'single') {
    return (
      <div className={`piece-cluster piece-single ${compact ? 'piece-compact' : ''}`}>
        <div className="piece-mini-cell">
          <TileView value={piece.values[0]} />
        </div>
      </div>
    );
  }

  const ori = ((piece.orientation % 4) + 4) % 4;
  const isVertical = ori === 1 || ori === 3;
  const ordered = ori === 2 || ori === 3 ? [piece.values[1], piece.values[0]] : [piece.values[0], piece.values[1]];

  return (
    <div
      className={`piece-cluster piece-double ${isVertical ? 'piece-vertical' : 'piece-horizontal'} ${
        compact ? 'piece-compact' : ''
      }`}
    >
      <div className="piece-mini-cell">
        <TileView value={ordered[0]} />
      </div>
      <div className="piece-mini-cell">
        <TileView value={ordered[1]} />
      </div>
    </div>
  );
}

interface SpectatorBoardFx {
  moveSeq: number;
  placedCells: PlacedCell[];
  mergedCells: CellCoord[];
  mergingTiles: MergingTile[];
  explosions: SupernovaEvent[];
  constellations: ConstellationEvent[];
}

const EMPTY_SPECTATOR_FX: SpectatorBoardFx = {
  moveSeq: 0,
  placedCells: [],
  mergedCells: [],
  mergingTiles: [],
  explosions: [],
  constellations: [],
};

interface AppProps {
  onOpenStats?: () => void;
}

interface ActiveRunTracker {
  runId: string;
  mode: StatsMode;
  stageId?: string;
  started: boolean;
  ended: boolean;
  startedAtMs: number;
  moves: number;
  score: number;
  supernovas: number;
  hypernovas: number;
  constellations: number;
  maxCombo: number;
}

function resolveStatsMode(mode: ActiveMode, useHardMode: boolean): StatsMode {
  if (mode === 'solo' && useHardMode) return 'solo-hard';
  return mode;
}

export const App: React.FC<AppProps> = ({ onOpenStats }) => {
  const [boot] = useState(() => {
    const daily = getDailyChallengeInfo();
    const restored = loadActiveSession(daily.dateKey);
    return { daily, restored };
  });
  const dailyInfo = boot.daily;
  const restored = boot.restored;

  const [activeMode, setActiveMode] = useState<ActiveMode>(() => restored?.mode ?? 'solo');
  const [gameState, setGameState] = useState<GameState>(
    () => restored?.gameState ?? createInitialState(),
  );
  const telemetryClientIdRef = useRef<string>(getOrCreateClientId());
  const telemetryPlatformRef = useRef(detectPlatform());
  const seenModesSessionRef = useRef<Set<StatsMode>>(new Set());
  const activeRunRef = useRef<ActiveRunTracker | null>({
    runId: createRunId(),
    mode: restored
      ? resolveStatsMode(restored.mode, Boolean(restored.gameState.hardMode))
      : 'solo',
    stageId: restored?.adventureStageId,
    started: false,
    ended: false,
    startedAtMs: Date.now(),
    moves: restored?.gameState.moves ?? 0,
    score: restored?.gameState.score ?? 0,
    supernovas: restored?.gameState.supernovas ?? 0,
    hypernovas: 0,
    constellations: 0,
    maxCombo: 0,
  });

  const finishActiveRun = useCallback(
    (
      outcome: StatsOutcome,
      overrides?: Partial<Pick<ActiveRunTracker, 'moves' | 'score' | 'supernovas'>>,
      useBeacon = false,
    ) => {
      const run = activeRunRef.current;
      if (!run || !run.started || run.ended) return;
      run.ended = true;
      const durationSec = Math.max(0, Math.round((Date.now() - run.startedAtMs) / 1000));
      sendTelemetryEvent(
        {
          type: 'game_end',
          runId: run.runId,
          clientId: telemetryClientIdRef.current,
          mode: run.mode,
          platform: telemetryPlatformRef.current,
          outcome,
          moves: overrides?.moves ?? run.moves,
          score: overrides?.score ?? run.score,
          supernovas: overrides?.supernovas ?? run.supernovas,
          hypernovas: run.hypernovas,
          constellations: run.constellations,
          maxCombo: run.maxCombo,
          durationSec,
          stageId: run.stageId,
        },
        useBeacon,
      );
    },
    [],
  );

  const beginPendingRun = useCallback(
    (mode: StatsMode, stageId?: string) => {
      finishActiveRun('abandoned');
      activeRunRef.current = {
        runId: createRunId(),
        mode,
        stageId,
        started: false,
        ended: false,
        startedAtMs: Date.now(),
        moves: 0,
        score: 0,
        supernovas: 0,
        hypernovas: 0,
        constellations: 0,
        maxCombo: 0,
      };
    },
    [finishActiveRun],
  );

  const recordMoveInActiveRun = useCallback(
    (params: {
      mode: StatsMode;
      stageId?: string;
      moves: number;
      score: number;
      supernovas: number;
      hypernovasAdded: number;
      constellationsAdded: number;
      chainCount: number;
    }) => {
      let run = activeRunRef.current;
      if (
        !run ||
        run.ended ||
        run.mode !== params.mode ||
        (run.stageId ?? undefined) !== (params.stageId ?? undefined)
      ) {
        run = {
          runId: createRunId(),
          mode: params.mode,
          stageId: params.stageId,
          started: false,
          ended: false,
          startedAtMs: Date.now(),
          moves: 0,
          score: 0,
          supernovas: 0,
          hypernovas: 0,
          constellations: 0,
          maxCombo: 0,
        };
        activeRunRef.current = run;
      }

      if (!run.started) {
        run.started = true;
        run.startedAtMs = Date.now();
        const isReplay = seenModesSessionRef.current.has(run.mode);
        seenModesSessionRef.current.add(run.mode);
        sendTelemetryEvent({
          type: 'game_start',
          runId: run.runId,
          clientId: telemetryClientIdRef.current,
          mode: run.mode,
          platform: telemetryPlatformRef.current,
          stageId: run.stageId,
          isReplay,
        });
      }

      run.moves = Math.max(run.moves, params.moves);
      run.score = Math.max(run.score, params.score);
      run.supernovas = Math.max(run.supernovas, params.supernovas);
      run.hypernovas += params.hypernovasAdded;
      run.constellations += params.constellationsAdded;
      run.maxCombo = Math.max(run.maxCombo, params.chainCount);
    },
    [],
  );

  useEffect(() => {
    const onPageHide = () => {
      finishActiveRun('abandoned', undefined, true);
    };
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      finishActiveRun('abandoned', undefined, true);
    };
  }, [finishActiveRun]);
  const [cursorPos, setCursorPos] = useState<CursorPos | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragFloatingRef = useRef<HTMLDivElement | null>(null);
  const dragPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const handleHoverCell = useCallback((next: CursorPos | null) => {
    setCursorPos((prev) =>
      prev === next || (prev && next && prev.row === next.row && prev.col === next.col)
        ? prev
        : next,
    );
  }, []);
  const [bestScore, setBestScore] = useState<number>(() => loadBestScore());
  const [hardBestScore, setHardBestScore] = useState<number>(() => loadHardBestScore());
  const [profileStats, setProfileStats] = useState<ProfileStats>(() => loadProfileStats());
  const [onboarded, setOnboarded] = useState<boolean>(() => loadOnboarded());
  const [dailyBest, setDailyBest] = useState<number>(() => loadDailyBest(dailyInfo.dateKey));
  const [dailyStreak, setDailyStreak] = useState<number>(() =>
    computeDailyStreak(loadDailyHistory(), dailyInfo.dateKey),
  );
  const [shareCopied, setShareCopied] = useState(false);
  const [beatRecordThisRun, setBeatRecordThisRun] = useState(false);
  const [bestMove, setBestMove] = useState<{ points: number; move: number } | null>(
    () => restored?.bestMove ?? null,
  );
  useEffect(() => {
    if (gameState.moves === 0) setBestMove(null);
  }, [gameState.moves]);
  const [fx, setFx] = useState<FxState>(() =>
    restored
      ? {
          ...EMPTY_FX,
          bannerSeq: 1,
          lastBanner: '♻️ Partida restaurada',
          bannerTone: 'const',
        }
      : EMPTY_FX,
  );
  const [muted, setMuted] = useState<boolean>(() => loadMuted());
  const [rulesOpen, setRulesOpen] = useState(false);
  const [leaderboardModalOpen, setLeaderboardModalOpen] = useState(false);
  const [leaderboardLaunch, setLeaderboardLaunch] = useState<{
    tab: LeaderboardTab;
    soloHard: boolean;
    stageId: string;
  }>({ tab: 'solo', soloHard: false, stageId: ADVENTURE_STAGES[0]?.id ?? 'earth' });
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [puzzlesModalOpen, setPuzzlesModalOpen] = useState(false);
  const [adventureModalOpen, setAdventureModalOpen] = useState(false);
  const [adventureProgress, setAdventureProgress] = useState<AdventureProgressMap>(() =>
    loadAdventureProgress(),
  );
  const [activeStage, setActiveStage] = useState<AdventureStage | null>(() =>
    restored?.mode === 'adventure'
      ? (ADVENTURE_STAGES.find((s) => s.id === restored.adventureStageId) ?? null)
      : null,
  );
  const [adventureMetrics, setAdventureMetrics] = useState<AdventureMetrics>(() =>
    restored?.mode === 'adventure' && restored.adventureMetrics
      ? restored.adventureMetrics
      : createInitialAdventureMetrics(),
  );
  const [adventureStatus, setAdventureStatus] = useState<'playing' | 'finishing' | 'won' | 'lost'>('playing');
  const [adventureStarsEarned, setAdventureStarsEarned] = useState<number>(0);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);
  const [cpuDifficulty, setCpuDifficulty] = useState<CpuDifficulty>(
    () => restored?.vsCpu?.difficulty ?? 'medium',
  );
  const [cpuAutoSpeedMs, setCpuAutoSpeedMs] = useState<number>(500);
  const [cpuAutoPaused, setCpuAutoPaused] = useState<boolean>(false);
  const [cpuOpponentState, setCpuOpponentState] = useState<GameState | null>(
    () => restored?.vsCpu?.opponentState ?? null,
  );
  const [cpuLastEvent, setCpuLastEvent] = useState<string | null>(null);
  const [activePuzzle, setActivePuzzle] = useState<CuratedPuzzle | null>(() =>
    restored?.mode === 'puzzle'
      ? (CURATED_PUZZLES.find((p) => p.id === restored.puzzleId) ?? null)
      : null,
  );
  const [puzzleStatus, setPuzzleStatus] = useState<'playing' | 'won' | 'lost'>('playing');
  const [solvedPuzzleIds, setSolvedPuzzleIds] = useState<string[]>(() => loadSolvedPuzzleIds());
  const [hardMode, setHardMode] = useState<boolean>(() =>
    restored?.mode === 'solo' ? Boolean(restored.gameState.hardMode) : false,
  );
  const [roomHardMode, setRoomHardMode] = useState(false);

  // Local Co-op state
  const [localTurn, setLocalTurn] = useState<0 | 1>(() => restored?.localTurn ?? 0);

  // Online Multiplayer state
  const [mpModalOpen, setMpModalOpen] = useState(false);
  const [mpModalMode, setMpModalMode] = useState<MultiplayerMode>('comp');
  const [compFormat, setCompFormat] = useState<CompFormat>(
    () => restored?.vsCpu?.compFormat ?? 'survival',
  );
  const [compAttacks, setCompAttacks] = useState<CompAttackOptions>(() =>
    restored?.vsCpu?.compAttacks ? { ...restored.vsCpu.compAttacks } : { ...DEFAULT_COMP_ATTACKS },
  );
  const activeCompAttacksRef = useRef<CompAttackOptions>(
    restored?.vsCpu?.compAttacks ? { ...restored.vsCpu.compAttacks } : { ...DEFAULT_COMP_ATTACKS },
  );
  const [isSpectator, setIsSpectator] = useState(false);
  const isSpectatorRef = useRef(false);
  isSpectatorRef.current = isSpectator;
  const [spectatorCount, setSpectatorCount] = useState(0);
  const [peekingOpponent, setPeekingOpponent] = useState(false);
  const [inspectingEndBoard, setInspectingEndBoard] = useState(false);
  const [compEndsAt, setCompEndsAt] = useState<number | null>(() =>
    restored?.vsCpu?.compFormat === 'blitz' && restored.vsCpu.secondsLeft
      ? Date.now() + restored.vsCpu.secondsLeft * 1000
      : null,
  );
  const [compSecondsLeft, setCompSecondsLeft] = useState<number | null>(
    () => restored?.vsCpu?.secondsLeft ?? null,
  );
  const [playerName, setPlayerName] = useState<string>(
    () => loadPlayerName() || pickRandomAstronomyName(),
  );
  const [initialJoinCode, setInitialJoinCode] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [waitingForPeer, setWaitingForPeer] = useState(false);
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [mySlot, setMySlot] = useState<number>(0);
  const [onlineTurn, setOnlineTurn] = useState<number>(0);
  const [remotePlayers, setRemotePlayers] = useState<RemotePlayer[]>([]);
  const [cpuFx, setCpuFx] = useState<SpectatorBoardFx>(EMPTY_SPECTATOR_FX);
  const cpuFxTimerRef = useRef<number | null>(null);
  const [remoteFxBySlot, setRemoteFxBySlot] = useState<Record<number, SpectatorBoardFx>>({});
  const remoteFxTimersRef = useRef<Record<number, number>>({});
  const remoteFxLastSeqRef = useRef<Record<number, number>>({});
  const [mpError, setMpError] = useState<string | null>(null);
  const [peerNotice, setPeerNotice] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const mpSessionRef = useRef<{
    code: string;
    token: string | null;
    mode: MultiplayerMode;
    isSpectator: boolean;
    name: string;
  } | null>(null);
  const intentionalCloseRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);
  const pingTimeoutRef = useRef<number | null>(null);
  const gameStateRef = useRef(gameState);
  gameStateRef.current = gameState;
  const activeModeRef = useRef(activeMode);
  activeModeRef.current = activeMode;
  const playerNameRef = useRef(playerName);
  playerNameRef.current = playerName;
  const rngRef = useRef<() => number>(
    restored?.rngState != null ? createSeededRngFromState(restored.rngState) : Math.random,
  );
  const dailyEventRngRef = useRef<() => number>(
    restored?.dailyEventRngState != null
      ? createSeededRngFromState(restored.dailyEventRngState)
      : Math.random,
  );
  const cpuRngRef = useRef<() => number>(
    restored?.vsCpu?.cpuRngState != null
      ? createSeededRngFromState(restored.vsCpu.cpuRngState)
      : Math.random,
  );
  const fxTimerRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const adventureEndTimerRef = useRef<number | null>(null);
  const boardGridRef = useRef<HTMLDivElement | null>(null);
  const orbitBtnRef = useRef<HTMLButtonElement | null>(null);
  const [orbitDropHover, setOrbitDropHover] = useState(false);
  const lastWheelRef = useRef<number>(0);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  // Auto-dismiss the discrete "Partida restaurada" banner after cold-start recovery.
  useEffect(() => {
    if (!restored) return;
    bannerTimerRef.current = window.setTimeout(() => {
      setFx((prev) =>
        prev.lastBanner === '♻️ Partida restaurada' ? { ...prev, lastBanner: null } : prev,
      );
    }, 2400);
    return () => {
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
    };
  }, [restored]);

  // Keep a synchronous snapshot builder ref for continuous auto-save and Android/browser pause flushes.
  const persistSessionRef = useRef<() => void>(() => {});
  const blitzPausedRemainingRef = useRef<number | null>(null);

  persistSessionRef.current = () => {
    if (
      !hasRestorableProgress({
        mode: activeMode,
        gameState,
        adventureStatus,
        puzzleStatus,
        cpuOpponentState,
      })
    ) {
      if (isPersistableMode(activeMode)) {
        clearActiveSession();
      }
      return;
    }

    if (!isPersistableMode(activeMode)) return;

    const snapshot: SavedGameSession = {
      version: 1,
      savedAt: Date.now(),
      mode: activeMode,
      gameState,
      bestMove,
      rngState: extractRngState(rngRef.current),
    };

    if (activeMode === 'daily') {
      snapshot.dailyDateKey = dailyInfo.dateKey;
      snapshot.dailyEventRngState = extractRngState(dailyEventRngRef.current);
    } else if (activeMode === 'adventure' && activeStage) {
      snapshot.adventureStageId = activeStage.id;
      snapshot.adventureMetrics = adventureMetrics;
    } else if (activeMode === 'puzzle' && activePuzzle) {
      snapshot.puzzleId = activePuzzle.id;
    } else if (activeMode === 'coop-local') {
      snapshot.localTurn = localTurn;
    } else if (activeMode === 'vs-cpu' && cpuOpponentState) {
      const remainingSec =
        compFormat === 'blitz'
          ? blitzPausedRemainingRef.current ??
            (compEndsAt !== null
              ? Math.max(1, Math.ceil((compEndsAt - Date.now()) / 1000))
              : compSecondsLeft)
          : null;
      snapshot.vsCpu = {
        opponentState: cpuOpponentState,
        difficulty: cpuDifficulty,
        compFormat,
        compAttacks: activeCompAttacksRef.current,
        secondsLeft: remainingSec,
        cpuRngState: extractRngState(cpuRngRef.current),
      };
    }

    saveActiveSession(snapshot);
  };

  // Persist immediately after every meaningful state change so Android LMK kills never lose progress.
  useEffect(() => {
    persistSessionRef.current();
  }, [
    activeMode,
    gameState,
    bestMove,
    activeStage,
    adventureMetrics,
    adventureStatus,
    activePuzzle,
    puzzleStatus,
    localTurn,
    cpuOpponentState,
    cpuDifficulty,
    compFormat,
    compEndsAt,
    compSecondsLeft,
  ]);

  const dailySyncRef = useRef<{ dateKey: string; score: number; name: string }>({
    dateKey: '',
    score: 0,
    name: '',
  });
  const dailySyncTimerRef = useRef<number | null>(null);

  const flushDailyLeaderboardSync = useCallback(
    (payload?: { score: number; supernovas: number; moves: number }) => {
      const score = payload
        ? Math.max(payload.score, dailyBest)
        : Math.max(activeModeRef.current === 'daily' ? gameStateRef.current.score : 0, dailyBest);
      if (score <= 0) return;

      const name = playerNameRef.current.trim() || pickRandomAstronomyName();
      if (!loadPlayerName()) {
        savePlayerName(name);
      }

      const last = dailySyncRef.current;
      if (last.dateKey === dailyInfo.dateKey && last.score >= score && last.name === name) {
        return;
      }

      const historyEntry = loadDailyHistory().find((e) => e.dateKey === dailyInfo.dateKey);
      const supernovas =
        payload?.supernovas ??
        (activeModeRef.current === 'daily' && gameStateRef.current.score >= score
          ? gameStateRef.current.supernovas
          : (historyEntry?.supernovas ?? gameStateRef.current.supernovas));
      const moves =
        payload?.moves ??
        (activeModeRef.current === 'daily' && gameStateRef.current.score >= score
          ? gameStateRef.current.moves
          : (historyEntry?.moves ?? gameStateRef.current.moves));

      dailySyncRef.current = { dateKey: dailyInfo.dateKey, score, name };
      void submitDailyScore(dailyInfo.dateKey, {
        name,
        score,
        supernovas,
        moves,
        clientId: telemetryClientIdRef.current,
      }).then((res) => {
        if (!res && dailySyncRef.current.score === score && dailySyncRef.current.name === name) {
          dailySyncRef.current = { dateKey: '', score: 0, name: '' };
        }
      });
    },
    [dailyBest, dailyInfo.dateKey],
  );

  // Auto-submit Daily Challenge score to the Top 10 leaderboard (debounced during play, immediate on game over).
  useEffect(() => {
    if (activeMode !== 'daily' || gameState.score <= 0) return;
    if (dailySyncTimerRef.current !== null) {
      window.clearTimeout(dailySyncTimerRef.current);
      dailySyncTimerRef.current = null;
    }
    const payload = {
      score: gameState.score,
      supernovas: gameState.supernovas,
      moves: gameState.moves,
    };
    if (gameState.gameOver) {
      flushDailyLeaderboardSync(payload);
      return;
    }
    dailySyncTimerRef.current = window.setTimeout(() => {
      dailySyncTimerRef.current = null;
      flushDailyLeaderboardSync(payload);
    }, 1400);
    return () => {
      if (dailySyncTimerRef.current !== null) {
        window.clearTimeout(dailySyncTimerRef.current);
        dailySyncTimerRef.current = null;
      }
    };
  }, [
    activeMode,
    gameState.score,
    gameState.supernovas,
    gameState.moves,
    gameState.gameOver,
    flushDailyLeaderboardSync,
  ]);

  const soloSyncRef = useRef<{ board: SoloBoardId; score: number; name: string }>({
    board: 'solo',
    score: 0,
    name: '',
  });
  const soloSyncTimerRef = useRef<number | null>(null);

  const flushSoloLeaderboardSync = useCallback(
    (payload?: { hardMode: boolean; score: number; supernovas: number; moves: number }) => {
      const hardMode = payload ? payload.hardMode : Boolean(gameStateRef.current.hardMode);
      const board: SoloBoardId = hardMode ? 'solo-hard' : 'solo';
      const localBest = hardMode ? hardBestScore : bestScore;
      const score = payload
        ? Math.max(payload.score, localBest)
        : Math.max(activeModeRef.current === 'solo' ? gameStateRef.current.score : 0, localBest);
      if (score <= 0) return;

      const name = playerNameRef.current.trim() || pickRandomAstronomyName();
      if (!loadPlayerName()) {
        savePlayerName(name);
      }

      const last = soloSyncRef.current;
      if (last.board === board && last.score >= score && last.name === name) {
        return;
      }

      const supernovas = payload?.supernovas ?? gameStateRef.current.supernovas;
      const moves = payload?.moves ?? gameStateRef.current.moves;

      soloSyncRef.current = { board, score, name };
      void submitSoloLeaderboard(board, {
        name,
        score,
        supernovas,
        moves,
        clientId: telemetryClientIdRef.current,
      }).then((res) => {
        if (
          !res &&
          soloSyncRef.current.board === board &&
          soloSyncRef.current.score === score &&
          soloSyncRef.current.name === name
        ) {
          soloSyncRef.current = { board: 'solo', score: 0, name: '' };
        }
      });
    },
    [bestScore, hardBestScore],
  );

  // Auto-submit Solo (Classic & Hard) score to the Top 10 leaderboard.
  useEffect(() => {
    if (activeMode !== 'solo' || gameState.score <= 0) return;
    if (soloSyncTimerRef.current !== null) {
      window.clearTimeout(soloSyncTimerRef.current);
      soloSyncTimerRef.current = null;
    }
    const payload = {
      hardMode: Boolean(gameState.hardMode),
      score: gameState.score,
      supernovas: gameState.supernovas,
      moves: gameState.moves,
    };
    if (gameState.gameOver) {
      flushSoloLeaderboardSync(payload);
      return;
    }
    soloSyncTimerRef.current = window.setTimeout(() => {
      soloSyncTimerRef.current = null;
      flushSoloLeaderboardSync(payload);
    }, 1400);
    return () => {
      if (soloSyncTimerRef.current !== null) {
        window.clearTimeout(soloSyncTimerRef.current);
        soloSyncTimerRef.current = null;
      }
    };
  }, [
    activeMode,
    gameState.hardMode,
    gameState.score,
    gameState.supernovas,
    gameState.moves,
    gameState.gameOver,
    flushSoloLeaderboardSync,
  ]);

  // Flush snapshot on background/minimize and freeze offline Blitz timer while backgrounded.
  useEffect(() => {
    const handleBackgroundPause = () => {
      if (activeModeRef.current === 'vs-cpu' && compFormat === 'blitz' && compEndsAt !== null) {
        const remaining = Math.max(1, Math.ceil((compEndsAt - Date.now()) / 1000));
        blitzPausedRemainingRef.current = remaining;
        setCompEndsAt(null);
        setCompSecondsLeft(remaining);
      }
      persistSessionRef.current();
      if (activeModeRef.current === 'daily' && gameStateRef.current.score > 0) {
        flushDailyLeaderboardSync({
          score: gameStateRef.current.score,
          supernovas: gameStateRef.current.supernovas,
          moves: gameStateRef.current.moves,
        });
      } else if (activeModeRef.current === 'solo' && gameStateRef.current.score > 0) {
        flushSoloLeaderboardSync({
          hardMode: Boolean(gameStateRef.current.hardMode),
          score: gameStateRef.current.score,
          supernovas: gameStateRef.current.supernovas,
          moves: gameStateRef.current.moves,
        });
      }
    };

    const handleForegroundResume = () => {
      if (
        activeModeRef.current === 'vs-cpu' &&
        blitzPausedRemainingRef.current !== null &&
        !gameStateRef.current.gameOver
      ) {
        const remaining = blitzPausedRemainingRef.current;
        blitzPausedRemainingRef.current = null;
        setCompEndsAt(Date.now() + remaining * 1000);
        setCompSecondsLeft(remaining);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        handleBackgroundPause();
      } else {
        handleForegroundResume();
      }
    };

    const onPageHide = () => {
      handleBackgroundPause();
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onPageHide);
    const removeNativePause = registerAppPauseHandler(handleBackgroundPause);
    const removeNativeResume = registerAppResumeHandler(handleForegroundResume);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onPageHide);
      removeNativePause();
      removeNativeResume();
    };
  }, [compFormat, compEndsAt, flushDailyLeaderboardSync, flushSoloLeaderboardSync]);

  const updateBestIfNeeded = useCallback(
    (score: number, supernovas = 0, moves = 0, isHard = false) => {
      if (activeMode === 'puzzle') return;
      if (isHard) {
        setHardBestScore((prev) => {
          if (score > prev) {
            setBeatRecordThisRun(true);
            return saveHardBestScore(score);
          }
          return prev;
        });
      } else {
        setBestScore((prev) => {
          if (score > prev) {
            setBeatRecordThisRun(true);
            return saveBestScore(score);
          }
          return prev;
        });
      }
      if (activeMode === 'daily') {
        setDailyBest((prev) => (score > prev ? saveDailyBest(dailyInfo.dateKey, score) : prev));
        if (score > 0) {
          const updatedHistory = recordDailyHistoryEntry({
            dateKey: dailyInfo.dateKey,
            dayNumber: dailyInfo.dayNumber,
            score,
            supernovas,
            moves,
          });
          setDailyStreak(computeDailyStreak(updatedHistory, dailyInfo.dateKey));
        }
      }
    },
    [activeMode, dailyInfo.dateKey, dailyInfo.dayNumber],
  );

  const triggerFx = useCallback(
    (
      mergedCells: CellCoord[],
      mergingTiles: MergingTile[],
      placedCells: PlacedCell[],
      explosions: SupernovaEvent[],
      pointsGained: number,
      starsCreated: number,
      chainCount: number,
      constellations: ConstellationEvent[] = [],
      newSectorName: string | null = null,
      hardModeDoubleBonus = false,
      streakMultiplier = 1,
      anomalyTriggered = false,
    ) => {
      const hardTag = hardModeDoubleBonus ? ' • 🔥×2' : '';
      const streakTag =
        streakMultiplier >= 1.5
          ? ' • ⚡×1.5'
          : streakMultiplier > 1
            ? ' • 🔥×1.25'
            : '';
      const anomalyTag = anomalyTriggered ? ' • ✨×2' : '';
      const tags = `${hardTag}${anomalyTag}${streakTag}`;
      const hasHypernova = explosions.some((e) => e.isHypernova);
      let banner: string | null = null;
      let tone: BannerTone = 'default';
      if (explosions.length > 0) {
        const totalExp = explosions.reduce((acc, e) => acc + e.points, 0);
        banner = hasHypernova
          ? `☄️ HIPERNOVA ×10! +${totalExp} pts${tags}`
          : `💥 SUPERNOVA 3×3! +${totalExp} pts${tags}`;
        tone = hasHypernova ? 'hyper' : 'super';
        if (hasHypernova) {
          playHypernovaSound(mutedRef.current);
        } else {
          playSupernovaSound(mutedRef.current);
        }
        if (newSectorName) {
          playSectorAdvanceSound(mutedRef.current);
        }
        triggerHaptic('supernova');
      } else if (starsCreated > 0) {
        banner = `★ Estrela formada! +${pointsGained} pts${tags}`;
        tone = 'star';
        playMergeSound(7, mutedRef.current, Math.max(1, chainCount));
        if (anomalyTriggered) playAnomalySound(mutedRef.current);
        triggerHaptic('constellation');
      } else if (constellations.length > 0) {
        const hasDualCore = constellations.some((c) => c.isDualCore);
        const bestMult = Math.max(...constellations.map((c) => c.multiplier));
        banner = hasDualCore
          ? `✦ Duplo Núcleo! +${pointsGained} pts${tags}`
          : `✦ Constelação ×${bestMult}! +${pointsGained} pts${tags}`;
        tone = 'const';
        playConstellationSound(mutedRef.current);
        if (anomalyTriggered) playAnomalySound(mutedRef.current);
        triggerHaptic('constellation');
      } else if (chainCount >= 2) {
        banner = `⚡ Combo ×${chainCount}! +${pointsGained} pts${tags}`;
        tone = 'combo';
        const maxVal = Math.max(...mergedCells.map((m) => m.value), 2);
        playMergeSound(maxVal, mutedRef.current, chainCount);
        if (anomalyTriggered) playAnomalySound(mutedRef.current);
        triggerHaptic('merge');
      } else if (mergedCells.length > 0) {
        if (anomalyTriggered) {
          banner = `✨ ANOMALIA ×2! +${pointsGained} pts${hardTag}${streakTag}`;
          tone = 'anomaly';
          playAnomalySound(mutedRef.current);
        } else if (streakMultiplier > 1) {
          banner = `${streakMultiplier >= 1.5 ? '⚡ OVERDRIVE' : '🔥 MOMENTUM'} ×${streakMultiplier}! +${pointsGained} pts${hardTag}`;
          tone = streakMultiplier >= 1.5 ? 'hyper' : 'combo';
        } else if (hardModeDoubleBonus) {
          banner = `🔥 HARD ×2! +${pointsGained} pts`;
          tone = 'super';
        }
        const maxVal = Math.max(...mergedCells.map((m) => m.value));
        playMergeSound(maxVal, mutedRef.current, chainCount);
        triggerHaptic('merge');
      } else {
        playMoveSound(mutedRef.current);
        triggerHaptic('tap');
      }

      setFx((prev) => ({
        mergedCells,
        mergingTiles,
        placedCells,
        explosions,
        constellations,
        moveSeq: prev.moveSeq + 1,
        bannerSeq: banner ? prev.bannerSeq + 1 : prev.bannerSeq,
        lastBanner: banner ?? prev.lastBanner,
        bannerTone: banner ? tone : prev.bannerTone,
      }));

      if (fxTimerRef.current !== null) {
        window.clearTimeout(fxTimerRef.current);
      }
      if (
        explosions.length > 0 ||
        mergingTiles.length > 0 ||
        mergedCells.length > 0 ||
        constellations.length > 0
      ) {
        const extraChainMs = Math.max(0, chainCount - 1) * 220;
        const duration = explosions.length > 0 ? 1150 + extraChainMs : 860 + extraChainMs;
        fxTimerRef.current = window.setTimeout(() => {
          setFx((prev) => ({
            ...prev,
            explosions: [],
            mergingTiles: [],
            mergedCells: [],
            constellations: [],
          }));
        }, duration);
      }

      if (banner) {
        if (bannerTimerRef.current !== null) {
          window.clearTimeout(bannerTimerRef.current);
        }
        const bannerDuration = explosions.length > 0 ? 3400 : 2800;
        bannerTimerRef.current = window.setTimeout(() => {
          setFx((prev) => ({
            ...prev,
            lastBanner: null,
          }));
        }, bannerDuration);
      }
    },
    [],
  );

  const resetSpectatorFx = useCallback(() => {
    if (cpuFxTimerRef.current !== null) {
      window.clearTimeout(cpuFxTimerRef.current);
      cpuFxTimerRef.current = null;
    }
    setCpuFx(EMPTY_SPECTATOR_FX);
    for (const timerId of Object.values(remoteFxTimersRef.current)) {
      window.clearTimeout(timerId);
    }
    remoteFxTimersRef.current = {};
    remoteFxLastSeqRef.current = {};
    setRemoteFxBySlot({});
  }, []);

  const triggerCpuFx = useCallback(
    (
      placedCells: PlacedCell[],
      mergedCells: CellCoord[],
      mergingTiles: MergingTile[],
      explosions: SupernovaEvent[],
      constellations: ConstellationEvent[],
      chainCount: number,
    ) => {
      if (cpuFxTimerRef.current !== null) {
        window.clearTimeout(cpuFxTimerRef.current);
        cpuFxTimerRef.current = null;
      }
      setCpuFx((prev) => ({
        moveSeq: prev.moveSeq + 1,
        placedCells,
        mergedCells,
        mergingTiles,
        explosions,
        constellations,
      }));
      const extraChainMs = Math.max(0, chainCount - 1) * 220;
      const duration = (explosions.length > 0 ? 1150 : 860) + extraChainMs;
      cpuFxTimerRef.current = window.setTimeout(() => {
        cpuFxTimerRef.current = null;
        setCpuFx((prev) => ({
          ...prev,
          placedCells: [],
          mergedCells: [],
          mergingTiles: [],
          explosions: [],
          constellations: [],
        }));
      }, duration);
    },
    [],
  );

  const syncRemotePlayersFx = useCallback((players: RemotePlayer[]) => {
    for (const p of players) {
      const fxPayload: RemoteMoveFx | null | undefined = p.lastFx;
      if (!fxPayload || fxPayload.seq <= 0) continue;
      const prevSeq = remoteFxLastSeqRef.current[p.slot] ?? 0;
      if (fxPayload.seq <= prevSeq) continue;
      remoteFxLastSeqRef.current[p.slot] = fxPayload.seq;

      const existingTimer = remoteFxTimersRef.current[p.slot];
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }

      setRemoteFxBySlot((prev) => ({
        ...prev,
        [p.slot]: {
          moveSeq: fxPayload.seq,
          placedCells: fxPayload.placedCells ?? [],
          mergedCells: fxPayload.mergedCells ?? [],
          mergingTiles: fxPayload.mergingTiles ?? [],
          explosions: fxPayload.explosions ?? [],
          constellations: fxPayload.constellations ?? [],
        },
      }));

      const hasBlast = (fxPayload.explosions?.length ?? 0) > 0;
      const extraChainMs = Math.max(0, (fxPayload.chainCount ?? 0) - 1) * 220;
      const duration = (hasBlast ? 1150 : 860) + extraChainMs;
      remoteFxTimersRef.current[p.slot] = window.setTimeout(() => {
        delete remoteFxTimersRef.current[p.slot];
        setRemoteFxBySlot((prev) => {
          const cur = prev[p.slot];
          if (!cur) return prev;
          return {
            ...prev,
            [p.slot]: {
              ...cur,
              placedCells: [],
              mergedCells: [],
              mergingTiles: [],
              explosions: [],
              constellations: [],
            },
          };
        });
      }, duration);
    }
  }, []);

  const clearReconnectTimers = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (pingTimeoutRef.current !== null) {
      window.clearTimeout(pingTimeoutRef.current);
      pingTimeoutRef.current = null;
    }
  }, []);

  const closeSocket = useCallback(() => {
    intentionalCloseRef.current = true;
    mpSessionRef.current = null;
    reconnectAttemptRef.current = 0;
    clearReconnectTimers();
    if (adventureEndTimerRef.current !== null) {
      window.clearTimeout(adventureEndTimerRef.current);
      adventureEndTimerRef.current = null;
    }
    if (wsRef.current) {
      const oldWs = wsRef.current;
      wsRef.current = null;
      oldWs.onopen = null;
      oldWs.onclose = null;
      oldWs.onerror = null;
      oldWs.onmessage = null;
      try {
        if (oldWs.readyState === WebSocket.OPEN) {
          oldWs.send(JSON.stringify({ type: 'leave_room' }));
        }
        oldWs.close();
      } catch {
        // Ignore close errors
      }
    }
    setRoomCode(null);
    setWaitingForPeer(false);
    setConnecting(false);
    setReconnecting(false);
    setRemotePlayers([]);
    setPeerNotice(null);
    setIsSpectator(false);
    setSpectatorCount(0);
    setPeekingOpponent(false);
    resetSpectatorFx();
  }, [clearReconnectTimers, resetSpectatorFx]);

  const scheduleReconnectRef = useRef<() => void>(() => {});

  const ensureSocket = useCallback(
    (onOpenSend: () => void) => {
      setMpError(null);
      intentionalCloseRef.current = false;
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        onOpenSend();
        return;
      }

      if (wsRef.current) {
        const oldWs = wsRef.current;
        wsRef.current = null;
        oldWs.onopen = null;
        oldWs.onclose = null;
        oldWs.onerror = null;
        oldWs.onmessage = null;
        try {
          oldWs.close();
        } catch {
          // Ignore
        }
      }

      setConnecting(true);
      const ws = new WebSocket(getWebSocketUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        if (wsRef.current !== ws) return;
        setConnecting(false);
        onOpenSend();
      };

      ws.onerror = () => {
        if (wsRef.current !== ws) return;
        setConnecting(false);
        if (!mpSessionRef.current) {
          setMpError('Não foi possível conectar ao servidor multiplayer.');
        }
      };

      ws.onclose = () => {
        if (wsRef.current !== ws) return;
        wsRef.current = null;
        setConnecting(false);
        if (pingTimeoutRef.current !== null) {
          window.clearTimeout(pingTimeoutRef.current);
          pingTimeoutRef.current = null;
        }
        if (!intentionalCloseRef.current && mpSessionRef.current) {
          scheduleReconnectRef.current();
        }
      };

      ws.onmessage = (event) => {
        if (wsRef.current !== ws) return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }

        if (msg.type === 'pong') {
          if (pingTimeoutRef.current !== null) {
            window.clearTimeout(pingTimeoutRef.current);
            pingTimeoutRef.current = null;
          }
          // Resync local competitive score & board upon confirming a live socket after resume.
          if (
            activeModeRef.current === 'comp-online' &&
            !isSpectatorRef.current &&
            ws.readyState === WebSocket.OPEN
          ) {
            const gs = gameStateRef.current;
            ws.send(
              JSON.stringify({
                type: 'comp_progress',
                score: gs.score,
                supernovas: gs.supernovas,
                moves: gs.moves,
                gameOver: gs.gameOver,
                lastEvent: null,
                board: serializeBoard(gs.board),
              }),
            );
          }
          return;
        }

        if (msg.type === 'error') {
          setMpError(msg.message);
          return;
        }

        if (msg.type === 'room_created') {
          mpSessionRef.current = {
            code: msg.code,
            token: msg.reconnectToken ?? null,
            mode: msg.mode,
            isSpectator: false,
            name: playerNameRef.current,
          };
          reconnectAttemptRef.current = 0;
          setReconnecting(false);
          setRoomCode(msg.code);
          setMySlot(msg.slot);
          setRemotePlayers(msg.players);
          setWaitingForPeer(true);
          setMpError(null);
          return;
        }

        if (msg.type === 'game_start') {
          mpSessionRef.current = {
            code: msg.code,
            token: msg.reconnectToken ?? mpSessionRef.current?.token ?? null,
            mode: msg.mode,
            isSpectator: false,
            name: playerNameRef.current,
          };
          reconnectAttemptRef.current = 0;
          setReconnecting(false);
          setRoomCode(msg.code);
          setMySlot(msg.slot);
          setRemotePlayers(msg.players);
          setIsSpectator(false);
          setSpectatorCount(msg.spectatorCount ?? 0);
          setPeekingOpponent(false);
          setWaitingForPeer(false);
          setMpModalOpen(false);
          setMpError(null);
          setPeerNotice(null);
          setBeatRecordThisRun(false);
          setCursorPos(null);
          setFx(EMPTY_FX);
          resetSpectatorFx();

          if (msg.mode === 'coop' && msg.gameState) {
            beginPendingRun('coop-online');
            rngRef.current = Math.random;
            setCompEndsAt(null);
            setCompSecondsLeft(null);
            setActiveMode('coop-online');
            setGameState(msg.gameState);
            setOnlineTurn(msg.turnIndex);
          } else {
            beginPendingRun('comp-online');
            activeCompAttacksRef.current = sanitizeCompAttacks(msg.compAttacks);
            const seeded = msg.seed ? createSeededRng(msg.seed) : Math.random;
            rngRef.current = seeded;
            setCompFormat(msg.compFormat === 'blitz' ? 'blitz' : 'survival');
            setCompEndsAt(msg.endsAt ?? null);
            setCompSecondsLeft(
              msg.endsAt ? Math.max(0, Math.ceil((msg.endsAt - Date.now()) / 1000)) : null,
            );
            const initial = createInitialState(seeded, { hardMode: Boolean(msg.hardMode) });
            setActiveMode('comp-online');
            setGameState(initial);
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'comp_progress',
                  score: 0,
                  supernovas: 0,
                  moves: 0,
                  gameOver: false,
                  lastEvent: null,
                  board: serializeBoard(initial.board),
                }),
              );
            }
          }
          return;
        }

        if (msg.type === 'rejoin_ok') {
          mpSessionRef.current = {
            code: msg.code,
            token: msg.reconnectToken ?? mpSessionRef.current?.token ?? null,
            mode: msg.mode,
            isSpectator: false,
            name: playerNameRef.current,
          };
          reconnectAttemptRef.current = 0;
          setReconnecting(false);
          setRoomCode(msg.code);
          setMySlot(msg.slot);
          setRemotePlayers(msg.players);
          setIsSpectator(false);
          setSpectatorCount(msg.spectatorCount ?? 0);
          setWaitingForPeer(!msg.started);
          setMpError(null);
          setPeerNotice(null);

          if (msg.mode === 'coop') {
            if (msg.started && msg.gameState) {
              setMpModalOpen(false);
              setActiveMode('coop-online');
              setGameState(msg.gameState);
              setOnlineTurn(msg.turnIndex);
            }
          } else {
            activeCompAttacksRef.current = sanitizeCompAttacks(msg.compAttacks);
            setCompFormat(msg.compFormat === 'blitz' ? 'blitz' : 'survival');
            setCompEndsAt(msg.endsAt ?? null);
            setCompSecondsLeft(
              msg.endsAt ? Math.max(0, Math.ceil((msg.endsAt - Date.now()) / 1000)) : null,
            );
            if (msg.started) {
              setMpModalOpen(false);
              if (activeModeRef.current !== 'comp-online') {
                const seeded = msg.seed ? createSeededRng(msg.seed) : Math.random;
                rngRef.current = seeded;
                setActiveMode('comp-online');
                setGameState(createInitialState(seeded, { hardMode: Boolean(msg.hardMode) }));
              }
            }
          }
          return;
        }

        if (msg.type === 'rejoin_failed') {
          mpSessionRef.current = null;
          clearReconnectTimers();
          setReconnecting(false);
          if (
            activeModeRef.current === 'comp-online' ||
            activeModeRef.current === 'coop-online'
          ) {
            setPeerNotice(msg.message || 'Conexão com a sala perdida.');
          } else {
            setWaitingForPeer(false);
            setMpError(msg.message || 'Conexão com a sala perdida.');
          }
          return;
        }

        if (msg.type === 'peer_disconnected') {
          setRemotePlayers(msg.players);
          return;
        }

        if (msg.type === 'peer_reconnected') {
          setRemotePlayers(msg.players);
          syncRemotePlayersFx(msg.players);
          return;
        }

        if (msg.type === 'spectator_join') {
          mpSessionRef.current = {
            code: msg.code,
            token: null,
            mode: msg.mode,
            isSpectator: true,
            name: playerNameRef.current,
          };
          reconnectAttemptRef.current = 0;
          setReconnecting(false);
          setRoomCode(msg.code);
          setMySlot(-1);
          setRemotePlayers(msg.players);
          setIsSpectator(true);
          setSpectatorCount(msg.spectatorCount ?? 1);
          setPeekingOpponent(false);
          setWaitingForPeer(false);
          setMpModalOpen(false);
          setMpError(null);
          setPeerNotice(null);
          setCursorPos(null);
          setFx(EMPTY_FX);
          resetSpectatorFx();

          if (msg.mode === 'coop') {
            setCompEndsAt(null);
            setCompSecondsLeft(null);
            setActiveMode('coop-online');
            if (msg.gameState) setGameState(msg.gameState);
            setOnlineTurn(msg.turnIndex);
          } else {
            setCompFormat(msg.compFormat === 'blitz' ? 'blitz' : 'survival');
            setCompEndsAt(msg.endsAt ?? null);
            setCompSecondsLeft(
              msg.endsAt ? Math.max(0, Math.ceil((msg.endsAt - Date.now()) / 1000)) : null,
            );
            setActiveMode('comp-online');
          }
          return;
        }

        if (msg.type === 'spectator_count') {
          setSpectatorCount(msg.count);
          return;
        }

        if (msg.type === 'coop_state') {
          setGameState(msg.gameState);
          setOnlineTurn(msg.turnIndex);
          updateBestIfNeeded(msg.gameState.score);
          const lm = msg.lastMove;
          if (lm) {
            const hyperAdded = Array.isArray(lm.explosions)
              ? lm.explosions.filter((e) => e.isHypernova).length
              : 0;
            if (!isSpectatorRef.current) {
              recordMoveInActiveRun({
                mode: 'coop-online',
                moves: msg.gameState.moves,
                score: msg.gameState.score,
                supernovas: msg.gameState.supernovas,
                hypernovasAdded: hyperAdded,
                constellationsAdded: 0,
                chainCount: lm.chainCount ?? 0,
              });
              if (msg.gameState.gameOver) {
                finishActiveRun('completed', {
                  moves: msg.gameState.moves,
                  score: msg.gameState.score,
                  supernovas: msg.gameState.supernovas,
                });
              }
            }
            triggerFx(
              lm.mergedCells,
              lm.mergingTiles ?? [],
              lm.placedCells ?? [],
              lm.explosions,
              lm.pointsGained,
              lm.starsCreated,
              lm.chainCount ?? 0,
              lm.constellations ?? [],
            );
          }
          return;
        }

        if (msg.type === 'comp_state') {
          setRemotePlayers(msg.players);
          syncRemotePlayersFx(msg.players);
          return;
        }

        if (msg.type === 'comp_disruption') {
          setGameState((prev) => {
            const res = injectDebrisTile(prev, rngRef.current);
            const nextState = res.injected ? res.state : prev;
            if (res.injected && ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'comp_progress',
                  score: nextState.score,
                  supernovas: nextState.supernovas,
                  moves: nextState.moves,
                  gameOver: nextState.gameOver,
                  lastEvent: 'Recebeu detrito!',
                  board: serializeBoard(nextState.board),
                  attacksHandled: true,
                }),
              );
            }
            return nextState;
          });
          playMoveSound(mutedRef.current);
          triggerHaptic('danger');
          setFx((prev) => ({
            ...prev,
            bannerSeq: prev.bannerSeq + 1,
            lastBanner: `☄️ Supernova de ${msg.fromName}! +1 detrito`,
            bannerTone: 'super',
          }));
          if (bannerTimerRef.current !== null) {
            window.clearTimeout(bannerTimerRef.current);
          }
          bannerTimerRef.current = window.setTimeout(() => {
            setFx((prev) => ({ ...prev, lastBanner: null }));
          }, 2600);
          return;
        }

        if (msg.type === 'comp_attack') {
          let bannerText: string | null = null;
          let gravFx: ReturnType<typeof applyGravityDown> | null = null;
          setGameState((prev) => {
            const applied = applyIncomingCompAttack(prev, msg.attack, rngRef.current);
            if (!applied.changed) return prev;
            bannerText = applied.formatBanner(msg.fromName);
            if (
              applied.gravityResult &&
              (applied.gravityResult.pointsGained > 0 ||
                applied.gravityResult.explosions.length > 0 ||
                applied.gravityResult.mergedCells.length > 0)
            ) {
              gravFx = applied.gravityResult;
            }
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'comp_progress',
                  score: applied.state.score,
                  supernovas: applied.state.supernovas,
                  moves: applied.state.moves,
                  gameOver: applied.state.gameOver,
                  lastEvent: applied.eventLabel,
                  board: serializeBoard(applied.state.board),
                  attacksHandled: true,
                }),
              );
            }
            return applied.state;
          });
          if (gravFx) {
            const g = gravFx as ReturnType<typeof applyGravityDown>;
            triggerFx(
              g.mergedCells,
              g.mergingTiles,
              [],
              g.explosions,
              g.pointsGained,
              g.starsCreated,
              g.chainCount,
              g.constellations,
              null,
              false,
              1,
              g.anomalyTriggered,
            );
          } else {
            playMoveSound(mutedRef.current);
          }
          triggerHaptic('danger');
          const resolvedBanner =
            bannerText ??
            applyIncomingCompAttack(gameStateRef.current, msg.attack, () => 0.5).formatBanner(
              msg.fromName,
            );
          setFx((prev) => ({
            ...prev,
            bannerSeq: prev.bannerSeq + 1,
            lastBanner: resolvedBanner,
            bannerTone: 'super',
          }));
          if (bannerTimerRef.current !== null) {
            window.clearTimeout(bannerTimerRef.current);
          }
          bannerTimerRef.current = window.setTimeout(() => {
            setFx((prev) => ({ ...prev, lastBanner: null }));
          }, 2800);
          return;
        }

        if (msg.type === 'peer_left') {
          mpSessionRef.current = null;
          clearReconnectTimers();
          setReconnecting(false);
          setRemotePlayers(msg.players);
          setPeerNotice(`${msg.name} saiu da sala.`);
        }
      };
    },
    [clearReconnectTimers, resetSpectatorFx, syncRemotePlayersFx, triggerFx, updateBestIfNeeded],
  );

  const attemptReconnect = useCallback(() => {
    const session = mpSessionRef.current;
    if (!session || intentionalCloseRef.current) return;
    setReconnecting(true);
    ensureSocket(() => {
      const ws = wsRef.current;
      const latest = mpSessionRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || !latest) return;
      if (latest.isSpectator) {
        ws.send(
          JSON.stringify({
            type: 'join_room',
            code: latest.code,
            name: latest.name,
          }),
        );
        return;
      }
      if (!latest.token) return;
      const gs = gameStateRef.current;
      const progress =
        latest.mode === 'comp' && activeModeRef.current === 'comp-online'
          ? {
              score: gs.score,
              supernovas: gs.supernovas,
              moves: gs.moves,
              gameOver: gs.gameOver,
              lastEvent: null,
              board: serializeBoard(gs.board),
            }
          : undefined;
      ws.send(
        JSON.stringify({
          type: 'rejoin_room',
          code: latest.code,
          token: latest.token,
          progress,
        }),
      );
    });
  }, [ensureSocket]);

  const scheduleReconnect = useCallback(() => {
    if (!mpSessionRef.current || intentionalCloseRef.current) return;
    if (reconnectTimerRef.current !== null) return;
    setReconnecting(true);
    const delay = Math.min(5000, 500 * Math.pow(2, Math.min(reconnectAttemptRef.current, 4)));
    reconnectAttemptRef.current += 1;
    reconnectTimerRef.current = window.setTimeout(() => {
      reconnectTimerRef.current = null;
      attemptReconnect();
    }, delay);
  }, [attemptReconnect]);

  scheduleReconnectRef.current = scheduleReconnect;

  // Automatically verify or reconnect the multiplayer WebSocket when the user
  // returns from minimizing the app/tab or regaining network connectivity.
  useEffect(() => {
    const verifyOrReconnect = () => {
      if (!mpSessionRef.current || intentionalCloseRef.current) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        reconnectAttemptRef.current = 0;
        clearReconnectTimers();
        attemptReconnect();
        return;
      }
      if (ws.readyState === WebSocket.CONNECTING) {
        return;
      }
      // Socket claims to be OPEN, but mobile OSes often leave half-open zombie
      // sockets after backgrounding. Probe with a short ping/pong timeout.
      if (pingTimeoutRef.current !== null) {
        window.clearTimeout(pingTimeoutRef.current);
      }
      try {
        ws.send(JSON.stringify({ type: 'ping' }));
      } catch {
        reconnectAttemptRef.current = 0;
        clearReconnectTimers();
        attemptReconnect();
        return;
      }
      pingTimeoutRef.current = window.setTimeout(() => {
        pingTimeoutRef.current = null;
        if (!mpSessionRef.current || intentionalCloseRef.current) return;
        const stale = wsRef.current;
        if (stale) {
          wsRef.current = null;
          stale.onopen = null;
          stale.onclose = null;
          stale.onerror = null;
          stale.onmessage = null;
          try {
            stale.close();
          } catch {
            // Ignore
          }
        }
        reconnectAttemptRef.current = 0;
        attemptReconnect();
      }, 2500);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        verifyOrReconnect();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', verifyOrReconnect);
    window.addEventListener('pageshow', verifyOrReconnect);
    const removeNativeResume = registerAppResumeHandler(verifyOrReconnect);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', verifyOrReconnect);
      window.removeEventListener('pageshow', verifyOrReconnect);
      removeNativeResume();
    };
  }, [attemptReconnect, clearReconnectTimers]);

  // Check URL invite params on first load (web) and incoming native deep links (Android App Links):
  // open the focused invite-join prompt asking only for the player's name and wait.
  const applyInviteUrl = useCallback((rawUrl: string) => {
    const invite = parseInviteUrl(rawUrl);
    if (!invite) return;
    setInitialJoinCode(invite.room);
    if (invite.mode) {
      setMpModalMode(invite.mode);
    } else {
      setMpModalMode('comp');
    }
    if (!loadPlayerName()) {
      setPlayerName(pickRandomAstronomyName());
    }
    setRulesOpen(false);
    setLeaderboardModalOpen(false);
    setProfileModalOpen(false);
    setPuzzlesModalOpen(false);
    setAdventureModalOpen(false);
    setMpModalOpen(true);
  }, []);

  const inviteParsedRef = useRef(false);
  useEffect(() => {
    if (!inviteParsedRef.current) {
      inviteParsedRef.current = true;
      applyInviteUrl(window.location.href);
    }
    const unregisterDeepLinks = registerDeepLinkHandler(applyInviteUrl);
    return () => {
      unregisterDeepLinks();
      if (fxTimerRef.current !== null) {
        window.clearTimeout(fxTimerRef.current);
      }
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
      if (adventureEndTimerRef.current !== null) {
        window.clearTimeout(adventureEndTimerRef.current);
      }
    };
  }, [applyInviteUrl]);

  const handleRotate = useCallback(
    (delta = 1) => {
      if (mpModalOpen || rulesOpen || gameState.gameOver || gameState.hardMode) return;
      if (activeMode === 'coop-online' && (onlineTurn !== mySlot || peerNotice)) return;
      if (gameState.currentPiece.kind !== 'double') return;

      setGameState((prev) => ({
        ...prev,
        currentPiece: rotatePiece(prev.currentPiece, delta),
      }));
      playMoveSound(mutedRef.current);
      triggerHaptic('tap');
    },
    [
      activeMode,
      gameState.currentPiece.kind,
      gameState.gameOver,
      gameState.hardMode,
      mpModalOpen,
      mySlot,
      onlineTurn,
      peerNotice,
      rulesOpen,
    ],
  );

  const handlePlace = useCallback(
    (row: number, col: number) => {
      if (mpModalOpen || rulesOpen) return;

      if (activeMode === 'coop-online') {
        if (gameState.gameOver || onlineTurn !== mySlot || peerNotice) return;
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'coop_place',
              row,
              col,
              orientation: gameState.currentPiece.orientation,
            }),
          );
        }
        return;
      }

      if (
        gameState.gameOver ||
        (activeMode === 'puzzle' && puzzleStatus !== 'playing') ||
        (activeMode === 'adventure' && adventureStatus !== 'playing')
      ) {
        return;
      }

      const prevSector = getStarSystemForSupernovas(gameState.supernovas);
      const result = placeTile(gameState, row, col, rngRef.current);
      if (!result.placed) return;

      if (!onboarded) {
        setOnboarded(true);
        markOnboarded();
      }

      const nextSector = getStarSystemForSupernovas(result.state.supernovas);
      const newSectorName = nextSector.id !== prevSector.id ? nextSector.name : null;

      let finalState = result.state;
      let adventureDynamicBanner: string | null = null;
      let dynamicBannerTone: BannerTone = 'super';
      let fxMergedCells = result.mergedCells;
      let fxMergingTiles = result.mergingTiles;
      let fxExplosions = result.explosions;
      let fxConstellations = result.constellations;
      let fxPointsGained = result.pointsGained;
      let fxStarsCreated = result.starsCreated;
      let fxChainCount = result.chainCount;
      let fxAnomalyTriggered = result.anomalyTriggered;

      if (activeMode === 'adventure' && activeStage) {
        let nextMetrics = updateAdventureMetrics(adventureMetrics, {
          constellations: result.constellations,
          starsCreated: result.starsCreated,
          mergedCells: result.mergedCells,
        });

        let evalRes = evaluateStageObjective(activeStage.objective, finalState, nextMetrics);

        const computeEndDelay = (
          exps: SupernovaEvent[],
          mTiles: MergingTile[],
          mCells: CellCoord[],
          consts: ConstellationEvent[],
          chains: number,
        ) => {
          const hasFx =
            exps.length > 0 || mTiles.length > 0 || mCells.length > 0 || consts.length > 0;
          const extraChainMs = Math.max(0, chains - 1) * 220;
          return hasFx ? (exps.length > 0 ? 1150 : 860) + extraChainMs + 120 : 360;
        };

        if (!evalRes.completed) {
          if (
            activeStage.modifiers.gravityInterval &&
            finalState.moves > 0 &&
            finalState.moves % activeStage.modifiers.gravityInterval === 0
          ) {
            const grav = applyGravityDown(finalState, rngRef.current);
            finalState = grav.state;
            if (grav.movedCount > 0) {
              adventureDynamicBanner =
                grav.pointsGained > 0
                  ? `⬇️ Gravidade +${grav.pointsGained} pts!`
                  : '⬇️ Pulso Gravitacional!';
            }
            if (
              grav.pointsGained > 0 ||
              grav.explosions.length > 0 ||
              grav.mergedCells.length > 0
            ) {
              fxMergedCells = [...fxMergedCells, ...grav.mergedCells];
              fxMergingTiles = [...fxMergingTiles, ...grav.mergingTiles];
              fxExplosions = [...fxExplosions, ...grav.explosions];
              fxConstellations = [...fxConstellations, ...grav.constellations];
              fxPointsGained += grav.pointsGained;
              fxStarsCreated += grav.starsCreated;
              fxChainCount += grav.chainCount;
              fxAnomalyTriggered = fxAnomalyTriggered || grav.anomalyTriggered;

              nextMetrics = updateAdventureMetrics(nextMetrics, {
                constellations: grav.constellations,
                starsCreated: grav.starsCreated,
                mergedCells: grav.mergedCells,
              });
              evalRes = evaluateStageObjective(activeStage.objective, finalState, nextMetrics);
            }
          }
          if (
            !evalRes.completed &&
            !finalState.gameOver &&
            activeStage.modifiers.debrisInterval &&
            finalState.moves > 0 &&
            finalState.moves % activeStage.modifiers.debrisInterval === 0
          ) {
            const deb = injectDebrisTile(finalState, rngRef.current);
            finalState = deb.state;
            if (deb.injected) {
              adventureDynamicBanner = adventureDynamicBanner
                ? '⬇️ Gravidade + ☄️ Detrito!'
                : '☄️ Tempestade de Poeira!';
            }
          }
        }

        setAdventureMetrics(nextMetrics);
        const endDelayMs = computeEndDelay(
          fxExplosions,
          fxMergingTiles,
          fxMergedCells,
          fxConstellations,
          fxChainCount,
        );

        if (evalRes.completed) {
          const stars = computeStageStars(activeStage, {
            moves: finalState.moves,
            score: finalState.score,
          });
          setAdventureStarsEarned(stars);
          const nextProgress = saveAdventureStageResult(activeStage.id, stars, finalState.score);
          setAdventureProgress(nextProgress);
          if (finalState.score > 0) {
            const syncName = playerNameRef.current.trim() || pickRandomAstronomyName();
            if (!loadPlayerName()) {
              savePlayerName(syncName);
            }
            void submitAdventureStageLeaderboard(activeStage.id, {
              name: syncName,
              score: finalState.score,
              stars,
              moves: finalState.moves,
              clientId: telemetryClientIdRef.current,
            });
            const totals = computeAdventureTotals(nextProgress);
            if (totals.totalScore > 0 || totals.totalStars > 0) {
              void submitAdventureOverallLeaderboard({
                name: syncName,
                score: totals.totalScore,
                stars: totals.totalStars,
                stagesCompleted: totals.stagesCompleted,
                clientId: telemetryClientIdRef.current,
              });
            }
          }
          setAdventureStatus('finishing');
          if (adventureEndTimerRef.current !== null) {
            window.clearTimeout(adventureEndTimerRef.current);
          }
          adventureEndTimerRef.current = window.setTimeout(() => {
            adventureEndTimerRef.current = null;
            setAdventureStatus('won');
            playSectorAdvanceSound(mutedRef.current);
            triggerHaptic('supernova');
          }, endDelayMs);
        } else if (
          finalState.gameOver ||
          (activeStage.maxMoves !== null && finalState.moves >= activeStage.maxMoves)
        ) {
          setAdventureStatus('finishing');
          if (adventureEndTimerRef.current !== null) {
            window.clearTimeout(adventureEndTimerRef.current);
          }
          adventureEndTimerRef.current = window.setTimeout(() => {
            adventureEndTimerRef.current = null;
            setAdventureStatus('lost');
          }, endDelayMs);
        }
      } else if (activeMode === 'puzzle' && activePuzzle) {
        const won = activePuzzle.checkWin(result.state, result);
        if (won) {
          setPuzzleStatus('won');
          setSolvedPuzzleIds(markPuzzleSolved(activePuzzle.id));
          playSectorAdvanceSound(mutedRef.current);
        } else if (result.state.moves >= activePuzzle.maxMoves) {
          setPuzzleStatus('lost');
        } else {
          const nextIdx = result.state.moves;
          finalState = {
            ...result.state,
            currentPiece: activePuzzle.pieces[nextIdx] ?? result.state.currentPiece,
            nextPiece: activePuzzle.pieces[nextIdx + 1] ?? result.state.nextPiece,
            disableHold: true,
          };
        }
      } else if (activeMode === 'daily') {
        const dailyDyn = applyDailyTurnDynamics(finalState, dailyInfo, dailyEventRngRef.current);
        finalState = dailyDyn.state;
        if (dailyDyn.banner) {
          adventureDynamicBanner = dailyDyn.banner;
          dynamicBannerTone = dailyDyn.bannerTone;
        }
        const grav = dailyDyn.gravityResult;
        if (
          grav &&
          (grav.pointsGained > 0 || grav.explosions.length > 0 || grav.mergedCells.length > 0)
        ) {
          fxMergedCells = [...fxMergedCells, ...grav.mergedCells];
          fxMergingTiles = [...fxMergingTiles, ...grav.mergingTiles];
          fxExplosions = [...fxExplosions, ...grav.explosions];
          fxConstellations = [...fxConstellations, ...grav.constellations];
          fxPointsGained += grav.pointsGained;
          fxStarsCreated += grav.starsCreated;
          fxChainCount += grav.chainCount;
          fxAnomalyTriggered = fxAnomalyTriggered || grav.anomalyTriggered;
        }
      }

      let compCounterBanner: string | null = null;
      if (
        (activeMode === 'comp-online' || activeMode === 'vs-cpu') &&
        !finalState.gameOver &&
        result.constellations.some((c) => c.multiplier >= 2)
      ) {
        const cleared = clearOneDebrisTile(finalState, rngRef.current);
        if (cleared.cleared) {
          finalState = cleared.state;
          compCounterBanner = '🛡️ Contra-ataque! Detrito vaporizado!';
        }
      }

      if (fxPointsGained > 0) {
        const moveNum = finalState.moves;
        setBestMove((prev) =>
          !prev || fxPointsGained > prev.points
            ? { points: fxPointsGained, move: moveNum }
            : prev,
        );
      }

      setGameState(finalState);
      updateBestIfNeeded(
        finalState.score,
        finalState.supernovas,
        finalState.moves,
        Boolean(finalState.hardMode),
      );

      {
        const statsMode = resolveStatsMode(activeMode, Boolean(finalState.hardMode));
        const hyperAdded = fxExplosions.filter((e) => e.isHypernova).length;
        const stageId = activeMode === 'adventure' ? activeStage?.id : undefined;
        recordMoveInActiveRun({
          mode: statsMode,
          stageId,
          moves: finalState.moves,
          score: finalState.score,
          supernovas: finalState.supernovas,
          hypernovasAdded: hyperAdded,
          constellationsAdded: fxConstellations.length,
          chainCount: fxChainCount,
        });

        if (activeMode === 'adventure' && activeStage) {
          const advEvalNow = evaluateStageObjective(
            activeStage.objective,
            finalState,
            updateAdventureMetrics(adventureMetrics, {
              constellations: result.constellations,
              starsCreated: result.starsCreated,
              mergedCells: result.mergedCells,
            }),
          );
          if (advEvalNow.completed) {
            finishActiveRun('won', {
              moves: finalState.moves,
              score: finalState.score,
              supernovas: finalState.supernovas,
            });
          } else if (
            finalState.gameOver ||
            (activeStage.maxMoves !== null && finalState.moves >= activeStage.maxMoves)
          ) {
            finishActiveRun('lost', {
              moves: finalState.moves,
              score: finalState.score,
              supernovas: finalState.supernovas,
            });
          }
        } else if (activeMode === 'puzzle' && activePuzzle) {
          if (activePuzzle.checkWin(result.state, result)) {
            finishActiveRun('won', {
              moves: finalState.moves,
              score: finalState.score,
              supernovas: finalState.supernovas,
            });
          } else if (result.state.moves >= activePuzzle.maxMoves) {
            finishActiveRun('lost', {
              moves: finalState.moves,
              score: finalState.score,
              supernovas: finalState.supernovas,
            });
          }
        } else if (finalState.gameOver) {
          let outcome: StatsOutcome = 'completed';
          if (activeMode === 'vs-cpu' && cpuOpponentState?.gameOver) {
            outcome = finalState.score >= cpuOpponentState.score ? 'won' : 'lost';
          }
          finishActiveRun(outcome, {
            moves: finalState.moves,
            score: finalState.score,
            supernovas: finalState.supernovas,
          });
        }
      }

      if (activeMode !== 'puzzle') {
        const hasCross = result.constellations.some((c) => c.multiplier >= 2);
        setProfileStats(
          updateProfileStats((prev) => ({
            ...prev,
            gamesPlayed: prev.gamesPlayed + (gameState.moves === 0 ? 1 : 0),
            totalMoves: prev.totalMoves + 1,
            totalSupernovas: prev.totalSupernovas + result.explosions.length,
            totalConstellations: prev.totalConstellations + result.constellations.length,
            maxCombo: Math.max(prev.maxCombo, result.chainCount),
            maxSupernovasInRun: Math.max(prev.maxSupernovasInRun, finalState.supernovas),
            crossCount: prev.crossCount + (hasCross ? 1 : 0),
          })),
        );
      }

      triggerFx(
        fxMergedCells,
        fxMergingTiles,
        result.placedCells,
        fxExplosions,
        fxPointsGained,
        fxStarsCreated,
        fxChainCount,
        fxConstellations,
        newSectorName,
        result.hardModeDoubleBonus,
        result.streakMultiplier,
        fxAnomalyTriggered,
      );

      if (compCounterBanner && fxExplosions.length === 0) {
        setFx((prev) => ({
          ...prev,
          bannerSeq: prev.bannerSeq + 1,
          lastBanner: compCounterBanner,
          bannerTone: 'const',
        }));
      }

      if (adventureDynamicBanner && fxExplosions.length === 0) {
        setFx((prev) => ({
          ...prev,
          bannerSeq: prev.bannerSeq + 1,
          lastBanner: adventureDynamicBanner,
          bannerTone: dynamicBannerTone,
        }));
        if (bannerTimerRef.current !== null) {
          window.clearTimeout(bannerTimerRef.current);
        }
        bannerTimerRef.current = window.setTimeout(() => {
          setFx((prev) => ({ ...prev, lastBanner: null }));
        }, 2600);
        triggerHaptic('danger');
      }

      if (activeMode === 'vs-cpu') {
        const outgoing = buildOutgoingCompAttacks(result, activeCompAttacksRef.current);
        if (outgoing.length > 0) {
          setCpuOpponentState((prevCpu) => {
            if (!prevCpu || prevCpu.gameOver) return prevCpu;
            let updated = prevCpu;
            for (const attack of outgoing) {
              updated = applyIncomingCompAttack(updated, attack, cpuRngRef.current).state;
            }
            return updated;
          });
        }
      }

      if (activeMode === 'coop-local') {
        setLocalTurn((prev) => (prev === 0 ? 1 : 0));
      }

      if (activeMode === 'comp-online' && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        const lastEvent =
          result.explosions.length > 0
            ? result.hypernovasCount > 0
              ? `Hypernova +${result.explosionPoints}`
              : `Supernova +${result.explosionPoints}`
            : result.constellations.length > 0
              ? `Constelação ×${Math.max(...result.constellations.map((c) => c.multiplier))}!`
              : result.starsCreated > 0
                ? 'Formou ★!'
                : result.chainCount >= 2
                  ? `Combo ×${result.chainCount}!`
                  : null;

        wsRef.current.send(
          JSON.stringify({
            type: 'comp_progress',
            score: finalState.score,
            supernovas: finalState.supernovas,
            moves: finalState.moves,
            gameOver: finalState.gameOver,
            lastEvent,
            board: serializeBoard(finalState.board),
            lockedCells: finalState.lockedCells ?? [],
            lastFx: {
              seq: finalState.moves,
              placedCells: result.placedCells,
              mergedCells: fxMergedCells,
              mergingTiles: fxMergingTiles,
              explosions: fxExplosions,
              constellations: fxConstellations,
              pointsGained: fxPointsGained,
              starsCreated: fxStarsCreated,
              chainCount: fxChainCount,
            },
            attacksHandled: true,
          }),
        );

        const outgoing = buildOutgoingCompAttacks(result, activeCompAttacksRef.current);
        for (const attack of outgoing) {
          wsRef.current.send(
            JSON.stringify({
              type: 'comp_attack',
              attack,
            }),
          );
        }
      }
    },
    [
      activeMode,
      gameState,
      mpModalOpen,
      mySlot,
      onlineTurn,
      peerNotice,
      rulesOpen,
      triggerFx,
      updateBestIfNeeded,
    ],
  );

  const handleHold = useCallback(() => {
    if (
      mpModalOpen ||
      rulesOpen ||
      gameState.gameOver ||
      gameState.disableHold ||
      (gameState.holdLockedTurns ?? 0) > 0
    ) {
      return;
    }
    if (activeMode === 'coop-online') {
      if (onlineTurn !== mySlot || peerNotice) return;
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'coop_hold' }));
      }
      return;
    }
    const res = swapHoldPiece(gameState, rngRef.current);
    if (!res.swapped) return;
    setGameState(res.state);
    playMoveSound(mutedRef.current);
    triggerHaptic('tap');
  }, [activeMode, gameState, mpModalOpen, mySlot, onlineTurn, peerNotice, rulesOpen]);

  // Android hardware/gesture Back button closes modals before minimizing
  useEffect(() => {
    return registerAndroidBackHandler(() => {
      if (pendingConfirm) {
        setPendingConfirm(null);
        return true;
      }
      if (rulesOpen) {
        setRulesOpen(false);
        return true;
      }
      if (profileModalOpen) {
        setProfileModalOpen(false);
        return true;
      }
      if (puzzlesModalOpen) {
        setPuzzlesModalOpen(false);
        return true;
      }
      if (adventureModalOpen) {
        setAdventureModalOpen(false);
        return true;
      }
      if (leaderboardModalOpen) {
        setLeaderboardModalOpen(false);
        return true;
      }
      if (mpModalOpen) {
        setMpModalOpen(false);
        if (waitingForPeer) closeSocket();
        return true;
      }
      if (inspectingEndBoard) {
        setInspectingEndBoard(false);
        return true;
      }
      return false;
    });
  }, [
    adventureModalOpen,
    closeSocket,
    inspectingEndBoard,
    leaderboardModalOpen,
    mpModalOpen,
    pendingConfirm,
    profileModalOpen,
    puzzlesModalOpen,
    rulesOpen,
    waitingForPeer,
  ]);

  // Keyboard cursor navigation (Arrow keys / WASD) + Enter/Space to fix piece
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (mpModalOpen || rulesOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      let dr = 0;
      let dc = 0;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') dr = -1;
      else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') dr = 1;
      else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') dc = -1;
      else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') dc = 1;

      if (dr !== 0 || dc !== 0) {
        e.preventDefault();
        setCursorPos((prev) => {
          const base = prev ?? { row: 2, col: 2 };
          return {
            row: Math.min(GRID_SIZE - 1, Math.max(0, base.row + dr)),
            col: Math.min(GRID_SIZE - 1, Math.max(0, base.col + dc)),
          };
        });
        return;
      }

      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleRotate();
        return;
      }

      if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        handleHold();
        return;
      }

      if ((e.key === 'Enter' || e.key === ' ') && cursorPos) {
        e.preventDefault();
        handlePlace(cursorPos.row, cursorPos.col);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    cursorPos,
    handleHold,
    handlePlace,
    handleRotate,
    mpModalOpen,
    rulesOpen,
  ]);

  // Mouse wheel rotation for double pieces (scroll down = clockwise, scroll up = counter-clockwise)
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (mpModalOpen || rulesOpen) return;
      if (gameState.currentPiece.kind !== 'double' || gameState.gameOver) return;
      if (activeMode === 'coop-online' && (onlineTurn !== mySlot || peerNotice)) return;
      if (Math.abs(e.deltaY) < 4) return;

      e.preventDefault();
      const now = performance.now();
      if (now - lastWheelRef.current < 85) return;
      lastWheelRef.current = now;

      handleRotate(e.deltaY > 0 ? 1 : -1);
    };

    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, [
    activeMode,
    gameState.currentPiece.kind,
    gameState.gameOver,
    handleRotate,
    mpModalOpen,
    mySlot,
    onlineTurn,
    peerNotice,
    rulesOpen,
  ]);

  // Competitive Blitz 3-min countdown timer (online & vs CPU)
  useEffect(() => {
    if (activeMode !== 'vs-cpu') {
      blitzPausedRemainingRef.current = null;
    }
    if ((activeMode !== 'comp-online' && activeMode !== 'vs-cpu') || !compEndsAt) {
      if (blitzPausedRemainingRef.current === null) {
        setCompSecondsLeft(null);
      }
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((compEndsAt - Date.now()) / 1000));
      setCompSecondsLeft(rem);
      if (rem === 0) {
        setGameState((prev) => {
          if (prev.gameOver) return prev;
          if (
            activeMode === 'comp-online' &&
            wsRef.current &&
            wsRef.current.readyState === WebSocket.OPEN
          ) {
            wsRef.current.send(
              JSON.stringify({
                type: 'comp_progress',
                score: prev.score,
                supernovas: prev.supernovas,
                moves: prev.moves,
                gameOver: true,
                lastEvent: 'Tempo esgotado!',
              }),
            );
          }
          finishActiveRun('completed', {
            moves: prev.moves,
            score: prev.score,
            supernovas: prev.supernovas,
          });
          return { ...prev, gameOver: true };
        });
        if (activeMode === 'vs-cpu') {
          setCpuOpponentState((prev) =>
            prev && !prev.gameOver ? { ...prev, gameOver: true } : prev,
          );
        }
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [activeMode, compEndsAt]);

  // Auto-Play mode: CPU plays live on the main board
  useEffect(() => {
    if (activeMode !== 'autoplay' || cpuAutoPaused || gameState.gameOver) return;
    if (mpModalOpen || rulesOpen || profileModalOpen || puzzlesModalOpen) return;

    const timer = window.setTimeout(() => {
      const action = chooseCpuAction(gameState, cpuDifficulty, rngRef.current);
      if (action.type === 'place') {
        const prevSector = getStarSystemForSupernovas(gameState.supernovas);
        const res = placeTile(gameState, action.row, action.col, rngRef.current, action.orientation);
        if (!res.placed) return;
        const nextSector = getStarSystemForSupernovas(res.state.supernovas);
        const newSectorName = nextSector.id !== prevSector.id ? nextSector.name : null;
        setGameState(res.state);
        triggerFx(
          res.mergedCells,
          res.mergingTiles,
          res.placedCells,
          res.explosions,
          res.pointsGained,
          res.starsCreated,
          res.chainCount,
          res.constellations,
          newSectorName,
          res.hardModeDoubleBonus,
        );
      } else if (action.type === 'hold') {
        const res = swapHoldPiece(gameState, rngRef.current);
        if (res.swapped) setGameState(res.state);
      }
    }, cpuAutoSpeedMs);

    return () => window.clearTimeout(timer);
  }, [
    activeMode,
    cpuAutoPaused,
    cpuAutoSpeedMs,
    cpuDifficulty,
    gameState,
    mpModalOpen,
    profileModalOpen,
    puzzlesModalOpen,
    rulesOpen,
    triggerFx,
  ]);

  // Competitive vs CPU: AI opponent plays its own seeded board in real time
  useEffect(() => {
    if (activeMode !== 'vs-cpu' || !cpuOpponentState || cpuOpponentState.gameOver) return;
    if (mpModalOpen || rulesOpen || profileModalOpen || puzzlesModalOpen) return;

    const timer = window.setTimeout(() => {
      const action = chooseCpuAction(cpuOpponentState, cpuDifficulty, cpuRngRef.current);
      if (action.type === 'place') {
        const res = placeTile(
          cpuOpponentState,
          action.row,
          action.col,
          cpuRngRef.current,
          action.orientation,
        );
        if (!res.placed) return;
        setCpuOpponentState(res.state);
        triggerCpuFx(
          res.placedCells,
          res.mergedCells,
          res.mergingTiles,
          res.explosions,
          res.constellations,
          res.chainCount,
        );
        const ev =
          res.explosions.length > 0
            ? res.hypernovasCount > 0
              ? `Hypernova +${res.explosionPoints}`
              : `Supernova +${res.explosionPoints}`
            : res.constellations.length > 0
              ? `Constelação ×${Math.max(...res.constellations.map((c) => c.multiplier))}!`
              : res.starsCreated > 0
                ? 'Formou ★!'
                : res.chainCount >= 2
                  ? `Combo ×${res.chainCount}!`
                  : null;
        if (ev) setCpuLastEvent(ev);

        const cpuAttacks = buildOutgoingCompAttacks(res, activeCompAttacksRef.current);
        if (cpuAttacks.length > 0) {
          let lastBannerText: string | null = null;
          setGameState((prevPlayer) => {
            if (prevPlayer.gameOver) return prevPlayer;
            let updated = prevPlayer;
            for (const attack of cpuAttacks) {
              const applied = applyIncomingCompAttack(updated, attack, rngRef.current);
              if (applied.changed) {
                updated = applied.state;
                lastBannerText = applied.formatBanner(CPU_DIFFICULTY_LABEL[cpuDifficulty]);
              }
            }
            return updated;
          });
          const resolvedBanner =
            lastBannerText ??
            applyIncomingCompAttack(gameStateRef.current, cpuAttacks[0], () => 0.5).formatBanner(
              CPU_DIFFICULTY_LABEL[cpuDifficulty],
            );
          setFx((prev) => ({
            ...prev,
            bannerSeq: prev.bannerSeq + 1,
            lastBanner: resolvedBanner,
            bannerTone: 'super',
          }));
          if (bannerTimerRef.current !== null) {
            window.clearTimeout(bannerTimerRef.current);
          }
          bannerTimerRef.current = window.setTimeout(() => {
            setFx((prev) => ({ ...prev, lastBanner: null }));
          }, 2800);
          triggerHaptic('danger');
        }
      } else if (action.type === 'hold') {
        const res = swapHoldPiece(cpuOpponentState, cpuRngRef.current);
        if (res.swapped) setCpuOpponentState(res.state);
      }
    }, CPU_THINK_MS[cpuDifficulty]);

    return () => window.clearTimeout(timer);
  }, [
    activeMode,
    cpuDifficulty,
    cpuOpponentState,
    mpModalOpen,
    profileModalOpen,
    puzzlesModalOpen,
    rulesOpen,
    triggerCpuFx,
  ]);

  const startSoloWithHardMode = (useHard: boolean) => {
    closeSocket();
    beginPendingRun(useHard ? 'solo-hard' : 'solo');
    rngRef.current = Math.random;
    setCompEndsAt(null);
    setCompSecondsLeft(null);
    setShareCopied(false);
    setHardMode(useHard);
    setActiveMode('solo');
    setGameState(createInitialState(Math.random, { hardMode: useHard }));
    setBeatRecordThisRun(false);
    setCursorPos(null);
    setFx(EMPTY_FX);
  };

  const startSolo = () => {
    startSoloWithHardMode(hardMode);
  };

  const toggleHardMode = () => {
    const next = !hardMode;
    startSoloWithHardMode(next);
    triggerHaptic('tap');
  };

  const startDaily = () => {
    closeSocket();
    beginPendingRun('daily');
    const seeded = createSeededRng(dailyInfo.seed);
    const eventRng = createDailyEventRng(dailyInfo.seed);
    rngRef.current = seeded;
    dailyEventRngRef.current = eventRng;
    setCompEndsAt(null);
    setCompSecondsLeft(null);
    setShareCopied(false);
    setActiveMode('daily');
    setGameState(createDailyInitialState(dailyInfo, seeded, eventRng));
    setBeatRecordThisRun(false);
    setCursorPos(null);
    setFx(EMPTY_FX);
  };

  const handleShareResult = async () => {
    setInspectingEndBoard(true);
    const text = buildShareSummary({
      isDaily: activeMode === 'daily',
      hardMode: Boolean(gameState.hardMode),
      dayNumber: dailyInfo.dayNumber,
      phenomenonLabel:
        activeMode === 'daily'
          ? `${dailyInfo.phenomenon.icon} ${dailyInfo.phenomenon.name}`
          : undefined,
      score: gameState.score,
      supernovas: gameState.supernovas,
      moves: gameState.moves,
    });
    const outcome = await shareOrCopy({
      title: activeMode === 'daily' ? `AstroTuxa Diário #${dailyInfo.dayNumber}` : 'AstroTuxa',
      text,
    });
    if (outcome !== 'failed') {
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2200);
    }
  };

  const openMultiplayerModal = (mode: MultiplayerMode) => {
    setInitialJoinCode('');
    setMpModalMode(mode);
    setMpError(null);
    if (!loadPlayerName()) {
      setPlayerName((prev) => pickRandomAstronomyName(prev));
    }
    setMpModalOpen(true);
  };

  const handleNameChange = (name: string) => {
    setPlayerName(name);
    savePlayerName(name);
  };

  const startCpuGame = (config: {
    mode: CpuModeType;
    difficulty: CpuDifficulty;
    compFormat: CompFormat;
    compAttacks: CompAttackOptions;
    hardMode: boolean;
    speedMs: number;
  }) => {
    closeSocket();
    setMpModalOpen(false);
    setCpuDifficulty(config.difficulty);
    setCpuAutoSpeedMs(config.speedMs);
    setCpuAutoPaused(false);
    setCompFormat(config.compFormat);
    activeCompAttacksRef.current = sanitizeCompAttacks(config.compAttacks);
    setShareCopied(false);
    setBeatRecordThisRun(false);
    setCursorPos(null);
    setFx(EMPTY_FX);

    if (config.mode === 'autoplay') {
      beginPendingRun('autoplay');
      rngRef.current = Math.random;
      setCompEndsAt(null);
      setCompSecondsLeft(null);
      setCpuOpponentState(null);
      setCpuLastEvent(null);
      setActiveMode('autoplay');
      setGameState(createInitialState(Math.random, { hardMode: config.hardMode }));
    } else {
      beginPendingRun('vs-cpu');
      const seed = Math.floor(Math.random() * 2147483647) + 1;
      const pRng = createSeededRng(seed);
      const cRng = createSeededRng(seed);
      rngRef.current = pRng;
      cpuRngRef.current = cRng;
      const endsAt = config.compFormat === 'blitz' ? Date.now() + 180_000 : null;
      setCompEndsAt(endsAt);
      setCompSecondsLeft(endsAt ? 180 : null);
      setCpuLastEvent(null);
      setActiveMode('vs-cpu');
      setGameState(createInitialState(pRng, { hardMode: config.hardMode }));
      setCpuOpponentState(createInitialState(cRng, { hardMode: config.hardMode }));
    }
  };

  const startAdventureStage = (stage: AdventureStage) => {
    closeSocket();
    beginPendingRun('adventure', stage.id);
    if (adventureEndTimerRef.current !== null) {
      window.clearTimeout(adventureEndTimerRef.current);
      adventureEndTimerRef.current = null;
    }
    const seeded = createSeededRng(stage.seed + Math.floor(Math.random() * 1000));
    rngRef.current = seeded;
    setCompEndsAt(null);
    setCompSecondsLeft(null);
    setShareCopied(false);
    setAdventureModalOpen(false);
    setActiveStage(stage);
    setAdventureMetrics(createInitialAdventureMetrics());
    setAdventureStatus('playing');
    setAdventureStarsEarned(0);
    setActiveMode('adventure');
    setGameState(createAdventureInitialState(stage));
    setBeatRecordThisRun(false);
    setCursorPos(null);
    setFx(EMPTY_FX);
  };

  const startPuzzle = (puzzle: CuratedPuzzle) => {
    closeSocket();
    beginPendingRun('puzzle');
    rngRef.current = Math.random;
    setCompEndsAt(null);
    setCompSecondsLeft(null);
    setShareCopied(false);
    setPuzzlesModalOpen(false);
    setActivePuzzle(puzzle);
    setPuzzleStatus('playing');
    setActiveMode('puzzle');
    setGameState(createPuzzleInitialState(puzzle));
    setBeatRecordThisRun(false);
    setCursorPos(null);
    setFx(EMPTY_FX);
  };

  const handleCreateRoom = (
    mode: MultiplayerMode,
    format: CompFormat,
    useHard: boolean,
    attacks: CompAttackOptions,
  ) => {
    const cleanName = playerName.trim() || pickRandomAstronomyName();
    setPlayerName(cleanName);
    savePlayerName(cleanName);
    activeCompAttacksRef.current = sanitizeCompAttacks(attacks);
    ensureSocket(() => {
      wsRef.current?.send(
        JSON.stringify({
          type: 'create_room',
          mode,
          compFormat: format,
          compAttacks: attacks,
          hardMode: useHard,
          name: cleanName,
        }),
      );
    });
  };

  const handleJoinRoom = (code: string) => {
    const cleanName = playerName.trim() || pickRandomAstronomyName();
    setPlayerName(cleanName);
    savePlayerName(cleanName);
    ensureSocket(() => {
      wsRef.current?.send(
        JSON.stringify({
          type: 'join_room',
          code,
          name: cleanName,
        }),
      );
    });
  };

  const handleStartLocalCoop = () => {
    closeSocket();
    beginPendingRun('coop-local');
    setMpModalOpen(false);
    setActiveMode('coop-local');
    setLocalTurn(0);
    setGameState(createInitialState());
    setBeatRecordThisRun(false);
    setCursorPos(null);
    setFx(EMPTY_FX);
  };

  const handleRestart = () => {
    if (activeMode === 'coop-online' || activeMode === 'comp-online') {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && !peerNotice) {
        wsRef.current.send(JSON.stringify({ type: 'rematch' }));
      } else {
        startSolo();
      }
      return;
    }

    if (activeMode === 'daily') {
      startDaily();
      return;
    }

    if (activeMode === 'adventure' && activeStage) {
      startAdventureStage(activeStage);
      return;
    }

    if (activeMode === 'puzzle' && activePuzzle) {
      startPuzzle(activePuzzle);
      return;
    }

    if (activeMode === 'vs-cpu' || activeMode === 'autoplay') {
      startCpuGame({
        mode: activeMode,
        difficulty: cpuDifficulty,
        compFormat,
        compAttacks: activeCompAttacksRef.current,
        hardMode: Boolean(gameState.hardMode),
        speedMs: cpuAutoSpeedMs,
      });
      return;
    }

    beginPendingRun(resolveStatsMode(activeMode, activeMode === 'solo' ? hardMode : false));
    rngRef.current = Math.random;
    setShareCopied(false);
    setGameState(
      createInitialState(Math.random, {
        hardMode: activeMode === 'solo' ? hardMode : false,
      }),
    );
    setBeatRecordThisRun(false);
    setCursorPos(null);
    setFx(EMPTY_FX);
    if (activeMode === 'coop-local') {
      setLocalTurn(0);
    }
  };

  const hasActiveProgress =
    activeMode !== 'autoplay' &&
    !gameState.gameOver &&
    !(activeMode === 'adventure' && adventureStatus !== 'playing') &&
    !(activeMode === 'puzzle' && puzzleStatus !== 'playing') &&
    (gameState.moves > 0 ||
      ((activeMode === 'coop-online' || activeMode === 'comp-online') && !peerNotice));

  const confirmIfInProgress = (
    title: string,
    message: string,
    confirmLabel: string,
    action: () => void,
  ) => {
    if (!hasActiveProgress) {
      action();
      return;
    }
    setPendingConfirm({
      title,
      message,
      confirmLabel,
      onConfirm: () => {
        setPendingConfirm(null);
        action();
      },
    });
  };

  const toggleMute = () => {
    setMuted((prev) => {
      const next = !prev;
      saveMuted(next);
      return next;
    });
  };

  const myPlayer = remotePlayers.find((p) => p.slot === mySlot);
  const opponent = remotePlayers.find((p) => p.slot !== mySlot);
  const currentOnlinePlayer = remotePlayers.find((p) => p.slot === onlineTurn);

  const isMyCoopTurn = !isSpectator && (activeMode !== 'coop-online' || onlineTurn === mySlot);
  const boardDisabled =
    isSpectator ||
    peekingOpponent ||
    gameState.gameOver ||
    activeMode === 'autoplay' ||
    (activeMode === 'adventure' && adventureStatus !== 'playing') ||
    (activeMode === 'puzzle' && puzzleStatus !== 'playing') ||
    (activeMode === 'coop-online' && (!isMyCoopTurn || Boolean(peerNotice)));

  const handleCursorPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (boardDisabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const startX = e.clientX;
      const startY = e.clientY;
      const isTouch = e.pointerType === 'touch';
      const piece = gameState.currentPiece;
      const board = gameState.board;
      const cachedGridRect = boardGridRef.current?.getBoundingClientRect() ?? null;
      const cachedOrbitRect =
        !gameState.disableHold && orbitBtnRef.current
          ? orbitBtnRef.current.getBoundingClientRect()
          : null;
      let dragged = false;
      let lastOrbitHover = false;

      const isVerticalDouble =
        piece.kind === 'double' && (((piece.orientation % 4) + 4) % 4 === 1 || ((piece.orientation % 4) + 4) % 4 === 3);
      const touchLiftPx = isVerticalDouble ? 66 : 52;

      const snapAt = (clientX: number, clientY: number) => {
        const rect = cachedGridRect ?? boardGridRef.current?.getBoundingClientRect();
        if (!rect) return null;
        // Keep the touch vertical offset from pushing top-row drags outside the top border.
        const targetY =
          isTouch && clientY >= rect.top - 20 && clientY <= rect.bottom + 20
            ? Math.max(rect.top + 4, clientY - touchLiftPx)
            : isTouch
              ? clientY - touchLiftPx
              : clientY;
        return resolvePointerTarget(
          rect,
          clientX,
          targetY,
          piece,
          board,
          gameState.blockedCells ?? [],
        );
      };

      const isOverOrbit = (clientX: number, clientY: number) => {
        if (!cachedOrbitRect) return false;
        const pad = 14;
        const hitPoint = (px: number, py: number) =>
          px >= cachedOrbitRect.left - pad &&
          px <= cachedOrbitRect.right + pad &&
          py >= cachedOrbitRect.top - pad &&
          py <= cachedOrbitRect.bottom + pad;
        const targetY = isTouch ? clientY - touchLiftPx : clientY;
        return hitPoint(clientX, clientY) || hitPoint(clientX, targetY);
      };

      const updateFloatingPos = (x: number, y: number) => {
        dragPosRef.current = { x, y };
        const el = dragFloatingRef.current;
        if (el) {
          el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
        }
      };

      const onMove = (ev: PointerEvent) => {
        const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
        const targetY = isTouch ? ev.clientY - touchLiftPx : ev.clientY;
        if (!dragged && dist >= 10) {
          dragged = true;
          dragPosRef.current = { x: ev.clientX, y: targetY };
          setIsDragging(true);
        }
        if (dragged) {
          updateFloatingPos(ev.clientX, targetY);
          const overOrbit = isOverOrbit(ev.clientX, ev.clientY);
          if (overOrbit !== lastOrbitHover) {
            lastOrbitHover = overOrbit;
            setOrbitDropHover(overOrbit);
          }
          if (overOrbit) {
            handleHoverCell(null);
          } else {
            const snap = snapAt(ev.clientX, ev.clientY);
            handleHoverCell(snap ? snap.anchor : null);
          }
        }
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
      };

      const onUp = (ev: PointerEvent) => {
        cleanup();
        if (lastOrbitHover) {
          lastOrbitHover = false;
          setOrbitDropHover(false);
        }
        if (dragged) {
          setIsDragging(false);
          if (isOverOrbit(ev.clientX, ev.clientY)) {
            handleHoverCell(null);
            handleHold();
            return;
          }
          const snap = snapAt(ev.clientX, ev.clientY);
          handleHoverCell(null);
          if (snap?.valid) {
            handlePlace(snap.anchor.row, snap.anchor.col);
          }
        } else {
          handleRotate();
        }
      };

      const onCancel = () => {
        cleanup();
        if (lastOrbitHover) {
          lastOrbitHover = false;
          setOrbitDropHover(false);
        }
        if (dragged) setIsDragging(false);
        handleHoverCell(null);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
    },
    [
      boardDisabled,
      gameState.blockedCells,
      gameState.board,
      gameState.currentPiece,
      gameState.disableHold,
      handleHold,
      handleHoverCell,
      handlePlace,
      handleRotate,
    ],
  );

  const waitingMessage = isSpectator
    ? activeMode === 'coop-online'
      ? `👁 Assistindo • Vez de ${currentOnlinePlayer?.name || 'Jogador'}`
      : null
    : activeMode === 'coop-online' && !isMyCoopTurn && !gameState.gameOver && !peerNotice
      ? `Vez de ${currentOnlinePlayer?.name || 'Oponente'}...`
      : null;

  const cpuOpponentProxy: RemotePlayer | null =
    activeMode === 'vs-cpu' && cpuOpponentState
      ? {
          slot: 1,
          name: `🤖 ${CPU_DIFFICULTY_LABEL[cpuDifficulty]}`,
          score: cpuOpponentState.score,
          supernovas: cpuOpponentState.supernovas,
          moves: cpuOpponentState.moves,
          gameOver: cpuOpponentState.gameOver,
          lastEvent: cpuLastEvent,
        }
      : null;

  const activeOpponent = activeMode === 'vs-cpu' ? cpuOpponentProxy : opponent;
  const isCompMode = activeMode === 'comp-online' || activeMode === 'vs-cpu';
  const canPeekOpponent = !isSpectator && isCompMode && Boolean(activeOpponent);
  const opponentBoard = useMemo(() => {
    if (activeMode === 'vs-cpu' && cpuOpponentState) return cpuOpponentState.board;
    if (activeMode === 'comp-online' && opponent) return deserializeBoard(opponent.board);
    return null;
  }, [activeMode, cpuOpponentState, opponent]);
  const isDualSpectator = isSpectator && activeMode === 'comp-online';
  const spectatorPlayerA = remotePlayers[0] ?? null;
  const spectatorPlayerB = remotePlayers[1] ?? null;
  const spectatorBoardA = useMemo(
    () => (isDualSpectator ? deserializeBoard(spectatorPlayerA?.board) : null),
    [isDualSpectator, spectatorPlayerA?.board],
  );
  const spectatorBoardB = useMemo(
    () => (isDualSpectator ? deserializeBoard(spectatorPlayerB?.board) : null),
    [isDualSpectator, spectatorPlayerB?.board],
  );
  const compBothFinished =
    !isSpectator && isCompMode && gameState.gameOver && Boolean(activeOpponent?.gameOver);
  const compDiff = activeOpponent ? gameState.score - activeOpponent.score : 0;

  const isDouble = gameState.currentPiece.kind === 'double';
  const starSystem = getStarSystemForSupernovas(gameState.supernovas);
  const activeSectorId =
    activeMode === 'adventure' && activeStage
      ? activeStage.sectorId
      : activeMode === 'daily'
        ? dailyInfo.phenomenon.sectorId
        : starSystem.id;
  const adventureEval =
    activeMode === 'adventure' && activeStage
      ? evaluateStageObjective(activeStage.objective, gameState, adventureMetrics)
      : null;
  const imminentGravityDirection: GravityDirection | null = (() => {
    if (gameState.gameOver || isSpectator) return null;
    if (activeMode === 'daily') {
      const nextGrav = getNextDailyGravityInfo(dailyInfo.phenomenon.modifiers, gameState.moves);
      return nextGrav && nextGrav.movesUntil === 1 ? nextGrav.direction : null;
    }
    if (activeMode === 'adventure' && activeStage && adventureStatus === 'playing') {
      const interval = activeStage.modifiers.gravityInterval;
      if (interval && interval > 0) {
        const rem = gameState.moves % interval;
        const movesUntil = rem === 0 ? interval : interval - rem;
        if (movesUntil === 1) return 'down';
      }
    }
    return null;
  })();
  const isMultiplayerTabActive =
    activeMode === 'coop-local' ||
    activeMode === 'coop-online' ||
    activeMode === 'comp-online' ||
    activeMode === 'vs-cpu' ||
    activeMode === 'autoplay';

  const headerRecord = useMemo(
    () =>
      resolveHeaderRecord({
        activeMode,
        hardMode: Boolean(gameState.hardMode),
        bestScore,
        hardBestScore,
        dailyBest,
        activeStageId: activeStage?.id ?? null,
        adventureProgress,
      }),
    [
      activeMode,
      gameState.hardMode,
      bestScore,
      hardBestScore,
      dailyBest,
      activeStage?.id,
      adventureProgress,
    ],
  );

  const openLeaderboardModal = useCallback(
    (tabOverride?: LeaderboardTab) => {
      setLeaderboardLaunch({
        tab: tabOverride ?? headerRecord.defaultTab,
        soloHard: headerRecord.defaultSoloHard,
        stageId: headerRecord.defaultStageId,
      });
      setLeaderboardModalOpen(true);
    },
    [headerRecord.defaultSoloHard, headerRecord.defaultStageId, headerRecord.defaultTab],
  );

  const isGameEnded =
    gameState.gameOver ||
    (activeMode === 'adventure' &&
      Boolean(activeStage) &&
      (adventureStatus === 'won' || adventureStatus === 'lost')) ||
    (activeMode === 'puzzle' && Boolean(activePuzzle) && puzzleStatus !== 'playing');

  useEffect(() => {
    if (!isGameEnded) {
      setInspectingEndBoard(false);
    }
  }, [isGameEnded, activeMode]);

  let overlayNode: React.ReactNode = null;
  if (
    activeMode === 'adventure' &&
    activeStage &&
    (adventureStatus === 'won' || adventureStatus === 'lost')
  ) {
    const nextStage = ADVENTURE_STAGES[activeStage.index + 1] ?? null;
    overlayNode = (
      <div className="board-overlay">
        <div className="overlay-card">
          <h3>
            {adventureStatus === 'won'
              ? `${activeStage.icon} ${activeStage.name} Concluída!`
              : `${activeStage.icon} Missão Interrompida`}
          </h3>
          {adventureStatus === 'won' && (
            <div className="overlay-adventure-stars" aria-label={`${adventureStarsEarned} de 3 estrelas`}>
              {[1, 2, 3].map((n) => (
                <span key={n} className={`adv-star ${adventureStarsEarned >= n ? 'is-earned' : ''}`}>
                  ★
                </span>
              ))}
            </div>
          )}
          <p className="overlay-sub">
            {adventureStatus === 'won'
              ? `${gameState.score.toLocaleString('pt-BR')} pts em ${gameState.moves} jogadas.`
              : activeStage.maxMoves !== null && gameState.moves >= activeStage.maxMoves
                ? `Limite de ${activeStage.maxMoves} jogadas atingido.`
                : 'Sem jogadas possíveis no tabuleiro.'}
          </p>
          <div className="overlay-actions">
            {adventureStatus === 'won' && nextStage ? (
              <button
                type="button"
                className="primary-btn"
                onClick={() => startAdventureStage(nextStage)}
              >
                {nextStage.icon} {nextStage.name} →
              </button>
            ) : (
              <button
                type="button"
                className="primary-btn"
                onClick={() => startAdventureStage(activeStage)}
              >
                Tentar novamente
              </button>
            )}
            <button
              type="button"
              className="secondary-btn"
              onClick={() => setAdventureModalOpen(true)}
            >
              🗺️ Mapa Estelar
            </button>
            <button type="button" className="secondary-btn" onClick={handleShareResult}>
              {shareCopied ? 'Copiado ✓' : 'Compartilhar'}
            </button>
          </div>
        </div>
      </div>
    );
  } else if (activeMode === 'puzzle' && activePuzzle && puzzleStatus !== 'playing') {
    const currentIdx = CURATED_PUZZLES.findIndex((p) => p.id === activePuzzle.id);
    const nextPuzzle =
      currentIdx >= 0 && currentIdx + 1 < CURATED_PUZZLES.length
        ? CURATED_PUZZLES[currentIdx + 1]
        : null;
    overlayNode = (
      <div className="board-overlay">
        <div className="overlay-card">
          <h3>{puzzleStatus === 'won' ? 'Desafio Concluído! ✅' : 'Quase lá!'}</h3>
          <p className="overlay-sub">
            {puzzleStatus === 'won'
              ? `${activePuzzle.title} resolvido com ${gameState.score} pts.`
              : `Objetivo não atingido em ${activePuzzle.maxMoves} ${
                  activePuzzle.maxMoves === 1 ? 'jogada' : 'jogadas'
                }.`}
          </p>
          <div className="overlay-actions">
            {puzzleStatus === 'won' && nextPuzzle ? (
              <button
                type="button"
                className="primary-btn"
                onClick={() => startPuzzle(nextPuzzle)}
              >
                Próximo Desafio →
              </button>
            ) : (
              <button
                type="button"
                className="primary-btn"
                onClick={() => startPuzzle(activePuzzle)}
              >
                Tentar novamente
              </button>
            )}
            <button
              type="button"
              className="secondary-btn"
              onClick={() => setPuzzlesModalOpen(true)}
            >
              Lista de Desafios
            </button>
            <button type="button" className="secondary-btn" onClick={handleShareResult}>
              {shareCopied ? 'Copiado ✓' : 'Compartilhar'}
            </button>
            <button type="button" className="ghost-btn" onClick={startSolo}>
              Voltar ao Solo
            </button>
          </div>
        </div>
      </div>
    );
  } else if (peerNotice) {
    overlayNode = (
      <div className="board-overlay">
        <div className="overlay-card">
          <h3>Conexão encerrada</h3>
          <p>{peerNotice}</p>
          <button type="button" className="primary-btn" onClick={startSolo}>
            Voltar ao modo Solo
          </button>
        </div>
      </div>
    );
  } else if (gameState.gameOver) {
    overlayNode = (
      <div className="board-overlay">
        <div className="overlay-card">
          {isCompMode && activeOpponent ? (
            <>
              <h3>
                {compBothFinished
                  ? compDiff > 0
                    ? 'Vitória Cósmica! 🏆'
                    : compDiff < 0
                      ? 'Derrota Estelar'
                      : 'Empate Cósmico!'
                  : 'Tabuleiro cheio!'}
              </h3>
              <p className="overlay-sub">
                {compBothFinished
                  ? `${myPlayer?.name || 'Você'}: ${gameState.score} × ${activeOpponent.name}: ${activeOpponent.score}`
                  : `Você fez ${gameState.score} pts. Aguardando ${activeOpponent.name} terminar (${activeOpponent.score} pts)...`}
              </p>
            </>
          ) : (
            <>
              <h3>Fim de Jogo</h3>
              <p className="overlay-sub">
                Pontuação final: <strong>{gameState.score}</strong>
              </p>
            </>
          )}

          {beatRecordThisRun && <div className="record-badge">★ Novo Recorde Pessoal!</div>}
          {bestMove && bestMove.points > 0 && (
            <p className="overlay-best-move">
              Melhor jogada: <strong>+{bestMove.points} pts</strong> (turno {bestMove.move})
            </p>
          )}

          <div className="overlay-actions">
            <button type="button" className="primary-btn" onClick={handleRestart}>
              {activeMode === 'coop-online' || activeMode === 'comp-online'
                ? 'Revanche'
                : 'Jogar novamente'}
            </button>
            <button type="button" className="secondary-btn" onClick={handleShareResult}>
              {shareCopied ? 'Copiado ✓' : 'Compartilhar'}
            </button>
            {activeMode === 'daily' && (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => openLeaderboardModal('daily')}
              >
                🏆 Ranking Diário
              </button>
            )}
            {(activeMode === 'coop-online' || activeMode === 'comp-online') && (
              <button type="button" className="ghost-btn" onClick={startSolo}>
                Sair da sala
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell" data-sector={activeSectorId}>
      <div className="starfield" aria-hidden="true" />

      <main className={`game-column ${isDualSpectator ? 'is-spectator-dual' : ''}`}>
        <header className="top-bar">
          <div className="top-bar-row">
            <div className="brand-heading">
              <h1 className="brand-title">ASTROTUXA</h1>
              <span className="brand-version" title={`Versão ${__APP_VERSION__}`}>
                {__APP_VERSION__}
              </span>
            </div>
            <div className="top-actions">
              <button
                type="button"
                className="icon-btn"
                onClick={() => setProfileModalOpen(true)}
                aria-label="Perfil e conquistas"
                title="Perfil Cósmico e Histórico"
              >
                🏆
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={toggleMute}
                aria-label={muted ? 'Ativar som' : 'Silenciar som'}
                title={muted ? 'Ativar som' : 'Silenciar som'}
              >
                {muted ? '🔇' : '🔊'}
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setRulesOpen(true)}
                aria-label="Como jogar"
                title="Como jogar e Desafios"
              >
                ?
              </button>
            </div>
          </div>

          <div className="score-strip">
            <div className="score-box">
              <span className="score-label">PONTOS</span>
              <span className="score-value">{gameState.score.toLocaleString('pt-BR')}</span>
            </div>
            <button
              type="button"
              className={`score-box score-best score-best-btn ${headerRecord.isHard ? 'is-hard-best' : ''}`}
              onClick={() => openLeaderboardModal()}
              aria-label="Abrir ranking"
              title="Ver ranking"
            >
              <span className="score-label">
                <span className="score-trophy" aria-hidden="true">
                  🏆
                </span>
                {headerRecord.label}
              </span>
              <span className="score-value">{headerRecord.value.toLocaleString('pt-BR')}</span>
            </button>
          </div>
        </header>

        <nav className="mode-tabs" aria-label="Modos de jogo">
          <button
            type="button"
            className={`mode-tab ${activeMode === 'solo' ? 'is-active' : ''}`}
            onClick={() => {
              if (activeMode === 'solo' && !hasActiveProgress) return;
              confirmIfInProgress(
                activeMode === 'solo' ? 'Reiniciar Solo?' : 'Trocar para Solo?',
                'Você tem uma partida em andamento. O progresso atual será perdido.',
                activeMode === 'solo' ? 'Reiniciar' : 'Ir para Solo',
                startSolo,
              );
            }}
          >
            Solo
          </button>
          <button
            type="button"
            className={`mode-tab ${activeMode === 'adventure' ? 'is-active' : ''}`}
            onClick={() => setAdventureModalOpen(true)}
          >
            Aventura
          </button>
          <button
            type="button"
            className={`mode-tab ${activeMode === 'daily' ? 'is-active' : ''}`}
            onClick={() => {
              if (activeMode === 'daily' && !hasActiveProgress) return;
              confirmIfInProgress(
                activeMode === 'daily' ? 'Reiniciar Diário?' : 'Trocar para Diário?',
                'Você tem uma partida em andamento. O progresso atual será perdido.',
                activeMode === 'daily' ? 'Reiniciar' : 'Ir para Diário',
                startDaily,
              );
            }}
          >
            Diário
          </button>
          <button
            type="button"
            className={`mode-tab ${isMultiplayerTabActive ? 'is-active' : ''}`}
            onClick={() => openMultiplayerModal(mpModalMode)}
          >
            Multi
          </button>
        </nav>

        {activeMode === 'adventure' && activeStage && adventureEval && (
          <section className="status-strip adventure-strip" aria-live="polite">
            <div className="adventure-strip-main">
              <div className="adventure-strip-top">
                <strong>
                  {activeStage.icon} {activeStage.name}
                </strong>
                <span className="adventure-strip-progress-text">{adventureEval.label}</span>
              </div>
              <div className="adventure-progress-track" aria-hidden="true">
                <div
                  className="adventure-progress-fill"
                  style={{ width: `${Math.round(adventureEval.progressRatio * 100)}%` }}
                />
              </div>
              {getStageModifierTags(activeStage).length > 0 && (
                <div className="adventure-strip-tags">
                  {getStageModifierTags(activeStage).map((tag) => (
                    <span key={tag} className="adventure-mod-tag">
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="adventure-strip-actions">
              {activeStage.maxMoves !== null && (
                <span className="adventure-moves-left">
                  {Math.max(0, activeStage.maxMoves - gameState.moves)} jog.
                </span>
              )}
              <button
                type="button"
                className="daily-rank-btn"
                onClick={() => setAdventureModalOpen(true)}
              >
                🗺️ Mapa
              </button>
            </div>
          </section>
        )}

        {activeMode === 'puzzle' && activePuzzle && (
          <section className="status-strip puzzle-strip" aria-live="polite">
            <div className="puzzle-strip-copy">
              <strong>🧩 {activePuzzle.title}</strong>
              <span>{activePuzzle.objective}</span>
            </div>
            <button
              type="button"
              className="daily-rank-btn"
              onClick={() => setPuzzlesModalOpen(true)}
            >
              Lista
            </button>
          </section>
        )}

        {activeMode === 'daily' && (
          <section
            className="status-strip daily-strip"
            aria-live="polite"
            title={dailyInfo.phenomenon.description}
          >
            <div className="daily-strip-top">
              <span className="daily-badge">
                ✦ Diário #{dailyInfo.dayNumber}
                {dailyStreak > 0 ? ` • 🔥${dailyStreak}d` : ''}
              </span>
              <span className="daily-phenomenon-title">
                {dailyInfo.phenomenon.icon} {dailyInfo.phenomenon.name}
              </span>
            </div>
            <div className="daily-strip-bottom">
              <div className="daily-strip-tags">
                {getDailyModifierTags(dailyInfo, gameState.moves).map((tag) => (
                  <span
                    key={tag}
                    className={`adventure-mod-tag ${tag.endsWith('em 1') ? 'is-imminent' : ''}`}
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Mode Status Strip */}
        {activeMode === 'coop-local' && (
          <section className="status-strip coop-strip" aria-live="polite">
            <div className={`turn-chip ${localTurn === 0 ? 'is-turn' : ''}`}>
              <span className="dot dot-p1" />
              Jogador 1 {localTurn === 0 ? '• Sua vez' : ''}
            </div>
            <div className={`turn-chip ${localTurn === 1 ? 'is-turn' : ''}`}>
              <span className="dot dot-p2" />
              Jogador 2 {localTurn === 1 ? '• Sua vez' : ''}
            </div>
          </section>
        )}

        {isSpectator && (
          <section className="status-strip spectator-strip" aria-live="polite">
            <div className="spectator-strip-copy">
              <strong>
                👁 Modo Telespectador •{' '}
                {activeMode === 'coop-online' ? 'Colaborativo' : 'Competitivo'}
              </strong>
              <span>
                Sala {roomCode}
                {spectatorCount > 1 ? ` • ${spectatorCount} assistindo` : ''}
                {compSecondsLeft !== null
                  ? ` • ⏱ ${Math.floor(compSecondsLeft / 60)}:${String(compSecondsLeft % 60).padStart(2, '0')}`
                  : ''}
              </span>
            </div>
            <button
              type="button"
              className="daily-rank-btn"
              onClick={() => startSolo()}
            >
              Sair
            </button>
          </section>
        )}

        {activeMode === 'coop-online' && !isSpectator && (
          <section className="status-strip coop-strip" aria-live="polite">
            <div className={`turn-chip ${isMyCoopTurn ? 'is-turn' : ''}`}>
              <span className="dot dot-p1" />
              {opponent?.connected === false
                ? `⏳ ${opponent.name} reconectando...`
                : isMyCoopTurn
                  ? `Sua vez (${myPlayer?.name || 'Você'})`
                  : `Vez de ${currentOnlinePlayer?.name || 'Oponente'}`}
            </div>
            {roomCode && (
              <span className="room-pill">
                {reconnecting ? '🔄 Reconectando...' : `Sala ${roomCode}`}
                {!reconnecting && gameState.hardMode ? ' 🔥' : ''}
                {!reconnecting && spectatorCount > 0 ? ` • 👁 ${spectatorCount}` : ''}
              </span>
            )}
          </section>
        )}

        {activeMode === 'autoplay' && (
          <section className="status-strip solo-mode-strip" aria-live="polite">
            <span className="solo-mode-desc">
              🤖 Auto-Play • {CPU_DIFFICULTY_LABEL[cpuDifficulty]}
              {gameState.hardMode ? ' • 🔥' : ''}
            </span>
            <div className="autoplay-controls">
              <button
                type="button"
                className="daily-rank-btn"
                onClick={() =>
                  setCpuAutoSpeedMs((prev) => (prev === 1000 ? 500 : prev === 500 ? 250 : 1000))
                }
              >
                {cpuAutoSpeedMs / 1000}s
              </button>
              <button
                type="button"
                className="hard-toggle-btn"
                onClick={() => setCpuAutoPaused((prev) => !prev)}
              >
                {cpuAutoPaused ? '▶ Retomar' : '⏸ Pausar'}
              </button>
            </div>
          </section>
        )}

        {isCompMode && !isSpectator && activeOpponent && (
          <section className="status-strip comp-strip" aria-live="polite">
            <div className="comp-player">
              <span className="comp-name">{myPlayer?.name || 'Você'}</span>
              <span className="comp-score">{gameState.score}</span>
            </div>
            <div className="comp-vs">
              <span
                className={`diff-badge ${
                  compDiff > 0 ? 'diff-pos' : compDiff < 0 ? 'diff-neg' : ''
                }`}
              >
                {compDiff > 0 ? `+${compDiff}` : compDiff === 0 ? 'EMPATE' : compDiff}
              </span>
              {compSecondsLeft !== null && (
                <span className={`blitz-timer ${compSecondsLeft <= 20 ? 'is-urgent' : ''}`}>
                  ⏱ {Math.floor(compSecondsLeft / 60)}:
                  {String(compSecondsLeft % 60).padStart(2, '0')}
                </span>
              )}
              {roomCode && (
                <span className="comp-room">
                  {reconnecting ? '🔄 Reconectando...' : `Sala ${roomCode}`}
                  {!reconnecting && spectatorCount > 0 ? ` • 👁 ${spectatorCount}` : ''}
                </span>
              )}
              {activeMode === 'vs-cpu' && (
                <span className="comp-room">{gameState.hardMode ? '🔥 Hard' : 'Offline'}</span>
              )}
            </div>
            <div className="comp-player comp-opponent">
              <div className="comp-opponent-head">
                <span className="comp-name">
                  {activeOpponent.name} {activeOpponent.gameOver ? '🏁' : ''}
                </span>
                {canPeekOpponent && (
                  <button
                    type="button"
                    className={`peek-rival-btn ${peekingOpponent ? 'is-active' : ''}`}
                    onClick={() => setPeekingOpponent((prev) => !prev)}
                    title={
                      peekingOpponent
                        ? 'Voltar para o seu tabuleiro'
                        : `Espiar o tabuleiro de ${activeOpponent.name}`
                    }
                    aria-label={
                      peekingOpponent
                        ? 'Voltar para o seu tabuleiro'
                        : `Ver tabuleiro de ${activeOpponent.name}`
                    }
                    aria-pressed={peekingOpponent}
                  >
                    {peekingOpponent ? '↩' : '👁'}
                  </button>
                )}
              </div>
              <span className="comp-score">{activeOpponent.score}</span>
              {activeOpponent.connected === false ? (
                <span className="comp-event">⏳ Reconectando...</span>
              ) : (
                activeOpponent.lastEvent && (
                  <span className="comp-event">{activeOpponent.lastEvent}</span>
                )
              )}
            </div>
          </section>
        )}

        {isDualSpectator && spectatorBoardA && spectatorBoardB ? (
          <section className="spectator-dual-grid" aria-label="Tabuleiros dos jogadores">
            {[
              { player: spectatorPlayerA, board: spectatorBoardA, label: 'Jogador 1' },
              { player: spectatorPlayerB, board: spectatorBoardB, label: 'Jogador 2' },
            ].map(({ player, board, label }, idx) => {
              const slotFx = remoteFxBySlot[player?.slot ?? idx] ?? EMPTY_SPECTATOR_FX;
              return (
                <div className="spectator-board-card" key={`spec-board-${idx}`}>
                  <div className="spectator-card-head">
                    <div className="spectator-card-title">
                      <span className={`dot ${idx === 0 ? 'dot-p1' : 'dot-p2'}`} />
                      <strong>{player?.name || label}</strong>
                      {player?.gameOver && <span className="spectator-done-tag">🏁 FIM</span>}
                    </div>
                    <div className="spectator-card-stats">
                      <span>
                        <strong>{player?.score ?? 0}</strong> pts
                      </span>
                      <span>💥×{player?.supernovas ?? 0}</span>
                    </div>
                  </div>
                  {player?.lastEvent && (
                    <div className="spectator-card-event">{player.lastEvent}</div>
                  )}
                  <BoardView
                    board={board}
                    lockedCells={player?.lockedCells ?? []}
                    currentPiece={gameState.currentPiece}
                    cursorPos={null}
                    mergedCells={slotFx.mergedCells}
                    mergingTiles={slotFx.mergingTiles}
                    placedCells={slotFx.placedCells}
                    explosions={slotFx.explosions}
                    constellations={slotFx.constellations}
                    moveSeq={slotFx.moveSeq}
                    disabled
                    onHoverCell={handleHoverCell}
                    onPlace={handlePlace}
                  />
                </div>
              );
            })}
          </section>
        ) : (
          <div className={`board-stage ${peekingOpponent ? 'is-peeking-stage' : ''}`}>
            <div className="board-hud-strip" aria-live="polite">
              {peekingOpponent && activeOpponent ? (
                <button
                  type="button"
                  className="peek-return-bar"
                  onClick={() => setPeekingOpponent(false)}
                >
                  👁 Espiando <strong>{activeOpponent.name}</strong> ({activeOpponent.score} pts) •
                  Voltar ao meu tabuleiro ↩
                </button>
              ) : inspectingEndBoard && isGameEnded ? (
                <button
                  type="button"
                  className="peek-return-bar"
                  onClick={() => setInspectingEndBoard(false)}
                >
                  {shareCopied
                    ? '✓ Copiado • Voltar ao resultado ↩'
                    : '👁 Tabuleiro final • Voltar ao resultado ↩'}
                </button>
              ) : fx.lastBanner ? (
                <div
                  key={`banner-${fx.bannerSeq}`}
                  className={`cosmic-banner banner-tone-${fx.bannerTone}`}
                >
                  {fx.lastBanner}
                </div>
              ) : !onboarded && activeMode === 'solo' && gameState.moves === 0 ? (
                <div className="onboarding-hint">
                  Toque ou arraste para encaixar • 3 iguais evoluem
                </div>
              ) : null}

              {!peekingOpponent && (gameState.mergeStreak ?? 0) >= 2 && !gameState.gameOver && (
                <div
                  className={`momentum-pill ${
                    (gameState.mergeStreak ?? 0) >= 5
                      ? 'is-overdrive'
                      : (gameState.mergeStreak ?? 0) >= 3
                        ? 'is-active'
                        : ''
                  }`}
                >
                  {(gameState.mergeStreak ?? 0) >= 5
                    ? `⚡ ×1.5 (${gameState.mergeStreak})`
                    : (gameState.mergeStreak ?? 0) >= 3
                      ? `🔥 ×1.25 (${gameState.mergeStreak})`
                      : `🔥 ${gameState.mergeStreak}×`}
                </div>
              )}
            </div>

            {(() => {
              const peekFx =
                activeMode === 'vs-cpu'
                  ? cpuFx
                  : opponent
                    ? (remoteFxBySlot[opponent.slot] ?? EMPTY_SPECTATOR_FX)
                    : EMPTY_SPECTATOR_FX;
              const peekLockedCells =
                activeMode === 'vs-cpu'
                  ? (cpuOpponentState?.lockedCells ?? [])
                  : (opponent?.lockedCells ?? []);
              const peekAnomalyCell =
                activeMode === 'vs-cpu' ? (cpuOpponentState?.anomalyCell ?? null) : null;

              return (
                <BoardView
                  board={peekingOpponent && opponentBoard ? opponentBoard : gameState.board}
                  blockedCells={peekingOpponent ? [] : gameState.blockedCells}
                  lockedCells={peekingOpponent ? peekLockedCells : gameState.lockedCells}
                  anomalyCell={peekingOpponent ? peekAnomalyCell : gameState.anomalyCell}
                  boardGridRef={boardGridRef}
                  currentPiece={gameState.currentPiece}
                  cursorPos={peekingOpponent ? null : cursorPos}
                  mergedCells={peekingOpponent ? peekFx.mergedCells : fx.mergedCells}
                  mergingTiles={peekingOpponent ? peekFx.mergingTiles : fx.mergingTiles}
                  placedCells={peekingOpponent ? peekFx.placedCells : fx.placedCells}
                  explosions={peekingOpponent ? peekFx.explosions : fx.explosions}
                  constellations={peekingOpponent ? peekFx.constellations : fx.constellations}
                  moveSeq={peekingOpponent ? peekFx.moveSeq : fx.moveSeq}
                  disabled={boardDisabled}
                  imminentGravityDirection={peekingOpponent ? null : imminentGravityDirection}
                  waitingMessage={peekingOpponent ? null : waitingMessage}
                  onHoverCell={handleHoverCell}
                  onPlace={handlePlace}
                  overlay={peekingOpponent || inspectingEndBoard ? undefined : overlayNode}
                />
              );
            })()}
          </div>
        )}

        {/* Bottom Cursor Dock: Orbit (Hold) | Current Cursor Piece | Next */}
        {!isSpectator && (
        <section className="cursor-dock cursor-dock-bottom" aria-label="Peça no cursor">
          <button
            ref={orbitBtnRef}
            type="button"
            className={`tactical-slot orbit-btn ${
              gameState.disableHold || (gameState.holdLockedTurns ?? 0) > 0 ? 'is-used' : ''
            } ${orbitDropHover ? 'is-drop-target' : ''}`}
            onClick={handleHold}
            disabled={
              boardDisabled ||
              Boolean(gameState.disableHold) ||
              (gameState.holdLockedTurns ?? 0) > 0
            }
            title={
              gameState.disableHold
                ? 'Órbita bloqueada nesta fase'
                : (gameState.holdLockedTurns ?? 0) > 0
                  ? `Órbita travada por ataque (${gameState.holdLockedTurns} turnos)`
                  : 'Órbita: guardar ou trocar a peça atual a qualquer momento (clique, arraste ou tecla H)'
            }
            aria-label="Órbita: guardar ou trocar peça"
          >
            <span className="cursor-tag">
              {gameState.disableHold
                ? 'TRAVADA'
                : (gameState.holdLockedTurns ?? 0) > 0
                  ? `TRAV. ${gameState.holdLockedTurns}T`
                  : 'ÓRBITA'}
            </span>
            <div className="cursor-next-stage">
              {gameState.disableHold || (gameState.holdLockedTurns ?? 0) > 0 ? (
                <span className="orbit-empty" aria-hidden="true">🔒</span>
              ) : gameState.heldPiece ? (
                <CursorPiecePreview piece={gameState.heldPiece} compact />
              ) : (
                <span className="orbit-empty" aria-hidden="true">◎</span>
              )}
            </div>
          </button>

          <button
            type="button"
            className={`cursor-rotate-btn is-draggable ${isDouble && !gameState.hardMode ? 'is-rotatable' : ''} ${
              gameState.hardMode && isDouble ? 'is-rotation-locked' : ''
            } ${isDragging ? 'is-dragging' : ''}`}
            onPointerDown={handleCursorPointerDown}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                handleRotate();
              }
            }}
            disabled={boardDisabled}
            aria-label={
              isDouble
                ? gameState.hardMode
                  ? 'Arrastar peça dupla travada (Hard Mode: sem rotação, pontuação ×2)'
                  : 'Girar ou arrastar peça dupla do cursor'
                : 'Arrastar peça do cursor para o tabuleiro'
            }
          >
            <div className="cursor-piece-stage" key={`cur-${gameState.moves}`}>
              <CursorPiecePreview piece={gameState.currentPiece} />
              {isDouble && !gameState.hardMode && (
                <span className="rotate-badge" aria-hidden="true">↻</span>
              )}
              {isDouble && gameState.hardMode && (
                <span className="lock-badge" aria-hidden="true">🔒×2</span>
              )}
            </div>
          </button>

          <div className="cursor-next-group">
            <span className="cursor-tag">PRÓXIMA</span>
            <div className="cursor-next-stage">
              <CursorPiecePreview piece={gameState.nextPiece} compact />
            </div>
          </div>
        </section>
        )}

        <footer className="action-bar">
          <div className="stats-inline">
            <span>💥×<strong>{gameState.supernovas}</strong></span>
            <a
              className="feedback-inline-link"
              href="https://chat.manoel.dev"
              target="_blank"
              rel="noopener noreferrer"
              title="Enviar feedback sobre o AstroTuxa em chat.manoel.dev"
            >
              💬 Feedback
            </a>
          </div>

          <div className="action-buttons">
            {activeMode === 'solo' && (
              <button
                type="button"
                className={`hard-toggle-btn ${gameState.hardMode ? 'is-active' : ''}`}
                onClick={() =>
                  confirmIfInProgress(
                    hardMode ? 'Desativar Hard Mode?' : 'Ativar Hard Mode?',
                    'Alternar o Hard Mode reinicia a partida em andamento. Deseja continuar?',
                    hardMode ? 'Desativar' : 'Ativar Hard',
                    toggleHardMode,
                  )
                }
                aria-pressed={Boolean(gameState.hardMode)}
                title="Hard Mode: trava a rotação e dobra pontos de peças duplas (×2)"
              >
                {gameState.hardMode ? '🔥 Hard ON' : '🔥 Hard'}
              </button>
            )}
            <button
              type="button"
              className="secondary-btn"
              onClick={() =>
                confirmIfInProgress(
                  activeMode === 'coop-online' || activeMode === 'comp-online'
                    ? 'Solicitar revanche?'
                    : 'Iniciar novo jogo?',
                  'O progresso da partida atual será perdido. Deseja reiniciar agora?',
                  activeMode === 'coop-online' || activeMode === 'comp-online'
                    ? 'Revanche'
                    : 'Novo Jogo',
                  handleRestart,
                )
              }
            >
              {activeMode === 'coop-online' || activeMode === 'comp-online'
                ? 'Revanche'
                : 'Novo Jogo'}
            </button>
            {(activeMode === 'coop-online' || activeMode === 'comp-online') && (
              <button
                type="button"
                className="ghost-btn"
                onClick={() =>
                  confirmIfInProgress(
                    'Sair da sala?',
                    'Você vai encerrar a partida online atual e voltar para o modo Solo.',
                    'Sair',
                    startSolo,
                  )
                }
              >
                Sair
              </button>
            )}
          </div>
        </footer>
      </main>

      <MultiplayerModal
        open={mpModalOpen}
        mode={mpModalMode}
        compFormat={compFormat}
        compAttacks={compAttacks}
        roomHardMode={roomHardMode}
        playerName={playerName}
        initialJoinCode={initialJoinCode}
        roomCode={roomCode}
        waitingForPeer={waitingForPeer}
        error={mpError}
        connecting={connecting}
        onChangeName={handleNameChange}
        onChangeCompFormat={setCompFormat}
        onChangeCompAttacks={setCompAttacks}
        onChangeRoomHardMode={setRoomHardMode}
        onCreateRoom={(mode, format, hard, attacks) =>
          confirmIfInProgress(
            'Criar sala online?',
            'Você tem uma partida em andamento. Deseja sair dela para criar uma sala?',
            'Criar sala',
            () => handleCreateRoom(mode, format, hard, attacks),
          )
        }
        onJoinRoom={(code) =>
          confirmIfInProgress(
            `Entrar na sala ${code}?`,
            'Você tem uma partida em andamento. Deseja sair dela para entrar na sala?',
            'Entrar',
            () => handleJoinRoom(code),
          )
        }
        onStartLocalCoop={() =>
          confirmIfInProgress(
            'Iniciar Colaborativo local?',
            'Você tem uma partida em andamento. O progresso atual será perdido.',
            'Iniciar',
            handleStartLocalCoop,
          )
        }
        onStartCpu={(config) =>
          confirmIfInProgress(
            config.mode === 'autoplay' ? 'Iniciar Auto-Play?' : 'Iniciar Duelo vs CPU?',
            'Você tem uma partida em andamento. O progresso atual será perdido.',
            'Iniciar',
            () => startCpuGame(config),
          )
        }
        onCancelRoom={closeSocket}
        onClose={() => {
          setMpModalOpen(false);
          if (waitingForPeer) closeSocket();
        }}
      />

      <RulesModal
        open={rulesOpen}
        puzzlesSolvedCount={solvedPuzzleIds.length}
        totalPuzzlesCount={CURATED_PUZZLES.length}
        onOpenPuzzles={() => setPuzzlesModalOpen(true)}
        onClose={() => setRulesOpen(false)}
      />

      <ProfileModal
        open={profileModalOpen}
        bestScore={bestScore}
        hardBestScore={hardBestScore}
        dailyStreak={dailyStreak}
        puzzlesSolvedCount={solvedPuzzleIds.length}
        totalPuzzlesCount={CURATED_PUZZLES.length}
        stats={profileStats}
        onOpenStats={onOpenStats}
        onClose={() => setProfileModalOpen(false)}
      />

      <PuzzlesModal
        open={puzzlesModalOpen}
        solvedIds={solvedPuzzleIds}
        activePuzzleId={activeMode === 'puzzle' ? activePuzzle?.id ?? null : null}
        onSelectPuzzle={(puzzle) =>
          confirmIfInProgress(
            `Iniciar ${puzzle.title}?`,
            'Você tem uma partida em andamento. O progresso atual será perdido.',
            'Iniciar desafio',
            () => startPuzzle(puzzle),
          )
        }
        onClose={() => setPuzzlesModalOpen(false)}
      />

      <AdventureModal
        open={adventureModalOpen}
        progress={adventureProgress}
        activeStageId={activeMode === 'adventure' ? activeStage?.id ?? null : null}
        onSelectStage={(stage) =>
          confirmIfInProgress(
            `Iniciar em ${stage.name}?`,
            'Você tem uma partida em andamento. O progresso atual será perdido.',
            'Iniciar fase',
            () => startAdventureStage(stage),
          )
        }
        onClose={() => setAdventureModalOpen(false)}
      />

      <ConfirmModal
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        message={pendingConfirm?.message ?? ''}
        confirmLabel={pendingConfirm?.confirmLabel}
        onConfirm={() => pendingConfirm?.onConfirm()}
        onCancel={() => setPendingConfirm(null)}
      />

      <LeaderboardModal
        open={leaderboardModalOpen}
        initialTab={leaderboardLaunch.tab}
        initialSoloHard={leaderboardLaunch.soloHard}
        activeStageId={activeStage?.id ?? null}
        dailyInfo={dailyInfo}
        clientId={telemetryClientIdRef.current}
        defaultName={playerName}
        soloBest={{
          score: Math.max(activeMode === 'solo' && !gameState.hardMode ? gameState.score : 0, bestScore),
          supernovas: activeMode === 'solo' && !gameState.hardMode ? gameState.supernovas : 0,
          moves: activeMode === 'solo' && !gameState.hardMode ? gameState.moves : 0,
        }}
        hardBest={{
          score: Math.max(activeMode === 'solo' && gameState.hardMode ? gameState.score : 0, hardBestScore),
          supernovas: activeMode === 'solo' && gameState.hardMode ? gameState.supernovas : 0,
          moves: activeMode === 'solo' && gameState.hardMode ? gameState.moves : 0,
        }}
        dailyBest={{
          score: Math.max(activeMode === 'daily' ? gameState.score : 0, dailyBest),
          supernovas: activeMode === 'daily' ? gameState.supernovas : 0,
          moves: activeMode === 'daily' ? gameState.moves : 0,
        }}
        adventureProgress={adventureProgress}
        onNameChange={handleNameChange}
        onSynced={(boardKey, syncedName, syncedScore) => {
          if (boardKey === `daily:${dailyInfo.dateKey}`) {
            dailySyncRef.current = {
              dateKey: dailyInfo.dateKey,
              score: syncedScore,
              name: syncedName,
            };
          } else if (boardKey === 'solo' || boardKey === 'solo-hard') {
            soloSyncRef.current = {
              board: boardKey,
              score: syncedScore,
              name: syncedName,
            };
          }
        }}
        onClose={() => setLeaderboardModalOpen(false)}
      />

      {isDragging && (
        <div
          ref={dragFloatingRef}
          className={`drag-floating-piece ${cursorPos ? 'is-snapped-on-board' : ''}`}
          style={{
            transform: `translate3d(${dragPosRef.current.x}px, ${dragPosRef.current.y}px, 0) translate(-50%, -50%)`,
          }}
          aria-hidden="true"
        >
          <CursorPiecePreview piece={gameState.currentPiece} />
        </div>
      )}
    </div>
  );
};
