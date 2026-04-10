/* ============================================================
   CYBER CHESS — app.js
   Main application logic
   Depends on: chess.js (CDN), Stockfish (local or CDN)
   ============================================================ */

'use strict';

// ============================================================
// CONSTANTS & PIECE MAPS
// ============================================================

const PIECE_UNICODE = {
  wK: '♔', wQ: '♕', wR: '♖', wB: '♗', wN: '♘', wP: '♙',
  bK: '♚', bQ: '♛', bR: '♜', bB: '♝', bN: '♞', bP: '♟'
};

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

// Engine skill levels → Stockfish parameters
const ENGINE_PARAMS = {
  1:  { skillLevel: 0,  depth: 1,  movetime: 100  },
  2:  { skillLevel: 2,  depth: 2,  movetime: 200  },
  3:  { skillLevel: 4,  depth: 4,  movetime: 400  },
  5:  { skillLevel: 10, depth: 8,  movetime: 800  },
  8:  { skillLevel: 15, depth: 12, movetime: 1200 },
  12: { skillLevel: 18, depth: 15, movetime: 2000 },
  20: { skillLevel: 20, depth: 20, movetime: 4000 }
};

// ============================================================
// STATE
// ============================================================

const state = {
  // Game logic
  chess: null,
  mode: 'hvsc',       // 'hvsc' | 'cvsc'
  humanSide: 'w',     // 'w' | 'b'
  engineLevelHvsc: 5,
  engineLevelWhite: 5,
  engineLevelBlack: 5,
  moveDelay: 800,

  // Board display
  selectedSquare: null,
  legalMovesForSelected: [],
  lastMove: null,       // { from, to }
  flipped: false,

  // Game status
  gameOver: false,
  cvscRunning: false,
  cvscPaused: false,
  cvscTimeout: null,

  // Promotion
  pendingPromotion: null, // { from, to }

  // History
  moveHistory: [],    // array of { san, from, to, color }
  capturedByWhite: [],
  capturedByBlack: [],

  // UX Features
  zenMode: false,
  soundEnabled: true,
};

// ============================================================
// STOCKFISH WORKER
// ============================================================

let stockfish = null;
let stockfishReady = false;
let engineBusy = false;
let engineCallbacks = []; // queue of callbacks

function initStockfish() {
  const sfPaths = [
    'stockfish.js',
    'https://cdnjs.cloudflare.com/ajax/libs/stockfish.js/10.0.2/stockfish.js'
  ];

  setEngineStatus('loading', 'INITIALIZING...');
  tryLoadStockfish(sfPaths, 0);
}

async function tryLoadStockfish(paths, idx) {
  if (idx >= paths.length) {
    setEngineStatus('error', 'ENGINE OFFLINE (SECURITY BLOCKED)');
    console.warn('CRITICAL: Stockfish failed to load. Use "npx http-server" to bypass CORS.');
    return;
  }

  const path = paths[idx];

  try {
    // We use a fetch-and-blob approach to bypass CORS and file:// protocol restrictions for Workers
    const response = await fetch(path);
    if (!response.ok) throw new Error('Network response was not ok');
    const text = await response.text();
    const blob = new Blob([text], { type: 'application/javascript' });
    const blobURL = URL.createObjectURL(blob);

    stockfish = new Worker(blobURL);
    stockfish.onmessage = onStockfishMessage;
    stockfish.onerror = (e) => {
      console.warn('Stockfish worker error at', path, e);
      stockfish = null;
      tryLoadStockfish(paths, idx + 1);
    };

    // Send initialization command
    console.log('[UCI >>] uci');
    stockfish.postMessage('uci');
  } catch (e) {
    console.warn('Failed to load Stockfish from', path, e);
    tryLoadStockfish(paths, idx + 1);
  }
}

function onStockfishMessage(event) {
  const msg = event.data || event;
  if (typeof msg !== 'string') return;

  console.log('[UCI <<]', msg);

  if (msg === 'uciok') {
    console.log('[UCI >>] isready');
    stockfish.postMessage('isready');
  }

  if (msg === 'readyok') {
    stockfishReady = true;
    setEngineStatus('ready', 'ONLINE');
  }

  if (msg.startsWith('bestmove')) {
    engineBusy = false;
    const parts = msg.split(' ');
    const bestMove = parts[1];
    if (bestMove && bestMove !== '(none)' && engineCallbacks.length > 0) {
      const cb = engineCallbacks.shift();
      cb(bestMove);
    }
  }
}

