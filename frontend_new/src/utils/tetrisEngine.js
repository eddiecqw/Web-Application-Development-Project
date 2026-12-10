// frontend_new/src/utils/tetrisEngine.js
// Modern Guideline Tetris Pure Logic Core (Decoupled from React rendering)
// Features: Mulberry32 deterministic RNG, 7-Bag, SRS + Official Wall Kicks,
// 3-Corner T-Spin, Lock Delay (500ms / 15 resets), Ghost, Hold, Clean Garbage, Offset, Bedrock.

export const COLS = 10;
export const ROWS = 22; // 0..1 hidden buffer rows, 2..21 visible 10x20 rows
export const BUFFER_ROWS = 2;
export const VISIBLE_ROWS = 20;

export const LOCK_DELAY_MS = 500;
export const MAX_LOCK_RESETS = 15;
export const GARBAGE_BUFFER_MS = 1500;
export const GARBAGE_URGENT_MS = 500;
export const MAX_GARBAGE_PER_LOCK = 8;

export const LEVEL_GRAVITY_MS = {
  1: 800,
  5: 350,
  10: 100,
};

// Block state codes (0~9)
export const BLOCK_COLORS = {
  0: null,
  1: '#06b6d4', // I - Neon Cyan
  2: '#facc15', // O - Bright Yellow
  3: '#a855f7', // T - Neon Purple
  4: '#22c55e', // S - Neon Green
  5: '#ef4444', // Z - Neon Red
  6: '#3b82f6', // J - Electric Blue
  7: '#f97316', // L - Neon Orange
  8: '#64748b', // Garbage - Metallic Gray
  9: '#334155', // Margin Time Bedrock - Dark Iron Gray
};

export const PIECE_NAMES = {
  1: 'I',
  2: 'O',
  3: 'T',
  4: 'S',
  5: 'Z',
  6: 'J',
  7: 'L',
};

// SRS 4 rotation states (0: Spawn, 1: R, 2: 180, 3: L) in [x, y] offsets within bounding box
export const PIECE_SHAPES = {
  1: [
    // I (4x4)
    [[0, 1], [1, 1], [2, 1], [3, 1]],
    [[2, 0], [2, 1], [2, 2], [2, 3]],
    [[0, 2], [1, 2], [2, 2], [3, 2]],
    [[1, 0], [1, 1], [1, 2], [1, 3]],
  ],
  2: [
    // O (3x3 / 4x3 centered at cols 1,2)
    [[1, 0], [2, 0], [1, 1], [2, 1]],
    [[1, 0], [2, 0], [1, 1], [2, 1]],
    [[1, 0], [2, 0], [1, 1], [2, 1]],
    [[1, 0], [2, 0], [1, 1], [2, 1]],
  ],
  3: [
    // T (3x3)
    [[1, 0], [0, 1], [1, 1], [2, 1]],
    [[1, 0], [1, 1], [2, 1], [1, 2]],
    [[0, 1], [1, 1], [2, 1], [1, 2]],
    [[1, 0], [0, 1], [1, 1], [1, 2]],
  ],
  4: [
    // S (3x3)
    [[1, 0], [2, 0], [0, 1], [1, 1]],
    [[1, 0], [1, 1], [2, 1], [2, 2]],
    [[1, 1], [2, 1], [0, 2], [1, 2]],
    [[0, 0], [0, 1], [1, 1], [1, 2]],
  ],
  5: [
    // Z (3x3)
    [[0, 0], [1, 0], [1, 1], [2, 1]],
    [[2, 0], [1, 1], [2, 1], [1, 2]],
    [[0, 1], [1, 1], [1, 2], [2, 2]],
    [[1, 0], [0, 1], [1, 1], [0, 2]],
  ],
  6: [
    // J (3x3)
    [[0, 0], [0, 1], [1, 1], [2, 1]],
    [[1, 0], [2, 0], [1, 1], [1, 2]],
    [[0, 1], [1, 1], [2, 1], [2, 2]],
    [[1, 0], [1, 1], [0, 2], [1, 2]],
  ],
  7: [
    // L (3x3)
    [[2, 0], [0, 1], [1, 1], [2, 1]],
    [[1, 0], [1, 1], [1, 2], [2, 2]],
    [[0, 1], [1, 1], [2, 1], [0, 2]],
    [[0, 0], [1, 0], [1, 1], [1, 2]],
  ],
};

