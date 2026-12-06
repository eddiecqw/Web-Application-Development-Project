// match3Handler.mjs
// 支援三種玩法：
// 1. Classic 90s 標準刷榜賽（唯獨此模式成績會計入每月排行榜）
// 2. 1v1 攻防對決（90 秒同種子公平開局、貝殼/大浪/螃蟹干擾、1.5 秒預警與抵銷、雙人 Ready、15 秒斷線寬限、再戰一局）
// 3. 休閒無盡模式（保留既有好友同樂無盡玩法）

import { randomUUID as uuidv4 } from 'crypto';
import { submitClassicScore } from './match3Leaderboard.mjs';

export const match3Rooms = {};
export const classicSessions = {};

const BATTLE_DURATION_SEC = 90;
const COUNTDOWN_DURATION_MS = 3200;
const ATTACK_WARNING_MS = 1500;
const TIDAL_WAVE_COOLDOWN_MS = 10000;
const DISCONNECT_GRACE_MS = 15000;
const INVITE_COOLDOWN_MS = 15000;

// 每個房間的伺服器計時器與待生效攻擊（與序列化物件分離，避免 JSON 迴圈引用）
const roomRuntime = new Map();

function getRuntime(roomId) {
  if (!roomRuntime.has(roomId)) {
    roomRuntime.set(roomId, {
      countdownTimer: null,
      matchTimer: null,
      graceTimer: null,
      pendingAttacks: new Map(),
    });
  }
  return roomRuntime.get(roomId);
}

function clearRuntimeTimers(roomId, { keepGrace = false } = {}) {
  const rt = roomRuntime.get(roomId);
  if (!rt) return;
  if (rt.countdownTimer) {
    clearTimeout(rt.countdownTimer);
    rt.countdownTimer = null;
  }
  if (rt.matchTimer) {
    clearTimeout(rt.matchTimer);
    rt.matchTimer = null;
  }
  if (!keepGrace && rt.graceTimer) {
    clearTimeout(rt.graceTimer);
    rt.graceTimer = null;
  }
  for (const atk of rt.pendingAttacks.values()) {
    if (atk.timer) clearTimeout(atk.timer);
  }
  rt.pendingAttacks.clear();
}

function destroyRoom(roomId) {
  clearRuntimeTimers(roomId);
  roomRuntime.delete(roomId);
  delete match3Rooms[roomId];
}

function getPublicRoom(room) {
  if (!room) return null;
  const now = Date.now();
  return {
    ...room,
    remainingMs: room.status === 'playing' && room.endsAt ? Math.max(0, room.endsAt - now) : null,
    disconnectGrace: room.disconnectGrace
      ? {
          ...room.disconnectGrace,
          remainingMs: Math.max(0, room.disconnectGrace.deadline - now),
        }
      : null,
    players: room.players.map(p => {
      if (room.mode === 'battle') {
        const { board: _omitBoard, ...rest } = p;
        return rest;
      }
      return p;
    }),
  };
}

function sendToUser(wsServer, roomId, username, eventType, data) {
  const message = JSON.stringify([{ type: eventType, data }]);
  wsServer.clients.forEach(client => {
    if (client.readyState === 1 && client._m3RoomId === roomId && client._username === username) {
      client.send(message);
    }
  });
}

function broadcastEventToRoom(wsServer, roomId, eventType, data) {
  const message = JSON.stringify([{ type: eventType, data }]);
  wsServer.clients.forEach(client => {
    if (client._m3RoomId === roomId && client.readyState === 1) {
      client.send(message);
    }
  });
}

function broadcastRoomUpdate(wsServer, roomId) {
  const room = match3Rooms[roomId];
  if (!room) return;
  broadcastEventToRoom(wsServer, roomId, 'M3_ROOM_UPDATE', { room: getPublicRoom(room) });
}

