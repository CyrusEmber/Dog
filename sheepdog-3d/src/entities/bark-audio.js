import { BARK_CHARGE_TIME, barkProfile } from './bark.js';

export async function createBarkAudio(context, barkUrl, inhaleUrl) {
  const { dog, events } = context;
  // Decode once so even a very short tap starts on the attack of the sample.
  const audio = new AudioContext();
  const load = async url => audio.decodeAudioData(await (await fetch(url)).arrayBuffer());
  const [bark, inhale] = await Promise.all([load(barkUrl), load(inhaleUrl)]);
  const playing = new Set();
  const breaths = new Map();
  const lastTap = new Map();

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

  function play(buffer, volume, pitch, start, duration) {
    const source = audio.createBufferSource();
    const gain = audio.createGain();
    source.buffer = buffer;
    source.playbackRate.value = pitch;
    source.connect(gain).connect(audio.destination);
    gain.gain.value = volume;
    if (duration) {
      // Trim the vowel of a light bark, fading its edge to avoid a click.
      gain.gain.setValueAtTime(volume, start + duration - .025);
      gain.gain.linearRampToValueAtTime(0, start + duration);
    }
    source.onended = () => playing.delete(source);
    playing.add(source);
    source.start(start);
    if (duration) source.stop(start + duration);
    return { source, gain: gain.gain };
  }

  function stop() {
    for (const source of playing) source.stop();
    playing.clear();
    breaths.clear();
    lastTap.clear();
  }
  events.on('game:reset', stop);
  events.on('game:end', stop);
  events.on('dog:inhale', ({ dogId, elapsed }) => {
    if (!audible()) return;
    const remaining = BARK_CHARGE_TIME - elapsed;
    if (remaining < .08) return;
    breaths.set(dogId, play(inhale, .265, inhale.duration / remaining, audio.currentTime));
  });
  events.on('dog:bark', ({ dogId, stage, pos }) => {
    const now = audio.currentTime;
    const breath = breaths.get(dogId);
    if (breath) {
      breath.gain.setTargetAtTime(0, now, .004);
      breath.source.stop(now + .02);
      breaths.delete(dogId);
    }
    if (!audible()) return;
    const { volume, pitch, range, duration } = barkProfile(stage);
    const distance = dogId === dog.id ? 0 : dog.position.distanceTo(pos);
    const level = volume * Math.max(0, 1 - distance / (2 * range));
    if (!level) return;
    // Keep separate attacks when a slow frame delivers several taps together.
    const start = Math.max(now, (lastTap.get(dogId) ?? -1) + .05);
    lastTap.set(dogId, start);
    play(bark, level, pitch, start, duration);
  });
  return { stop };
}
