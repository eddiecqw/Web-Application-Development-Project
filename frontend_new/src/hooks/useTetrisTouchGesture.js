// frontend_new/src/hooks/useTetrisTouchGesture.js
// Reusable Precision Single-Finger Touch Gesture Hook for Cyber Neon Tetris
// - Scales horizontal column step by `touchSensitivity` (0.5x ~ 1.8x)
// - Locks horizontal drift during downward strokes so hard-drop flicks never shift off-column
// - Supports controlled downward drag -> row-by-row SOFT_DROP, fast flick + immediate release -> HARD_DROP
// - Clean tap -> ROTATE_CW

import { useRef, useCallback } from 'react';

export default function useTetrisTouchGesture({
  enabled,
  cellSize = 25,
  touchSensitivity = 1.0,
  dropSensitivity = 1.0,
  onAction,
}) {
  const gestureRef = useRef(null);

  const onPointerDown = useCallback(
    e => {
      if (!enabled || !onAction) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      // Ignore secondary simultaneous fingers so single-finger play stays deterministic
      if (gestureRef.current && gestureRef.current.pointerId !== e.pointerId) return;

      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore capture failure
      }

      const now = performance.now();
      gestureRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        prevX: e.clientX,
        prevY: e.clientY,
        prevTime: now,
        lastStepX: e.clientX,
        lastStepY: e.clientY,
        flickStartX: e.clientX,
        flickStartY: e.clientY,
        flickStartTime: now,
        lastDownMoveTime: 0,
        startTime: now,
        maxDist: 0,
        movedHoriz: false,
        softDropped: false,
      };
    },
    [enabled, onAction]
  );

  const onPointerMove = useCallback(
    e => {
      if (!enabled || !onAction || !gestureRef.current) return;
      const g = gestureRef.current;
      if (g.pointerId !== e.pointerId) return;

      const now = performance.now();
      const x = e.clientX;
      const y = e.clientY;
      const segDx = x - g.prevX;
      const segDy = y - g.prevY;
      const absSegDx = Math.abs(segDx);
      const absSegDy = Math.abs(segDy);

      const distFromStart = Math.hypot(x - g.startX, y - g.startY);
      if (distFromStart > g.maxDist) g.maxDist = distFromStart;

      const safeHorizSens = Math.max(0.5, Math.min(1.8, Number(touchSensitivity) || 1.0));
      const safeDropSens = Math.max(0.5, Math.min(1.6, Number(dropSensitivity) || 1.0));
      const horizStepPx = Math.max(12, Math.min(54, Math.max(20, cellSize * 1.04) / safeHorizSens));
      const softStepPx = Math.max(14, Math.min(48, Math.max(20, cellSize * 0.96) / safeDropSens));

      // 1. Vertical downward stroke: lock horizontal accumulator to prevent last-ms column slip!
      if (segDy > 1.5 && absSegDy > absSegDx * 1.2) {
        g.lastStepX = x;
        g.lastDownMoveTime = now;

        const dyStep = y - g.lastStepY;
        if (dyStep >= softStepPx) {
          const downSteps = Math.min(4, Math.trunc(dyStep / softStepPx));
          g.lastStepY += downSteps * softStepPx;
          g.softDropped = true;
          onAction('SOFT_DROP', downSteps);
        }
      } else {
        // 2. Horizontal or upward adjustment: reset downward flick origin so align-then-flick works seamlessly
        if (absSegDx >= absSegDy * 0.85 || segDy < -1.5) {
          g.flickStartX = x;
          g.flickStartY = y;
          g.flickStartTime = now;
          g.lastStepY = y;
        }

        const dxStep = x - g.lastStepX;
        if (Math.abs(dxStep) >= horizStepPx) {
          const steps = Math.trunc(dxStep / horizStepPx);
          g.lastStepX += steps * horizStepPx;
          g.movedHoriz = true;
          onAction(steps > 0 ? 'RIGHT' : 'LEFT', Math.abs(steps));
        }
      }

      g.prevX = x;
      g.prevY = y;
      g.prevTime = now;
    },
    [enabled, onAction, cellSize, touchSensitivity, dropSensitivity]
  );

  const onPointerUp = useCallback(
    e => {
      if (!enabled || !onAction || !gestureRef.current) return;
      const g = gestureRef.current;
      if (g.pointerId !== e.pointerId) return;
      gestureRef.current = null;

      const now = performance.now();
      const x = e.clientX;
      const y = e.clientY;
      const safeDropSens = Math.max(0.5, Math.min(1.6, Number(dropSensitivity) || 1.0));

      const flickDy = y - g.flickStartY;
      const flickDx = Math.abs(x - g.flickStartX);
      const flickDt = Math.max(1, now - g.flickStartTime);
      const flickVel = flickDy / flickDt; // px per ms
      const timeSinceDownMove = g.lastDownMoveTime > 0 ? now - g.lastDownMoveTime : 999;

      const minFlickDist = Math.max(32, 54 / safeDropSens);
      const minFlickVel = 0.42 / safeDropSens;

      // Fast downward flick released without pausing at the bottom => Hard Drop
      if (
        flickDy >= minFlickDist &&
        flickDt <= 260 &&
        flickVel >= minFlickVel &&
        timeSinceDownMove <= 95 &&
        flickDy > flickDx * 1.35
      ) {
        onAction('HARD_DROP');
        return;
      }

      // Clean short tap without horizontal/vertical movement => Clockwise Rotate
      const totalElapsed = now - g.startTime;
      if (!g.movedHoriz && !g.softDropped && g.maxDist < 16 && totalElapsed < 280) {
        onAction('ROTATE_CW');
      }
    },
    [enabled, onAction, dropSensitivity]
  );

  const onPointerCancel = useCallback(e => {
    if (gestureRef.current && gestureRef.current.pointerId === e.pointerId) {
      gestureRef.current = null;
    }
  }, []);

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel };
}
