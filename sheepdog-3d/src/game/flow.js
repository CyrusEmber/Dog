export function createGameFlow(context, timeLimit = 180) {
  const { events } = context;

  let gameState  = context.network ? 'waiting' : 'playing';
  let timeLeft   = timeLimit;
  let elapsed    = 0;
  let sheepInPen = 0;
  const totalSheep = context.sheep.list.length;

  events.on('sheep:penned', () => {
    if (gameState !== 'playing') return;
    sheepInPen++;
    if (sheepInPen >= totalSheep) {
      gameState = 'victory';
      events.emit('game:end', { result: 'victory', time: elapsed });
    }
  });

  return {
    get sheepInPen() { return sheepInPen; },
    get totalSheep() { return totalSheep; },
    get timeLeft()   { return timeLeft; },
    get state()      { return gameState; },
    setState(state) { gameState = state; },

    update(dt) {
      if (gameState !== 'playing') return;
      elapsed += dt;
      if (timeLimit === null) return;
      timeLeft = timeLimit - elapsed;
      if (timeLeft <= 0) {
        timeLeft  = 0;
        gameState = 'defeat';
        events.emit('game:end', { result: 'defeat', reason: 'timeout', time: timeLimit });
      }
    },

    reset() {
      gameState  = 'playing';
      elapsed    = 0;
      timeLeft   = timeLimit;
      sheepInPen = 0;
    },

    getState() {
      return { state: gameState, timeLeft, sheepInPen, totalSheep };
    }
  };
}