// Official SRS Wall Kick Offset Tables converted to screen coordinates (+x right, +y down)
const JLSTZ_KICKS = {
  '0>1': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '1>0': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  '1>2': [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  '2>1': [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
  '2>3': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
  '3>2': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '3>0': [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
  '0>3': [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
};

const I_KICKS = {
  '0>1': [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
  '1>0': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
  '1>2': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
  '2>1': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
  '2>3': [[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]],
  '3>2': [[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]],
  '3>0': [[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]],
  '0>3': [[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]],
};

// Mulberry32 deterministic PRNG
export function createSeededRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generate7Bag(rng) {
  const bag = [1, 2, 3, 4, 5, 6, 7];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = bag[i];
    bag[i] = bag[j];
    bag[j] = tmp;
  }
  return bag;
}

export function createEmptyGrid() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(0));
}

export function getPieceCells(type, rotation, x, y) {
  const shape = PIECE_SHAPES[type][rotation];
  return shape.map(([dx, dy]) => [x + dx, y + dy]);
}

export function isValidPosition(grid, type, rotation, x, y) {
  const shape = PIECE_SHAPES[type][rotation];
  for (let i = 0; i < shape.length; i++) {
    const gx = x + shape[i][0];
    const gy = y + shape[i][1];
    if (gx < 0 || gx >= COLS || gy >= ROWS) return false;
    if (gy >= 0 && grid[gy][gx] !== 0) return false;
  }
  return true;
}

export function getGhostY(grid, piece) {
  if (!piece) return 0;
  let gy = piece.y;
  while (isValidPosition(grid, piece.type, piece.rotation, piece.x, gy + 1)) {
    gy += 1;
  }
  return gy;
}

// Encode visible 10x20 area (rows 2..21) into a 200-char string ('0'~'9')
export function serializeVisibleBoard(grid, activePiece = null) {
  const temp = grid.slice(BUFFER_ROWS, ROWS).map(row => row.slice());
  if (activePiece) {
    const cells = getPieceCells(activePiece.type, activePiece.rotation, activePiece.x, activePiece.y);
    for (const [cx, cy] of cells) {
      const vy = cy - BUFFER_ROWS;
      if (vy >= 0 && vy < VISIBLE_ROWS && cx >= 0 && cx < COLS) {
        temp[vy][cx] = activePiece.type;
      }
    }
  }
  let out = '';
  for (let r = 0; r < VISIBLE_ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      out += String(temp[r][c] || 0);
    }
  }
  return out;
}

// Compute highest occupied visible stack height (0~20)
export function computeStackHeight(grid) {
  for (let r = BUFFER_ROWS; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (grid[r][c] !== 0) {
        return ROWS - r;
      }
    }
  }
  return 0;
}

// Combo bonus table: consecutive piece #2/#3/#4/#5+ => combo index 1/2/3/4+ => +1/+1/+2/+3
export function getComboAttackBonus(combo) {
  if (combo <= 0) return 0;
  if (combo === 1) return 1;
  if (combo === 2) return 1;
  if (combo === 3) return 2;
  return 3;
}

export function getTetrisApiBaseUrl() {
  if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL;
  return (import.meta.env.VITE_WS_URL || 'ws://localhost:53840/ws')
    .replace('ws://', 'http://')
    .replace('wss://', 'https://')
    .replace('/ws', '');
}

export function formatSprintTime(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '--:--.--';
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const centis = Math.floor((ms % 1000) / 10);
  if (mins > 0) {
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
  }
  return `${secs}.${String(centis).padStart(2, '0')}s`;
}

export class TetrisEngine {
  constructor({ seed = Date.now(), startLevel = 5, sprintTargetLines = 0 } = {}) {
    this.reset({ seed, startLevel, sprintTargetLines });
  }

