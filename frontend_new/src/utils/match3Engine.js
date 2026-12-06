// match3Engine.js
// 夏日消消樂核心演算法：
// - 同種子公平偽隨機數產生器 (Mulberry32 Shared RNG)
// - 4 消 / 5 消連線長度精準偵測
// - 冰封 (🧊) 與礁石 (🪨2 -> 🪨1 -> 粉碎) 障礙處理
// - 死局偵測 (Deadlock) 與安全洗牌

export const ROWS = 8;
export const COLS = 8;
export const FRUITS = ['🍉', '🍍', '🥝', '🍇', '🍋', '🍹'];
export const SPECIAL_ITEMS = ['🥥', '🌊', '🌈'];

// 32-bit 確定性 PRNG (Mulberry32)，確保 1v1 雙方拿到完全相同的盤面與掉落序列
export function createSeededRng(seed) {
  let state = (Number(seed) || 1337) >>> 0;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function isFrozenCell(val) {
  return typeof val === 'string' && val.startsWith('🧊');
}

export function isReefCell(val) {
  return val === '🪨2' || val === '🪨1';
}

export function isCellMovable(val) {
  if (!val) return false;
  if (isFrozenCell(val) || isReefCell(val)) return false;
  return true;
}

export function getRandomFruit(rng = Math.random, isInitial = false, allowRandomIce = true) {
  if (!isInitial) {
    const r = rng();
    if (r < 0.02) return '🥥';
    if (r < 0.04) return '🌊';
    if (r < 0.05) return '🌈';
    if (allowRandomIce && r < 0.11) {
      return '🧊' + FRUITS[Math.floor(rng() * FRUITS.length)];
    }
  }
  return FRUITS[Math.floor(rng() * FRUITS.length)];
}

// 精準掃描水平與垂直完整連續消除長度（區分 3 消 / 4 消 / 5 消+）
export function findMatchesDetailed(board) {
  const matchedSet = new Set();
  let maxRunLen = 0;
  const canMatch = v => v && FRUITS.includes(v);

  // 水平掃描
  for (let r = 0; r < ROWS; r++) {
    let c = 0;
    while (c < COLS) {
      const val = board[r][c];
      if (!canMatch(val)) {
        c++;
        continue;
      }
      let end = c + 1;
      while (end < COLS && board[r][end] === val) end++;
      const runLen = end - c;
      if (runLen >= 3) {
        if (runLen > maxRunLen) maxRunLen = runLen;
        for (let k = c; k < end; k++) matchedSet.add(`${r},${k}`);
      }
      c = end;
    }
  }

  // 垂直掃描
  for (let c = 0; c < COLS; c++) {
    let r = 0;
    while (r < ROWS) {
      const val = board[r][c];
      if (!canMatch(val)) {
        r++;
        continue;
      }
      let end = r + 1;
      while (end < ROWS && board[end][c] === val) end++;
      const runLen = end - r;
      if (runLen >= 3) {
        if (runLen > maxRunLen) maxRunLen = runLen;
        for (let k = r; k < end; k++) matchedSet.add(`${k},${c}`);
      }
      r = end;
    }
  }

  const cells = Array.from(matchedSet).map(str => {
    const [r, c] = str.split(',').map(Number);
    return { r, c };
  });

  return {
    cells,
    maxRunLen,
    has4Match: maxRunLen === 4,
    has5Match: maxRunLen >= 5,
  };
}

// 檢查盤面是否存在任何合法可消步數（含彩虹冰沙直接與相鄰水果交換）
export function hasValidMove(board) {
  const tryPair = (r1, c1, r2, c2) => {
    const v1 = board[r1][c1];
    const v2 = board[r2][c2];
    if (!isCellMovable(v1) || !isCellMovable(v2)) return false;

    // 彩虹冰沙與任意普通水果交換即可觸發全場同色消除
    if ((v1 === '🌈' && FRUITS.includes(v2)) || (v2 === '🌈' && FRUITS.includes(v1))) {
      return true;
    }

    // 暫時交換檢測是否形成三消
    board[r1][c1] = v2;
    board[r2][c2] = v1;
    const found = findMatchesDetailed(board).cells.length > 0;
    board[r1][c1] = v1;
    board[r2][c2] = v2;
    return found;
  };

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (c + 1 < COLS && tryPair(r, c, r, c + 1)) return true;
      if (r + 1 < ROWS && tryPair(r, c, r + 1, c)) return true;
    }
  }
  return false;
}

