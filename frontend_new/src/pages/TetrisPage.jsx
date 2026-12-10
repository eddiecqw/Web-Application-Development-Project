// frontend_new/src/pages/TetrisPage.jsx
// Cyber Neon Tetris Main Page: Lobby / Waiting Room / 40L Sprint / 1v1 Duel & 4P FFA /
// PC 3-Column Esports Layout (>=768px) & Mobile 16%/54%/30% One-Handed Gamepad (<768px) / Results

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import useTetrisSocket from '../hooks/useTetrisSocket';
import useTetrisTouchGesture from '../hooks/useTetrisTouchGesture';
import TetrisLobby from '../components/Game/TetrisLobby';
import TetrisCanvas, { PieceMiniCanvas } from '../components/Game/TetrisCanvas';
import TetrisMiniBoard from '../components/Game/TetrisMiniBoard';
import TetrisRulebookModal from '../components/Game/TetrisRulebookModal';
import {
  TetrisEngine,
  BLOCK_COLORS,
  COLS,
  BUFFER_ROWS,
  serializeVisibleBoard,
  computeStackHeight,
  getTetrisApiBaseUrl,
  formatSprintTime,
} from '../utils/tetrisEngine';
import tetrisAudio from '../utils/tetrisAudio';

const CLEAR_LABELS = {
  SINGLE: { text: 'SINGLE', color: '#94a3b8' },
  DOUBLE: { text: 'DOUBLE!', color: '#38bdf8' },
  TRIPLE: { text: 'TRIPLE!!', color: '#a855f7' },
  TETRIS: { text: '⚡ TETRIS! ⚡', color: '#06b6d4' },
  TSPIN_ZERO: { text: 'T-SPIN', color: '#e879f9' },
  TSPIN_SINGLE: { text: '🌀 T-SPIN SINGLE!', color: '#d946ef' },
  TSPIN_DOUBLE: { text: '🔥 T-SPIN DOUBLE!!', color: '#ec4899' },
  TSPIN_TRIPLE: { text: '💥 T-SPIN TRIPLE!!!', color: '#facc15' },
};

const TARGET_MODES = [
  { key: 'random', short: '隨機', label: '1: 🎲 隨機', keyNum: '1' },
  { key: 'leader', short: '領先', label: '2: 👑 領先者', keyNum: '2' },
  { key: 'danger', short: '瀕危', label: '3: 🚨 瀕危', keyNum: '3' },
  { key: 'attacker', short: '反擊', label: '4: ⚡ 反擊', keyNum: '4' },
];

const DEFAULT_CONTROLS = {
  das: 130,
  arr: 30,
  controlMode: 'buttons', // 'buttons' | 'touch' (strictly mutually exclusive)
  buttonAlign: 'center', // 'left' | 'center' | 'right'
  touchSensitivity: 1.0, // 0.5 ~ 1.8
  dropSensitivity: 1.0, // 0.5 ~ 1.6
};

function loadControlPrefs() {
  try {
    const raw = localStorage.getItem('tetris_controls_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      const rawArr = Number(parsed.arr);
      const rawHoriz = Number(parsed.touchSensitivity);
      const rawDrop = Number(parsed.dropSensitivity);
      const mode =
        parsed.controlMode === 'touch' || (parsed.controlMode === undefined && parsed.swipeEnabled)
          ? 'touch'
          : 'buttons';
      const align = ['left', 'center', 'right'].includes(parsed.buttonAlign)
        ? parsed.buttonAlign
        : 'center';

      return {
        das: Math.max(50, Math.min(250, Number(parsed.das) || 130)),
        arr: Math.max(0, Math.min(80, Number.isFinite(rawArr) ? rawArr : 30)),
        controlMode: mode,
        buttonAlign: align,
        touchSensitivity: Math.max(
          0.5,
          Math.min(1.8, Number.isFinite(rawHoriz) ? Math.round(rawHoriz * 10) / 10 : 1.0)
        ),
        dropSensitivity: Math.max(
          0.5,
          Math.min(1.6, Number.isFinite(rawDrop) ? Math.round(rawDrop * 10) / 10 : 1.0)
        ),
      };
    }
  } catch {
    // Ignore storage read error
  }
  return { ...DEFAULT_CONTROLS };
}

