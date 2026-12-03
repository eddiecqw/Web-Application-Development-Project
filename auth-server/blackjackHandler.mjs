// blackjackHandler.mjs

export const blackjackRooms = {};

// ==========================================
// 1. 核心演算法
// ==========================================
function createShoe(deckCount = 4) {
  const suits = ['♠', '♥', '♣', '♦'];
  const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
  const shoe = [];
  for (let d = 0; d < deckCount; d++) {
    for (const suit of suits) {
      for (const rank of ranks) {
        const value = rank === 'A' ? 11 : ['J', 'Q', 'K'].includes(rank) ? 10 : parseInt(rank, 10);
        const color = suit === '♥' || suit === '♦' ? 'red' : 'black';
        shoe.push({ suit, rank, value, color });
      }
    }
  }
  for (let i = shoe.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
  }
  return shoe;
}

function drawCard(room) {
  if (!room.shoe || room.shoe.length === 0) {
    room.shoe = createShoe(room.settings?.deckCount || 4);
  }
  return room.shoe.pop();
}

function clearRoomTimer(room) {
  if (room && room._showdownTimer) {
    clearTimeout(room._showdownTimer);
    room._showdownTimer = null;
  }
}

function calculateScore(hand) {
  let score = 0;
  let aces = 0;
  for (const card of hand) {
    if (!card || card.isHidden) continue;
    score += card.value;
    if (card.rank === 'A') aces += 1;
  }
  while (score > 21 && aces > 0) {
    score -= 10;
    aces -= 1;
  }
  return score;
}

// 針對不同玩家，客製化過濾暗牌
function getSafeRoomState(room, username) {
  const { shoe: _shoe, _showdownTimer, ...rest } = room;
  const safeRoom = JSON.parse(JSON.stringify(rest));

  if (safeRoom.status === 'playing') {
    if (safeRoom.dealer && safeRoom.dealer.hand.length >= 2) {
      safeRoom.dealer.hand[1] = { isHidden: true };
      safeRoom.dealer.score = calculateScore([safeRoom.dealer.hand[0]]);
    }
    safeRoom.players.forEach(p => {
      if (p.name !== username && p.hand.length > 0) {
        p.hand = p.hand.map((card, idx) => (idx === 0 ? card : { isHidden: true }));
        p.score = calculateScore([p.hand[0]]);
      }
    });
  }
  return safeRoom;
}

function broadcastToRoom(roomId, eventType, wss) {
  const room = blackjackRooms[roomId];
  if (!room) return;
  const playerNames = room.players.map(p => p.name);
  wss.clients.forEach(client => {
    if (client.readyState === 1 && client._username && playerNames.includes(client._username)) {
      const safeRoom = getSafeRoomState(room, client._username);
      client.send(JSON.stringify({ type: eventType, data: { room: safeRoom } }));
    }
  });
}

// ==========================================
// 2. 回合推進與結算邏輯
// ==========================================
function advanceTurn(roomId, wss, activeEventType = 'BJ_GAME_UPDATE') {
  const room = blackjackRooms[roomId];
  if (!room) return;

  room.currentPlayerIndex += 1;

  while (
    room.currentPlayerIndex < room.players.length &&
    room.players[room.currentPlayerIndex].name === room.dealerName
  ) {
    room.currentPlayerIndex++;
  }

  if (room.currentPlayerIndex >= room.players.length) {
    room.status = 'showdown';
    room.turn = 'dealer';

    while (room.dealer.score < 17) {
      room.dealer.hand.push(drawCard(room));
      room.dealer.score = calculateScore(room.dealer.hand);
    }

    let dealerProfit = 0;
    const isDealerBJ = room.dealer.score === 21 && room.dealer.hand.length === 2;

    room.players.forEach(player => {
      if (player.name === room.dealerName) return;

      const pScore = player.score;
      const dScore = room.dealer.score;
      const bet = player.currentBet;
      const isPlayerBJ = pScore === 21 && player.hand.length === 2;

      if (pScore > 21) {
        player.result = '爆牌 (Bust)';
        player.scoreChange = -bet;
        dealerProfit += bet;
      } else if (isPlayerBJ && !isDealerBJ) {
        player.result = 'Blackjack! 贏 1.5 倍';
        player.chips += bet + bet * 1.5;
        player.scoreChange = bet * 1.5;
        dealerProfit -= bet * 1.5;
      } else if (isDealerBJ && !isPlayerBJ) {
        player.result = '莊家 Blackjack';
        player.scoreChange = -bet;
        dealerProfit += bet;
      } else if (dScore > 21) {
        player.result = '莊家爆牌，你贏了！';
        player.chips += bet * 2;
        player.scoreChange = bet;
        dealerProfit -= bet;
      } else if (pScore > dScore) {
        player.result = '贏了！';
        player.chips += bet * 2;
        player.scoreChange = bet;
        dealerProfit -= bet;
      } else if (pScore === dScore) {
        player.result = '平手 (Push)';
        player.chips += bet;
        player.scoreChange = 0;
      } else {
        player.result = '莊家獲勝';
        player.scoreChange = -bet;
        dealerProfit += bet;
      }
    });

    const dealerPlayer = room.players.find(p => p.name === room.dealerName);
    if (dealerPlayer) {
      dealerPlayer.chips += dealerProfit;
      dealerPlayer.scoreChange = dealerProfit;
      dealerPlayer.result =
        dealerProfit >= 0 ? `當莊贏了 ${dealerProfit}` : `當莊輸了 ${Math.abs(dealerProfit)}`;
    }

    broadcastToRoom(roomId, 'BJ_SHOWDOWN', wss);

    clearRoomTimer(room);
    room._showdownTimer = setTimeout(() => {
      const currentRoom = blackjackRooms[roomId];
      if (currentRoom) {
        currentRoom._showdownTimer = null;
        currentRoom.status = 'waiting';
        if (currentRoom.settings.rotateDealer && currentRoom.players.length > 0) {
          currentRoom.dealerIndex = (currentRoom.dealerIndex + 1) % currentRoom.players.length;
          currentRoom.dealerName = currentRoom.players[currentRoom.dealerIndex].name;
        }
        currentRoom.players.forEach(p => {
          p.hand = [];
          p.score = 0;
          p.currentBet = 0;
          p.result = null;
          p.scoreChange = 0;
          p.status = 'waiting';
        });
        currentRoom.dealer = { hand: [], score: 0 };
        broadcastToRoom(roomId, 'BJ_ROUND_ENDED', wss);
      }
    }, 4000);
  } else {
    room.turn = room.players[room.currentPlayerIndex].name;
    if (room.players[room.currentPlayerIndex].score === 21) {
      advanceTurn(roomId, wss, activeEventType);
    } else {
      broadcastToRoom(roomId, activeEventType, wss);
    }
  }
}

