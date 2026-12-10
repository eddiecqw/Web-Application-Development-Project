// auth-server/tetrisHandler.mjs
// Cyber Neon Tetris Backend Room State Machine, 1v1 Duel (BO1/BO3 + King of the Hill),
// 2~4P FFA Battle Royale, Margin Time, 15s Disconnect Grace & 40L Sprint Monthly Leaderboard API

import { randomUUID as uuidv4 } from 'crypto';

export const tetrisRooms = {};

const COUNTDOWN_SECONDS = 3;
const COUNTDOWN_MS = 3200;
const ROUND_INTERMISSION_MS = 3500;
const DISCONNECT_GRACE_MS = 15000;
const INVITE_COOLDOWN_MS = 10000;
const DUEL_MARGIN_MS = 120000; // 120s -> +2 overload
const FFA_MARGIN_MS = 150000;  // 150s -> +1 bedrock every 20s
const FFA_BEDROCK_INTERVAL_MS = 20000;

const VALID_MODES = ['duel', 'ffa'];
const VALID_LEVELS = [1, 5, 10];
const VALID_TARGET_MODES = ['random', 'leader', 'danger', 'attacker', 'manual'];

// Keep Node.js Timer handles separated from JSON-serializable room objects
const roomRuntime = new Map();
let globalSystemBroadcast = null;

// In-memory fallback for 40L Sprint Leaderboard if MONGODB_URI is unset in local dev
const memoryLeaderboard = [];

function getUtc8Date(date = new Date()) {
  return new Date(date.getTime() + 8 * 60 * 60 * 1000);
}

