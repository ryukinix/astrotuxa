import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  GRID_SIZE,
  applyBlackHole,
  createInitialState,
  createSeededRng,
  injectDebrisTile,
  placeTile,
  rotatePiece,
  swapHoldPiece,
  type CellCoord,
  type CursorPiece,
  type GameState,
  type MergingTile,
  type PlacedCell,
  type SupernovaEvent,
} from '../shared/engine.mjs';
import {
  getWebSocketUrl,
  type CompFormat,
  type MultiplayerMode,
  type RemotePlayer,
  type ServerMessage,
} from './game/multiplayer';
import {
  loadBestScore,
  loadMuted,
  loadPlayerName,
  saveBestScore,
  saveMuted,
  savePlayerName,
} from './game/storage';
import { playMergeSound, playMoveSound, playSupernovaSound } from './game/sound';
import { resolvePointerTarget } from './game/placementSnap';
import { pickRandomAstronomyName } from './game/astronomyNames';
import {
  buildShareSummary,
  getDailyChallengeInfo,
  loadDailyBest,
  saveDailyBest,
} from './game/daily';
import { BoardView, type CursorPos } from './components/BoardView';
import { TileView } from './components/TileView';
import { MultiplayerModal } from './components/MultiplayerModal';
import { RulesModal } from './components/RulesModal';

type ActiveMode = 'solo' | 'daily' | 'coop-local' | 'coop-online' | 'comp-online';

interface FxState {
  mergedCells: CellCoord[];
  mergingTiles: MergingTile[];
  placedCells: PlacedCell[];
  explosions: SupernovaEvent[];
  moveSeq: number;
  lastBanner: string | null;
}

