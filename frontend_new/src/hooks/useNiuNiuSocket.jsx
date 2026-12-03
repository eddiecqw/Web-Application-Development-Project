import { useEffect, useRef, useCallback, useState } from 'react';

export default function useNiuNiuSocket(url, eventHandlers = {}) {
  const ws = useRef(null);
  const pendingQueueRef = useRef([]);
  const handlersRef = useRef(eventHandlers);

  const [roomId, setRoomId] = useState(null);
  const [roomData, setRoomData] = useState(null);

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
        const savedRoomId = sessionStorage.getItem('niuniuRoomId');
        if (savedRoomId && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'NIUNIU_JOIN_ROOM', data: { roomId: savedRoomId } }));
        }
      }
    };

    socket.onmessage = event => {
      try {
        const parsed = JSON.parse(event.data);
        if (Array.isArray(parsed) || !parsed.type?.startsWith('NIUNIU_')) return;

        const { type, data } = parsed;

        switch (type) {
          case 'NIUNIU_SHOW_EMOJI':
            handlersRef.current[type]?.(data);
            break;

          case 'NIUNIU_ROOM_CREATED':
          case 'NIUNIU_PLAYER_JOINED':
          case 'NIUNIU_GAME_STARTED':
          case 'NIUNIU_PLAYER_SUBMITTED':
          case 'NIUNIU_SHOWDOWN':
          case 'NIUNIU_ROUND_ENDED': {
            const resolvedId = data.roomId || data.room?.id;
            setRoomId(resolvedId);
            setRoomData(data.room);
            if (resolvedId) {
              sessionStorage.setItem('niuniuRoomId', resolvedId);
            }
            handlersRef.current[type]?.(data);
            break;
          }

          case 'NIUNIU_ERROR': {
            alert(data.message);
            const fatalErrors = ['不存在', '無法加入', '解散', '上限'];
            const isFatal = fatalErrors.some(keyword => data.message?.includes(keyword));
            if (isFatal) {
              sessionStorage.removeItem('niuniuRoomId');
              setRoomId(null);
              setRoomData(null);
            }
            break;
          }

          default:
            break;
        }
      } catch {
        // Ignore parse error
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

  const createRoom = useCallback(settings => send('NIUNIU_CREATE_ROOM', settings), [send]);
  const joinRoom = useCallback((id, nickname) => send('NIUNIU_JOIN_ROOM', { roomId: id, nickname }), [send]);
  const startGame = useCallback(
    payload => {
      const safeData = payload && !payload.nativeEvent ? payload : {};
      send('NIUNIU_START_GAME', { roomId, ...safeData });
    },
    [send, roomId]
  );

  const submitHand = useCallback(
    payload => {
      const safeData = payload && !payload.nativeEvent ? payload : {};
      send('NIUNIU_SUBMIT_HAND', { roomId, ...safeData });
    },
    [send, roomId]
  );

  const sendEmoji = useCallback(emoji => send('NIUNIU_SEND_EMOJI', { roomId, emoji }), [send, roomId]);

  const leaveRoom = useCallback(() => {
    if (roomId) send('NIUNIU_LEAVE_ROOM', { roomId });
    sessionStorage.removeItem('niuniuRoomId');
    setRoomId(null);
    setRoomData(null);
  }, [send, roomId]);

  return {
    send,
    createRoom,
    joinRoom,
    startGame,
    submitHand,
    leaveRoom,
    sendEmoji,
    gameState: { roomId, roomData },
  };
}
