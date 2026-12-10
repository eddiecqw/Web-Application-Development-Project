// frontend_new/src/hooks/useTetrisSocket.jsx
import { useEffect, useRef, useCallback, useState } from 'react';

export default function useTetrisSocket(url, eventHandlers = {}) {
  const wsRef = useRef(null);
  const pendingQueueRef = useRef([]);
  const handlersRef = useRef(eventHandlers);
  const unmountedRef = useRef(false);
  const reconnectTimerRef = useRef(null);

  const [isConnected, setIsConnected] = useState(false);
  const [roomId, setRoomId] = useState(null);
  const [roomData, setRoomData] = useState(null);
  const [opponentBoards, setOpponentBoards] = useState({});
  const [roundResult, setRoundResult] = useState(null);

  useEffect(() => {
    handlersRef.current = eventHandlers;
  }, [eventHandlers]);

  useEffect(() => {
    unmountedRef.current = false;

    const connect = () => {
      if (unmountedRef.current) return;
      const socket = new WebSocket(url);
      wsRef.current = socket;

      socket.onopen = () => {
        if (unmountedRef.current) {
          socket.close(1000);
          return;
        }
        setIsConnected(true);

        if (pendingQueueRef.current.length > 0) {
          pendingQueueRef.current.forEach(msg => socket.send(msg));
          pendingQueueRef.current = [];
        } else {
          const savedRoomId = sessionStorage.getItem('tetrisRoomId');
          if (savedRoomId && socket.readyState === WebSocket.OPEN) {
            socket.send(
              JSON.stringify({
                type: 'TETRIS_JOIN_ROOM',
                data: { roomId: savedRoomId },
              })
            );
          }
        }
      };

      socket.onmessage = event => {
        try {
          const parsed = JSON.parse(event.data);
          const items = Array.isArray(parsed) ? parsed : [parsed];

          items.forEach(item => {
            if (!item || typeof item !== 'object') return;
            const { type, data = {} } = item;
            if (!type || !type.startsWith('TETRIS_')) return;

            switch (type) {
              case 'TETRIS_ROOM_UPDATE': {
                if (data.room) {
                  setRoomId(data.room.id);
                  setRoomData(data.room);
                  sessionStorage.setItem('tetrisRoomId', data.room.id);

                  if (data.room.status === 'waiting') {
                    setRoundResult(null);
                  }

                  setOpponentBoards(prev => {
                    const next = {};
                    (data.room.players || []).forEach(p => {
                      next[p.username] = {
                        board: p.board || prev[p.username]?.board || '0'.repeat(200),
                        stackHeight:
                          typeof p.stackHeight === 'number'
                            ? p.stackHeight
                            : prev[p.username]?.stackHeight || 0,
                        stats: p.stats || prev[p.username]?.stats || { lines: 0, attackSent: 0, maxCombo: 0 },
                      };
                    });
                    return next;
                  });
                }
                handlersRef.current[type]?.(data);
                break;
              }

              case 'TETRIS_COUNTDOWN': {
                setRoundResult(null);
                setOpponentBoards(prev => {
                  const resetBoards = {};
                  Object.keys(prev).forEach(uname => {
                    resetBoards[uname] = {
                      board: '0'.repeat(200),
                      stackHeight: 0,
                      stats: { lines: 0, attackSent: 0, maxCombo: 0 },
                    };
                  });
                  return resetBoards;
                });
                handlersRef.current[type]?.(data);
                break;
              }

              case 'TETRIS_GAME_START':
                handlersRef.current[type]?.(data);
                break;

              case 'TETRIS_OPPONENT_BOARD': {
                if (data.username) {
                  setOpponentBoards(prev => ({
                    ...prev,
                    [data.username]: {
                      board: data.board || '0'.repeat(200),
                      stackHeight: data.stackHeight || 0,
                      stats: data.stats || prev[data.username]?.stats || { lines: 0, attackSent: 0, maxCombo: 0 },
                    },
                  }));
                }
                handlersRef.current[type]?.(data);
                break;
              }

              case 'TETRIS_ROUND_RESULT':
                setRoundResult(data);
                handlersRef.current[type]?.(data);
                break;

              case 'TETRIS_RECEIVE_GARBAGE':
              case 'TETRIS_PLAYER_KO':
              case 'TETRIS_MARGIN_TIME':
              case 'TETRIS_PLAYER_DISCONNECTED':
              case 'TETRIS_PLAYER_RECONNECTED':
              case 'TETRIS_INVITE_OK':
                handlersRef.current[type]?.(data);
                break;

              case 'TETRIS_ERROR': {
                if (data.fatal) {
                  sessionStorage.removeItem('tetrisRoomId');
                  setRoomId(null);
                  setRoomData(null);
                  setRoundResult(null);
                }
                if (handlersRef.current.TETRIS_ERROR) {
                  handlersRef.current.TETRIS_ERROR(data);
                } else if (data.message) {
                  alert(data.message);
                }
                break;
              }

              default:
                handlersRef.current[type]?.(data);
                break;
            }
          });
        } catch {
          // Ignore malformed or unrelated frames
        }
      };

      socket.onclose = closeEvent => {
        setIsConnected(false);
        if (unmountedRef.current) return;
        // Auto-reconnect on transient network drop (within 15s server grace period)
        if (closeEvent.code !== 1000 && closeEvent.code !== 1008) {
          if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = setTimeout(() => {
            connect();
          }, 1200);
        }
      };
    };

    connect();

    return () => {
      unmountedRef.current = true;
      pendingQueueRef.current = [];
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      const socket = wsRef.current;
      if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
        socket.close(1000);
      }
    };
  }, [url]);

  const send = useCallback((type, data = {}) => {
    const serialized = JSON.stringify({ type, data });
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(serialized);
    } else {
      pendingQueueRef.current.push(serialized);
    }
  }, []);

  const createRoom = useCallback(
    ({ mode = 'duel', bestOf = 1, startLevel = 5, defaultTargetMode = 'random', broadcastInvite = true } = {}) => {
      setRoundResult(null);
      send('TETRIS_CREATE_ROOM', { mode, bestOf, startLevel, defaultTargetMode, broadcastInvite });
    },
    [send]
  );

  const joinRoom = useCallback(
    targetId => {
      const cleanId = String(targetId || '').trim().toUpperCase();
      if (!cleanId) return;
      setRoundResult(null);
      send('TETRIS_JOIN_ROOM', { roomId: cleanId });
    },
    [send]
  );

  const leaveRoom = useCallback(() => {
    const activeId = roomId || sessionStorage.getItem('tetrisRoomId');
    if (activeId) {
      send('TETRIS_LEAVE_ROOM', { roomId: activeId });
    }
    sessionStorage.removeItem('tetrisRoomId');
    setRoomId(null);
    setRoomData(null);
    setRoundResult(null);
    setOpponentBoards({});
  }, [roomId, send]);

  const toggleReady = useCallback(() => {
    if (roomId) send('TETRIS_TOGGLE_READY', { roomId });
  }, [roomId, send]);

  const toggleQueue = useCallback(() => {
    if (roomId) send('TETRIS_TOGGLE_QUEUE', { roomId });
  }, [roomId, send]);

  const inviteWorld = useCallback(() => {
    if (roomId) send('TETRIS_INVITE_WORLD', { roomId });
  }, [roomId, send]);

  const startGame = useCallback(() => {
    if (roomId) send('TETRIS_START_GAME', { roomId });
  }, [roomId, send]);

  const syncState = useCallback(
    ({ board, stackHeight, stats }) => {
      if (roomId) send('TETRIS_SYNC_STATE', { roomId, board, stackHeight, stats });
    },
    [roomId, send]
  );

  const sendAttack = useCallback(
    ({ lines, clearType, combo, b2b }) => {
      if (roomId && lines > 0) {
        send('TETRIS_SEND_ATTACK', { roomId, lines, clearType, combo, b2b });
      }
    },
    [roomId, send]
  );

  const setTarget = useCallback(
    ({ targetMode, manualTarget = null }) => {
      if (roomId) send('TETRIS_SET_TARGET', { roomId, targetMode, manualTarget });
    },
    [roomId, send]
  );

  const reportTopOut = useCallback(
    stats => {
      if (roomId) send('TETRIS_TOP_OUT', { roomId, stats });
    },
    [roomId, send]
  );

  const requestRematch = useCallback(() => {
    setRoundResult(null);
    if (roomId) send('TETRIS_REMATCH', { roomId });
  }, [roomId, send]);

  const setSprintStatus = useCallback(
    active => {
      send('TETRIS_SPRINT_STATUS', { active: Boolean(active) });
    },
    [send]
  );

  return {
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
  };
}
