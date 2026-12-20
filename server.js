const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

// Standard Can't Stop! column heights
const COLUMN_HEIGHTS = {
  2: 3,
  3: 5,
  4: 7,
  5: 9,
  6: 11,
  7: 13,
  8: 11,
  9: 9,
  10: 7,
  11: 5,
  12: 3
};

const PLAYERS = ['Jarrett', 'Quinn', 'Brad'];

function createInitialState() {
  return {
    players: {
      Jarrett: { name: 'Jarrett', initial: 'J', color: '#2563eb', lightColor: '#dbeafe', connected: false, claimed: [] },
      Quinn:   { name: 'Quinn',   initial: 'Q', color: '#059669', lightColor: '#d1fae5', connected: false, claimed: [] },
      Brad:    { name: 'Brad',    initial: 'B', color: '#dc2626', lightColor: '#fee2e2', connected: false, claimed: [] }
    },
    turnOrder: PLAYERS,
    currentTurnIndex: 0,
    // Saved positions: { 2: { Jarrett: 0, Quinn: 0, Brad: 0 }, ... }
    savedPositions: Object.fromEntries(
      Object.keys(COLUMN_HEIGHTS).map(col => [col, { Jarrett: 0, Quinn: 0, Brad: 0 }])
    ),
    // Claimed columns: { 2: 'Jarrett' | null, ... }
    claimedColumns: Object.fromEntries(
      Object.keys(COLUMN_HEIGHTS).map(col => [col, null])
    ),
    // Current turn temporary runners: { col: position } (max 3 keys)
    runners: {},
    dice: [],
    // Phase: 'roll' | 'choose' | 'decide' | 'gameover'
    phase: 'roll',
    // Valid pairing choices for the current dice roll
    validChoices: [],
    lastEvent: { type: 'welcome', text: 'Game ready! Pick your name to start.' },
    winner: null
  };
}

let gameState = createInitialState();
const socketToPlayer = {};

function getCurrentPlayerName() {
  return gameState.turnOrder[gameState.currentTurnIndex];
}

function getPlayerPositionInColumn(playerName, col) {
  if (gameState.runners[col] !== undefined) {
    return gameState.runners[col];
  }
  return gameState.savedPositions[col][playerName] || 0;
}

function canAdvanceColumn(col, playerName, currentRunners) {
  if (gameState.claimedColumns[col]) return false;
  const maxHeight = COLUMN_HEIGHTS[col];
  const currentPos = currentRunners[col] !== undefined
    ? currentRunners[col]
    : (gameState.savedPositions[col][playerName] || 0);
  if (currentPos >= maxHeight) return false;
  if (currentRunners[col] !== undefined) return true;
  return Object.keys(currentRunners).length < 3;
}

