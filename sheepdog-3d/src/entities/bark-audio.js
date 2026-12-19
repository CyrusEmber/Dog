import { BARK_CHARGE_TIME, BARK_MAX_STAGE, barkProfile } from './bark.js';

export async function createBarkAudio(context, barkUrl, inhaleUrl, tapUrls) {
  const { dog, events } = context;
  const audio = new AudioContext();
  const load = async url => audio.decodeAudioData(await (await fetch(url)).arrayBuffer());
  const [bark, inhale, ...taps] = await Promise.all([barkUrl, inhaleUrl, ...tapUrls].map(load));
  const playing = new Set();
  const breaths = new Map();
  const lastBark = new Map();

  function unlock() {
    if (audio.state !== 'running') audio.resume().catch(() => {});
  }
  // Browsers may require a gesture before accepting playback. Don't queue
  // remote sounds while locked and replay them on the player's first click.
  window.addEventListener('keydown', unlock);
  window.addEventListener('pointerdown', unlock);

  function audible() {
    return audio.state === 'running' && context.params.barkSound !== false && !context.settings?.panel.open;
  }

  function play(buffer, volume, pitch) {
    const source = audio.createBufferSource();
    const gain = audio.createGain();
    source.buffer = buffer;
    source.playbackRate.value = pitch;
    source.connect(gain).connect(audio.destination);
    gain.gain.value = volume;
    source.onended = () => playing.delete(source);
    playing.add(source);
    source.start(audio.currentTime);
    return { source, gain: gain.gain };
  }

  function stop() {
    for (const source of playing) source.stop();
    playing.clear();
    breaths.clear();
    lastBark.clear();
  }
  events.on('game:reset', stop);
  events.on('game:end', stop);
  function endBreath(dogId) {
    const breath = breaths.get(dogId);
    if (!breath) return;
    breath.gain.setTargetAtTime(0, audio.currentTime, .004);
    breath.source.stop(audio.currentTime + .02);
    breaths.delete(dogId);
  }
  events.on('dog:cancel-inhale', ({ dogId }) => endBreath(dogId));
  events.on('dog:inhale', ({ dogId, elapsed }) => {
    if (!audible()) return;
    const remaining = BARK_CHARGE_TIME - elapsed;
    if (remaining < .08) return;
    breaths.set(dogId, play(inhale, .265, inhale.duration / remaining));
  });
  events.on('dog:bark', ({ dogId, stage, pos }) => {
    endBreath(dogId);
    if (!audible()) return;
    const { volume, pitch, range } = barkProfile(stage);
    const distance = dogId === dog.id ? 0 : dog.position.distanceTo(pos);
    const level = volume * Math.max(0, 1 - distance / (2 * range));
    if (!level) return;

    // A stalled frame or a network packet can deliver multiple valid releases
    // together. Never queue a late tap or stack recordings on the same attack.
    const now = audio.currentTime;
    const previous = lastBark.get(dogId);
    const full = stage === BARK_MAX_STAGE;
    if (previous && now - previous.at < .06) {
      if (!full || previous.full) return;
      previous.source.stop(now);
    }
    const index = previous?.next ?? 0;
    const { source } = play(full ? bark : taps[index], level, pitch);
    lastBark.set(dogId, { source, full, at: now, next: full ? index : (index + 1) % taps.length });
  });
  return { audio, load, stop };
}
