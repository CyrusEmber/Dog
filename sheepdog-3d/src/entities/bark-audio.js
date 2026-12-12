import { barkProfile } from './bark.js';

export function createBarkAudio(context, url) {
  const { dog, events } = context;
  const voices = new Map();
  for (const player of context.dogs) {
    const voice = new Audio(url);
    voice.preservesPitch = false;
    voices.set(player.id, voice);
  }

  function stop() {
    for (const voice of voices.values()) voice.pause();
  }
  events.on('game:reset', stop);
  events.on('game:end', stop);
  events.on('dog:bark', ({ dogId, stage, pos }) => {
    const voice = voices.get(dogId);
    if (!voice || context.params.barkSound === false || context.settings?.panel.open) return;
    const { volume, pitch, range } = barkProfile(stage);
    const distance = dogId === dog.id ? 0 : dog.position.distanceTo(pos);
    voice.volume = volume * Math.max(0, 1 - distance / (2 * range));
    voice.playbackRate = pitch;
    voice.currentTime = 0;
    // A remote dog can bark before this tab has received a user gesture.
    voice.play().catch(() => {});
  });
  return { stop };
}