function finishBattle(roomId, wsServer, reason, forcedWinner = null) {
  const room = match3Rooms[roomId];
  if (!room || room.mode !== 'battle' || room.status === 'finished') return;

  clearRuntimeTimers(roomId);
  room.status = 'finished';
  room.disconnectGrace = null;
  room.finishReason = reason;

  let winner = forcedWinner;
  if (!winner && room.players.length >= 2) {
    const [p1, p2] = room.players;
    if (p1.score > p2.score) winner = p1.name;
    else if (p2.score > p1.score) winner = p2.name;
    else winner = 'DRAW';
  } else if (!winner && room.players.length === 1) {
    winner = room.players[0].name;
  }

  room.winner = winner;
  room.players.forEach(p => {
    p.isReady = false;
    p.wantsRematch = false;
  });

  broadcastEventToRoom(wsServer, roomId, 'M3_BATTLE_OVER', {
    room: getPublicRoom(room),
    winner: room.winner,
    reason,
  });
}

function launchBattleCountdown(room, wsServer) {
  const roomId = room.id;
  clearRuntimeTimers(roomId);
  const rt = getRuntime(roomId);

  room.status = 'countdown';
  room.seed = Math.floor(Math.random() * 2147483647) || 1234567;
  room.winner = null;
  room.finishReason = null;
  room.disconnectGrace = null;
  room.startedAt = null;
  room.endsAt = null;

  room.players.forEach(p => {
    p.score = 0;
    p.maxCombo = 0;
    p.attacksLanded = 0;
    p.attacksSent = 0;
    p.attacksOffset = 0;
    p.lastWaveAt = 0;
    p.wantsRematch = false;
    p.board = null;
  });

  broadcastEventToRoom(wsServer, roomId, 'M3_BATTLE_COUNTDOWN', {
    room: getPublicRoom(room),
    seed: room.seed,
    seconds: 3,
  });

  rt.countdownTimer = setTimeout(() => {
    rt.countdownTimer = null;
    const activeRoom = match3Rooms[roomId];
    if (!activeRoom || activeRoom.status !== 'countdown') return;

    if (activeRoom.players.length < 2) {
      activeRoom.status = 'waiting';
      activeRoom.players.forEach(p => {
        p.isReady = false;
      });
      broadcastRoomUpdate(wsServer, roomId);
      return;
    }

    activeRoom.status = 'playing';
    activeRoom.startedAt = Date.now();
    activeRoom.endsAt = activeRoom.startedAt + BATTLE_DURATION_SEC * 1000;

    broadcastEventToRoom(wsServer, roomId, 'M3_BATTLE_START', {
      room: getPublicRoom(activeRoom),
      seed: activeRoom.seed,
      durationSec: BATTLE_DURATION_SEC,
      remainingMs: BATTLE_DURATION_SEC * 1000,
      endsAt: activeRoom.endsAt,
    });

    rt.matchTimer = setTimeout(() => {
      rt.matchTimer = null;
      finishBattle(roomId, wsServer, 'time_up');
    }, BATTLE_DURATION_SEC * 1000 + 600);
  }, COUNTDOWN_DURATION_MS);
}

function removeMatch3Player(wsServer, roomId, username) {
  const room = match3Rooms[roomId];
  if (!room) return;

  const wasInRoom = room.players.some(p => p.name === username);
  if (!wasInRoom) return;

  // 若在 1v1 對戰進行中主動離開，判定留場對手直接獲勝
  if (room.mode === 'battle' && (room.status === 'playing' || room.status === 'countdown')) {
    const remaining = room.players.find(p => p.name !== username);
    room.players = room.players.filter(p => p.name !== username);
    if (remaining) {
      room.owner = remaining.name;
      finishBattle(roomId, wsServer, 'opponent_left', remaining.name);
      return;
    }
    destroyRoom(roomId);
    return;
  }

  room.players = room.players.filter(p => p.name !== username);
  if (room.players.length === 0) {
    destroyRoom(roomId);
    return;
  }

  if (room.owner === username) {
    room.owner = room.players[0].name;
  }

  if (room.mode === 'battle' && room.status === 'finished') {
    room.status = 'waiting';
    room.winner = null;
    room.finishReason = null;
    room.players.forEach(p => {
      p.isReady = false;
      p.wantsRematch = false;
    });
  }

  broadcastRoomUpdate(wsServer, roomId);
}