function setEngineStatus(type, text) {
  const dot = document.querySelector('.status-dot');
  const txt = document.getElementById('engine-status-text');
  if (!dot || !txt) return;

  // Don't allow other functions to overwrite 'ready' status if it was never actually ready
  if (type === 'ready' && !stockfishReady) {
    dot.className = 'status-dot loading';
    txt.textContent = 'INITIALIZING...';
    return;
  }

  dot.className = 'status-dot ' + type;
  txt.textContent = text;
}

function engineGetBestMove(fen, skillLevel, depth, movetime, callback) {
  if (!stockfishReady || !stockfish) {
    // Fallback: pick a random legal move
    console.warn('FALLBACK: Tactical engine is offline. Playing random move.');
    setEngineStatus('error', 'ENGINE OFFLINE (FALLBACK)');
    const moves = state.chess.moves({ verbose: true });
    if (moves.length > 0) {
      const m = moves[Math.floor(Math.random() * moves.length)];
      setTimeout(() => {
        callback(m.from + m.to + (m.promotion || ''));
        // Restore error status after move
        setEngineStatus('error', 'ENGINE OFFLINE (FALLBACK)');
      }, 500);
    }
    return;
  }

  if (engineBusy) {
    // Queue it
    setTimeout(() => engineGetBestMove(fen, skillLevel, depth, movetime, callback), 100);
    return;
  }

  engineBusy = true;
  engineCallbacks.push(callback);

  setEngineStatus('thinking', 'THINKING...');
  
  // Apply parameters and calculate
  console.log(`[UCI >>] setoption name Skill Level value ${skillLevel}`);
  stockfish.postMessage('setoption name Skill Level value ' + skillLevel);
  
  console.log(`[UCI >>] position fen ${fen}`);
  stockfish.postMessage('position fen ' + fen);
  
  if (depth >= 15) {
    console.log(`[UCI >>] go depth ${depth}`);
    stockfish.postMessage('go depth ' + depth);
  } else {
    console.log(`[UCI >>] go movetime ${movetime}`);
    stockfish.postMessage('go movetime ' + movetime);
  }
}

// ============================================================
// GAME INITIALIZATION
// ============================================================

function initGame() {
  state.chess = new Chess();
  state.selectedSquare = null;
  state.legalMovesForSelected = [];
  state.lastMove = null;
  state.gameOver = false;
  state.cvscRunning = false;
  state.cvscPaused = false;
  state.moveHistory = [];
  state.capturedByWhite = [];
  state.capturedByBlack = [];
  state.pendingPromotion = null;

  if (state.cvscTimeout) {
    clearTimeout(state.cvscTimeout);
    state.cvscTimeout = null;
  }

  // Flip board if human plays black
  state.flipped = (state.mode === 'hvsc' && state.humanSide === 'b');

  renderBoard();
  renderCoords();
  renderMoveHistory();
  renderCaptured();
  updateStatus();
  updateCvscButtons();

  // Mobile Zen Mode: Auto-trigger when starting a new game on small screens
  if (window.innerWidth < 901) {
    toggleZenMode(true);
  }

  // If human plays black → computer goes first
  if (state.mode === 'hvsc' && state.humanSide === 'b') {
    setTimeout(doEngineMove, 500);
  }
}

function newGame() {
  if (state.cvscTimeout) clearTimeout(state.cvscTimeout);
  engineBusy = false;
  engineCallbacks = [];
  initGame();
}

// ============================================================
// BOARD RENDERING
// ============================================================

function renderBoard() {
  const board = document.getElementById('chessboard');
  board.innerHTML = '';

  const boardData = state.chess.board();
  const files = ['a','b','c','d','e','f','g','h'];

  for (let rowIdx = 0; rowIdx < 8; rowIdx++) {
    for (let colIdx = 0; colIdx < 8; colIdx++) {
      // Flip if needed
      const r = state.flipped ? 7 - rowIdx : rowIdx;
      const c = state.flipped ? 7 - colIdx : colIdx;

      const square = files[c] + (8 - r);
      const piece = boardData[r][c];

      const cell = document.createElement('div');
      cell.className = 'cell ' + ((r + c) % 2 === 0 ? 'light' : 'dark');
      cell.dataset.square = square;

      // Highlight: last move
      if (state.lastMove) {
        if (square === state.lastMove.from) cell.classList.add('last-from');
        if (square === state.lastMove.to)   cell.classList.add('last-to');
      }

      // Highlight: selected
      if (state.selectedSquare === square) {
        cell.classList.add('selected');
      }

      // Highlight: legal move hints
      const hintSquares = state.legalMovesForSelected.map(m => m.to);
      if (hintSquares.includes(square)) {
        cell.classList.add('hint');
        if (piece) cell.classList.add('capture');
      }

      // Highlight: king in check
      if (state.chess.in_check()) {
        const turn = state.chess.turn();
        if (piece && piece.type === 'k' && piece.color === turn) {
          cell.classList.add('in-check');
        }
      }

      // Piece
      if (piece) {
        const span = document.createElement('span');
        span.className = 'piece ' + (piece.color === 'w' ? 'piece-white' : 'piece-pink');
        span.textContent = PIECE_UNICODE[piece.color + piece.type.toUpperCase()];
        cell.appendChild(span);
      }

      // Click/touch handler
      cell.addEventListener('click', () => onCellClick(square));

      board.appendChild(cell);
    }
  }
}