// 產生初始盤面（無預先三消，且保證開局至少有一步可走）
export function generateInitialBoard(rng = Math.random) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const board = [];
    for (let r = 0; r < ROWS; r++) {
      board[r] = [];
      for (let c = 0; c < COLS; c++) {
        let fruit;
        do {
          fruit = getRandomFruit(rng, true, false);
        } while (
          (r >= 2 && board[r - 1][c] === fruit && board[r - 2][c] === fruit) ||
          (c >= 2 && board[r][c - 1] === fruit && board[r][c - 2] === fruit)
        );
        board[r][c] = fruit;
      }
    }
    if (hasValidMove(board)) return board;
  }

  // 極端保底：直接建立一組保證可移動的盤面
  const fallback = Array.from({ length: ROWS }, (_, r) =>
    Array.from({ length: COLS }, (_, c) => FRUITS[(r * 2 + c) % FRUITS.length])
  );
  fallback[0][0] = '🍉';
  fallback[0][1] = '🍉';
  fallback[0][2] = '🍍';
  fallback[0][3] = '🍉';
  return fallback;
}

// 僅洗牌可移動水果格（保留冰封與礁石位置不動）；若連洗牌都無解，回傳 false 代表真正死局 (Deadlock)
export function shuffleMovableCells(board, rng = Math.random) {
  const movableCoords = [];
  const movableValues = [];

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (isCellMovable(board[r][c])) {
        movableCoords.push({ r, c });
        movableValues.push(board[r][c]);
      }
    }
  }

  if (movableCoords.length < 3) return false;

  for (let attempt = 0; attempt < 25; attempt++) {
    const shuffled = [...movableValues];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    movableCoords.forEach((coord, idx) => {
      board[coord.r][coord.c] = shuffled[idx];
    });
    if (findMatchesDetailed(board).cells.length === 0 && hasValidMove(board)) {
      return true;
    }
  }

  // 最後一次容許有立即可消但必須有步可走
  if (hasValidMove(board)) return true;
  return false;
}

// 🐚 冰封貝殼：隨機冰凍對手盤面 1～2 格普通水果
export function applyShellFreeze(board, rng = Math.random) {
  const candidates = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (FRUITS.includes(board[r][c])) {
        candidates.push({ r, c });
      }
    }
  }
  if (candidates.length === 0) return [];

  const freezeCount = Math.min(candidates.length, rng() < 0.55 ? 2 : 1);
  const affected = [];
  for (let i = 0; i < freezeCount; i++) {
    const pickIdx = Math.floor(rng() * candidates.length);
    const cell = candidates.splice(pickIdx, 1)[0];
    board[cell.r][cell.c] = `🧊${board[cell.r][cell.c]}`;
    affected.push(cell);
  }
  return affected;
}

// 🌊 大浪來襲：在對手盤面最上方優先生成 2 格「礁石 (🪨2)」（需相鄰消除 2 次或炸彈擊碎）
export function applyTidalWaveReefs(board, rng = Math.random) {
  const topCandidates = [];
  const fallbackCandidates = [];

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const val = board[r][c];
      if (!isReefCell(val) && !SPECIAL_ITEMS.includes(val)) {
        if (r <= 1) topCandidates.push({ r, c });
        else fallbackCandidates.push({ r, c });
      }
    }
  }

  const affected = [];
  const targetCount = 2;
  const pickFrom = pool => {
    const idx = Math.floor(rng() * pool.length);
    return pool.splice(idx, 1)[0];
  };

  for (let i = 0; i < targetCount; i++) {
    let cell = null;
    if (topCandidates.length > 0) cell = pickFrom(topCandidates);
    else if (fallbackCandidates.length > 0) cell = pickFrom(fallbackCandidates);
    if (!cell) break;

    board[cell.r][cell.c] = '🪨2';
    affected.push(cell);
  }
  return affected;
}
