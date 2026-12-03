import { useEffect, useRef, useCallback, useState } from 'react';

export default function useMatch3Socket(url) {
  const ws = useRef(null);
  const pendingQueueRef = useRef([]);
  const [roomId, setRoomId] = useState(null);
  const [roomData, setRoomData] = useState(null);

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
        if (Array.isArray(parsed) && parsed[0]) {
          const { type, data } = parsed[0];
          if (type === 'M3_ROOM_CREATED' || type === 'M3_ROOM_UPDATE') {
            setRoomId(data.room.id);
            setRoomData(data.room);
            sessionStorage.setItem('m3RoomId', data.room.id);
          } else if (type === 'M3_ERROR') {
            alert(data.message);
            sessionStorage.removeItem('m3RoomId');
            setRoomId(null);
            setRoomData(null);
          }
        }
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

  const createRoom = useCallback(nickname => send('M3_CREATE_ROOM', { nickname }), [send]);
  const joinRoom = useCallback((id, nickname) => send('M3_JOIN_ROOM', { roomId: id, nickname }), [send]);
  const syncState = useCallback((board, score) => send('M3_SYNC_STATE', { roomId, board, score }), [send, roomId]);
  const leaveRoom = useCallback(() => {
    if (roomId) send('M3_LEAVE_ROOM', { roomId });
    sessionStorage.removeItem('m3RoomId');
    setRoomId(null);
    setRoomData(null);
  }, [roomId, send]);

  return { createRoom, joinRoom, leaveRoom, syncState, gameState: { roomId, roomData } };
}
