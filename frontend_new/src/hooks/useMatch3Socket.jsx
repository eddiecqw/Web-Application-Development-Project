import { useEffect, useRef, useCallback, useState } from 'react';

export default function useMatch3Socket(url, eventHandlers = {}) {
  const ws = useRef(null);
  const pendingQueueRef = useRef([]);
  const handlersRef = useRef(eventHandlers);
  const unmountedRef = useRef(false);
  const reconnectTimerRef = useRef(null);
  const classicTimeoutRef = useRef(null);
  const autoRejoiningRef = useRef(false);
  const requestedModeRef = useRef(null);

  const [connectionState, setConnectionState] = useState('connecting'); // 'connecting' | 'open' | 'closed'
  const [roomId, setRoomId] = useState(null);
  const [roomData, setRoomData] = useState(null);
  const [classicSession, setClassicSession] = useState(null);
  const [classicResult, setClassicResult] = useState(null);

  useEffect(() => {
    handlersRef.current = eventHandlers;
  }, [eventHandlers]);

  const connectSocket = useCallback(() => {
    if (unmountedRef.current) return;
    if (ws.current && (ws.current.readyState === WebSocket.OPEN || ws.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    setConnectionState('connecting');
    const socket = new WebSocket(url);
    ws.current = socket;

    socket.onopen = () => {
      if (unmountedRef.current) {
        socket.close();
        return;
      }
      setConnectionState('open');

      if (pendingQueueRef.current.length > 0) {
        const queued = [...pendingQueueRef.current];
        pendingQueueRef.current = [];
        queued.forEach(msg => {
          if (socket.readyState === WebSocket.OPEN) socket.send(msg);
        });
      } else {
        const savedRoomId = sessionStorage.getItem('m3RoomId');
        if (savedRoomId && socket.readyState === WebSocket.OPEN) {
          autoRejoiningRef.current = true;
          socket.send(JSON.stringify({ type: 'M3_JOIN_ROOM', data: { roomId: savedRoomId } }));
        }
      }
    };

    socket.onmessage = event => {
      try {
        const parsed = JSON.parse(event.data);
        if (!Array.isArray(parsed)) return;

        parsed.forEach(item => {
          if (!item || typeof item !== 'object') return;
          const { type, data } = item;
          if (!type || !type.startsWith('M3_')) return;

          switch (type) {
            case 'M3_CLASSIC_STARTED':
              if (classicTimeoutRef.current) {
                clearTimeout(classicTimeoutRef.current);
                classicTimeoutRef.current = null;
              }
              setClassicResult(null);
              setClassicSession(data);
              handlersRef.current[type]?.(data);
              break;

            case 'M3_CLASSIC_RESULT':
              setClassicResult(data);
              handlersRef.current[type]?.(data);
              break;

            case 'M3_ROOM_CREATED':
            case 'M3_ROOM_UPDATE': {
              autoRejoiningRef.current = false;
              const rawRoom = data.room;
              if (!rawRoom) break;

              const isLegacyBackend = !rawRoom.mode;
              const normalizedRoom = {
                ...rawRoom,
                mode: rawRoom.mode || 'casual',
                isLegacyBackend,
              };

              if (type === 'M3_ROOM_CREATED' && isLegacyBackend && requestedModeRef.current === 'battle') {
                handlersRef.current.M3_LEGACY_BACKEND_NOTICE?.(
                  '⚠️ 遠端後端尚未更新至新版 1v1 服務，已自動以休閒模式開啟房間；請部署新版 auth-server 啟用 1v1 對決與月榜！'
                );
              }
              requestedModeRef.current = null;

              setRoomId(normalizedRoom.id);
              setRoomData(normalizedRoom);
              sessionStorage.setItem('m3RoomId', normalizedRoom.id);
              handlersRef.current[type]?.({ ...data, room: normalizedRoom });
              break;
            }

            case 'M3_BATTLE_COUNTDOWN':
            case 'M3_BATTLE_START':
            case 'M3_BATTLE_OVER':
            case 'M3_OPPONENT_DISCONNECTED':
            case 'M3_OPPONENT_RECONNECTED':
              if (data.room) {
                setRoomId(data.room.id);
                setRoomData({ ...data.room, mode: data.room.mode || 'battle' });
              }
              handlersRef.current[type]?.(data);
              break;

            case 'M3_BATTLE_INCOMING':
            case 'M3_BATTLE_ATTACK_LAND':
            case 'M3_BATTLE_ATTACK_SENT':
            case 'M3_BATTLE_ATTACK_HIT':
            case 'M3_BATTLE_ATTACK_OFFSET':
            case 'M3_INVITE_SENT':
            case 'M3_BATTLE_NOTICE':
              handlersRef.current[type]?.(data);
              break;

            case 'M3_ERROR':
              // 若是進頁面自動重連舊房失敗，靜默清除快取即可，不打擾玩家
              if (!autoRejoiningRef.current) {
                alert(data.message);
              }
              autoRejoiningRef.current = false;
              sessionStorage.removeItem('m3RoomId');
              setRoomId(null);
              setRoomData(null);
              break;

            default:
              break;
          }
        });
      } catch {
        // Ignore non-JSON or unrelated messages
      }
    };

    socket.onerror = () => {
      // onclose will follow and trigger reconnect
    };

    socket.onclose = evt => {
      if (ws.current === socket) {
        setConnectionState('closed');
      }
      // 非主動卸載且非被新分頁踢出 (1008) 時，自動重連避免按鈕無回應
      if (!unmountedRef.current && evt.code !== 1000 && evt.code !== 1008) {
        if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = setTimeout(() => {
          connectSocket();
        }, 1500);
      }
    };
  }, [url]);

  useEffect(() => {
    unmountedRef.current = false;
    connectSocket();

    return () => {
      unmountedRef.current = true;
      pendingQueueRef.current = [];
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (classicTimeoutRef.current) clearTimeout(classicTimeoutRef.current);
      if (ws.current && (ws.current.readyState === WebSocket.OPEN || ws.current.readyState === WebSocket.CONNECTING)) {
        ws.current.close(1000, 'Match3 unmounted');
      }
      ws.current = null;
    };
  }, [connectSocket]);

  const send = useCallback(
    (type, data = {}) => {
      const serialized = JSON.stringify({ type, data });
      if (ws.current?.readyState === WebSocket.OPEN) {
        ws.current.send(serialized);
      } else {
        pendingQueueRef.current.push(serialized);
        if (!ws.current || ws.current.readyState === WebSocket.CLOSED || ws.current.readyState === WebSocket.CLOSING) {
          connectSocket();
        }
      }
    },
    [connectSocket]
  );

  // 經典 90 秒刷榜賽操作（含舊版後端超時降級本地試玩，確保絕不卡死無反應）
  const startClassic = useCallback(
    nickname => {
      setClassicResult(null);
      if (classicTimeoutRef.current) clearTimeout(classicTimeoutRef.current);
      send('M3_START_CLASSIC', { nickname });

      classicTimeoutRef.current = setTimeout(() => {
        classicTimeoutRef.current = null;
        // 若連線正常但伺服器 2.5 秒內未回傳 M3_CLASSIC_STARTED，代表遠端尚未部署新版後端
        if (ws.current?.readyState === WebSocket.OPEN) {
          const fallbackSession = {
            sessionId: `local-${Date.now()}`,
            seed: Math.floor(Math.random() * 2147483647) || 123456,
            durationSec: 90,
            startedAt: Date.now(),
            isLocalPreview: true,
          };
          setClassicSession(fallbackSession);
          handlersRef.current.M3_CLASSIC_STARTED?.(fallbackSession);
          handlersRef.current.M3_LEGACY_BACKEND_NOTICE?.(
            '⚠️ 遠端伺服器尚未部署新版後端，已啟動 90 秒本地試玩版（部署 auth-server 後即可寫入月榜）！'
          );
        }
      }, 2500);
    },
    [send]
  );

  const submitClassic = useCallback(
    payload => {
      if (String(payload?.sessionId || '').startsWith('local-')) {
        setClassicResult({
          accepted: false,
          score: payload.score || 0,
          maxCombo: payload.maxCombo || 0,
          reason: '目前連線的遠端伺服器尚未部署新版月榜後端，本局為本地試玩模式，請部署 auth-server 後再挑戰正式月榜。',
        });
        return;
      }
      send('M3_SUBMIT_CLASSIC', payload);
    },
    [send]
  );

  const abortClassic = useCallback(() => {
    if (classicTimeoutRef.current) {
      clearTimeout(classicTimeoutRef.current);
      classicTimeoutRef.current = null;
    }
    send('M3_ABORT_CLASSIC');
    setClassicSession(null);
    setClassicResult(null);
  }, [send]);

  const clearClassicState = useCallback(() => {
    setClassicSession(null);
    setClassicResult(null);
  }, []);

  // 房間與 1v1 / 休閒操作
  const createRoom = useCallback(
    (nickname, mode = 'battle', broadcastInvite = false) => {
      autoRejoiningRef.current = false;
      requestedModeRef.current = mode;
      send('M3_CREATE_ROOM', { nickname, mode, broadcastInvite });
    },
    [send]
  );

  const joinRoom = useCallback(
    (id, nickname) => {
      autoRejoiningRef.current = false;
      send('M3_JOIN_ROOM', { roomId: id, nickname });
    },
    [send]
  );

  const leaveRoom = useCallback(() => {
    if (roomId) send('M3_LEAVE_ROOM', { roomId });
    sessionStorage.removeItem('m3RoomId');
    setRoomId(null);
    setRoomData(null);
  }, [roomId, send]);

  const broadcastInvite = useCallback(() => {
    if (roomId) send('M3_BROADCAST_INVITE', { roomId });
  }, [roomId, send]);

  const setBattleReady = useCallback(
    isReady => {
      if (roomId) send('M3_BATTLE_READY', { roomId, isReady });
    },
    [roomId, send]
  );

  const syncBattleScore = useCallback(
    (score, maxCombo) => {
      if (roomId) send('M3_BATTLE_SCORE', { roomId, score, maxCombo });
    },
    [roomId, send]
  );

  const sendBattleAttack = useCallback(
    (attackType, combo = 0, matchLen = 0) => {
      if (roomId) send('M3_BATTLE_ATTACK', { roomId, attackType, combo, matchLen });
    },
    [roomId, send]
  );

  const sendBattleOffset = useCallback(
    (attackId = null) => {
      if (roomId) send('M3_BATTLE_OFFSET', { roomId, attackId });
    },
    [roomId, send]
  );

  const reportBattleDeadlock = useCallback(() => {
    if (roomId) send('M3_BATTLE_DEADLOCK', { roomId });
  }, [roomId, send]);

  const requestRematch = useCallback(() => {
    if (roomId) send('M3_BATTLE_REMATCH', { roomId });
  }, [roomId, send]);

  const syncCasualState = useCallback(
    (board, score) => {
      if (roomId) send('M3_SYNC_STATE', { roomId, board, score });
    },
    [roomId, send]
  );

  return {
    connectionState,
    reconnect: connectSocket,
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
  };
}