// 處理玩家離開房間與房主繼承
function handlePlayerLeave(roomId, username, wss) {
  const room = blackjackRooms[roomId];
  if (!room) return;

  const leavingIdx = room.players.findIndex(p => p.name === username);
  if (leavingIdx === -1) return;

  room.players.splice(leavingIdx, 1);

  if (room.players.length === 0) {
    clearRoomTimer(room);
    delete blackjackRooms[roomId];
    return;
  }

  if (room.owner === username) {
    room.owner = room.players[0].name;
  }
  room.dealerIndex = room.dealerIndex % room.players.length;

  if (room.status === 'playing') {
    if (room.dealerName === username) {
      clearRoomTimer(room);
      wss.clients.forEach(c => {
        if (c.readyState === 1 && c._bjRoomId === roomId) {
          c.send(JSON.stringify({ type: 'BJ_ERROR', data: { message: '莊家離開房間，本局底注已退還並強制結束！' } }));
        }
      });
      room.status = 'waiting';
      room.dealerName = room.settings.rotateDealer ? room.players[room.dealerIndex].name : 'System';
      room.players.forEach(p => {
        p.chips += p.currentBet || 0;
        p.hand = [];
        p.score = 0;
        p.currentBet = 0;
        p.result = null;
        p.scoreChange = 0;
        p.status = 'waiting';
      });
      room.dealer = { hand: [], score: 0 };
      broadcastToRoom(roomId, 'BJ_ROUND_ENDED', wss);
      return;
    }

    if (leavingIdx < room.currentPlayerIndex) {
      room.currentPlayerIndex -= 1;
    } else if (room.turn === username) {
      room.currentPlayerIndex -= 1;
      advanceTurn(roomId, wss);
      return;
    }
  } else if (room.status === 'waiting' && room.settings.rotateDealer && room.dealerName === username) {
    room.dealerName = room.players[room.dealerIndex].name;
  }

  broadcastToRoom(roomId, 'BJ_PLAYER_JOINED', wss);
}

