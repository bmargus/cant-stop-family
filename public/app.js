const socket = io();

let myPlayer = null;
let lastState = null;
let soundEnabled = true;
let audioCtx = null;

function ensureAudio() {
  if (!audioCtx) {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (AudioContext) audioCtx = new AudioContext();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
}

function playDiceRattle() {
  if (!soundEnabled) return;
  ensureAudio();
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  for (let i = 0; i < 6; i++) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'triangle';
    const freq = 260 + Math.random() * 220;
    osc.frequency.setValueAtTime(freq, now + i * 0.045);
    gain.gain.setValueAtTime(0.12, now + i * 0.045);
    gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.045 + 0.04);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now + i * 0.045);
    osc.stop(now + i * 0.045 + 0.045);
  }
}

function playCashRegister() {
  if (!soundEnabled) return;
  ensureAudio();
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const notes = [880, 1174.66, 1567.98];
  notes.forEach((freq, idx) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    const start = now + idx * 0.08;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.2, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(start);
    osc.stop(start + 0.36);
  });
}

function playSadBust() {
  if (!soundEnabled) return;
  ensureAudio();
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const notes = [
    { f: 392, t: 0, d: 0.25 },
    { f: 349.23, t: 0.26, d: 0.25 },
    { f: 311.13, t: 0.52, d: 0.55 }
  ];
  notes.forEach(({ f, t, d }) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(f, now + t);
    osc.frequency.linearRampToValueAtTime(f - 18, now + t + d);
    gain.gain.setValueAtTime(0.09, now + t);
    gain.gain.exponentialRampToValueAtTime(0.001, now + t + d);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now + t);
    osc.stop(now + t + d + 0.02);
  });
}

function playVictory() {
  if (!soundEnabled) return;
  ensureAudio();
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((f, i) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'triangle';
    const start = now + i * 0.14;
    osc.frequency.setValueAtTime(f, start);
    gain.gain.setValueAtTime(0.22, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.5);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(start);
    osc.stop(start + 0.52);
  });
}

// DOM Elements
const pickerScreen = document.getElementById('picker-screen');
const gameScreen = document.getElementById('game-screen');
const myBadge = document.getElementById('my-badge');
const myNameEl = document.getElementById('my-name');
const scoreboardEl = document.getElementById('scoreboard');
const statusBanner = document.getElementById('status-banner');
const boardEl = document.getElementById('board');
const diceArea = document.getElementById('dice-area');
const actionButtons = document.getElementById('action-buttons');
const soundToggle = document.getElementById('sound-toggle');
const newGameBtn = document.getElementById('new-game-btn');

// Join buttons
document.querySelectorAll('.player-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    ensureAudio();
    const player = btn.dataset.player;
    socket.emit('joinPlayer', player);
  });
});

soundToggle.addEventListener('click', () => {
  soundEnabled = !soundEnabled;
  soundToggle.textContent = soundEnabled ? '🔊 Sound: ON' : '🔇 Sound: OFF';
});

newGameBtn.addEventListener('click', () => {
  if (confirm('Start a brand new game?')) {
    socket.emit('resetGame');
  }
});

socket.on('joined', (playerName) => {
  myPlayer = playerName;
  pickerScreen.classList.add('hidden');
  gameScreen.classList.remove('hidden');
  if (lastState) render(lastState);
});

let prevEventText = '';

socket.on('stateUpdate', (state) => {
  lastState = state;
  if (myPlayer && state.lastEvent && state.lastEvent.text !== prevEventText) {
    prevEventText = state.lastEvent.text;
    if (state.lastEvent.type === 'roll') playDiceRattle();
    else if (state.lastEvent.type === 'bank') playCashRegister();
    else if (state.lastEvent.type === 'bust') playSadBust();
    else if (state.lastEvent.type === 'win') playVictory();
  }
  if (myPlayer) render(state);
});

