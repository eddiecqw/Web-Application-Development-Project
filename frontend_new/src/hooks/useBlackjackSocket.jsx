import { useEffect, useRef, useCallback, useState } from 'react';

export default function useBlackjackSocket(url, eventHandlers = {}) {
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
        const savedRoomId = sessionStorage.getItem('bjRoomId');
        if (savedRoomId && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'BJ_JOIN_ROOM', data: { roomId: savedRoomId } }));
        }
      }
    };

    socket.onmessage = event => {
      try {
        const parsed = JSON.parse(event.data);
        if (Array.isArray(parsed) || !parsed.type?.startsWith('BJ_')) return;

        const { type, data } = parsed;

        switch (type) {
          case 'BJ_NOTIFICATION':
            alert(data.message);
            break;

          case 'BJ_SHOW_EMOJI':
            handlersRef.current[type]?.(data);
            break;

          case 'BJ_ROOM_CREATED':
          case 'BJ_PLAYER_JOINED':
          case 'BJ_GAME_STARTED':
          case 'BJ_GAME_UPDATE':
          case 'BJ_SHOWDOWN':
          case 'BJ_ROUND_ENDED': {
            const resolvedId = data.roomId || data.room?.id;
            setRoomId(resolvedId);
            setRoomData(data.room);
            if (resolvedId) {
              sessionStorage.setItem('bjRoomId', resolvedId);
            }
            handlersRef.current[type]?.(data);
            break;
          }

          case 'BJ_ERROR': {
            alert(data.message);
            const fatalErrors = ['不存在', '無法加入', '解散', '已滿'];
            const isFatal = fatalErrors.some(keyword => data.message?.includes(keyword));
            if (isFatal) {
              sessionStorage.removeItem('bjRoomId');
              setRoomId(null);
              setRoomData(null);
            }
            break;
          }

          default:
            break;
        }
      } catch {
        // Ignore malformed packets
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

  const createRoom = useCallback(settings => send('BJ_CREATE_ROOM', settings), [send]);
  const joinRoom = useCallback((id, nickname) => send('BJ_JOIN_ROOM', { roomId: id, nickname }), [send]);
  const startGame = useCallback(() => send('BJ_START_GAME', { roomId }), [send, roomId]);
  const hit = useCallback(() => send('BJ_HIT', { roomId }), [send, roomId]);
  const stand = useCallback(() => send('BJ_STAND', { roomId }), [send, roomId]);
  const sendEmoji = useCallback(emoji => send('BJ_SEND_EMOJI', { roomId, emoji }), [send, roomId]);

  const leaveRoom = useCallback(() => {
    if (roomId) send('BJ_LEAVE_ROOM', { roomId });
    sessionStorage.removeItem('bjRoomId');
    setRoomId(null);
    setRoomData(null);
  }, [roomId, send]);

  return {
    send,
    createRoom,
    joinRoom,
    startGame,
    hit,
    stand,
    leaveRoom,
    sendEmoji,
    gameState: { roomId, roomData },
  };
}
