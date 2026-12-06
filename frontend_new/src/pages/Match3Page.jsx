import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import useMatch3Socket from '../hooks/useMatch3Socket';
import Match3Lobby from '../components/Game/Match3Lobby';
import {
  ROWS,
  COLS,
  FRUITS,
  createSeededRng,
  isFrozenCell,
  isReefCell,
  isCellMovable,
  getRandomFruit,
  findMatchesDetailed,
  hasValidMove,
  generateInitialBoard,
  shuffleMovableCells,
  applyShellFreeze,
  applyTidalWaveReefs,
} from '../utils/match3Engine';

const ATTACK_META = {
  shell_freeze: {
    icon: '🐚',
    name: '冰封貝殼',
    desc: '將隨機冰凍 1～2 格水果！',
    color: '#0284c7',
  },
  tidal_wave: {
    icon: '🌊',
    name: '大浪來襲',
    desc: '頂部即將沖上 2 顆堅硬礁石！',
    color: '#0f766e',
  },
  crab_mischief: {
    icon: '🦀',
    name: '螃蟹搗亂',
    desc: '大螃蟹即將爬過盤面中央遮擋 2.5 秒！',
    color: '#ea580c',
  },
};

const getBeachBackgroundByTime = () => {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 10) return `url('/image/match3/bg_morning.jpg')`;
  if (hour >= 10 && hour < 16) return `url('/image/match3/bg_midday.jpg')`;
  if (hour >= 16 && hour < 19) return `url('/image/match3/bg_sunset.jpg')`;
  return `url('/image/match3/bg_night.jpg')`;
};

