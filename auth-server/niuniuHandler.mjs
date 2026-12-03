// niuniuHandler.mjs

export const niuniuRooms = {};

// ==========================================
// 1. 核心演算法：洗牌與牌型判斷
// ==========================================
function createDeck() {
  const suits = ['♠', '♥', '♣', '♦'];
  const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const newDeck = [];

  for (const suit of suits) {
    for (const rank of ranks) {
      const value = isNaN(rank) ? (rank === 'A' ? 1 : 10) : parseInt(rank, 10);
      const numValue = isNaN(rank)
        ? rank === 'A'
          ? 1
          : rank === 'J'
            ? 11
            : rank === 'Q'
              ? 12
              : 13
        : parseInt(rank, 10);
      const suitValue = suit === '♠' ? 4 : suit === '♥' ? 3 : suit === '♣' ? 2 : 1;
      const color = suit === '♥' || suit === '♦' ? 'red' : 'black';

      newDeck.push({ suit, rank, value, numValue, suitValue, color });
    }
  }

  for (let i = newDeck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [newDeck[i], newDeck[j]] = [newDeck[j], newDeck[i]];
  }
  return newDeck;
}

function clearRoomTimer(room) {
  if (room && room._showdownTimer) {
    clearTimeout(room._showdownTimer);
    room._showdownTimer = null;
  }
}

// 後端自動驗證牌型最高權重 (防止前端竄改封包作弊)
function evaluateHand(hand) {
  if (!Array.isArray(hand) || hand.length !== 5) return { type: '無牛', weight: 0 };

  const isFiveSmall = hand.every(c => c.value < 5) && hand.reduce((sum, c) => sum + c.value, 0) <= 10;
  if (isFiveSmall) return { type: '五小牛', weight: 1000 };

  const rankCounts = {};
  hand.forEach(c => {
    rankCounts[c.rank] = (rankCounts[c.rank] || 0) + 1;
  });
  if (Object.values(rankCounts).includes(4)) return { type: '四炸', weight: 900 };

  const isFiveFlower = hand.every(c => ['J', 'Q', 'K'].includes(c.rank));
  if (isFiveFlower) return { type: '五花牛', weight: 800 };

  let maxNiu = 0;
  let hasNiu = false;

  for (let i = 0; i < hand.length - 2; i++) {
    for (let j = i + 1; j < hand.length - 1; j++) {
      for (let k = j + 1; k < hand.length; k++) {
        if ((hand[i].value + hand[j].value + hand[k].value) % 10 === 0) {
          hasNiu = true;
          const remaining = hand.filter((_, idx) => idx !== i && idx !== j && idx !== k);
          const niuValue = (remaining[0].value + remaining[1].value) % 10;
          const currentNiu = niuValue === 0 ? 10 : niuValue;
          if (currentNiu > maxNiu) maxNiu = currentNiu;
        }
      }
    }
  }

  if (hasNiu) return { type: maxNiu === 10 ? '鬥牛 (牛牛)' : `牛${maxNiu}`, weight: maxNiu * 10 };
  return { type: '無牛', weight: 0 };
}

function sanitizeManualResult(hand, manualResult) {
  const best = evaluateHand(hand);
  if (!manualResult || typeof manualResult.weight !== 'number' || manualResult.weight <= 0) {
    return { type: '無牛', weight: 0 };
  }
  if (manualResult.weight > best.weight) {
    return best;
  }
  const allowedWeights = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 800, 900, 1000];
  if (!allowedWeights.includes(manualResult.weight)) {
    return { type: '無牛', weight: 0 };
  }
  return { type: String(manualResult.type || best.type), weight: manualResult.weight };
}

function getHighestCard(hand) {
  if (!hand || hand.length === 0) return null;
  return hand.reduce((max, card) => {
    if (card.numValue > max.numValue) return card;
    if (card.numValue === max.numValue && card.suitValue > max.suitValue) return card;
    return max;
  }, hand[0]);
}

function compareHands(handA, resultA, handB, resultB) {
  if (!resultA || !resultB) return false;
  if (resultA.weight > resultB.weight) return true;
  if (resultA.weight < resultB.weight) return false;
  const highA = getHighestCard(handA);
  const highB = getHighestCard(handB);
  if (!highA || !highB) return false;
  if (highA.numValue > highB.numValue) return true;
  if (highA.numValue < highB.numValue) return false;
  return highA.suitValue > highB.suitValue;
}

function getMultiplier(weight) {
  if (weight >= 800) return 5;
  if (weight === 100) return 4;
  if (weight === 90) return 3;
  if (weight >= 70) return 2;
  return 1;
}

// 隱藏遊玩階段對手手牌，防止封包透視
function getSafeRoomState(room, username) {
  const { _showdownTimer, ...rest } = room;
  const safeRoom = JSON.parse(JSON.stringify(rest));

  if (safeRoom.status === 'playing') {
    safeRoom.players.forEach(p => {
      if (p.name !== username && Array.isArray(p.hand) && p.hand.length > 0) {
        p.hand = p.hand.map(() => ({ isHidden: true }));
        p.result = null;
      }
    });
  }
  return safeRoom;
}

