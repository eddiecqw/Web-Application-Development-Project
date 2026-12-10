// frontend_new/src/components/Game/TetrisMiniBoard.jsx
// Opponent Real-time 10x20 Thumbnail Canvas with Click-to-Lock Target Crosshair (#ec4899),
// Danger Red Pulse (>= 15 rows), BO3 Win Stars, KO Badges & Disconnect Grace Indicator

import React, { useEffect, useRef } from 'react';
import { COLS, VISIBLE_ROWS, BLOCK_COLORS } from '../../utils/tetrisEngine';

export default function TetrisMiniBoard({
  player,
  liveBoard,
  bestOf = 1,
  isTarget = false,
  isHitFlashing = false,
  canSelectTarget = false,
  variant = 'duel', // 'duel' | 'ffa' | 'mobile' | 'spectator'
  onSelectTarget,
}) {
  const canvasRef = useRef(null);

  const boardStr = liveBoard?.board || player?.board || '0'.repeat(200);
  const stackHeight =
    typeof liveBoard?.stackHeight === 'number'
      ? liveBoard.stackHeight
      : player?.stackHeight || 0;
  const linesCleared = liveBoard?.stats?.lines ?? player?.stats?.lines ?? 0;
  const attackSent = liveBoard?.stats?.attackSent ?? player?.stats?.attackSent ?? 0;
  const alive = player?.alive !== false;
  const isDanger = alive && stackHeight >= 15;
  const isOffline = Boolean(player?.disconnectedAt);

  const cellPx =
    variant === 'duel'
      ? 11
      : variant === 'spectator'
        ? 12
        : variant === 'ffa'
          ? 6
          : 3.4; // 'mobile'

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(COLS * cellPx);
    const h = Math.round(VISIBLE_ROWS * cellPx);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background
    ctx.fillStyle = 'rgba(15, 23, 42, 0.95)';
    ctx.fillRect(0, 0, w, h);

    // Subtle grid for larger thumbnails
    if (cellPx >= 6) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 0.5;
      for (let c = 1; c < COLS; c++) {
        ctx.beginPath();
        ctx.moveTo(c * cellPx, 0);
        ctx.lineTo(c * cellPx, h);
        ctx.stroke();
      }
      for (let r = 1; r < VISIBLE_ROWS; r++) {
        ctx.beginPath();
        ctx.moveTo(0, r * cellPx);
        ctx.lineTo(w, r * cellPx);
        ctx.stroke();
      }
    }

    // Draw 200 cells
    const pad = cellPx >= 6 ? 0.6 : 0.25;
    for (let i = 0; i < 200; i++) {
      const code = Number(boardStr[i]) || 0;
      if (code === 0) continue;
      const r = Math.floor(i / COLS);
      const c = i % COLS;
      ctx.fillStyle = BLOCK_COLORS[code] || '#64748b';
      ctx.fillRect(c * cellPx + pad, r * cellPx + pad, cellPx - pad * 2, cellPx - pad * 2);
    }

    if (!alive) {
      ctx.fillStyle = 'rgba(9, 13, 22, 0.68)';
      ctx.fillRect(0, 0, w, h);
    }
  }, [boardStr, cellPx, alive]);

  const winsNeeded = Math.ceil((bestOf || 1) / 2);
  const nickname = player?.nickname || player?.username?.split('@')[0] || '對手';

  const borderColor = isHitFlashing
    ? '#ef4444'
    : isTarget
      ? '#ec4899'
      : isDanger
        ? '#ef4444'
        : 'rgba(148, 163, 184, 0.25)';

  const boxShadow = isHitFlashing
    ? '0 0 18px rgba(239, 68, 68, 0.9)'
    : isTarget
      ? '0 0 14px rgba(236, 72, 153, 0.65), inset 0 0 8px rgba(236, 72, 153, 0.2)'
      : isDanger
        ? '0 0 14px rgba(239, 68, 68, 0.6)'
        : '0 4px 12px rgba(0, 0, 0, 0.35)';

  // Compact mobile top-bar opponent card (< 768px)
  if (variant === 'mobile') {
    return (
      <div
        data-tetris-board={player?.username}
        onClick={() => canSelectTarget && alive && onSelectTarget?.(player.username)}
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          gap: '5px',
          padding: '3px 6px',
          borderRadius: '10px',
          background: isHitFlashing ? 'rgba(127, 29, 29, 0.7)' : 'rgba(15, 23, 42, 0.86)',
          border: `1.5px solid ${borderColor}`,
          boxShadow,
          cursor: canSelectTarget && alive ? 'pointer' : 'default',
          animation: isDanger ? 'tetrisDangerPulse 0.9s infinite alternate' : 'none',
          opacity: alive ? 1 : 0.55,
          minWidth: 0,
        }}
      >
        <canvas ref={canvasRef} style={{ borderRadius: '3px', flexShrink: 0 }} />
        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, lineHeight: 1.15 }}>
          <span
            style={{
              fontSize: '0.66rem',
              fontWeight: 800,
              color: isTarget ? '#f9a8d4' : '#e2e8f0',
              maxWidth: '54px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {nickname}
          </span>
          {isTarget && (
            <span style={{ fontSize: '0.58rem', color: '#ec4899', fontWeight: 900 }}>🎯鎖定</span>
          )}
          {!alive && (
            <span style={{ fontSize: '0.58rem', color: '#94a3b8', fontWeight: 800 }}>💀KO</span>
          )}
          {alive && !isTarget && bestOf > 1 && (
            <span style={{ fontSize: '0.6rem', color: '#facc15' }}>
              {'★'.repeat(player?.wins || 0)}
              {'☆'.repeat(Math.max(0, winsNeeded - (player?.wins || 0)))}
            </span>
          )}
          {alive && (player?.koCount || 0) > 0 && (
            <span style={{ fontSize: '0.58rem', color: '#facc15', fontWeight: 800 }}>
              🏆{player.koCount}
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      data-tetris-board={player?.username}
      onClick={() => canSelectTarget && alive && onSelectTarget?.(player.username)}
      title={canSelectTarget && alive ? `點擊鎖定攻擊 ${nickname}` : nickname}
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: variant === 'ffa' ? 'row' : 'column',
        alignItems: 'center',
        gap: variant === 'ffa' ? '10px' : '6px',
        padding: variant === 'ffa' ? '7px 10px' : '10px 12px',
        borderRadius: '14px',
        background: isHitFlashing
          ? 'rgba(127, 29, 29, 0.65)'
          : 'linear-gradient(145deg, rgba(15, 23, 42, 0.92), rgba(9, 13, 22, 0.95))',
        border: `1.5px solid ${borderColor}`,
        boxShadow,
        cursor: canSelectTarget && alive ? 'pointer' : 'default',
        transition: 'border-color 0.15s, transform 0.12s',
        animation: isDanger ? 'tetrisDangerPulse 0.9s infinite alternate' : 'none',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      {/* TARGET Crosshair Pill */}
      {isTarget && alive && (
        <div
          style={{
            position: 'absolute',
            top: '-9px',
            right: '8px',
            background: 'linear-gradient(135deg, #ec4899 0%, #be185d 100%)',
            color: '#fff',
            fontSize: '0.62rem',
            fontWeight: 900,
            letterSpacing: '0.5px',
            padding: '1px 7px',
            borderRadius: '999px',
            boxShadow: '0 2px 8px rgba(236, 72, 153, 0.6)',
            zIndex: 4,
          }}
        >
          🎯 TARGET
        </div>
      )}

      {/* Header for duel / spectator */}
      {variant !== 'ffa' && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            width: '100%',
            gap: '6px',
          }}
        >
          <span
            style={{
              fontSize: '0.82rem',
              fontWeight: 800,
              color: '#f1f5f9',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {nickname}
          </span>
          {bestOf > 1 ? (
            <span style={{ fontSize: '0.82rem', color: '#facc15', letterSpacing: '2px' }}>
              {'★'.repeat(player?.wins || 0)}
              {'☆'.repeat(Math.max(0, winsNeeded - (player?.wins || 0)))}
            </span>
          ) : (player?.koCount || 0) > 0 ? (
            <span style={{ fontSize: '0.72rem', color: '#facc15', fontWeight: 800 }}>
              💀 {player.koCount} KO
            </span>
          ) : null}
        </div>
      )}

      {/* Mini Board Canvas */}
      <div style={{ position: 'relative', flexShrink: 0 }}>
        <canvas
          ref={canvasRef}
          style={{
            display: 'block',
            borderRadius: '5px',
            border: '1px solid rgba(148, 163, 184, 0.2)',
          }}
        />
        {!alive && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#f87171',
              fontWeight: 900,
              fontSize: variant === 'ffa' ? '0.72rem' : '0.95rem',
              textShadow: '0 2px 6px #000',
            }}
          >
            💀 KO
          </div>
        )}
        {isOffline && alive && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(15, 23, 42, 0.72)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#facc15',
              fontWeight: 800,
              fontSize: '0.68rem',
              textAlign: 'center',
              padding: '4px',
            }}
          >
            ⚠️ 重連中
          </div>
        )}
      </div>

      {/* Side or Footer Info */}
      {variant === 'ffa' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0, flex: 1, textAlign: 'left' }}>
          <div
            style={{
              fontSize: '0.78rem',
              fontWeight: 800,
              color: isTarget ? '#fbcfe8' : '#e2e8f0',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {nickname}
          </div>
          <div style={{ display: 'flex', gap: '8px', fontSize: '0.68rem', color: '#94a3b8' }}>
            <span>⚔️ {attackSent}</span>
            <span>🧱 {linesCleared}L</span>
          </div>
          {(player?.koCount || 0) > 0 && (
            <div style={{ fontSize: '0.68rem', color: '#facc15', fontWeight: 800 }}>
              🏆 {player.koCount} KO (+{Math.min(2, player.koCount)})
            </div>
          )}
          {isDanger && (
            <div style={{ fontSize: '0.64rem', color: '#f87171', fontWeight: 800 }}>🚨 瀕危!</div>
          )}
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            width: '100%',
            fontSize: '0.72rem',
            color: '#94a3b8',
          }}
        >
          <span>⚔️ 攻擊 {attackSent}</span>
          <span>🧱 消行 {linesCleared}</span>
        </div>
      )}
    </div>
  );
}
