import express from 'express';
import { WebSocketServer } from 'ws';
import { handleNiuNiuMessage, niuniuRooms, cleanupNiuNiuConnection } from './niuniuHandler.mjs';
import { handleBlackjackMessage, blackjackRooms, cleanupBlackjackConnection } from './blackjackHandler.mjs';
import { handleLoveLetterMessage, loveletterRooms, cleanupLoveLetterConnection } from './loveletterHandler.mjs';
import { handleMatch3Message, match3Rooms, cleanupMatch3Connection } from './match3Handler.mjs';
import { getLeaderboardData, getMatch3Champions } from './match3Leaderboard.mjs';
import { handleTetrisMessage, tetrisRooms, cleanupTetrisConnection, registerTetrisRoutes } from './tetrisHandler.mjs';
import cors from 'cors';
import { MongoClient, ServerApiVersion } from 'mongodb';
import { v4 as uuidv4 } from 'uuid';
import http from 'http';
import url from 'url';
import bcrypt from 'bcrypt';
import dotenv from 'dotenv';

dotenv.config();

const uri = process.env.MONGODB_URI;
const PORT = process.env.PORT || 53840;
const client = uri
  ? new MongoClient(uri, {
      serverApi: { version: ServerApiVersion.v1, strict: true, deprecationErrors: true },
    })
  : null;

const app = express();
app.use(
  cors({
    origin: [
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
      'https://web-application-development-project-rfmutz8st.vercel.app',
      /^https:\/\/web-application-development-project.*\.vercel\.app$/,
      'https://happychat-eddie.vercel.app',
    ],
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type'],
  })
);
app.use(express.json({ limit: '10mb' }));

app.get('/test', (req, res) => {
  res.json({ status: 'ok', dbConnected: !!db });
});