  reset({ seed = Date.now(), startLevel = 5, sprintTargetLines = 0 } = {}) {
    this.seed = seed >>> 0;
    this.rng = createSeededRng(this.seed);
    this.garbageRng = createSeededRng((this.seed ^ 0x9e3779b9) >>> 0);
    this.startLevel = startLevel;
    this.gravityMs = LEVEL_GRAVITY_MS[startLevel] || 350;
    this.sprintTargetLines = sprintTargetLines;

    this.grid = createEmptyGrid();
    this.queue = [];
    this._refillQueue();

    this.activePiece = null;
    this.holdPiece = null;
    this.holdUsed = false;

    this.gravityAccum = 0;
    this.lockTimer = 0;
    this.lockResets = 0;
    this.lowestY = 0;
    this.lastAction = null; // 'move' | 'rotate'
    this.lastKickIndex = 0;

    this.combo = -1;
    this.b2b = 0; // consecutive difficult clears count
    this.pendingGarbage = []; // [{ batchId, lines, from, receivedAt, readyAt }]

    this.stats = {
      lines: 0,
      piecesPlaced: 0,
      attackSent: 0,
      garbageOffset: 0,
      garbageReceived: 0,
      maxCombo: 0,
      tetrises: 0,
      tSpins: 0,
      perfectClears: 0,
    };

    this.gameOver = false;
    this.sprintCompleted = false;
    this.startedAt = performance.now();
    this.finishedAt = null;

    this._spawnNextPiece();
  }

  _refillQueue() {
    while (this.queue.length < 14) {
      this.queue.push(...generate7Bag(this.rng));
    }
  }

  _spawnNextPiece(specificType = null) {
    this._refillQueue();
    const type = specificType !== null ? specificType : this.queue.shift();
    this._refillQueue();

    const spawnX = 3;
    let spawnY = 0;

    if (!isValidPosition(this.grid, type, 0, spawnX, spawnY)) {
      if (isValidPosition(this.grid, type, 0, spawnX, -1)) {
        spawnY = -1;
      } else {
        this.activePiece = { type, rotation: 0, x: spawnX, y: 0 };
        this.gameOver = true;
        this.finishedAt = performance.now();
        return false;
      }
    }

    this.activePiece = { type, rotation: 0, x: spawnX, y: spawnY };
    this.gravityAccum = 0;
    this.lockTimer = 0;
    this.lockResets = 0;
    this.lowestY = spawnY;
    this.lastAction = null;
    this.lastKickIndex = 0;
    return true;
  }

  isGrounded() {
    if (!this.activePiece) return false;
    return !isValidPosition(
      this.grid,
      this.activePiece.type,
      this.activePiece.rotation,
      this.activePiece.x,
      this.activePiece.y + 1
    );
  }

  moveHorizontal(dx) {
    if (this.gameOver || this.sprintCompleted || !this.activePiece) return false;
    const nx = this.activePiece.x + dx;
    if (!isValidPosition(this.grid, this.activePiece.type, this.activePiece.rotation, nx, this.activePiece.y)) {
      return false;
    }

    const wasGrounded = this.isGrounded();
    this.activePiece.x = nx;
    this.lastAction = 'move';

    if (wasGrounded || this.isGrounded()) {
      if (this.lockResets < MAX_LOCK_RESETS) {
        this.lockTimer = 0;
        this.lockResets += 1;
      }
    }
    return true;
  }

  rotate(dir = 1) {
    // dir = 1 (CW), -1 (CCW)
    if (this.gameOver || this.sprintCompleted || !this.activePiece) return false;
    const p = this.activePiece;
    const fromRot = p.rotation;
    const toRot = (fromRot + (dir > 0 ? 1 : 3)) % 4;

    let kicks = [[0, 0]];
    if (p.type === 1) {
      kicks = I_KICKS[`${fromRot}>${toRot}`] || [[0, 0]];
    } else if (p.type !== 2) {
      kicks = JLSTZ_KICKS[`${fromRot}>${toRot}`] || [[0, 0]];
    }

    for (let i = 0; i < kicks.length; i++) {
      const [kx, ky] = kicks[i];
      const nx = p.x + kx;
      const ny = p.y + ky;
      if (isValidPosition(this.grid, p.type, toRot, nx, ny)) {
        p.x = nx;
        p.y = ny;
        p.rotation = toRot;
        this.lastAction = 'rotate';
        this.lastKickIndex = i;

        if (p.y > this.lowestY) {
          this.lowestY = p.y;
          this.lockResets = 0;
          this.lockTimer = 0;
        } else if (this.lockResets < MAX_LOCK_RESETS) {
          this.lockTimer = 0;
          this.lockResets += 1;
        }
        return true;
      }
    }
    return false;
  }

  softDropStep() {
    if (this.gameOver || this.sprintCompleted || !this.activePiece) return false;
    const ny = this.activePiece.y + 1;
    if (isValidPosition(this.grid, this.activePiece.type, this.activePiece.rotation, this.activePiece.x, ny)) {
      this.activePiece.y = ny;
      this.lastAction = 'move';
      this.gravityAccum = 0;
      if (ny > this.lowestY) {
        this.lowestY = ny;
        this.lockResets = 0;
        this.lockTimer = 0;
      }
      return true;
    }
    return false;
  }

