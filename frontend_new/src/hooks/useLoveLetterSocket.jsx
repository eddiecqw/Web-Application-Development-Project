import { useEffect, useRef, useCallback, useState } from 'react';

export default function useLoveLetterSocket(url, eventHandlers = {}) {
  const ws = useRef(null);
  const pendingQueueRef = useRef([]);
  const handlersRef = useRef(eventHandlers);

  const [roomId, setRoomId] = useState(null);
  const [roomData, setRoomData] = useState(null);
  const [privateInfo, setPrivateInfo] = useState(null);
  const [baronReveal, setBaronReveal] = useState(null);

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
        const savedRoomId = sessionStorage.getItem('llRoomId');
        if (savedRoomId && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'LL_JOIN_ROOM', data: { roomId: savedRoomId } }));
        }
      }
    };

    socket.onmessage = event => {
      try {
        const parsed = JSON.parse(event.data);
        if (Array.isArray(parsed) || !parsed.type?.startsWith('LL_')) return;

        const { type, data } = parsed;

        switch (type) {
          case 'LL_SHOW_EMOJI':
            handlersRef.current[type]?.(data);
            break;

          case 'LL_ROOM_CREATED':
          case 'LL_PLAYER_JOINED':
          case 'LL_GAME_STARTED':
          case 'LL_GAME_UPDATE':
          case 'LL_SHOWDOWN':
          case 'LL_ROUND_ENDED':
          case 'LL_GAME_OVER': {
            const resolvedId = data.roomId || data.room?.id;
            setRoomId(resolvedId);
            setRoomData(data.room);
            // 當新回合開始、對局結束或動畫結算完畢進入下一位玩家出牌時，清空上一輪神父/男爵私密揭露資訊
            if (
              type === 'LL_ROUND_ENDED' ||
              type === 'LL_GAME_STARTED' ||
              (type === 'LL_GAME_UPDATE' && data.room?.status === 'playing')
            ) {
              setPrivateInfo(null);
              setBaronReveal(null);
            }
            if (resolvedId) {
              sessionStorage.setItem('llRoomId', resolvedId);
            }
            handlersRef.current[type]?.(data);
            break;
          }

          case 'LL_PRIVATE_INFO':
            setPrivateInfo(data);
            handlersRef.current[type]?.(data);
            break;

          case 'LL_BARON_REVEAL':
            setBaronReveal(data);
            handlersRef.current[type]?.(data);
            break;

          case 'LL_ERROR': {
            alert(data.message);
            const fatalErrors = ['不存在', '無法加入', '解散', '上限'];
            const isFatal = fatalErrors.some(keyword => data.message?.includes(keyword));
            if (isFatal) {
              sessionStorage.removeItem('llRoomId');
              setRoomId(null);
              setRoomData(null);
            }
            break;
          }

          default:
            break;
        }
      } catch {
        // Ignore parse errors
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

  const createRoom = useCallback(settings => send('LL_CREATE_ROOM', settings), [send]);
  const joinRoom = useCallback((id, nickname) => send('LL_JOIN_ROOM', { roomId: id, nickname }), [send]);
  const startGame = useCallback(() => send('LL_START_GAME', { roomId }), [send, roomId]);
  const restartGame = useCallback(() => send('LL_RESTART_GAME', { roomId }), [send, roomId]);
  const sendEmoji = useCallback(emoji => send('LL_SEND_EMOJI', { roomId, emoji }), [send, roomId]);

  const playCard = useCallback(
    (cardValue, targetName = null, guessValue = null) => {
      send('LL_PLAY_CARD', { roomId, cardValue, targetName, guessValue });
    },
    [send, roomId]
  );

  const leaveRoom = useCallback(() => {
    if (roomId) send('LL_LEAVE_ROOM', { roomId });
    sessionStorage.removeItem('llRoomId');
    setRoomId(null);
    setRoomData(null);
    setPrivateInfo(null);
    setBaronReveal(null);
  }, [send, roomId]);

  const clearPrivateInfo = useCallback(() => {
    setPrivateInfo(null);
    setBaronReveal(null);
  }, []);

  return {
    send,
    createRoom,
    joinRoom,
    startGame,
    restartGame,
    playCard,
    leaveRoom,
    sendEmoji,
    clearPrivateInfo,
    gameState: { roomId, roomData, privateInfo, baronReveal },
  };
}
