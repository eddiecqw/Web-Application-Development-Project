import { useEffect, useRef, useCallback, useState } from 'react';

export default function useGameSocket(url, eventHandlers = {}) {
  const ws = useRef(null);
  const pendingQueueRef = useRef([]);
  const handlersRef = useRef(eventHandlers);
  const playerIdRef = useRef(null);

  const [currentWord, setCurrentWord] = useState(null);
  const [wordLength, setWordLength] = useState(0);
  const [roomId, setRoomId] = useState(null);
  const [playerId, setPlayerId] = useState(null);
  const [isPainter, setIsPainter] = useState(false);
  const [players, setPlayers] = useState([]);
  const [categories, setCategories] = useState(['all']);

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
        const savedRoomId = sessionStorage.getItem('drawGuessRoomId');
        if (savedRoomId && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'GAME_JOIN_ROOM', data: { roomId: savedRoomId } }));
        }
      }
    };

    socket.onmessage = event => {
      try {
        const parsed = JSON.parse(event.data);
        if (Array.isArray(parsed) || !parsed.type?.startsWith('GAME_')) return;

        const { type, data } = parsed;

        switch (type) {
          case 'GAME_ROOM_CREATED':
          case 'GAME_JOINED':
            setRoomId(data.roomId);
            setPlayerId(data.playerId);
            playerIdRef.current = data.playerId;
            setIsPainter(data.isPainter);
            setPlayers(data.players);
            setCurrentWord(data.word || null);
            setWordLength(data.wordLength || data.word?.length || 0);
            if (data.categories) setCategories(data.categories);
            sessionStorage.setItem('drawGuessRoomId', data.roomId);
            handlersRef.current[type]?.(data);
            break;

          case 'GAME_PLAYER_UPDATE':
            setPlayers(data.players);
            break;

          case 'GAME_DRAW_DATA':
            handlersRef.current['DRAW_DATA_RECEIVED']?.(data);
            break;

          case 'GAME_GUESS':
            handlersRef.current['GUESS_RECEIVED']?.(data);
            break;

          case 'GAME_ERROR':
            alert(data.message);
            sessionStorage.removeItem('drawGuessRoomId');
            setRoomId(null);
            break;

          case 'GAME_GUESS_RESULT':
            setPlayers(prev =>
              prev.map(player => {
                const newScore = data.scoreUpdate?.[player.id];
                return newScore !== undefined ? { ...player, score: newScore } : player;
              })
            );
            handlersRef.current['GUESS_RESULT']?.(data);
            break;

          case 'GAME_NEW_ROUND':
            setPlayers(data.players);
            setIsPainter(data.painterId === playerIdRef.current);
            setCurrentWord(data.word || null);
            setWordLength(data.wordLength || data.word?.length || 0);
            if (data.categories) setCategories(data.categories);
            setTimeout(() => {
              handlersRef.current['GAME_NEW_ROUND']?.(data);
            }, 50);
            break;

          default:
            break;
        }
      } catch (e) {
        console.error('WebSocket message parse error:', e);
      }
    };

    socket.onerror = error => {
      console.error('WebSocket error:', error);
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

  const createRoom = useCallback(settings => send('GAME_CREATE_ROOM', settings), [send]);
  const joinRoom = useCallback(id => send('GAME_JOIN_ROOM', { roomId: id }), [send]);
  const sendDrawData = useCallback(path => send('GAME_DRAW_DATA', { path }), [send]);
  const submitGuess = useCallback(guess => send('GAME_SUBMIT_GUESS', { guess }), [send]);

  const leaveRoom = useCallback(() => {
    send('GAME_LEAVE_ROOM');
    sessionStorage.removeItem('drawGuessRoomId');
    setRoomId(null);
    setCurrentWord(null);
    setWordLength(0);
  }, [send]);

  return {
    send,
    createRoom,
    joinRoom,
    sendDrawData,
    submitGuess,
    leaveRoom,
    gameState: {
      roomId,
      playerId,
      isPainter,
      players,
      currentWord,
      wordLength,
      categories,
    },
  };
}