  hardDrop(nowMs = performance.now()) {
    if (this.gameOver || this.sprintCompleted || !this.activePiece) return null;
    const fromY = this.activePiece.y;
    const toY = getGhostY(this.grid, this.activePiece);
    const dropDistance = toY - fromY;
    if (dropDistance > 0) {
      this.activePiece.y = toY;
      this.lastAction = 'move';
    }
    const pieceSnapshot = { ...this.activePiece, fromY, toY, dropDistance };
    const lockEvent = this._lockActivePiece(nowMs);
    return {
      ...lockEvent,
      hardDrop: pieceSnapshot,
    };
  }

  hold() {
    if (this.gameOver || this.sprintCompleted || !this.activePiece || this.holdUsed) return false;
    const currentType = this.activePiece.type;
    this.holdUsed = true;
    if (this.holdPiece === null) {
      this.holdPiece = currentType;
      this._spawnNextPiece();
    } else {
      const swapType = this.holdPiece;
      this.holdPiece = currentType;
      this._spawnNextPiece(swapType);
    }
    return true;
  }

  // Push incoming garbage batch with 1500ms warning timer
  enqueueGarbage({ batchId, lines, from }, nowMs = performance.now()) {
    const cleanLines = Math.max(0, Math.floor(Number(lines) || 0));
    if (cleanLines <= 0) return;
    this.pendingGarbage.push({
      batchId: batchId || `${nowMs}-${Math.random()}`,
      lines: cleanLines,
      from: from || 'Opponent',
      receivedAt: nowMs,
      readyAt: nowMs + GARBAGE_BUFFER_MS,
    });
  }

  getTotalPendingGarbage() {
    return this.pendingGarbage.reduce((sum, b) => sum + b.lines, 0);
  }

  // Apply FFA Margin Time bedrock row(s) from bottom immediately
  addBedrockRows(count = 1) {
    if (this.gameOver || this.sprintCompleted || count <= 0) return { topOut: false };
    for (let i = 0; i < count; i++) {
      const topRow = this.grid[0];
      const pushedBlockOut = topRow.some(cell => cell !== 0);
      this.grid.shift();
      this.grid.push(Array(COLS).fill(9));
      if (this.activePiece) {
        if (!isValidPosition(this.grid, this.activePiece.type, this.activePiece.rotation, this.activePiece.x, this.activePiece.y)) {
          if (isValidPosition(this.grid, this.activePiece.type, this.activePiece.rotation, this.activePiece.x, this.activePiece.y - 1)) {
            this.activePiece.y -= 1;
          } else {
            this.gameOver = true;
            this.finishedAt = performance.now();
            return { topOut: true };
          }
        }
      }
      if (pushedBlockOut) {
        this.gameOver = true;
        this.finishedAt = performance.now();
        return { topOut: true };
      }
    }
    return { topOut: false };
  }

  // 3-Corner Rule for T-Spin
  _detectTSpin(piece) {
    if (piece.type !== 3 || this.lastAction !== 'rotate') return false;
    const corners = [
      [piece.x, piece.y],
      [piece.x + 2, piece.y],
      [piece.x, piece.y + 2],
      [piece.x + 2, piece.y + 2],
    ];
    let occupied = 0;
    for (const [cx, cy] of corners) {
      if (cx < 0 || cx >= COLS || cy >= ROWS) {
        occupied += 1;
      } else if (cy >= 0 && this.grid[cy][cx] !== 0) {
        occupied += 1;
      }
    }
    return occupied >= 3;
  }