function broadcastRoomEvent(roomId, eventType, wss, extraData = {}) {
  const room = niuniuRooms[roomId];
  if (!room) return;
  const playerNames = room.players.map(p => p.name);

  wss.clients.forEach(client => {
    if (client.readyState === 1 && client._username && playerNames.includes(client._username)) {
      const safeRoom = getSafeRoomState(room, client._username);
      client.send(JSON.stringify({ type: eventType, data: { ...extraData, room: safeRoom } }));
    }
  });
}

function broadcastRawToRoom(roomId, payload, wss) {
  const room = niuniuRooms[roomId];
  if (!room) return;
  const playerNames = room.players.map(p => p.name);
  const serialized = JSON.stringify(payload);

  wss.clients.forEach(client => {
    if (client.readyState === 1 && client._username && playerNames.includes(client._username)) {
      client.send(serialized);
    }
  });
}

function handleNiuNiuPlayerRemove(roomId, username, wss, isDisconnect = false) {
  const room = niuniuRooms[roomId];
  if (!room) return;

  const wasInRoom = room.players.some(p => p.name === username);
  if (!wasInRoom) return;

  room.players = room.players.filter(p => p.name !== username);

  if (room.players.length === 0) {
    clearRoomTimer(room);
    delete niuniuRooms[roomId];
    return;
  }

  let ownerChanged = false;
  if (room.owner === username) {
    room.owner = room.players[0].name;
    ownerChanged = true;
  }
  if (room.dealer === username) {
    room.dealerIndex = 0;
    room.dealer = room.players[0].name;
  } else {
    room.dealerIndex = Math.max(0, room.players.findIndex(p => p.name === room.dealer));
  }

  if (room.status === 'playing') {
    clearRoomTimer(room);
    room.status = 'waiting';
    room.players.forEach(p => {
      p.isReady = false;
      p.scoreChange = 0;
      p.result = null;
      p.hand = [];
    });
    broadcastRawToRoom(
      roomId,
      {
        type: 'NIUNIU_ERROR',
        data: { message: isDisconnect ? '有玩家中途斷線，本局強制結束！' : '有玩家中途離開，本局強制結束！' },
      },
      wss
    );
    broadcastRoomEvent(roomId, 'NIUNIU_ROUND_ENDED', wss);
    return;
  }

  if (ownerChanged) {
    const newOwnerObj = room.players.find(p => p.name === room.owner);
    const ownerDisplay = newOwnerObj?.nickname || room.owner.split('@')[0];
    broadcastRawToRoom(
      roomId,
      {
        type: 'NIUNIU_ERROR',
        data: { message: `房主已${isDisconnect ? '斷線' : '離開'}，【${ownerDisplay}】繼承為新房主！` },
      },
      wss
    );
  }

  broadcastRoomEvent(roomId, 'NIUNIU_PLAYER_JOINED', wss);
}