export default function Match3Page({ user }) {
  const navigate = useNavigate();
  const location = useLocation();

  const [nickname, setNickname] = useState(user?.email ? user.email.split('@')[0] : '玩家');
  const [score, setScore] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [liveCombo, setLiveCombo] = useState(0);
  const [grid, setGrid] = useState([]);
  const [animStates, setAnimStates] = useState({});
  const [uiSelectedCell, setUiSelectedCell] = useState(null);

  // 計時與倒數狀態
  const [timeLeft, setTimeLeft] = useState(null);
  const [countdownNum, setCountdownNum] = useState(null);
  const [graceSecondsLeft, setGraceSecondsLeft] = useState(null);
  const [inviteCooldown, setInviteCooldown] = useState(0);

  // 1v1 攻防預警與視覺干擾狀態
  const [incomingAttacks, setIncomingAttacks] = useState([]);
  const [crabActive, setCrabActive] = useState(false);
  const [battleBanner, setBattleBanner] = useState(null);
  const [copiedRoomId, setCopiedRoomId] = useState(false);

  const engineRef = useRef({ isAnimating: false, isSwiping: false, startX: 0, startY: 0 });
  const incomingAttacksRef = useRef([]);
  const pendingLandedRef = useRef([]);
  const crabTimerRef = useRef(null);
  const bannerTimerRef = useRef(null);
  const classicSubmittedRef = useRef(false);
  const scoreRef = useRef(0);
  const maxComboRef = useRef(0);

  // 音訊系統 (BGM + Web Audio SFX)
  const [isBgmPlaying, setIsBgmPlaying] = useState(false);
  const [isSfxEnabled, setIsSfxEnabled] = useState(true);
  const isSfxEnabledRef = useRef(true);
  const audioCtxRef = useRef(null);
  const sfxBufferRef = useRef(null);
  const bgmRef = useRef(new Audio('/audio/match3_bgm.mp3'));

  const showToastBanner = useCallback((text, tone = 'info', durationMs = 2400) => {
    setBattleBanner({ id: Date.now(), text, tone });
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = setTimeout(() => setBattleBanner(null), durationMs);
  }, []);

  useEffect(() => {
    incomingAttacksRef.current = incomingAttacks;
  }, [incomingAttacks]);

  const baseWsUrl = import.meta.env.VITE_WS_URL || 'ws://localhost:53840/ws';
  const wsUrl = `${baseWsUrl}?username=${encodeURIComponent(user.email)}`;

  const {
    connectionState,
    reconnect,
    startClassic,
    submitClassic,
    abortClassic,
    clearClassicState,
    createRoom,
    joinRoom,
    leaveRoom,
    broadcastInvite,
    setBattleReady,
    syncBattleScore,
    sendBattleAttack,
    sendBattleOffset,
    reportBattleDeadlock,
    requestRematch,
    syncCasualState,
    gameState: { roomId, roomData, classicSession, classicResult },
  } = useMatch3Socket(wsUrl, {
    M3_LEGACY_BACKEND_NOTICE: msg => {
      showToastBanner(msg, 'warning', 5500);
    },
    M3_CLASSIC_STARTED: data => {
      classicSubmittedRef.current = false;
      setScore(0);
      setMaxCombo(0);
      setLiveCombo(0);
      scoreRef.current = 0;
      maxComboRef.current = 0;
      setTimeLeft(data.durationSec || 90);
      setIncomingAttacks([]);
      setCrabActive(false);
    },
    M3_BATTLE_COUNTDOWN: () => {
      setScore(0);
      setMaxCombo(0);
      setLiveCombo(0);
      scoreRef.current = 0;
      maxComboRef.current = 0;
      setIncomingAttacks([]);
      pendingLandedRef.current = [];
      setCrabActive(false);
      setCountdownNum(3);
      setTimeout(() => setCountdownNum(2), 1000);
      setTimeout(() => setCountdownNum(1), 2000);
      setTimeout(() => setCountdownNum('GO!'), 2900);
      setTimeout(() => setCountdownNum(null), 3500);
    },
    M3_BATTLE_START: data => {
      setCountdownNum(null);
      setTimeLeft(data.durationSec || 90);
      showToastBanner('⚔️ 對戰開始！同種子公平開局，快發動連擊干擾對手！', 'info', 2600);
    },
    M3_BATTLE_INCOMING: data => {
      if (navigator.vibrate) navigator.vibrate([70, 35, 70]);
      setIncomingAttacks(prev => [...prev, data]);
      // 預警到期自動從畫面移除（若未抵銷，落地事件會接手處理）
      setTimeout(() => {
        setIncomingAttacks(prev => prev.filter(a => a.attackId !== data.attackId));
      }, (data.warningMs || 1500) + 150);
    },
    M3_BATTLE_ATTACK_LAND: data => {
      setIncomingAttacks(prev => prev.filter(a => a.attackId !== data.attackId));
      if (data.attackType === 'crab_mischief') {
        setCrabActive(true);
        showToastBanner(`🦀 ${data.fromNickname} 放出大螃蟹搗亂 2.5 秒！`, 'danger', 2500);
        if (crabTimerRef.current) clearTimeout(crabTimerRef.current);
        crabTimerRef.current = setTimeout(() => setCrabActive(false), 2500);
        return;
      }
      pendingLandedRef.current.push(data);
      engineRef.current.flushLandedAttacks?.();
    },
    M3_BATTLE_ATTACK_SENT: data => {
      const meta = ATTACK_META[data.attackType];
      if (meta) {
        showToastBanner(`${meta.icon} 已向對手發射【${meta.name}】！`, 'attack', 1800);
      }
    },
    M3_BATTLE_ATTACK_HIT: data => {
      const meta = ATTACK_META[data.attackType];
      if (meta) {
        showToastBanner(`💥 【${meta.name}】成功命中對手！（累計干擾 ${data.attacksLanded} 次）`, 'success', 2000);
      }
    },
    M3_BATTLE_ATTACK_OFFSET: data => {
      setIncomingAttacks(prev => prev.filter(a => a.attackId !== data.attackId));
      const meta = ATTACK_META[data.attackType];
      const isMeDefender = data.defenderName === user.email;
      showToastBanner(
        isMeDefender
          ? `🛡️ 完美抵銷！成功擋下對手的【${meta?.name || '攻擊'}】！`
          : `🛡️ 對手眼明手快，抵銷了你的【${meta?.name || '攻擊'}】！`,
        isMeDefender ? 'success' : 'warning',
        2200
      );
    },
    M3_BATTLE_OVER: () => {
      setIncomingAttacks([]);
      setCrabActive(false);
      setTimeLeft(0);
    },
    M3_OPPONENT_RECONNECTED: data => {
      showToastBanner(`✅ ${data.reconnectedNickname} 已重新連線回到戰場！`, 'success', 2200);
    },
    M3_INVITE_SENT: data => {
      showToastBanner(data.message, 'success', 2600);
      setInviteCooldown(data.cooldownSec || 15);
    },
    M3_BATTLE_NOTICE: data => {
      showToastBanner(data.message, 'warning', 2400);
    },
  });

  // 最新回呼與狀態 refs（供非同步遊戲引擎讀取，避免閉包過時）
  const roomDataRef = useRef(roomData);
  const userEmailRef = useRef(user.email);
  const nicknameRef = useRef(nickname);
  const activeModeRef = useRef('lobby');
  const isInputAllowedRef = useRef(false);
  const actionsRef = useRef({});

  const activeMode = classicSession
    ? 'classic'
    : roomId && roomData
      ? roomData.mode === 'battle'
        ? 'battle'
        : 'casual'
      : 'lobby';

  const isInputAllowed =
    (activeMode === 'classic' && !classicResult && (timeLeft === null || timeLeft > 0)) ||
    (activeMode === 'battle' && roomData?.status === 'playing') ||
    activeMode === 'casual';

  useEffect(() => {
    roomDataRef.current = roomData;
    userEmailRef.current = user.email;
    nicknameRef.current = nickname.trim() || user.email.split('@')[0];
    activeModeRef.current = activeMode;
    isInputAllowedRef.current = isInputAllowed;
    actionsRef.current = {
      submitClassic,
      syncBattleScore,
      sendBattleAttack,
      sendBattleOffset,
      reportBattleDeadlock,
      syncCasualState,
      showToastBanner,
    };
  }, [
    roomData,
    user.email,
    nickname,
    activeMode,
    isInputAllowed,
    submitClassic,
    syncBattleScore,
    sendBattleAttack,
    sendBattleOffset,
    reportBattleDeadlock,
    syncCasualState,
    showToastBanner,
  ]);

  // Web Audio 初始化
  useEffect(() => {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (AudioContextCtor) {
      audioCtxRef.current = new AudioContextCtor();
      fetch('/audio/bubble.mp3')
        .then(res => res.arrayBuffer())
        .then(buf => audioCtxRef.current?.decodeAudioData(buf))
        .then(decoded => {
          sfxBufferRef.current = decoded;
        })
        .catch(() => {
          // Ignore audio preload failure
        });
    }

    const audio = bgmRef.current;
    audio.loop = true;
    audio.volume = 0.55;

    return () => {
      audio.pause();
      audio.currentTime = 0;
      if (crabTimerRef.current) clearTimeout(crabTimerRef.current);
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  const toggleBgm = () => {
    if (isBgmPlaying) bgmRef.current.pause();
    else bgmRef.current.play().catch(() => {});
    setIsBgmPlaying(!isBgmPlaying);
  };

  const toggleSfx = () => {
    const next = !isSfxEnabled;
    setIsSfxEnabled(next);
    isSfxEnabledRef.current = next;
    if (next && audioCtxRef.current?.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
  };

  // 世界大廳「🚀 一鍵加入」路由處理
  useEffect(() => {
    if (location.state?.autoJoinRoomId && !roomId) {
      joinRoom(location.state.autoJoinRoomId, user.email.split('@')[0]);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, navigate, location.pathname, user.email, joinRoom, roomId]);

  // 隨現實時間切換海灘背景
  const [bgImage, setBgImage] = useState(getBeachBackgroundByTime());
  useEffect(() => {
    ['/image/match3/bg_morning.jpg', '/image/match3/bg_midday.jpg', '/image/match3/bg_sunset.jpg', '/image/match3/bg_night.jpg'].forEach(
      src => {
        const img = new Image();
        img.src = src;
      }
    );
    const checkBg = () => {
      setBgImage(prev => {
        const cur = getBeachBackgroundByTime();
        return prev !== cur ? cur : prev;
      });
    };
    const interval = setInterval(checkBg, 30000);
    window.addEventListener('focus', checkBg);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', checkBg);
    };
  }, []);

  // 約戰按鈕冷卻倒數
  useEffect(() => {
    if (inviteCooldown <= 0) return;
    const t = setInterval(() => setInviteCooldown(c => (c > 1 ? c - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [inviteCooldown]);

  // 經典 90 秒 / 1v1 90 秒 剩餘時間計時器
  useEffect(() => {
    if (activeMode === 'classic' && classicSession && !classicResult) {
      const endMs = classicSession.startedAt + (classicSession.durationSec || 90) * 1000;
      const tick = () => {
        const rem = Math.max(0, Math.ceil((endMs - Date.now()) / 1000));
        setTimeLeft(rem);
        if (rem === 0 && !classicSubmittedRef.current) {
          classicSubmittedRef.current = true;
          actionsRef.current.submitClassic?.({
            sessionId: classicSession.sessionId,
            score: scoreRef.current,
            maxCombo: maxComboRef.current,
            nickname: nicknameRef.current,
            finishedByDeadlock: false,
          });
        }
      };
      tick();
      const timer = setInterval(tick, 250);
      return () => clearInterval(timer);
    }

    if (activeMode === 'battle' && roomData?.status === 'playing' && roomData?.endsAt) {
      const tick = () => {
        const rem = Math.max(0, Math.ceil((roomData.endsAt - Date.now()) / 1000));
        setTimeLeft(rem);
      };
      tick();
      const timer = setInterval(tick, 250);
      return () => clearInterval(timer);
    }

    if (activeMode !== 'classic' && activeMode !== 'battle') {
      setTimeLeft(null);
    }
  }, [activeMode, classicSession, classicResult, roomData?.status, roomData?.endsAt]);

  // 1v1 對手斷線 15 秒寬限倒數
  useEffect(() => {
    const deadline = roomData?.disconnectGrace?.deadline;
    if (!deadline) {
      setGraceSecondsLeft(null);
      return;
    }
    const tick = () => {
      setGraceSecondsLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    };
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [roomData?.disconnectGrace?.deadline]);

  // 決定是否初始化/重置棋盤引擎的唯一 Key
  const activeRunKey = useMemo(() => {
    if (activeMode === 'classic' && classicSession?.sessionId) {
      return `classic:${classicSession.sessionId}:${classicSession.seed}`;
    }
    if (
      activeMode === 'battle' &&
      roomId &&
      roomData?.seed &&
      (roomData.status === 'countdown' || roomData.status === 'playing')
    ) {
      return `battle:${roomId}:${roomData.seed}`;
    }
    if (activeMode === 'casual' && roomId) {
      return `casual:${roomId}`;
    }
    return null;
  }, [activeMode, classicSession?.sessionId, classicSession?.seed, roomId, roomData?.seed, roomData?.status]);

  // =====================================================
  // 核心消消樂棋盤引擎（支援同種子 RNG、礁石、冰封、抵銷、連擊攻擊、死局偵測）
  // =====================================================
  useEffect(() => {
    if (!activeRunKey) return;

    const [runMode, , seedPart] = activeRunKey.split(':');
    const rng = seedPart ? createSeededRng(Number(seedPart)) : Math.random;
    const attackRng = createSeededRng((Number(seedPart) || Date.now()) ^ 0x5a5a5a5a);

    let board = [];
    let internalScore = 0;
    let internalMaxCombo = 0;
    let selectedCell = null;
    let isAnimating = false;
    let isDisposed = false;

    const playBubbleSfx = (pitchBoost = 0) => {
      if (!isSfxEnabledRef.current || !audioCtxRef.current || !sfxBufferRef.current) return;
      try {
        if (audioCtxRef.current.state === 'suspended') audioCtxRef.current.resume();
        const source = audioCtxRef.current.createBufferSource();
        source.buffer = sfxBufferRef.current;
        source.playbackRate.value = Math.min(1.8, 1 + pitchBoost * 0.08);
        const gainNode = audioCtxRef.current.createGain();
        gainNode.gain.value = 0.65;
        source.connect(gainNode);
        gainNode.connect(audioCtxRef.current.destination);
        source.start(0);
      } catch {
        // Ignore audio playback errors
      }
    };

    const unlockAudio = () => {
      if (audioCtxRef.current?.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
    };

    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

    const renderBoard = () => {
      if (isDisposed) return;
      setGrid(board.map(row => [...row]));
      setUiSelectedCell(selectedCell ? { ...selectedCell } : null);
      setScore(internalScore);
      setMaxCombo(internalMaxCombo);
      scoreRef.current = internalScore;
      maxComboRef.current = internalMaxCombo;
    };

    const syncProgress = () => {
      if (runMode === 'battle') {
        actionsRef.current.syncBattleScore?.(internalScore, internalMaxCombo);
      } else if (runMode === 'casual') {
        actionsRef.current.syncCasualState?.(board, internalScore);
      }
    };

    const checkDeadlockOrShuffle = () => {
      if (isDisposed || board.length === 0) return;
      if (hasValidMove(board)) return;

      const recovered = shuffleMovableCells(board, rng);
      if (recovered) {
        renderBoard();
        actionsRef.current.showToastBanner?.('🔀 盤面暫無可消步數，已自動洗牌！', 'info', 2000);
        syncProgress();
      } else if (runMode === 'battle') {
        actionsRef.current.showToastBanner?.('💀 盤面完全被封死無步可走！', 'danger', 3000);
        actionsRef.current.reportBattleDeadlock?.();
      } else if (runMode === 'classic' && !classicSubmittedRef.current) {
        classicSubmittedRef.current = true;
        actionsRef.current.submitClassic?.({
          sessionId: activeRunKey.split(':')[1],
          score: internalScore,
          maxCombo: internalMaxCombo,
          nickname: nicknameRef.current,
          finishedByDeadlock: true,
        });
      }
    };

    const flushLandedAttacks = () => {
      if (isDisposed || isAnimating || runMode !== 'battle') return;
      if (pendingLandedRef.current.length === 0) return;

      const batch = [...pendingLandedRef.current];
      pendingLandedRef.current = [];
      const impactStates = {};

      batch.forEach(atk => {
        if (atk.attackType === 'shell_freeze') {
          const frozenCells = applyShellFreeze(board, attackRng);
          frozenCells.forEach(c => {
            impactStates[`${c.r},${c.c}`] = 'impact-ice';
          });
          actionsRef.current.showToastBanner?.(
            `🐚 遭 ${atk.fromNickname} 的【冰封貝殼】命中！快在旁消除破冰！`,
            'danger',
            2200
          );
        } else if (atk.attackType === 'tidal_wave') {
          const reefCells = applyTidalWaveReefs(board, attackRng);
          reefCells.forEach(c => {
            impactStates[`${c.r},${c.c}`] = 'impact-reef';
          });
          actionsRef.current.showToastBanner?.(
            `🌊 【大浪來襲】2 顆堅硬礁石沖上盤面！相鄰消除 2 次或用炸彈擊碎！`,
            'danger',
            2500
          );
        }
      });

      if (Object.keys(impactStates).length > 0) {
        setAnimStates(prev => ({ ...prev, ...impactStates }));
        setTimeout(() => {
          if (!isDisposed) setAnimStates({});
        }, 420);
      }
      renderBoard();
      checkDeadlockOrShuffle();
    };

    const runCascade = async (initialRainbowBlast = null) => {
      let comboCount = 0;
      let crabSentThisMove = false;
      let waveData = initialRainbowBlast
        ? {
            cells: initialRainbowBlast.cells,
            maxRunLen: 5,
            has4Match: false,
            has5Match: true,
            forcedRainbow: true,
          }
        : findMatchesDetailed(board);

      let safetyCounter = 0;
      while (waveData.cells.length > 0 && safetyCounter < 25 && !isDisposed) {
        safetyCounter++;
        comboCount++;
        if (comboCount > internalMaxCombo) internalMaxCombo = comboCount;
        setLiveCombo(comboCount);

        const toDestroy = new Set();
        const toMelt = new Set();
        const toCrackReef = new Set();
        const toBreakReef = new Set();
        const queue = [];
        let stepTriggeredRainbow = Boolean(waveData.forcedRainbow);

        waveData.cells.forEach(m => {
          const v = board[m.r][m.c];
          const tColor = FRUITS.includes(v) ? v : initialRainbowBlast?.targetColor || null;
          queue.push({ r: m.r, c: m.c, triggerColor: tColor, fromBomb: Boolean(waveData.forcedRainbow) });
          toDestroy.add(`${m.r},${m.c}`);
        });

        const processed = new Set();
        const triggerDestroy = (r, c, inheritedColor, fromBomb = false) => {
          if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return;
          const key = `${r},${c}`;
          const v = board[r][c];
          if (!v) return;

          if (isFrozenCell(v)) {
            toMelt.add(key);
          } else if (isReefCell(v)) {
            // 炸彈直接粉碎礁石；一般相鄰消除扣 1 點耐久
            if (fromBomb || v === '🪨1') toBreakReef.add(key);
            else toCrackReef.add(key);
          } else if (!toDestroy.has(key)) {
            if (v === '🌈') stepTriggeredRainbow = true;
            toDestroy.add(key);
            queue.push({ r, c, triggerColor: inheritedColor, fromBomb });
          }
        };

        let qSafety = 0;
        while (queue.length > 0 && qSafety < 250) {
          qSafety++;
          const curr = queue.shift();
          const key = `${curr.r},${curr.c}`;
          if (processed.has(key)) continue;
          processed.add(key);

          const { r, c } = curr;
          const v = board[r][c];
          if (!v) continue;

          if (v === '🌈') stepTriggeredRainbow = true;
          const tColor = curr.triggerColor || (FRUITS.includes(v) ? v : null);

          const neighbors = [
            { r: r - 1, c },
            { r: r + 1, c },
            { r, c: c - 1 },
            { r, c: c + 1 },
          ];

          neighbors.forEach(n => {
            if (n.r < 0 || n.r >= ROWS || n.c < 0 || n.c >= COLS) return;
            const nVal = board[n.r][n.c];
            if (!nVal) return;
            const nKey = `${n.r},${n.c}`;
            if (isFrozenCell(nVal)) {
              toMelt.add(nKey);
            } else if (isReefCell(nVal)) {
              if (nVal === '🪨1') toBreakReef.add(nKey);
              else toCrackReef.add(nKey);
            } else if (['🥥', '🌊', '🌈'].includes(nVal)) {
              triggerDestroy(n.r, n.c, tColor, true);
            }
          });

          if (v === '🥥') {
            for (let dr = -1; dr <= 1; dr++) {
              for (let dc = -1; dc <= 1; dc++) triggerDestroy(r + dr, c + dc, tColor, true);
            }
          } else if (v === '🌊') {
            for (let i = 0; i < ROWS; i++) triggerDestroy(i, c, tColor, true);
            for (let i = 0; i < COLS; i++) triggerDestroy(r, i, tColor, true);
          } else if (v === '🌈') {
            const targetColor = tColor || FRUITS[Math.floor(rng() * FRUITS.length)];
            for (let rr = 0; rr < ROWS; rr++) {
              for (let cc = 0; cc < COLS; cc++) {
                const cellV = board[rr][cc];
                if (cellV === targetColor) triggerDestroy(rr, cc, targetColor, true);
                else if (cellV === `🧊${targetColor}`) toMelt.add(`${rr},${cc}`);
              }
            }
          }
        }

        // 破冰／礁石損壞與直接摧毀衝突清理
        toBreakReef.forEach(k => toCrackReef.delete(k));
        toMelt.forEach(k => toDestroy.delete(k));
        toCrackReef.forEach(k => toDestroy.delete(k));

        // 計算本波積分（連擊與 4/5 消額外獎勵）
        const basePoints =
          toDestroy.size * 10 + toMelt.size * 8 + toCrackReef.size * 10 + toBreakReef.size * 18;
        const lengthBonus = waveData.maxRunLen >= 5 ? 60 : waveData.maxRunLen === 4 ? 25 : 0;
        const comboMultiplier = 1 + (comboCount - 1) * 0.25;
        internalScore += Math.round((basePoints + lengthBonus) * comboMultiplier);

        // 1v1 攻防抵銷與干擾發射
        if (runMode === 'battle') {
          const canCounter = waveData.maxRunLen >= 4 || comboCount >= 3 || stepTriggeredRainbow;
          if (canCounter && incomingAttacksRef.current.length > 0) {
            const oldest = incomingAttacksRef.current[0];
            actionsRef.current.sendBattleOffset?.(oldest.attackId);
          } else {
            if (comboCount >= 5 && !crabSentThisMove) {
              crabSentThisMove = true;
              actionsRef.current.sendBattleAttack?.('crab_mischief', comboCount, waveData.maxRunLen);
            } else if (waveData.maxRunLen >= 5 || stepTriggeredRainbow) {
              actionsRef.current.sendBattleAttack?.('tidal_wave', comboCount, waveData.maxRunLen);
            } else if (waveData.maxRunLen === 4 || comboCount === 3 || comboCount === 4) {
              actionsRef.current.sendBattleAttack?.('shell_freeze', comboCount, waveData.maxRunLen);
            }
          }
        }

        playBubbleSfx(comboCount - 1);
        setScore(internalScore);
        setMaxCombo(internalMaxCombo);
        scoreRef.current = internalScore;
        maxComboRef.current = internalMaxCombo;

        const nextAnims = {};
        toDestroy.forEach(k => {
          nextAnims[k] = 'matched';
        });
        toBreakReef.forEach(k => {
          nextAnims[k] = 'matched';
        });
        toMelt.forEach(k => {
          nextAnims[k] = 'melted';
        });
        toCrackReef.forEach(k => {
          nextAnims[k] = 'melted';
        });
        setAnimStates(nextAnims);

        await sleep(150);
        if (isDisposed) return;

        toDestroy.forEach(k => {
          const [r, c] = k.split(',').map(Number);
          board[r][c] = null;
        });
        toBreakReef.forEach(k => {
          const [r, c] = k.split(',').map(Number);
          board[r][c] = null;
        });
        toCrackReef.forEach(k => {
          const [r, c] = k.split(',').map(Number);
          if (board[r][c] === '🪨2') board[r][c] = '🪨1';
        });
        toMelt.forEach(k => {
          const [r, c] = k.split(',').map(Number);
          if (isFrozenCell(board[r][c])) {
            board[r][c] = board[r][c].replace('🧊', '');
          }
        });

        // 5 消獎勵：若為純水果 5 連消，於中間生成一顆彩虹冰沙 🌈
        if (waveData.maxRunLen >= 5 && !waveData.forcedRainbow && waveData.cells.length > 0) {
          const centerCell = waveData.cells[Math.floor(waveData.cells.length / 2)];
          if (centerCell && board[centerCell.r][centerCell.c] === null) {
            board[centerCell.r][centerCell.c] = '🌈';
          }
        }

        setAnimStates({});
        renderBoard();

        // 重力下落補齊（使用確定性 rng，1v1 雙方完全一致；1v1 不隨機天降冰塊，冰塊統一由貝殼攻擊產生）
        const allowRandomIce = runMode !== 'battle';
        for (let c = 0; c < COLS; c++) {
          let emptySlots = 0;
          for (let r = ROWS - 1; r >= 0; r--) {
            if (board[r][c] === null) {
              emptySlots++;
            } else if (emptySlots > 0) {
              board[r + emptySlots][c] = board[r][c];
              board[r][c] = null;
            }
          }
          for (let r = 0; r < emptySlots; r++) {
            board[r][c] = getRandomFruit(rng, false, allowRandomIce);
          }
        }

        await sleep(185);
        if (isDisposed) return;
        renderBoard();
        syncProgress();

        waveData = findMatchesDetailed(board);
        if (waveData.cells.length > 0) await sleep(75);
      }

      setTimeout(() => {
        if (!isDisposed) setLiveCombo(0);
      }, 650);
    };

    const handleCellClick = async (r, c) => {
      unlockAudio();
      if (!isInputAllowedRef.current || isAnimating || isDisposed) return;

      // 不可點選冰封或礁石作為移動對象
      if (!isCellMovable(board[r][c])) {
        selectedCell = null;
        renderBoard();
        return;
      }

      if (!selectedCell) {
        selectedCell = { r, c };
        renderBoard();
        return;
      }

      if (selectedCell.r === r && selectedCell.c === c) {
        selectedCell = null;
        renderBoard();
        return;
      }

      const r1 = selectedCell.r;
      const c1 = selectedCell.c;
      if (!isCellMovable(board[r1][c1])) {
        selectedCell = { r, c };
        renderBoard();
        return;
      }

      const isAdjacent = Math.abs(r1 - r) + Math.abs(c1 - c) === 1;
      if (!isAdjacent) {
        selectedCell = { r, c };
        renderBoard();
        return;
      }

      isAnimating = true;
      engineRef.current.isAnimating = true;
      selectedCell = null;

      try {
        const v1 = board[r1][c1];
        const v2 = board[r][c];

        // 支援直接拖曳「🌈 彩虹冰沙」與任意水果交換引爆全場同色！
        const isRainbowSwap =
          (v1 === '🌈' && FRUITS.includes(v2)) || (v2 === '🌈' && FRUITS.includes(v1));

        [board[r1][c1], board[r][c]] = [board[r][c], board[r1][c1]];
        renderBoard();
        await sleep(190);
        if (isDisposed) return;

        if (isRainbowSwap) {
          const targetColor = v1 === '🌈' ? v2 : v1;
          await runCascade({
            cells: [
              { r: r1, c: c1 },
              { r, c },
            ],
            targetColor,
          });
        } else {
          const found = findMatchesDetailed(board);
          if (found.cells.length > 0) {
            await runCascade();
          } else {
            [board[r1][c1], board[r][c]] = [board[r][c], board[r1][c1]];
            renderBoard();
          }
        }
      } catch (error) {
        console.error('消消樂引擎恢復:', error);
      } finally {
        isAnimating = false;
        engineRef.current.isAnimating = false;
        if (!isDisposed) {
          flushLandedAttacks();
          checkDeadlockOrShuffle();
        }
      }
    };

    engineRef.current.handleCellClick = handleCellClick;
    engineRef.current.flushLandedAttacks = flushLandedAttacks;
    engineRef.current.handleSwipe = (r, c, tr, tc) => {
      unlockAudio();
      if (!isInputAllowedRef.current || isAnimating || isDisposed) return;
      if (!isCellMovable(board[r][c]) || !isCellMovable(board[tr][tc])) return;
      selectedCell = { r, c };
      renderBoard();
      handleCellClick(tr, tc);
    };

    // 初始化盤面（休閒模式優先恢復斷線前的殘局；經典/1v1 一律使用伺服器下發種子開局）
    if (runMode === 'casual') {
      const latestRoom = roomDataRef.current;
      const me = latestRoom?.players?.find(p => p.name === userEmailRef.current);
      if (me?.board && me.board.length === ROWS) {
        board = me.board.map(row => [...row]);
        internalScore = me.score || 0;
        renderBoard();
      } else {
        board = generateInitialBoard(rng);
        renderBoard();
        syncProgress();
      }
    } else {
      board = generateInitialBoard(rng);
      renderBoard();
    }

    return () => {
      isDisposed = true;
    };
  }, [activeRunKey]);

  const handleExitToLobby = () => {
    if (activeMode === 'classic') {
      abortClassic();
    } else if (roomId) {
      leaveRoom();
    }
    setIncomingAttacks([]);
    setCrabActive(false);
    setCountdownNum(null);
    setBattleBanner(null);
  };

  const handleGuestRegister = () => {
    abortClassic();
    localStorage.removeItem('user');
    window.location.href = '/register';
  };

  const handleCopyRoomId = () => {
    if (!roomId) return;
    navigator.clipboard?.writeText(roomId).catch(() => {});
    setCopiedRoomId(true);
    setTimeout(() => setCopiedRoomId(false), 1800);
  };

  // =====================================================
  // 大廳視圖 (Lobby)
  // =====================================================
  if (activeMode === 'lobby') {
    return (
      <div
        style={{
          minHeight: 'calc(100dvh - var(--guest-banner-height, 0px))',
          background: `${bgImage} center/cover no-repeat`,
          transition: 'background 1.5s ease-in-out',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          padding: '16px',
        }}
      >
        <Match3Lobby
          onStartClassic={nick => startClassic(nick)}
          onCreateRoom={(nick, mode, shouldBroadcast) => createRoom(nick, mode, shouldBroadcast)}
          onJoinRoom={(id, nick) => joinRoom(id, nick)}
          onBack={() => navigate('/')}
          username={user.email}
          nickname={nickname}
          onNicknameChange={setNickname}
          connectionState={connectionState}
          onReconnect={reconnect}
        />
      </div>
    );
  }

  // 1v1 雙方玩家資料計算
  const battleMe = roomData?.players?.find(p => p.name === user.email);
  const battleOpponent = roomData?.players?.find(p => p.name !== user.email);
  const myBattleScore = activeMode === 'battle' ? Math.max(score, battleMe?.score || 0) : score;
  const oppBattleScore = battleOpponent?.score || 0;
  const scoreDiff = myBattleScore - oppBattleScore;
  const totalCombined = myBattleScore + oppBattleScore;
  const myBarPct = totalCombined > 0 ? Math.max(12, Math.min(88, (myBattleScore / totalCombined) * 100)) : 50;

  const activeWarning = incomingAttacks[0] || null;
  const warningMeta = activeWarning ? ATTACK_META[activeWarning.attackType] : null;

  const getFinishReasonLabel = reason => {
    if (reason === 'deadlock_ko') return '⚡ 盤面完全封死 — 提前 KO 決勝！';
    if (reason === 'disconnect_forfeit') return '📡 對手斷線超過 15 秒，自動判定勝負';
    if (reason === 'opponent_left') return '🚪 對手已提前離開對戰房間';
    return '⏱️ 90 秒攻防戰時間到，積分決算！';
  };

  return (
    <div
      style={{
        position: 'fixed',
        top: 'var(--guest-banner-height, 0px)',
        left: 0,
        right: 0,
        bottom: 0,
        overflow: 'hidden',
        touchAction: 'none',
        background: `${bgImage} center/cover no-repeat`,
        transition: 'background 1.5s ease-in-out',
        fontFamily: "'Inter', 'Noto Sans TC', 'Noto Color Emoji', sans-serif",
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'flex-start',
        color: '#1e293b',
      }}
    >
      <style>{`
        .m3-action-btn {
          background: rgba(15, 23, 42, 0.42);
          backdrop-filter: blur(10px);
          -webkit-backdrop-filter: blur(10px);
          border: 1.5px solid rgba(255, 255, 255, 0.55);
          border-radius: 11px;
          padding: 6px 12px;
          color: #fff;
          font-weight: 800;
          cursor: pointer;
          font-size: 0.84rem;
          text-shadow: 0 1px 3px rgba(0,0,0,0.4);
          transition: background 0.18s, transform 0.12s;
        }
        .m3-action-btn:hover { background: rgba(15, 23, 42, 0.62); }
        .m3-topbar {
          width: 100%;
          max-width: 540px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 10px 12px 6px;
          z-index: 60;
        }
        .m3-hud-card {
          width: calc(100% - 24px);
          max-width: 470px;
          background: rgba(255, 255, 255, 0.88);
          backdrop-filter: blur(14px);
          -webkit-backdrop-filter: blur(14px);
          border: 1.5px solid rgba(255, 255, 255, 0.85);
          border-radius: 18px;
          padding: 10px 14px;
          box-shadow: 0 10px 28px rgba(15, 23, 42, 0.18);
          margin-bottom: 10px;
          z-index: 40;
        }
        .m3-board-shell {
          position: relative;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
        #game-board {
          display: grid;
          grid-template-columns: repeat(8, 48px);
          grid-template-rows: repeat(8, 48px);
          gap: 6px;
          padding: 12px;
          background: rgba(255, 255, 255, 0.36);
          backdrop-filter: blur(10px);
          -webkit-backdrop-filter: blur(10px);
          transform: translateZ(0);
          border-radius: 22px;
          border: 2px solid rgba(255, 255, 255, 0.7);
          box-shadow: 0 18px 40px rgba(15, 23, 42, 0.25), inset 0 0 20px rgba(255, 255, 255, 0.5);
        }
        .cell {
          position: relative;
          width: 48px;
          height: 48px;
          background: linear-gradient(135deg, rgba(255,255,255,0.92) 0%, rgba(255,255,255,0.68) 100%);
          border-radius: 12px;
          display: flex;
          justify-content: center;
          align-items: center;
          font-size: 31px;
          cursor: pointer;
          user-select: none;
          transition: transform 0.18s cubic-bezier(0.175, 0.885, 0.32, 1.275);
          will-change: transform;
          box-shadow: 0 4px 6px rgba(0,0,0,0.1), inset 0 -2px 4px rgba(0,0,0,0.05);
          border: 1px solid rgba(255,255,255,0.85);
        }
        .cell:active { transform: scale(0.92); }
        .cell.selected {
          background: #fff;
          transform: scale(1.13);
          box-shadow: 0 0 18px #fcd34d, inset 0 0 8px #f59e0b;
          border: 2px solid #f59e0b;
          z-index: 10;
        }
        .cell.matched { animation: popOut 0.18s forwards; }
        @keyframes popOut {
          0% { transform: scale(1); opacity: 1; }
          50% { transform: scale(1.35); opacity: 0.8; filter: brightness(1.4); }
          100% { transform: scale(0); opacity: 0; }
        }
        .cell.frozen {
          background: linear-gradient(135deg, rgba(165, 243, 252, 0.94) 0%, rgba(56, 189, 248, 0.78) 100%);
          border: 2px solid #0284c7 !important;
          box-shadow: inset 0 0 10px rgba(255,255,255,0.9);
          cursor: not-allowed;
        }
        .cell.frozen::after {
          content: '❄️';
          position: absolute;
          top: -5px;
          right: -5px;
          font-size: 0.95rem;
          filter: drop-shadow(0 2px 2px rgba(0,0,0,0.35));
        }
        .cell.reef-2 {
          background: linear-gradient(145deg, #475569 0%, #1e293b 100%);
          border: 2px solid #94a3b8 !important;
          box-shadow: inset 0 2px 6px rgba(255,255,255,0.2), 0 4px 8px rgba(0,0,0,0.35);
          cursor: not-allowed;
          font-size: 26px;
        }
        .cell.reef-1 {
          background: linear-gradient(145deg, #78716c 0%, #44403c 100%);
          border: 2px dashed #fbbf24 !important;
          box-shadow: inset 0 0 10px rgba(251, 191, 36, 0.35);
          cursor: not-allowed;
          font-size: 26px;
        }
        .reef-hp-badge {
          position: absolute;
          bottom: 2px;
          right: 3px;
          font-size: 0.65rem;
          font-weight: 900;
          color: #fef08a;
          background: rgba(0,0,0,0.65);
          padding: 0 4px;
          border-radius: 6px;
          line-height: 1.3;
        }
        .cell.special-bomb {
          animation: pulseBomb 1.4s infinite;
          border: 2px solid #f43f5e !important;
          box-shadow: 0 0 14px rgba(244, 63, 94, 0.55);
        }
        .cell.impact-ice { animation: impactShake 0.4s ease; box-shadow: 0 0 20px #38bdf8; }
        .cell.impact-reef { animation: impactShake 0.4s ease; box-shadow: 0 0 22px #f97316; }
        .cell.melted { animation: meltIce 0.18s forwards; }
        @keyframes meltIce { 100% { filter: brightness(1.6); } }
        @keyframes pulseBomb {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.06); }
        }
        @keyframes impactShake {
          0%, 100% { transform: translateX(0); }
          25% { transform: translateX(-4px) scale(1.1); }
          75% { transform: translateX(4px) scale(1.1); }
        }
        @keyframes dangerEdgePulse {
          0%, 100% { box-shadow: inset 0 0 40px rgba(225, 29, 72, 0.55); }
          50% { box-shadow: inset 0 0 85px rgba(225, 29, 72, 0.92); }
        }
        @keyframes warnShrink {
          from { width: 100%; }
          to { width: 0%; }
        }
        @keyframes crabScuttle {
          0% { transform: translate(-24px, 0) rotate(-8deg) scale(1); }
          25% { transform: translate(18px, -8px) rotate(10deg) scale(1.12); }
          50% { transform: translate(-14px, 10px) rotate(-10deg) scale(1.05); }
          75% { transform: translate(20px, -4px) rotate(8deg) scale(1.15); }
          100% { transform: translate(-24px, 0) rotate(-8deg) scale(1); }
        }
        @keyframes countdownPop {
          0% { transform: scale(2.1); opacity: 0; }
          30% { transform: scale(1); opacity: 1; }
          85% { transform: scale(1.05); opacity: 1; }
          100% { transform: scale(0.8); opacity: 0; }
        }
        @keyframes timerDanger {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.1); }
        }
        @media (max-width: 480px) {
          .m3-action-btn { padding: 5px 9px; font-size: 0.76rem; }
          .m3-hud-card { padding: 8px 10px; margin-bottom: 8px; }
          #game-board {
            grid-template-columns: repeat(8, 10.6vw);
            grid-template-rows: repeat(8, 10.6vw);
            gap: 1.4vw;
            padding: 2.6vw;
            border-radius: 16px;
          }
          .cell { width: 100%; height: 100%; font-size: 7.2vw; border-radius: 8px; }
          .cell.reef-2, .cell.reef-1 { font-size: 6vw; }
        }
      `}</style>

      {/* 來襲攻擊時的畫面邊緣紅光脈衝層 */}
      {activeWarning && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 80,
            animation: 'dangerEdgePulse 0.55s ease-in-out infinite',
          }}
        />
      )}

      {/* 頂部功能按鈕列 */}
      <div className="m3-topbar">
        <button type="button" onClick={handleExitToLobby} className="m3-action-btn">
          ← 返回模式選單
        </button>
        <div style={{ display: 'flex', gap: '6px' }}>
          <button type="button" onClick={toggleSfx} className="m3-action-btn">
            {isSfxEnabled ? '✨ 音效開' : '🔇 音效關'}
          </button>
          <button type="button" onClick={toggleBgm} className="m3-action-btn">
            {isBgmPlaying ? '🔊 音樂開' : '🔈 音樂關'}
          </button>
        </div>
      </div>

      {/* ================= 1. 經典 90 秒刷榜賽 HUD ================= */}
      {activeMode === 'classic' && (
        <div className="m3-hud-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontSize: '0.72rem', fontWeight: 800, color: '#0f766e' }}>🏆 經典 90 秒刷榜賽</div>
              <div style={{ fontSize: '1.65rem', fontWeight: 900, color: '#ea580c', lineHeight: 1.15 }}>
                {score.toLocaleString()}
                <span style={{ fontSize: '0.76rem', color: '#64748b', marginLeft: '5px' }}>分</span>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {liveCombo >= 2 && (
                <div
                  style={{
                    background: 'linear-gradient(135deg, #f97316, #e11d48)',
                    color: '#fff',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    fontSize: '0.82rem',
                    fontWeight: 900,
                  }}
                >
                  🔥 {liveCombo} COMBO!
                </div>
              )}
              <div
                style={{
                  background: timeLeft !== null && timeLeft <= 10 ? '#fee2e2' : '#f1f5f9',
                  color: timeLeft !== null && timeLeft <= 10 ? '#dc2626' : '#0f172a',
                  border: `2px solid ${timeLeft !== null && timeLeft <= 10 ? '#ef4444' : '#cbd5e1'}`,
                  padding: '6px 14px',
                  borderRadius: '14px',
                  fontWeight: 900,
                  fontSize: '1.15rem',
                  animation: timeLeft !== null && timeLeft <= 10 && timeLeft > 0 ? 'timerDanger 0.7s infinite' : 'none',
                }}
              >
                ⏱️ {timeLeft ?? 90}s
              </div>
            </div>
          </div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              marginTop: '6px',
              fontSize: '0.73rem',
              color: '#64748b',
              fontWeight: 700,
            }}
          >
            <span>🔥 本局最高連擊：{maxCombo} Combo</span>
            <span>🌈 提示：可直接拖曳彩虹冰沙引爆同色水果</span>
          </div>
        </div>
      )}

      {/* ================= 2. 1v1 攻防對決 Battle HUD（分數拔河條 + 預警） ================= */}
      {activeMode === 'battle' && (
        <div className="m3-hud-card">
          {/* 雙方分數與倒數 */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <div style={{ textAlign: 'left', minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontSize: '0.74rem',
                  fontWeight: 800,
                  color: '#0f766e',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                ⭐ {battleMe?.nickname || nickname} (你)
              </div>
              <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#059669', lineHeight: 1.15 }}>
                {myBattleScore.toLocaleString()}
              </div>
            </div>

            <div style={{ textAlign: 'center', flexShrink: 0 }}>
              <div
                style={{
                  background: timeLeft !== null && timeLeft <= 10 ? '#fee2e2' : '#0f172a',
                  color: timeLeft !== null && timeLeft <= 10 ? '#dc2626' : '#fcd34d',
                  padding: '4px 12px',
                  borderRadius: '999px',
                  fontWeight: 900,
                  fontSize: '1rem',
                  animation: timeLeft !== null && timeLeft <= 10 && timeLeft > 0 ? 'timerDanger 0.7s infinite' : 'none',
                }}
              >
                ⏱️ {timeLeft ?? 90}s
              </div>
              <div
                style={{
                  fontSize: '0.7rem',
                  fontWeight: 800,
                  marginTop: '3px',
                  color: scoreDiff > 0 ? '#059669' : scoreDiff < 0 ? '#e11d48' : '#64748b',
                }}
              >
                {scoreDiff > 0
                  ? `領先 +${scoreDiff.toLocaleString()}`
                  : scoreDiff < 0
                    ? `落後 ${scoreDiff.toLocaleString()}`
                    : '勢均力敵 平手'}
              </div>
            </div>

            <div style={{ textAlign: 'right', minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontSize: '0.74rem',
                  fontWeight: 800,
                  color: '#be123c',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {battleOpponent ? `🔥 ${battleOpponent.nickname}` : '等待對手...'}
              </div>
              <div style={{ fontSize: '1.35rem', fontWeight: 900, color: '#e11d48', lineHeight: 1.15 }}>
                {oppBattleScore.toLocaleString()}
              </div>
            </div>
          </div>

          {/* 分數拔河條 (Tug-of-War Bar) */}
          <div
            style={{
              height: '10px',
              borderRadius: '999px',
              background: '#fecdd3',
              overflow: 'hidden',
              display: 'flex',
              marginTop: '8px',
              boxShadow: 'inset 0 1px 3px rgba(0,0,0,0.15)',
            }}
          >
            <div
              style={{
                width: `${myBarPct}%`,
                background: 'linear-gradient(90deg, #10b981 0%, #0ea5e9 100%)',
                transition: 'width 0.35s cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            />
            <div style={{ width: '2px', background: '#ffffff', flexShrink: 0 }} />
            <div
              style={{
                flex: 1,
                background: 'linear-gradient(90deg, #f97316 0%, #e11d48 100%)',
              }}
            />
          </div>

          {/* 即時連擊與干擾小數據 */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: '6px',
              fontSize: '0.72rem',
              fontWeight: 700,
              color: '#475569',
            }}
          >
            <span>🔥 最高連擊: {Math.max(maxCombo, battleMe?.maxCombo || 0)}</span>
            <span>🐚 已干擾: {battleMe?.attacksLanded || 0}</span>
            <span>🛡️ 抵銷: {battleMe?.attacksOffset || 0}</span>
            {liveCombo >= 2 && (
              <span style={{ color: '#ea580c', fontWeight: 900 }}>⚡ {liveCombo} COMBO!</span>
            )}
          </div>

          {/* 1.5 秒攻防預警條 + 抵銷提示 */}
          {activeWarning && warningMeta && (
            <div
              style={{
                marginTop: '8px',
                padding: '7px 10px',
                borderRadius: '11px',
                background: 'linear-gradient(135deg, #fff1f2 0%, #ffe4e6 100%)',
                border: '1.5px solid #fb7185',
                textAlign: 'left',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem', fontWeight: 900, color: '#be123c' }}>
                <span>
                  ⚠️ 對手發動 {warningMeta.icon} {warningMeta.name}！
                  {activeWarning.combo >= 3 ? ` (${activeWarning.combo} Combo)` : ''}
                </span>
                <span style={{ color: '#0369a1' }}>🛡️ 4消/3連擊抵銷</span>
              </div>
              <div style={{ height: '5px', background: '#fecdd3', borderRadius: '999px', overflow: 'hidden', marginTop: '5px' }}>
                <div
                  key={activeWarning.attackId}
                  style={{
                    height: '100%',
                    background: 'linear-gradient(90deg, #e11d48, #f97316)',
                    animation: `warnShrink ${activeWarning.warningMs || 1500}ms linear forwards`,
                  }}
                />
              </div>
            </div>
          )}

          {/* 對手斷線 15 秒寬限條 */}
          {roomData?.disconnectGrace && (
            <div
              style={{
                marginTop: '8px',
                padding: '7px 10px',
                borderRadius: '10px',
                background: '#fef3c7',
                border: '1px solid #f59e0b',
                color: '#92400e',
                fontSize: '0.78rem',
                fontWeight: 800,
              }}
            >
              📡 {roomData.disconnectGrace.nickname} 連線不穩，等待重連（{graceSecondsLeft ?? 15}s）... 超時將判定你獲勝！
            </div>
          )}
        </div>
      )}

      {/* ================= 3. 休閒無盡模式 HUD ================= */}
      {activeMode === 'casual' && (
        <div className="m3-hud-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#0f766e' }}>
                🌴 休閒無盡房 · ID: <span style={{ color: '#ea580c' }}>{roomId}</span>
              </div>
              <div style={{ fontSize: '1.5rem', fontWeight: 900, color: '#ea580c' }}>
                {score.toLocaleString()} <span style={{ fontSize: '0.76rem', color: '#64748b' }}>分</span>
              </div>
            </div>
            {roomData?.players?.length > 1 && (
              <div style={{ textAlign: 'right', fontSize: '0.76rem', color: '#334155', maxHeight: '56px', overflowY: 'auto' }}>
                {[...roomData.players]
                  .sort((a, b) => b.score - a.score)
                  .slice(0, 3)
                  .map((p, i) => (
                    <div key={p.name} style={{ fontWeight: p.name === user.email ? 900 : 600 }}>
                      {i + 1}. {p.nickname}: {p.score}
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 即時戰況浮動快報 Toast */}
      {battleBanner && (
        <div
          key={battleBanner.id}
          style={{
            position: 'fixed',
            bottom: '18px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 110,
            padding: '9px 18px',
            borderRadius: '999px',
            fontWeight: 800,
            fontSize: '0.84rem',
            color: '#ffffff',
            background:
              battleBanner.tone === 'danger'
                ? 'rgba(225, 29, 72, 0.92)'
                : battleBanner.tone === 'success'
                  ? 'rgba(5, 150, 105, 0.92)'
                  : battleBanner.tone === 'attack'
                    ? 'rgba(234, 88, 12, 0.92)'
                    : 'rgba(15, 23, 42, 0.88)',
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.3)',
            maxWidth: '90vw',
            textAlign: 'center',
            pointerEvents: 'none',
          }}
        >
          {battleBanner.text}
        </div>
      )}

      {/* ================= 8x8 完整主遊戲棋盤 ================= */}
      {grid.length > 0 && (
        <div className="m3-board-shell">
          <div id="game-board">
            {grid.map((row, r) =>
              row.map((val, c) => {
                const key = `${r},${c}`;
                const isSelected = uiSelectedCell && uiSelectedCell.r === r && uiSelectedCell.c === c;
                const animState = animStates[key];

                let displayVal = val || '';
                let classes = 'cell';
                let reefHp = null;

                if (isFrozenCell(displayVal)) {
                  displayVal = displayVal.replace('🧊', '');
                  classes += ' frozen';
                } else if (displayVal === '🪨2') {
                  displayVal = '🪨';
                  reefHp = 2;
                  classes += ' reef-2';
                } else if (displayVal === '🪨1') {
                  displayVal = '🪨';
                  reefHp = 1;
                  classes += ' reef-1';
                } else if (['🥥', '🌊', '🌈'].includes(displayVal)) {
                  classes += ' special-bomb';
                }

                if (isSelected) classes += ' selected';
                if (animState) classes += ` ${animState}`;

                return (
                  <div
                    key={key}
                    className={classes}
                    onClick={() => {
                      if (!engineRef.current.isSwiping && engineRef.current.handleCellClick) {
                        engineRef.current.handleCellClick(r, c);
                      }
                    }}
                    onTouchStart={e => {
                      if (engineRef.current.isAnimating) return;
                      engineRef.current.startX = e.touches[0].clientX;
                      engineRef.current.startY = e.touches[0].clientY;
                      engineRef.current.isSwiping = false;
                    }}
                    onTouchEnd={e => {
                      if (engineRef.current.isAnimating) return;
                      const diffX = e.changedTouches[0].clientX - engineRef.current.startX;
                      const diffY = e.changedTouches[0].clientY - engineRef.current.startY;
                      if (Math.abs(diffX) > 26 || Math.abs(diffY) > 26) {
                        engineRef.current.isSwiping = true;
                        let targetR = r;
                        let targetC = c;
                        if (Math.abs(diffX) > Math.abs(diffY)) targetC = diffX > 0 ? c + 1 : c - 1;
                        else targetR = diffY > 0 ? r + 1 : r - 1;

                        if (targetR >= 0 && targetR < ROWS && targetC >= 0 && targetC < COLS) {
                          engineRef.current.handleSwipe?.(r, c, targetR, targetC);
                        }
                        setTimeout(() => {
                          engineRef.current.isSwiping = false;
                        }, 280);
                      }
                    }}
                  >
                    <span>{displayVal}</span>
                    {reefHp !== null && (
                      <span className="reef-hp-badge">{reefHp === 1 ? '💥1' : '2'}</span>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* 🦀 螃蟹搗亂：2.5 秒覆蓋盤面中央 2x2 區域視覺干擾 */}
          {crabActive && (
            <div
              style={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                width: '32%',
                height: '32%',
                borderRadius: '24px',
                background: 'radial-gradient(circle, rgba(254, 215, 170, 0.96) 0%, rgba(251, 146, 60, 0.92) 100%)',
                border: '3px solid #ea580c',
                boxShadow: '0 10px 30px rgba(234, 88, 12, 0.5)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 45,
                pointerEvents: 'auto',
              }}
            >
              <div style={{ fontSize: '3.2rem', animation: 'crabScuttle 0.8s ease-in-out infinite' }}>🦀</div>
              <div style={{ fontSize: '0.72rem', fontWeight: 900, color: '#7c2d12', background: 'rgba(255,255,255,0.8)', padding: '2px 8px', borderRadius: '999px' }}>
                螃蟹搗亂中！
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= 1v1 等待室與雙人 Ready 彈窗 ================= */}
      {activeMode === 'battle' && roomData?.status === 'waiting' && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.58)',
            backdropFilter: 'blur(8px)',
            zIndex: 90,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            style={{
              background: 'rgba(255, 255, 255, 0.96)',
              borderRadius: '24px',
              padding: '24px 22px',
              width: '100%',
              maxWidth: '420px',
              boxShadow: '0 24px 55px rgba(15, 23, 42, 0.4)',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#e11d48', letterSpacing: '1px' }}>
              ⚔️ 1v1 即時攻防對決準備室
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', margin: '8px 0 16px' }}>
              <span style={{ fontSize: '1.35rem', fontWeight: 900, color: '#0f172a' }}>房號：{roomId}</span>
              <button
                type="button"
                onClick={handleCopyRoomId}
                style={{
                  padding: '4px 10px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  background: '#f8fafc',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  color: '#475569',
                  cursor: 'pointer',
                }}
              >
                {copiedRoomId ? '✅ 已複製' : '📋 複製'}
              </button>
            </div>

            {/* 雙人 VS 卡片 */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
              <div
                style={{
                  padding: '14px 10px',
                  borderRadius: '16px',
                  background: battleMe?.isReady ? '#ecfdf5' : '#f8fafc',
                  border: `2px solid ${battleMe?.isReady ? '#10b981' : '#e2e8f0'}`,
                }}
              >
                <div style={{ fontSize: '1.6rem' }}>🍉</div>
                <div style={{ fontWeight: 800, fontSize: '0.9rem', marginTop: '4px', color: '#0f172a' }}>
                  {battleMe?.nickname || nickname}
                </div>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, marginTop: '4px', color: battleMe?.isReady ? '#059669' : '#94a3b8' }}>
                  {battleMe?.isReady ? '✅ 已準備就緒' : '⏳ 尚未準備'}
                </div>
              </div>

              <div style={{ fontWeight: 900, fontSize: '1.2rem', color: '#f97316' }}>VS</div>

              <div
                style={{
                  padding: '14px 10px',
                  borderRadius: '16px',
                  background: battleOpponent ? (battleOpponent.isReady ? '#ecfdf5' : '#fff7ed') : '#f1f5f9',
                  border: `2px ${battleOpponent ? 'solid' : 'dashed'} ${
                    battleOpponent ? (battleOpponent.isReady ? '#10b981' : '#fb923c') : '#cbd5e1'
                  }`,
                }}
              >
                <div style={{ fontSize: '1.6rem' }}>{battleOpponent ? '🍍' : '❔'}</div>
                <div style={{ fontWeight: 800, fontSize: '0.9rem', marginTop: '4px', color: battleOpponent ? '#0f172a' : '#94a3b8' }}>
                  {battleOpponent ? battleOpponent.nickname : '等待挑戰者'}
                </div>
                <div
                  style={{
                    fontSize: '0.74rem',
                    fontWeight: 800,
                    marginTop: '4px',
                    color: battleOpponent ? (battleOpponent.isReady ? '#059669' : '#ea580c') : '#94a3b8',
                  }}
                >
                  {battleOpponent ? (battleOpponent.isReady ? '✅ 已準備就緒' : '⏳ 等待準備') : '邀請好友加入'}
                </div>
              </div>
            </div>

            {/* 約戰廣播按鈕（少於 2 人時顯示） */}
            {roomData.players.length < 2 && (
              <button
                type="button"
                disabled={inviteCooldown > 0}
                onClick={broadcastInvite}
                style={{
                  width: '100%',
                  padding: '10px',
                  marginBottom: '10px',
                  borderRadius: '12px',
                  border: '1.5px solid #fbbf24',
                  background: inviteCooldown > 0 ? '#f1f5f9' : 'linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)',
                  color: inviteCooldown > 0 ? '#94a3b8' : '#92400e',
                  fontWeight: 800,
                  fontSize: '0.88rem',
                  cursor: inviteCooldown > 0 ? 'not-allowed' : 'pointer',
                }}
              >
                {inviteCooldown > 0
                  ? `⏳ 約戰廣播冷卻中 (${inviteCooldown}s)`
                  : '📢 一鍵發送到世界大廳約戰（附快速加入）'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setBattleReady(!battleMe?.isReady)}
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: '14px',
                border: 'none',
                background: battleMe?.isReady
                  ? '#94a3b8'
                  : 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                color: '#ffffff',
                fontWeight: 900,
                fontSize: '1rem',
                boxShadow: battleMe?.isReady ? 'none' : '0 8px 18px rgba(16, 185, 129, 0.35)',
                cursor: 'pointer',
              }}
            >
              {battleMe?.isReady ? '取消準備' : '✅ 準備就緒 (Ready!)'}
            </button>

            <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: '10px' }}>
              雙方皆點擊「準備就緒」後將進入 3 → 2 → 1 → GO! 同步倒數開戰
            </div>

            <button
              type="button"
              onClick={handleExitToLobby}
              style={{
                marginTop: '10px',
                background: 'transparent',
                border: 'none',
                color: '#64748b',
                fontWeight: 700,
                fontSize: '0.82rem',
                cursor: 'pointer',
              }}
            >
              ← 離開房間返回大廳
            </button>
          </div>
        </div>
      )}

      {/* ================= 3 -> 2 -> 1 -> GO! 倒數覆蓋層 ================= */}
      {countdownNum !== null && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            backdropFilter: 'blur(4px)',
            zIndex: 120,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'auto',
          }}
        >
          <div style={{ color: '#fde68a', fontWeight: 900, fontSize: '1rem', marginBottom: '12px', letterSpacing: '2px' }}>
            🎲 同種子公平盤面已就緒
          </div>
          <div
            key={countdownNum}
            style={{
              fontSize: countdownNum === 'GO!' ? '5rem' : '6rem',
              fontWeight: 900,
              color: countdownNum === 'GO!' ? '#34d399' : '#ffffff',
              textShadow: '0 8px 30px rgba(0,0,0,0.5)',
              animation: 'countdownPop 0.9s ease-out forwards',
            }}
          >
            {countdownNum}
          </div>
        </div>
      )}

      {/* ================= 經典 90 秒刷榜賽結算彈窗 ================= */}
      {activeMode === 'classic' && classicResult && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.72)',
            backdropFilter: 'blur(6px)',
            zIndex: 130,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '24px',
              padding: '26px 22px',
              width: '100%',
              maxWidth: '400px',
              textAlign: 'center',
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.4)',
            }}
          >
            <div style={{ fontSize: '2.8rem', marginBottom: '4px' }}>
              {classicResult.brokeMonthlyRecord ? '👑' : classicResult.isNewPB ? '🎉' : '🍉'}
            </div>
            <h2 style={{ margin: '0 0 6px', fontSize: '1.4rem', fontWeight: 900, color: '#0f172a' }}>
              {classicResult.brokeMonthlyRecord
                ? '登頂本月夏日瓜王！'
                : classicResult.isNewPB
                  ? '刷新個人本月最佳！'
                  : '90 秒刷榜挑戰結束'}
            </h2>

            {classicResult.brokeMonthlyRecord && (
              <div
                style={{
                  background: 'linear-gradient(135deg, #fef3c7, #fde68a)',
                  color: '#92400e',
                  fontSize: '0.8rem',
                  fontWeight: 800,
                  padding: '6px 12px',
                  borderRadius: '10px',
                  marginBottom: '12px',
                }}
              >
                📢 已自動發送登頂快報至世界大廳，並解鎖「🍉 夏日瓜王」專屬稱號！
              </div>
            )}

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '10px',
                margin: '14px 0',
              }}
            >
              <div style={{ background: '#fff7ed', padding: '12px', borderRadius: '14px', border: '1px solid #fed7aa' }}>
                <div style={{ fontSize: '0.75rem', color: '#9a3412', fontWeight: 700 }}>本局總分</div>
                <div style={{ fontSize: '1.6rem', fontWeight: 900, color: '#ea580c' }}>
                  {(classicResult.score ?? score).toLocaleString()}
                </div>
              </div>
              <div style={{ background: '#f0fdf4', padding: '12px', borderRadius: '14px', border: '1px solid #bbf7d0' }}>
                <div style={{ fontSize: '0.75rem', color: '#166534', fontWeight: 700 }}>最高連擊</div>
                <div style={{ fontSize: '1.6rem', fontWeight: 900, color: '#059669' }}>
                  {classicResult.maxCombo ?? maxCombo}x
                </div>
              </div>
            </div>

            {!classicResult.accepted ? (
              <div style={{ background: '#fef2f2', color: '#dc2626', padding: '10px', borderRadius: '12px', fontSize: '0.84rem', fontWeight: 700, marginBottom: '14px' }}>
                ⚠️ {classicResult.reason}
              </div>
            ) : classicResult.isGuest ? (
              <div
                style={{
                  background: 'linear-gradient(135deg, #eef2ff 0%, #fff7ed 100%)',
                  border: '1.5px solid #c7d2fe',
                  borderRadius: '16px',
                  padding: '14px',
                  marginBottom: '16px',
                  textAlign: 'left',
                }}
              >
                <div style={{ fontWeight: 900, fontSize: '0.96rem', color: '#4338ca' }}>
                  🔥 你的分數可排在本月第 {classicResult.hypotheticalRank} 名！
                </div>
                <div style={{ fontSize: '0.8rem', color: '#475569', marginTop: '4px', lineHeight: 1.5 }}>
                  免費註冊正式會員即可正式登錄每月榜單、封存名人堂，並解鎖聊天室「🍉 夏日瓜王」榮譽徽章！
                </div>
                <button
                  type="button"
                  onClick={handleGuestRegister}
                  style={{
                    width: '100%',
                    marginTop: '10px',
                    padding: '10px',
                    borderRadius: '11px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #4f46e5, #2563eb)',
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: '0.9rem',
                    cursor: 'pointer',
                  }}
                >
                  🚀 免費註冊會員登錄月榜
                </button>
              </div>
            ) : (
              <div
                style={{
                  background: '#0f172a',
                  color: '#f8fafc',
                  borderRadius: '14px',
                  padding: '12px 14px',
                  marginBottom: '16px',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  lineHeight: 1.5,
                }}
              >
                {classicResult.myStatus?.rank === 1 ? (
                  <span>👑 你目前穩坐本月第 1 名（最高紀錄 {classicResult.myStatus.score.toLocaleString()} 分）！</span>
                ) : classicResult.myStatus?.rank ? (
                  <span>
                    🎯 你目前第 <strong style={{ color: '#fcd34d' }}>{classicResult.myStatus.rank}</strong> 名（個人最佳{' '}
                    {classicResult.myStatus.score.toLocaleString()} 分）
                    {classicResult.myStatus.nextTarget && (
                      <>
                        <br />
                        再拿 <strong style={{ color: '#34d399' }}>{classicResult.myStatus.nextTarget.gap.toLocaleString()}</strong>{' '}
                        分就能超越第 {classicResult.myStatus.nextTarget.rank} 名！
                      </>
                    )}
                  </span>
                ) : (
                  <span>再接再厲，完成有效消除即可進榜！</span>
                )}
              </div>
            )}

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={() => clearClassicState()}
                style={{
                  flex: 1,
                  padding: '11px',
                  borderRadius: '12px',
                  border: '1.5px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#475569',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                🏆 查看月榜
              </button>
              <button
                type="button"
                onClick={() => startClassic(nicknameRef.current)}
                style={{
                  flex: 1.3,
                  padding: '11px',
                  borderRadius: '12px',
                  border: 'none',
                  background: 'linear-gradient(135deg, #f59e0b, #ea580c)',
                  color: '#ffffff',
                  fontWeight: 900,
                  cursor: 'pointer',
                  boxShadow: '0 6px 16px rgba(234, 88, 12, 0.3)',
                }}
              >
                🔥 再來一局
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= 1v1 攻防對決結算彈窗 + 🔥 再戰一局 ================= */}
      {activeMode === 'battle' && roomData?.status === 'finished' && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.74)',
            backdropFilter: 'blur(6px)',
            zIndex: 130,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '24px',
              padding: '24px 20px',
              width: '100%',
              maxWidth: '430px',
              textAlign: 'center',
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.45)',
            }}
          >
            <div style={{ fontSize: '3rem' }}>
              {roomData.winner === 'DRAW' ? '🤝' : roomData.winner === user.email ? '🏆' : '💥'}
            </div>
            <h2
              style={{
                margin: '4px 0',
                fontSize: '1.55rem',
                fontWeight: 900,
                color:
                  roomData.winner === 'DRAW'
                    ? '#475569'
                    : roomData.winner === user.email
                      ? '#059669'
                      : '#e11d48',
              }}
            >
              {roomData.winner === 'DRAW'
                ? '勢均力敵！平手收場'
                : roomData.winner === user.email
                  ? '勝利！制霸夏日海灘！'
                  : '惜敗！下次討回來！'}
            </h2>
            <div style={{ fontSize: '0.8rem', color: '#64748b', fontWeight: 700, marginBottom: '14px' }}>
              {getFinishReasonLabel(roomData.finishReason)}
            </div>

            {/* 雙方詳細趣味戰績對比（含最高連擊與成功干擾次數） */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '16px' }}>
              {[battleMe, battleOpponent].filter(Boolean).map(p => {
                const isMeCard = p.name === user.email;
                const isWinCard = roomData.winner === p.name;
                return (
                  <div
                    key={p.name}
                    style={{
                      padding: '12px 10px',
                      borderRadius: '16px',
                      background: isWinCard ? 'linear-gradient(145deg, #ecfdf5, #fef3c7)' : '#f8fafc',
                      border: isWinCard ? '2px solid #10b981' : '1.5px solid #e2e8f0',
                      textAlign: 'left',
                    }}
                  >
                    <div
                      style={{
                        fontWeight: 900,
                        fontSize: '0.86rem',
                        color: isMeCard ? '#0f766e' : '#be123c',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {isWinCard ? '👑 ' : ''}
                      {p.nickname} {isMeCard ? '(你)' : ''}
                    </div>
                    <div style={{ fontSize: '1.4rem', fontWeight: 900, color: '#0f172a', margin: '4px 0 8px' }}>
                      {(p.score || 0).toLocaleString()} <span style={{ fontSize: '0.72rem', color: '#64748b' }}>分</span>
                    </div>
                    <div style={{ fontSize: '0.76rem', color: '#475569', display: 'flex', flexDirection: 'column', gap: '4px', fontWeight: 700 }}>
                      <div>🔥 最高連擊：{p.maxCombo || 0} Combo</div>
                      <div>🐚 成功干擾：{p.attacksLanded || 0} 次</div>
                      <div>🛡️ 成功抵銷：{p.attacksOffset || 0} 次</div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 對手邀請再戰提示 */}
            {battleOpponent?.wantsRematch && !battleMe?.wantsRematch && (
              <div
                style={{
                  background: '#fff7ed',
                  border: '1px solid #fdba74',
                  color: '#c2410c',
                  borderRadius: '10px',
                  padding: '7px 10px',
                  fontSize: '0.82rem',
                  fontWeight: 800,
                  marginBottom: '10px',
                }}
              >
                🔥 {battleOpponent.nickname} 發起了再戰邀請！點擊下方按鈕立即重開！
              </div>
            )}

            <div style={{ display: 'flex', gap: '10px' }}>
              <button
                type="button"
                onClick={handleExitToLobby}
                style={{
                  flex: 1,
                  padding: '11px',
                  borderRadius: '12px',
                  border: '1.5px solid #cbd5e1',
                  background: '#f8fafc',
                  color: '#475569',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                返回大廳
              </button>

              {battleOpponent && (
                <button
                  type="button"
                  disabled={battleMe?.wantsRematch}
                  onClick={requestRematch}
                  style={{
                    flex: 1.5,
                    padding: '11px',
                    borderRadius: '12px',
                    border: 'none',
                    background: battleMe?.wantsRematch
                      ? '#94a3b8'
                      : 'linear-gradient(135deg, #e11d48 0%, #f97316 100%)',
                    color: '#ffffff',
                    fontWeight: 900,
                    fontSize: '0.96rem',
                    boxShadow: battleMe?.wantsRematch ? 'none' : '0 6px 18px rgba(225, 29, 72, 0.35)',
                    cursor: battleMe?.wantsRematch ? 'default' : 'pointer',
                  }}
                >
                  {battleMe?.wantsRematch ? '⏳ 等待對手接受再戰...' : '🔥 再戰一局 (Rematch)'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