  // Rise mature pending garbage (up to MAX_GARBAGE_PER_LOCK lines) above any bedrock rows
  _riseMatureGarbage(nowMs) {
    let toRise = 0;
    while (this.pendingGarbage.length > 0 && toRise < MAX_GARBAGE_PER_LOCK) {
      const head = this.pendingGarbage[0];
      if (nowMs < head.readyAt) break;
      const space = MAX_GARBAGE_PER_LOCK - toRise;
      if (head.lines <= space) {
        toRise += head.lines;
        this.pendingGarbage.shift();
      } else {
        head.lines -= space;
        toRise += space;
        break;
      }
    }

    if (toRise <= 0) return { risenLines: 0, topOut: false };

    this.stats.garbageReceived += toRise;

    // Count existing bedrock rows at bottom so garbage inserts cleanly above bedrock
    let bedrockCount = 0;
    for (let r = ROWS - 1; r >= 0; r--) {
      if (this.grid[r].every(cell => cell === 9)) bedrockCount += 1;
      else break;
    }

    let holeCol = Math.floor(this.garbageRng() * COLS);
    let pushedOut = false;

    for (let i = 0; i < toRise; i++) {
      if (i > 0 && this.garbageRng() >= 0.75) {
        holeCol = Math.floor(this.garbageRng() * COLS);
      }
      if (this.grid[0].some(c => c !== 0)) {
        pushedOut = true;
      }
      this.grid.shift();
      const garbageRow = Array(COLS).fill(8);
      garbageRow[holeCol] = 0;
      const insertIdx = ROWS - 1 - bedrockCount;
      this.grid.splice(insertIdx, 0, garbageRow);
    }

    return { risenLines: toRise, topOut: pushedOut };
  }

  _lockActivePiece(nowMs = performance.now()) {
    const p = this.activePiece;
    const isTSpin = this._detectTSpin(p);
    const cells = getPieceCells(p.type, p.rotation, p.x, p.y);

    let allAboveVisible = true;
    for (const [cx, cy] of cells) {
      if (cy >= BUFFER_ROWS) allAboveVisible = false;
      if (cy >= 0 && cy < ROWS && cx >= 0 && cx < COLS) {
        this.grid[cy][cx] = p.type;
      }
    }

    this.stats.piecesPlaced += 1;
    this.holdUsed = false;

    // Check Lock Out (entire piece locked inside hidden buffer rows 0..1)
    if (allAboveVisible) {
      this.gameOver = true;
      this.finishedAt = nowMs;
      return {
        locked: true,
        pieceType: p.type,
        lockedCells: cells,
        clearedRows: [],
        linesCleared: 0,
        isTSpin,
        clearType: 'NONE',
        isB2B: false,
        combo: 0,
        isPerfectClear: false,
        rawAttack: 0,
        offsetLines: 0,
        netAttack: 0,
        risenGarbage: 0,
        topOut: true,
        sprintCompleted: false,
      };
    }

    // Detect full lines (excluding bedrock code 9)
    const clearedRows = [];
    for (let r = 0; r < ROWS; r++) {
      const isFullClearable = this.grid[r].every(cell => cell > 0 && cell !== 9);
      if (isFullClearable) {
        clearedRows.push(r);
      }
    }

    const linesCleared = clearedRows.length;
    if (linesCleared > 0) {
      const remainingRows = this.grid.filter((_, idx) => !clearedRows.includes(idx));
      while (remainingRows.length < ROWS) {
        remainingRows.unshift(Array(COLS).fill(0));
      }
      this.grid = remainingRows;
    }

    // Calculate Attack, B2B, Combo, Perfect Clear
    let baseAttack = 0;
    let isDifficult = false;
    let clearType = 'NONE';
    let b2bBonus = 0;
    let isB2B = false;

    if (linesCleared > 0) {
      this.combo += 1;
      if (this.combo > this.stats.maxCombo) {
        this.stats.maxCombo = this.combo;
      }
      this.stats.lines += linesCleared;

      if (isTSpin) {
        this.stats.tSpins += 1;
        isDifficult = true;
        if (linesCleared === 1) {
          baseAttack = 2;
          clearType = 'TSPIN_SINGLE';
        } else if (linesCleared === 2) {
          baseAttack = 4;
          clearType = 'TSPIN_DOUBLE';
        } else if (linesCleared >= 3) {
          baseAttack = 6;
          clearType = 'TSPIN_TRIPLE';
        }
      } else {
        if (linesCleared === 1) {
          baseAttack = 0;
          clearType = 'SINGLE';
        } else if (linesCleared === 2) {
          baseAttack = 1;
          clearType = 'DOUBLE';
        } else if (linesCleared === 3) {
          baseAttack = 2;
          clearType = 'TRIPLE';
        } else if (linesCleared >= 4) {
          baseAttack = 4;
          clearType = 'TETRIS';
          isDifficult = true;
          this.stats.tetrises += 1;
        }
      }

      if (isDifficult) {
        if (this.b2b >= 1) {
          b2bBonus = 1;
          isB2B = true;
        }
        this.b2b += 1;
      } else {
        this.b2b = 0;
      }
    } else {
      this.combo = -1;
      if (isTSpin) {
        clearType = 'TSPIN_ZERO';
      }
    }

    // Perfect Clear check: all playable (non-bedrock) cells across 0..21 are 0
    let isPerfectClear = false;
    if (linesCleared > 0) {
      isPerfectClear = this.grid.every(row => row.every(cell => cell === 0 || cell === 9));
      if (isPerfectClear) {
        this.stats.perfectClears += 1;
      }
    }

    const comboBonus = linesCleared > 0 ? getComboAttackBonus(this.combo) : 0;
    const pcBonus = isPerfectClear ? 10 : 0;
    const rawAttack = linesCleared > 0 ? baseAttack + b2bBonus + comboBonus + pcBonus : 0;

    // Offset pendingGarbage FIFO before sending netAttack
    let remainingAttack = rawAttack;
    let offsetLines = 0;
    while (remainingAttack > 0 && this.pendingGarbage.length > 0) {
      const head = this.pendingGarbage[0];
      if (head.lines <= remainingAttack) {
        remainingAttack -= head.lines;
        offsetLines += head.lines;
        this.pendingGarbage.shift();
      } else {
        head.lines -= remainingAttack;
        offsetLines += remainingAttack;
        remainingAttack = 0;
      }
    }

    const netAttack = remainingAttack;
    this.stats.garbageOffset += offsetLines;
    this.stats.attackSent += netAttack;

    // If no lines were cleared on this lock, mature pending garbage rises from bottom
    let risenGarbage = 0;
    let garbageTopOut = false;
    if (linesCleared === 0 && this.pendingGarbage.length > 0) {
      const riseRes = this._riseMatureGarbage(nowMs);
      risenGarbage = riseRes.risenLines;
      garbageTopOut = riseRes.topOut;
    }

    // Check 40L Sprint completion
    if (this.sprintTargetLines > 0 && this.stats.lines >= this.sprintTargetLines) {
      this.sprintCompleted = true;
      this.finishedAt = nowMs;
      this.activePiece = null;
      return {
        locked: true,
        pieceType: p.type,
        lockedCells: cells,
        clearedRows,
        linesCleared,
        isTSpin,
        clearType,
        isB2B,
        combo: Math.max(0, this.combo),
        isPerfectClear,
        rawAttack,
        offsetLines,
        netAttack,
        risenGarbage,
        topOut: false,
        sprintCompleted: true,
      };
    }

    if (garbageTopOut) {
      this.gameOver = true;
      this.finishedAt = nowMs;
    } else {
      this._spawnNextPiece();
    }

    return {
      locked: true,
      pieceType: p.type,
      lockedCells: cells,
      clearedRows,
      linesCleared,
      isTSpin,
      clearType,
      isB2B,
      combo: Math.max(0, this.combo),
      isPerfectClear,
      rawAttack,
      offsetLines,
      netAttack,
      risenGarbage,
      topOut: this.gameOver,
      sprintCompleted: false,
    };
  }

