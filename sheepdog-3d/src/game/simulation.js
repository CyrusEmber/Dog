import { separateDogs } from '../entities/animal-contact.js';

export function createSimulationStep(game, update = (_name, dt, system, intent) => system?.update?.(dt, intent)) {
  let contacts = new Set();
  game.events.on('game:reset', () => contacts.clear());

  return function step(dt, afterDogs) {
    const { network, gamepad, dogCamera } = game;
    update('gamepad', dt, gamepad);
    const playing = game.flow.state === 'playing';
    const settingsOpen = game.settings?.panel.open;
    if (!network && settingsOpen) return false;
    if (playing && gamepad && !gamepad.connected) {
      game.input.cancelBark?.();
      return false;
    }

    network?.applyRemote(dt);
    const active = network ? network.playing && !settingsOpen : playing;
    if (active) update('input', dt, game.input);
    if (network ? network.playing || network.phase === 'countdown' : playing) {
      const intent = network && !active ? network.neutral(dogCamera) : undefined;
      update('dog', dt, game.dog, intent);
      if (gamepad) update('dog2', dt, game.dogs[1], gamepad.intent(dogCamera));
      if (network ? network.playing : gamepad) contacts = separateDogs(game, contacts);
    }
    afterDogs?.();

    if (!network || (network.host && ['playing', 'victory', 'defeat'].includes(network.phase))) {
      if (playing) update('party', dt, game.roundStats ?? game.party);
      if (playing && game.tutorial) update('tutorial', dt, game.tutorial);
      update('sheep', dt, game.sheep);
      if (playing) update('flow', dt, game.flow);
    }
    network?.publishFrame();
    return true;
  };
}