function renderCoords() {
  const files = ['a','b','c','d','e','f','g','h'];
  const ranks = ['8','7','6','5','4','3','2','1'];

  const flipped = state.flipped;
  const orderedFiles = flipped ? [...files].reverse() : files;
  const orderedRanks = flipped ? [...ranks].reverse() : ranks;

  // Top / Bottom file labels
  ['files-top', 'files-bottom'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = '';
    orderedFiles.forEach(f => {
      const span = document.createElement('span');
      span.className = 'coord-label';
      span.textContent = f;
      el.appendChild(span);
    });
  });

  // Left / Right rank labels
  ['ranks-left', 'ranks-right'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = '';
    orderedRanks.forEach(r => {
      const span = document.createElement('span');
      span.className = 'coord-label';
      span.textContent = r;
      el.appendChild(span);
    });
  });
}

function renderMoveHistory() {
  const tbody = document.getElementById('move-list-body');
  tbody.innerHTML = '';
  const moves = state.moveHistory;

  for (let i = 0; i < moves.length; i += 2) {
    const w = moves[i];
    const b = moves[i + 1];
    const tr = document.createElement('tr');
    const moveNum = Math.floor(i / 2) + 1;
    const isLast = (i + 1 >= moves.length - 1);
    if (isLast) tr.className = 'current-move';
    tr.innerHTML = `
      <td>${moveNum}.</td>
      <td>${w ? w.san : ''}</td>
      <td>${b ? b.san : ''}</td>
    `;
    tbody.appendChild(tr);
  }

  // Scroll to bottom
  const container = document.getElementById('move-list-container');
  container.scrollTop = container.scrollHeight;
}

function renderCaptured() {
  const byBlack = document.getElementById('captured-by-black');
  const byWhite = document.getElementById('captured-by-white');
  byBlack.textContent = state.capturedByBlack
    .map(p => PIECE_UNICODE['w' + p.toUpperCase()]).join('');
  byWhite.textContent = state.capturedByWhite
    .map(p => PIECE_UNICODE['b' + p.toUpperCase()]).join('');
}

function updateStatus() {
  const turnDot  = document.getElementById('turn-dot');
  const turnText = document.getElementById('turn-text');
  const statusMsg = document.getElementById('game-status-msg');

  const turn = state.chess.turn();
  turnDot.className = 'turn-dot ' + (turn === 'w' ? 'white' : 'black');
  turnText.textContent = (turn === 'w' ? 'WHITE' : 'PINK') + ' TO MOVE';

  let msg = '';
  if (state.chess.in_checkmate()) {
    msg = (turn === 'w' ? 'PINK' : 'WHITE') + ' WINS // CHECKMATE';
    state.gameOver = true;
  } else if (state.chess.in_stalemate()) {
    msg = 'DRAW // STALEMATE';
    state.gameOver = true;
  } else if (state.chess.insufficient_material()) {
    msg = 'DRAW // INSUFFICIENT MATERIAL';
    state.gameOver = true;
  } else if (state.chess.in_threefold_repetition()) {
    msg = 'DRAW // THREEFOLD REPETITION';
    state.gameOver = true;
  } else if (state.chess.in_draw()) {
    msg = 'DRAW // 50-MOVE RULE';
    state.gameOver = true;
  } else if (state.chess.in_check()) {
    msg = 'CHECK!';
  }

  statusMsg.textContent = msg;

  if (state.chess.in_checkmate()) {
    CyberSFX.playCheckmate();
  } else if (state.chess.in_check()) {
    CyberSFX.playCheck();
  }

  if (state.gameOver) {
    turnText.textContent = 'GAME OVER';
    if (state.cvscTimeout) clearTimeout(state.cvscTimeout);
    state.cvscRunning = false;
    updateCvscButtons();

    if (stockfishReady) {
      setEngineStatus('ready', 'ONLINE');
    }
  }
}