// Given 4 dice, return the 3 possible pairings as sorted [sumA, sumB] pairs
function getAllPairings(dice) {
  const raw = [
    [dice[0] + dice[1], dice[2] + dice[3]],
    [dice[0] + dice[2], dice[1] + dice[3]],
    [dice[0] + dice[3], dice[1] + dice[2]]
  ];
  const seen = new Set();
  const unique = [];
  for (const [a, b] of raw) {
    const pair = a <= b ? [a, b] : [b, a];
    const key = `${pair[0]}-${pair[1]}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(pair);
    }
  }
  return unique;
}

// Compute playable moves from a dice roll
function computeValidChoices(dice, playerName) {
  const pairings = getAllPairings(dice);
  const choices = [];
  const seen = new Set();

  for (const [a, b] of pairings) {
    const runners = gameState.runners;
    const canA = canAdvanceColumn(a, playerName, runners);

    if (a === b) {
      // Doubles: can advance same column up to twice
      if (canA) {
        const currentPos = runners[a] !== undefined ? runners[a] : gameState.savedPositions[a][playerName];
        const steps = (currentPos + 2 <= COLUMN_HEIGHTS[a]) ? [a, a] : [a];
        const key = steps.join(',');
        if (!seen.has(key)) {
          seen.add(key);
          choices.push({ cols: steps, label: steps.length === 2 ? `${a} (move 2 spaces)` : `${a} (move 1 space)` });
        }
      }
      continue;
    }

    const canB = canAdvanceColumn(b, playerName, runners);
    const runnerCount = Object.keys(runners).length;
    const aIsActive = runners[a] !== undefined;
    const bIsActive = runners[b] !== undefined;

    if (canA && canB) {
      // Can we take both?
      const neededNewRunners = (aIsActive ? 0 : 1) + (bIsActive ? 0 : 1);
      if (runnerCount + neededNewRunners <= 3) {
        const key = `${a},${b}`;
        if (!seen.has(key)) {
          seen.add(key);
          choices.push({ cols: [a, b], label: `${a} & ${b}` });
        }
      } else {
        // Only room for ONE new runner -> player chooses which single one
        if (!seen.has(`${a}`)) {
          seen.add(`${a}`);
          choices.push({ cols: [a], label: `${a} only` });
        }
        if (!seen.has(`${b}`)) {
          seen.add(`${b}`);
          choices.push({ cols: [b], label: `${b} only` });
        }
      }
    } else if (canA) {
      if (!seen.has(`${a}`)) {
        seen.add(`${a}`);
        choices.push({ cols: [a], label: `${a} only` });
      }
    } else if (canB) {
      if (!seen.has(`${b}`)) {
        seen.add(`${b}`);
        choices.push({ cols: [b], label: `${b} only` });
      }
    }
  }

  return choices;
}

function advanceTurn(eventObj) {
  gameState.runners = {};
  gameState.dice = [];
  gameState.validChoices = [];
  gameState.phase = 'roll';
  gameState.currentTurnIndex = (gameState.currentTurnIndex + 1) % gameState.turnOrder.length;
  gameState.lastEvent = eventObj;
}

function broadcastState() {
  io.emit('stateUpdate', {
    ...gameState,
    currentPlayer: getCurrentPlayerName(),
    columnHeights: COLUMN_HEIGHTS
  });
}

io.on('connection', (socket) => {
  socket.emit('stateUpdate', {
    ...gameState,
    currentPlayer: getCurrentPlayerName(),
    columnHeights: COLUMN_HEIGHTS
  });

  socket.on('joinPlayer', (playerName) => {
    if (!PLAYERS.includes(playerName)) return;
    socketToPlayer[socket.id] = playerName;
    gameState.players[playerName].connected = true;
    socket.emit('joined', playerName);
    gameState.lastEvent = { type: 'join', text: `${playerName} joined the game!` };
    broadcastState();
  });

  socket.on('rollDice', () => {
    const playerName = socketToPlayer[socket.id];
    if (playerName !== getCurrentPlayerName()) return;
    if (gameState.phase !== 'roll' && gameState.phase !== 'decide') return;

    const dice = [
      Math.floor(Math.random() * 6) + 1,
      Math.floor(Math.random() * 6) + 1,
      Math.floor(Math.random() * 6) + 1,
      Math.floor(Math.random() * 6) + 1
    ];
    gameState.dice = dice;

    const choices = computeValidChoices(dice, playerName);
    if (choices.length === 0) {
      // BUST!
      const bustedPlayer = playerName;
      advanceTurn({
        type: 'bust',
        player: bustedPlayer,
        dice,
        text: `${bustedPlayer} busted! Rolled ${dice.join(', ')} with no valid moves.`
      });
    } else {
      gameState.validChoices = choices;
      gameState.phase = 'choose';
      gameState.lastEvent = {
        type: 'roll',
        player: playerName,
        dice,
        text: `${playerName} rolled ${dice.join(' · ')}. Pick a move!`
      };
    }
    broadcastState();
  });

  socket.on('chooseMove', (choiceIndex) => {
    const playerName = socketToPlayer[socket.id];
    if (playerName !== getCurrentPlayerName()) return;
    if (gameState.phase !== 'choose') return;

    const choice = gameState.validChoices[choiceIndex];
    if (!choice) return;

    for (const col of choice.cols) {
      const current = gameState.runners[col] !== undefined
        ? gameState.runners[col]
        : (gameState.savedPositions[col][playerName] || 0);
      gameState.runners[col] = Math.min(current + 1, COLUMN_HEIGHTS[col]);
    }

    gameState.validChoices = [];
    gameState.phase = 'decide';
    gameState.lastEvent = {
      type: 'move',
      player: playerName,
      text: `${playerName} moved ${choice.label}. Keep rolling or bank it?`
    };
    broadcastState();
  });

  socket.on('bankTurn', () => {
    const playerName = socketToPlayer[socket.id];
    if (playerName !== getCurrentPlayerName()) return;
    if (gameState.phase !== 'decide') return;

    // Save all runner positions
    const newlyClaimed = [];
    for (const [colStr, pos] of Object.entries(gameState.runners)) {
      const col = Number(colStr);
      gameState.savedPositions[col][playerName] = pos;
      if (pos >= COLUMN_HEIGHTS[col] && !gameState.claimedColumns[col]) {
        gameState.claimedColumns[col] = playerName;
        gameState.players[playerName].claimed.push(col);
        newlyClaimed.push(col);
      }
    }

    // Check win condition (3 claimed columns)
    if (gameState.players[playerName].claimed.length >= 3) {
      gameState.runners = {};
      gameState.dice = [];
      gameState.validChoices = [];
      gameState.phase = 'gameover';
      gameState.winner = playerName;
      gameState.lastEvent = {
        type: 'win',
        player: playerName,
        text: `${playerName} wins the game with ${gameState.players[playerName].claimed.length} columns claimed!`
      };
      broadcastState();
      return;
    }

    const claimMsg = newlyClaimed.length > 0
      ? ` and CLAIMED column ${newlyClaimed.join(', ')}!`
      : '!';
    advanceTurn({
      type: 'bank',
      player: playerName,
      text: `${playerName} banked their progress${claimMsg}`
    });
    broadcastState();
  });

  socket.on('resetGame', () => {
    // Keep track of who is still connected
    const connectedMap = {
      Jarrett: gameState.players.Jarrett.connected,
      Quinn: gameState.players.Quinn.connected,
      Brad: gameState.players.Brad.connected
    };
    gameState = createInitialState();
    for (const p of PLAYERS) {
      gameState.players[p].connected = connectedMap[p];
    }
    gameState.lastEvent = { type: 'reset', text: 'New game started! Jarrett goes first.' };
    broadcastState();
  });

  socket.on('disconnect', () => {
    const playerName = socketToPlayer[socket.id];
    if (playerName) {
      delete socketToPlayer[socket.id];
      const stillConnected = Object.values(socketToPlayer).includes(playerName);
      gameState.players[playerName].connected = stillConnected;
      broadcastState();
    }
  });
});

server.listen(PORT, () => {
  console.log(`Can't Stop! Family Edition running on port ${PORT}`);
});