export default function TetrisPage({ user }) {
  const navigate = useNavigate();
  const location = useLocation();
  const username = user?.email || 'Guest_0000';

  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = e => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Audio & Controls Settings
  const [muted, setMuted] = useState(() => tetrisAudio.isMuted());
  const [bgmMuted, setBgmMuted] = useState(() => tetrisAudio.isBgmMuted());
  const [sfxMuted, setSfxMuted] = useState(() => tetrisAudio.isSfxMuted());
  const [bgmVolume, setBgmVolume] = useState(() => tetrisAudio.getBgmVolume());
  const [controls, setControls] = useState(loadControlPrefs);
  const controlsRef = useRef(controls);
  const [showSettings, setShowSettings] = useState(false);
  const [showRulebook, setShowRulebook] = useState(false);
  const [mobileCellSize, setMobileCellSize] = useState(24);

  // Dual-Track BGM Hysteresis State Refs
  const bgmTrackRef = useRef('main');
  const marginActiveRef = useRef(false);

  // Hysteresis BGM Evaluator:
  // -> 'intense' when Margin Time OR 40L last 10 lines OR stackHeight >= 15
  // -> back to 'main' ONLY when !Margin Time AND !40L last 10 lines AND stackHeight <= 11
  const evaluateActiveBgm = useCallback(
    ({ stackHeight = 0, isMarginTime = false, isSprintFinal10 = false }) => {
      const shouldEnterIntense = isMarginTime || isSprintFinal10 || stackHeight >= 15;
      const shouldReturnMain = !isMarginTime && !isSprintFinal10 && stackHeight <= 11;

      if (bgmTrackRef.current !== 'intense' && shouldEnterIntense) {
        bgmTrackRef.current = 'intense';
        tetrisAudio.switchBgm('intense', { mode: 'battle' });
      } else if (bgmTrackRef.current === 'intense' && shouldReturnMain) {
        bgmTrackRef.current = 'main';
        tetrisAudio.switchBgm('main', { mode: 'battle' });
      }
    },
    []
  );

  useEffect(() => {
    controlsRef.current = controls;
    try {
      localStorage.setItem('tetris_controls_v1', JSON.stringify(controls));
    } catch {
      // Ignore storage error
    }
  }, [controls]);

  // Single-Player 40L Sprint State
  const [sprintActive, setSprintActive] = useState(false);
  const [sprintLevel, setSprintLevel] = useState(5);
  const [sprintElapsedMs, setSprintElapsedMs] = useState(0);
  const [sprintResult, setSprintResult] = useState(null);

  // Active Game Engine & Visual FX Refs (decoupled from React 60fps loop)
  const engineRef = useRef(new TetrisEngine({ seed: Date.now(), startLevel: 5 }));
  const fxRef = useRef({
    beams: [],
    flashes: [],
    particles: [],
    bounceY: 0,
    bounceVy: 0,
    hitFlashUntil: 0,
  });

  // Live Play State Refs
  const isPlayingRef = useRef(false);
  const modeTypeRef = useRef('idle'); // 'idle' | 'sprint' | 'multiplayer'
  const inputRef = useRef({
    leftHeld: false,
    rightHeld: false,
    activeDir: 0,
    dasTimer: 0,
    arrTimer: 0,
    softDrop: false,
  });

  // Low-frequency React HUD Snapshot (updated only on lock / hold / countdown / incoming garbage)
  const [hud, setHud] = useState({
    holdPiece: null,
    holdUsed: false,
    nextPieces: [1, 2, 3, 4],
    lines: 0,
    attackSent: 0,
    combo: 0,
    b2b: 0,
    piecesPlaced: 0,
    pendingGarbage: 0,
  });

  const [countdownText, setCountdownText] = useState(null);
  const [callout, setCallout] = useState(null);
  const [incomingAlert, setIncomingAlert] = useState(null);
  const [toast, setToast] = useState(null);
  const [marginBanner, setMarginBanner] = useState(null);
  const [inviteCooldown, setInviteCooldown] = useState(0);
  const [eliminatedSpectating, setEliminatedSpectating] = useState(false);
  const [lastAttackerName, setLastAttackerName] = useState(null);
  const [flyingLasers, setFlyingLasers] = useState([]);
  const [hitFlashingUsers, setHitFlashingUsers] = useState({});
  const [copiedId, setCopiedId] = useState(false);

  const countdownTimersRef = useRef([]);
  const calloutTimerRef = useRef(null);
  const alertTimerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const sprintCountdownActiveRef = useRef(false);

  const showToast = useCallback((msg, duration = 2800) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), duration);
  }, []);

  const showCallout = useCallback((primary, secondary = '', color = '#06b6d4') => {
    setCallout({ id: Date.now() + Math.random(), primary, secondary, color });
    if (calloutTimerRef.current) clearTimeout(calloutTimerRef.current);
    calloutTimerRef.current = setTimeout(() => setCallout(null), 1150);
  }, []);

  const syncHudFromEngine = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) return;
    setHud({
      holdPiece: eng.holdPiece,
      holdUsed: eng.holdUsed,
      nextPieces: eng.getNextPreview(4),
      lines: eng.stats.lines,
      attackSent: eng.stats.attackSent,
      combo: Math.max(0, eng.combo),
      b2b: eng.b2b,
      piecesPlaced: eng.stats.piecesPlaced,
      pendingGarbage: eng.getTotalPendingGarbage(),
    });
  }, []);

  const clearCountdownTimers = useCallback(() => {
    countdownTimersRef.current.forEach(t => clearTimeout(t));
    countdownTimersRef.current = [];
  }, []);

  // Spawn SVG Laser Beam flying from attacker board to target board
  const triggerAttackLaser = useCallback((fromUser, toUser, lines) => {
    if (typeof document === 'undefined') return;
    const fromEl = document.querySelector(`[data-tetris-board="${CSS.escape(fromUser)}"]`);
    const toEl = document.querySelector(`[data-tetris-board="${CSS.escape(toUser)}"]`);
    if (!fromEl || !toEl) return;

    const r1 = fromEl.getBoundingClientRect();
    const r2 = toEl.getBoundingClientRect();
    if (r1.width === 0 || r2.width === 0) return;

    const x1 = r1.left + r1.width / 2;
    const y1 = r1.top + r1.height / 2;
    const x2 = r2.left + r2.width / 2;
    const y2 = r2.top + r2.height / 2;
    const cx = (x1 + x2) / 2 + (y1 - y2) * 0.22;
    const cy = Math.min(y1, y2) - 45;

    const laserId = `${Date.now()}-${Math.random()}`;
    const color = lines >= 4 ? '#facc15' : '#ec4899';

    setFlyingLasers(prev => [...prev, { id: laserId, x1, y1, cx, cy, x2, y2, color, lines }]);

    setTimeout(() => {
      setFlyingLasers(prev => prev.filter(l => l.id !== laserId));
      setHitFlashingUsers(prev => ({ ...prev, [toUser]: true }));
      setTimeout(() => {
        setHitFlashingUsers(prev => {
          const next = { ...prev };
          delete next[toUser];
          return next;
        });
      }, 260);
    }, 380);
  }, []);

  const resetInputState = useCallback(() => {
    inputRef.current = {
      leftHeld: false,
      rightHeld: false,
      activeDir: 0,
      dasTimer: 0,
      arrTimer: 0,
      softDrop: false,
    };
  }, []);

  const baseWsUrl = import.meta.env.VITE_WS_URL || 'ws://localhost:53840/ws';
  const wsUrl = `${baseWsUrl}?username=${encodeURIComponent(username)}`;

  const syncStateRef = useRef(null);

  const {
    isConnected,
    roomId,
    roomData,
    opponentBoards,
    roundResult,
    createRoom,
    joinRoom,
    leaveRoom,
    toggleReady,
    toggleQueue,
    inviteWorld,
    startGame,
    syncState,
    sendAttack,
    setTarget,
    reportTopOut,
    requestRematch,
    setSprintStatus,
  } = useTetrisSocket(wsUrl, {
    TETRIS_COUNTDOWN: data => {
      clearCountdownTimers();
      isPlayingRef.current = false;
      modeTypeRef.current = 'multiplayer';
      marginActiveRef.current = false;
      bgmTrackRef.current = 'main';
      setEliminatedSpectating(false);
      setMarginBanner(null);
      setIncomingAlert(null);
      resetInputState();
      tetrisAudio.playBgm('main', { mode: 'ambient', fadeMs: 350 });

      const seed = data.seed || Date.now();
      const level = data.startLevel || 5;
      engineRef.current.reset({ seed, startLevel: level, sprintTargetLines: 0 });
      fxRef.current = { beams: [], flashes: [], particles: [], bounceY: 0, bounceVy: 0, hitFlashUntil: 0 };
      syncHudFromEngine();

      setCountdownText('3');
      tetrisAudio.playCountdown(false);
      const t1 = setTimeout(() => {
        setCountdownText('2');
        tetrisAudio.playCountdown(false);
      }, 1000);
      const t2 = setTimeout(() => {
        setCountdownText('1');
        tetrisAudio.playCountdown(false);
      }, 2000);
      const t3 = setTimeout(() => {
        setCountdownText('GO!');
        tetrisAudio.playCountdown(true);
      }, 2900);
      countdownTimersRef.current = [t1, t2, t3];
    },

    TETRIS_GAME_START: data => {
      clearCountdownTimers();
      setCountdownText(null);
      if (engineRef.current.seed !== (data.seed >>> 0)) {
        engineRef.current.reset({
          seed: data.seed,
          startLevel: data.startLevel || 5,
          sprintTargetLines: 0,
        });
      }
      engineRef.current.startedAt = performance.now();
      isPlayingRef.current = true;
      modeTypeRef.current = 'multiplayer';
      bgmTrackRef.current = 'main';
      tetrisAudio.playBgm('main', { mode: 'battle', fadeMs: 500 });
      syncHudFromEngine();
    },

    TETRIS_RECEIVE_GARBAGE: data => {
      triggerAttackLaser(data.from, data.to, data.lines);
      if (data.to === username && isPlayingRef.current) {
        engineRef.current.enqueueGarbage(
          {
            batchId: data.batchId,
            lines: data.lines,
            from: data.from,
          },
          performance.now()
        );
        setLastAttackerName(data.from);
        fxRef.current.hitFlashUntil = performance.now() + 260;
        tetrisAudio.playGarbageWarn(data.lines >= 4);
        syncHudFromEngine();

        setIncomingAlert({
          id: Date.now() + Math.random(),
          fromNickname: data.fromNickname || data.from?.split('@')[0] || '對手',
          lines: data.lines,
        });
        if (alertTimerRef.current) clearTimeout(alertTimerRef.current);
        alertTimerRef.current = setTimeout(() => setIncomingAlert(null), 1800);
      }
    },

    TETRIS_PLAYER_KO: data => {
      tetrisAudio.playKO();
      if (data.killer === username) {
        showCallout(`💀 KO ${data.victimNickname}!`, `火力加成 +${Math.min(2, data.killerKoCount)}`, '#facc15');
      } else if (data.victim !== username) {
        showToast(
          data.killerNickname
            ? `💥 ${data.killerNickname} 擊殺了 ${data.victimNickname}！（剩餘 ${data.aliveCount} 人）`
            : `💀 ${data.victimNickname} 觸頂淘汰！（剩餘 ${data.aliveCount} 人）`
        );
      }
    },

    TETRIS_MARGIN_TIME: data => {
      marginActiveRef.current = true;
      tetrisAudio.playGarbageWarn(true);
      if (data.type === 'overload') {
        setMarginBanner('🔥 OVERLOAD 超載時間！所有攻擊強制 +2 行！');
        showCallout('🔥 OVERLOAD +2!', '120s 絕殺超載啟動', '#ef4444');
      } else if (data.type === 'bedrock') {
        setMarginBanner(`⚠️ 絕殺縮圈！底部升起不可消除基岩 (${data.totalBedrock || 1} 層)`);
        if (isPlayingRef.current) {
          const res = engineRef.current.addBedrockRows(data.lines || 1);
          syncHudFromEngine();
          syncStateRef.current?.({
            board: serializeVisibleBoard(engineRef.current.grid),
            stackHeight: computeStackHeight(engineRef.current.grid),
            stats: engineRef.current.stats,
          });
          if (res.topOut) {
            isPlayingRef.current = false;
            reportTopOut(engineRef.current.stats);
          }
        }
      }
      if (isPlayingRef.current) {
        evaluateActiveBgm({
          stackHeight: computeStackHeight(engineRef.current.grid),
          isMarginTime: true,
          isSprintFinal10: false,
        });
      }
    },

    TETRIS_ROUND_RESULT: data => {
      clearCountdownTimers();
      setCountdownText(null);
      isPlayingRef.current = false;
      marginActiveRef.current = false;
      resetInputState();
      tetrisAudio.stopBgm({ fadeMs: 320 });
      const won = data.winner === username;
      tetrisAudio.playResult(won);
    },

    TETRIS_PLAYER_DISCONNECTED: data => {
      showToast(`⚠️ ${data.nickname} 連線中斷，等待 15 秒重連寬限...`);
    },

    TETRIS_PLAYER_RECONNECTED: data => {
      showToast(`🟢 ${data.nickname} 已重新連線回到戰場！`);
    },

    TETRIS_INVITE_OK: data => {
      setInviteCooldown(data.cooldownSec || 10);
      showToast('📢 已向世界大廳發送一鍵加入約戰廣播！');
    },

    TETRIS_ERROR: data => {
      if (data.message) {
        showToast(`⚠️ ${data.message}`, 3200);
      }
    },
  });

  useEffect(() => {
    syncStateRef.current = syncState;
  }, [syncState]);

  // Auto-Join Room from ChatRoom System Broadcast "🚀 一鍵加入"
  useEffect(() => {
    if (location.state?.autoJoinRoomId && !roomId) {
      const targetId = location.state.autoJoinRoomId;
      setSprintActive(false);
      joinRoom(targetId);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, roomId, joinRoom, navigate, location.pathname]);

  // Invite World 10s Cooldown ticker
  useEffect(() => {
    if (inviteCooldown <= 0) return;
    const t = setInterval(() => {
      setInviteCooldown(c => (c > 1 ? c - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [inviteCooldown]);

  // Submit 40L Sprint Result to Backend Monthly Leaderboard
  const finishSprintChallenge = useCallback(async () => {
    isPlayingRef.current = false;
    resetInputState();
    setSprintStatus(false);
    tetrisAudio.stopBgm({ fadeMs: 320 });

    const eng = engineRef.current;
    const timeMs = Math.max(1, Math.round((eng.finishedAt || performance.now()) - eng.startedAt));
    const elapsedMin = Math.max(1 / 60, timeMs / 60000);
    const linesCleared = eng.stats.lines;
    const piecesPlaced = eng.stats.piecesPlaced;
    const lpm = Math.round((linesCleared / elapsedMin) * 10) / 10;
    const apm = Math.round((eng.stats.attackSent / elapsedMin) * 10) / 10;
    const maxCombo = eng.stats.maxCombo;

    setSprintElapsedMs(timeMs);
    tetrisAudio.playResult(true);

    const baseSummary = {
      completed: true,
      timeMs,
      linesCleared,
      piecesPlaced,
      lpm,
      apm,
      maxCombo,
      submitting: true,
      apiResult: null,
    };
    setSprintResult(baseSummary);

    try {
      const res = await fetch(`${getTetrisApiBaseUrl()}/api/tetris/leaderboard`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          timeMs,
          piecesPlaced,
          linesCleared,
          apm,
          lpm,
          maxCombo,
        }),
      });
      const apiData = await res.json();
      setSprintResult(prev => (prev ? { ...prev, submitting: false, apiResult: apiData } : null));
    } catch {
      setSprintResult(prev =>
        prev ? { ...prev, submitting: false, apiResult: { success: false } } : null
      );
    }
  }, [username, resetInputState, setSprintStatus]);

  // Unified Piece Lock Handler (FX + Audio + Network Sync + TopOut / Sprint Complete)
  const handlePieceLocked = useCallback(
    lockEvent => {
      if (!lockEvent) return;
      const eng = engineRef.current;
      const fx = fxRef.current;
      const now = performance.now();

      // 1. Hard Drop Elastic 3px Bounce & Vertical Neon Beam Afterimage
      if (lockEvent.hardDrop) {
        tetrisAudio.playHardDrop();
        fx.bounceY = 3.2;
        fx.bounceVy = 0.35;
        if (lockEvent.hardDrop.dropDistance > 1 && lockEvent.lockedCells?.length) {
          let minCol = COLS;
          let maxCol = 0;
          lockEvent.lockedCells.forEach(([cx]) => {
            if (cx < minCol) minCol = cx;
            if (cx > maxCol) maxCol = cx;
          });
          fx.beams.push({
            minCol,
            maxCol,
            fromRow: Math.max(BUFFER_ROWS, lockEvent.hardDrop.fromY),
            toRow: Math.max(BUFFER_ROWS, lockEvent.hardDrop.toY + 2),
            color: BLOCK_COLORS[lockEvent.pieceType] || '#06b6d4',
            createdAt: now,
            duration: 190,
          });
        }
      } else {
        tetrisAudio.playLock();
      }

      // 2. Line Clear White Flash, Neon Particles & Callouts
      if (lockEvent.linesCleared > 0) {
        tetrisAudio.playClear({
          lines: lockEvent.linesCleared,
          combo: lockEvent.combo,
          isTSpin: lockEvent.isTSpin,
          isB2B: lockEvent.isB2B,
          isPerfectClear: lockEvent.isPerfectClear,
        });

        const flashColor = BLOCK_COLORS[lockEvent.pieceType] || '#06b6d4';
        lockEvent.clearedRows.forEach(rowIdx => {
          fx.flashes.push({ row: rowIdx, createdAt: now, duration: 125 });
          const vy = rowIdx - BUFFER_ROWS;
          if (vy >= 0) {
            for (let i = 0; i < 9; i++) {
              fx.particles.push({
                x: Math.random() * COLS,
                y: vy + 0.5,
                vx: (Math.random() - 0.5) * 0.38,
                vy: -0.12 - Math.random() * 0.28,
                size: 4 + Math.random() * 4,
                color: i % 2 === 0 ? flashColor : '#f8fafc',
                alpha: 1,
                decay: 0.026 + Math.random() * 0.018,
              });
            }
          }
        });

        const labelInfo = CLEAR_LABELS[lockEvent.clearType] || { text: 'CLEAR!', color: '#06b6d4' };
        const subParts = [];
        if (lockEvent.isPerfectClear) subParts.push('🌟 PERFECT CLEAR +10');
        if (lockEvent.isB2B) subParts.push('🔥 B2B +1');
        if (lockEvent.combo >= 1) subParts.push(`${lockEvent.combo} COMBO`);
        if (lockEvent.offsetLines > 0) subParts.push(`🛡️ OFFSET +${lockEvent.offsetLines}`);
        showCallout(
          lockEvent.isPerfectClear ? '🌟 PERFECT CLEAR!' : labelInfo.text,
          subParts.join(' · '),
          lockEvent.isPerfectClear ? '#facc15' : labelInfo.color
        );
      } else if (lockEvent.clearType === 'TSPIN_ZERO') {
        showCallout('🌀 T-SPIN', '', '#e879f9');
      }

      if (lockEvent.offsetLines > 0) {
        tetrisAudio.playOffset();
        if (lockEvent.linesCleared === 0) {
          showCallout(`🛡️ OFFSET +${lockEvent.offsetLines}!`, '垃圾行成功抵銷', '#38bdf8');
        }
      }

      if (lockEvent.risenGarbage > 0) {
        tetrisAudio.playGarbageRise();
      }

      syncHudFromEngine();

      // 3. Mode-Specific Post-Lock Actions & Hysteresis BGM Evaluation
      const currentStackHeight = computeStackHeight(eng.grid);

      if (modeTypeRef.current === 'multiplayer') {
        syncState({
          board: serializeVisibleBoard(eng.grid),
          stackHeight: currentStackHeight,
          stats: eng.stats,
        });

        if (lockEvent.netAttack > 0) {
          tetrisAudio.playAttackSend(lockEvent.netAttack);
          sendAttack({
            lines: lockEvent.netAttack,
            clearType: lockEvent.clearType,
            combo: lockEvent.combo,
            b2b: lockEvent.isB2B,
          });
        }

        if (lockEvent.topOut) {
          isPlayingRef.current = false;
          resetInputState();
          tetrisAudio.playResult(false);
          reportTopOut(eng.stats);
          // Smooth 0.5s transition to live Spectator Mode in FFA
          setTimeout(() => {
            setEliminatedSpectating(true);
          }, 500);
        } else {
          evaluateActiveBgm({
            stackHeight: currentStackHeight,
            isMarginTime: marginActiveRef.current,
            isSprintFinal10: false,
          });
        }
      } else if (modeTypeRef.current === 'sprint') {
        if (lockEvent.sprintCompleted) {
          finishSprintChallenge();
        } else if (lockEvent.topOut) {
          isPlayingRef.current = false;
          resetInputState();
          setSprintStatus(false);
          tetrisAudio.stopBgm({ fadeMs: 320 });
          tetrisAudio.playResult(false);
          setSprintResult({
            completed: false,
            timeMs: Math.round(now - eng.startedAt),
            linesCleared: eng.stats.lines,
            piecesPlaced: eng.stats.piecesPlaced,
            lpm: 0,
            apm: 0,
            maxCombo: eng.stats.maxCombo,
          });
        } else {
          const remainingLines = Math.max(0, 40 - eng.stats.lines);
          evaluateActiveBgm({
            stackHeight: currentStackHeight,
            isMarginTime: false,
            isSprintFinal10: remainingLines <= 10,
          });
        }
      }
    },
    [
      syncHudFromEngine,
      showCallout,
      syncState,
      sendAttack,
      reportTopOut,
      resetInputState,
      finishSprintChallenge,
      setSprintStatus,
      evaluateActiveBgm,
    ]
  );

  // Start Single-Player 40L Sprint
  const startSprintGame = useCallback(
    (level = sprintLevel) => {
      clearCountdownTimers();
      setSprintLevel(level);
      setSprintActive(true);
      setSprintResult(null);
      setSprintElapsedMs(0);
      setCallout(null);
      isPlayingRef.current = false;
      modeTypeRef.current = 'sprint';
      sprintCountdownActiveRef.current = true;
      bgmTrackRef.current = 'main';
      resetInputState();
      setSprintStatus(true);
      tetrisAudio.unlockAudio();
      tetrisAudio.playBgm('main', { mode: 'ambient', fadeMs: 300, reset: true });

      engineRef.current.reset({
        seed: (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0,
        startLevel: level,
        sprintTargetLines: 40,
      });
      fxRef.current = { beams: [], flashes: [], particles: [], bounceY: 0, bounceVy: 0, hitFlashUntil: 0 };
      syncHudFromEngine();

      setCountdownText('3');
      tetrisAudio.playCountdown(false);
      const t1 = setTimeout(() => {
        setCountdownText('2');
        tetrisAudio.playCountdown(false);
      }, 800);
      const t2 = setTimeout(() => {
        setCountdownText('1');
        tetrisAudio.playCountdown(false);
      }, 1600);
      const t3 = setTimeout(() => {
        setCountdownText('GO!');
        tetrisAudio.playCountdown(true);
        sprintCountdownActiveRef.current = false;
        engineRef.current.startedAt = performance.now();
        isPlayingRef.current = true;
        bgmTrackRef.current = 'main';
        tetrisAudio.playBgm('main', { mode: 'battle', fadeMs: 500 });
      }, 2400);
      const t4 = setTimeout(() => {
        setCountdownText(null);
      }, 2850);
      countdownTimersRef.current = [t1, t2, t3, t4];
    },
    [sprintLevel, clearCountdownTimers, resetInputState, setSprintStatus, syncHudFromEngine]
  );

  const exitSprintToLobby = useCallback(() => {
    clearCountdownTimers();
    isPlayingRef.current = false;
    sprintCountdownActiveRef.current = false;
    modeTypeRef.current = 'idle';
    resetInputState();
    tetrisAudio.stopBgm({ immediate: true });
    setSprintStatus(false);
    setSprintActive(false);
    setSprintResult(null);
    setCountdownText(null);
  }, [clearCountdownTimers, resetInputState, setSprintStatus]);

  const handleLeaveRoom = useCallback(() => {
    clearCountdownTimers();
    isPlayingRef.current = false;
    modeTypeRef.current = 'idle';
    marginActiveRef.current = false;
    resetInputState();
    tetrisAudio.stopBgm({ immediate: true });
    leaveRoom();
  }, [clearCountdownTimers, resetInputState, leaveRoom]);

  const handleBackToChat = useCallback(() => {
    clearCountdownTimers();
    isPlayingRef.current = false;
    tetrisAudio.stopBgm({ immediate: true });
    navigate('/');
  }, [clearCountdownTimers, navigate]);

  // 60fps Master Game Physics + DAS/ARR Loop
  useEffect(() => {
    let rafId = null;
    let prevTime = performance.now();
    let timerUiAccum = 0;

    const stepFrame = now => {
      const dt = Math.min(80, Math.max(0, now - prevTime));
      prevTime = now;

      if (isPlayingRef.current) {
        const eng = engineRef.current;
        const inp = inputRef.current;
        const { das, arr } = controlsRef.current;

        // Horizontal DAS / ARR repeat processing
        if (inp.activeDir !== 0) {
          inp.dasTimer += dt;
          if (inp.dasTimer >= das) {
            if (arr === 0) {
              let moved = false;
              while (eng.moveHorizontal(inp.activeDir)) {
                moved = true;
              }
              if (moved) tetrisAudio.playMove();
            } else {
              inp.arrTimer += dt;
              while (inp.arrTimer >= arr) {
                inp.arrTimer -= arr;
                if (eng.moveHorizontal(inp.activeDir)) {
                  tetrisAudio.playMove();
                } else {
                  break;
                }
              }
            }
          }
        }

        // Advance gravity & lock delay
        const tickRes = eng.tick(dt, { softDropping: inp.softDrop, nowMs: now });
        if (tickRes?.movedDown && tickRes.softDropping) {
          tetrisAudio.playSoftDrop();
        } else if (tickRes?.locked) {
          handlePieceLocked(tickRes);
        }

        // Update 40L Sprint live timer display (~20fps throttle to keep React light)
        if (modeTypeRef.current === 'sprint' && !eng.sprintCompleted && !eng.gameOver) {
          timerUiAccum += dt;
          if (timerUiAccum >= 45) {
            timerUiAccum = 0;
            setSprintElapsedMs(Math.max(0, Math.round(now - eng.startedAt)));
          }
        }
      }

      rafId = requestAnimationFrame(stepFrame);
    };

    rafId = requestAnimationFrame(stepFrame);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [handlePieceLocked]);

  // Direct Player Actions (shared by PC Keyboard & Mobile Virtual Gamepad)
  const pressDirection = useCallback(dir => {
    tetrisAudio.unlockAudio();
    const inp = inputRef.current;
    if (dir === -1) inp.leftHeld = true;
    if (dir === 1) inp.rightHeld = true;
    inp.activeDir = dir;
    inp.dasTimer = 0;
    inp.arrTimer = 0;

    if (isPlayingRef.current && engineRef.current.moveHorizontal(dir)) {
      tetrisAudio.playMove();
    }
  }, []);

  const releaseDirection = useCallback(dir => {
    const inp = inputRef.current;
    if (dir === -1) inp.leftHeld = false;
    if (dir === 1) inp.rightHeld = false;

    if (dir === inp.activeDir) {
      if (inp.leftHeld) {
        inp.activeDir = -1;
        inp.dasTimer = 0;
        inp.arrTimer = 0;
      } else if (inp.rightHeld) {
        inp.activeDir = 1;
        inp.dasTimer = 0;
        inp.arrTimer = 0;
      } else {
        inp.activeDir = 0;
      }
    }
  }, []);

  const triggerRotate = useCallback(dir => {
    tetrisAudio.unlockAudio();
    if (!isPlayingRef.current) return;
    const eng = engineRef.current;
    if (eng.rotate(dir)) {
      const isTSpin = eng.activePiece?.type === 3 && eng._detectTSpin(eng.activePiece);
      tetrisAudio.playRotate(isTSpin);
    }
  }, []);

  const triggerHardDrop = useCallback(() => {
    tetrisAudio.unlockAudio();
    if (!isPlayingRef.current) return;
    const lockEvent = engineRef.current.hardDrop(performance.now());
    if (lockEvent) {
      handlePieceLocked(lockEvent);
    }
  }, [handlePieceLocked]);

  const triggerHold = useCallback(() => {
    tetrisAudio.unlockAudio();
    if (!isPlayingRef.current) return;
    if (engineRef.current.hold()) {
      tetrisAudio.playHold();
      syncHudFromEngine();
    }
  }, [syncHudFromEngine]);

  const handleSwipeAction = useCallback(
    (action, steps = 1) => {
      tetrisAudio.unlockAudio();
      if (!isPlayingRef.current) return;
      if (action === 'LEFT') {
        for (let i = 0; i < steps; i++) {
          if (engineRef.current.moveHorizontal(-1)) tetrisAudio.playMove();
        }
      } else if (action === 'RIGHT') {
        for (let i = 0; i < steps; i++) {
          if (engineRef.current.moveHorizontal(1)) tetrisAudio.playMove();
        }
      } else if (action === 'SOFT_DROP') {
        let moved = false;
        for (let i = 0; i < steps; i++) {
          if (engineRef.current.softDropStep()) moved = true;
        }
        if (moved) tetrisAudio.playSoftDrop();
      } else if (action === 'ROTATE_CW') {
        triggerRotate(1);
      } else if (action === 'HARD_DROP') {
        triggerHardDrop();
      } else if (action === 'HOLD') {
        triggerHold();
      }
    },
    [triggerRotate, triggerHardDrop, triggerHold]
  );

  const isTouchMode = controls.controlMode === 'touch';
  const mobileTouchGesture = useTetrisTouchGesture({
    enabled: isTouchMode,
    cellSize: mobileCellSize,
    touchSensitivity: controls.touchSensitivity,
    dropSensitivity: controls.dropSensitivity,
    onAction: handleSwipeAction,
  });

  // PC Keyboard Listeners
  useEffect(() => {
    const onKeyDown = e => {
      if (showSettings || showRulebook) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      tetrisAudio.unlockAudio();

      const inBattleOrSprint = sprintActive || (roomData && roomData.status !== 'waiting');
      if (!inBattleOrSprint) return;

      if (['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.repeat && !['ArrowDown'].includes(e.code)) return;

      switch (e.code) {
        case 'ArrowLeft':
          pressDirection(-1);
          break;
        case 'ArrowRight':
          pressDirection(1);
          break;
        case 'ArrowDown':
          inputRef.current.softDrop = true;
          break;
        case 'Space':
          triggerHardDrop();
          break;
        case 'ArrowUp':
        case 'KeyX':
          triggerRotate(1);
          break;
        case 'KeyZ':
        case 'ControlLeft':
        case 'ControlRight':
          triggerRotate(-1);
          break;
        case 'KeyC':
        case 'ShiftLeft':
        case 'ShiftRight':
          triggerHold();
          break;
        case 'Digit1':
          if (roomData?.mode === 'ffa') setTarget({ targetMode: 'random' });
          break;
        case 'Digit2':
          if (roomData?.mode === 'ffa') setTarget({ targetMode: 'leader' });
          break;
        case 'Digit3':
          if (roomData?.mode === 'ffa') setTarget({ targetMode: 'danger' });
          break;
        case 'Digit4':
          if (roomData?.mode === 'ffa') setTarget({ targetMode: 'attacker' });
          break;
        case 'KeyR':
          if (sprintActive && !sprintCountdownActiveRef.current) {
            startSprintGame(sprintLevel);
          }
          break;
        default:
          break;
      }
    };

    const onKeyUp = e => {
      if (e.code === 'ArrowLeft') releaseDirection(-1);
      else if (e.code === 'ArrowRight') releaseDirection(1);
      else if (e.code === 'ArrowDown') inputRef.current.softDrop = false;
    };

    const onBlur = () => resetInputState();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    showSettings,
    showRulebook,
    sprintActive,
    sprintLevel,
    roomData,
    pressDirection,
    releaseDirection,
    triggerHardDrop,
    triggerRotate,
    triggerHold,
    setTarget,
    startSprintGame,
    resetInputState,
  ]);

  // Cleanup timers and immediately stop/reset all BGM tracks on unmount (zero leak to ChatRoom)
  useEffect(() => {
    return () => {
      clearCountdownTimers();
      tetrisAudio.stopBgm({ immediate: true });
    };
  }, [clearCountdownTimers]);

  // Derived Room Role & Target Preview
  const myPlayer = useMemo(
    () => roomData?.players?.find(p => p.username === username) || null,
    [roomData, username]
  );
  const mySpectator = useMemo(
    () => roomData?.spectators?.find(s => s.username === username) || null,
    [roomData, username]
  );
  const opponents = useMemo(
    () => (roomData?.players || []).filter(p => p.username !== username),
    [roomData, username]
  );

  // Resolve which opponent currently gets the glowing #ec4899 TARGET crosshair
  const effectiveTargetUser = useMemo(() => {
    if (!roomData || !myPlayer) return null;
    const aliveOpps = opponents.filter(o => o.alive);
    if (aliveOpps.length === 0) return null;
    if (roomData.mode === 'duel' || aliveOpps.length === 1) return aliveOpps[0].username;

    const tMode = myPlayer.targetMode || 'random';
    if (tMode === 'manual' && myPlayer.manualTarget) {
      const found = aliveOpps.find(o => o.username === myPlayer.manualTarget);
      if (found) return found.username;
    }
    if (tMode === 'leader') {
      const sorted = [...aliveOpps].sort((a, b) => {
        if ((b.koCount || 0) !== (a.koCount || 0)) return (b.koCount || 0) - (a.koCount || 0);
        const hA = opponentBoards[a.username]?.stackHeight ?? a.stackHeight ?? 0;
        const hB = opponentBoards[b.username]?.stackHeight ?? b.stackHeight ?? 0;
        return hA - hB;
      });
      return sorted[0]?.username || null;
    }
    if (tMode === 'danger') {
      const withH = aliveOpps.map(o => ({
        ...o,
        h: opponentBoards[o.username]?.stackHeight ?? o.stackHeight ?? 0,
      }));
      const crit = withH.filter(o => o.h >= 13);
      const pool = crit.length > 0 ? crit : withH;
      pool.sort((a, b) => b.h - a.h);
      return pool[0]?.username || null;
    }
    if (tMode === 'attacker' && lastAttackerName) {
      const att = aliveOpps.find(o => o.username === lastAttackerName);
      if (att) return att.username;
    }
    return aliveOpps[0]?.username || null;
  }, [roomData, myPlayer, opponents, opponentBoards, lastAttackerName]);

  const handleSelectOpponentTarget = useCallback(
    oppUsername => {
      if (roomData?.mode !== 'ffa' || !myPlayer?.alive) return;
      setTarget({ targetMode: 'manual', manualTarget: oppUsername });
    },
    [roomData, myPlayer, setTarget]
  );

  const cycleMobileStrategy = useCallback(() => {
    if (!myPlayer) return;
    const order = ['random', 'leader', 'danger', 'attacker'];
    const idx = order.indexOf(myPlayer.targetMode);
    const next = order[(idx + 1) % order.length];
    setTarget({ targetMode: next });
  }, [myPlayer, setTarget]);

  const handleToggleMute = () => {
    const next = tetrisAudio.toggleMute();
    setMuted(next);
    setBgmMuted(tetrisAudio.isBgmMuted());
    setSfxMuted(tetrisAudio.isSfxMuted());
    if (!next) tetrisAudio.unlockAudio();
  };

  const handleToggleBgmMute = () => {
    if (muted) {
      tetrisAudio.setMuted(false);
      setMuted(false);
    }
    const next = tetrisAudio.setBgmMuted(!bgmMuted);
    setBgmMuted(next);
    if (!next) tetrisAudio.unlockAudio();
  };

  const handleToggleSfxMute = () => {
    if (muted) {
      tetrisAudio.setMuted(false);
      setMuted(false);
    }
    const next = tetrisAudio.setSfxMuted(!sfxMuted);
    setSfxMuted(next);
  };

  const handleBgmVolumeChange = val => {
    const nextVol = tetrisAudio.setBgmVolume(val);
    setBgmVolume(nextVol);
    if (nextVol > 0 && (muted || bgmMuted)) {
      tetrisAudio.setMuted(false);
      tetrisAudio.setBgmMuted(false);
      setMuted(false);
      setBgmMuted(false);
    }
    tetrisAudio.unlockAudio();
  };

  const handleGuestRegister = () => {
    tetrisAudio.stopBgm({ immediate: true });
    leaveRoom();
    localStorage.removeItem('user');
    window.location.href = '/register';
  };

  const copyRoomId = () => {
    if (!roomId) return;
    navigator.clipboard?.writeText(roomId).catch(() => {});
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1600);
  };

  const isSpectatingBattle =
    roomData &&
    roomData.status !== 'waiting' &&
    (Boolean(mySpectator) || (roomData.mode === 'ffa' && myPlayer && !myPlayer.alive && eliminatedSpectating));

  const isInActivePlayView =
    sprintActive || (roomData && roomData.status !== 'waiting' && !isSpectatingBattle);

  // Prevent iOS Safari / WKWebView native text-selection callout ("搜尋 | 翻譯") during gameplay
  useEffect(() => {
    if (!isInActivePlayView) return undefined;
    const clearNativeSelection = () => {
      const sel = window.getSelection?.();
      if (sel && sel.rangeCount > 0) {
        const activeTag = document.activeElement?.tagName;
        if (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA') {
          sel.removeAllRanges();
        }
      }
    };
    document.addEventListener('selectionchange', clearNativeSelection);
    clearNativeSelection();
    return () => document.removeEventListener('selectionchange', clearNativeSelection);
  }, [isInActivePlayView]);

  // Ambient Lobby / Waiting Room BGM (0.15 gentle volume) & Settlement Stop Guard
  useEffect(() => {
    const inTetrisLobby = !roomId && !sprintActive && !sprintResult;
    const inWaitingRoom = Boolean(roomId && roomData?.status === 'waiting' && !roundResult);

    if (inTetrisLobby || inWaitingRoom) {
      bgmTrackRef.current = 'main';
      marginActiveRef.current = false;
      tetrisAudio.playBgm('main', { mode: 'ambient', fadeMs: 450 });
    } else if (
      roomData?.status === 'round_over' ||
      roomData?.status === 'match_over' ||
      Boolean(roundResult) ||
      Boolean(sprintResult)
    ) {
      tetrisAudio.stopBgm({ fadeMs: 320 });
    }
  }, [roomId, roomData?.status, sprintActive, roundResult, sprintResult]);

  // Spectator Live Dynamic BGM Sync (tracks highest field danger stackHeight & Margin Time)
  useEffect(() => {
    if (!isSpectatingBattle || roomData?.status !== 'playing' || roundResult) return;

    const isMargin = Boolean(
      roomData.marginOverloadActive || (roomData.bedrockLines || 0) > 0 || marginActiveRef.current
    );
    const aliveStacks = (roomData.players || [])
      .filter(p => p.alive)
      .map(p => opponentBoards[p.username]?.stackHeight ?? p.stackHeight ?? 0);
    const maxFieldStack = aliveStacks.length > 0 ? Math.max(...aliveStacks) : 0;

    if (tetrisAudio.getCurrentBgmTrack() === null || tetrisAudio.bgmMode !== 'battle') {
      tetrisAudio.playBgm(bgmTrackRef.current, { mode: 'battle', fadeMs: 450 });
    }

    evaluateActiveBgm({
      stackHeight: maxFieldStack,
      isMarginTime: isMargin,
      isSprintFinal10: false,
    });
  }, [
    isSpectatingBattle,
    roomData?.status,
    roomData?.marginOverloadActive,
    roomData?.bedrockLines,
    roomData?.players,
    opponentBoards,
    roundResult,
    evaluateActiveBgm,
  ]);

  const isAnyMutedAll = muted || (bgmMuted && sfxMuted);

  // =========================================================================
  // RENDER HELPERS: Modals & Overlays
  // =========================================================================
  const renderSettingsModal = () => {
    if (!showSettings) return null;
    const activeTouch = controls.controlMode === 'touch';

    const formatSensLabel = val => {
      if (val <= 0.75) return `${val.toFixed(1)}x (沉穩防偏)`;
      if (val >= 1.25) return `${val.toFixed(1)}x (極速靈敏)`;
      return `${val.toFixed(1)}x (標準)`;
    };

    const formatDropSensLabel = val => {
      if (val <= 0.75) return `${val.toFixed(1)}x (強防誤觸)`;
      if (val >= 1.25) return `${val.toFixed(1)}x (輕快下甩)`;
      return `${val.toFixed(1)}x (標準)`;
    };

    return (
      <div
        onClick={() => setShowSettings(false)}
        onContextMenu={e => e.preventDefault()}
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(9, 13, 22, 0.8)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1200,
          padding: '14px',
          boxSizing: 'border-box',
        }}
      >
        <div
          onClick={e => e.stopPropagation()}
          style={{
            width: '100%',
            maxWidth: '430px',
            maxHeight: '88dvh',
            overflowY: 'auto',
            background: 'linear-gradient(145deg, #0f172a 0%, #1e293b 100%)',
            border: '1px solid rgba(6, 182, 212, 0.5)',
            borderRadius: '22px',
            padding: '18px 18px 16px',
            color: '#f1f5f9',
            boxShadow: '0 20px 50px rgba(0, 0, 0, 0.72)',
            display: 'flex',
            flexDirection: 'column',
            gap: '13px',
            boxSizing: 'border-box',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#67e8f9' }}>⚙️ 操控模式、靈敏度與音效</h3>
            <button
              type="button"
              onClick={() => setShowSettings(false)}
              style={{
                background: 'rgba(30, 41, 59, 0.85)',
                border: '1px solid rgba(148, 163, 184, 0.3)',
                color: '#cbd5e1',
                width: '28px',
                height: '28px',
                borderRadius: '8px',
                fontSize: '0.95rem',
                cursor: 'pointer',
              }}
            >
              ✕
            </button>
          </div>

          {/* 1. Mutually Exclusive Mobile Control Mode Toggle */}
          <div
            style={{
              background: 'rgba(9, 13, 22, 0.68)',
              border: `1px solid ${activeTouch ? 'rgba(236, 72, 153, 0.5)' : 'rgba(6, 182, 212, 0.45)'}`,
              borderRadius: '14px',
              padding: '11px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '0.84rem', fontWeight: 900, color: '#f8fafc' }}>
                📱 手機操控方式（互斥防誤觸）
              </span>
              <span
                style={{
                  fontSize: '0.68rem',
                  fontWeight: 800,
                  color: activeTouch ? '#f472b6' : '#67e8f9',
                }}
              >
                {activeTouch ? '👆 觸控啟用中' : '🕹️ 按鍵啟用中'}
              </span>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '6px',
                background: 'rgba(15, 23, 42, 0.9)',
                padding: '4px',
                borderRadius: '11px',
                border: '1px solid rgba(148, 163, 184, 0.2)',
              }}
            >
              <button
                type="button"
                onClick={() =>
                  setControls(prev => ({
                    ...prev,
                    controlMode: 'buttons',
                  }))
                }
                style={{
                  padding: '8px 6px',
                  borderRadius: '8px',
                  border: !activeTouch ? '1px solid #06b6d4' : '1px solid transparent',
                  background: !activeTouch
                    ? 'linear-gradient(135deg, rgba(6, 182, 212, 0.3), rgba(37, 99, 235, 0.38))'
                    : 'transparent',
                  color: !activeTouch ? '#67e8f9' : '#94a3b8',
                  fontWeight: 900,
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                }}
              >
                🕹️ 虛擬按鍵模式
              </button>

              <button
                type="button"
                onClick={() => {
                  resetInputState();
                  setControls(prev => ({
                    ...prev,
                    controlMode: 'touch',
                  }));
                }}
                style={{
                  padding: '8px 6px',
                  borderRadius: '8px',
                  border: activeTouch ? '1px solid #ec4899' : '1px solid transparent',
                  background: activeTouch
                    ? 'linear-gradient(135deg, rgba(236, 72, 153, 0.32), rgba(168, 85, 247, 0.38))'
                    : 'transparent',
                  color: activeTouch ? '#fbcfe8' : '#94a3b8',
                  fontWeight: 900,
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                }}
              >
                👆 觸控手勢模式
              </button>
            </div>

            <div style={{ fontSize: '0.72rem', color: '#94a3b8', lineHeight: 1.45 }}>
              {activeTouch
                ? '已自動隱藏下方虛擬按鍵，單指可於棋盤或下方觸控區自由滑動，不擋視線且零誤觸。'
                : '已停用棋盤觸控滑動，採用緊湊雙排單手按鍵佈局，避免誤觸畫面導致方塊亂轉或掉落。'}
            </div>

            {!activeTouch && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', paddingTop: '2px' }}>
                <span style={{ fontSize: '0.75rem', color: '#cbd5e1', fontWeight: 700 }}>🤚 單手按鍵位置：</span>
                <div style={{ display: 'flex', gap: '5px' }}>
                  {[
                    { key: 'left', label: '偏左' },
                    { key: 'center', label: '置中' },
                    { key: 'right', label: '偏右' },
                  ].map(opt => {
                    const sel = controls.buttonAlign === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setControls(prev => ({ ...prev, buttonAlign: opt.key }))}
                        style={{
                          padding: '4px 10px',
                          borderRadius: '8px',
                          border: sel ? '1px solid #06b6d4' : '1px solid rgba(148,163,184,0.25)',
                          background: sel ? 'rgba(6, 182, 212, 0.22)' : 'rgba(30, 41, 59, 0.7)',
                          color: sel ? '#67e8f9' : '#94a3b8',
                          fontSize: '0.72rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 2. Touch Sensitivity Sliders & Touch Operation Guide */}
          <div
            style={{
              background: 'rgba(9, 13, 22, 0.62)',
              border: `1px solid ${activeTouch ? 'rgba(236, 72, 153, 0.42)' : 'rgba(148, 163, 184, 0.2)'}`,
              borderRadius: '14px',
              padding: '11px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '9px',
            }}
          >
            <div style={{ fontSize: '0.82rem', fontWeight: 900, color: '#f9a8d4' }}>
              🎯 觸控靈敏度與手勢操作規則
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.77rem', marginBottom: '3px' }}>
                <span style={{ color: '#cbd5e1' }}>↔️ 左右水平滑動靈敏度</span>
                <strong style={{ color: '#f472b6' }}>{formatSensLabel(controls.touchSensitivity)}</strong>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.8}
                step={0.1}
                value={controls.touchSensitivity}
                onChange={e =>
                  setControls(prev => ({ ...prev, touchSensitivity: Number(e.target.value) }))
                }
                style={{ width: '100%', accentColor: '#ec4899' }}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.66rem', color: '#64748b' }}>
                <span>0.5x 沉穩防滑過頭</span>
                <span>1.0x 標準</span>
                <span>1.8x 短距極速</span>
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.77rem', marginBottom: '3px' }}>
                <span style={{ color: '#cbd5e1' }}>⏬ 下滑軟降 / 快甩硬降靈敏度</span>
                <strong style={{ color: '#fde047' }}>{formatDropSensLabel(controls.dropSensitivity)}</strong>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.6}
                step={0.1}
                value={controls.dropSensitivity}
                onChange={e =>
                  setControls(prev => ({ ...prev, dropSensitivity: Number(e.target.value) }))
                }
                style={{ width: '100%', accentColor: '#facc15' }}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.66rem', color: '#64748b' }}>
                <span>0.5x 嚴防誤觸硬降</span>
                <span>1.0x 標準</span>
                <span>1.6x 輕甩即落</span>
              </div>
            </div>

            {/* Explicit Touch Gesture Rules */}
            <div
              style={{
                background: 'rgba(15, 23, 42, 0.85)',
                border: '1px solid rgba(236, 72, 153, 0.22)',
                borderRadius: '10px',
                padding: '8px 10px',
                fontSize: '0.72rem',
                color: '#cbd5e1',
                lineHeight: 1.55,
              }}
            >
              <div style={{ fontWeight: 800, color: '#fbcfe8', marginBottom: '2px' }}>
                📖 觸控模式操作規則：
              </div>
              <div>• <strong>左右滑動</strong>：水平移動（下滑期間自動鎖定欄位，防止下甩歪一格）</div>
              <div>• <strong>輕點一下</strong>：順時針旋轉（↻）</div>
              <div>• <strong>向下慢滑</strong>：逐格加速軟降（手指停頓再放開不會觸發硬降）</div>
              <div>• <strong>快速下甩</strong>：瞬間硬降鎖定（⏬）</div>
              <div>• <strong>暫存 / 逆轉</strong>：點擊下方邊角獨立「<strong>🔄 暫存</strong> / <strong>↺ 逆轉</strong>」輔助鍵或點擊左上角 <strong>HOLD</strong> 方塊框</div>
            </div>
          </div>

          {/* 3. DAS / ARR Repeat Tuning (Button Mode & PC Keyboard) */}
          <div
            style={{
              background: 'rgba(9, 13, 22, 0.52)',
              border: '1px solid rgba(148, 163, 184, 0.18)',
              borderRadius: '14px',
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#94a3b8' }}>
              ⌨️ 按鍵連發手感（虛擬方向鍵 & 電腦鍵盤）
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.77rem', marginBottom: '2px' }}>
                <span>DAS 長按啟動延遲 (預設 130ms)</span>
                <strong style={{ color: '#67e8f9' }}>{controls.das} ms</strong>
              </div>
              <input
                type="range"
                min={50}
                max={250}
                step={5}
                value={controls.das}
                onChange={e => setControls(prev => ({ ...prev, das: Number(e.target.value) }))}
                style={{ width: '100%', accentColor: '#06b6d4' }}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.77rem', marginBottom: '2px' }}>
                <span>ARR 連發移動間隔 (預設 30ms, 0=瞬移)</span>
                <strong style={{ color: '#67e8f9' }}>{controls.arr} ms</strong>
              </div>
              <input
                type="range"
                min={0}
                max={80}
                step={5}
                value={controls.arr}
                onChange={e => setControls(prev => ({ ...prev, arr: Number(e.target.value) }))}
                style={{ width: '100%', accentColor: '#06b6d4' }}
              />
            </div>
          </div>

          {/* 4. Audio Settings */}
          <div
            style={{
              background: 'rgba(9, 13, 22, 0.55)',
              border: '1px solid rgba(6, 182, 212, 0.22)',
              borderRadius: '14px',
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <label
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: '0.82rem',
                cursor: 'pointer',
              }}
            >
              <span>🎵 雙軌動態背景音樂 (BGM)</span>
              <input
                type="checkbox"
                checked={!muted && !bgmMuted}
                onChange={handleToggleBgmMute}
                style={{ width: '17px', height: '17px', accentColor: '#06b6d4' }}
              />
            </label>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', marginBottom: '2px', color: '#cbd5e1' }}>
                <span>🎚️ BGM 混音音量</span>
                <strong style={{ color: '#67e8f9' }}>{Math.round(bgmVolume * 100)}%</strong>
              </div>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                value={muted || bgmMuted ? 0 : bgmVolume}
                onChange={e => handleBgmVolumeChange(Number(e.target.value))}
                style={{ width: '100%', accentColor: '#06b6d4' }}
              />
            </div>

            <label
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: '0.82rem',
                cursor: 'pointer',
              }}
            >
              <span>🔊 Web Audio 合成音效 (SFX)</span>
              <input
                type="checkbox"
                checked={!muted && !sfxMuted}
                onChange={handleToggleSfxMute}
                style={{ width: '17px', height: '17px', accentColor: '#06b6d4' }}
              />
            </label>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={() => setControls({ ...DEFAULT_CONTROLS })}
              style={{
                flex: 1,
                padding: '9px',
                borderRadius: '11px',
                border: '1px solid rgba(148,163,184,0.3)',
                background: 'rgba(30,41,59,0.7)',
                color: '#cbd5e1',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              恢復預設
            </button>
            <button
              type="button"
              onClick={() => setShowSettings(false)}
              style={{
                flex: 1.2,
                padding: '9px',
                borderRadius: '11px',
                border: 'none',
                background: 'linear-gradient(135deg, #06b6d4, #2563eb)',
                color: '#fff',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              完成儲存
            </button>
          </div>
        </div>
      </div>
    );
  };

  // Multiplayer Round / Match Result Glassmorphism Modal
  const renderMultiplayerResultModal = () => {
    if (!roundResult || !roomData) return null;
    const isDuel = roomData.mode === 'duel';
    const isWinner = roundResult.winner === username;
    const myRankEntry = roundResult.rankings?.find(r => r.username === username);
    const myStats = roundResult.matchStats?.[username] || {
      apm: 0,
      lpm: 0,
      maxCombo: 0,
      koCount: 0,
    };
    const isParticipant = Boolean(myRankEntry);

    let titleText = isWinner ? '🏆 VICTORY' : '💀 DEFEAT';
    let titleColor = isWinner ? '#facc15' : '#f87171';
    if (!isParticipant) {
      titleText = `👑 勝者：${roundResult.winnerNickname || '玩家'}`;
      titleColor = '#67e8f9';
    } else if (!isDuel && myRankEntry) {
      const medal =
        myRankEntry.rank === 1
          ? '🥇 #1 大吉大利'
          : myRankEntry.rank === 2
            ? '🥈 #2 亞軍'
            : myRankEntry.rank === 3
              ? '🥉 #3 季軍'
              : `💀 #${myRankEntry.rank} 淘汰`;
      titleText = medal;
      titleColor = myRankEntry.rank === 1 ? '#facc15' : '#e2e8f0';
    }

    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(9, 13, 22, 0.76)',
          backdropFilter: 'blur(10px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1100,
          padding: '16px',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '430px',
            background: 'linear-gradient(155deg, rgba(15, 23, 42, 0.95), rgba(9, 13, 22, 0.98))',
            border: `1.5px solid ${isWinner ? '#facc15' : '#06b6d4'}`,
            borderRadius: '24px',
            padding: '22px 20px',
            color: '#f1f5f9',
            boxShadow: '0 24px 60px rgba(0, 0, 0, 0.75)',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          <div>
            <div style={{ fontSize: '1.85rem', fontWeight: 900, color: titleColor, letterSpacing: '1px' }}>
              {titleText}
            </div>
            {isDuel && (roundResult.bestOf || 1) > 1 && (
              <div style={{ fontSize: '0.92rem', color: '#cbd5e1', marginTop: '4px', fontWeight: 800 }}>
                BO{roundResult.bestOf} 比分：
                {(roomData.players || []).map((p, i) => (
                  <span key={p.username} style={{ color: '#fde047', margin: '0 6px' }}>
                    {p.nickname} [{roundResult.scores?.[p.username] ?? p.wins ?? 0}]
                    {i === 0 && roomData.players.length > 1 ? ' : ' : ''}
                  </span>
                ))}
              </div>
            )}
            {roundResult.winStreak >= 2 && roundResult.isMatchOver && (
              <div
                style={{
                  display: 'inline-block',
                  marginTop: '6px',
                  padding: '2px 10px',
                  borderRadius: '999px',
                  background: 'rgba(234, 88, 12, 0.25)',
                  border: '1px solid #fb923c',
                  color: '#fed7aa',
                  fontSize: '0.75rem',
                  fontWeight: 800,
                }}
              >
                🔥 {roundResult.winnerNickname} 達成擂台 {roundResult.winStreak} 連勝！
              </div>
            )}
          </div>

          {/* 3 Core Metrics: APM / LPM / MAX COMBO */}
          {isParticipant && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
              {[
                { label: 'APM 攻擊/分', val: myStats.apm, color: '#ec4899' },
                { label: 'LPM 消行/分', val: myStats.lpm, color: '#06b6d4' },
                { label: 'MAX COMBO', val: myStats.maxCombo, color: '#facc15' },
              ].map(m => (
                <div
                  key={m.label}
                  style={{
                    background: 'rgba(30, 41, 59, 0.65)',
                    borderRadius: '14px',
                    padding: '10px 6px',
                    border: '1px solid rgba(148, 163, 184, 0.18)',
                  }}
                >
                  <div style={{ fontSize: '1.28rem', fontWeight: 900, color: m.color }}>{m.val}</div>
                  <div style={{ fontSize: '0.68rem', color: '#94a3b8', marginTop: '2px', fontWeight: 700 }}>
                    {m.label}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Rankings List */}
          {Array.isArray(roundResult.rankings) && roundResult.rankings.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', textAlign: 'left' }}>
              {roundResult.rankings.map(rk => (
                <div
                  key={rk.username}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '7px 12px',
                    borderRadius: '10px',
                    background:
                      rk.username === username
                        ? 'rgba(6, 182, 212, 0.18)'
                        : 'rgba(30, 41, 59, 0.45)',
                    border:
                      rk.username === username
                        ? '1px solid rgba(6, 182, 212, 0.5)'
                        : '1px solid rgba(148, 163, 184, 0.12)',
                    fontSize: '0.8rem',
                  }}
                >
                  <span style={{ fontWeight: 800 }}>
                    {rk.rank === 1 ? '🥇' : rk.rank === 2 ? '🥈' : rk.rank === 3 ? '🥉' : `#${rk.rank}`}{' '}
                    {rk.nickname}
                  </span>
                  <span style={{ color: '#94a3b8', fontSize: '0.74rem' }}>
                    {rk.apm ?? 0} APM · {rk.lpm ?? 0} LPM
                    {!isDuel ? ` · 💀 ${rk.koCount || 0} KO` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Sub-round Intermission OR Match Over Rematch Buttons */}
          {!roundResult.isMatchOver ? (
            <div
              style={{
                padding: '10px',
                borderRadius: '12px',
                background: 'rgba(6, 182, 212, 0.15)',
                color: '#67e8f9',
                fontWeight: 800,
                fontSize: '0.86rem',
              }}
            >
              ⏳ 第 {(roundResult.roundNumber || 1) + 1} 小局即將自動開始...
            </div>
          ) : (
            <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
              <button
                type="button"
                onClick={requestRematch}
                style={{
                  flex: 1.4,
                  padding: '12px',
                  borderRadius: '13px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #06b6d4 0%, #2563eb 100%)',
                  color: '#fff',
                  fontWeight: 900,
                  fontSize: '0.92rem',
                  cursor: 'pointer',
                  boxShadow: '0 6px 18px rgba(6, 182, 212, 0.35)',
                }}
              >
                🔥 再戰一局 (Rematch)
              </button>
              <button
                type="button"
                onClick={handleLeaveRoom}
                style={{
                  flex: 1,
                  padding: '12px',
                  borderRadius: '13px',
                  border: '1px solid rgba(148, 163, 184, 0.35)',
                  background: 'rgba(30, 41, 59, 0.8)',
                  color: '#cbd5e1',
                  fontWeight: 800,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                }}
              >
                🚪 離開房間
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  // Single-Player 40L Sprint Result Glassmorphism Modal
  const renderSprintResultModal = () => {
    if (!sprintResult) return null;
    const api = sprintResult.apiResult;

    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(9, 13, 22, 0.78)',
          backdropFilter: 'blur(10px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1100,
          padding: '16px',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '410px',
            background: 'linear-gradient(155deg, rgba(15, 23, 42, 0.96), rgba(9, 13, 22, 0.98))',
            border: `1.5px solid ${sprintResult.completed ? '#facc15' : '#ef4444'}`,
            borderRadius: '24px',
            padding: '24px 20px',
            color: '#f1f5f9',
            textAlign: 'center',
            boxShadow: '0 24px 60px rgba(0, 0, 0, 0.75)',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          <div>
            <div
              style={{
                fontSize: '1.65rem',
                fontWeight: 900,
                color: sprintResult.completed ? '#fde047' : '#f87171',
              }}
            >
              {sprintResult.completed ? '⚡ 40L SPRINT 完成！' : '💀 觸頂挑戰失敗'}
            </div>

            {sprintResult.completed && (
              <div
                style={{
                  fontFamily: 'monospace',
                  fontSize: '2.2rem',
                  fontWeight: 900,
                  color: '#67e8f9',
                  marginTop: '6px',
                }}
              >
                {formatSprintTime(sprintResult.timeMs)}
              </div>
            )}

            {api?.isNewBest && (
              <span
                style={{
                  display: 'inline-block',
                  marginTop: '6px',
                  padding: '3px 12px',
                  borderRadius: '999px',
                  background: 'linear-gradient(135deg, #facc15, #ea580c)',
                  color: '#090d16',
                  fontWeight: 900,
                  fontSize: '0.76rem',
                }}
              >
                🌟 NEW PERSONAL BEST!
              </span>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
            {[
              { label: 'LPM 消行/分', val: sprintResult.lpm, color: '#06b6d4' },
              { label: '方塊總數', val: sprintResult.piecesPlaced, color: '#e879f9' },
              { label: 'MAX COMBO', val: sprintResult.maxCombo, color: '#facc15' },
            ].map(m => (
              <div
                key={m.label}
                style={{
                  background: 'rgba(30, 41, 59, 0.65)',
                  borderRadius: '14px',
                  padding: '10px 6px',
                  border: '1px solid rgba(148, 163, 184, 0.18)',
                }}
              >
                <div style={{ fontSize: '1.22rem', fontWeight: 900, color: m.color }}>{m.val}</div>
                <div style={{ fontSize: '0.68rem', color: '#94a3b8', marginTop: '2px', fontWeight: 700 }}>
                  {m.label}
                </div>
              </div>
            ))}
          </div>

          {/* Monthly Leaderboard Status or Guest Conversion Hook */}
          {sprintResult.completed && (
            <div
              style={{
                padding: '12px',
                borderRadius: '14px',
                background: 'rgba(30, 41, 59, 0.72)',
                border: '1px solid rgba(250, 204, 21, 0.3)',
                fontSize: '0.84rem',
              }}
            >
              {sprintResult.submitting ? (
                <span style={{ color: '#94a3b8' }}>⏳ 正在同步本月排行榜成績...</span>
              ) : api?.isGuest ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'center' }}>
                  <div style={{ color: '#fde047', fontWeight: 800 }}>
                    🔥 你的成績可排本月第 {api.wouldRank} 名！註冊會員即可上榜
                  </div>
                  <button
                    type="button"
                    onClick={handleGuestRegister}
                    style={{
                      padding: '7px 16px',
                      borderRadius: '999px',
                      border: 'none',
                      background: 'linear-gradient(135deg, #f59e0b 0%, #ea580c 100%)',
                      color: '#fff',
                      fontWeight: 800,
                      fontSize: '0.8rem',
                      cursor: 'pointer',
                    }}
                  >
                    🚀 立即免費註冊上榜
                  </button>
                </div>
              ) : api?.rank ? (
                <div style={{ fontWeight: 800, color: '#e2e8f0' }}>
                  🏆 本月排名：第 <span style={{ color: '#fde047' }}>{api.rank}</span> 名
                  {api.nextTarget ? (
                    <div style={{ fontSize: '0.76rem', color: '#94a3b8', marginTop: '3px' }}>
                      再快 {(api.nextTarget.gapMs / 1000).toFixed(2)} 秒即可超越第 {api.nextTarget.rank} 名 (
                      {api.nextTarget.nickname})
                    </div>
                  ) : (
                    <div style={{ fontSize: '0.76rem', color: '#fde047', marginTop: '3px' }}>
                      👑 你目前穩居本月第 1 名速通王！
                    </div>
                  )}
                </div>
              ) : (
                <span style={{ color: '#94a3b8' }}>成績已結算完成</span>
              )}
            </div>
          )}

          <div style={{ display: 'flex', gap: '10px' }}>
            <button
              type="button"
              onClick={() => startSprintGame(sprintLevel)}
              style={{
                flex: 1.4,
                padding: '12px',
                borderRadius: '13px',
                border: 'none',
                background: 'linear-gradient(135deg, #facc15 0%, #ea580c 100%)',
                color: '#090d16',
                fontWeight: 900,
                fontSize: '0.92rem',
                cursor: 'pointer',
              }}
            >
              🔥 再刷一局 (R)
            </button>
            <button
              type="button"
              onClick={exitSprintToLobby}
              style={{
                flex: 1,
                padding: '12px',
                borderRadius: '13px',
                border: '1px solid rgba(148, 163, 184, 0.35)',
                background: 'rgba(30, 41, 59, 0.8)',
                color: '#cbd5e1',
                fontWeight: 800,
                fontSize: '0.88rem',
                cursor: 'pointer',
              }}
            >
              🚪 返回月榜
            </button>
          </div>
        </div>
      </div>
    );
  };

  // =========================================================================
  // WAITING ROOM VIEW (1v1 Symmetrical Duel Pods / 2x2 FFA Battle Pods)
  // =========================================================================
  const renderWaitingRoom = () => {
    const isDuel = roomData.mode === 'duel';
    const isOwner = roomData.owner === username;
    const players = roomData.players || [];
    const spectators = roomData.spectators || [];
    const allReady = players.length >= 2 && players.every(p => p.ready || p.username === roomData.owner);

    const renderSeatCard = (seatPlayer, idx, accentColor) => {
      if (!seatPlayer) {
        return (
          <div
            key={`empty-${idx}`}
            style={{
              flex: 1,
              minHeight: isDuel ? '170px' : '125px',
              borderRadius: '20px',
              border: `2px dashed ${accentColor}55`,
              background: 'rgba(15, 23, 42, 0.55)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              color: '#64748b',
              padding: '16px',
            }}
          >
            <span style={{ fontSize: '1.8rem', opacity: 0.55 }}>🛸</span>
            <span style={{ fontSize: '0.84rem', fontWeight: 700 }}>等待挑戰者入艙...</span>
          </div>
        );
      }

      const isSeatOwner = seatPlayer.username === roomData.owner;
      const isMe = seatPlayer.username === username;
      const streak = roomData.winStreaks?.[seatPlayer.username] || 0;
      const ready = seatPlayer.ready || isSeatOwner;

      return (
        <div
          key={seatPlayer.username}
          style={{
            flex: 1,
            minHeight: isDuel ? '170px' : '125px',
            borderRadius: '20px',
            border: `2px solid ${ready ? accentColor : 'rgba(148, 163, 184, 0.35)'}`,
            background: `linear-gradient(155deg, rgba(15, 23, 42, 0.95), ${accentColor}1f)`,
            boxShadow: ready ? `0 10px 28px ${accentColor}30` : 'none',
            padding: '18px 16px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            position: 'relative',
          }}
        >
          {isSeatOwner && (
            <span
              style={{
                position: 'absolute',
                top: '10px',
                left: '12px',
                background: 'rgba(250, 204, 21, 0.2)',
                border: '1px solid #facc15',
                color: '#fde047',
                fontSize: '0.68rem',
                fontWeight: 800,
                padding: '2px 8px',
                borderRadius: '999px',
              }}
            >
              👑 房主
            </span>
          )}

          {streak >= 2 && (
            <span
              style={{
                position: 'absolute',
                top: '10px',
                right: '12px',
                background: 'rgba(234, 88, 12, 0.25)',
                border: '1px solid #fb923c',
                color: '#fed7aa',
                fontSize: '0.68rem',
                fontWeight: 800,
                padding: '2px 8px',
                borderRadius: '999px',
              }}
            >
              🔥 {streak} 連勝
            </span>
          )}

          <div
            style={{
              width: '50px',
              height: '50px',
              borderRadius: '16px',
              background: `linear-gradient(135deg, ${accentColor}, #3b82f6)`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '1.35rem',
              fontWeight: 900,
              color: '#fff',
              boxShadow: `0 4px 14px ${accentColor}66`,
            }}
          >
            {seatPlayer.nickname?.slice(0, 1).toUpperCase()}
          </div>

          <div style={{ fontWeight: 900, fontSize: '1rem', color: '#f8fafc' }}>
            {seatPlayer.nickname} {isMe && <span style={{ color: '#67e8f9' }}>(你)</span>}
          </div>

          <span
            style={{
              padding: '3px 12px',
              borderRadius: '999px',
              fontSize: '0.75rem',
              fontWeight: 800,
              background: ready ? 'rgba(34, 197, 94, 0.2)' : 'rgba(148, 163, 184, 0.18)',
              color: ready ? '#4ade80' : '#94a3b8',
              border: `1px solid ${ready ? '#22c55e' : 'rgba(148,163,184,0.3)'}`,
            }}
          >
            {isSeatOwner ? '⚡ 房主待命' : ready ? '✅ 已準備就緒' : '⏳ 準備中...'}
          </span>
        </div>
      );
    };

    return (
      <div
        style={{
          width: '100%',
          maxWidth: '760px',
          margin: '0 auto',
          padding: '18px 16px 26px',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          color: '#f1f5f9',
        }}
      >
        {/* Top Room Bar */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '10px',
            background: 'rgba(15, 23, 42, 0.9)',
            padding: '12px 16px',
            borderRadius: '18px',
            border: '1px solid rgba(148, 163, 184, 0.22)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleLeaveRoom}
              style={{
                background: 'rgba(30, 41, 59, 0.85)',
                border: '1px solid rgba(148, 163, 184, 0.3)',
                color: '#cbd5e1',
                padding: '6px 12px',
                borderRadius: '10px',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              🚪 離開房間
            </button>

            <button
              type="button"
              onClick={() => setShowRulebook(true)}
              style={{
                background: 'rgba(6, 182, 212, 0.14)',
                border: '1px solid rgba(6, 182, 212, 0.48)',
                color: '#67e8f9',
                padding: '6px 11px',
                borderRadius: '10px',
                fontWeight: 800,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              📖 規則書
            </button>

            <button
              type="button"
              onClick={copyRoomId}
              title="點擊複製房號"
              style={{
                background: 'rgba(6, 182, 212, 0.16)',
                border: '1px solid #06b6d4',
                color: '#67e8f9',
                padding: '6px 12px',
                borderRadius: '10px',
                fontWeight: 900,
                fontSize: '0.86rem',
                cursor: 'pointer',
              }}
            >
              房號 [{roomId}] {copiedId ? '✅已複製' : '📋'}
            </button>

            <span style={{ fontSize: '0.82rem', color: '#e2e8f0', fontWeight: 800 }}>
              {isDuel ? `⚔️ 1v1 宿命對決 (BO${roomData.settings?.bestOf || 1})` : '🔥 2～4 人派對大亂鬥'}
              {' · '}
              <span style={{ color: '#fde047' }}>Lv.{roomData.settings?.startLevel || 5}</span>
            </span>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              onClick={handleToggleMute}
              style={{
                background: 'rgba(30, 41, 59, 0.85)',
                border: '1px solid rgba(148,163,184,0.3)',
                color: '#e2e8f0',
                padding: '6px 10px',
                borderRadius: '10px',
                cursor: 'pointer',
              }}
            >
              {isAnyMutedAll ? '🔇' : '🔊'}
            </button>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              style={{
                background: 'rgba(30, 41, 59, 0.85)',
                border: '1px solid rgba(6,182,212,0.45)',
                color: '#67e8f9',
                padding: '6px 11px',
                borderRadius: '10px',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              ⚙️ 設定
            </button>
          </div>
        </div>

        {/* Battle Pods */}
        {isDuel ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexDirection: isMobile ? 'column' : 'row',
            }}
          >
            {renderSeatCard(players[0], 0, '#06b6d4')}
            <div
              style={{
                fontWeight: 900,
                fontSize: '1.8rem',
                fontStyle: 'italic',
                background: 'linear-gradient(135deg, #06b6d4, #facc15, #ec4899)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                padding: '4px 10px',
                flexShrink: 0,
              }}
            >
              VS
            </div>
            {renderSeatCard(players[1], 1, '#ec4899')}
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isMobile ? '1fr 1fr' : '1fr 1fr',
              gap: '12px',
            }}
          >
            {[0, 1, 2, 3].map(idx =>
              renderSeatCard(
                players[idx],
                idx,
                ['#06b6d4', '#ec4899', '#a855f7', '#facc15'][idx]
              )
            )}
          </div>
        )}

        {/* Spectator & 1v1 King of the Hill Challenger Queue */}
        {(isDuel || spectators.length > 0) && (
          <div
            style={{
              background: 'rgba(15, 23, 42, 0.88)',
              border: '1px solid rgba(148, 163, 184, 0.22)',
              borderRadius: '18px',
              padding: '14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <span style={{ fontSize: '0.84rem', fontWeight: 800, color: '#cbd5e1' }}>
                👁️ 觀戰與擂台排隊席 ({spectators.length})
                {isDuel && (
                  <span style={{ fontSize: '0.73rem', color: '#94a3b8', fontWeight: 600, marginLeft: '8px' }}>
                    勝者留台 · 排隊者下一局自動遞補挑戰
                  </span>
                )}
              </span>

              {mySpectator && isDuel && (
                <button
                  type="button"
                  onClick={toggleQueue}
                  style={{
                    padding: '6px 14px',
                    borderRadius: '999px',
                    border: mySpectator.queued ? '1px solid #facc15' : '1px solid #06b6d4',
                    background: mySpectator.queued
                      ? 'rgba(250, 204, 21, 0.22)'
                      : 'linear-gradient(135deg, #06b6d4, #2563eb)',
                    color: mySpectator.queued ? '#fde047' : '#fff',
                    fontWeight: 800,
                    fontSize: '0.78rem',
                    cursor: 'pointer',
                  }}
                >
                  {mySpectator.queued ? '🙋 已在挑戰隊列 (點擊取消)' : '🙋 排隊上台挑戰'}
                </button>
              )}
            </div>

            {spectators.length === 0 ? (
              <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                目前尚無觀戰玩家，第 {isDuel ? '3' : '5'} 人起進房將自動入座觀戰席。
              </div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {spectators.map((sp, i) => (
                  <span
                    key={sp.username}
                    style={{
                      padding: '4px 11px',
                      borderRadius: '999px',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      background: sp.queued ? 'rgba(250, 204, 21, 0.16)' : 'rgba(30, 41, 59, 0.75)',
                      border: sp.queued ? '1px solid #facc15' : '1px solid rgba(148,163,184,0.25)',
                      color: sp.queued ? '#fde047' : '#cbd5e1',
                    }}
                  >
                    {sp.queued ? `🥊 排隊 #${i + 1}` : '👁️ 觀戰'} · {sp.nickname}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Bottom Action Bar */}
        <div
          style={{
            display: 'flex',
            gap: '10px',
            flexWrap: 'wrap',
            justifyContent: 'center',
            background: 'rgba(15, 23, 42, 0.92)',
            padding: '14px 16px',
            borderRadius: '18px',
            border: '1px solid rgba(6, 182, 212, 0.28)',
          }}
        >
          <button
            type="button"
            disabled={inviteCooldown > 0}
            onClick={inviteWorld}
            style={{
              flex: 1,
              minWidth: '175px',
              padding: '12px 16px',
              borderRadius: '13px',
              border: '1px solid rgba(250, 204, 21, 0.5)',
              background: 'rgba(250, 204, 21, 0.14)',
              color: '#fde047',
              fontWeight: 800,
              fontSize: '0.88rem',
              cursor: inviteCooldown > 0 ? 'not-allowed' : 'pointer',
              opacity: inviteCooldown > 0 ? 0.6 : 1,
            }}
          >
            {inviteCooldown > 0
              ? `📢 約戰冷卻中 (${inviteCooldown}s)`
              : '📢 發送到世界大廳約戰'}
          </button>

          {myPlayer && !isOwner && (
            <button
              type="button"
              onClick={() => {
                tetrisAudio.unlockAudio();
                toggleReady();
              }}
              style={{
                flex: 1,
                minWidth: '150px',
                padding: '12px 18px',
                borderRadius: '13px',
                border: myPlayer.ready ? '1px solid #22c55e' : 'none',
                background: myPlayer.ready
                  ? 'rgba(34, 197, 94, 0.22)'
                  : 'linear-gradient(135deg, #22c55e 0%, #059669 100%)',
                color: '#fff',
                fontWeight: 900,
                fontSize: '0.92rem',
                cursor: 'pointer',
              }}
            >
              {myPlayer.ready ? '✅ 已準備 (點擊取消)' : '✅ 準備就緒'}
            </button>
          )}

          {isOwner && (
            <button
              type="button"
              disabled={!allReady}
              onClick={() => {
                tetrisAudio.unlockAudio();
                startGame();
              }}
              style={{
                flex: 1.2,
                minWidth: '175px',
                padding: '12px 20px',
                borderRadius: '13px',
                border: 'none',
                background: allReady
                  ? 'linear-gradient(135deg, #06b6d4 0%, #2563eb 100%)'
                  : 'rgba(51, 65, 85, 0.7)',
                color: allReady ? '#ffffff' : '#94a3b8',
                fontWeight: 900,
                fontSize: '0.95rem',
                cursor: allReady ? 'pointer' : 'not-allowed',
                boxShadow: allReady ? '0 8px 24px rgba(6, 182, 212, 0.42)' : 'none',
              }}
            >
              🚀 開始對戰 {players.length < 2 ? '(需至少2人)' : !allReady ? '(等待準備)' : ''}
            </button>
          )}
        </div>
      </div>
    );
  };

  // =========================================================================
  // SPECTATOR LIVE ARENA VIEW
  // =========================================================================
  const renderSpectatorArena = () => {
    const players = roomData?.players || [];
    return (
      <div
        style={{
          width: '100%',
          maxWidth: '920px',
          margin: '0 auto',
          padding: '14px',
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
          color: '#f1f5f9',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '8px',
            background: 'rgba(15, 23, 42, 0.9)',
            padding: '10px 16px',
            borderRadius: '16px',
            border: '1px solid rgba(6, 182, 212, 0.35)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setShowRulebook(true)}
              style={{
                padding: '5px 10px',
                borderRadius: '10px',
                border: '1px solid rgba(6, 182, 212, 0.48)',
                background: 'rgba(6, 182, 212, 0.14)',
                color: '#67e8f9',
                fontWeight: 800,
                fontSize: '0.76rem',
                cursor: 'pointer',
              }}
            >
              📖 規則
            </button>
            <span
              style={{
                padding: '3px 10px',
                borderRadius: '999px',
                background: 'rgba(236, 72, 153, 0.22)',
                border: '1px solid #ec4899',
                color: '#f9a8d4',
                fontSize: '0.76rem',
                fontWeight: 800,
              }}
            >
              👁️ 即時觀戰模式
            </span>
            <span style={{ fontWeight: 800, fontSize: '0.88rem' }}>
              房號 [{roomId}] · 第 {roomData?.roundNumber || 1} 局
            </span>
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            {mySpectator && roomData?.mode === 'duel' && (
              <button
                type="button"
                onClick={toggleQueue}
                style={{
                  padding: '6px 13px',
                  borderRadius: '999px',
                  border: mySpectator.queued ? '1px solid #facc15' : '1px solid #06b6d4',
                  background: mySpectator.queued
                    ? 'rgba(250, 204, 21, 0.2)'
                    : 'rgba(6, 182, 212, 0.22)',
                  color: mySpectator.queued ? '#fde047' : '#67e8f9',
                  fontWeight: 800,
                  fontSize: '0.76rem',
                  cursor: 'pointer',
                }}
              >
                {mySpectator.queued ? '🥊 已排隊下局上台' : '🙋 排隊下局挑戰'}
              </button>
            )}
            <button
              type="button"
              onClick={handleLeaveRoom}
              style={{
                padding: '6px 12px',
                borderRadius: '10px',
                border: '1px solid rgba(148,163,184,0.3)',
                background: 'rgba(30,41,59,0.8)',
                color: '#cbd5e1',
                fontWeight: 700,
                fontSize: '0.78rem',
                cursor: 'pointer',
              }}
            >
              🚪 離開
            </button>
          </div>
        </div>

        {marginBanner && (
          <div
            style={{
              textAlign: 'center',
              padding: '7px 14px',
              borderRadius: '12px',
              background: 'rgba(127, 29, 29, 0.78)',
              border: '1px solid #ef4444',
              color: '#fecaca',
              fontWeight: 800,
              fontSize: '0.82rem',
            }}
          >
            {marginBanner}
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(auto-fit, minmax(190px, 1fr))`,
            gap: '14px',
          }}
        >
          {players.map(p => (
            <TetrisMiniBoard
              key={p.username}
              player={p}
              liveBoard={opponentBoards[p.username]}
              bestOf={roomData?.settings?.bestOf || 1}
              isHitFlashing={Boolean(hitFlashingUsers[p.username])}
              variant="spectator"
            />
          ))}
        </div>
      </div>
    );
  };

  // =========================================================================
  // DESKTOP (>= 768px): 3-COLUMN ESPORTS BATTLE LAYOUT
  // =========================================================================
  const renderDesktopBattle = () => {
    const isFFA = !sprintActive && roomData?.mode === 'ffa';
    const isDuel = !sprintActive && roomData?.mode === 'duel';
    const currentLevel = sprintActive ? sprintLevel : roomData?.settings?.startLevel || 5;

    return (
      <div
        style={{
          width: '100%',
          height: 'calc(100dvh - var(--guest-banner-height, 0px))',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          padding: '10px 16px',
          boxSizing: 'border-box',
        }}
      >
        {/* Top HUD Strip */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '8px',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              onClick={sprintActive ? exitSprintToLobby : handleLeaveRoom}
              style={{
                background: 'rgba(15, 23, 42, 0.85)',
                border: '1px solid rgba(148, 163, 184, 0.3)',
                color: '#cbd5e1',
                padding: '5px 12px',
                borderRadius: '10px',
                fontWeight: 700,
                fontSize: '0.78rem',
                cursor: 'pointer',
              }}
            >
              🚪 {sprintActive ? '結束挑戰' : '離開房間'}
            </button>

            <button
              type="button"
              onClick={() => setShowRulebook(true)}
              style={{
                background: 'rgba(6, 182, 212, 0.14)',
                border: '1px solid rgba(6, 182, 212, 0.48)',
                color: '#67e8f9',
                padding: '5px 11px',
                borderRadius: '10px',
                fontWeight: 800,
                fontSize: '0.78rem',
                cursor: 'pointer',
              }}
            >
              📖 規則書
            </button>

            <span style={{ fontWeight: 900, fontSize: '0.92rem', color: '#67e8f9' }}>
              {sprintActive
                ? '⏱️ 單人 40L 極速衝刺'
                : isDuel
                  ? `⚔️ 1v1 宿命對決 [${roomId}] · 第 ${roomData?.roundNumber || 1} 局`
                  : `🔥 4人派對大亂鬥 [${roomId}]`}
            </span>

            {marginBanner && (
              <span
                style={{
                  padding: '3px 10px',
                  borderRadius: '999px',
                  background: 'rgba(127, 29, 29, 0.88)',
                  border: '1px solid #ef4444',
                  color: '#fecaca',
                  fontSize: '0.74rem',
                  fontWeight: 800,
                }}
              >
                {marginBanner}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            {sprintActive && (
              <button
                type="button"
                onClick={() => startSprintGame(sprintLevel)}
                style={{
                  background: 'rgba(250, 204, 21, 0.16)',
                  border: '1px solid #facc15',
                  color: '#fde047',
                  padding: '5px 11px',
                  borderRadius: '10px',
                  fontWeight: 800,
                  fontSize: '0.76rem',
                  cursor: 'pointer',
                }}
              >
                🔄 重開 (R)
              </button>
            )}
            <button
              type="button"
              onClick={handleToggleMute}
              style={{
                background: 'rgba(15, 23, 42, 0.85)',
                border: '1px solid rgba(148, 163, 184, 0.3)',
                color: '#e2e8f0',
                padding: '5px 10px',
                borderRadius: '10px',
                cursor: 'pointer',
              }}
            >
              {isAnyMutedAll ? '🔇' : '🔊'}
            </button>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              style={{
                background: 'rgba(15, 23, 42, 0.85)',
                border: '1px solid rgba(6, 182, 212, 0.4)',
                color: '#67e8f9',
                padding: '5px 11px',
                borderRadius: '10px',
                fontWeight: 700,
                fontSize: '0.78rem',
                cursor: 'pointer',
              }}
            >
              ⚙️ 設定
            </button>
          </div>
        </div>

        {/* 3-Column Esports Arena */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '18px',
          }}
        >
          {/* LEFT COLUMN (200px): HOLD + LIVE STATS + FFA TARGET STRATEGY */}
          <div
            style={{
              width: '200px',
              flexShrink: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            {/* HOLD Box */}
            <div
              style={{
                background: 'rgba(15, 23, 42, 0.92)',
                border: '1px solid rgba(6, 182, 212, 0.45)',
                borderRadius: '16px',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
              }}
            >
              <div
                style={{
                  width: '100%',
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '0.72rem',
                  fontWeight: 900,
                  color: '#67e8f9',
                  letterSpacing: '1px',
                  marginBottom: '6px',
                }}
              >
                <span>HOLD</span>
                <span style={{ color: '#64748b' }}>[C / Shift]</span>
              </div>
              <PieceMiniCanvas type={hud.holdPiece} cellSize={18} dimmed={hud.holdUsed} />
            </div>

            {/* Live Telemetry Panel */}
            <div
              style={{
                background: 'rgba(15, 23, 42, 0.92)',
                border: '1px solid rgba(148, 163, 184, 0.22)',
                borderRadius: '16px',
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
              }}
            >
              {sprintActive ? (
                <>
                  <div>
                    <div style={{ fontSize: '0.68rem', color: '#94a3b8', fontWeight: 700 }}>TIME 計時</div>
                    <div
                      style={{
                        fontFamily: 'monospace',
                        fontSize: '1.45rem',
                        fontWeight: 900,
                        color: '#fde047',
                      }}
                    >
                      {formatSprintTime(sprintElapsedMs)}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.68rem', color: '#94a3b8', fontWeight: 700 }}>LINES 進度</div>
                    <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#67e8f9' }}>
                      {Math.min(40, hud.lines)} <span style={{ fontSize: '0.85rem', color: '#64748b' }}>/ 40</span>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <span style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 700 }}>ATTACK 火力</span>
                    <span style={{ fontSize: '1.15rem', fontWeight: 900, color: '#ec4899' }}>
                      {hud.attackSent}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <span style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 700 }}>LINES 消行</span>
                    <span style={{ fontSize: '1.08rem', fontWeight: 900, color: '#67e8f9' }}>
                      {hud.lines}
                    </span>
                  </div>
                </>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <span style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 700 }}>SPEED 速度</span>
                <span style={{ fontSize: '0.92rem', fontWeight: 800, color: '#fde047' }}>
                  Lv.{currentLevel}
                </span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <span style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 700 }}>COMBO 連擊</span>
                <span style={{ fontSize: '0.98rem', fontWeight: 900, color: hud.combo > 0 ? '#4ade80' : '#64748b' }}>
                  {hud.combo > 0 ? `${hud.combo}x` : '-'}
                </span>
              </div>

              {!sprintActive && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <span style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 700 }}>
                    {isFFA ? 'KO 擊殺加成' : 'BO 勝場'}
                  </span>
                  <span style={{ fontSize: '0.95rem', fontWeight: 900, color: '#facc15' }}>
                    {isFFA
                      ? `💀 ${myPlayer?.koCount || 0} (+${Math.min(2, myPlayer?.koCount || 0)})`
                      : `★ ${myPlayer?.wins || 0}`}
                  </span>
                </div>
              )}
            </div>

            {/* FFA 4 Target Lock Buttons (Keys 1~4) */}
            {isFFA && (
              <div
                style={{
                  background: 'rgba(15, 23, 42, 0.92)',
                  border: '1px solid rgba(236, 72, 153, 0.4)',
                  borderRadius: '16px',
                  padding: '10px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ fontSize: '0.7rem', fontWeight: 800, color: '#f9a8d4' }}>
                  🎯 攻擊鎖定策略 (鍵盤 1~4)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' }}>
                  {TARGET_MODES.map(tm => {
                    const active = myPlayer?.targetMode === tm.key;
                    return (
                      <button
                        key={tm.key}
                        type="button"
                        onClick={() => setTarget({ targetMode: tm.key })}
                        style={{
                          padding: '6px 4px',
                          borderRadius: '8px',
                          border: active ? '1px solid #ec4899' : '1px solid rgba(148,163,184,0.2)',
                          background: active ? 'rgba(236, 72, 153, 0.25)' : 'rgba(30, 41, 59, 0.6)',
                          color: active ? '#fbcfe8' : '#94a3b8',
                          fontSize: '0.72rem',
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        {tm.label}
                      </button>
                    );
                  })}
                </div>
                {myPlayer?.targetMode === 'manual' && (
                  <div style={{ fontSize: '0.68rem', color: '#f472b6', textAlign: 'center', fontWeight: 800 }}>
                    🎯 已手動鎖定指定對手
                  </div>
                )}
              </div>
            )}
          </div>

          {/* CENTER STAGE: 10x20 MAIN CANVAS + GARBAGE GAUGE + FLOATING CALLOUTS */}
          <div
            style={{
              position: 'relative',
              height: '100%',
              minWidth: '240px',
              maxWidth: '420px',
              flex: '0 1 380px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <TetrisCanvas
              engineRef={engineRef}
              fxRef={fxRef}
              playerUsername={username}
              incomingAlert={incomingAlert}
              isMobile={false}
              swipeEnabled={isTouchMode}
              touchSensitivity={controls.touchSensitivity}
              dropSensitivity={controls.dropSensitivity}
              onSwipeAction={handleSwipeAction}
            />

            {/* Floating Clear / Offset Callout */}
            {callout && (
              <div
                key={callout.id}
                style={{
                  position: 'absolute',
                  right: '-14px',
                  top: '28%',
                  transform: 'translateX(10%)',
                  pointerEvents: 'none',
                  textAlign: 'right',
                  zIndex: 20,
                  animation: 'tetrisFloatPop 1.1s ease-out forwards',
                }}
              >
                <div
                  style={{
                    fontSize: '1.35rem',
                    fontWeight: 900,
                    fontStyle: 'italic',
                    color: callout.color,
                    textShadow: `0 0 16px ${callout.color}, 0 2px 6px #000`,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {callout.primary}
                </div>
                {callout.secondary && (
                  <div
                    style={{
                      fontSize: '0.78rem',
                      fontWeight: 900,
                      color: '#fde047',
                      textShadow: '0 2px 6px #000',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {callout.secondary}
                  </div>
                )}
              </div>
            )}

            {/* 3-2-1-GO Countdown Overlay */}
            {countdownText && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'none',
                  zIndex: 25,
                }}
              >
                <div
                  key={countdownText}
                  style={{
                    fontSize: countdownText === 'GO!' ? '3.6rem' : '4.4rem',
                    fontWeight: 900,
                    fontStyle: 'italic',
                    color: countdownText === 'GO!' ? '#fde047' : '#67e8f9',
                    textShadow: '0 0 28px rgba(6, 182, 212, 0.9), 0 4px 12px #000',
                    animation: 'tetrisCountPop 0.45s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
                  }}
                >
                  {countdownText}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT COLUMN (240px): NEXT 4 PIECES + OPPONENT MINI BOARDS */}
          <div
            style={{
              width: '240px',
              height: '100%',
              flexShrink: 0,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              gap: '12px',
            }}
          >
            {/* NEXT 4 Pieces Stack */}
            <div
              style={{
                background: 'rgba(15, 23, 42, 0.92)',
                border: '1px solid rgba(6, 182, 212, 0.45)',
                borderRadius: '16px',
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <div
                style={{
                  width: '100%',
                  fontSize: '0.72rem',
                  fontWeight: 900,
                  color: '#67e8f9',
                  letterSpacing: '1px',
                }}
              >
                NEXT
              </div>
              {hud.nextPieces.slice(0, 4).map((pType, idx) => (
                <PieceMiniCanvas key={idx} type={pType} cellSize={idx === 0 ? 17 : 14} />
              ))}
            </div>

            {/* Opponents Section */}
            {!sprintActive && opponents.length > 0 && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  overflowY: 'auto',
                  paddingTop: '6px',
                }}
              >
                {opponents.map(opp => (
                  <TetrisMiniBoard
                    key={opp.username}
                    player={opp}
                    liveBoard={opponentBoards[opp.username]}
                    bestOf={roomData?.settings?.bestOf || 1}
                    isTarget={effectiveTargetUser === opp.username}
                    isHitFlashing={Boolean(hitFlashingUsers[opp.username])}
                    canSelectTarget={isFFA}
                    variant={isDuel ? 'duel' : 'ffa'}
                    onSelectTarget={handleSelectOpponentTarget}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  // =========================================================================
  // MOBILE (< 768px): SINGLE-FINGER ERGONOMIC BUTTONS OR UNIFIED TOUCH ARENA
  // =========================================================================
  const renderMobileBattle = () => {
    const isFFA = !sprintActive && roomData?.mode === 'ffa';
    const currentStrategyObj = TARGET_MODES.find(t => t.key === myPlayer?.targetMode);
    const dockJustify =
      controls.buttonAlign === 'left'
        ? 'flex-start'
        : controls.buttonAlign === 'right'
          ? 'flex-end'
          : 'center';

    return (
      <div
        onContextMenu={e => e.preventDefault()}
        style={{
          width: '100vw',
          height: 'calc(100dvh - var(--guest-banner-height, 0px))',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
          WebkitTouchCallout: 'none',
          boxSizing: 'border-box',
        }}
      >
        {/* 1. TOP UTILITY TOOLBAR (Separated from HOLD to prevent top-left OS/WebView overlays) */}
        <div
          style={{
            height: '36px',
            flexShrink: 0,
            padding: '0 10px',
            boxSizing: 'border-box',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'rgba(9, 13, 22, 0.94)',
            borderBottom: '1px solid rgba(148, 163, 184, 0.14)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              onClick={sprintActive ? exitSprintToLobby : handleLeaveRoom}
              aria-label="離開"
              style={{
                background: 'rgba(30, 41, 59, 0.9)',
                border: '1px solid rgba(148, 163, 184, 0.32)',
                color: '#cbd5e1',
                borderRadius: '8px',
                padding: '3px 9px',
                fontSize: '0.72rem',
                fontWeight: 800,
              }}
            >
              🚪
            </button>
            <button
              type="button"
              onClick={() => setShowRulebook(true)}
              style={{
                background: 'rgba(6, 182, 212, 0.16)',
                border: '1px solid rgba(6, 182, 212, 0.48)',
                color: '#67e8f9',
                borderRadius: '8px',
                padding: '3px 9px',
                fontSize: '0.72rem',
                fontWeight: 800,
              }}
            >
              📖 規則
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {sprintActive && (
              <button
                type="button"
                onClick={() => startSprintGame(sprintLevel)}
                style={{
                  background: 'rgba(250, 204, 21, 0.15)',
                  border: '1px solid rgba(250, 204, 21, 0.45)',
                  color: '#fde047',
                  borderRadius: '8px',
                  padding: '3px 8px',
                  fontSize: '0.7rem',
                  fontWeight: 800,
                }}
              >
                🔄 重開
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              style={{
                background: isTouchMode ? 'rgba(236, 72, 153, 0.18)' : 'rgba(6, 182, 212, 0.15)',
                border: `1px solid ${isTouchMode ? 'rgba(236, 72, 153, 0.5)' : 'rgba(6, 182, 212, 0.45)'}`,
                color: isTouchMode ? '#fbcfe8' : '#67e8f9',
                borderRadius: '8px',
                padding: '3px 8px',
                fontSize: '0.68rem',
                fontWeight: 800,
              }}
            >
              {isTouchMode ? '👆 觸控' : '🕹️ 按鍵'}
            </button>
            <button
              type="button"
              onClick={handleToggleMute}
              aria-label="靜音切換"
              style={{
                background: 'rgba(30, 41, 59, 0.9)',
                border: '1px solid rgba(148, 163, 184, 0.32)',
                color: '#e2e8f0',
                borderRadius: '8px',
                padding: '3px 8px',
                fontSize: '0.72rem',
              }}
            >
              {isAnyMutedAll ? '🔇' : '🔊'}
            </button>
            <button
              type="button"
              onClick={() => setShowSettings(true)}
              aria-label="設定"
              style={{
                background: 'rgba(30, 41, 59, 0.9)',
                border: '1px solid rgba(6, 182, 212, 0.45)',
                color: '#67e8f9',
                borderRadius: '8px',
                padding: '3px 8px',
                fontSize: '0.72rem',
              }}
            >
              ⚙️
            </button>
          </div>
        </div>

        {/* 2. HUD ROW (Canvas-rendered HOLD & NEXT labels = zero DOM text nodes for iOS selection!) */}
        <div
          style={{
            flexShrink: 0,
            minHeight: '56px',
            padding: '4px 10px',
            boxSizing: 'border-box',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            background: 'rgba(9, 13, 22, 0.78)',
            borderBottom: '1px solid rgba(148, 163, 184, 0.14)',
          }}
        >
          {/* Left: Tappable High-Clarity HOLD + Horizontal NEXT (2 pieces) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
            <button
              type="button"
              aria-label="暫存方塊"
              onPointerDown={e => {
                e.preventDefault();
                e.stopPropagation();
                triggerHold();
              }}
              style={{
                background: 'rgba(15, 23, 42, 0.94)',
                border: `1.5px solid ${hud.holdUsed ? 'rgba(148, 163, 184, 0.3)' : 'rgba(6, 182, 212, 0.65)'}`,
                borderRadius: '10px',
                padding: '3px 5px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: hud.holdUsed ? 'none' : '0 0 10px rgba(6, 182, 212, 0.18)',
                touchAction: 'none',
                cursor: 'pointer',
              }}
            >
              <PieceMiniCanvas
                type={hud.holdPiece}
                cellSize={11}
                dimmed={hud.holdUsed}
                label="HOLD"
                labelColor={hud.holdUsed ? '#64748b' : '#67e8f9'}
              />
            </button>

            <div
              style={{
                background: 'rgba(15, 23, 42, 0.92)',
                border: '1px solid rgba(148, 163, 184, 0.25)',
                borderRadius: '10px',
                padding: '3px 6px',
                display: 'flex',
                alignItems: 'center',
                gap: '3px',
              }}
            >
              {hud.nextPieces.slice(0, 2).map((pt, i) => (
                <PieceMiniCanvas
                  key={i}
                  type={pt}
                  cellSize={i === 0 ? 11 : 10}
                  label={i === 0 ? 'NEXT' : ' '}
                  labelColor="#94a3b8"
                />
              ))}
            </div>
          </div>

          {/* Right: 40L Timer OR Opponent Mini Cards */}
          {sprintActive ? (
            <div style={{ textAlign: 'right', paddingRight: '2px' }}>
              <div style={{ fontFamily: 'monospace', fontSize: '1.16rem', fontWeight: 900, color: '#fde047' }}>
                {formatSprintTime(sprintElapsedMs)}
              </div>
              <div style={{ fontSize: '0.76rem', fontWeight: 900, color: '#67e8f9' }}>
                {Math.min(40, hud.lines)} / 40 行
              </div>
            </div>
          ) : (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-end',
                gap: '3px',
                minWidth: 0,
                flex: 1,
              }}
            >
              <div style={{ display: 'flex', gap: '4px', justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                {opponents.map(opp => (
                  <TetrisMiniBoard
                    key={opp.username}
                    player={opp}
                    liveBoard={opponentBoards[opp.username]}
                    bestOf={roomData?.settings?.bestOf || 1}
                    isTarget={effectiveTargetUser === opp.username}
                    isHitFlashing={Boolean(hitFlashingUsers[opp.username])}
                    canSelectTarget={isFFA}
                    variant="mobile"
                    onSelectTarget={handleSelectOpponentTarget}
                  />
                ))}
              </div>
              {isFFA && (
                <button
                  type="button"
                  onClick={cycleMobileStrategy}
                  style={{
                    padding: '2px 8px',
                    borderRadius: '999px',
                    border: '1px solid #ec4899',
                    background: 'rgba(236, 72, 153, 0.2)',
                    color: '#fbcfe8',
                    fontSize: '0.6rem',
                    fontWeight: 800,
                  }}
                >
                  🔄 策略：{myPlayer?.targetMode === 'manual' ? '手動鎖定' : currentStrategyObj?.short || '隨機'}
                </button>
              )}
            </div>
          )}
        </div>

        {/* 3. MAIN PLAYFIELD + MUTUALLY EXCLUSIVE TOUCH ARENA OR COMPACT SINGLE-THUMB BUTTONS */}
        <div
          onPointerDown={isTouchMode ? mobileTouchGesture.onPointerDown : undefined}
          onPointerMove={isTouchMode ? mobileTouchGesture.onPointerMove : undefined}
          onPointerUp={isTouchMode ? mobileTouchGesture.onPointerUp : undefined}
          onPointerCancel={isTouchMode ? mobileTouchGesture.onPointerCancel : undefined}
          style={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            touchAction: 'none',
          }}
        >
          {/* Center 10x20 Canvas Stage */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
            }}
          >
            <TetrisCanvas
              engineRef={engineRef}
              fxRef={fxRef}
              playerUsername={username}
              incomingAlert={incomingAlert}
              isMobile
              swipeEnabled={false}
              onCellSizeChange={setMobileCellSize}
            />

            {/* Semi-transparent Upper-Middle Clear Callout */}
            {callout && (
              <div
                key={callout.id}
                style={{
                  position: 'absolute',
                  top: '24%',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  pointerEvents: 'none',
                  textAlign: 'center',
                  zIndex: 18,
                  opacity: 0.92,
                  animation: 'tetrisFloatPop 1s ease-out forwards',
                }}
              >
                <div
                  style={{
                    fontSize: '1.2rem',
                    fontWeight: 900,
                    fontStyle: 'italic',
                    color: callout.color,
                    textShadow: `0 0 14px ${callout.color}, 0 2px 6px #000`,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {callout.primary}
                </div>
                {callout.secondary && (
                  <div style={{ fontSize: '0.7rem', fontWeight: 900, color: '#fde047', textShadow: '0 2px 5px #000' }}>
                    {callout.secondary}
                  </div>
                )}
              </div>
            )}

            {/* Countdown Overlay */}
            {countdownText && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'none',
                  zIndex: 25,
                }}
              >
                <div
                  key={countdownText}
                  style={{
                    fontSize: '3.4rem',
                    fontWeight: 900,
                    fontStyle: 'italic',
                    color: countdownText === 'GO!' ? '#fde047' : '#67e8f9',
                    textShadow: '0 0 24px rgba(6, 182, 212, 0.9), 0 4px 12px #000',
                  }}
                >
                  {countdownText}
                </div>
              </div>
            )}
          </div>

          {/* 4. BOTTOM CONTROL AREA: Clean Touch Strip (Touch Mode) OR Compact Single-Thumb Gamepad (Button Mode) */}
          {isTouchMode ? (
            <div
              style={{
                height: '62px',
                flexShrink: 0,
                padding: '6px 12px 10px',
                boxSizing: 'border-box',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                background: 'linear-gradient(180deg, rgba(9, 13, 22, 0.15) 0%, rgba(15, 23, 42, 0.85) 100%)',
                borderTop: '1px dashed rgba(236, 72, 153, 0.25)',
              }}
            >
              {/* Non-intrusive Left-Corner CCW Helper Pill */}
              <button
                type="button"
                onPointerDown={e => {
                  e.preventDefault();
                  e.stopPropagation();
                  triggerRotate(-1);
                }}
                style={{
                  height: '36px',
                  padding: '0 12px',
                  borderRadius: '999px',
                  border: '1px solid rgba(168, 85, 247, 0.55)',
                  background: 'rgba(88, 28, 135, 0.28)',
                  color: '#e9d5ff',
                  fontWeight: 800,
                  fontSize: '0.74rem',
                  touchAction: 'none',
                  flexShrink: 0,
                }}
              >
                ↺ 逆轉
              </button>

              {/* Open Unobstructed Single-Finger Slide Zone Hint */}
              <div
                style={{
                  flex: 1,
                  textAlign: 'center',
                  pointerEvents: 'none',
                  color: 'rgba(148, 163, 184, 0.72)',
                  fontSize: '0.64rem',
                  fontWeight: 700,
                  lineHeight: 1.35,
                }}
              >
                <div>👆 單指觸控區（不擋棋盤）</div>
                <div style={{ color: 'rgba(244, 114, 182, 0.78)' }}>滑動移動 · 點擊旋轉 · 快甩硬降</div>
              </div>

              {/* Non-intrusive Right-Corner HOLD Helper Pill */}
              <button
                type="button"
                onPointerDown={e => {
                  e.preventDefault();
                  e.stopPropagation();
                  triggerHold();
                }}
                style={{
                  height: '36px',
                  padding: '0 12px',
                  borderRadius: '999px',
                  border: `1px solid ${hud.holdUsed ? 'rgba(148, 163, 184, 0.3)' : 'rgba(6, 182, 212, 0.65)'}`,
                  background: hud.holdUsed ? 'rgba(30, 41, 59, 0.4)' : 'rgba(22, 78, 99, 0.45)',
                  color: hud.holdUsed ? '#64748b' : '#67e8f9',
                  fontWeight: 800,
                  fontSize: '0.74rem',
                  touchAction: 'none',
                  flexShrink: 0,
                }}
              >
                🔄 暫存
              </button>
            </div>
          ) : (
            <div
              style={{
                flexShrink: 0,
                padding: '6px 12px 10px',
                boxSizing: 'border-box',
                display: 'flex',
                justifyContent: dockJustify,
                background: 'linear-gradient(180deg, rgba(9, 13, 22, 0.35) 0%, rgba(15, 23, 42, 0.96) 100%)',
                borderTop: '1px solid rgba(6, 182, 212, 0.22)',
              }}
            >
              {/* Ergonomic Single-Thumb 2-Row Compact Cluster (max 324px wide) */}
              <div
                style={{
                  width: '100%',
                  maxWidth: '324px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '7px',
                }}
              >
                {/* Row 1 (Auxiliary 35px): HOLD · CCW · HARD DROP */}
                <div style={{ display: 'flex', gap: '7px', height: '35px' }}>
                  <button
                    type="button"
                    onPointerDown={e => {
                      e.preventDefault();
                      triggerHold();
                    }}
                    style={{
                      flex: 1,
                      borderRadius: '10px',
                      border: `1px solid ${hud.holdUsed ? 'rgba(148, 163, 184, 0.28)' : 'rgba(6, 182, 212, 0.6)'}`,
                      background: hud.holdUsed ? 'rgba(30, 41, 59, 0.45)' : 'rgba(22, 78, 99, 0.45)',
                      color: hud.holdUsed ? '#64748b' : '#67e8f9',
                      fontWeight: 800,
                      fontSize: '0.75rem',
                      touchAction: 'none',
                    }}
                  >
                    🔄 暫存
                  </button>

                  <button
                    type="button"
                    onPointerDown={e => {
                      e.preventDefault();
                      triggerRotate(-1);
                    }}
                    style={{
                      flex: 1,
                      borderRadius: '10px',
                      border: '1px solid rgba(168, 85, 247, 0.6)',
                      background: 'rgba(88, 28, 135, 0.35)',
                      color: '#e9d5ff',
                      fontWeight: 800,
                      fontSize: '0.75rem',
                      touchAction: 'none',
                    }}
                  >
                    ↺ 逆轉
                  </button>

                  <button
                    type="button"
                    onPointerDown={e => {
                      e.preventDefault();
                      triggerHardDrop();
                    }}
                    style={{
                      flex: 1.25,
                      borderRadius: '10px',
                      border: '1.5px solid #facc15',
                      background: 'linear-gradient(135deg, rgba(250, 204, 21, 0.24), rgba(234, 88, 12, 0.36))',
                      color: '#fde047',
                      fontWeight: 900,
                      fontSize: '0.77rem',
                      touchAction: 'none',
                    }}
                  >
                    ⏬ 硬降
                  </button>
                </div>

                {/* Row 2 (Primary Single-Thumb Arc 48px): LEFT · SOFT DROP · RIGHT · CW ROTATE */}
                <div style={{ display: 'flex', gap: '7px', height: '48px' }}>
                  <button
                    type="button"
                    onPointerDown={e => {
                      e.preventDefault();
                      pressDirection(-1);
                    }}
                    onPointerUp={() => releaseDirection(-1)}
                    onPointerCancel={() => releaseDirection(-1)}
                    onPointerLeave={() => releaseDirection(-1)}
                    style={{
                      flex: 1.05,
                      borderRadius: '12px',
                      border: '1.5px solid rgba(6, 182, 212, 0.62)',
                      background: 'rgba(15, 23, 42, 0.92)',
                      color: '#67e8f9',
                      fontSize: '1.15rem',
                      fontWeight: 900,
                      touchAction: 'none',
                    }}
                  >
                    ⬅️
                  </button>

                  <button
                    type="button"
                    onPointerDown={e => {
                      e.preventDefault();
                      inputRef.current.softDrop = true;
                    }}
                    onPointerUp={() => {
                      inputRef.current.softDrop = false;
                    }}
                    onPointerCancel={() => {
                      inputRef.current.softDrop = false;
                    }}
                    onPointerLeave={() => {
                      inputRef.current.softDrop = false;
                    }}
                    style={{
                      flex: 0.9,
                      borderRadius: '12px',
                      border: '1px solid rgba(148, 163, 184, 0.45)',
                      background: 'rgba(30, 41, 59, 0.88)',
                      color: '#e2e8f0',
                      fontWeight: 800,
                      fontSize: '0.74rem',
                      touchAction: 'none',
                    }}
                  >
                    ⬇️ 軟降
                  </button>

                  <button
                    type="button"
                    onPointerDown={e => {
                      e.preventDefault();
                      pressDirection(1);
                    }}
                    onPointerUp={() => releaseDirection(1)}
                    onPointerCancel={() => releaseDirection(1)}
                    onPointerLeave={() => releaseDirection(1)}
                    style={{
                      flex: 1.05,
                      borderRadius: '12px',
                      border: '1.5px solid rgba(6, 182, 212, 0.62)',
                      background: 'rgba(15, 23, 42, 0.92)',
                      color: '#67e8f9',
                      fontSize: '1.15rem',
                      fontWeight: 900,
                      touchAction: 'none',
                    }}
                  >
                    ➡️
                  </button>

                  <button
                    type="button"
                    onPointerDown={e => {
                      e.preventDefault();
                      triggerRotate(1);
                    }}
                    style={{
                      flex: 1.18,
                      borderRadius: '12px',
                      border: '1.5px solid #ec4899',
                      background: 'linear-gradient(135deg, rgba(236, 72, 153, 0.36), rgba(88, 28, 135, 0.5))',
                      boxShadow: '0 0 14px rgba(236, 72, 153, 0.28)',
                      color: '#fdf2f8',
                      fontWeight: 900,
                      fontSize: '0.84rem',
                      touchAction: 'none',
                    }}
                  >
                    ↻ 順轉
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      className="tetris-root"
      onContextMenu={e => e.preventDefault()}
      style={{
        minHeight: 'calc(100dvh - var(--guest-banner-height, 0px))',
        width: '100%',
        background: 'radial-gradient(circle at 50% 15%, #111827 0%, #090d16 75%)',
        position: 'relative',
        overflowX: 'hidden',
      }}
    >
      <style>{`
        .tetris-root, .tetris-root * {
          -webkit-touch-callout: none !important;
          -webkit-user-select: none !important;
          user-select: none !important;
          -webkit-tap-highlight-color: transparent;
        }
        .tetris-root input[type="text"] {
          -webkit-user-select: text !important;
          user-select: text !important;
        }
        @keyframes tetrisDangerPulse {
          0% { box-shadow: 0 0 8px rgba(239, 68, 68, 0.35); border-color: rgba(239, 68, 68, 0.55); }
          100% { box-shadow: 0 0 20px rgba(239, 68, 68, 0.95); border-color: #ef4444; }
        }
        @keyframes tetrisFloatPop {
          0% { opacity: 0; transform: translateY(10px) scale(0.88); }
          18% { opacity: 1; transform: translateY(0) scale(1.04); }
          80% { opacity: 1; transform: translateY(-6px) scale(1); }
          100% { opacity: 0; transform: translateY(-16px) scale(0.96); }
        }
        @keyframes tetrisCountPop {
          0% { opacity: 0; transform: scale(1.7); }
          100% { opacity: 1; transform: scale(1); }
        }
        @keyframes tetrisLaserDash {
          0% { stroke-dashoffset: 320; opacity: 1; }
          80% { opacity: 1; }
          100% { stroke-dashoffset: 0; opacity: 0.15; }
        }
      `}</style>

      {/* Top Floating Toast */}
      {toast && (
        <div
          style={{
            position: 'fixed',
            top: 'calc(var(--guest-banner-height, 0px) + 12px)',
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(15, 23, 42, 0.94)',
            border: '1px solid rgba(6, 182, 212, 0.6)',
            color: '#e2e8f0',
            padding: '8px 16px',
            borderRadius: '999px',
            fontSize: '0.82rem',
            fontWeight: 700,
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.5)',
            zIndex: 1300,
            pointerEvents: 'none',
            maxWidth: '90vw',
            textAlign: 'center',
          }}
        >
          {toast}
        </div>
      )}

      {/* Fullscreen SVG Neon Attack Beams Overlay */}
      {flyingLasers.length > 0 && (
        <svg
          style={{
            position: 'fixed',
            inset: 0,
            width: '100vw',
            height: '100vh',
            pointerEvents: 'none',
            zIndex: 1050,
          }}
        >
          {flyingLasers.map(l => (
            <g key={l.id}>
              <path
                d={`M ${l.x1} ${l.y1} Q ${l.cx} ${l.cy} ${l.x2} ${l.y2}`}
                fill="none"
                stroke={l.color}
                strokeWidth={Math.min(7, 2.5 + l.lines * 0.6)}
                strokeLinecap="round"
                strokeDasharray="320"
                style={{
                  filter: `drop-shadow(0 0 10px ${l.color})`,
                  animation: 'tetrisLaserDash 0.38s ease-out forwards',
                }}
              />
            </g>
          ))}
        </svg>
      )}

      {/* Main View Switcher */}
      {!roomId && !sprintActive && (
        <TetrisLobby
          username={username}
          isConnected={isConnected}
          muted={isAnyMutedAll}
          onToggleMute={handleToggleMute}
          onCreateRoom={opts => {
            tetrisAudio.unlockAudio();
            createRoom(opts);
          }}
          onJoinRoom={id => {
            tetrisAudio.unlockAudio();
            joinRoom(id);
          }}
          onStartSprint={startSprintGame}
          onOpenSettings={() => setShowSettings(true)}
          onOpenRulebook={() => setShowRulebook(true)}
          onBackToChat={handleBackToChat}
          onRegisterUpgrade={handleGuestRegister}
        />
      )}

      {roomId && roomData?.status === 'waiting' && renderWaitingRoom()}

      {isSpectatingBattle && renderSpectatorArena()}

      {isInActivePlayView && (isMobile ? renderMobileBattle() : renderDesktopBattle())}

      {/* Overlays & Modals */}
      {renderMultiplayerResultModal()}
      {renderSprintResultModal()}
      {renderSettingsModal()}
      <TetrisRulebookModal
        open={showRulebook}
        onClose={() => setShowRulebook(false)}
        onOpenSettings={() => setShowSettings(true)}
      />
    </div>
  );
}