export function getMonthKey(date = new Date()) {
  const d = getUtc8Date(date);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function getPrevMonthKey(date = new Date()) {
  const d = getUtc8Date(date);
  let year = d.getUTCFullYear();
  let month = d.getUTCMonth(); // 0..11; 0 => Jan => prev Dec
  if (month === 0) {
    year -= 1;
    month = 12;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

function getSeasonEndTimestamp(date = new Date()) {
  const d = getUtc8Date(date);
  const year = d.getUTCFullYear();
  const nextMonth = d.getUTCMonth() + 1;
  const nextMonthUtc8Ms = Date.UTC(year, nextMonth, 1, 0, 0, 0);
  return nextMonthUtc8Ms - 8 * 60 * 60 * 1000;
}

function getNickname(username = '') {
  return String(username || 'Player').split('@')[0] || 'Player';
}

function isGuestUser(username = '') {
  return /^guest_/i.test(String(username || ''));
}

function getRuntime(roomId) {
  if (!roomRuntime.has(roomId)) {
    roomRuntime.set(roomId, {
      countdownTimer: null,
      nextRoundTimer: null,
      marginTimer: null,
      marginInterval: null,
      disconnectTimers: new Map(),
    });
  }
  return roomRuntime.get(roomId);
}

function clearMatchTimers(roomId) {
  const rt = roomRuntime.get(roomId);
  if (!rt) return;
  if (rt.countdownTimer) {
    clearTimeout(rt.countdownTimer);
    rt.countdownTimer = null;
  }
  if (rt.nextRoundTimer) {
    clearTimeout(rt.nextRoundTimer);
    rt.nextRoundTimer = null;
  }
  if (rt.marginTimer) {
    clearTimeout(rt.marginTimer);
    rt.marginTimer = null;
  }
  if (rt.marginInterval) {
    clearInterval(rt.marginInterval);
    rt.marginInterval = null;
  }
}

function clearAllRoomTimers(roomId) {
  clearMatchTimers(roomId);
  const rt = roomRuntime.get(roomId);
  if (!rt) return;
  for (const timer of rt.disconnectTimers.values()) {
    clearTimeout(timer);
  }
  rt.disconnectTimers.clear();
}

function destroyRoom(roomId) {
  clearAllRoomTimers(roomId);
  roomRuntime.delete(roomId);
  delete tetrisRooms[roomId];
}

function createPlayerEntry(username, { isOwner = false, defaultTargetMode = 'random' } = {}) {
  return {
    username,
    nickname: getNickname(username),
    ready: Boolean(isOwner),
    alive: true,
    wins: 0,
    koCount: 0,
    targetMode: VALID_TARGET_MODES.includes(defaultTargetMode) ? defaultTargetMode : 'random',
    manualTarget: null,
    lastAttacker: null,
    recentAttackers: [],
    board: '0'.repeat(200),
    stackHeight: 0,
    stats: {
      lines: 0,
      attackSent: 0,
      maxCombo: 0,
      piecesPlaced: 0,
    },
    disconnectedAt: null,
  };
}

function serializeRoom(room) {
  if (!room) return null;
  const now = Date.now();
  return {
    id: room.id,
    mode: room.mode,
    owner: room.owner,
    settings: { ...room.settings },
    status: room.status,
    seed: room.seed,
    roundNumber: room.roundNumber,
    startedAt: room.startedAt,
    elapsedMs: room.startedAt && room.status === 'playing' ? Math.max(0, now - room.startedAt) : 0,
    marginOverloadActive: Boolean(room.marginOverloadActive),
    bedrockLines: room.bedrockLines || 0,
    players: room.players.map(p => ({
      username: p.username,
      nickname: p.nickname || getNickname(p.username),
      ready: Boolean(p.ready),
      alive: Boolean(p.alive),
      wins: p.wins || 0,
      koCount: p.koCount || 0,
      targetMode: p.targetMode || 'random',
      manualTarget: p.manualTarget || null,
      board: p.board || '0'.repeat(200),
      stackHeight: p.stackHeight || 0,
      stats: { ...p.stats },
      disconnectedAt: p.disconnectedAt,
      disconnectRemainingMs: p.disconnectedAt
        ? Math.max(0, DISCONNECT_GRACE_MS - (now - p.disconnectedAt))
        : null,
    })),
    spectators: room.spectators.map(s => ({
      username: s.username,
      nickname: s.nickname || getNickname(s.username),
      queued: Boolean(s.queued),
    })),
    eliminationOrder: [...room.eliminationOrder],
    winStreaks: { ...room.winStreaks },
    lastMatchWinner: room.lastMatchWinner || null,
  };
}

function sendToClient(client, type, data) {
  if (client && client.readyState === 1) {
    client.send(JSON.stringify([{ type, data }]));
  }
}

function broadcastToRoom(wsServer, roomId, type, data, excludeConn = null) {
  const payload = JSON.stringify([{ type, data }]);
  wsServer.clients.forEach(client => {
    if (client !== excludeConn && client._tetrisRoomId === roomId && client.readyState === 1) {
      client.send(payload);
    }
  });
}

function broadcastRoomUpdate(wsServer, roomId) {
  const room = tetrisRooms[roomId];
  if (!room) return;
  broadcastToRoom(wsServer, roomId, 'TETRIS_ROOM_UPDATE', { room: serializeRoom(room) });
}

// Target Resolution Engine for 1v1 & 2~4P FFA
export function resolveTargets(room, attacker) {
  const now = Date.now();
  const others = room.players.filter(p => p.username !== attacker.username && p.alive);
  if (others.length === 0) return [];
  if (room.mode === 'duel' || others.length === 1) return [others[0]];

  // Prune stale recentAttackers (> 5 seconds)
  attacker.recentAttackers = (attacker.recentAttackers || []).filter(
    entry => now - entry.at <= 5000 && others.some(o => o.username === entry.username)
  );

  const pickRandom = () => [others[Math.floor(Math.random() * others.length)]];

  switch (attacker.targetMode) {
    case 'manual': {
      const target = others.find(o => o.username === attacker.manualTarget);
      return target ? [target] : pickRandom();
    }
    case 'leader': {
      const sorted = [...others].sort((a, b) => {
        if ((b.koCount || 0) !== (a.koCount || 0)) return (b.koCount || 0) - (a.koCount || 0);
        return (a.stackHeight || 0) - (b.stackHeight || 0);
      });
      return [sorted[0]];
    }
    case 'danger': {
      const critical = others.filter(o => (o.stackHeight || 0) >= 13);
      const pool = critical.length > 0 ? critical : others;
      const sorted = [...pool].sort((a, b) => (b.stackHeight || 0) - (a.stackHeight || 0));
      return [sorted[0]];
    }
    case 'attacker': {
      const aliveCounterTargets = others.filter(o =>
        attacker.recentAttackers.some(r => r.username === o.username)
      );
      return aliveCounterTargets.length > 0 ? aliveCounterTargets : pickRandom();
    }
    case 'random':
    default:
      return pickRandom();
  }
}

function scheduleMarginTime(room, wsServer) {
  const rt = getRuntime(room.id);
  if (room.mode === 'duel') {
    rt.marginTimer = setTimeout(() => {
      const activeRoom = tetrisRooms[room.id];
      if (!activeRoom || activeRoom.status !== 'playing') return;
      activeRoom.marginOverloadActive = true;
      broadcastToRoom(wsServer, activeRoom.id, 'TETRIS_MARGIN_TIME', {
        type: 'overload',
        bonus: 2,
      });
      broadcastRoomUpdate(wsServer, activeRoom.id);
    }, DUEL_MARGIN_MS);
  } else {
    rt.marginTimer = setTimeout(() => {
      const activeRoom = tetrisRooms[room.id];
      if (!activeRoom || activeRoom.status !== 'playing') return;
      activeRoom.bedrockLines = (activeRoom.bedrockLines || 0) + 1;
      broadcastToRoom(wsServer, activeRoom.id, 'TETRIS_MARGIN_TIME', {
        type: 'bedrock',
        lines: 1,
        totalBedrock: activeRoom.bedrockLines,
      });

      rt.marginInterval = setInterval(() => {
        const currentRoom = tetrisRooms[room.id];
        if (!currentRoom || currentRoom.status !== 'playing') {
          clearInterval(rt.marginInterval);
          rt.marginInterval = null;
          return;
        }
        currentRoom.bedrockLines = (currentRoom.bedrockLines || 0) + 1;
        broadcastToRoom(wsServer, currentRoom.id, 'TETRIS_MARGIN_TIME', {
          type: 'bedrock',
          lines: 1,
          totalBedrock: currentRoom.bedrockLines,
        });
      }, FFA_BEDROCK_INTERVAL_MS);
    }, FFA_MARGIN_MS);
  }
}

function launchRoundCountdown(room, wsServer) {
  clearMatchTimers(room.id);
  const rt = getRuntime(room.id);

  room.status = 'countdown';
  room.seed = (Math.floor(Math.random() * 2147483646) + 1) >>> 0;
  room.startedAt = null;
  room.marginOverloadActive = false;
  room.bedrockLines = 0;
  room.eliminationOrder = [];

  room.players.forEach(p => {
    p.alive = true;
    p.koCount = 0;
    p.lastAttacker = null;
    p.recentAttackers = [];
    p.board = '0'.repeat(200);
    p.stackHeight = 0;
    p.stats = { lines: 0, attackSent: 0, maxCombo: 0, piecesPlaced: 0 };
  });

  broadcastRoomUpdate(wsServer, room.id);
  broadcastToRoom(wsServer, room.id, 'TETRIS_COUNTDOWN', {
    seconds: COUNTDOWN_SECONDS,
    seed: room.seed,
    roundNumber: room.roundNumber,
    startLevel: room.settings.startLevel,
  });

  rt.countdownTimer = setTimeout(() => {
    rt.countdownTimer = null;
    const activeRoom = tetrisRooms[room.id];
    if (!activeRoom || activeRoom.status !== 'countdown') return;

    if (activeRoom.players.length < 2) {
      activeRoom.status = 'waiting';
      broadcastRoomUpdate(wsServer, activeRoom.id);
      return;
    }

    activeRoom.status = 'playing';
    activeRoom.startedAt = Date.now();

    broadcastToRoom(wsServer, activeRoom.id, 'TETRIS_GAME_START', {
      startedAt: activeRoom.startedAt,
      seed: activeRoom.seed,
      roundNumber: activeRoom.roundNumber,
      startLevel: activeRoom.settings.startLevel,
    });
    broadcastRoomUpdate(wsServer, activeRoom.id);
    scheduleMarginTime(activeRoom, wsServer);

    // If anyone disconnected during countdown and is already offline, keep their 15s grace timer running
  }, COUNTDOWN_MS);
}

function concludeRound(room, wsServer, notifyBroadcast = globalSystemBroadcast) {
  if (!room || (room.status !== 'playing' && room.status !== 'countdown')) return;
  clearMatchTimers(room.id);

  const now = Date.now();
  const elapsedMin = Math.max(1 / 60, (now - (room.startedAt || now)) / 60000);

  const alivePlayers = room.players.filter(p => p.alive);
  let winnerUsername = alivePlayers[0]?.username || null;
  if (!winnerUsername && room.eliminationOrder.length > 0) {
    winnerUsername = room.eliminationOrder[room.eliminationOrder.length - 1];
  }
  if (!winnerUsername && room.players.length > 0) {
    winnerUsername = room.players[0].username;
  }

  const winnerPlayer = room.players.find(p => p.username === winnerUsername) || null;
  if (winnerPlayer) {
    winnerPlayer.wins = (winnerPlayer.wins || 0) + 1;
  }

  const winsNeeded = room.mode === 'duel' ? Math.ceil((room.settings.bestOf || 1) / 2) : 1;
  const isMatchOver =
    room.mode === 'ffa' ||
    room.players.length < 2 ||
    (winnerPlayer ? winnerPlayer.wins >= winsNeeded : true);

  room.status = isMatchOver ? 'match_over' : 'round_over';

  // Build rankings (1st = round winner, then reverse elimination order)
  const orderedUsernames = [];
  if (winnerUsername) orderedUsernames.push(winnerUsername);
  for (let i = room.eliminationOrder.length - 1; i >= 0; i--) {
    const u = room.eliminationOrder[i];
    if (!orderedUsernames.includes(u)) orderedUsernames.push(u);
  }
  room.players.forEach(p => {
    if (!orderedUsernames.includes(p.username)) orderedUsernames.push(p.username);
  });

  const matchStats = {};
  room.players.forEach(p => {
    const lines = p.stats?.lines || 0;
    const attackSent = p.stats?.attackSent || 0;
    const maxCombo = p.stats?.maxCombo || 0;
    matchStats[p.username] = {
      username: p.username,
      nickname: p.nickname || getNickname(p.username),
      lines,
      attackSent,
      maxCombo,
      koCount: p.koCount || 0,
      wins: p.wins || 0,
      apm: Math.round((attackSent / elapsedMin) * 10) / 10,
      lpm: Math.round((lines / elapsedMin) * 10) / 10,
    };
  });

  const rankings = orderedUsernames.map((uname, idx) => ({
    rank: idx + 1,
    username: uname,
    nickname: getNickname(uname),
    ...(matchStats[uname] || {}),
  }));

  const scores = {};
  room.players.forEach(p => {
    scores[p.username] = p.wins || 0;
  });

  let winStreak = 0;
  if (isMatchOver && winnerUsername) {
    room.lastMatchWinner = winnerUsername;
    if (room.mode === 'duel') {
      room.winStreaks[winnerUsername] = (room.winStreaks[winnerUsername] || 0) + 1;
      winStreak = room.winStreaks[winnerUsername];
      room.players.forEach(p => {
        if (p.username !== winnerUsername) {
          room.winStreaks[p.username] = 0;
        }
      });

      if (winStreak >= 3 && typeof notifyBroadcast === 'function') {
        notifyBroadcast(
          `🔥 【${getNickname(winnerUsername)}】在俄羅斯方塊 1v1 擂台豪取 ${winStreak} 連勝！房號 [${room.id}] 誰敢來踢館？`,
          { gameType: 'tetris', gameRoomId: room.id }
        );
      }
    }
  }

  broadcastRoomUpdate(wsServer, room.id);
  broadcastToRoom(wsServer, room.id, 'TETRIS_ROUND_RESULT', {
    winner: winnerUsername,
    winnerNickname: winnerUsername ? getNickname(winnerUsername) : null,
    scores,
    roundNumber: room.roundNumber,
    bestOf: room.settings.bestOf,
    isMatchOver,
    rankings,
    matchStats,
    winStreak,
    nextRoundInMs: isMatchOver ? null : ROUND_INTERMISSION_MS,
  });

  if (!isMatchOver) {
    const rt = getRuntime(room.id);
    rt.nextRoundTimer = setTimeout(() => {
      rt.nextRoundTimer = null;
      const activeRoom = tetrisRooms[room.id];
      if (!activeRoom || activeRoom.status !== 'round_over') return;
      if (activeRoom.players.length < 2) {
        activeRoom.status = 'match_over';
        broadcastRoomUpdate(wsServer, activeRoom.id);
        return;
      }
      activeRoom.roundNumber += 1;
      launchRoundCountdown(activeRoom, wsServer);
    }, ROUND_INTERMISSION_MS);
  }
}

function eliminatePlayer(room, victim, wsServer, notifyBroadcast = globalSystemBroadcast) {
  if (!room || !victim || !victim.alive) return;
  victim.alive = false;
  if (!room.eliminationOrder.includes(victim.username)) {
    room.eliminationOrder.push(victim.username);
  }

  const now = Date.now();
  let killerPlayer = null;
  if (victim.lastAttacker && now - victim.lastAttacker.at <= 10000) {
    killerPlayer = room.players.find(
      p => p.username === victim.lastAttacker.username && p.alive
    ) || null;
  }
  if (!killerPlayer && room.mode === 'duel') {
    killerPlayer = room.players.find(p => p.username !== victim.username && p.alive) || null;
  }

  if (killerPlayer) {
    killerPlayer.koCount = (killerPlayer.koCount || 0) + 1;
  }

  const aliveCount = room.players.filter(p => p.alive).length;

  broadcastToRoom(wsServer, room.id, 'TETRIS_PLAYER_KO', {
    victim: victim.username,
    victimNickname: victim.nickname || getNickname(victim.username),
    killer: killerPlayer ? killerPlayer.username : null,
    killerNickname: killerPlayer ? killerPlayer.nickname || getNickname(killerPlayer.username) : null,
    killerKoCount: killerPlayer ? killerPlayer.koCount : 0,
    aliveCount,
  });

  broadcastRoomUpdate(wsServer, room.id);

  if (aliveCount <= 1) {
    concludeRound(room, wsServer, notifyBroadcast);
  }
}

function applyRematchAndRotation(room) {
  clearMatchTimers(room.id);

  if (room.mode === 'duel') {
    const winnerName = room.lastMatchWinner;
    const winnerIdx = room.players.findIndex(p => p.username === winnerName);
    if (winnerIdx === 1) {
      // Ensure reigning winner sits at players[0]
      const [w] = room.players.splice(winnerIdx, 1);
      room.players.unshift(w);
    }

    // Remove any offline players who never reconnected before rotation
    const offlinePlayers = room.players.filter(p => p.disconnectedAt !== null);
    if (offlinePlayers.length > 0) {
      room.players = room.players.filter(p => p.disconnectedAt === null);
    }

    const queuedIdx = room.spectators.findIndex(s => s.queued);
    if (queuedIdx !== -1) {
      const [challengerSpec] = room.spectators.splice(queuedIdx, 1);
      if (room.players.length >= 2) {
        const formerLoser = room.players.pop();
        room.spectators.push({
          username: formerLoser.username,
          nickname: formerLoser.nickname || getNickname(formerLoser.username),
          queued: false,
        });
      }
      room.players.push(
        createPlayerEntry(challengerSpec.username, {
          isOwner: false,
          defaultTargetMode: room.settings.defaultTargetMode,
        })
      );
    } else if (room.players.length < 2 && room.spectators.length > 0) {
      const [firstSpec] = room.spectators.splice(0, 1);
      room.players.push(
        createPlayerEntry(firstSpec.username, {
          isOwner: false,
          defaultTargetMode: room.settings.defaultTargetMode,
        })
      );
    }
  } else {
    // FFA: remove permanently offline players and fill up to 4 seats from spectators
    room.players = room.players.filter(p => p.disconnectedAt === null);
    while (room.players.length < 4 && room.spectators.length > 0) {
      const nextIdx = room.spectators.findIndex(s => s.queued);
      const [spec] = room.spectators.splice(nextIdx !== -1 ? nextIdx : 0, 1);
      room.players.push(
        createPlayerEntry(spec.username, {
          isOwner: false,
          defaultTargetMode: room.settings.defaultTargetMode,
        })
      );
    }
  }

  // Ensure owner is an active seated player so Start Game is never deadlocked
  if (room.players.length > 0 && !room.players.some(p => p.username === room.owner)) {
    room.owner = room.players[0].username;
  }

  room.status = 'waiting';
  room.roundNumber = 1;
  room.startedAt = null;
  room.marginOverloadActive = false;
  room.bedrockLines = 0;
  room.eliminationOrder = [];

  room.players.forEach(p => {
    p.ready = p.username === room.owner;
    p.alive = true;
    p.wins = 0;
    p.koCount = 0;
    p.targetMode = room.settings.defaultTargetMode || 'random';
    p.manualTarget = null;
    p.lastAttacker = null;
    p.recentAttackers = [];
    p.board = '0'.repeat(200);
    p.stackHeight = 0;
    p.stats = { lines: 0, attackSent: 0, maxCombo: 0, piecesPlaced: 0 };
  });
}

function removeUserFromRoom(roomId, username, wsServer, notifyBroadcast = globalSystemBroadcast) {
  const room = tetrisRooms[roomId];
  if (!room) return;

  const rt = roomRuntime.get(roomId);
  if (rt && rt.disconnectTimers.has(username)) {
    clearTimeout(rt.disconnectTimers.get(username));
    rt.disconnectTimers.delete(username);
  }

  // Check if user was a spectator
  const specIdx = room.spectators.findIndex(s => s.username === username);
  if (specIdx !== -1) {
    room.spectators.splice(specIdx, 1);
    if (room.players.length === 0 && room.spectators.length === 0) {
      destroyRoom(roomId);
      return;
    }
    broadcastRoomUpdate(wsServer, roomId);
    return;
  }

  const playerIdx = room.players.findIndex(p => p.username === username);
  if (playerIdx === -1) return;

  const leavingPlayer = room.players[playerIdx];

  // If round is actively playing/counting down, eliminate them before removing seat
  if ((room.status === 'playing' || room.status === 'countdown') && leavingPlayer.alive) {
    room.players.splice(playerIdx, 1);
    if (room.players.length === 0 && room.spectators.length === 0) {
      destroyRoom(roomId);
      return;
    }
    if (room.owner === username) {
      room.owner = room.players[0]?.username || room.spectators[0]?.username || room.owner;
    }
    const aliveLeft = room.players.filter(p => p.alive);
    if (aliveLeft.length <= 1) {
      concludeRound(room, wsServer, notifyBroadcast);
    } else {
      broadcastRoomUpdate(wsServer, roomId);
    }
    return;
  }

  room.players.splice(playerIdx, 1);

  // If waiting room has an open seat and queued spectators exist, promote one
  const maxSeats = room.mode === 'duel' ? 2 : 4;
  if (room.status === 'waiting' && room.players.length < maxSeats && room.spectators.length > 0) {
    const qIdx = room.spectators.findIndex(s => s.queued);
    const [promoted] = room.spectators.splice(qIdx !== -1 ? qIdx : 0, 1);
    room.players.push(
      createPlayerEntry(promoted.username, {
        isOwner: false,
        defaultTargetMode: room.settings.defaultTargetMode,
      })
    );
  }

  if (room.players.length === 0 && room.spectators.length === 0) {
    destroyRoom(roomId);
    return;
  }

  if (!room.players.some(p => p.username === room.owner)) {
    if (room.players.length > 0) {
      room.owner = room.players[0].username;
      if (room.status === 'waiting') {
        room.players[0].ready = true;
      }
    } else if (room.spectators.length > 0) {
      room.owner = room.spectators[0].username;
    }
  }

  // Check if all remaining players are offline
  if (room.players.length > 0 && room.players.every(p => p.disconnectedAt !== null) && room.spectators.length === 0) {
    destroyRoom(roomId);
    return;
  }

  broadcastRoomUpdate(wsServer, roomId);
}

export async function handleTetrisMessage(connection, type, data = {}, wsServer, callbacks = {}) {
  const username = connection._username || data.username;
  if (!username) return;

  if (callbacks.onSystemBroadcast) {
    globalSystemBroadcast = callbacks.onSystemBroadcast;
  }
  const notifyBroadcast = callbacks.onSystemBroadcast || globalSystemBroadcast;

  switch (type) {
    case 'TETRIS_CREATE_ROOM': {
      if (connection._tetrisRoomId) {
        removeUserFromRoom(connection._tetrisRoomId, username, wsServer, notifyBroadcast);
        delete connection._tetrisRoomId;
      }

      let roomId = uuidv4().slice(0, 6).toUpperCase();
      while (tetrisRooms[roomId]) {
        roomId = uuidv4().slice(0, 6).toUpperCase();
      }

      const mode = VALID_MODES.includes(data.mode) ? data.mode : 'duel';
      const bestOf = mode === 'duel' && Number(data.bestOf) === 3 ? 3 : 1;
      const startLevel = VALID_LEVELS.includes(Number(data.startLevel)) ? Number(data.startLevel) : 5;
      const defaultTargetMode = VALID_TARGET_MODES.includes(data.defaultTargetMode)
        ? data.defaultTargetMode
        : 'random';

      const room = {
        id: roomId,
        mode,
        owner: username,
        settings: {
          bestOf,
          startLevel,
          defaultTargetMode,
        },
        status: 'waiting',
        seed: (Math.floor(Math.random() * 2147483646) + 1) >>> 0,
        roundNumber: 1,
        startedAt: null,
        marginOverloadActive: false,
        bedrockLines: 0,
        players: [createPlayerEntry(username, { isOwner: true, defaultTargetMode })],
        spectators: [],
        eliminationOrder: [],
        winStreaks: {},
        lastMatchWinner: null,
        lastInviteAt: 0,
      };

      tetrisRooms[roomId] = room;
      getRuntime(roomId);
      connection._tetrisRoomId = roomId;

      sendToClient(connection, 'TETRIS_ROOM_UPDATE', { room: serializeRoom(room) });

      if (data.broadcastInvite !== false && callbacks.onRoomCreated) {
        const label = mode === 'ffa' ? '🔥 4人派對亂鬥' : `⚔️ 1v1宿命對決 (BO${bestOf})`;
        await callbacks.onRoomCreated(roomId, label);
      }
      break;
    }

    case 'TETRIS_JOIN_ROOM': {
      const targetId = String(data.roomId || '').trim().toUpperCase();
      const room = tetrisRooms[targetId];
      if (!room) {
        sendToClient(connection, 'TETRIS_ERROR', {
          message: '房間不存在或已結束解散',
          code: 'ROOM_NOT_FOUND',
          fatal: true,
        });
        return;
      }

      if (connection._tetrisRoomId && connection._tetrisRoomId !== targetId) {
        removeUserFromRoom(connection._tetrisRoomId, username, wsServer, notifyBroadcast);
      }

      connection._tetrisRoomId = targetId;
      const rt = getRuntime(targetId);

      // 1. Reconnecting active seated player (within 15s grace window)
      const existingPlayer = room.players.find(p => p.username === username);
      if (existingPlayer) {
        const wasDisconnected = existingPlayer.disconnectedAt !== null;
        existingPlayer.disconnectedAt = null;
        if (rt.disconnectTimers.has(username)) {
          clearTimeout(rt.disconnectTimers.get(username));
          rt.disconnectTimers.delete(username);
        }
        if (wasDisconnected) {
          broadcastToRoom(wsServer, targetId, 'TETRIS_PLAYER_RECONNECTED', {
            username,
            nickname: existingPlayer.nickname,
          });
        }
        broadcastRoomUpdate(wsServer, targetId);
        return;
      }

      // 2. Existing spectator re-sync
      const existingSpec = room.spectators.find(s => s.username === username);
      if (existingSpec) {
        broadcastRoomUpdate(wsServer, targetId);
        return;
      }

      // 3. New entrant: check capacity & room state
      const maxPlayers = room.mode === 'duel' ? 2 : 4;
      if (room.status === 'waiting' && room.players.length < maxPlayers) {
        room.players.push(
          createPlayerEntry(username, {
            isOwner: false,
            defaultTargetMode: room.settings.defaultTargetMode,
          })
        );
      } else {
        room.spectators.push({
          username,
          nickname: getNickname(username),
          queued: false,
        });
      }

      broadcastRoomUpdate(wsServer, targetId);
      break;
    }

    case 'TETRIS_LEAVE_ROOM': {
      const targetId = String(data.roomId || connection._tetrisRoomId || '').trim().toUpperCase();
      delete connection._tetrisRoomId;
      if (targetId) {
        removeUserFromRoom(targetId, username, wsServer, notifyBroadcast);
      }
      break;
    }

    case 'TETRIS_TOGGLE_READY': {
      const targetId = String(data.roomId || connection._tetrisRoomId || '').trim().toUpperCase();
      const room = tetrisRooms[targetId];
      if (!room || room.status !== 'waiting') return;
      const player = room.players.find(p => p.username === username);
      if (!player) return;
      player.ready = !player.ready;
      broadcastRoomUpdate(wsServer, targetId);
      break;
    }

    case 'TETRIS_TOGGLE_QUEUE': {
      const targetId = String(data.roomId || connection._tetrisRoomId || '').trim().toUpperCase();
      const room = tetrisRooms[targetId];
      if (!room) return;
      const spec = room.spectators.find(s => s.username === username);
      if (!spec) return;
      spec.queued = !spec.queued;
      broadcastRoomUpdate(wsServer, targetId);
      break;
    }

    case 'TETRIS_INVITE_WORLD': {
      const targetId = String(data.roomId || connection._tetrisRoomId || '').trim().toUpperCase();
      const room = tetrisRooms[targetId];
      if (!room) return;

      const now = Date.now();
      const elapsed = now - (room.lastInviteAt || 0);
      if (elapsed < INVITE_COOLDOWN_MS) {
        const waitSec = Math.ceil((INVITE_COOLDOWN_MS - elapsed) / 1000);
        sendToClient(connection, 'TETRIS_ERROR', {
          message: `世界大廳廣播冷卻中，請等待 ${waitSec} 秒後再試`,
          code: 'COOLDOWN',
          fatal: false,
        });
        return;
      }

      room.lastInviteAt = now;
      if (typeof notifyBroadcast === 'function') {
        const modeDesc =
          room.mode === 'ffa'
            ? `🔥 2~4人大亂鬥 (${room.players.length}/4)`
            : `⚔️ 1v1宿命對決 BO${room.settings.bestOf} (${room.players.length}/2)`;
        notifyBroadcast(
          `🧱 【${getNickname(username)}】在霓虹方塊發起約戰 — ${modeDesc} 房號 [${room.id}]，快點擊一鍵加入！`,
          { gameType: 'tetris', gameRoomId: room.id }
        );
      }
      sendToClient(connection, 'TETRIS_INVITE_OK', { cooldownSec: 10 });
      break;
    }

    case 'TETRIS_START_GAME': {
      const targetId = String(data.roomId || connection._tetrisRoomId || '').trim().toUpperCase();
      const room = tetrisRooms[targetId];
      if (!room || room.status !== 'waiting') return;
      if (room.owner !== username) {
        sendToClient(connection, 'TETRIS_ERROR', {
          message: '只有房主可以開始對戰',
          fatal: false,
        });
        return;
      }
      if (room.players.length < 2) {
        sendToClient(connection, 'TETRIS_ERROR', {
          message: '至少需要 2 名參戰玩家才能開局',
          fatal: false,
        });
        return;
      }

      // Host clicking Start implicitly marks host ready; verify all other players are ready
      const hostPlayer = room.players.find(p => p.username === room.owner);
      if (hostPlayer) hostPlayer.ready = true;

      if (!room.players.every(p => p.ready)) {
        sendToClient(connection, 'TETRIS_ERROR', {
          message: '尚有參戰玩家未點擊「準備就緒」',
          fatal: false,
        });
        return;
      }

      room.roundNumber = 1;
      room.lastMatchWinner = null;
      room.players.forEach(p => {
        p.wins = 0;
        p.koCount = 0;
      });

      launchRoundCountdown(room, wsServer);
      break;
    }

    case 'TETRIS_SYNC_STATE': {
      const targetId = String(data.roomId || connection._tetrisRoomId || '').trim().toUpperCase();
      const room = tetrisRooms[targetId];
      if (!room) return;
      const player = room.players.find(p => p.username === username);
      if (!player) return;

      if (typeof data.board === 'string' && data.board.length === 200) {
        player.board = data.board;
      }
      if (typeof data.stackHeight === 'number') {
        player.stackHeight = Math.max(0, Math.min(22, Math.floor(data.stackHeight)));
      }
      if (data.stats && typeof data.stats === 'object') {
        player.stats = {
          lines: Math.max(0, Math.floor(Number(data.stats.lines) || player.stats.lines || 0)),
          attackSent: player.stats.attackSent || 0,
          maxCombo: Math.max(
            player.stats.maxCombo || 0,
            Math.floor(Number(data.stats.maxCombo) || 0)
          ),
          piecesPlaced: Math.max(
            0,
            Math.floor(Number(data.stats.piecesPlaced) || player.stats.piecesPlaced || 0)
          ),
        };
      }

      broadcastToRoom(
        wsServer,
        targetId,
        'TETRIS_OPPONENT_BOARD',
        {
          username,
          board: player.board,
          stackHeight: player.stackHeight,
          stats: player.stats,
        },
        connection
      );
      break;
    }

    case 'TETRIS_SEND_ATTACK': {
      const targetId = String(data.roomId || connection._tetrisRoomId || '').trim().toUpperCase();
      const room = tetrisRooms[targetId];
      if (!room || room.status !== 'playing') return;

      const attacker = room.players.find(p => p.username === username);
      if (!attacker || !attacker.alive) return;

      const baseNetLines = Math.max(0, Math.min(28, Math.floor(Number(data.lines) || 0)));
      if (baseNetLines <= 0) return;

      const koBonus = room.mode === 'ffa' ? Math.min(2, attacker.koCount || 0) : 0;
      const overloadBonus = room.mode === 'duel' && room.marginOverloadActive ? 2 : 0;
      const totalAttack = baseNetLines + koBonus + overloadBonus;

      const targets = resolveTargets(room, attacker);
      if (targets.length === 0) return;

      const perTargetLines =
        targets.length > 1
          ? Math.max(1, Math.floor(totalAttack / targets.length))
          : totalAttack;

      const now = Date.now();
      attacker.stats.attackSent = (attacker.stats.attackSent || 0) + perTargetLines * targets.length;

      targets.forEach(target => {
        target.lastAttacker = { username: attacker.username, at: now };
        const filteredRecent = (target.recentAttackers || []).filter(
          r => now - r.at <= 5000 && r.username !== attacker.username
        );
        filteredRecent.push({ username: attacker.username, at: now });
        target.recentAttackers = filteredRecent;

        broadcastToRoom(wsServer, targetId, 'TETRIS_RECEIVE_GARBAGE', {
          from: attacker.username,
          fromNickname: attacker.nickname || getNickname(attacker.username),
          to: target.username,
          toNickname: target.nickname || getNickname(target.username),
          lines: perTargetLines,
          batchId: uuidv4().slice(0, 8),
          clearType: data.clearType || 'ATTACK',
          combo: Math.max(0, Math.floor(Number(data.combo) || 0)),
          b2b: Boolean(data.b2b),
        });
      });
      break;
    }

    case 'TETRIS_SET_TARGET': {
      const targetId = String(data.roomId || connection._tetrisRoomId || '').trim().toUpperCase();
      const room = tetrisRooms[targetId];
      if (!room) return;
      const player = room.players.find(p => p.username === username);
      if (!player) return;

      const nextMode = VALID_TARGET_MODES.includes(data.targetMode) ? data.targetMode : 'random';
      player.targetMode = nextMode;
      player.manualTarget = nextMode === 'manual' && data.manualTarget ? String(data.manualTarget) : null;

      broadcastRoomUpdate(wsServer, targetId);
      break;
    }

    case 'TETRIS_TOP_OUT': {
      const targetId = String(data.roomId || connection._tetrisRoomId || '').trim().toUpperCase();
      const room = tetrisRooms[targetId];
      if (!room || room.status !== 'playing') return;
      const victim = room.players.find(p => p.username === username);
      if (!victim || !victim.alive) return;

      if (data.stats && typeof data.stats === 'object') {
        victim.stats = {
          lines: Math.max(victim.stats.lines || 0, Math.floor(Number(data.stats.lines) || 0)),
          attackSent: victim.stats.attackSent || 0,
          maxCombo: Math.max(victim.stats.maxCombo || 0, Math.floor(Number(data.stats.maxCombo) || 0)),
          piecesPlaced: Math.max(
            victim.stats.piecesPlaced || 0,
            Math.floor(Number(data.stats.piecesPlaced) || 0)
          ),
        };
      }

      eliminatePlayer(room, victim, wsServer, notifyBroadcast);
      break;
    }

    case 'TETRIS_REMATCH': {
      const targetId = String(data.roomId || connection._tetrisRoomId || '').trim().toUpperCase();
      const room = tetrisRooms[targetId];
      if (!room || (room.status !== 'match_over' && room.status !== 'round_over')) return;

      applyRematchAndRotation(room);
      broadcastRoomUpdate(wsServer, targetId);
      break;
    }

    case 'TETRIS_SPRINT_STATUS': {
      if (data.active) {
        connection._tetrisSprintActive = true;
      } else {
        delete connection._tetrisSprintActive;
      }
      break;
    }

    default:
      break;
  }
}

export function cleanupTetrisConnection(username, roomId, wsServer) {
  if (!username || !roomId || !tetrisRooms[roomId]) return;
  const room = tetrisRooms[roomId];

  // If active player disconnects during countdown or playing, start 15-second grace timer
  const player = room.players.find(p => p.username === username);
  if (player && player.alive && (room.status === 'playing' || room.status === 'countdown')) {
    const rt = getRuntime(roomId);
    if (rt.disconnectTimers.has(username)) {
      clearTimeout(rt.disconnectTimers.get(username));
    }

    player.disconnectedAt = Date.now();
    broadcastToRoom(wsServer, roomId, 'TETRIS_PLAYER_DISCONNECTED', {
      username,
      nickname: player.nickname || getNickname(username),
      graceMs: DISCONNECT_GRACE_MS,
    });
    broadcastRoomUpdate(wsServer, roomId);

    const timer = setTimeout(() => {
      rt.disconnectTimers.delete(username);
      const activeRoom = tetrisRooms[roomId];
      if (!activeRoom) return;
      const targetPlayer = activeRoom.players.find(p => p.username === username);
      if (!targetPlayer || targetPlayer.disconnectedAt === null) return;

      if (activeRoom.status === 'playing' && targetPlayer.alive) {
        eliminatePlayer(activeRoom, targetPlayer, wsServer, globalSystemBroadcast);
      } else {
        removeUserFromRoom(roomId, username, wsServer, globalSystemBroadcast);
      }

      // Clean up room if no online humans remain
      const currentRoom = tetrisRooms[roomId];
      if (
        currentRoom &&
        currentRoom.spectators.length === 0 &&
        currentRoom.players.every(p => p.disconnectedAt !== null)
      ) {
        destroyRoom(roomId);
      }
    }, DISCONNECT_GRACE_MS);

    rt.disconnectTimers.set(username, timer);
    return;
  }

  // Otherwise (waiting, round_over, match_over, or spectator), clean up immediately
  removeUserFromRoom(roomId, username, wsServer, globalSystemBroadcast);
}

// ============================================================================
// REST APIs & MongoDB 40-Line Sprint Monthly Leaderboard
// ============================================================================
async function fetchLeaderboardMonth(db, month) {
  if (db) {
    const docs = await db
      .collection('TetrisLeaderboard')
      .find({ month })
      .sort({ timeMs: 1, updatedAt: 1 })
      .limit(100)
      .toArray();

    return docs.map((d, idx) => ({
      rank: idx + 1,
      username: d.username,
      nickname: d.nickname || getNickname(d.username),
      month: d.month,
      timeMs: d.timeMs,
      piecesPlaced: d.piecesPlaced || 100,
      linesCleared: d.linesCleared || 40,
      apm: d.apm || 0,
      lpm: d.lpm || 0,
      maxCombo: d.maxCombo || 0,
      updatedAt: d.updatedAt,
    }));
  }

  return memoryLeaderboard
    .filter(r => r.month === month)
    .sort((a, b) => a.timeMs - b.timeMs || new Date(a.updatedAt) - new Date(b.updatedAt))
    .slice(0, 100)
    .map((d, idx) => ({ ...d, rank: idx + 1 }));
}

export function registerTetrisRoutes(app, getDb, onSystemBroadcast) {
  if (typeof onSystemBroadcast === 'function') {
    globalSystemBroadcast = onSystemBroadcast;
  }

  // 1. Active Public Rooms List
  app.get('/api/tetris-rooms', (req, res) => {
    try {
      const rooms = Object.values(tetrisRooms).map(room => ({
        roomId: room.id,
        mode: room.mode,
        playerCount: room.players.length,
        maxPlayers: room.mode === 'duel' ? 2 : 4,
        spectatorCount: room.spectators.length,
        status: room.status,
        owner: room.owner,
        ownerNickname: getNickname(room.owner),
        startLevel: room.settings.startLevel,
        bestOf: room.settings.bestOf,
      }));
      res.json({ success: true, rooms });
    } catch (error) {
      console.error('❌ Fetch tetris rooms error:', error);
      res.status(500).json({ success: false, message: 'Failed to load rooms' });
    }
  });

  // 2. Get 40L Sprint Monthly Leaderboard (+ Hall of Fame + Pinned Player Rank)
  app.get('/api/tetris/leaderboard', async (req, res) => {
    try {
      const db = typeof getDb === 'function' ? getDb() : null;
      const currentMonth = getMonthKey();
      const prevMonth = getPrevMonthKey();
      const rawMonthParam = typeof req.query.month === 'string' ? req.query.month.trim() : '';
      const username = typeof req.query.username === 'string' ? req.query.username.trim() : '';

      const targetMonth =
        rawMonthParam === 'prev'
          ? prevMonth
          : /^\d{4}-\d{2}$/.test(rawMonthParam)
            ? rawMonthParam
            : currentMonth;

      const [targetEntries, prevEntries] = await Promise.all([
        fetchLeaderboardMonth(db, targetMonth),
        targetMonth === prevMonth ? Promise.resolve(null) : fetchLeaderboardMonth(db, prevMonth),
      ]);

      const hallOfFame = (targetMonth === prevMonth ? targetEntries : prevEntries || []).slice(0, 3);
      const top50 = targetEntries.slice(0, 50);

      let myStatus = {
        isGuest: isGuestUser(username),
        rank: null,
        timeMs: null,
        totalPlayers: targetEntries.length,
        nextTarget: null,
      };

      if (username && !myStatus.isGuest) {
        const myIdx = targetEntries.findIndex(e => e.username === username);
        if (myIdx !== -1) {
          const me = targetEntries[myIdx];
          const above = myIdx > 0 ? targetEntries[myIdx - 1] : null;
          myStatus = {
            isGuest: false,
            rank: me.rank,
            timeMs: me.timeMs,
            lpm: me.lpm,
            maxCombo: me.maxCombo,
            totalPlayers: targetEntries.length,
            nextTarget: above
              ? {
                  rank: above.rank,
                  nickname: above.nickname,
                  timeMs: above.timeMs,
                  gapMs: Math.max(10, me.timeMs - above.timeMs + 10),
                }
              : null,
          };
        }
      }

      const seasonEndMs = getSeasonEndTimestamp();
      res.json({
        success: true,
        month: targetMonth,
        currentMonth,
        prevMonth,
        seasonEndMs,
        seasonRemainingMs: Math.max(0, seasonEndMs - Date.now()),
        entries: rawMonthParam === 'prev' ? top50.slice(0, 3) : top50,
        hallOfFame,
        myStatus,
      });
    } catch (error) {
      console.error('❌ Fetch Tetris leaderboard error:', error);
      res.status(500).json({ success: false, message: 'Failed to load Tetris leaderboard' });
    }
  });

  // 3. Submit 40L Sprint Personal Best
  app.post('/api/tetris/leaderboard', async (req, res) => {
    try {
      const db = typeof getDb === 'function' ? getDb() : null;
      const body = req.body || {};
      const username = typeof body.username === 'string' ? body.username.trim() : '';
      const timeMs = Math.round(Number(body.timeMs) || 0);
      const piecesPlaced = Math.floor(Number(body.piecesPlaced) || 0);
      const linesCleared = Math.floor(Number(body.linesCleared) || 0);
      const apm = Math.round((Number(body.apm) || 0) * 10) / 10;
      const lpm = Math.round((Number(body.lpm) || 0) * 10) / 10;
      const maxCombo = Math.max(0, Math.floor(Number(body.maxCombo) || 0));

      if (!username) {
        return res.status(400).json({ success: false, message: 'Missing username' });
      }

      // Anti-cheat & physical plausibility checks
      if (linesCleared < 40) {
        return res.status(400).json({ success: false, message: '消除行數未達 40 行標準' });
      }
      if (piecesPlaced < 100) {
        return res.status(400).json({ success: false, message: '方塊放置數異常（40 行最少需 100 顆方塊）' });
      }
      if (timeMs < 15000 || timeMs > 3600000) {
        return res.status(400).json({ success: false, message: '完賽時間超出合理範圍（防作弊校驗未通過）' });
      }

      const month = getMonthKey();
      const existingBoard = await fetchLeaderboardMonth(db, month);
      const prevChampion = existingBoard[0] || null;

      // Guest conversion hook: do not write, return hypothetical rank `wouldRank`
      if (isGuestUser(username)) {
        const fasterCount = existingBoard.filter(e => e.timeMs <= timeMs).length;
        const wouldRank = fasterCount + 1;
        return res.json({
          success: true,
          isGuest: true,
          saved: false,
          wouldRank,
          totalPlayers: existingBoard.length,
          timeMs,
          month,
        });
      }

      const nickname = getNickname(username);
      const existingUserEntry = existingBoard.find(e => e.username === username) || null;
      const isNewBest = !existingUserEntry || timeMs < existingUserEntry.timeMs;

      if (isNewBest) {
        const recordPayload = {
          username,
          nickname,
          month,
          timeMs,
          piecesPlaced,
          linesCleared,
          apm,
          lpm,
          maxCombo,
          updatedAt: new Date(),
        };

        if (db) {
          await db.collection('TetrisLeaderboard').updateOne(
            { username, month },
            { $set: recordPayload },
            { upsert: true }
          );
        } else {
          const idx = memoryLeaderboard.findIndex(r => r.username === username && r.month === month);
          if (idx === -1) memoryLeaderboard.push(recordPayload);
          else memoryLeaderboard[idx] = recordPayload;
        }
      }

      const updatedBoard = await fetchLeaderboardMonth(db, month);
      const myIdx = updatedBoard.findIndex(e => e.username === username);
      const myEntry = myIdx !== -1 ? updatedBoard[myIdx] : null;
      const above = myIdx > 0 ? updatedBoard[myIdx - 1] : null;

      // Check if player newly took or refreshed Monthly #1 Speed King!
      const becameChampion =
        isNewBest &&
        myEntry &&
        myEntry.rank === 1 &&
        (!prevChampion || timeMs < prevChampion.timeMs);

      if (becameChampion && typeof onSystemBroadcast === 'function') {
        const secStr = (timeMs / 1000).toFixed(2);
        onSystemBroadcast(
          `⚡ [${nickname}] 剛剛在俄羅斯方塊 40 行競速以 ${secStr} 秒登頂本月速通王！`,
          { gameType: 'tetris' }
        );
      }

      return res.json({
        success: true,
        isGuest: false,
        saved: isNewBest,
        isNewBest,
        becameChampion,
        previousBestMs: existingUserEntry ? existingUserEntry.timeMs : null,
        rank: myEntry ? myEntry.rank : null,
        totalPlayers: updatedBoard.length,
        nextTarget:
          myEntry && above
            ? {
                rank: above.rank,
                nickname: above.nickname,
                timeMs: above.timeMs,
                gapMs: Math.max(10, myEntry.timeMs - above.timeMs + 10),
              }
            : null,
        month,
      });
    } catch (error) {
      console.error('❌ Submit Tetris leaderboard error:', error);
      res.status(500).json({ success: false, message: 'Failed to submit score' });
    }
  });
}