  // Advance physics tick by dt (ms). softDropping multiplies gravity by 20x.
  tick(dtMs, { softDropping = false, nowMs = performance.now() } = {}) {
    if (this.gameOver || this.sprintCompleted || !this.activePiece) return null;

    const clampedDt = Math.min(100, Math.max(0, dtMs));
    const effectiveGravity = softDropping ? Math.max(14, this.gravityMs / 20) : this.gravityMs;

    this.gravityAccum += clampedDt;
    let movedDown = false;

    while (this.gravityAccum >= effectiveGravity) {
      this.gravityAccum -= effectiveGravity;
      const ny = this.activePiece.y + 1;
      if (isValidPosition(this.grid, this.activePiece.type, this.activePiece.rotation, this.activePiece.x, ny)) {
        this.activePiece.y = ny;
        this.lastAction = 'move';
        movedDown = true;
        if (ny > this.lowestY) {
          this.lowestY = ny;
          this.lockResets = 0;
          this.lockTimer = 0;
        }
      } else {
        this.gravityAccum = 0;
        break;
      }
    }

    if (this.isGrounded()) {
      this.lockTimer += clampedDt;
      if (this.lockTimer >= LOCK_DELAY_MS || this.lockResets >= MAX_LOCK_RESETS) {
        return this._lockActivePiece(nowMs);
      }
    } else {
      this.lockTimer = 0;
    }

    return movedDown ? { movedDown: true, softDropping } : null;
  }

  getNextPreview(count = 4) {
    this._refillQueue();
    return this.queue.slice(0, count);
  }
}
