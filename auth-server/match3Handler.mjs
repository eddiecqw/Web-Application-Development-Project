import { v4 as uuidv4 } from 'uuid';

export const match3Rooms = {};

function broadcastToRoom(wsServer, roomId) {
  const room = match3Rooms[roomId];
  if (!room) return;
  const message = JSON.stringify([{ type: 'M3_ROOM_UPDATE', data: { room } }]);
  wsServer.clients.forEach(client => {
    if (client._m3RoomId === roomId && client.readyState === 1) {
      client.send(message);
    }
  });
}

function removeMatch3Player(wsServer, roomId, username) {
  const room = match3Rooms[roomId];
  if (!room) return;
  room.players = room.players.filter(p => p.name !== username);
  if (room.players.length === 0) {
    delete match3Rooms[roomId];
  } else {
    if (room.owner === username) {
      room.owner = room.players[0].name;
    }
    broadcastToRoom(wsServer, roomId);
  }
}

export function handleMatch3Message(connection, type, data, wsServer, callbacks) {
  const { username, board, score } = data;
  const roomId = data.roomId ? String(data.roomId).trim().toUpperCase() : data.roomId;

  switch (type) {
    case 'M3_CREATE_ROOM': {
      if (connection._m3RoomId) {
        removeMatch3Player(wsServer, connection._m3RoomId, username);
      }
      const newRoomId = uuidv4().slice(0, 6).toUpperCase();
      match3Rooms[newRoomId] = {
        id: newRoomId,
        owner: username,
        status: 'playing',
        players: [
          {
            name: username,
            nickname: data.nickname || username.split('@')[0],
            score: 0,
            board: null,
            isOnline: true,
          },
        ],
      };
      connection._m3RoomId = newRoomId;
      if (connection.readyState === 1) {
        connection.send(JSON.stringify([{ type: 'M3_ROOM_CREATED', data: { room: match3Rooms[newRoomId] } }]));
      }
      if (callbacks?.onRoomCreated) callbacks.onRoomCreated(newRoomId, '夏日消消樂');
      break;
    }

    case 'M3_JOIN_ROOM': {
      const room = match3Rooms[roomId];
      if (!room) {
        if (connection.readyState === 1) {
          connection.send(JSON.stringify([{ type: 'M3_ERROR', data: { message: '房間不存在或已解散' } }]));
        }
        return;
      }

      if (connection._m3RoomId && connection._m3RoomId !== roomId) {
        removeMatch3Player(wsServer, connection._m3RoomId, username);
      }

      const existingPlayer = room.players.find(p => p.name === username);
      if (!existingPlayer) {
        room.players.push({
          name: username,
          nickname: data.nickname || username.split('@')[0],
          score: 0,
          board: null,
          isOnline: true,
        });
      } else {
        existingPlayer.isOnline = true;
        if (data.nickname) existingPlayer.nickname = data.nickname;
      }

      connection._m3RoomId = roomId;
      broadcastToRoom(wsServer, roomId);
      break;
    }

    case 'M3_SYNC_STATE': {
      const targetId = roomId || connection._m3RoomId;
      const room = match3Rooms[targetId];
      if (room) {
        const player = room.players.find(p => p.name === username);
        if (player) {
          player.score = typeof score === 'number' ? score : player.score;
          player.board = Array.isArray(board) ? board : player.board;
          broadcastToRoom(wsServer, targetId);
        }
      }
      break;
    }

    case 'M3_LEAVE_ROOM': {
      const targetId = roomId || connection._m3RoomId;
      delete connection._m3RoomId;
      if (targetId) {
        removeMatch3Player(wsServer, targetId, username);
      }
      break;
    }
  }
}

export function cleanupMatch3Connection(username, roomId, wsServer) {
  if (!roomId || !match3Rooms[roomId]) return;
  const room = match3Rooms[roomId];
  const player = room.players.find(p => p.name === username);

  if (player) {
    player.isOnline = false;
  }

  if (room.players.every(p => !p.isOnline)) {
    delete match3Rooms[roomId];
  } else {
    if (room.owner === username) {
      const nextOwner = room.players.find(p => p.isOnline);
      if (nextOwner) room.owner = nextOwner.name;
    }
    broadcastToRoom(wsServer, roomId);
  }
}