function render(state) {
  const me = state.players[myPlayer];
  myBadge.textContent = me.initial;
  myBadge.style.background = me.color;
  myNameEl.textContent = me.name;

  // Scoreboard
  scoreboardEl.innerHTML = '';
  for (const name of state.turnOrder) {
    const p = state.players[name];
    const card = document.createElement('div');
    card.className = 'score-card' + (state.currentPlayer === name && state.phase !== 'gameover' ? ' active-turn' : '');
    const dot = document.createElement('span');
    dot.className = 'mini-badge';
    dot.style.background = p.color;
    dot.textContent = p.initial;
    const label = document.createElement('span');
    label.textContent = `${p.name}: ${p.claimed.length}/3`;
    card.appendChild(dot);
    card.appendChild(label);
    scoreboardEl.appendChild(card);
  }

  // Status banner
  statusBanner.className = 'status-banner';
  if (state.lastEvent && ['bust', 'bank', 'win'].includes(state.lastEvent.type)) {
    statusBanner.classList.add(state.lastEvent.type);
  }
  statusBanner.textContent = state.lastEvent ? state.lastEvent.text : '';

  // Board
  boardEl.innerHTML = '';
  for (let col = 2; col <= 12; col++) {
    const height = state.columnHeights[col];
    const claimedBy = state.claimedColumns[col];
    const colDiv = document.createElement('div');
    colDiv.className = 'column' + (claimedBy ? ' claimed' : '');
    if (claimedBy) {
      colDiv.style.borderColor = state.players[claimedBy].color;
    }

    const header = document.createElement('div');
    header.className = 'col-header';
    header.textContent = claimedBy ? `${col} (${state.players[claimedBy].initial})` : col;
    if (claimedBy) {
      header.style.background = state.players[claimedBy].color;
    }
    colDiv.appendChild(header);

    for (let row = 1; row <= height; row++) {
      const cell = document.createElement('div');
      cell.className = 'col-cell' + (row === height ? ' top-cell' : '');

      // Saved pieces
      for (const name of state.turnOrder) {
        const savedPos = state.savedPositions[col][name];
        if (savedPos === row) {
          const piece = document.createElement('span');
          piece.className = 'piece';
          piece.style.background = state.players[name].color;
          piece.textContent = state.players[name].initial;
          piece.title = `${name} (saved)`;
          cell.appendChild(piece);
        }
      }

      // Active turn runner piece
      if (state.runners[col] === row) {
        const activePlayer = state.players[state.currentPlayer];
        const runner = document.createElement('span');
        runner.className = 'piece runner';
        runner.style.background = activePlayer.color;
        runner.textContent = activePlayer.initial;
        runner.title = `${activePlayer.name} (current turn runner)`;
        cell.appendChild(runner);
      }

      colDiv.appendChild(cell);
    }
    boardEl.appendChild(colDiv);
  }

  // Dice area
  diceArea.innerHTML = '';
  if (state.dice && state.dice.length > 0) {
    state.dice.forEach(d => {
      const die = document.createElement('div');
      die.className = 'die';
      die.textContent = d;
      diceArea.appendChild(die);
    });
  }

  // Controls
  actionButtons.innerHTML = '';
  const isMyTurn = state.currentPlayer === myPlayer;

  if (state.phase === 'gameover') {
    const btn = document.createElement('button');
    btn.className = 'action-btn btn-win';
    btn.textContent = `🏆 ${state.winner} Wins! Play Again`;
    btn.onclick = () => socket.emit('resetGame');
    actionButtons.appendChild(btn);
    return;
  }

  if (!isMyTurn) {
    const msg = document.createElement('div');
    msg.className = 'waiting-text';
    msg.textContent = `Waiting for ${state.currentPlayer}'s turn...`;
    actionButtons.appendChild(msg);
    return;
  }

  if (state.phase === 'roll') {
    const btn = document.createElement('button');
    btn.className = 'action-btn btn-roll';
    btn.textContent = '🎲 Roll Dice';
    btn.onclick = () => socket.emit('rollDice');
    actionButtons.appendChild(btn);
  } else if (state.phase === 'choose') {
    state.validChoices.forEach((choice, idx) => {
      const btn = document.createElement('button');
      btn.className = 'action-btn btn-choice';
      btn.textContent = `Move: ${choice.label}`;
      btn.onclick = () => socket.emit('chooseMove', idx);
      actionButtons.appendChild(btn);
    });
  } else if (state.phase === 'decide') {
    const rollBtn = document.createElement('button');
    rollBtn.className = 'action-btn btn-roll';
    rollBtn.textContent = '🎲 Keep Rolling';
    rollBtn.onclick = () => socket.emit('rollDice');

    const bankBtn = document.createElement('button');
    bankBtn.className = 'action-btn btn-bank';
    bankBtn.textContent = '💰 Bank & End Turn';
    bankBtn.onclick = () => socket.emit('bankTurn');

    actionButtons.appendChild(rollBtn);
    actionButtons.appendChild(bankBtn);
  }
}
