import React, { useMemo, useRef } from 'react';
import {
  GRID_SIZE,
  STAR_VALUE,
  countAdjacentEmptyPairs,
  previewPlacement,
  resolvePlacementCells,
  type AnomalyCell,
  type BlockedCoord,
  type Board,
  type CellCoord,
  type ConstellationEvent,
  type CursorPiece,
  type GravityDirection,
  type LockedCell,
  type MergingTile,
  type PlacedCell,
  type SupernovaEvent,
} from '../../shared/engine.mjs';
import { TileView } from './TileView';
import { resolvePointerTarget } from '../game/placementSnap';

export interface CursorPos {
  row: number;
  col: number;
}

interface BoardViewProps {
  board: Board;
  blockedCells?: BlockedCoord[];
  lockedCells?: LockedCell[];
  anomalyCell?: AnomalyCell | null;
  boardGridRef?: React.RefObject<HTMLDivElement | null>;
  currentPiece: CursorPiece;
  cursorPos: CursorPos | null;
  mergedCells: CellCoord[];
  mergingTiles: MergingTile[];
  placedCells: PlacedCell[];
  explosions: SupernovaEvent[];
  constellations?: ConstellationEvent[];
  moveSeq: number;
  disabled?: boolean;
  blackHoleMode?: boolean;
  imminentGravityDirection?: GravityDirection | null;
  waitingMessage?: string | null;
  onHoverCell: (pos: CursorPos | null) => void;
  onPlace: (row: number, col: number) => void;
  onBlackHoleTarget?: (row: number, col: number) => void;
  overlay?: React.ReactNode;
}