// ==========================================
// 3. 路由處理器
// ==========================================
export function handleBlackjackMessage(ws, type, data, wss, callbacks) {
  const { username } = data;
  const roomId = data.roomId ? String(data.roomId).trim().toUpperCase() : data.roomId;

  switch (type) {
    case 'BJ_CREATE_ROOM': {
      if (ws._bjRoomId) {
        handlePlayerLeave(ws._bjRoomId, username, wss);
      }

      const newRoomId = Math.random().toString(36).substring(2, 8).toUpperCase();
      ws._bjRoomId = newRoomId;

      const settings = {
        timeLimit: Number(data.timeLimit) || 15,
        baseBet: Number(data.baseBet) || 10,
        deckCount: Number(data.deckCount) || 4,
        rotateDealer: Boolean(data.rotateDealer),
      };

      blackjackRooms[newRoomId] = {
        id: newRoomId,
        owner: username,
        status: 'waiting',
        settings,
        shoe: [],
        dealerIndex: 0,
        dealerName: settings.rotateDealer ? username : 'System',
        dealer: { hand: [], score: 0 },
        players: [
          {
            name: username,
            nickname: data.nickname || username.split('@')[0],
            chips: 1000,
            hand: [],
            score: 0,
            currentBet: 0,
            result: null,
            scoreChange: 0,
            status: 'waiting',
          },
        ],
      };

      if (ws.readyState === 1) {
        ws.send(
          JSON.stringify({
            type: 'BJ_ROOM_CREATED',
            data: { roomId: newRoomId, room: getSafeRoomState(blackjackRooms[newRoomId], username) },
          })
        );
      }

      if (callbacks && callbacks.onRoomCreated) callbacks.onRoomCreated(newRoomId, '21點 (Blackjack)');
      break;
    }

    case 'BJ_JOIN_ROOM': {
      const room = blackjackRooms[roomId];
      if (!room) {
        return ws.send(JSON.stringify({ type: 'BJ_ERROR', data: { message: '房間不存在或已解散' } }));
      }
      const alreadyIn = room.players.some(p => p.name === username);
      if (!alreadyIn && room.status !== 'waiting') {
        return ws.send(JSON.stringify({ type: 'BJ_ERROR', data: { message: '遊戲進行中，無法加入' } }));
      }
      if (!alreadyIn && room.players.length >= 6) {
        return ws.send(JSON.stringify({ type: 'BJ_ERROR', data: { message: '房間人數已滿，無法加入' } }));
      }

      if (ws._bjRoomId && ws._bjRoomId !== roomId) {
        handlePlayerLeave(ws._bjRoomId, username, wss);
      }
      ws._bjRoomId = roomId;

      if (!alreadyIn) {
        room.players.push({
          name: username,
          nickname: data.nickname || username.split('@')[0],
          chips: 1000,
          hand: [],
          score: 0,
          currentBet: 0,
          result: null,
          scoreChange: 0,
          status: 'waiting',
        });
      }
      broadcastToRoom(roomId, 'BJ_PLAYER_JOINED', wss);
      break;
    }

    case 'BJ_START_GAME': {
      const room = blackjackRooms[roomId];
      if (!room || room.owner !== username || room.status !== 'waiting') return;

      if (room.settings.rotateDealer && room.players.length < 2) {
        return ws.send(JSON.stringify({ type: 'BJ_ERROR', data: { message: '輪流做莊模式至少需要 2 名玩家！' } }));
      }

      clearRoomTimer(room);
      room.status = 'playing';
      room.shoe = createShoe(room.settings.deckCount);

      if (room.settings.rotateDealer) {
        room.dealerIndex = room.dealerIndex % room.players.length;
        room.dealerName = room.players[room.dealerIndex].name;
      } else {
        room.dealerName = 'System';
      }

      room.players.forEach(player => {
        if (player.name === room.dealerName) {
          player.status = 'dealer';
          player.hand = [];
          player.score = 0;
          player.currentBet = 0;
          player.result = null;
          player.scoreChange = 0;
        } else {
          player.chips -= room.settings.baseBet;
          player.currentBet = room.settings.baseBet;
          player.result = null;
          player.scoreChange = 0;
          player.hand = [drawCard(room), drawCard(room)];
          player.score = calculateScore(player.hand);
          player.status = 'playing';
        }
      });

      room.dealer = { hand: [drawCard(room), drawCard(room)] };
      room.dealer.score = calculateScore(room.dealer.hand);

      room.currentPlayerIndex = -1;
      advanceTurn(roomId, wss, 'BJ_GAME_STARTED');
      break;
    }

    case 'BJ_HIT': {
      const room = blackjackRooms[roomId];
      if (!room || room.status !== 'playing' || room.turn !== username) return;

      const player = room.players.find(p => p.name === username);
      if (!player) return;

      player.hand.push(drawCard(room));
      player.score = calculateScore(player.hand);

      if (player.score >= 21) advanceTurn(roomId, wss);
      else broadcastToRoom(roomId, 'BJ_GAME_UPDATE', wss);
      break;
    }

    case 'BJ_STAND': {
      const room = blackjackRooms[roomId];
      if (!room || room.status !== 'playing' || room.turn !== username) return;
      advanceTurn(roomId, wss);
      break;
    }

    case 'BJ_SEND_EMOJI': {
      const room = blackjackRooms[roomId];
      if (!room) return;
      const playerNames = room.players.map(p => p.name);
      wss.clients.forEach(client => {
        if (client.readyState === 1 && client._username && playerNames.includes(client._username)) {
          client.send(JSON.stringify({ type: 'BJ_SHOW_EMOJI', data: { username, emoji: data.emoji } }));
        }
      });
      break;
    }

    case 'BJ_LEAVE_ROOM': {
      const targetId = roomId || ws._bjRoomId;
      delete ws._bjRoomId;
      if (targetId) handlePlayerLeave(targetId, username, wss);
      break;
    }
  }
}

export function cleanupBlackjackConnection(username, roomId, wss) {
  if (!roomId) return;
  handlePlayerLeave(roomId, username, wss);
}