let db = null;
if (client) {
  client
    .connect()
    .then(() => {
      console.log('✅ MongoDB Connected Successfully!');
      db = client.db('WebDemo');
    })
    .catch((err) => {
      console.error('❌ MongoDB Connection Failed:', err);
      process.exit(1);
    });
} else {
  console.warn('⚠️ MONGODB_URI is not set. Running without database persistence.');
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeHistoryMsg(msg) {
  const { _id, ...rest } = msg;
  return {
    ...rest,
    id: rest.id || (_id ? String(_id) : uuidv4()),
  };
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const server = http.createServer(app);
const wsServer = new WebSocketServer({ server });
const connections = {};
const gameRooms = {};

// 分類大題庫 (每個類別皆嚴選 30+ 詞彙)
const GAME_WORD_BANKS = {
  anime: [
    '哆啦A夢', '皮卡丘', '漩渦鳴人', '蒙其D魯夫', '孫悟空', '炭治郎', '禰豆子', '江戶川柯南', '胖虎', '初音未來',
    '艾連葉卡', '埼玉', '里維兵長', '奇犽', '酷拉皮卡', '喬巴', '索隆', '香吉士', '魯路修', '坂田銀時',
    '神樂', '灰原哀', '毛利小五郎', '宇智波佐助', '旗木卡卡西', '櫻桃小丸子', '野原新之助', '蠟筆小新', '史萊姆', '哥布林', '美少女戰士', '進擊的巨人'
  ],
  idioms: [
    '畫蛇添足', '守株待兔', '亡羊補牢', '掩耳盜鈴', '拔苗助長', '刻舟求劍', '狐假虎威', '井底之蛙', '盲人摸象', '狐朋狗友',
    '狼吞虎嚥', '雞飛狗跳', '龍飛鳳舞', '虎頭蛇尾', '牛頭馬面', '狗急跳牆', '畫龍點睛', '濫竽充數', '掩人耳目', '驚弓之鳥',
    '破釜沉舟', '望梅止渴', '指鹿為馬', '螳臂當車', '鷸蚌相爭', '坐井觀天', '對牛彈琴', '班門弄斧', '畫餅充飢', '打草驚蛇'
  ],
  daily: [
    '牙刷', '吹風機', '衛生紙', '馬桶', '蓮蓬頭', '冰箱', '微波爐', '電視', '遙控器', '沙發',
    '床', '枕頭', '棉被', '衣櫃', '衣架', '襪子', '鞋子', '鑰匙', '錢包', '手機',
    '充電線', '行動電源', '筆記本', '原子筆', '橡皮擦', '水壺', '剪刀', '膠水', '垃圾桶', '掃把', '拖把', '菜刀'
  ],
  bizarre: [
    '鼻屎', '腳臭', '狐臭', '禿頭', '假牙', '蟑螂', '鼻涕', '馬桶刷', '嘔吐物', '內褲',
    '貞子', '外星人', '殭屍', '木乃伊', '骷髏', '大便', '尿布', '屁股', '腋毛', '鼻毛',
    '青春痘', '雙下巴', '啤酒肚', '假髮', '飛碟', '變種人', '毒藥', '詛咒', '魔法陣', '吸血鬼', '狼人', '喪屍'
  ],
  movies: [
    '哈利波特', '鋼鐵人', '蜘蛛人', '蝙蝠俠', '超人', '美國隊長', '綠巨人浩克', '黑寡婦', '神力女超人', '冰雪奇緣',
    '獅子王', '玩具總動員', '復仇者聯盟', '星際大戰', '變形金剛', '哥吉拉', '金剛', '侏羅紀公園', '鐵達尼號', '阿凡達',
    '駭客任務', '魔戒', '神鬼奇航', '玩命關頭', '奇異博士', '死侍', '猛毒', '小丑', '黑豹', '蟻人', '魷魚遊戲'
  ],
  games: [
    '超級瑪利歐', '薩爾達傳說', '寶可夢', '英雄聯盟', '傳說對決', '絕地求生', '跑跑卡丁車', '楓之谷', '麥塊', '動物森友會',
    '原神', '崩壞星穹鐵道', '怪物彈珠', '遊戲王', 'AmongUs', '糖豆人', '俄羅斯方塊', '貪吃蛇', '踩地雷', '鬥陣特攻',
    '特戰英豪', '世紀帝國', '星海爭霸', '魔獸世界', '暗黑破壞神', '最終幻想', '惡靈古堡', '戰神', '刺客教條', '瑪利歐賽車'
  ],
  people: [
    '警察', '消防員', '醫生', '護士', '老師', '學生', '廚師', '司機', '飛行員', '空服員',
    '歌手', '演員', '畫家', '作家', '工程師', '律師', '法官', '總統', '國王', '皇后',
    '公主', '王子', '小偷', '強盜', '忍者', '武士', '乞丐', '魔術師', '小丑', '太空人', '運動員', '裁判'
  ],
  politics: [
    '孫中山', '蔣中正', '毛澤東', '林肯', '華盛頓', '拿破崙', '希特勒', '邱吉爾', '伊莉莎白女王', '甘地',
    '曼德拉', '歐巴馬', '川普', '拜登', '普丁', '金正恩', '蔡英文', '馬英九', '陳水扁', '賴清德',
    '韓國瑜', '柯文哲', '蘇貞昌', '郭台銘', '習近平', '安倍晉三', '麥克阿瑟', '克林頓', '希拉蕊', '柴契爾夫人'
  ]
};

function getRandomWordFromCategories(categories, excludeWord = null) {
  let pool = [];
  if (!categories || !Array.isArray(categories) || categories.length === 0 || categories.includes('all')) {
    Object.values(GAME_WORD_BANKS).forEach(arr => pool.push(...arr));
  } else {
    categories.forEach(cat => {
      if (GAME_WORD_BANKS[cat]) pool.push(...GAME_WORD_BANKS[cat]);
    });
  }
  if (pool.length === 0) pool = GAME_WORD_BANKS.daily;
  if (excludeWord && pool.length > 1) {
    pool = pool.filter(w => w !== excludeWord);
  }
  return pool[Math.floor(Math.random() * pool.length)];
}

app.post('/api/auth/register', async (req, res) => {
  try {
    if (!db) return res.status(503).json({ success: false, message: 'Database is connecting, please try again shortly.' });

    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return res.status(400).json({ success: false, message: 'Missing email or password' });
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: 'Invalid email format' });
    }
    if (/^(guest_|system(@|$))/i.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: 'This email prefix is reserved' });
    }
    if (password.length < 8 || password.length > 64) {
      return res.status(400).json({ success: false, message: 'Password must be 8-64 characters' });
    }

    const existingUser = await db.collection('User').findOne({
      email: { $regex: `^${escapeRegex(cleanEmail)}$`, $options: 'i' },
    });
    if (existingUser) return res.status(409).json({ success: false, message: 'User already exists' });

    const hashedPassword = await bcrypt.hash(password, 10);
    await db.collection('User').insertOne({ email: cleanEmail, password: hashedPassword, createdAt: new Date() });
    res.json({ success: true, message: 'User registered successfully' });
  } catch (error) {
    console.error('❌ Register error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

app.post('/api/auth/check-account', async (req, res) => {
  const { email } = req.body || {};
  if (typeof email !== 'string' || !email.trim()) {
    return res.status(400).json({ success: false, message: 'Missing email' });
  }
  try {
    if (!db) return res.status(503).json({ success: false, message: 'Database is connecting, please try again shortly.' });
    const cleanEmail = email.trim();
    const user = await db.collection('User').findOne({
      email: { $regex: `^${escapeRegex(cleanEmail)}$`, $options: 'i' },
    });
    res.json({ success: true, userExists: !!user });
  } catch (error) {
    console.error('❌ Check account error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    if (!db) return res.status(503).json({ success: false, message: 'Database is connecting, please try again shortly.' });
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return res.status(400).json({ success: false, message: 'Missing email or password' });
    }

    const cleanEmail = email.trim();
    const user = await db.collection('User').findOne({
      email: { $regex: `^${escapeRegex(cleanEmail)}$`, $options: 'i' },
    });
    if (!user) return res.status(401).json({ success: false, message: 'Invalid credentials' });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(401).json({ success: false, message: 'Invalid credentials' });

    res.json({ success: true, message: 'Login successful', username: user.email });
  } catch (error) {
    console.error('❌ Login error:', error);
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

app.get('/api/rooms', (req, res) => {
  try {
    const rooms = Object.keys(gameRooms).map(roomId => ({
      roomId,
      playerCount: gameRooms[roomId].players.length,
      hasTimeLimit: gameRooms[roomId].hasTimeLimit || false,
      timeLimit: gameRooms[roomId].timeLimit || 60,
    }));
    res.json({ success: true, rooms });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

app.get('/api/niuniu-rooms', (req, res) => {
  try {
    const rooms = Object.values(niuniuRooms).map(room => ({
      roomId: room.id,
      playerCount: room.players.length,
      timeLimit: room.settings ? room.settings.timeLimit : 30,
      status: room.status,
      owner: room.owner,
    }));
    res.json({ success: true, rooms });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

app.get('/api/blackjack-rooms', (req, res) => {
  try {
    const rooms = Object.values(blackjackRooms).map(room => ({
      roomId: room.id,
      playerCount: room.players.length,
      timeLimit: room.settings.timeLimit,
      baseBet: room.settings.baseBet,
      status: room.status,
      owner: room.owner,
    }));
    res.json({ success: true, rooms });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

app.get('/api/loveletter-rooms', (req, res) => {
  try {
    const rooms = Object.values(loveletterRooms).map(room => ({
      roomId: room.id,
      playerCount: room.players.length,
      winTokens: room.settings.winTokens,
      status: room.status,
      owner: room.owner,
    }));
    res.json({ success: true, rooms });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error' });
  }
});

app.get('/api/match3-rooms', (req, res) => {
  try {
    const rooms = Object.values(match3Rooms)
      .filter(room => room.mode === 'battle' || room.mode === 'casual')
      .map(room => {
        const ownerPlayer = room.players.find(p => p.name === room.owner) || room.players[0];
        return {
          roomId: room.id,
          mode: room.mode || 'casual',
          playerCount: room.players.length,
          maxPlayers: room.mode === 'battle' ? 2 : 8,
          status: room.status,
          owner: room.owner,
          hostNickname: ownerPlayer?.nickname || room.owner?.split('@')[0] || '房主',
        };
      });
    res.json({ success: true, rooms });
  } catch {
    res.status(500).json({ success: false });
  }
});

app.get('/api/match3/leaderboard', async (req, res) => {
  try {
    const username = typeof req.query.username === 'string' ? req.query.username.trim() : '';
    const data = await getLeaderboardData(db, username);
    res.json({ success: true, ...data });
  } catch (error) {
    console.error('❌ Fetch Match-3 leaderboard error:', error);
    res.status(500).json({ success: false, message: 'Failed to load leaderboard' });
  }
});

app.get('/api/match3/champions', async (req, res) => {
  try {
    const data = await getMatch3Champions(db);
    res.json({ success: true, ...data });
  } catch (error) {
    console.error('❌ Fetch Match-3 champions error:', error);
    res.status(500).json({ success: false, message: 'Failed to load champions' });
  }
});

function broadcastSystemStatus() {
  const activeConns = Object.values(connections);
  const totalOnline = activeConns.length;
  const mapUsers = activeConns.filter(conn => conn._location).length;
  const inGameUsers = activeConns.filter(
    conn =>
      conn._roomId ||
      conn._niuniuRoomId ||
      conn._bjRoomId ||
      conn._llRoomId ||
      conn._match3 ||
      conn._m3RoomId ||
      conn._m3ClassicSessionId ||
      conn._tetrisRoomId ||
      conn._tetrisSprintActive
  ).length;

  const statusMsg = JSON.stringify([
    {
      type: 'SYSTEM_STATUS',
      data: { online: totalOnline, map: mapUsers, inGame: inGameUsers },
    },
  ]);

  activeConns.forEach(conn => {
    if (conn.readyState === 1) conn.send(statusMsg);
  });
}

function broadcastSystemAnnouncement(content, extra = {}) {
  const systemMessage = {
    id: uuidv4(),
    sender: 'System',
    content,
    timestamp: new Date(),
    type: 'system',
    channel: 'system',
    ...extra,
  };
  const payload = JSON.stringify([systemMessage]);
  Object.values(connections).forEach(conn => {
    if (conn.readyState === 1) conn.send(payload);
  });
}

registerTetrisRoutes(app, () => db, broadcastSystemAnnouncement);

async function broadcastMatch3ChampionsUpdate() {
  try {
    const champions = await getMatch3Champions(db);
    const payload = JSON.stringify([{ type: 'MATCH3_CHAMPIONS_UPDATE', data: champions }]);
    Object.values(connections).forEach(conn => {
      if (conn.readyState === 1) conn.send(payload);
    });
  } catch (error) {
    console.error('❌ Failed to broadcast Match-3 champions update:', error);
  }
}

function broadcastToRoom(roomId, message) {
  const payload = JSON.stringify(message);
  Object.values(connections).forEach(conn => {
    if (conn._roomId === roomId && conn.readyState === 1) {
      conn.send(payload);
    }
  });
}

function clearDrawGuessTimer(room) {
  if (room && room.roundTimer) {
    clearTimeout(room.roundTimer);
    room.roundTimer = null;
    room.roundEndTime = null;
  }
}

function sendDrawGuessNewRound(roomId) {
  const room = gameRooms[roomId];
  if (!room) return;

  startDrawGuessRoundTimer(roomId);

  Object.values(connections).forEach(conn => {
    if (conn._roomId === roomId && conn.readyState === 1) {
      const isPainter = conn._playerId === room.painterId;
      conn.send(
        JSON.stringify({
          type: 'GAME_NEW_ROUND',
          data: {
            players: room.players,
            word: isPainter ? room.word : null,
            wordLength: room.word.length,
            painterId: room.painterId,
            hasTimeLimit: room.hasTimeLimit,
            timeLimit: room.timeLimit,
            categories: room.categories,
          },
        })
      );
    }
  });
}

function startDrawGuessRoundTimer(roomId) {
  const room = gameRooms[roomId];
  if (!room) return;
  clearDrawGuessTimer(room);

  if (!room.hasTimeLimit || !room.timeLimit) return;

  const durationMs = room.timeLimit * 1000;
  room.roundEndTime = Date.now() + durationMs;
  room.roundTimer = setTimeout(() => {
    const activeRoom = gameRooms[roomId];
    if (!activeRoom || activeRoom.players.length === 0) return;

    const expiredWord = activeRoom.word;
    const currentPainterIndex = activeRoom.players.findIndex(p => p.id === activeRoom.painterId);
    const nextPainterIndex = (currentPainterIndex + 1) % activeRoom.players.length;
    activeRoom.painterId = activeRoom.players[nextPainterIndex].id;
    activeRoom.players.forEach(p => {
      p.isPainter = p.id === activeRoom.painterId;
    });
    activeRoom.word = getRandomWordFromCategories(activeRoom.categories, expiredWord);

    broadcastToRoom(roomId, {
      type: 'GAME_GUESS_RESULT',
      data: {
        playerName: 'System',
        guess: `⏰ 時間到！上題答案是：【${expiredWord}】，換下一位畫家！`,
        isCorrect: false,
        scoreUpdate: {},
        correctWord: expiredWord,
      },
    });

    sendDrawGuessNewRound(roomId);
  }, durationMs);
}

function removeFromDrawGuessRoom(conn) {
  const roomId = conn._roomId;
  const playerId = conn._playerId;
  delete conn._roomId;
  delete conn._playerId;

  if (!roomId || !gameRooms[roomId]) return;

  const room = gameRooms[roomId];
  room.players = room.players.filter(player => player.id !== playerId);

  if (room.players.length === 0) {
    clearDrawGuessTimer(room);
    delete gameRooms[roomId];
  } else if (room.painterId === playerId) {
    room.painterId = room.players[0].id;
    room.players.forEach(p => {
      p.isPainter = p.id === room.painterId;
    });
    room.word = getRandomWordFromCategories(room.categories, room.word);
    sendDrawGuessNewRound(roomId);
  } else {
    broadcastToRoom(roomId, { type: 'GAME_PLAYER_UPDATE', data: { players: room.players } });
  }
}

function cleanupConnectionState(conn) {
  if (conn._cleanedUp) return;
  conn._cleanedUp = true;

  if (conn._username) {
    cleanupNiuNiuConnection(conn._username, conn._niuniuRoomId, wsServer);
    cleanupBlackjackConnection(conn._username, conn._bjRoomId, wsServer);
    cleanupLoveLetterConnection(conn._username, conn._llRoomId, wsServer);
    cleanupMatch3Connection(conn._username, conn._m3RoomId, wsServer, conn._m3ClassicSessionId);
    cleanupTetrisConnection(conn._username, conn._tetrisRoomId, wsServer);
    delete conn._tetrisSprintActive;
  }

  if (conn._location) {
    const leftUsername = conn._username;
    delete conn._location;
    const stillOnMap = Object.values(connections).some(
      other => other !== conn && other._username === leftUsername && other._location
    );
    if (!stillOnMap) {
      Object.values(connections).forEach(other => {
        if (other !== conn && other.readyState === 1) {
          other.send(JSON.stringify({ type: 'USER_LEFT_MAP', data: { username: leftUsername } }));
        }
      });
    }
  }

  removeFromDrawGuessRoom(conn);
}

wsServer.on('connection', async (connection, request) => {
  const rawUsername = url.parse(request.url, true).query?.username;
  const username = typeof rawUsername === 'string' && rawUsername.trim()
    ? rawUsername.trim()
    : `Guest_${Math.floor(1000 + Math.random() * 9000)}`;

  const existingUuid = Object.keys(connections).find(key => connections[key]._username === username);

  if (existingUuid) {
    const oldConn = connections[existingUuid];
    delete connections[existingUuid];
    cleanupConnectionState(oldConn);
    if (oldConn.readyState === 1) {
      oldConn.send(
        JSON.stringify([
          {
            id: uuidv4(),
            sender: 'System',
            type: 'system',
            timestamp: new Date(),
            content: '⚠️ 您的帳號已在新分頁或裝置連線，舊連線已自動切換。',
          },
        ])
      );
    }
    try {
      oldConn.close(1008, 'Logged in from another device');
    } catch {
      // Ignore close errors on closing sockets
    }
  }

  const uuid = uuidv4();
  connections[uuid] = connection;
  connection._username = username;

  if (db && !/^guest_/i.test(username)) {
    try {
      const messages = await db
        .collection('ChatMessages')
        .find({
          type: { $ne: 'system' },
          sender: { $not: /^guest_/i },
        })
        .sort({ timestamp: -1 })
        .limit(20)
        .toArray();
      if (connection.readyState === 1) {
        connection.send(
          JSON.stringify({
            type: 'INITIAL_HISTORY',
            data: messages.reverse().map(normalizeHistoryMsg),
          })
        );
      }
    } catch (error) {
      console.error('❌ Error fetching initial history:', error);
    }
  } else if (connection.readyState === 1) {
    connection.send(JSON.stringify({ type: 'INITIAL_HISTORY', data: [] }));
  }

  setTimeout(() => {
    broadcastSystemStatus();
  }, 100);

  connection.on('message', async message => {
    let parsed;
    try {
      parsed = JSON.parse(message.toString());
    } catch {
      return;
    }

    if (!parsed || typeof parsed !== 'object') return;
    const { type, data = {} } = parsed;

    // 撲克鬥牛
    if (type && type.startsWith('NIUNIU_')) {
      data.username = connection._username || data.username;
      const callbacks = {
        onRoomCreated: async newRoomId => {
          broadcastSystemAnnouncement(`🃏 撲克鬥牛房間 [${newRoomId}] 已創建，快來加入挑戰吧！`, {
            gameType: 'niuniu',
            gameRoomId: newRoomId,
          });
        },
      };
      handleNiuNiuMessage(connection, type, data, wsServer, callbacks);
      if (['NIUNIU_CREATE_ROOM', 'NIUNIU_JOIN_ROOM', 'NIUNIU_LEAVE_ROOM'].includes(type)) {
        setTimeout(broadcastSystemStatus, 50);
      }
      return;
    }

    // 21點 Blackjack
    if (type && type.startsWith('BJ_')) {
      data.username = connection._username || data.username;
      const callbacks = {
        onRoomCreated: async (newRoomId, gameName) => {
          broadcastSystemAnnouncement(`🎰 ${gameName} 房間 [${newRoomId}] 已創建，快來加入挑戰吧！`, {
            gameType: 'blackjack',
            gameRoomId: newRoomId,
          });
        },
      };
      handleBlackjackMessage(connection, type, data, wsServer, callbacks);
      if (['BJ_CREATE_ROOM', 'BJ_JOIN_ROOM', 'BJ_LEAVE_ROOM'].includes(type)) {
        setTimeout(broadcastSystemStatus, 50);
      }
      return;
    }

    // 宮廷情書 Love Letter
    if (type && type.startsWith('LL_')) {
      data.username = connection._username || data.username;
      const callbacks = {
        onRoomCreated: async (newRoomId, gameName) => {
          broadcastSystemAnnouncement(`💌 ${gameName} 房間 [${newRoomId}] 已創建，快來拆開情書吧！`, {
            gameType: 'loveletter',
            gameRoomId: newRoomId,
          });
        },
      };
      handleLoveLetterMessage(connection, type, data, wsServer, callbacks);
      if (['LL_CREATE_ROOM', 'LL_JOIN_ROOM', 'LL_LEAVE_ROOM'].includes(type)) {
        setTimeout(broadcastSystemStatus, 50);
      }
      return;
    }

    // 夏日消消樂 Match-3（含經典 90 秒刷榜 + 1v1 攻防對決 + 休閒模式）
    if (type && type.startsWith('M3_')) {
      data.username = connection._username || data.username;
      const callbacks = {
        getDb: () => db,
        onRoomCreated: async (newRoomId, gameName) => {
          broadcastSystemAnnouncement(`🍉 ${gameName} 房間 [${newRoomId}] 已開放，快來挑戰高分！`, {
            gameType: 'match3',
            gameRoomId: newRoomId,
          });
        },
        onBattleInvite: async (inviteRoomId, hostNickname) => {
          broadcastSystemAnnouncement(
            `⚔️ 【${hostNickname}】在夏日消消樂發起了 1v1 攻防對決 [${inviteRoomId}]，誰敢來踢館？`,
            {
              gameType: 'match3',
              gameRoomId: inviteRoomId,
            }
          );
        },
        onNewMonthlyChampion: async ({ nickname, score }) => {
          const formattedScore = Number(score || 0).toLocaleString();
          broadcastSystemAnnouncement(
            `🏆 【${nickname}】剛剛在夏日消消樂以 ${formattedScore} 分登頂本月瓜王！快來挑戰他的紀錄！`,
            {
              gameType: 'match3',
            }
          );
          await broadcastMatch3ChampionsUpdate();
        },
      };
      await handleMatch3Message(connection, type, data, wsServer, callbacks);
      if (
        [
          'M3_CREATE_ROOM',
          'M3_JOIN_ROOM',
          'M3_LEAVE_ROOM',
          'M3_START_CLASSIC',
          'M3_SUBMIT_CLASSIC',
          'M3_ABORT_CLASSIC',
        ].includes(type)
      ) {
        setTimeout(broadcastSystemStatus, 50);
      }
      return;
    }

    // 賽博霓虹俄羅斯方塊 Cyber Neon Tetris（1v1 宿命對決 / 2~4 人大亂鬥 / 40L 競速）
    if (type && type.startsWith('TETRIS_')) {
      data.username = connection._username || data.username;
      const callbacks = {
        getDb: () => db,
        onRoomCreated: async (newRoomId, modeLabel) => {
          broadcastSystemAnnouncement(`🧱 霓虹方塊 ${modeLabel} 房間 [${newRoomId}] 已開放，快來一決高下！`, {
            gameType: 'tetris',
            gameRoomId: newRoomId,
          });
        },
        onSystemBroadcast: async (content, extra = { gameType: 'tetris' }) => {
          broadcastSystemAnnouncement(content, extra);
        },
      };
      await handleTetrisMessage(connection, type, data, wsServer, callbacks);
      if (
        [
          'TETRIS_CREATE_ROOM',
          'TETRIS_JOIN_ROOM',
          'TETRIS_LEAVE_ROOM',
          'TETRIS_SPRINT_STATUS',
        ].includes(type)
      ) {
        setTimeout(broadcastSystemStatus, 50);
      }
      return;
    }

    switch (type) {
      case 'LOAD_MORE_MESSAGES': {
        if (!db || /^guest_/i.test(username)) {
          if (connection.readyState === 1) {
            connection.send(JSON.stringify({ type: 'MORE_HISTORY', data: [] }));
          }
          break;
        }
        const skip = Math.max(0, Number(data.skip) || 0);
        const limit = Math.min(100, Math.max(1, Number(data.limit) || 50));
        try {
          const moreMsgs = await db
            .collection('ChatMessages')
            .find({
              type: { $ne: 'system' },
              sender: { $not: /^guest_/i },
            })
            .sort({ timestamp: -1 })
            .skip(skip)
            .limit(limit)
            .toArray();
          if (connection.readyState === 1) {
            connection.send(
              JSON.stringify({
                type: 'MORE_HISTORY',
                data: moreMsgs.reverse().map(normalizeHistoryMsg),
              })
            );
          }
        } catch (error) {
          console.error('❌ Error fetching history:', error);
        }
        break;
      }

      case 'CHAT_MESSAGE': {
        if (!data.content || (typeof data.content === 'string' && !data.content.trim() && data.type !== 'file')) {
          break;
        }
        const isGuest = /^guest_/i.test(username);
        const channel = data.roomId ? 'room' : 'world';

        const newMessage = {
          id: uuidv4(),
          sender: username,
          content: data.content,
          timestamp: new Date(),
          type: data.type || 'text',
          mimeType: data.mimeType || null,
          filename: data.filename || null,
          replyTo: data.replyTo || null,
          isGuest,
          channel,
        };

        if (db && !isGuest && channel === 'world') {
          try {
            await db.collection('ChatMessages').insertOne({ ...newMessage });
          } catch (error) {
            console.error('❌ Error saving chat message:', error);
          }
        }

        if (channel === 'room') {
          broadcastToRoom(data.roomId, [newMessage]);
        } else {
          const payload = JSON.stringify([newMessage]);
          Object.values(connections).forEach(conn => {
            if (conn.readyState === 1) conn.send(payload);
          });
        }
        break;
      }

      case 'MAP_ENTER': {
        const others = Object.values(connections)
          .filter(conn => conn !== connection && conn._location)
          .map(conn => ({
            username: conn._username,
            latitude: conn._location.latitude,
            longitude: conn._location.longitude,
          }));
        if (connection.readyState === 1) {
          connection.send(JSON.stringify({ type: 'EXISTING_USER_POSITIONS', data: others }));
        }
        break;
      }

      case 'USER_POSITION_UPDATE': {
        const { latitude, longitude } = data;
        if (typeof latitude !== 'number' || typeof longitude !== 'number') break;

        connection._location = { latitude, longitude, username };
        broadcastSystemStatus();

        Object.values(connections).forEach(conn => {
          if (conn !== connection && conn.readyState === 1) {
            conn.send(JSON.stringify({ type: 'USER_POSITION', data: { username, latitude, longitude } }));
          }
        });

        const others = Object.values(connections)
          .filter(conn => conn !== connection && conn._location)
          .map(conn => ({
            username: conn._username,
            latitude: conn._location.latitude,
            longitude: conn._location.longitude,
          }));
        if (connection.readyState === 1) {
          connection.send(JSON.stringify({ type: 'EXISTING_USER_POSITIONS', data: others }));
        }
        break;
      }

      case 'USER_LEFT_MAP': {
        delete connection._location;
        broadcastSystemStatus();

        Object.values(connections).forEach(conn => {
          if (conn !== connection && conn.readyState === 1) {
            conn.send(JSON.stringify({ type: 'USER_LEFT_MAP', data: { username } }));
          }
        });
        break;
      }

      case 'GAME_CREATE_ROOM': {
        if (connection._roomId) {
          removeFromDrawGuessRoom(connection);
        }

        const roomId = uuidv4().slice(0, 6).toUpperCase();
        const playerId = uuidv4();

        const selectedCategories = Array.isArray(data.categories) && data.categories.length > 0 ? data.categories : ['all'];
        const word = getRandomWordFromCategories(selectedCategories);

        const player = { id: playerId, name: username, score: 0, isPainter: true };
        const hasTimeLimit = Boolean(data.hasTimeLimit);
        const timeLimit = Math.min(300, Math.max(10, Number(data.timeLimit) || 60));

        gameRooms[roomId] = {
          players: [player],
          painterId: playerId,
          word,
          hasTimeLimit,
          timeLimit,
          categories: selectedCategories,
          scoreHistory: { [username]: 0 },
          roundTimer: null,
          roundEndTime: null,
        };
        connection._roomId = roomId;
        connection._playerId = playerId;

        startDrawGuessRoundTimer(roomId);
        broadcastSystemStatus();

        broadcastSystemAnnouncement(`🎨 你畫我猜房間 [${roomId}] 已創建，快來大展身手吧！`, {
          gameType: 'draw-guess',
          gameRoomId: roomId,
        });

        if (connection.readyState === 1) {
          connection.send(
            JSON.stringify({
              type: 'GAME_ROOM_CREATED',
              data: {
                roomId,
                players: gameRooms[roomId].players,
                isPainter: true,
                playerId,
                word,
                wordLength: word.length,
                hasTimeLimit,
                timeLimit,
                remainingTime: hasTimeLimit ? timeLimit : null,
                categories: selectedCategories,
              },
            })
          );
        }
        break;
      }

      case 'GAME_JOIN_ROOM': {
        const targetRoomId = String(data.roomId || '').trim().toUpperCase();
        const room = gameRooms[targetRoomId] || gameRooms[data.roomId];
        const resolvedRoomId = gameRooms[targetRoomId] ? targetRoomId : data.roomId;

        if (!room) {
          if (connection.readyState === 1) {
            connection.send(JSON.stringify({ type: 'GAME_ERROR', data: { message: '房間不存在或已解散' } }));
          }
          return;
        }

        if (connection._roomId && connection._roomId !== resolvedRoomId) {
          removeFromDrawGuessRoom(connection);
        }

        let player = room.players.find(p => p.name === username);
        let playerId;
        if (player) {
          playerId = player.id;
        } else {
          playerId = uuidv4();
          const previousScore = room.scoreHistory[username] || 0;
          player = { id: playerId, name: username, score: previousScore, isPainter: false };
          room.players.push(player);
        }

        connection._roomId = resolvedRoomId;
        connection._playerId = playerId;
        broadcastSystemStatus();

        const isPainter = room.painterId === playerId;
        const remainingTime =
          room.hasTimeLimit && room.roundEndTime
            ? Math.max(1, Math.ceil((room.roundEndTime - Date.now()) / 1000))
            : room.hasTimeLimit
              ? room.timeLimit
              : null;

        if (connection.readyState === 1) {
          connection.send(
            JSON.stringify({
              type: 'GAME_JOINED',
              data: {
                roomId: resolvedRoomId,
                players: room.players,
                isPainter,
                playerId,
                word: isPainter ? room.word : null,
                wordLength: room.word.length,
                hasTimeLimit: room.hasTimeLimit,
                timeLimit: room.timeLimit,
                remainingTime,
                categories: room.categories,
              },
            })
          );
        }
        broadcastToRoom(resolvedRoomId, { type: 'GAME_PLAYER_UPDATE', data: { players: room.players } });
        break;
      }

      case 'GAME_LEAVE_ROOM': {
        removeFromDrawGuessRoom(connection);
        broadcastSystemStatus();
        break;
      }

      case 'GAME_DRAW_DATA': {
        const roomId = connection._roomId;
        if (!roomId || !gameRooms[roomId]) return;
        // 僅允許當前畫家廣播畫筆與清空指令
        if (gameRooms[roomId].painterId !== connection._playerId) return;

        Object.values(connections).forEach(conn => {
          if (conn._roomId === roomId && conn !== connection && conn.readyState === 1) {
            conn.send(JSON.stringify({ type: 'GAME_DRAW_DATA', data: { path: data.path } }));
          }
        });
        break;
      }

      case 'GAME_SUBMIT_GUESS': {
        const roomId = connection._roomId;
        if (!roomId || !gameRooms[roomId]) return;
        const room = gameRooms[roomId];

        // 畫家本人不可參與猜題刷分
        if (connection._playerId === room.painterId) return;

        const cleanGuess = String(data.guess || '').trim();
        if (!cleanGuess) return;

        const solvedWord = room.word;
        const isCorrect = cleanGuess === solvedWord;
        const scoreUpdate = {};

        if (isCorrect) {
          const guesser = room.players.find(p => p.id === connection._playerId);
          if (guesser) {
            guesser.score += 100;
            scoreUpdate[guesser.id] = guesser.score;
            room.scoreHistory[guesser.name] = guesser.score;
          }
          const painter = room.players.find(p => p.id === room.painterId);
          if (painter) {
            painter.score += 50;
            scoreUpdate[painter.id] = painter.score;
            room.scoreHistory[painter.name] = painter.score;
          }

          const currentPainterIndex = room.players.findIndex(p => p.id === room.painterId);
          const nextPainterIndex = (currentPainterIndex + 1) % room.players.length;
          const nextPainter = room.players[nextPainterIndex];

          room.painterId = nextPainter.id;
          room.players.forEach(p => {
            p.isPainter = p.id === room.painterId;
          });
          room.word = getRandomWordFromCategories(room.categories, solvedWord);
        }

        broadcastToRoom(roomId, {
          type: 'GAME_GUESS_RESULT',
          data: {
            playerName: username,
            guess: cleanGuess,
            isCorrect,
            scoreUpdate,
            correctWord: isCorrect ? solvedWord : null,
          },
        });

        if (isCorrect) {
          sendDrawGuessNewRound(roomId);
        }
        break;
      }

      case 'MATCH3_JOIN': {
        connection._match3 = true;
        broadcastSystemStatus();
        break;
      }

      case 'MATCH3_LEAVE': {
        delete connection._match3;
        broadcastSystemStatus();
        break;
      }
    }
  });

  connection.on('close', () => {
    cleanupConnectionState(connection);
    if (connections[uuid] === connection) {
      delete connections[uuid];
    }
    broadcastSystemStatus();
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});
