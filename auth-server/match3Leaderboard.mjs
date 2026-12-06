// match3Leaderboard.mjs
// 負責夏日消消樂「經典 90 秒刷榜賽」月榜、上月名人堂、個人最佳紀錄與反作弊校驗

const CLASSIC_DURATION_SEC = 90;
// 理論上 90 秒內可達之合理上限分數（含高連擊與特效連鎖緩衝）
const MAX_PLAUSIBLE_SCORE_PER_SEC = 550;
const MAX_ABSOLUTE_SCORE = 55000;

// 離線或未連接 MongoDB 時的記憶體備援儲存
const memoryRecords = [];

// 統一採用 UTC+8 (台北/香港時間)，確保每月 1 日 00:00 自動換季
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
  let month = d.getUTCMonth(); // 0-11; 0 代表一月，上個月為去年 12 月
  if (month === 0) {
    year -= 1;
    month = 12;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function getSeasonEndTimestamp(date = new Date()) {
  const d = getUtc8Date(date);
  const year = d.getUTCFullYear();
  const nextMonth = d.getUTCMonth() + 1;
  // 下個月 1 日 00:00:00 (UTC+8) 換算回 UTC epoch ms
  const nextMonthUtc8Ms = Date.UTC(year, nextMonth, 1, 0, 0, 0);
  return nextMonthUtc8Ms - 8 * 60 * 60 * 1000;
}

export function isGuestUsername(username = '') {
  return /^guest_/i.test(String(username || ''));
}

async function fetchMonthEntries(db, monthKey) {
  if (db) {
    const docs = await db
      .collection('Match3Leaderboard')
      .find({ monthKey })
      .sort({ score: -1, updatedAt: 1 })
      .toArray();
    return docs.map(doc => ({
      monthKey: doc.monthKey,
      username: doc.username,
      nickname: doc.nickname || doc.username.split('@')[0],
      score: doc.score,
      maxCombo: doc.maxCombo || 0,
      updatedAt: doc.updatedAt,
    }));
  }

  return memoryRecords
    .filter(r => r.monthKey === monthKey)
    .sort((a, b) => b.score - a.score || new Date(a.updatedAt) - new Date(b.updatedAt))
    .map(r => ({ ...r }));
}

async function upsertPersonalBest(db, record) {
  if (db) {
    const existing = await db.collection('Match3Leaderboard').findOne({
      monthKey: record.monthKey,
      username: record.username,
    });

    if (!existing) {
      await db.collection('Match3Leaderboard').insertOne({ ...record });
      return { isNewPB: true, previousBest: 0 };
    }

    if (record.score > existing.score) {
      await db.collection('Match3Leaderboard').updateOne(
        { _id: existing._id },
        {
          $set: {
            score: record.score,
            maxCombo: Math.max(existing.maxCombo || 0, record.maxCombo || 0),
            nickname: record.nickname,
            updatedAt: record.updatedAt,
          },
        }
      );
      return { isNewPB: true, previousBest: existing.score };
    }

    // 即使未破個人紀錄，若暱稱更新了仍可順便同步顯示名稱
    if (record.nickname && record.nickname !== existing.nickname) {
      await db.collection('Match3Leaderboard').updateOne(
        { _id: existing._id },
        { $set: { nickname: record.nickname } }
      );
    }
    return { isNewPB: false, previousBest: existing.score };
  }

  const idx = memoryRecords.findIndex(
    r => r.monthKey === record.monthKey && r.username === record.username
  );
  if (idx === -1) {
    memoryRecords.push({ ...record });
    return { isNewPB: true, previousBest: 0 };
  }
  const existing = memoryRecords[idx];
  if (record.score > existing.score) {
    const previousBest = existing.score;
    memoryRecords[idx] = {
      ...existing,
      score: record.score,
      maxCombo: Math.max(existing.maxCombo || 0, record.maxCombo || 0),
      nickname: record.nickname,
      updatedAt: record.updatedAt,
    };
    return { isNewPB: true, previousBest };
  }
  if (record.nickname) existing.nickname = record.nickname;
  return { isNewPB: false, previousBest: existing.score };
}

// 取得月榜、上月名人堂與當前玩家底部釘選狀態
export async function getLeaderboardData(db, username = '') {
  const monthKey = getMonthKey();
  const prevMonthKey = getPrevMonthKey();
  const seasonEndMs = getSeasonEndTimestamp();

  const [currentEntries, prevEntries] = await Promise.all([
    fetchMonthEntries(db, monthKey),
    fetchMonthEntries(db, prevMonthKey),
  ]);

  const rankedCurrent = currentEntries.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
  }));

  const hallOfFame = prevEntries.slice(0, 3).map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
  }));

  const isGuest = isGuestUsername(username);
  let myStatus = {
    isGuest,
    rank: null,
    score: 0,
    maxCombo: 0,
    totalPlayers: rankedCurrent.length,
    nextTarget: null,
  };

  if (username && !isGuest) {
    const myIdx = rankedCurrent.findIndex(e => e.username === username);
    if (myIdx !== -1) {
      const me = rankedCurrent[myIdx];
      const above = myIdx > 0 ? rankedCurrent[myIdx - 1] : null;
      myStatus = {
        isGuest: false,
        rank: me.rank,
        score: me.score,
        maxCombo: me.maxCombo,
        totalPlayers: rankedCurrent.length,
        nextTarget: above
          ? {
              rank: above.rank,
              nickname: above.nickname,
              score: above.score,
              gap: Math.max(1, above.score - me.score + 1),
            }
          : null,
      };
    } else if (rankedCurrent.length > 0) {
      const lastEntry = rankedCurrent[rankedCurrent.length - 1];
      myStatus.nextTarget = {
        rank: lastEntry.rank,
        nickname: lastEntry.nickname,
        score: lastEntry.score,
        gap: lastEntry.score + 1,
      };
    }
  }

  return {
    monthKey,
    prevMonthKey,
    seasonEndMs,
    seasonRemainingMs: Math.max(0, seasonEndMs - Date.now()),
    classicDurationSec: CLASSIC_DURATION_SEC,
    currentTop: rankedCurrent.slice(0, 50),
    hallOfFame,
    myStatus,
  };
}