export const BoardView: React.FC<BoardViewProps> = React.memo(({
  board,
  blockedCells = [],
  lockedCells = [],
  anomalyCell = null,
  boardGridRef,
  currentPiece,
  cursorPos,
  mergedCells,
  mergingTiles,
  placedCells,
  explosions,
  constellations = [],
  moveSeq,
  disabled = false,
  blackHoleMode = false,
  imminentGravityDirection = null,
  waitingMessage = null,
  onHoverCell,
  onPlace,
  onBlackHoleTarget,
  overlay,
}) => {
  const internalGridRef = useRef<HTMLDivElement | null>(null);
  const gridRef = boardGridRef ?? internalGridRef;
  const gridRectRef = useRef<DOMRect | null>(null);
  const touchSnapRef = useRef<{ row: number; col: number } | null>(null);
  const suppressClickRef = useRef(false);

  const mergedMap = useMemo(() => {
    const map = new Map<string, CellCoord>();
    for (const m of mergedCells) {
      map.set(`${m.row},${m.col}`, m);
    }
    return map;
  }, [mergedCells]);

  const placedIdSet = useMemo(() => new Set(placedCells.map((p) => p.id)), [placedCells]);

  const { blastSet, centerPoints, hasHypernovaBlast } = useMemo(() => {
    const bSet = new Set<string>();
    const cPts = new Map<string, number>();
    let hyper = false;
    for (const exp of explosions) {
      if (exp.isHypernova) hyper = true;
      cPts.set(`${exp.row},${exp.col}`, exp.points);
      for (const c of exp.cells) {
        bSet.add(`${c.row},${c.col}`);
      }
    }
    return { blastSet: bSet, centerPoints: cPts, hasHypernovaBlast: hyper };
  }, [explosions]);

  const blockedSet = useMemo(
    () => new Set(blockedCells.map((c) => `${c.row},${c.col}`)),
    [blockedCells],
  );

  const lockedMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const lc of lockedCells) {
      if (lc.turns > 0) {
        map.set(`${lc.row},${lc.col}`, lc.turns);
      }
    }
    return map;
  }, [lockedCells]);

  // Resolve 1 or 2 preview cells for the current single/double cursor piece.
  const previewCells = useMemo(() => {
    if (disabled || blackHoleMode || !cursorPos) return null;
    const resolved = resolvePlacementCells(currentPiece, cursorPos.row, cursorPos.col);
    if (!resolved) return null;
    const allEmpty = resolved.every(
      (c) =>
        board[c.row][c.col] === null &&
        !blockedSet.has(`${c.row},${c.col}`) &&
        !lockedMap.has(`${c.row},${c.col}`),
    );
    return { cells: resolved, valid: allEmpty };
  }, [board, blockedSet, lockedMap, currentPiece, cursorPos, disabled, blackHoleMode]);

  const previewKeySet = useMemo(
    () =>
      new Set(previewCells?.valid ? previewCells.cells.map((c) => `${c.row},${c.col}`) : []),
    [previewCells],
  );

  // Full dry-run preview: detects multi-wave merges, L/T alignments, Star creation, Anomaly x2, and Supernova/Hypernova blasts.
  const placementPreview = useMemo(() => {
    if (!previewCells || !previewCells.valid || !cursorPos) return null;
    return previewPlacement(
      board,
      currentPiece,
      cursorPos.row,
      cursorPos.col,
      blockedCells,
      anomalyCell,
      lockedCells,
    );
  }, [board, blockedCells, lockedCells, anomalyCell, currentPiece, cursorPos, previewCells]);

  const previewTag = useMemo(() => {
    if (!placementPreview || !placementPreview.valid) return null;
    if (placementPreview.willHypernova) return { text: '☄️ ×10', kind: 'hyper' };
    if (placementPreview.willExplode) return { text: '💥 3×3', kind: 'super' };
    if (placementPreview.willDualCore) return { text: '✦ 2× NÚCLEO', kind: 'const' };
    if (placementPreview.willTriggerAnomaly) return { text: '✨ ×2', kind: 'anomaly' };
    if (placementPreview.bestConstellationMult >= 2) return { text: '✦ ×2', kind: 'const' };
    if (placementPreview.bestConstellationMult >= 1.5) return { text: '✦ ×1.5', kind: 'const' };
    if (placementPreview.willFormStar) return { text: '★', kind: 'star' };
    return null;
  }, [placementPreview]);

  const pivotMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!placementPreview || !placementPreview.valid) return map;
    for (const p of placementPreview.pivotCoords) {
      map.set(`${p.row},${p.col}`, p.value);
    }
    return map;
  }, [placementPreview]);

  const alignHintSet = useMemo(() => {
    const set = new Set<string>();
    if (!placementPreview || !placementPreview.valid) return set;
    for (const c of placementPreview.mergingCoords) {
      set.add(`${c.row},${c.col}`);
    }
    for (const p of placementPreview.pivotCoords) {
      set.add(`${p.row},${p.col}`);
    }
    return set;
  }, [placementPreview]);

  const supernovaPreviewSet = useMemo(() => {
    const set = new Set<string>();
    if (!placementPreview || !placementPreview.willExplode) return set;
    for (const c of placementPreview.explosionCells) {
      set.add(`${c.row},${c.col}`);
    }
    return set;
  }, [placementPreview]);

  const doubleFootprint = useMemo(() => {
    if (!previewCells || previewCells.cells.length !== 2) return null;
    const [a, b] = previewCells.cells;
    return {
      minRow: Math.min(a.row, b.row),
      minCol: Math.min(a.col, b.col),
      isVertical: a.col === b.col,
      valid: previewCells.valid,
    };
  }, [previewCells]);

  // Anchor the impact tag on the actual pivot half of a double piece when present.
  const impactBadgeIndex = useMemo(() => {
    if (!previewCells) return 0;
    const pivotIdx = previewCells.cells.findIndex((pc) => pivotMap.has(`${pc.row},${pc.col}`));
    if (pivotIdx >= 0) return pivotIdx;
    const blastIdx = previewCells.cells.findIndex((pc) =>
      supernovaPreviewSet.has(`${pc.row},${pc.col}`),
    );
    return blastIdx >= 0 ? blastIdx : 0;
  }, [previewCells, pivotMap, supernovaPreviewSet]);

  const willFormStarPreview = Boolean(placementPreview && placementPreview.willFormStar);

  // Danger State: warn when 3 or fewer adjacent empty pairs remain for double pieces.
  const adjacentEmptyPairs = useMemo(
    () => countAdjacentEmptyPairs(board, blockedCells),
    [board, blockedCells],
  );
  const isDanger = !overlay && !disabled && adjacentEmptyPairs <= 3;

  // Collect active tiles with coordinates for GPU-accelerated positioning.
  const activeTiles = useMemo(() => {
    const list: { id: number; value: number; row: number; col: number; isDebris?: boolean }[] = [];
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const tile = board[r][c];
        if (tile) {
          list.push({ id: tile.id, value: tile.value, row: r, col: c, isDebris: tile.isDebris });
        }
      }
    }
    list.sort((a, b) => a.id - b.id);
    return list;
  }, [board]);

  const resolveAtPoint = (clientX: number, clientY: number, refreshRect = false) => {
    const gridEl = gridRef.current;
    if (!gridEl) return null;
    if (refreshRect || !gridRectRef.current) {
      gridRectRef.current = gridEl.getBoundingClientRect();
    }
    const rect = gridRectRef.current;
    if (blackHoleMode) {
      if (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        return null;
      }
      const col = Math.min(
        GRID_SIZE - 1,
        Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * GRID_SIZE)),
      );
      const row = Math.min(
        GRID_SIZE - 1,
        Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * GRID_SIZE)),
      );
      return { anchor: { row, col }, valid: board[row][col] !== null };
    }
    return resolvePointerTarget(rect, clientX, clientY, currentPiece, board, blockedCells);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (disabled || e.touches.length !== 1) return;
    const t = e.touches[0];
    const snap = resolveAtPoint(t.clientX, t.clientY, true);
    if (snap) {
      onHoverCell(snap.anchor);
      touchSnapRef.current = snap.valid ? snap.anchor : null;
    } else {
      onHoverCell(null);
      touchSnapRef.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (disabled || e.touches.length !== 1) return;
    const t = e.touches[0];
    const snap = resolveAtPoint(t.clientX, t.clientY, false);
    if (snap) {
      onHoverCell(snap.anchor);
      touchSnapRef.current = snap.valid ? snap.anchor : null;
    } else {
      onHoverCell(null);
      touchSnapRef.current = null;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    gridRectRef.current = null;
    if (disabled) {
      touchSnapRef.current = null;
      return;
    }
    const target = touchSnapRef.current;
    touchSnapRef.current = null;
    onHoverCell(null);
    if (target) {
      suppressClickRef.current = true;
      e.preventDefault();
      if (blackHoleMode && onBlackHoleTarget) {
        onBlackHoleTarget(target.row, target.col);
      } else {
        onPlace(target.row, target.col);
      }
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 300);
    }
  };

  const handleMouseEnter = () => {
    if (gridRef.current) {
      gridRectRef.current = gridRef.current.getBoundingClientRect();
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (disabled) return;
    const snap = resolveAtPoint(e.clientX, e.clientY, false);
    onHoverCell(snap ? snap.anchor : null);
  };

  const handleMouseLeave = () => {
    gridRectRef.current = null;
    onHoverCell(null);
  };

  const handleBoardClick = (e: React.MouseEvent) => {
    if (disabled || suppressClickRef.current) return;
    const snap = resolveAtPoint(e.clientX, e.clientY, true);
    if (snap && snap.valid) {
      if (blackHoleMode && onBlackHoleTarget) {
        onBlackHoleTarget(snap.anchor.row, snap.anchor.col);
      } else {
        onPlace(snap.anchor.row, snap.anchor.col);
      }
    }
  };

  return (
    <div
      className={`board-shell ${
        hasHypernovaBlast
          ? 'board-shake-hyper'
          : explosions.length > 0
            ? 'board-shake'
            : ''
      } ${
        blackHoleMode ? 'board-blackhole-mode' : isDanger ? 'board-danger' : ''
      } ${disabled ? 'board-locked' : ''}`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onMouseEnter={handleMouseEnter}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={handleBoardClick}
      role="grid"
      aria-label="Tabuleiro 6 por 6 do AstroTuxa"
    >
      <div className="board-stage">
        {/* Static 6x6 interactive cell slots */}
        <div
          ref={gridRef}
          className="board-grid"
          style={{ gridTemplateColumns: `repeat(${GRID_SIZE}, 1fr)` }}
        >
          {Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, idx) => {
            const r = Math.floor(idx / GRID_SIZE);
            const c = idx % GRID_SIZE;
            const key = `${r},${c}`;
            const isBlocked = blockedSet.has(key);
            const lockedTurns = lockedMap.get(key) ?? 0;
            const isLocked = lockedTurns > 0;
            const isAnomaly =
              anomalyCell !== null && anomalyCell.row === r && anomalyCell.col === c;
            const isEmpty = board[r][c] === null && !isBlocked && !isLocked;
            const isCursor = previewKeySet.has(key);
            const isPivotHint = pivotMap.has(key);
            const isAlignHint = alignHintSet.has(key);
            const isSupernovaPreview = supernovaPreviewSet.has(key);
            const isBlast = blastSet.has(key);
            const burstPts = centerPoints.get(key);

            const cellClasses = [
              'board-cell',
              isBlocked ? 'is-blocked' : '',
              isLocked ? 'board-cell-locked' : '',
              isAnomaly ? 'board-cell-anomaly' : '',
              isEmpty && !disabled ? 'board-cell-empty' : '',
              isCursor ? 'board-cell-cursor' : '',
              isAlignHint ? 'board-cell-align-hint' : '',
              isPivotHint ? 'board-cell-pivot-hint' : '',
              isSupernovaPreview
                ? placementPreview?.willHypernova
                  ? 'board-cell-hypernova-preview'
                  : 'board-cell-supernova-preview'
                : '',
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <div
                className={cellClasses}
                key={key}
                data-row={r}
                data-col={c}
                role="gridcell"
                aria-disabled={isBlocked || isLocked ? 'true' : undefined}
                aria-label={`Linha ${r + 1}, coluna ${c + 1}${isBlocked ? ' bloqueada' : isLocked ? ` travada por ${lockedTurns} turnos` : isAnomaly ? ' anomalia vezes 2' : isEmpty ? ' vazia' : ''}`}
              >
                {isBlocked && (
                  <span className="crater-glyph" aria-hidden="true">
                    ◎
                  </span>
                )}
                {isAnomaly && !isBlocked && (
                  <div className="anomaly-marker" aria-hidden="true">
                    <span className="anomaly-mult">×2</span>
                    <span className="anomaly-ttl">{anomalyCell.ttl}</span>
                  </div>
                )}
                {isBlast && (
                  <div
                    className={`blast-cell ${hasHypernovaBlast ? 'blast-cell-hyper' : ''}`}
                    key={`blast-${moveSeq}-${key}`}
                  />
                )}
                {burstPts !== undefined && (
                  <div className="supernova-popup" key={`pop-${moveSeq}-${key}`}>
                    +{burstPts} ★
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* GPU-accelerated tile, cursor preview, fusion & supernova layer */}
        <div className="tile-layer">
          {/* Unified 2-cell footprint frame for double pieces (horizontal or vertical) */}
          {doubleFootprint && (
            <div
              className={`double-footprint-frame ${
                doubleFootprint.isVertical ? 'is-vertical' : 'is-horizontal'
              } ${doubleFootprint.valid ? 'is-valid' : 'is-invalid'}`}
              style={
                {
                  '--row': doubleFootprint.minRow,
                  '--col': doubleFootprint.minCol,
                } as React.CSSProperties
              }
              aria-hidden="true"
            />
          )}

          {/* Ghost cursor preview (1 or 2 tiles; per-cell merge & pivot highlights) */}
          {previewCells &&
            previewCells.cells.map((pc, i) => {
              const pKey = `${pc.row},${pc.col}`;
              const pivotResult = pivotMap.get(pKey);
              const isPivot = pivotResult !== undefined;
              const isCellMerge = isPivot || alignHintSet.has(pKey);
              const isCellBlast = supernovaPreviewSet.has(pKey);
              const isCellStar = isPivot && pivotResult === STAR_VALUE;

              return (
                <div
                  key={`preview-${i}`}
                  className={`tile-slot tile-cursor-preview ${
                    !previewCells.valid
                      ? 'tile-cursor-invalid'
                      : isCellBlast
                        ? 'tile-cursor-supernova'
                        : isCellStar
                          ? 'tile-cursor-star tile-cursor-pivot'
                          : isPivot
                            ? 'tile-cursor-ready tile-cursor-pivot'
                            : isCellMerge
                              ? 'tile-cursor-ready'
                              : ''
                  }`}
                  style={
                    {
                      '--row': pc.row,
                      '--col': pc.col,
                    } as React.CSSProperties
                  }
                >
                  <TileView value={pc.value} />
                  {previewCells.valid && isPivot && (
                    <>
                      <span className="pivot-target-ring" aria-hidden="true" />
                      <span className="pivot-evolve-pill" aria-hidden="true">
                        {pivotResult === STAR_VALUE ? '→★' : `→${pivotResult}`}
                      </span>
                    </>
                  )}
                  {i === impactBadgeIndex && previewTag && (
                    <span className={`preview-impact-badge preview-impact-${previewTag.kind}`}>
                      {previewTag.text}
                    </span>
                  )}
                </div>
              );
            })}

          {/* Aligned tiles gliding smoothly into the pivot cell */}
          {mergingTiles.map((mt) => (
            <div
              key={`ghost-${moveSeq}-${mt.step}-${mt.id}`}
              className="tile-slot tile-ghost"
              style={
                {
                  '--from-row': mt.fromRow,
                  '--from-col': mt.fromCol,
                  '--to-row': mt.toRow,
                  '--to-col': mt.toCol,
                  '--step': mt.step ?? 0,
                } as React.CSSProperties
              }
            >
              <TileView value={mt.value} />
            </div>
          ))}

          {/* Active board tiles */}
          {activeTiles.map((t) => {
            const key = `${t.row},${t.col}`;
            const mergedInfo = mergedMap.get(key);
            const isPlaced = placedIdSet.has(t.id) && !mergedInfo;
            const isPreviewMerge = alignHintSet.has(key);
            const isPreviewBlast = supernovaPreviewSet.has(key);
            const pivotResult = pivotMap.get(key);
            const isPreviewPivot = pivotResult !== undefined && !previewKeySet.has(key);
            const isBlackHoleTarget =
              blackHoleMode && cursorPos?.row === t.row && cursorPos?.col === t.col;

            return (
              <div
                key={t.id}
                className={`tile-slot ${mergedInfo ? 'tile-slot-merged' : ''} ${
                  isBlackHoleTarget
                    ? 'tile-blackhole-target'
                    : isPreviewBlast
                      ? 'tile-preview-supernova'
                      : isPreviewPivot
                        ? 'tile-preview-merge tile-cursor-pivot'
                        : isPreviewMerge
                          ? willFormStarPreview
                            ? 'tile-preview-star'
                            : 'tile-preview-merge'
                          : ''
                }`}
                style={
                  {
                    '--row': t.row,
                    '--col': t.col,
                  } as React.CSSProperties
                }
              >
                <TileView
                  value={t.value}
                  isNew={isPlaced}
                  isMerged={Boolean(mergedInfo)}
                  isDebris={Boolean(t.isDebris)}
                />
                {isPreviewPivot && (
                  <>
                    <span className="pivot-target-ring" aria-hidden="true" />
                    <span className="pivot-evolve-pill" aria-hidden="true">
                      {pivotResult === STAR_VALUE ? '→★' : `→${pivotResult}`}
                    </span>
                  </>
                )}
              </div>
            );
          })}

          {/* Competitive Constellation Lock overlays (displayed above tiles & empty cells) */}
          {lockedCells
            .filter((lc) => lc.turns > 0)
            .map((lc) => (
              <div
                key={`lock-${lc.row}-${lc.col}`}
                className="tile-slot cell-lock-overlay"
                style={
                  {
                    '--row': lc.row,
                    '--col': lc.col,
                  } as React.CSSProperties
                }
                aria-hidden="true"
              >
                <span className="cell-lock-badge">🔒{lc.turns}</span>
              </div>
            ))}

          {/* Visible pivot beacon + double fusion shockring */}
          {mergedCells.map((m) => (
            <div
              key={`fx-${moveSeq}-${m.row}-${m.col}`}
              className="fusion-fx-slot"
              style={
                {
                  '--row': m.row,
                  '--col': m.col,
                } as React.CSSProperties
              }
            >
              <div className="pivot-beacon" />
              <div className="fusion-ring" />
              <div className="fusion-ring fusion-ring-2" />
            </div>
          ))}

          {/* Glowing Constellation connector lines for 4+ tile alignments (L, T, Cross) */}
          {constellations.length > 0 && (
            <svg
              key={`const-${moveSeq}`}
              className="constellation-svg"
              viewBox="0 0 600 600"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {constellations.map((c, ci) => {
                const px = c.pivot.col * 100 + 50;
                const py = c.pivot.row * 100 + 50;
                return (
                  <g key={`cg-${ci}`}>
                    {c.cells.map((cell, li) => (
                      <line
                        key={`cl-${li}`}
                        x1={cell.col * 100 + 50}
                        y1={cell.row * 100 + 50}
                        x2={px}
                        y2={py}
                        className="constellation-line"
                      />
                    ))}
                    {c.cells.map((cell, di) => (
                      <circle
                        key={`cd-${di}`}
                        cx={cell.col * 100 + 50}
                        cy={cell.row * 100 + 50}
                        r="8"
                        className="constellation-node"
                      />
                    ))}
                  </g>
                );
              })}
            </svg>
          )}

          {/* Supernova 3x3 epicenter shockwave + nearby tiles visibly blasted & vaporized */}
          {explosions.map((exp, idx) => (
            <React.Fragment key={`sup-${moveSeq}-${idx}`}>
              <div
                className="supernova-epicenter"
                style={
                  {
                    '--row': exp.row,
                    '--col': exp.col,
                  } as React.CSSProperties
                }
              >
                <div className="supernova-core" />
                <div className="supernova-wave" />
                <div className="supernova-wave supernova-wave-2" />
              </div>

              {(exp.destroyedTiles ?? []).map((dt) => (
                <div
                  key={`shatter-${moveSeq}-${dt.id}`}
                  className="tile-slot tile-shatter"
                  style={
                    {
                      '--row': dt.row,
                      '--col': dt.col,
                      '--blast-dx': dt.dx,
                      '--blast-dy': dt.dy,
                      '--blast-rot': `${dt.dx * 22 - dt.dy * 16 || 18}deg`,
                    } as React.CSSProperties
                  }
                >
                  <TileView value={dt.value} />
                  <div className="shatter-sparks" />
                </div>
              ))}
            </React.Fragment>
          ))}
        </div>
      </div>

      {imminentGravityDirection && !overlay && (
        <div
          className={`board-gravity-warning is-dir-${imminentGravityDirection}`}
          aria-hidden="true"
        >
          <div className="gravity-edge-glow" />
          <div className="gravity-edge-rim" />
          <div className="gravity-edge-chevrons">
            <span className="gravity-chevron" />
            <span className="gravity-chevron" />
            <span className="gravity-chevron" />
          </div>
        </div>
      )}

      {isDanger && !waitingMessage && (
        <div
          className={`danger-pill ${adjacentEmptyPairs === 0 ? 'danger-critical' : ''}`}
          aria-live="polite"
        >
          {adjacentEmptyPairs === 0
            ? '⚠ Sem pares livres p/ duplas'
            : `⚠ ${adjacentEmptyPairs} ${adjacentEmptyPairs === 1 ? 'par livre' : 'pares livres'}`}
        </div>
      )}

      {waitingMessage && !overlay && (
        <div className="turn-wait-pill" aria-live="polite">
          {waitingMessage}
        </div>
      )}

      {overlay}
    </div>
  );
});