// ==========================================
// 2. 路由處理器
// ==========================================
export function handleNiuNiuMessage(ws, type, data, wss, callbacks) {
  const { username } = data;
  const roomId = data.roomId ? String(data.roomId).trim().toUpperCase() : data.roomId;

  switch (type) {
    case 'NIUNIU_CREATE_ROOM': {
      if (ws._niuniuRoomId) {
        handleNiuNiuPlayerRemove(ws._niuniuRoomId, username, wss, false);
      }

      const newRoomId = Math.random().toString(36).substring(2, 8).toUpperCase();
      ws._niuniuRoomId = newRoomId;
      const settings = {
        timeLimit: Number(data.timeLimit) || 30,
        rotateDealer: Boolean(data.rotateDealer),
      };

      niuniuRooms[newRoomId] = {
        id: newRoomId,
        owner: username,
        dealer: username,
        dealerIndex: 0,
        status: 'waiting',
        settings,
        players: [
          {
            name: username,
            nickname: data.nickname || username.split('@')[0],
            chips: 1000,
            hand: [],
            result: null,
            scoreChange: 0,
            isReady: false,
          },
        ],
      };

      if (ws.readyState === 1) {
        ws.send(
          JSON.stringify({
            type: 'NIUNIU_ROOM_CREATED',
            data: { roomId: newRoomId, room: getSafeRoomState(niuniuRooms[newRoomId], username) },
          })
        );
      }

      if (callbacks && callbacks.onRoomCreated) {
        callbacks.onRoomCreated(newRoomId);
      }
      break;
    }

    case 'NIUNIU_JOIN_ROOM': {
      const room = niuniuRooms[roomId];
      if (!room) {
        return ws.send(JSON.stringify({ type: 'NIUNIU_ERROR', data: { message: '房間不存在或已解散' } }));
      }

      const alreadyIn = room.players.some(p => p.name === username);
      if (!alreadyIn && room.status !== 'waiting') {
        return ws.send(JSON.stringify({ type: 'NIUNIU_ERROR', data: { message: '遊戲已經開始，無法加入' } }));
      }
      if (!alreadyIn && room.players.length >= 8) {
        return ws.send(JSON.stringify({ type: 'NIUNIU_ERROR', data: { message: '房間人數已達上限，無法加入' } }));
      }

      if (ws._niuniuRoomId && ws._niuniuRoomId !== roomId) {
        handleNiuNiuPlayerRemove(ws._niuniuRoomId, username, wss, false);
      }
      ws._niuniuRoomId = roomId;

      if (!alreadyIn) {
        room.players.push({
          name: username,
          nickname: data.nickname || username.split('@')[0],
          isReady: false,
          hand: [],
          result: null,
          chips: 1000,
          scoreChange: 0,
        });
      }

      broadcastRoomEvent(roomId, 'NIUNIU_PLAYER_JOINED', wss);
      break;
    }

    case 'NIUNIU_START_GAME': {
      const room = niuniuRooms[roomId];
      if (!room || room.owner !== username || room.status !== 'waiting') return;

      if (room.settings.rotateDealer && room.players.length < 2) {
        return ws.send(JSON.stringify({ type: 'NIUNIU_ERROR', data: { message: '輪流做莊模式至少需要 2 名玩家！' } }));
      }

      clearRoomTimer(room);
      room.status = 'playing';
      const deck = createDeck();

      room.players.forEach(player => {
        player.hand = deck.splice(0, 5);
        player.result = null;
        player.isReady = false;
        player.scoreChange = 0;
      });

      broadcastRoomEvent(roomId, 'NIUNIU_GAME_STARTED', wss);
      break;
    }

    case 'NIUNIU_SUBMIT_HAND': {
      const room = niuniuRooms[roomId];
      if (!room || room.status !== 'playing') return;

      const player = room.players.find(p => p.name === username);
      if (player && !player.isReady) {
        player.result = sanitizeManualResult(player.hand, data.manualResult);
        player.isReady = true;

        const allReady = room.players.every(p => p.isReady);

        broadcastRoomEvent(roomId, 'NIUNIU_PLAYER_SUBMITTED', wss, {
          username: player.name,
          allReady,
        });

        if (allReady) {
          const dealer = room.players.find(p => p.name === room.dealer);
          const baseBet = 10;

          room.players.forEach(p => {
            p.scoreChange = 0;
          });

          if (dealer) {
            room.players.forEach(p => {
              if (p.name !== dealer.name) {
                const isDealerWin = compareHands(dealer.hand, dealer.result, p.hand, p.result);
                const winnerResult = isDealerWin ? dealer.result : p.result;
                const multiplier = getMultiplier(winnerResult.weight);
                const amount = baseBet * multiplier;

                if (isDealerWin) {
                  dealer.scoreChange += amount;
                  dealer.chips += amount;
                  p.scoreChange -= amount;
                  p.chips -= amount;
                } else {
                  dealer.scoreChange -= amount;
                  dealer.chips -= amount;
                  p.scoreChange += amount;
                  p.chips += amount;
                }
              }
            });
          }

          room.status = 'showdown';
          broadcastRoomEvent(roomId, 'NIUNIU_SHOWDOWN', wss);

          clearRoomTimer(room);
          room._showdownTimer = setTimeout(() => {
            const currentRoom = niuniuRooms[roomId];
            if (currentRoom) {
              currentRoom._showdownTimer = null;
              currentRoom.status = 'waiting';

              if (currentRoom.settings.rotateDealer && currentRoom.players.length > 0) {
                currentRoom.dealerIndex = (currentRoom.dealerIndex + 1) % currentRoom.players.length;
                currentRoom.dealer = currentRoom.players[currentRoom.dealerIndex].name;
              }

              currentRoom.players.forEach(p => {
                p.isReady = false;
                p.scoreChange = 0;
                p.result = null;
                p.hand = [];
              });
              broadcastRoomEvent(roomId, 'NIUNIU_ROUND_ENDED', wss);
            }
          }, 4000);
        }
      }
      break;
    }

    case 'NIUNIU_LEAVE_ROOM': {
      const targetId = roomId || ws._niuniuRoomId;
      delete ws._niuniuRoomId;
      if (targetId) handleNiuNiuPlayerRemove(targetId, username, wss, false);
      break;
    }

    case 'NIUNIU_SEND_EMOJI': {
      const room = niuniuRooms[roomId];
      if (!room) return;

      broadcastRawToRoom(
        roomId,
        {
          type: 'NIUNIU_SHOW_EMOJI',
          data: { username, emoji: data.emoji },
        },
        wss
      );
      break;
    }
  }
}

export function cleanupNiuNiuConnection(username, roomId, wss) {
  if (!roomId) return;
  handleNiuNiuPlayerRemove(roomId, username, wss, true);
}
