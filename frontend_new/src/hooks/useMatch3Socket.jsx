import { useEffect, useRef, useCallback, useState } from 'react';

export default function useMatch3Socket(url, eventHandlers = {}) {
  const ws = useRef(null);
  const pendingQueueRef = useRef([]);
  const handlersRef = useRef(eventHandlers);

  const [roomId, setRoomId] = useState(null);
  const [roomData, setRoomData] = useState(null);
  const [classicSession, setClassicSession] = useState(null);
  const [classicResult, setClassicResult] = useState(null);

  useEffect(() => {
    handlersRef.current = eventHandlers;
  }, [eventHandlers]);

  useEffect(() => {
    const socket = new WebSocket(url);
    ws.current = socket;

    socket.onopen = () => {
      if (pendingQueueRef.current.length > 0) {
        pendingQueueRef.current.forEach(msg => socket.send(msg));
        pendingQueueRef.current = [];
      } else {
        const savedRoomId = sessionStorage.getItem('m3RoomId');
        if (savedRoomId && socket.readyState === WebSocket.OPEN) {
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
              setClassicResult(null);
              setClassicSession(data);
              handlersRef.current[type]?.(data);
              break;

            case 'M3_CLASSIC_RESULT':
              setClassicResult(data);
              handlersRef.current[type]?.(data);
              break;

            case 'M3_ROOM_CREATED':
            case 'M3_ROOM_UPDATE':
              setRoomId(data.room.id);
              setRoomData(data.room);
              sessionStorage.setItem('m3RoomId', data.room.id);
              handlersRef.current[type]?.(data);
              break;

            case 'M3_BATTLE_COUNTDOWN':
            case 'M3_BATTLE_START':
            case 'M3_BATTLE_OVER':
            case 'M3_OPPONENT_DISCONNECTED':
            case 'M3_OPPONENT_RECONNECTED':
              if (data.room) {
                setRoomId(data.room.id);
                setRoomData(data.room);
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
              alert(data.message);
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

    return () => {
      pendingQueueRef.current = [];
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
        socket.close();
      }
    };
  }, [url]);

  const send = useCallback((type, data = {}) => {
    const serialized = JSON.stringify({ type, data });
    if (ws.current?.readyState === WebSocket.OPEN) {
      ws.current.send(serialized);
    } else if (ws.current?.readyState === WebSocket.CONNECTING) {
      pendingQueueRef.current.push(serialized);
    }
  }, []);

  // 經典 90 秒刷榜賽操作
  const startClassic = useCallback(
    nickname => {
      setClassicResult(null);
      send('M3_START_CLASSIC', { nickname });
    },
    [send]
  );

  const submitClassic = useCallback(
    payload => send('M3_SUBMIT_CLASSIC', payload),
    [send]
  );

  const abortClassic = useCallback(() => {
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
    (nickname, mode = 'battle', broadcastInvite = false) =>
      send('M3_CREATE_ROOM', { nickname, mode, broadcastInvite }),
    [send]
  );

  const joinRoom = useCallback((id, nickname) => send('M3_JOIN_ROOM', { roomId: id, nickname }), [send]);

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