// ============================================================
// CELL CLICK HANDLER
// ============================================================

function onCellClick(square) {
  // Ignore if game over or engine move pending
  if (state.gameOver) return;
  if (state.pendingPromotion) return;

  // CPU vs CPU mode: no human interaction
  if (state.mode === 'cvsc') return;

  const turn = state.chess.turn();
  // Only allow human's side
  if (turn !== state.humanSide) return;

  const piece = state.chess.get(square);

  // --- Case 1: no piece selected yet ---
  if (!state.selectedSquare) {
    if (piece && piece.color === turn) {
      selectSquare(square);
    }
    return;
  }

  // --- Case 2: clicking the already-selected square ---
  if (state.selectedSquare === square) {
    clearSelection();
    return;
  }

  // --- Case 3: clicking another own piece ---
  if (piece && piece.color === turn) {
    selectSquare(square);
    return;
  }

  // --- Case 4: attempt move ---
  const move = state.legalMovesForSelected.find(m => m.to === square);
  if (move) {
    // Check promotion
    if (move.flags.includes('p')) {
      // Pawn promotion
      showPromotionModal(state.selectedSquare, square);
      return;
    }
    executeMove(state.selectedSquare, square);
  } else {
    clearSelection();
  }
}

function selectSquare(square) {
  state.selectedSquare = square;
  state.legalMovesForSelected = state.chess.moves({ square, verbose: true });
  renderBoard();
}

function clearSelection() {
  state.selectedSquare = null;
  state.legalMovesForSelected = [];
  renderBoard();
}

// ============================================================
// MOVE EXECUTION
// ============================================================

function executeMove(from, to, promotion) {
  const moveObj = { from, to };
  if (promotion) moveObj.promotion = promotion;

  const result = state.chess.move(moveObj);
  if (!result) {
    clearSelection();
    return;
  }

  // Track captured piece
  if (result.captured) {
    CyberSFX.playCapture();
    if (result.color === 'w') {
      state.capturedByWhite.push(result.captured);
    } else {
      state.capturedByBlack.push(result.captured);
    }
  } else {
    CyberSFX.playMove();
  }

  state.lastMove = { from, to };
  state.selectedSquare = null;
  state.legalMovesForSelected = [];

  // Record history
  state.moveHistory.push({
    san: result.san,
    from: result.from,
    to: result.to,
    color: result.color
  });

  renderBoard();
  renderMoveHistory();
  renderCaptured();
  updateStatus();

  if (!state.gameOver && state.mode === 'hvsc' && state.chess.turn() !== state.humanSide) {
    // Trigger computer response
    setTimeout(doEngineMove, 200);
  }

  // Scroll to show last move
  flashLastMove();
}

function flashLastMove() {
  if (!state.lastMove) return;
  [state.lastMove.from, state.lastMove.to].forEach(sq => {
    const cell = document.querySelector(`[data-square="${sq}"]`);
    if (cell) {
      cell.classList.add('just-moved');
      setTimeout(() => cell.classList.remove('just-moved'), 400);
    }
  });
}

// ============================================================
// ENGINE MOVE
// ============================================================

function doEngineMove() {
  if (state.gameOver) return;

  const turn = state.chess.turn();
  let level;

  if (state.mode === 'hvsc') {
    level = state.engineLevelHvsc;
  } else {
    level = (turn === 'w') ? state.engineLevelWhite : state.engineLevelBlack;
  }

  const params = ENGINE_PARAMS[level] || ENGINE_PARAMS[5];
  const fen = state.chess.fen();

  setEngineStatus('thinking', 'THINKING...');

  engineGetBestMove(fen, params.skillLevel, params.depth, params.movetime, (bestMove) => {
    setEngineStatus('ready', 'ONLINE');

    if (state.gameOver) return;
    if (!bestMove || bestMove === '(none)') return;

    const from  = bestMove.substring(0, 2);
    const to    = bestMove.substring(2, 4);
    const promo = bestMove.length > 4 ? bestMove[4] : undefined;

    executeMove(from, to, promo);

    // If CPU vs CPU and still running: schedule next move
    if (state.mode === 'cvsc' && state.cvscRunning && !state.cvscPaused && !state.gameOver) {
      state.cvscTimeout = setTimeout(doEngineMove, state.moveDelay);
    }
  });
}

// ============================================================
// PROMOTION MODAL
// ============================================================

