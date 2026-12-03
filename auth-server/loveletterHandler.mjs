// loveletterHandler.mjs

export const loveletterRooms = {};

// 16張標準情書卡牌庫
const CARD_DEFINITIONS = [
  { value: 1, name: '衛兵', count: 5 },
  { value: 2, name: '神父', count: 2 },
  { value: 3, name: '男爵', count: 2 },
  { value: 4, name: '侍女', count: 2 },
  { value: 5, name: '王子', count: 2 },
  { value: 6, name: '國王', count: 1 },
  { value: 7, name: '伯爵夫人', count: 1 },
  { value: 8, name: '公主', count: 1 },
];

function createDeck() {
  const deck = [];
  CARD_DEFINITIONS.forEach(def => {
    for (let i = 0; i < def.count; i++) deck.push({ value: def.value, name: def.name });
  });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function clearRoomTimer(room) {
  if (room && room._timer) {
    clearTimeout(room._timer);
    room._timer = null;
  }
}

function getSafeRoomState(room, username) {
  const { deck, removedCard: _removedCard, _timer, ...rest } = room;
  const safeRoom = JSON.parse(JSON.stringify(rest));
  safeRoom.deckCount = deck ? deck.length : 0;

  if (safeRoom.status === 'playing' || safeRoom.status === 'resolving') {
    safeRoom.players.forEach(p => {
      if (p.name !== username && p.isAlive) {
        p.hand = p.hand.map(() => ({ isHidden: true }));
      }
    });
  }
  return safeRoom;
}

function broadcastToRoom(roomId, eventType, wss) {
  const room = loveletterRooms[roomId];
  if (!room) return;
  const playerNames = room.players.map(p => p.name);
  wss.clients.forEach(client => {
    if (client.readyState === 1 && client._username && playerNames.includes(client._username)) {
      const safeRoom = getSafeRoomState(room, client._username);
      client.send(JSON.stringify({ type: eventType, data: { room: safeRoom } }));
    }
  });
}

function checkRoundEnd(roomId, wss, actionLog) {
  const room = loveletterRooms[roomId];
  if (!room) return true;
  const alivePlayers = room.players.filter(p => p.isAlive);

  let roundOver = false;
  let winners = [];

  if (alivePlayers.length === 0) {
    roundOver = true;
    actionLog += ` ➔ 無人存活，本局平手！`;
  } else if (alivePlayers.length === 1) {
    roundOver = true;
    winners = [alivePlayers[0]];
    actionLog += ` ➔ 只剩【${winners[0].name.split('@')[0]}】存活，贏得本局！`;
  } else if (room.deck.length === 0) {
    roundOver = true;
    let maxVal = -1;
    alivePlayers.forEach(p => {
      const topVal = p.hand[0]?.value ?? -1;
      if (topVal > maxVal) maxVal = topVal;
    });

    const tiedPlayers = alivePlayers.filter(p => (p.hand[0]?.value ?? -1) === maxVal);

    if (tiedPlayers.length > 1) {
      tiedPlayers.forEach(p => {
        p.discardSum = p.discarded.reduce((sum, card) => sum + card.value, 0);
      });
      let maxDiscardSum = -1;
      tiedPlayers.forEach(p => {
        if (p.discardSum > maxDiscardSum) maxDiscardSum = p.discardSum;
      });
      winners = tiedPlayers.filter(p => p.discardSum === maxDiscardSum);
      actionLog += ` ➔ 牌庫耗盡！最大點數同為 ${maxVal}，比對棄牌總和後，【${winners
        .map(w => w.name.split('@')[0])
        .join(', ')}】獲勝！`;
    } else {
      winners = tiedPlayers;
      actionLog += ` ➔ 牌庫耗盡！【${winners[0].name.split('@')[0]}】以最大點數 ${maxVal} 獲勝！`;
    }
  }

  if (roundOver) {
    room.status = 'showdown';
    room.actionLog = actionLog;
    winners.forEach(w => {
      const p = room.players.find(player => player.name === w.name);
      if (p) p.tokens += 1;
    });

    broadcastToRoom(roomId, 'LL_SHOWDOWN', wss);
    const gameWinner = room.players.find(p => p.tokens >= room.settings.winTokens);

    clearRoomTimer(room);
    room._timer = setTimeout(() => {
      const currentRoom = loveletterRooms[roomId];
      if (currentRoom) {
        currentRoom._timer = null;
        if (gameWinner) {
          currentRoom.status = 'game_over';
          currentRoom.winner = gameWinner.name;
          broadcastToRoom(roomId, 'LL_GAME_OVER', wss);
        } else {
          currentRoom.status = 'waiting';
          currentRoom.players.forEach(p => {
            p.hand = [];
            p.discarded = [];
            p.isAlive = true;
            p.isProtected = false;
          });
          broadcastToRoom(roomId, 'LL_ROUND_ENDED', wss);
        }
      }
    }, 5000);
    return true;
  }
  return false;
}

function advanceTurn(roomId, wss, actionLog) {
  const room = loveletterRooms[roomId];
  if (!room) return;
  room.actionLog = actionLog;
  if (checkRoundEnd(roomId, wss, actionLog)) return;

  // 防呆保護：確保至少有一位存活玩家，避免無窮迴圈鎖死 Node 事件迴圈
  if (!room.players.some(p => p.isAlive)) return;

  let guard = 0;
  do {
    room.turnIndex = (room.turnIndex + 1) % room.players.length;
    guard++;
  } while (!room.players[room.turnIndex].isAlive && guard <= room.players.length);

  const nextPlayer = room.players[room.turnIndex];
  if (!nextPlayer || !nextPlayer.isAlive) return;

  room.turn = nextPlayer.name;
  nextPlayer.isProtected = false;

  if (room.deck.length > 0) nextPlayer.hand.push(room.deck.pop());
  broadcastToRoom(roomId, 'LL_GAME_UPDATE', wss);
}

export function handleLoveLetterMessage(ws, type, data, wss, callbacks) {
  const { username } = data;
  const roomId = data.roomId ? String(data.roomId).trim().toUpperCase() : data.roomId;

  switch (type) {
    case 'LL_CREATE_ROOM': {
      if (ws._llRoomId) {
        handleLLPlayerLeave(ws._llRoomId, username, wss);
      }
      const newRoomId = Math.random().toString(36).substring(2, 8).toUpperCase();
      ws._llRoomId = newRoomId;

      loveletterRooms[newRoomId] = {
        id: newRoomId,
        owner: username,
        status: 'waiting',
        settings: { winTokens: Number(data.winTokens) || 4 },
        deck: [],
        removedCard: null,
        turnIndex: 0,
        turn: null,
        actionLog: '',
        winner: null,
        _timer: null,
        players: [
          {
            name: username,
            nickname: data.nickname || username.split('@')[0],
            tokens: 0,
            hand: [],
            discarded: [],
            isAlive: true,
            isProtected: false,
          },
        ],
      };
      if (ws.readyState === 1) {
        ws.send(
          JSON.stringify({
            type: 'LL_ROOM_CREATED',
            data: { roomId: newRoomId, room: getSafeRoomState(loveletterRooms[newRoomId], username) },
          })
        );
      }
      if (callbacks && callbacks.onRoomCreated) callbacks.onRoomCreated(newRoomId, '情書 (Love Letter)');
      break;
    }

    case 'LL_JOIN_ROOM': {
      const room = loveletterRooms[roomId];
      if (!room) {
        return ws.send(JSON.stringify({ type: 'LL_ERROR', data: { message: '房間不存在或已解散' } }));
      }
      const alreadyIn = room.players.some(p => p.name === username);
      if (!alreadyIn && room.status !== 'waiting') {
        return ws.send(JSON.stringify({ type: 'LL_ERROR', data: { message: '遊戲進行中，無法加入' } }));
      }
      if (!alreadyIn && room.players.length >= 4) {
        return ws.send(JSON.stringify({ type: 'LL_ERROR', data: { message: '情書房間上限為 4 人，無法加入' } }));
      }

      if (ws._llRoomId && ws._llRoomId !== roomId) {
        handleLLPlayerLeave(ws._llRoomId, username, wss);
      }
      ws._llRoomId = roomId;

      if (!alreadyIn) {
        room.players.push({
          name: username,
          nickname: data.nickname || username.split('@')[0],
          tokens: 0,
          hand: [],
          discarded: [],
          isAlive: true,
          isProtected: false,
        });
      }
      broadcastToRoom(roomId, 'LL_PLAYER_JOINED', wss);
      break;
    }

    case 'LL_START_GAME': {
      const room = loveletterRooms[roomId];
      if (!room || room.owner !== username || room.status !== 'waiting') return;
      if (room.players.length < 2) {
        return ws.send(JSON.stringify({ type: 'LL_ERROR', data: { message: '情書至少需要 2 名玩家才能開始！' } }));
      }
      clearRoomTimer(room);
      room.status = 'playing';
      room.deck = createDeck();
      room.removedCard = room.deck.pop();
      room.players.forEach(p => {
        p.hand = [room.deck.pop()];
        p.discarded = [];
        p.isAlive = true;
        p.isProtected = false;
      });
      room.turnIndex = Math.floor(Math.random() * room.players.length);
      room.turn = room.players[room.turnIndex].name;
      room.actionLog = '遊戲開始！';
      room.players[room.turnIndex].hand.push(room.deck.pop());
      broadcastToRoom(roomId, 'LL_GAME_STARTED', wss);
      break;
    }

    case 'LL_RESTART_GAME': {
      const room = loveletterRooms[roomId];
      if (!room || room.owner !== username) return;

      clearRoomTimer(room);
      room.status = 'waiting';
      room.winner = null;
      room.actionLog = '準備開始新的一局...';
      room.deck = [];
      room.removedCard = null;

      room.players.forEach(p => {
        p.tokens = 0;
        p.hand = [];
        p.discarded = [];
        p.isAlive = true;
        p.isProtected = false;
      });

      broadcastToRoom(roomId, 'LL_ROUND_ENDED', wss);
      break;
    }

    case 'LL_PLAY_CARD': {
      const room = loveletterRooms[roomId];
      if (!room || room.status !== 'playing' || room.turn !== username) return;
      const player = room.players[room.turnIndex];
      if (!player || player.name !== username) return;

      const { cardValue, targetName, guessValue } = data;

      const cardIndex = player.hand.findIndex(c => c.value === cardValue);
      if (cardIndex === -1) return;

      const hasCountess = player.hand.some(c => c.value === 7);
      const hasKingOrPrince = player.hand.some(c => c.value === 5 || c.value === 6);
      if (hasCountess && hasKingOrPrince && cardValue !== 7) {
        return ws.send(JSON.stringify({ type: 'LL_ERROR', data: { message: '必須強制打出伯爵夫人！' } }));
      }

      if (cardValue === 1 && targetName && guessValue === 1) {
        return ws.send(JSON.stringify({ type: 'LL_ERROR', data: { message: '衛兵不能猜測衛兵！' } }));
      }

      const rawTarget = targetName ? room.players.find(p => p.name === targetName) : null;
      const needsOtherTarget = [1, 2, 3, 6].includes(cardValue);

      // 防止指定已淘汰玩家或在不允許的牌上指定自己
      const targetPlayer =
        rawTarget && rawTarget.isAlive && (!needsOtherTarget || rawTarget.name !== username)
          ? rawTarget
          : null;

      const playedCard = player.hand.splice(cardIndex, 1)[0];
      player.discarded.push(playedCard);

      let actionLog = `【${username.split('@')[0]}】打出了 [${playedCard.name}]`;

      if (targetPlayer && targetPlayer.isProtected && cardValue !== 5) {
        actionLog += `，但目標受侍女保護，無事發生。`;
      } else if (targetPlayer && targetPlayer.isProtected && cardValue === 5 && targetPlayer.name !== username) {
        actionLog += `，但目標受侍女保護，無事發生。`;
      } else if (needsOtherTarget && !targetPlayer) {
        actionLog += `，但沒有可選目標，無事發生。`;
      } else {
        switch (cardValue) {
          case 1: {
            const guessedDef = CARD_DEFINITIONS.find(c => c.value === Number(guessValue) && c.value !== 1);
            if (targetPlayer && guessedDef && targetPlayer.hand[0]) {
              actionLog += `，猜測【${targetName.split('@')[0]}】是 [${guessedDef.name}]`;
              if (targetPlayer.hand[0].value === guessedDef.value) {
                targetPlayer.isAlive = false;
                actionLog += ` ➔ 猜中了！目標出局！`;
              } else {
                actionLog += ` ➔ 猜錯了。`;
              }
            } else {
              actionLog += `，但沒有可選目標，無事發生。`;
            }
            break;
          }
          case 2:
            if (targetPlayer) {
              actionLog += `，偷看了【${targetName.split('@')[0]}】的手牌。`;
              if (ws.readyState === 1) {
                ws.send(JSON.stringify({ type: 'LL_PRIVATE_INFO', data: { targetName, hand: targetPlayer.hand } }));
              }
            }
            break;
          case 3:
            if (targetPlayer && player.hand[0] && targetPlayer.hand[0]) {
              const myCard = player.hand[0];
              const targetCard = targetPlayer.hand[0];
              actionLog += `，與【${targetName.split('@')[0]}】秘密對決`;
              if (myCard.value > targetCard.value) {
                targetPlayer.isAlive = false;
                actionLog += ` ➔ 贏了！目標出局。`;
              } else if (myCard.value < targetCard.value) {
                player.isAlive = false;
                actionLog += ` ➔ 輸了！自己出局。`;
              } else {
                actionLog += ` ➔ 平手，無事發生。`;
              }

              const baronData = { playerA: username, cardA: myCard, playerB: targetName, cardB: targetCard };
              wss.clients.forEach(client => {
                if (client.readyState === 1 && client._llRoomId === roomId) {
                  if (client._username === username || client._username === targetName) {
                    client.send(JSON.stringify({ type: 'LL_BARON_REVEAL', data: baronData }));
                  }
                }
              });
            }
            break;
          case 4:
            player.isProtected = true;
            actionLog += `，獲得一回合的保護盾🛡️。`;
            break;
          case 5: {
            const effectiveTarget = targetPlayer || player;
            if (effectiveTarget && effectiveTarget.hand.length > 0) {
              actionLog += `，強迫【${effectiveTarget.name.split('@')[0]}】棄牌`;
              const discarded = effectiveTarget.hand.pop();
              effectiveTarget.discarded.push(discarded);
              if (discarded.value === 8) {
                effectiveTarget.isAlive = false;
                actionLog += ` ➔ 目標棄掉了公主，直接出局！`;
              } else {
                const newCard = room.deck.length > 0 ? room.deck.pop() : room.removedCard;
                if (newCard) effectiveTarget.hand.push(newCard);
                actionLog += ` ➔ 目標重新抽了一張牌。`;
              }
            }
            break;
          }
          case 6:
            if (targetPlayer) {
              const temp = player.hand[0];
              player.hand[0] = targetPlayer.hand[0];
              targetPlayer.hand[0] = temp;
              actionLog += `，與【${targetName.split('@')[0]}】交換了手牌！`;
            }
            break;
          case 7:
            actionLog += `，什麼都沒做。`;
            break;
          case 8:
            player.isAlive = false;
            actionLog += `，主動丟棄了公主！自己出局。`;
            break;
        }
      }

      // 淘汰者強制攤牌
      room.players.forEach(p => {
        if (!p.isAlive && p.hand.length > 0) {
          p.discarded.push(...p.hand);
          p.hand = [];
        }
      });

      room.status = 'resolving';
      room.actionLog = actionLog;
      broadcastToRoom(roomId, 'LL_GAME_UPDATE', wss);

      clearRoomTimer(room);
      room._timer = setTimeout(() => {
        const currentRoom = loveletterRooms[roomId];
        if (currentRoom && currentRoom.status === 'resolving') {
          currentRoom._timer = null;
          currentRoom.status = 'playing';
          advanceTurn(roomId, wss, actionLog);
        }
      }, 3500);
      break;
    }

    case 'LL_SEND_EMOJI': {
      const room = loveletterRooms[roomId];
      if (!room) return;
      const playerNames = room.players.map(p => p.name);
      wss.clients.forEach(client => {
        if (client.readyState === 1 && client._username && playerNames.includes(client._username)) {
          client.send(JSON.stringify({ type: 'LL_SHOW_EMOJI', data: { username, emoji: data.emoji } }));
        }
      });
      break;
    }

    case 'LL_LEAVE_ROOM': {
      const targetId = roomId || ws._llRoomId;
      delete ws._llRoomId;
      if (targetId) handleLLPlayerLeave(targetId, username, wss);
      break;
    }
  }
}

function handleLLPlayerLeave(roomId, username, wss) {
  const room = loveletterRooms[roomId];
  if (!room) return;

  const wasInRoom = room.players.some(p => p.name === username);
  if (!wasInRoom) return;

  const leavingPlayer = room.players.find(p => p.name === username);
  const displayName = leavingPlayer?.nickname || username.split('@')[0];

  room.players = room.players.filter(p => p.name !== username);
  if (room.players.length === 0) {
    clearRoomTimer(room);
    delete loveletterRooms[roomId];
    return;
  }
  if (room.owner === username) room.owner = room.players[0].name;

  if (room.status === 'playing' || room.status === 'resolving') {
    clearRoomTimer(room);
    room.status = 'waiting';
    room.actionLog = '準備開始新的一局...';
    room.players.forEach(p => {
      p.hand = [];
      p.discarded = [];
      p.isAlive = true;
      p.isProtected = false;
    });

    const errorData = JSON.stringify({
      type: 'LL_ERROR',
      data: { message: `玩家【${displayName}】中途離開，本局強制結束！` },
    });

    const playerNames = room.players.map(p => p.name);
    wss.clients.forEach(c => {
      if (c.readyState === 1 && c._username && playerNames.includes(c._username)) {
        c.send(errorData);
      }
    });

    broadcastToRoom(roomId, 'LL_ROUND_ENDED', wss);
  } else {
    broadcastToRoom(roomId, 'LL_PLAYER_JOINED', wss);
  }
}

export function cleanupLoveLetterConnection(username, roomId, wss) {
  if (!roomId) return;
  handleLLPlayerLeave(roomId, username, wss);
}