const EMPTY_FX: FxState = {
  mergedCells: [],
  mergingTiles: [],
  placedCells: [],
  explosions: [],
  moveSeq: 0,
  lastBanner: null,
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

export const App: React.FC = () => {
  const [activeMode, setActiveMode] = useState<ActiveMode>('solo');
  const [gameState, setGameState] = useState<GameState>(() => createInitialState());
  const [cursorPos, setCursorPos] = useState<CursorPos | null>(null);
  const [blackHoleMode, setBlackHoleMode] = useState(false);
  const [dragOverlay, setDragOverlay] = useState<{ x: number; y: number } | null>(null);
  const [bestScore, setBestScore] = useState<number>(() => loadBestScore());
  const [dailyInfo] = useState(() => getDailyChallengeInfo());
  const [dailyBest, setDailyBest] = useState<number>(() =>
    loadDailyBest(getDailyChallengeInfo().dateKey),
  );
  const [shareCopied, setShareCopied] = useState(false);
  const [beatRecordThisRun, setBeatRecordThisRun] = useState(false);
  const [fx, setFx] = useState<FxState>(EMPTY_FX);
  const [muted, setMuted] = useState<boolean>(() => loadMuted());
  const [rulesOpen, setRulesOpen] = useState(false);

  // Local Co-op state
  const [localTurn, setLocalTurn] = useState<0 | 1>(0);

  // Online Multiplayer state
  const [mpModalOpen, setMpModalOpen] = useState(false);
  const [mpModalMode, setMpModalMode] = useState<MultiplayerMode>('coop');
  const [compFormat, setCompFormat] = useState<CompFormat>('survival');
  const [compEndsAt, setCompEndsAt] = useState<number | null>(null);
  const [compSecondsLeft, setCompSecondsLeft] = useState<number | null>(null);
  const [playerName, setPlayerName] = useState<string>(
    () => loadPlayerName() || pickRandomAstronomyName(),
  );
  const [initialJoinCode, setInitialJoinCode] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [waitingForPeer, setWaitingForPeer] = useState(false);
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [mySlot, setMySlot] = useState<number>(0);
  const [onlineTurn, setOnlineTurn] = useState<number>(0);
  const [remotePlayers, setRemotePlayers] = useState<RemotePlayer[]>([]);
  const [mpError, setMpError] = useState<string | null>(null);
  const [peerNotice, setPeerNotice] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const rngRef = useRef<() => number>(Math.random);
  const fxTimerRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const boardGridRef = useRef<HTMLDivElement | null>(null);
  const lastWheelRef = useRef<number>(0);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const updateBestIfNeeded = useCallback(
    (score: number) => {
      setBestScore((prev) => {
        if (score > prev) {
          setBeatRecordThisRun(true);
          return saveBestScore(score);
        }
        return prev;
      });
      if (activeMode === 'daily') {
        setDailyBest((prev) => (score > prev ? saveDailyBest(dailyInfo.dateKey, score) : prev));
      }
    },
    [activeMode, dailyInfo.dateKey],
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
    ) => {
      let banner: string | null = null;
      if (explosions.length > 0) {
        const totalExp = explosions.reduce((acc, e) => acc + e.points, 0);
        banner = `SUPERNOVA 3×3! +${totalExp} pts`;
        playSupernovaSound(mutedRef.current);
      } else if (starsCreated > 0) {
        banner = `★ Estrela formada! +${pointsGained} pts`;
        playMergeSound(7, mutedRef.current);
      } else if (chainCount >= 2) {
        banner = `Combo ×${chainCount}! +${pointsGained} pts`;
        const maxVal = Math.max(...mergedCells.map((m) => m.value), 2);
        playMergeSound(maxVal, mutedRef.current);
      } else if (mergedCells.length > 0) {
        const maxVal = Math.max(...mergedCells.map((m) => m.value));
        playMergeSound(maxVal, mutedRef.current);
      } else {
        playMoveSound(mutedRef.current);
      }

      setFx((prev) => ({
        mergedCells,
        mergingTiles,
        placedCells,
        explosions,
        moveSeq: prev.moveSeq + 1,
        lastBanner: banner ?? prev.lastBanner,
      }));

      if (fxTimerRef.current !== null) {
        window.clearTimeout(fxTimerRef.current);
      }
      if (explosions.length > 0 || mergingTiles.length > 0 || mergedCells.length > 0) {
        const extraChainMs = Math.max(0, chainCount - 1) * 220;
        const duration = explosions.length > 0 ? 1150 + extraChainMs : 860 + extraChainMs;
        fxTimerRef.current = window.setTimeout(() => {
          setFx((prev) => ({
            ...prev,
            explosions: [],
            mergingTiles: [],
            mergedCells: [],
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

  const closeSocket = useCallback(() => {
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'leave_room' }));
        }
        wsRef.current.close();
      } catch {
        // Ignore close errors
      }
      wsRef.current = null;
    }
    setRoomCode(null);
    setWaitingForPeer(false);
    setConnecting(false);
    setRemotePlayers([]);
    setPeerNotice(null);
  }, []);

  const ensureSocket = useCallback(
    (onOpenSend: () => void) => {
      setMpError(null);
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        onOpenSend();
        return;
      }

      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // Ignore
        }
      }

      setConnecting(true);
      const ws = new WebSocket(getWebSocketUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        setConnecting(false);
        onOpenSend();
      };

      ws.onerror = () => {
        setConnecting(false);
        setMpError('Não foi possível conectar ao servidor multiplayer.');
      };

      ws.onclose = () => {
        setConnecting(false);
      };

      ws.onmessage = (event) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }

        if (msg.type === 'error') {
          setMpError(msg.message);
          return;
        }

        if (msg.type === 'room_created') {
          setRoomCode(msg.code);
          setMySlot(msg.slot);
          setRemotePlayers(msg.players);
          setWaitingForPeer(true);
          setMpError(null);
          return;
        }

        if (msg.type === 'game_start') {
          setRoomCode(msg.code);
          setMySlot(msg.slot);
          setRemotePlayers(msg.players);
          setWaitingForPeer(false);
          setMpModalOpen(false);
          setMpError(null);
          setPeerNotice(null);
          setBeatRecordThisRun(false);
          setBlackHoleMode(false);
          setCursorPos(null);
          setFx(EMPTY_FX);

          if (msg.mode === 'coop' && msg.gameState) {
            rngRef.current = Math.random;
            setCompEndsAt(null);
            setCompSecondsLeft(null);
            setActiveMode('coop-online');
            setGameState(msg.gameState);
            setOnlineTurn(msg.turnIndex);
          } else {
            const seeded = msg.seed ? createSeededRng(msg.seed) : Math.random;
            rngRef.current = seeded;
            setCompFormat(msg.compFormat === 'blitz' ? 'blitz' : 'survival');
            setCompEndsAt(msg.endsAt ?? null);
            setCompSecondsLeft(
              msg.endsAt ? Math.max(0, Math.ceil((msg.endsAt - Date.now()) / 1000)) : null,
            );
            setActiveMode('comp-online');
            setGameState(createInitialState(seeded));
          }
          return;
        }

        if (msg.type === 'coop_state') {
          setGameState(msg.gameState);
          setOnlineTurn(msg.turnIndex);
          updateBestIfNeeded(msg.gameState.score);
          const lm = msg.lastMove;
          if (lm) {
            triggerFx(
              lm.mergedCells,
              lm.mergingTiles ?? [],
              lm.placedCells ?? [],
              lm.explosions,
              lm.pointsGained,
              lm.starsCreated,
              lm.chainCount ?? 0,
            );
          }
          return;
        }

        if (msg.type === 'comp_state') {
          setRemotePlayers(msg.players);
          return;
        }

        if (msg.type === 'comp_disruption') {
          setGameState((prev) => {
            const res = injectDebrisTile(prev, rngRef.current);
            return res.injected ? res.state : prev;
          });
          playMoveSound(mutedRef.current);
          setFx((prev) => ({
            ...prev,
            lastBanner: `☄️ Supernova de ${msg.fromName}! +1 bloco`,
          }));
          if (bannerTimerRef.current !== null) {
            window.clearTimeout(bannerTimerRef.current);
          }
          bannerTimerRef.current = window.setTimeout(() => {
            setFx((prev) => ({ ...prev, lastBanner: null }));
          }, 2600);
          return;
        }

        if (msg.type === 'peer_left') {
          setRemotePlayers(msg.players);
          setPeerNotice(`${msg.name} saiu da sala.`);
        }
      };
    },
    [triggerFx, updateBestIfNeeded],
  );

  // Check URL invite params on first load (?room=XXXX&mode=coop|comp):
  // open the focused invite-join prompt asking only for the player's name and wait.
  const inviteParsedRef = useRef(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room')?.trim().toUpperCase();
    const modeParam = params.get('mode');
    if (roomParam && !inviteParsedRef.current) {
      inviteParsedRef.current = true;
      setInitialJoinCode(roomParam);
      setMpModalMode(modeParam === 'comp' ? 'comp' : 'coop');
      if (!loadPlayerName()) {
        setPlayerName(pickRandomAstronomyName());
      }
      setMpModalOpen(true);
    }
    return () => {
      if (fxTimerRef.current !== null) {
        window.clearTimeout(fxTimerRef.current);
      }
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
    };
  }, []);

  const handleRotate = useCallback(
    (delta = 1) => {
      if (mpModalOpen || rulesOpen || gameState.gameOver) return;
      if (activeMode === 'coop-online' && (onlineTurn !== mySlot || peerNotice)) return;
      if (gameState.currentPiece.kind !== 'double') return;

      setGameState((prev) => ({
        ...prev,
        currentPiece: rotatePiece(prev.currentPiece, delta),
      }));
      playMoveSound(mutedRef.current);
    },
    [activeMode, gameState.currentPiece.kind, gameState.gameOver, mpModalOpen, mySlot, onlineTurn, peerNotice, rulesOpen],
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

      if (gameState.gameOver) return;

      const result = placeTile(gameState, row, col, rngRef.current);
      if (!result.placed) return;

      setGameState(result.state);
      updateBestIfNeeded(result.state.score);
      triggerFx(
        result.mergedCells,
        result.mergingTiles,
        result.placedCells,
        result.explosions,
        result.pointsGained,
        result.starsCreated,
        result.chainCount,
      );

      if (activeMode === 'coop-local') {
        setLocalTurn((prev) => (prev === 0 ? 1 : 0));
      }

      if (activeMode === 'comp-online' && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        const lastEvent =
          result.explosions.length > 0
            ? `Supernova +${result.explosionPoints}`
            : result.starsCreated > 0
              ? 'Formou ★!'
              : result.chainCount >= 2
                ? `Combo ×${result.chainCount}!`
                : null;

        wsRef.current.send(
          JSON.stringify({
            type: 'comp_progress',
            score: result.state.score,
            supernovas: result.state.supernovas,
            moves: result.state.moves,
            gameOver: result.state.gameOver,
            lastEvent,
          }),
        );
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
    if (mpModalOpen || rulesOpen || gameState.gameOver || gameState.holdUsedThisTurn) return;
    if (activeMode === 'coop-online') {
      if (onlineTurn !== mySlot || peerNotice) return;
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'coop_hold' }));
      }
      return;
    }
    const res = swapHoldPiece(gameState, rngRef.current);
    if (!res.swapped) return;
    setBlackHoleMode(false);
    setGameState(res.state);
    playMoveSound(mutedRef.current);
  }, [activeMode, gameState, mpModalOpen, mySlot, onlineTurn, peerNotice, rulesOpen]);

  const handleBlackHoleTarget = useCallback(
    (row: number, col: number) => {
      if (mpModalOpen || rulesOpen || gameState.gameOver) return;
      if ((gameState.blackHoleCharges ?? 0) <= 0) {
        setBlackHoleMode(false);
        return;
      }
      if (activeMode === 'coop-online') {
        if (onlineTurn !== mySlot || peerNotice) return;
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'coop_black_hole', row, col }));
          setBlackHoleMode(false);
        }
        return;
      }
      const res = applyBlackHole(gameState, row, col);
      if (!res.used) return;
      setBlackHoleMode(false);
      setGameState(res.state);
      playSupernovaSound(mutedRef.current);
    },
    [activeMode, gameState, mpModalOpen, mySlot, onlineTurn, peerNotice, rulesOpen],
  );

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
            row: (base.row + dr + GRID_SIZE) % GRID_SIZE,
            col: (base.col + dc + GRID_SIZE) % GRID_SIZE,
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

      if (e.key === 'Escape' && blackHoleMode) {
        e.preventDefault();
        setBlackHoleMode(false);
        return;
      }

      if ((e.key === 'Enter' || e.key === ' ') && cursorPos) {
        e.preventDefault();
        if (blackHoleMode) {
          handleBlackHoleTarget(cursorPos.row, cursorPos.col);
        } else {
          handlePlace(cursorPos.row, cursorPos.col);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    blackHoleMode,
    cursorPos,
    handleBlackHoleTarget,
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

  // Competitive Blitz 3-min countdown timer
  useEffect(() => {
    if (activeMode !== 'comp-online' || !compEndsAt) {
      setCompSecondsLeft(null);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((compEndsAt - Date.now()) / 1000));
      setCompSecondsLeft(rem);
      if (rem === 0) {
        setGameState((prev) => {
          if (prev.gameOver) return prev;
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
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
          return { ...prev, gameOver: true };
        });
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [activeMode, compEndsAt]);

  const startSolo = () => {
    closeSocket();
    rngRef.current = Math.random;
    setCompEndsAt(null);
    setCompSecondsLeft(null);
    setBlackHoleMode(false);
    setShareCopied(false);
    setActiveMode('solo');
    setGameState(createInitialState());
    setBeatRecordThisRun(false);
    setCursorPos(null);
    setFx(EMPTY_FX);
  };

  const startDaily = () => {
    closeSocket();
    const seeded = createSeededRng(dailyInfo.seed);
    rngRef.current = seeded;
    setCompEndsAt(null);
    setCompSecondsLeft(null);
    setBlackHoleMode(false);
    setShareCopied(false);
    setActiveMode('daily');
    setGameState(createInitialState(seeded));
    setBeatRecordThisRun(false);
    setCursorPos(null);
    setFx(EMPTY_FX);
  };

  const handleShareResult = async () => {
    const text = buildShareSummary({
      isDaily: activeMode === 'daily',
      dayNumber: dailyInfo.dayNumber,
      score: gameState.score,
      supernovas: gameState.supernovas,
      moves: gameState.moves,
    });
    try {
      await navigator.clipboard.writeText(text);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2200);
    } catch {
      // Fallback: ignore if clipboard API unavailable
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

  const handleCreateRoom = (mode: MultiplayerMode, format: CompFormat) => {
    const cleanName = playerName.trim() || pickRandomAstronomyName();
    setPlayerName(cleanName);
    savePlayerName(cleanName);
    ensureSocket(() => {
      wsRef.current?.send(
        JSON.stringify({
          type: 'create_room',
          mode,
          compFormat: format,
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

    rngRef.current = Math.random;
    setBlackHoleMode(false);
    setShareCopied(false);
    setGameState(createInitialState());
    setBeatRecordThisRun(false);
    setCursorPos(null);
    setFx(EMPTY_FX);
    if (activeMode === 'coop-local') {
      setLocalTurn(0);
    }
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

  const isMyCoopTurn = activeMode !== 'coop-online' || onlineTurn === mySlot;
  const boardDisabled =
    gameState.gameOver ||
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
      let dragged = false;
      let lastValidAnchor: CursorPos | null = null;

      const snapAt = (clientX: number, clientY: number) => {
        const gridEl = boardGridRef.current;
        if (!gridEl) return null;
        const targetY = isTouch ? clientY - 52 : clientY;
        return resolvePointerTarget(gridEl.getBoundingClientRect(), clientX, targetY, piece, board);
      };

      const onMove = (ev: PointerEvent) => {
        const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
        if (!dragged && dist >= 10) {
          dragged = true;
        }
        if (dragged) {
          const targetY = isTouch ? ev.clientY - 52 : ev.clientY;
          setDragOverlay({ x: ev.clientX, y: targetY });
          const snap = snapAt(ev.clientX, ev.clientY);
          setCursorPos(snap ? snap.anchor : null);
          lastValidAnchor = snap?.valid ? snap.anchor : null;
        }
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
      };

      const onUp = (ev: PointerEvent) => {
        cleanup();
        if (dragged) {
          setDragOverlay(null);
          const snap = snapAt(ev.clientX, ev.clientY);
          const dropAnchor = snap?.valid ? snap.anchor : lastValidAnchor;
          setCursorPos(null);
          if (dropAnchor) {
            handlePlace(dropAnchor.row, dropAnchor.col);
          }
        } else {
          handleRotate();
        }
      };

      const onCancel = () => {
        cleanup();
        setDragOverlay(null);
        setCursorPos(null);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
    },
    [boardDisabled, gameState.board, gameState.currentPiece, handlePlace, handleRotate],
  );

  const waitingMessage =
    activeMode === 'coop-online' && !isMyCoopTurn && !gameState.gameOver && !peerNotice
      ? `Vez de ${currentOnlinePlayer?.name || 'Oponente'}...`
      : null;

  const compBothFinished =
    activeMode === 'comp-online' && gameState.gameOver && Boolean(opponent?.gameOver);
  const compDiff = opponent ? gameState.score - opponent.score : 0;

  const isDouble = gameState.currentPiece.kind === 'double';

  let overlayNode: React.ReactNode = null;
  if (peerNotice) {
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
          {activeMode === 'comp-online' && opponent ? (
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
                  ? `${myPlayer?.name || 'Você'}: ${gameState.score} × ${opponent.name}: ${opponent.score}`
                  : `Você fez ${gameState.score} pts. Aguardando ${opponent.name} terminar (${opponent.score} pts)...`}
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

          <div className="overlay-actions">
            <button type="button" className="primary-btn" onClick={handleRestart}>
              {activeMode === 'coop-online' || activeMode === 'comp-online'
                ? 'Revanche'
                : 'Jogar novamente'}
            </button>
            <button type="button" className="secondary-btn" onClick={handleShareResult}>
              {shareCopied ? 'Copiado ✓' : 'Copiar resultado'}
            </button>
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
    <div className="app-shell">
      <div className="starfield" aria-hidden="true" />

      <main className="game-column">
        <header className="top-bar">
          <div className="top-bar-row">
            <h1 className="brand-title">ASTROTUXA</h1>
            <div className="top-actions">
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
                title="Como jogar"
              >
                ?
              </button>
            </div>
          </div>

          <div className="score-strip">
            <div className="score-box">
              <span className="score-label">PONTOS</span>
              <span className="score-value">{gameState.score}</span>
            </div>
            <div className="score-box score-best">
              <span className="score-label">RECORDE</span>
              <span className="score-value">{bestScore}</span>
            </div>
          </div>
        </header>

        <nav className="mode-tabs" aria-label="Modos de jogo">
          <button
            type="button"
            className={`mode-tab ${activeMode === 'solo' ? 'is-active' : ''}`}
            onClick={startSolo}
          >
            Solo
          </button>
          <button
            type="button"
            className={`mode-tab ${activeMode === 'daily' ? 'is-active' : ''}`}
            onClick={startDaily}
          >
            Diário
          </button>
          <button
            type="button"
            className={`mode-tab ${
              activeMode === 'coop-local' || activeMode === 'coop-online' ? 'is-active' : ''
            }`}
            onClick={() => openMultiplayerModal('coop')}
          >
            Colaborativo
          </button>
          <button
            type="button"
            className={`mode-tab ${activeMode === 'comp-online' ? 'is-active' : ''}`}
            onClick={() => openMultiplayerModal('comp')}
          >
            Competitivo
          </button>
        </nav>

        {activeMode === 'daily' && (
          <section className="status-strip daily-strip" aria-live="polite">
            <span className="daily-badge">✦ Diário #{dailyInfo.dayNumber}</span>
            <span className="daily-best">
              Melhor hoje: <strong>{dailyBest}</strong>
            </span>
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

        {activeMode === 'coop-online' && (
          <section className="status-strip coop-strip" aria-live="polite">
            <div className={`turn-chip ${isMyCoopTurn ? 'is-turn' : ''}`}>
              <span className="dot dot-p1" />
              {isMyCoopTurn
                ? `Sua vez (${myPlayer?.name || 'Você'})`
                : `Vez de ${currentOnlinePlayer?.name || 'Oponente'}`}
            </div>
            {roomCode && <span className="room-pill">Sala {roomCode}</span>}
          </section>
        )}

        {activeMode === 'comp-online' && opponent && (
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
              {roomCode && <span className="comp-room">Sala {roomCode}</span>}
            </div>
            <div className="comp-player comp-opponent">
              <span className="comp-name">
                {opponent.name} {opponent.gameOver ? '🏁' : ''}
              </span>
              <span className="comp-score">{opponent.score}</span>
              {opponent.lastEvent && <span className="comp-event">{opponent.lastEvent}</span>}
            </div>
          </section>
        )}

        <div className="board-stage">
          {fx.lastBanner && (
            <div className="banner-slot" aria-live="polite">
              <div className="cosmic-banner">{fx.lastBanner}</div>
            </div>
          )}

          <BoardView
            board={gameState.board}
            boardGridRef={boardGridRef}
            currentPiece={gameState.currentPiece}
            cursorPos={cursorPos}
            mergedCells={fx.mergedCells}
            mergingTiles={fx.mergingTiles}
            placedCells={fx.placedCells}
            explosions={fx.explosions}
            moveSeq={fx.moveSeq}
            disabled={boardDisabled}
            blackHoleMode={blackHoleMode}
            waitingMessage={waitingMessage}
            onHoverCell={setCursorPos}
            onPlace={handlePlace}
            onBlackHoleTarget={handleBlackHoleTarget}
            overlay={overlayNode}
          />
        </div>

        {/* Bottom Cursor Dock: Orbit (Hold) | Current Cursor Piece | Next + Black Hole */}
        <section className="cursor-dock cursor-dock-bottom" aria-label="Peça no cursor">
          <button
            type="button"
            className={`tactical-slot orbit-btn ${gameState.holdUsedThisTurn ? 'is-used' : ''}`}
            onClick={handleHold}
            disabled={boardDisabled || Boolean(gameState.holdUsedThisTurn)}
            title="Órbita: guardar ou trocar a peça atual (1× por jogada, tecla H)"
            aria-label="Órbita: guardar ou trocar peça"
          >
            <span className="cursor-tag">ÓRBITA</span>
            <div className="cursor-next-stage">
              {gameState.heldPiece ? (
                <CursorPiecePreview piece={gameState.heldPiece} compact />
              ) : (
                <span className="orbit-empty" aria-hidden="true">◎</span>
              )}
            </div>
          </button>

          <button
            type="button"
            className={`cursor-rotate-btn is-draggable ${isDouble ? 'is-rotatable' : ''} ${
              dragOverlay ? 'is-dragging' : ''
            }`}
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
                ? 'Girar ou arrastar peça dupla do cursor'
                : 'Arrastar peça do cursor para o tabuleiro'
            }
          >
            <div className="cursor-piece-stage" key={`cur-${gameState.moves}`}>
              <CursorPiecePreview piece={gameState.currentPiece} />
              {isDouble && <span className="rotate-badge" aria-hidden="true">↻</span>}
            </div>
          </button>

          <div className="cursor-side-stack">
            <div className="cursor-next-group">
              <span className="cursor-tag">PRÓXIMA</span>
              <div className="cursor-next-stage">
                <CursorPiecePreview piece={gameState.nextPiece} compact />
              </div>
            </div>
            <button
              type="button"
              className={`blackhole-btn ${(gameState.blackHoleCharges ?? 0) > 0 ? 'has-charge' : ''} ${
                blackHoleMode ? 'is-armed' : ''
              }`}
              onClick={() => {
                if ((gameState.blackHoleCharges ?? 0) > 0) {
                  setBlackHoleMode((prev) => !prev);
                }
              }}
              disabled={boardDisabled || (gameState.blackHoleCharges ?? 0) <= 0}
              title="Buraco Negro: ganhe 1 carga por Supernova (máx. 2) para vaporizar qualquer peça"
              aria-label={`Buraco Negro (${gameState.blackHoleCharges ?? 0} cargas)`}
            >
              <span className="bh-icon" aria-hidden="true">🕳️</span>
              <span className="bh-count">×{gameState.blackHoleCharges ?? 0}</span>
            </button>
          </div>
        </section>

        <footer className="action-bar">
          <div className="stats-inline">
            <span>Jogadas: <strong>{gameState.moves}</strong></span>
            <span>Supernovas: <strong>{gameState.supernovas}</strong></span>
          </div>

          <div className="action-buttons">
            <button type="button" className="secondary-btn" onClick={handleRestart}>
              {activeMode === 'coop-online' || activeMode === 'comp-online'
                ? 'Revanche'
                : 'Novo Jogo'}
            </button>
            {(activeMode === 'coop-online' || activeMode === 'comp-online') && (
              <button type="button" className="ghost-btn" onClick={startSolo}>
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
        playerName={playerName}
        initialJoinCode={initialJoinCode}
        roomCode={roomCode}
        waitingForPeer={waitingForPeer}
        error={mpError}
        connecting={connecting}
        onChangeName={handleNameChange}
        onChangeCompFormat={setCompFormat}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onStartLocalCoop={handleStartLocalCoop}
        onCancelRoom={closeSocket}
        onClose={() => {
          setMpModalOpen(false);
          if (waitingForPeer) closeSocket();
        }}
      />

      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />

      {dragOverlay && (
        <div
          className="drag-floating-piece"
          style={{
            transform: `translate3d(${dragOverlay.x}px, ${dragOverlay.y}px, 0) translate(-50%, -50%)`,
          }}
          aria-hidden="true"
        >
          <CursorPiecePreview piece={gameState.currentPiece} />
        </div>
      )}
    </div>
  );
};