export async function handleMatch3Message(connection, type, data, wsServer, callbacks) {
  const { username, board, score } = data;
  const roomId = data.roomId ? String(data.roomId).trim().toUpperCase() : data.roomId;

  switch (type) {
    // =====================================================
    // 1. 經典 90 秒標準刷榜賽 (Classic Ranked Mode)
    // =====================================================
    case 'M3_START_CLASSIC': {
      if (connection._m3RoomId) {
        const oldRoomId = connection._m3RoomId;
        delete connection._m3RoomId;
        removeMatch3Player(wsServer, oldRoomId, username);
      }
      if (connection._m3ClassicSessionId) {
        delete classicSessions[connection._m3ClassicSessionId];
      }

      const sessionId = uuidv4();
      const seed = Math.floor(Math.random() * 2147483647) || 9876543;
      const startedAt = Date.now();
      const nickname = String(data.nickname || username.split('@')[0] || '玩家').trim().slice(0, 20);

      classicSessions[sessionId] = {
        id: sessionId,
        username,
        nickname,
        seed,
        startedAt,
        durationSec: 90,
        submitted: false,
      };
      connection._m3ClassicSessionId = sessionId;

      if (connection.readyState === 1) {
        connection.send(
          JSON.stringify([
            {
              type: 'M3_CLASSIC_STARTED',
              data: { sessionId, seed, durationSec: 90, remainingMs: 90 * 1000, startedAt },
            },
          ])
        );
      }
      break;
    }

    case 'M3_SUBMIT_CLASSIC': {
      const targetSessionId = data.sessionId || connection._m3ClassicSessionId;
      const session = targetSessionId ? classicSessions[targetSessionId] : null;
      if (!session || session.username !== username || session.submitted) {
        if (connection.readyState === 1) {
          connection.send(
            JSON.stringify([
              {
                type: 'M3_CLASSIC_RESULT',
                data: { accepted: false, reason: '找不到有效的刷榜對局紀錄或成績已提交' },
              },
            ])
          );
        }
        return;
      }

      session.submitted = true;
      delete classicSessions[targetSessionId];
      if (connection._m3ClassicSessionId === targetSessionId) {
        delete connection._m3ClassicSessionId;
      }

      const elapsedSec = (Date.now() - session.startedAt) / 1000;
      const db = callbacks?.getDb ? callbacks.getDb() : null;
      const result = await submitClassicScore(db, {
        username,
        nickname: data.nickname || session.nickname,
        score: data.score,
        maxCombo: data.maxCombo,
        elapsedSec,
        finishedByDeadlock: Boolean(data.finishedByDeadlock),
      });

      if (result.accepted && result.brokeMonthlyRecord && callbacks?.onNewMonthlyChampion) {
        await callbacks.onNewMonthlyChampion({
          username,
          nickname: result.nickname,
          score: result.score,
        });
      }

      if (connection.readyState === 1) {
        connection.send(JSON.stringify([{ type: 'M3_CLASSIC_RESULT', data: result }]));
      }
      break;
    }

    case 'M3_ABORT_CLASSIC': {
      if (connection._m3ClassicSessionId) {
        delete classicSessions[connection._m3ClassicSessionId];
        delete connection._m3ClassicSessionId;
      }
      break;
    }

    // =====================================================
    // 2. 房間建立與加入（1v1 攻防對決 / 休閒無盡）
    // =====================================================
    case 'M3_CREATE_ROOM': {
      if (connection._m3ClassicSessionId) {
        delete classicSessions[connection._m3ClassicSessionId];
        delete connection._m3ClassicSessionId;
      }
      if (connection._m3RoomId) {
        const oldRoomId = connection._m3RoomId;
        delete connection._m3RoomId;
        removeMatch3Player(wsServer, oldRoomId, username);
      }

      const mode = data.mode === 'casual' ? 'casual' : 'battle';
      const newRoomId = uuidv4().slice(0, 6).toUpperCase();
      const nickname = String(data.nickname || username.split('@')[0] || '玩家').trim().slice(0, 20);

      match3Rooms[newRoomId] = {
        id: newRoomId,
        mode,
        owner: username,
        status: mode === 'battle' ? 'waiting' : 'playing',
        seed: null,
        durationSec: mode === 'battle' ? BATTLE_DURATION_SEC : null,
        startedAt: null,
        endsAt: null,
        lastInviteBroadcastAt: 0,
        winner: null,
        finishReason: null,
        disconnectGrace: null,
        players: [
          {
            name: username,
            nickname,
            score: 0,
            maxCombo: 0,
            attacksLanded: 0,
            attacksSent: 0,
            attacksOffset: 0,
            isReady: false,
            wantsRematch: false,
            isOnline: true,
            lastWaveAt: 0,
            board: null,
          },
        ],
      };
      connection._m3RoomId = newRoomId;

      if (connection.readyState === 1) {
        connection.send(
          JSON.stringify([
            {
              type: 'M3_ROOM_CREATED',
              data: { room: getPublicRoom(match3Rooms[newRoomId]) },
            },
          ])
        );
      }

      // 1v1 模式若勾選立即約戰則廣播；休閒模式維持創房廣播
      if (mode === 'battle' && data.broadcastInvite && callbacks?.onBattleInvite) {
        match3Rooms[newRoomId].lastInviteBroadcastAt = Date.now();
        callbacks.onBattleInvite(newRoomId, nickname);
      } else if (mode === 'casual' && callbacks?.onRoomCreated) {
        callbacks.onRoomCreated(newRoomId, '夏日消消樂 (休閒無盡)');
      }
      break;
    }

    case 'M3_BROADCAST_INVITE': {
      const targetId = roomId || connection._m3RoomId;
      const room = match3Rooms[targetId];
      if (!room || room.mode !== 'battle') return;

      if (room.status !== 'waiting' || room.players.length >= 2) {
        if (connection.readyState === 1) {
          connection.send(
            JSON.stringify([
              { type: 'M3_BATTLE_NOTICE', data: { message: '房間已滿或對局已開始，無需發送約戰。' } },
            ])
          );
        }
        return;
      }

      const now = Date.now();
      const elapsed = now - (room.lastInviteBroadcastAt || 0);
      if (elapsed < INVITE_COOLDOWN_MS) {
        const waitSec = Math.ceil((INVITE_COOLDOWN_MS - elapsed) / 1000);
        if (connection.readyState === 1) {
          connection.send(
            JSON.stringify([
              { type: 'M3_BATTLE_NOTICE', data: { message: `⏳ 約戰廣播冷卻中，請 ${waitSec} 秒後再試` } },
            ])
          );
        }
        return;
      }

      room.lastInviteBroadcastAt = now;
      const host = room.players.find(p => p.name === username) || room.players[0];
      if (callbacks?.onBattleInvite) {
        callbacks.onBattleInvite(room.id, host?.nickname || username.split('@')[0]);
      }
      if (connection.readyState === 1) {
        connection.send(
          JSON.stringify([
            { type: 'M3_INVITE_SENT', data: { message: '📢 已發送約戰邀請到世界大廳！', cooldownSec: 15 } },
          ])
        );
      }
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

      const existingPlayer = room.players.find(p => p.name === username);
      const maxPlayers = room.mode === 'battle' ? 2 : 8;

      if (!existingPlayer) {
        if (room.players.length >= maxPlayers) {
          if (connection.readyState === 1) {
            connection.send(
              JSON.stringify([
                { type: 'M3_ERROR', data: { message: room.mode === 'battle' ? '1v1 對決房間已滿員 (2/2)' : '房間人數已滿' } },
              ])
            );
          }
          return;
        }
        if (room.mode === 'battle' && room.status !== 'waiting') {
          if (connection.readyState === 1) {
            connection.send(JSON.stringify([{ type: 'M3_ERROR', data: { message: '對戰進行中，無法中途加入' } }]));
          }
          return;
        }
      }

      if (connection._m3ClassicSessionId) {
        delete classicSessions[connection._m3ClassicSessionId];
        delete connection._m3ClassicSessionId;
      }
      if (connection._m3RoomId && connection._m3RoomId !== roomId) {
        const oldRoomId = connection._m3RoomId;
        delete connection._m3RoomId;
        removeMatch3Player(wsServer, oldRoomId, username);
      }

      const nickname = String(data.nickname || username.split('@')[0] || '玩家').trim().slice(0, 20);
      if (!existingPlayer) {
        room.players.push({
          name: username,
          nickname,
          score: 0,
          maxCombo: 0,
          attacksLanded: 0,
          attacksSent: 0,
          attacksOffset: 0,
          isReady: false,
          wantsRematch: false,
          isOnline: true,
          lastWaveAt: 0,
          board: null,
        });
      } else {
        existingPlayer.isOnline = true;
        if (data.nickname) existingPlayer.nickname = nickname;

        // 若該玩家在 15 秒斷線寬限期內重連，立刻取消倒數判負！
        if (room.mode === 'battle' && room.disconnectGrace?.username === username) {
          const rt = getRuntime(roomId);
          if (rt.graceTimer) {
            clearTimeout(rt.graceTimer);
            rt.graceTimer = null;
          }
          room.disconnectGrace = null;
          connection._m3RoomId = roomId;
          broadcastEventToRoom(wsServer, roomId, 'M3_OPPONENT_RECONNECTED', {
            room: getPublicRoom(room),
            reconnectedUser: username,
            reconnectedNickname: existingPlayer.nickname,
          });
          return;
        }
      }

      connection._m3RoomId = roomId;
      broadcastRoomUpdate(wsServer, roomId);
      break;
    }

    // =====================================================
    // 3. 1v1 對決：雙人準備、分數同步、攻防干擾、抵銷、死局 KO、再戰
    // =====================================================
    case 'M3_BATTLE_READY': {
      const targetId = roomId || connection._m3RoomId;
      const room = match3Rooms[targetId];
      if (!room || room.mode !== 'battle' || room.status !== 'waiting') return;

      const player = room.players.find(p => p.name === username);
      if (!player) return;

      player.isReady = typeof data.isReady === 'boolean' ? data.isReady : !player.isReady;

      if (room.players.length === 2 && room.players.every(p => p.isReady && p.isOnline)) {
        launchBattleCountdown(room, wsServer);
      } else {
        broadcastRoomUpdate(wsServer, targetId);
      }
      break;
    }

    case 'M3_BATTLE_SCORE': {
      const targetId = roomId || connection._m3RoomId;
      const room = match3Rooms[targetId];
      if (!room || room.mode !== 'battle' || room.status !== 'playing') return;

      const player = room.players.find(p => p.name === username);
      if (!player) return;

      const nextScore = Math.max(0, Math.min(60000, Math.floor(Number(data.score) || 0)));
      const nextCombo = Math.max(0, Math.min(100, Math.floor(Number(data.maxCombo) || 0)));
      if (nextScore >= player.score) player.score = nextScore;
      if (nextCombo > player.maxCombo) player.maxCombo = nextCombo;

      broadcastRoomUpdate(wsServer, targetId);
      break;
    }

    case 'M3_BATTLE_ATTACK': {
      const targetId = roomId || connection._m3RoomId;
      const room = match3Rooms[targetId];
      if (!room || room.mode !== 'battle' || room.status !== 'playing') return;

      const attackType = data.attackType;
      if (!['shell_freeze', 'tidal_wave', 'crab_mischief'].includes(attackType)) return;

      const attacker = room.players.find(p => p.name === username);
      const defender = room.players.find(p => p.name !== username);
      if (!attacker || !defender || !defender.isOnline) return;

      // 大浪保護冷卻：每名玩家 10 秒內最多承受一次大浪，避免連招鎖死
      if (attackType === 'tidal_wave') {
        const now = Date.now();
        if (now - (defender.lastWaveAt || 0) < TIDAL_WAVE_COOLDOWN_MS) {
          sendToUser(wsServer, targetId, attacker.name, 'M3_BATTLE_NOTICE', {
            message: '🌊 對手處於潮汐保護冷卻中（10 秒內限吃一次大浪）',
          });
          return;
        }
      }

      const rt = getRuntime(targetId);
      const attackId = uuidv4();
      const expiresAt = Date.now() + ATTACK_WARNING_MS;
      const combo = Math.max(0, Math.floor(Number(data.combo) || 0));
      const matchLen = Math.max(0, Math.floor(Number(data.matchLen) || 0));

      attacker.attacksSent += 1;

      const timer = setTimeout(() => {
        const activeRoom = match3Rooms[targetId];
        const activeRt = roomRuntime.get(targetId);
        if (!activeRoom || !activeRt || !activeRt.pendingAttacks.has(attackId)) return;
        activeRt.pendingAttacks.delete(attackId);

        if (activeRoom.status !== 'playing') return;

        const atkPlayer = activeRoom.players.find(p => p.name === attacker.name);
        const defPlayer = activeRoom.players.find(p => p.name === defender.name);
        if (!atkPlayer || !defPlayer) return;

        // 落地時再次確認大浪 10 秒冷卻（避免雙大浪於 1.5 秒內重疊落地）
        if (attackType === 'tidal_wave') {
          if (Date.now() - (defPlayer.lastWaveAt || 0) < TIDAL_WAVE_COOLDOWN_MS) {
            return;
          }
          defPlayer.lastWaveAt = Date.now();
        }

        atkPlayer.attacksLanded += 1;

        sendToUser(wsServer, targetId, defPlayer.name, 'M3_BATTLE_ATTACK_LAND', {
          attackId,
          attackType,
          fromNickname: atkPlayer.nickname,
        });

        sendToUser(wsServer, targetId, atkPlayer.name, 'M3_BATTLE_ATTACK_HIT', {
          attackId,
          attackType,
          attacksLanded: atkPlayer.attacksLanded,
        });

        broadcastRoomUpdate(wsServer, targetId);
      }, ATTACK_WARNING_MS);

      rt.pendingAttacks.set(attackId, {
        id: attackId,
        from: attacker.name,
        fromNickname: attacker.nickname,
        to: defender.name,
        attackType,
        combo,
        matchLen,
        expiresAt,
        timer,
      });

      sendToUser(wsServer, targetId, defender.name, 'M3_BATTLE_INCOMING', {
        attackId,
        attackType,
        fromNickname: attacker.nickname,
        combo,
        matchLen,
        warningMs: ATTACK_WARNING_MS,
        expiresAt,
      });

      sendToUser(wsServer, targetId, attacker.name, 'M3_BATTLE_ATTACK_SENT', {
        attackId,
        attackType,
        targetNickname: defender.nickname,
      });
      break;
    }

    case 'M3_BATTLE_OFFSET': {
      const targetId = roomId || connection._m3RoomId;
      const room = match3Rooms[targetId];
      if (!room || room.mode !== 'battle' || room.status !== 'playing') return;

      const rt = roomRuntime.get(targetId);
      if (!rt || rt.pendingAttacks.size === 0) return;

      // 優先抵銷指定的 attackId，否則抵銷目前針對該玩家最早的一波預警攻擊
      let targetAttack = null;
      if (data.attackId && rt.pendingAttacks.has(data.attackId)) {
        const candidate = rt.pendingAttacks.get(data.attackId);
        if (candidate.to === username) targetAttack = candidate;
      }
      if (!targetAttack) {
        for (const atk of rt.pendingAttacks.values()) {
          if (atk.to === username) {
            targetAttack = atk;
            break;
          }
        }
      }
      if (!targetAttack) return;

      if (targetAttack.timer) clearTimeout(targetAttack.timer);
      rt.pendingAttacks.delete(targetAttack.id);

      const defender = room.players.find(p => p.name === username);
      if (defender) defender.attacksOffset += 1;

      broadcastEventToRoom(wsServer, targetId, 'M3_BATTLE_ATTACK_OFFSET', {
        attackId: targetAttack.id,
        attackType: targetAttack.attackType,
        defenderName: username,
        defenderNickname: defender?.nickname || username.split('@')[0],
        attackerNickname: targetAttack.fromNickname,
      });
      broadcastRoomUpdate(wsServer, targetId);
      break;
    }

    case 'M3_BATTLE_DEADLOCK': {
      const targetId = roomId || connection._m3RoomId;
      const room = match3Rooms[targetId];
      if (!room || room.mode !== 'battle' || room.status !== 'playing') return;

      const opponent = room.players.find(p => p.name !== username);
      if (opponent) {
        finishBattle(targetId, wsServer, 'deadlock_ko', opponent.name);
      }
      break;
    }

    case 'M3_BATTLE_REMATCH': {
      const targetId = roomId || connection._m3RoomId;
      const room = match3Rooms[targetId];
      if (!room || room.mode !== 'battle' || room.status !== 'finished') return;

      const player = room.players.find(p => p.name === username);
      if (!player) return;

      player.wantsRematch = true;

      if (room.players.length === 2 && room.players.every(p => p.wantsRematch && p.isOnline)) {
        launchBattleCountdown(room, wsServer);
      } else {
        broadcastRoomUpdate(wsServer, targetId);
      }
      break;
    }

    // =====================================================
    // 4. 休閒模式同步與通用離房
    // =====================================================
    case 'M3_SYNC_STATE': {
      const targetId = roomId || connection._m3RoomId;
      const room = match3Rooms[targetId];
      if (room && room.mode === 'casual') {
        const player = room.players.find(p => p.name === username);
        if (player) {
          player.score = typeof score === 'number' ? score : player.score;
          player.board = Array.isArray(board) ? board : player.board;
          broadcastRoomUpdate(wsServer, targetId);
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

export function cleanupMatch3Connection(username, roomId, wsServer, classicSessionId = null) {
  if (classicSessionId && classicSessions[classicSessionId]) {
    delete classicSessions[classicSessionId];
  }
  if (!roomId || !match3Rooms[roomId]) return;

  const room = match3Rooms[roomId];
  const player = room.players.find(p => p.name === username);
  if (!player) return;

  player.isOnline = false;

  // 若房內所有人都已離線，直接回收記憶體與計時器
  if (room.players.every(p => !p.isOnline)) {
    destroyRoom(roomId);
    return;
  }

  // 1v1 對決進行中斷線：啟動 15 秒寬限重連倒數，超時判定在線玩家獲勝
  if (room.mode === 'battle' && (room.status === 'playing' || room.status === 'countdown')) {
    const rt = getRuntime(roomId);
    if (rt.graceTimer) clearTimeout(rt.graceTimer);

    const deadline = Date.now() + DISCONNECT_GRACE_MS;
    room.disconnectGrace = {
      username,
      nickname: player.nickname,
      deadline,
    };

    broadcastEventToRoom(wsServer, roomId, 'M3_OPPONENT_DISCONNECTED', {
      room: getPublicRoom(room),
      disconnectedUser: username,
      disconnectedNickname: player.nickname,
      deadline,
      remainingMs: DISCONNECT_GRACE_MS,
    });

    rt.graceTimer = setTimeout(() => {
      rt.graceTimer = null;
      const activeRoom = match3Rooms[roomId];
      if (!activeRoom || activeRoom.status === 'finished') return;
      const disconnected = activeRoom.players.find(p => p.name === username);
      const onlineWinner = activeRoom.players.find(p => p.name !== username && p.isOnline);
      if (disconnected && !disconnected.isOnline && onlineWinner) {
        finishBattle(roomId, wsServer, 'disconnect_forfeit', onlineWinner.name);
      }
    }, DISCONNECT_GRACE_MS);
    return;
  }

  // 1v1 等待室或結算階段斷線：直接移出房間，避免殘留幽靈對手
  if (room.mode === 'battle') {
    removeMatch3Player(wsServer, roomId, username);
    return;
  }

  // 休閒無盡模式：保留心血分數與棋盤
  if (room.owner === username) {
    const nextOwner = room.players.find(p => p.isOnline);
    if (nextOwner) room.owner = nextOwner.name;
  }
  broadcastRoomUpdate(wsServer, roomId);
}