function showPromotionModal(from, to) {
  state.pendingPromotion = { from, to };
  clearSelection();

  const turn = state.chess.turn();
  const pieces = ['q','r','b','n'];
  const modal = document.getElementById('promotion-modal');
  const choices = document.getElementById('promotion-choices');
  choices.innerHTML = '';

  pieces.forEach(p => {
    const btn = document.createElement('button');
    btn.className = 'promo-btn';
    btn.textContent = PIECE_UNICODE[turn + p.toUpperCase()];
    btn.onclick = () => {
      modal.style.display = 'none';
      const prom = state.pendingPromotion;
      state.pendingPromotion = null;
      executeMove(prom.from, prom.to, p);
    };
    choices.appendChild(btn);
  });

  modal.style.display = 'flex';
}

// ============================================================
// MODE & SETTINGS HANDLERS
// ============================================================

function setMode(mode) {
  state.mode = mode;
  document.getElementById('btn-mode-hvsc').classList.toggle('active', mode === 'hvsc');
  document.getElementById('btn-mode-cvsc').classList.toggle('active', mode === 'cvsc');
  document.getElementById('hvsc-options').style.display = mode === 'hvsc' ? '' : 'none';
  document.getElementById('cvsc-options').style.display = mode === 'cvsc' ? '' : 'none';
  newGame();
}

function setHumanSide(side) {
  state.humanSide = side;
  document.getElementById('btn-white').classList.toggle('active', side === 'w');
  document.getElementById('btn-black').classList.toggle('active', side === 'b');
  newGame();
}

function setEngineLevel(which, value) {
  const level = parseInt(value, 10);
  if (which === 'hvsc')  state.engineLevelHvsc  = level;
  if (which === 'white') state.engineLevelWhite = level;
  if (which === 'black') state.engineLevelBlack = level;
}

function setMoveDelay(value) {
  state.moveDelay = parseInt(value, 10);
}

// ============================================================
// CPU vs CPU CONTROLS
// ============================================================

function startCvsc() {
  if (state.gameOver) newGame();
  state.cvscRunning = true;
  state.cvscPaused = false;
  updateCvscButtons();
  doEngineMove();
}

function pauseCvsc() {
  state.cvscPaused = true;
  if (state.cvscTimeout) {
    clearTimeout(state.cvscTimeout);
    state.cvscTimeout = null;
  }
  updateCvscButtons();
  setEngineStatus('ready', 'PAUSED');
}

function resumeCvsc() {
  if (!state.cvscRunning || !state.cvscPaused) return;
  state.cvscPaused = false;
  updateCvscButtons();
  state.cvscTimeout = setTimeout(doEngineMove, state.moveDelay);
}

function updateCvscButtons() {
  if (state.mode !== 'cvsc') return;
  const btnStart  = document.getElementById('btn-start');
  const btnPause  = document.getElementById('btn-pause');
  const btnResume = document.getElementById('btn-resume');

  if (!state.cvscRunning || state.gameOver) {
    btnStart.style.display  = '';
    btnPause.style.display  = 'none';
    btnResume.style.display = 'none';
  } else if (state.cvscPaused) {
    btnStart.style.display  = 'none';
    btnPause.style.display  = 'none';
    btnResume.style.display = '';
  } else {
    btnStart.style.display  = 'none';
    btnPause.style.display  = '';
    btnResume.style.display = 'none';
  }
}

// ============================================================
// INITIALIZATION
// ============================================================

document.addEventListener('DOMContentLoaded', () => {
  initStockfish();
  initGame();

  // Prevent context menu on board (for mobile long-press)
  document.getElementById('chessboard').addEventListener('contextmenu', e => e.preventDefault());
});

// ============================================================
// UX FEATURES (ZEN & AUDIO)
// ============================================================

function toggleZenMode(forcedState) {
  // Zen Mode is for mobile only
  if (window.innerWidth > 900 && forcedState !== false) return;

  state.zenMode = (forcedState !== undefined) ? forcedState : !state.zenMode;
  document.body.classList.toggle('zen-mode', state.zenMode);
  
  if (state.zenMode) {
    setTimeout(() => {
      document.getElementById('board-section').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 100);
  }
}

function toggleSound() {
  state.soundEnabled = !state.soundEnabled;
  CyberSFX.toggle(state.soundEnabled);
  const btn = document.getElementById('sound-toggle-btn');
  if (btn) {
    btn.textContent = state.soundEnabled ? '🔊 ON' : '🔇 OFF';
    btn.classList.toggle('muted', !state.soundEnabled);
  }
}

// Global click to enable audio context (browser requirement)
document.addEventListener('mousedown', () => CyberSFX.init(), { once: true });
document.addEventListener('touchstart', () => CyberSFX.init(), { once: true });

