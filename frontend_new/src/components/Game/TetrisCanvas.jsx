// frontend_new/src/components/Game/TetrisCanvas.jsx
// 60fps HTML5 <canvas> Renderer for 10x20 Playfield, Ghost Piece, Hard-Drop Beam Trail,
// 3px Elastic Bounce, Line-Clear White Flash & Neon Particles, Left 14px Garbage Gauge, & Mini Piece Previews

import React, { useEffect, useRef, useState } from 'react';
import {
  COLS,
  VISIBLE_ROWS,
  BUFFER_ROWS,
  BLOCK_COLORS,
  PIECE_SHAPES,
  LOCK_DELAY_MS,
  GARBAGE_URGENT_MS,
  getGhostY,
  getPieceCells,
  computeStackHeight,
} from '../../utils/tetrisEngine';

function hexToRgb(hex) {
  if (!hex) return { r: 6, g: 182, b: 212 };
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

// Draw a single cyber neon bevelled block at pixel coordinates (px, py)
function drawNeonBlock(ctx, px, py, size, code, alpha = 1) {
  const color = BLOCK_COLORS[code];
  if (!color) return;
  const { r, g, b } = hexToRgb(color);
  const pad = Math.max(1, size * 0.045);
  const bx = px + pad;
  const by = py + pad;
  const bw = size - pad * 2;
  const bh = size - pad * 2;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Base block fill
  ctx.fillStyle = color;
  ctx.fillRect(bx, by, bw, bh);

  // Inner dark core gradient for neon arcade look
  const grad = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
  grad.addColorStop(0, `rgba(255, 255, 255, 0.35)`);
  grad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, 0.15)`);
  grad.addColorStop(1, `rgba(0, 0, 0, 0.38)`);
  ctx.fillStyle = grad;
  ctx.fillRect(bx, by, bw, bh);

  // Top/Left bright neon bevel
  const bevel = Math.max(1.5, size * 0.12);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.fillRect(bx, by, bw, bevel);
  ctx.fillRect(bx, by, bevel, bh);

  // Bottom/Right shadow bevel
  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
  ctx.fillRect(bx, by + bh - bevel, bw, bevel);
  ctx.fillRect(bx + bw - bevel, by, bevel, bh);

  // Inner neon core highlight square
  if (code >= 1 && code <= 7 && size >= 14) {
    const inset = size * 0.24;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.lineWidth = 1;
    ctx.strokeRect(px + inset, py + inset, size - inset * 2, size - inset * 2);
  }

  // Code 8: Metallic garbage rivet mark
  if (code === 8 && size >= 12) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
    const dot = Math.max(2, size * 0.14);
    ctx.fillRect(bx + bevel + 2, by + bevel + 2, dot, dot);
    ctx.fillRect(bx + bw - bevel - dot - 2, by + bh - bevel - dot - 2, dot, dot);
  }

  // Code 9: Indestructible Margin Time Bedrock hazard X/stripes
  if (code === 9) {
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.42)';
    ctx.lineWidth = Math.max(1, size * 0.08);
    ctx.beginPath();
    ctx.moveTo(bx + 2, by + 2);
    ctx.lineTo(bx + bw - 2, by + bh - 2);
    ctx.moveTo(bx + bw - 2, by + 2);
    ctx.lineTo(bx + 2, by + bh - 2);
    ctx.stroke();
  }

  ctx.restore();
}

// Mini canvas component for HOLD & NEXT piece previews
export function PieceMiniCanvas({ type, cellSize = 16, dimmed = false }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cellSize * 4 + 8;
    const h = cellSize * 2.6 + 6;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (!type || !PIECE_SHAPES[type]) return;
    const shape = PIECE_SHAPES[type][0];
    let minX = 4,
      maxX = 0,
      minY = 4,
      maxY = 0;
    shape.forEach(([sx, sy]) => {
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    });
    const pieceW = (maxX - minX + 1) * cellSize;
    const pieceH = (maxY - minY + 1) * cellSize;
    const offsetX = (w - pieceW) / 2 - minX * cellSize;
    const offsetY = (h - pieceH) / 2 - minY * cellSize;

    shape.forEach(([sx, sy]) => {
      drawNeonBlock(
        ctx,
        offsetX + sx * cellSize,
        offsetY + sy * cellSize,
        cellSize,
        type,
        dimmed ? 0.38 : 1
      );
    });
  }, [type, cellSize, dimmed]);

  return <canvas ref={canvasRef} style={{ display: 'block' }} />;
}

export default function TetrisCanvas({
  engineRef,
  fxRef,
  playerUsername,
  incomingAlert,
  isMobile = false,
  onSwipeAction,
  swipeEnabled = false,
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const [boardMetrics, setBoardMetrics] = useState({ cellSize: 26, gaugeWidth: 14 });
  const touchStartRef = useRef(null);

  // Dynamically fit 10x20 board + 14px garbage bar inside available stage height & width
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const gaugeW = isMobile ? 10 : 14;
      const gapW = 6;
      const padH = isMobile ? 6 : 12;
      const padW = isMobile ? 10 : 16;
      const availH = Math.max(160, rect.height - padH);
      const availW = Math.max(110, rect.width - gaugeW - gapW - padW);

      const cellByH = Math.floor(availH / VISIBLE_ROWS);
      const cellByW = Math.floor(availW / COLS);
      const cellSize = Math.max(12, Math.min(36, cellByH, cellByW));
      setBoardMetrics({ cellSize, gaugeWidth: gaugeW });
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    window.addEventListener('resize', updateSize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, [isMobile]);

  // 60fps requestAnimationFrame Canvas Render Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const { cellSize, gaugeWidth } = boardMetrics;
    const gap = 6;
    const boardX = gaugeWidth + gap;
    const boardW = COLS * cellSize;
    const boardH = VISIBLE_ROWS * cellSize;
    const totalW = boardX + boardW + 2;
    const totalH = boardH + 6; // +6px room for 3px hard-drop elastic dip

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(totalW * dpr);
    canvas.height = Math.round(totalH * dpr);
    canvas.style.width = `${totalW}px`;
    canvas.style.height = `${totalH}px`;

    let animId = null;
    let lastFrameTime = performance.now();

    const render = now => {
      const dt = Math.min(50, Math.max(1, now - lastFrameTime));
      lastFrameTime = now;

      const engine = engineRef.current;
      const fx = fxRef.current;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, totalW, totalH);

      // Update 3px Hard Drop Elastic Bounce spring
      let bounceY = 0;
      if (fx) {
        if (fx.bounceY > 0.05 || Math.abs(fx.bounceVy) > 0.05) {
          // Spring back toward 0
          const stiffness = 0.045;
          const damping = 0.76;
          fx.bounceVy = (fx.bounceVy - fx.bounceY * stiffness * dt) * damping;
          fx.bounceY += fx.bounceVy * (dt * 0.12);
          if (Math.abs(fx.bounceY) < 0.08 && Math.abs(fx.bounceVy) < 0.08) {
            fx.bounceY = 0;
            fx.bounceVy = 0;
          }
          bounceY = Math.max(-1.5, Math.min(4.5, fx.bounceY));
        }
      }

      ctx.save();
      ctx.translate(0, 1 + bounceY);

      // =========================================================
      // 1. Left Garbage Warning Gauge (14px wide)
      // =========================================================
      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(1, 0, gaugeWidth - 2, boardH, 5);
      ctx.fill();
      ctx.stroke();

      if (engine && engine.pendingGarbage.length > 0) {
        let drawnRows = 0;
        for (const batch of engine.pendingGarbage) {
          if (drawnRows >= VISIBLE_ROWS) break;
          const remMs = batch.readyAt - now;
          const isUrgent = remMs <= GARBAGE_URGENT_MS;
          const pulse = isUrgent ? 0.65 + 0.35 * Math.sin(now * 0.024) : 0.92;
          const barColor = isUrgent
            ? `rgba(239, 68, 68, ${pulse.toFixed(2)})`
            : 'rgba(250, 204, 21, 0.9)';

          const count = Math.min(VISIBLE_ROWS - drawnRows, batch.lines);
          for (let i = 0; i < count; i++) {
            const rowFromBottom = drawnRows + i;
            const segY = boardH - (rowFromBottom + 1) * cellSize + 2;
            const segH = Math.max(3, cellSize - 3);

            ctx.fillStyle = barColor;
            if (isUrgent) {
              ctx.shadowColor = '#ef4444';
              ctx.shadowBlur = 8;
            } else {
              ctx.shadowColor = '#facc15';
              ctx.shadowBlur = 4;
            }
            ctx.fillRect(2.5, segY, gaugeWidth - 5, segH);
            ctx.shadowBlur = 0;
          }
          drawnRows += count;
        }
      }

      // Segment tick lines on garbage gauge
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.5)';
      ctx.lineWidth = 1;
      for (let r = 1; r < VISIBLE_ROWS; r++) {
        const y = r * cellSize;
        ctx.beginPath();
        ctx.moveTo(1, y);
        ctx.lineTo(gaugeWidth - 1, y);
        ctx.stroke();
      }

      // =========================================================
      // 2. Main 10x20 Playfield Background & Grid
      // =========================================================
      const stackH = engine ? computeStackHeight(engine.grid) : 0;
      const inDanger = stackH >= 15 && !engine?.gameOver;
      const isHitFlash = fx && fx.hitFlashUntil > now;

      ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
      ctx.fillRect(boardX, 0, boardW, boardH);

      // Subtle danger red vignette when stackHeight >= 15
      if (inDanger || isHitFlash) {
        const dangerPulse = isHitFlash ? 0.28 : 0.08 + 0.07 * Math.sin(now * 0.01);
        const vig = ctx.createLinearGradient(boardX, 0, boardX, boardH);
        vig.addColorStop(0, `rgba(239, 68, 68, ${dangerPulse})`);
        vig.addColorStop(0.5, 'rgba(239, 68, 68, 0)');
        vig.addColorStop(1, `rgba(239, 68, 68, ${dangerPulse * 0.7})`);
        ctx.fillStyle = vig;
        ctx.fillRect(boardX, 0, boardW, boardH);
      }

      // Grid lines
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let c = 1; c < COLS; c++) {
        const x = boardX + c * cellSize;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, boardH);
      }
      for (let r = 1; r < VISIBLE_ROWS; r++) {
        const y = r * cellSize;
        ctx.moveTo(boardX, y);
        ctx.lineTo(boardX + boardW, y);
      }
      ctx.stroke();

      // =========================================================
      // 3. Hard Drop Vertical Light-Beam Afterimages
      // =========================================================
      if (fx && fx.beams.length > 0) {
        fx.beams = fx.beams.filter(b => now - b.createdAt < b.duration);
        for (const beam of fx.beams) {
          const progress = (now - beam.createdAt) / beam.duration;
          const alpha = Math.max(0, (1 - progress) * 0.42);
          const { r, g, b } = hexToRgb(beam.color);
          const x = boardX + beam.minCol * cellSize;
          const w = (beam.maxCol - beam.minCol + 1) * cellSize;
          const yTop = Math.max(0, (beam.fromRow - BUFFER_ROWS) * cellSize);
          const yBot = Math.min(boardH, (beam.toRow - BUFFER_ROWS + 1) * cellSize);
          if (yBot > yTop) {
            const bGrad = ctx.createLinearGradient(0, yTop, 0, yBot);
            bGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0)`);
            bGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, ${alpha})`);
            ctx.fillStyle = bGrad;
            ctx.fillRect(x, yTop, w, yBot - yTop);
          }
        }
      }

      // =========================================================
      // 4. Locked Grid Blocks (Visible Rows 2..21)
      // =========================================================
      if (engine) {
        for (let r = BUFFER_ROWS; r < BUFFER_ROWS + VISIBLE_ROWS; r++) {
          const vy = r - BUFFER_ROWS;
          for (let c = 0; c < COLS; c++) {
            const code = engine.grid[r][c];
            if (code !== 0) {
              drawNeonBlock(ctx, boardX + c * cellSize, vy * cellSize, cellSize, code, 1);
            }
          }
        }

        // =========================================================
        // 5. Ghost Piece & Active Piece
        // =========================================================
        if (engine.activePiece && !engine.gameOver && !engine.sprintCompleted) {
          const ap = engine.activePiece;
          const ghostY = getGhostY(engine.grid, ap);
          const ghostColor = BLOCK_COLORS[ap.type] || '#06b6d4';
          const { r, g, b } = hexToRgb(ghostColor);

          // Ghost Piece (rgba 0.25 border + soft inner tint)
          if (ghostY >= ap.y) {
            const ghostCells = getPieceCells(ap.type, ap.rotation, ap.x, ghostY);
            ctx.save();
            ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.09)`;
            ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.34)`;
            ctx.lineWidth = 1.6;
            for (const [gx, gy] of ghostCells) {
              const vy = gy - BUFFER_ROWS;
              if (vy >= 0 && vy < VISIBLE_ROWS) {
                const px = boardX + gx * cellSize + 1.5;
                const py = vy * cellSize + 1.5;
                const s = cellSize - 3;
                ctx.fillRect(px, py, s, s);
                ctx.strokeRect(px, py, s, s);
              }
            }
            ctx.restore();
          }

          // Active Piece (subtle lock delay pulse when grounded)
          const lockRatio = engine.lockTimer > 0 ? Math.min(1, engine.lockTimer / LOCK_DELAY_MS) : 0;
          const activeAlpha = lockRatio > 0 ? 1 - lockRatio * 0.28 : 1;
          const activeCells = getPieceCells(ap.type, ap.rotation, ap.x, ap.y);
          for (const [ax, ay] of activeCells) {
            const vy = ay - BUFFER_ROWS;
            if (vy >= 0 && vy < VISIBLE_ROWS) {
              drawNeonBlock(
                ctx,
                boardX + ax * cellSize,
                vy * cellSize,
                cellSize,
                ap.type,
                activeAlpha
              );
            }
          }
        }
      }

      // =========================================================
      // 6. Line-Clear White Flash (120ms) & Neon Micro-Particles
      // =========================================================
      if (fx) {
        if (fx.flashes.length > 0) {
          fx.flashes = fx.flashes.filter(f => now - f.createdAt < f.duration);
          for (const fl of fx.flashes) {
            const p = (now - fl.createdAt) / fl.duration;
            const alpha = Math.max(0, 0.92 * (1 - p));
            const vy = fl.row - BUFFER_ROWS;
            if (vy >= 0 && vy < VISIBLE_ROWS) {
              ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
              ctx.fillRect(boardX, vy * cellSize, boardW, cellSize);
            }
          }
        }

        if (fx.particles.length > 0) {
          const aliveParticles = [];
          for (const pt of fx.particles) {
            pt.x += pt.vx * (dt / 16.67);
            pt.y += pt.vy * (dt / 16.67);
            pt.vy += 0.16 * (dt / 16.67);
            pt.alpha -= pt.decay * (dt / 16.67);
            if (pt.alpha > 0.02) {
              aliveParticles.push(pt);
              ctx.save();
              ctx.globalAlpha = Math.max(0, pt.alpha);
              ctx.fillStyle = pt.color;
              ctx.shadowColor = pt.color;
              ctx.shadowBlur = 6;
              ctx.fillRect(
                boardX + pt.x * cellSize - pt.size / 2,
                pt.y * cellSize - pt.size / 2,
                pt.size,
                pt.size
              );
              ctx.restore();
            }
          }
          fx.particles = aliveParticles;
        }
      }

      // Outer Neon Frame around 10x20 Board
      ctx.strokeStyle = isHitFlash
        ? '#ef4444'
        : inDanger
          ? `rgba(239, 68, 68, ${(0.55 + 0.45 * Math.sin(now * 0.012)).toFixed(2)})`
          : 'rgba(6, 182, 212, 0.75)';
      ctx.lineWidth = isHitFlash || inDanger ? 2.2 : 1.8;
      ctx.strokeRect(boardX + 0.5, 0.5, boardW - 1, boardH - 1);

      ctx.restore();
      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => {
      if (animId) cancelAnimationFrame(animId);
    };
  }, [boardMetrics, engineRef, fxRef]);

  // Experimental touch swipe handler (disabled by default to ensure zero mis-taps)
  const handlePointerDown = e => {
    if (!swipeEnabled || !onSwipeAction) return;
    touchStartRef.current = { x: e.clientX, y: e.clientY, lastX: e.clientX, time: performance.now(), moved: false };
  };

  const handlePointerMove = e => {
    if (!swipeEnabled || !onSwipeAction || !touchStartRef.current) return;
    const dx = e.clientX - touchStartRef.current.lastX;
    const stepPx = Math.max(18, boardMetrics.cellSize * 0.9);
    if (Math.abs(dx) >= stepPx) {
      const steps = Math.trunc(dx / stepPx);
      touchStartRef.current.lastX += steps * stepPx;
      touchStartRef.current.moved = true;
      onSwipeAction(steps > 0 ? 'RIGHT' : 'LEFT', Math.abs(steps));
    }
  };

  const handlePointerUp = e => {
    if (!swipeEnabled || !onSwipeAction || !touchStartRef.current) return;
    const totalDy = e.clientY - touchStartRef.current.y;
    const totalDx = e.clientX - touchStartRef.current.x;
    const elapsed = performance.now() - touchStartRef.current.time;
    if (totalDy > 48 && Math.abs(totalDy) > Math.abs(totalDx) * 1.4 && elapsed < 320) {
      onSwipeAction('HARD_DROP');
    } else if (totalDy < -44 && Math.abs(totalDy) > Math.abs(totalDx) * 1.4 && elapsed < 320) {
      onSwipeAction('HOLD');
    } else if (!touchStartRef.current.moved && Math.abs(totalDx) < 12 && Math.abs(totalDy) < 12) {
      onSwipeAction('ROTATE_CW');
    }
    touchStartRef.current = null;
  };

  return (
    <div
      ref={containerRef}
      data-tetris-board={playerUsername || 'self'}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        userSelect: 'none',
        touchAction: 'none',
      }}
    >
      {/* Floating Incoming Garbage Source Alert */}
      {incomingAlert && (
        <div
          key={incomingAlert.id}
          style={{
            position: 'absolute',
            top: isMobile ? '4px' : '8px',
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(127, 29, 29, 0.92)',
            border: '1px solid #ef4444',
            color: '#fecaca',
            fontSize: isMobile ? '0.68rem' : '0.76rem',
            fontWeight: 800,
            padding: '3px 10px',
            borderRadius: '999px',
            boxShadow: '0 0 14px rgba(239, 68, 68, 0.55)',
            whiteSpace: 'nowrap',
            zIndex: 12,
            pointerEvents: 'none',
            animation: 'tetrisFloatPop 0.22s ease-out',
          }}
        >
          ⚠️ 來自 {incomingAlert.fromNickname} +{incomingAlert.lines}
        </div>
      )}

      <canvas
        ref={canvasRef}
        style={{
          display: 'block',
          filter: 'drop-shadow(0 0 18px rgba(6, 182, 212, 0.16))',
        }}
      />
    </div>
  );
}