// 取得聊天室榮譽徽章名單（當月榜首 + 上月名人堂前三名）
export async function getMatch3Champions(db) {
  const monthKey = getMonthKey();
  const prevMonthKey = getPrevMonthKey();

  const [currentEntries, prevEntries] = await Promise.all([
    fetchMonthEntries(db, monthKey),
    fetchMonthEntries(db, prevMonthKey),
  ]);

  const currentKing = currentEntries[0]
    ? {
        username: currentEntries[0].username,
        nickname: currentEntries[0].nickname,
        score: currentEntries[0].score,
        monthKey,
      }
    : null;

  const hallOfFameTop3 = prevEntries.slice(0, 3).map((entry, idx) => ({
    rank: idx + 1,
    username: entry.username,
    nickname: entry.nickname,
    score: entry.score,
    monthKey: prevMonthKey,
  }));

  return {
    monthKey,
    prevMonthKey,
    currentKing,
    hallOfFameTop3,
  };
}

// 輕量級防呆校驗 + 寫入個人最佳成績 + 計算遊客模擬名次 / 登頂廣播判定
export async function submitClassicScore(
  db,
  { username, nickname, score, maxCombo = 0, elapsedSec, finishedByDeadlock = false }
) {
  const cleanScore = Math.floor(Number(score) || 0);
  const cleanCombo = Math.max(0, Math.min(100, Math.floor(Number(maxCombo) || 0)));
  const cleanNickname = String(nickname || username.split('@')[0] || '玩家').trim().slice(0, 20);

  if (cleanScore < 0 || !Number.isFinite(cleanScore)) {
    return { accepted: false, reason: '無效的分數資料' };
  }

  // 時間與分數合理性防呆：非死局提前結束時，實際遊玩時間須合理接近 90 秒（放寬網路延遲容錯）
  const safeElapsed = Math.max(1, Number(elapsedSec) || 0);
  if (!finishedByDeadlock && cleanScore > 0 && safeElapsed < CLASSIC_DURATION_SEC - 12) {
    return { accepted: false, reason: '對局時間過短，成績校驗未通過' };
  }
  if (safeElapsed > CLASSIC_DURATION_SEC + 45) {
    return { accepted: false, reason: '對局已超時失效，無法寫入月榜' };
  }

  const theoreticalCap = Math.min(
    MAX_ABSOLUTE_SCORE,
    Math.max(3000, Math.ceil(Math.min(safeElapsed, CLASSIC_DURATION_SEC + 5) * MAX_PLAUSIBLE_SCORE_PER_SEC))
  );
  if (cleanScore > theoreticalCap) {
    return { accepted: false, reason: '分數超出合理理論極限，已略過月榜登錄' };
  }

  const monthKey = getMonthKey();
  const currentEntriesBefore = await fetchMonthEntries(db, monthKey);
  const prevTop = currentEntriesBefore[0] || null;
  const isGuest = isGuestUsername(username);

  // 遊客模式：不寫入月榜，但計算其「若註冊可排第幾名」作為正向轉化鉤子
  if (isGuest) {
    const higherCount = currentEntriesBefore.filter(e => e.score > cleanScore).length;
    const hypotheticalRank = higherCount + 1;
    const aboveEntry = higherCount > 0 ? currentEntriesBefore[higherCount - 1] : null;
    return {
      accepted: true,
      isGuest: true,
      score: cleanScore,
      maxCombo: cleanCombo,
      hypotheticalRank,
      totalPlayers: currentEntriesBefore.length,
      nextTarget: aboveEntry
        ? {
            rank: higherCount,
            nickname: aboveEntry.nickname,
            score: aboveEntry.score,
            gap: Math.max(1, aboveEntry.score - cleanScore + 1),
          }
        : null,
      brokeMonthlyRecord: false,
      monthKey,
    };
  }

  // 正式會員：寫入個人本月最佳紀錄 (Personal Best)
  let pbResult = { isNewPB: false, previousBest: 0 };
  if (cleanScore > 0) {
    pbResult = await upsertPersonalBest(db, {
      monthKey,
      username,
      nickname: cleanNickname,
      score: cleanScore,
      maxCombo: cleanCombo,
      updatedAt: new Date(),
    });
  }

  const leaderboard = await getLeaderboardData(db, username);
  const brokeMonthlyRecord =
    cleanScore > 0 && pbResult.isNewPB && (!prevTop || cleanScore > prevTop.score);

  return {
    accepted: true,
    isGuest: false,
    score: cleanScore,
    maxCombo: cleanCombo,
    isNewPB: pbResult.isNewPB,
    previousBest: pbResult.previousBest,
    brokeMonthlyRecord,
    myStatus: leaderboard.myStatus,
    monthKey,
    nickname: cleanNickname,
  };
}
