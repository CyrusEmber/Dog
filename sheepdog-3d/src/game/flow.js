export function createGameFlow(context) {
  const { events } = context;

  let gameState  = 'playing';
  let timeLeft   = 180;
  let sheepInPen = 0;
  const totalSheep = context.sheep.list.length;

  events.on('sheep:penned', () => {
    sheepInPen++;
    if (sheepInPen >= totalSheep) {
      gameState = 'victory';
      events.emit('game:end', { result: 'victory', time: 180 - timeLeft });
    }
  });

  return {
    get sheepInPen() { return sheepInPen; },
    get totalSheep() { return totalSheep; },
    get timeLeft()   { return timeLeft; },
    get state()      { return gameState; },

    update(dt) {
      if (gameState !== 'playing' || context.levelSelect?.overlay.isConnected) return;
      timeLeft -= dt;
      if (timeLeft <= 0) {
        timeLeft  = 0;
        gameState = 'defeat';
        events.emit('game:end', { result: 'defeat', reason: 'timeout' });
      }
    },

    getState() {
      return { state: gameState, timeLeft, sheepInPen, totalSheep };
    }
  };
}
