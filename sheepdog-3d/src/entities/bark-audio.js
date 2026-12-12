import { BARK_CHARGE_TIME, barkProfile } from './bark.js';

const MIN_ATTACK_GAP = .065;
const MAX_AUDIO_LEAD = .21;
const TAP_VARIANTS = [
  { level: 1,   pitchOffset: 0,     durationOffset: 0 },
  { level: .9,  pitchOffset: -.038, durationOffset: .013 },
  { level: 1.06, pitchOffset: .026, durationOffset: -.009 },
  { level: .94, pitchOffset: -.019, durationOffset: .006 },
  { level: .98, pitchOffset: .012,  durationOffset: -.005 }
];

export async function createBarkAudio(context, barkUrl, inhaleUrl) {
  const { dog, events } = context;
  // Decode once so even a very short tap starts on the attack of the sample.
  const audio = new AudioContext();
  const load = async url => audio.decodeAudioData(await (await fetch(url)).arrayBuffer());
  const [bark, inhale] = await Promise.all([load(barkUrl), load(inhaleUrl)]);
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

  function play(buffer, volume, pitch, start, duration, tap = false) {
    const source = audio.createBufferSource();
    const gain = audio.createGain();
    const end = start + (duration ?? buffer.duration / pitch);
    source.buffer = buffer;
    source.playbackRate.value = pitch;
    source.connect(gain).connect(audio.destination);
    gain.gain.value = volume;
    if (tap) {
      gain.gain.setTargetAtTime(0, end - .048, .011);
    } else if (duration) {
      // Trim the vowel of a light bark, fading its edge to avoid a click.
      gain.gain.setValueAtTime(volume, end - .025);
      gain.gain.linearRampToValueAtTime(0, end);
    }
    source.onended = () => playing.delete(source);
    playing.add(source);
    source.start(start);
    if (duration) source.stop(end);
    return { source, gain: gain.gain, start, end };
  }

  function fadeTap(tap, nextStart, now) {
    if (!tap || tap.end <= nextStart) return;
    const gap = nextStart - tap.start;
    const fadeStart = Math.max(now, nextStart - Math.min(.024, gap * .42));
    const end = Math.min(tap.end, nextStart + Math.min(.006, gap * .15));
    tap.gain.cancelScheduledValues(fadeStart);
    tap.gain.setTargetAtTime(0, fadeStart, Math.max(.001, end - fadeStart) / 5);
    tap.source.stop(end);
  }

  function stop() {
    for (const source of playing) source.stop();
    playing.clear();
    breaths.clear();
    lastBark.clear();
  }
  events.on('game:reset', stop);
  events.on('game:end', stop);
  if (context.tutorial) events.on('game:end', ({ result }) => {
    if (result !== 'victory' || !audible()) return;
    for (const [index, frequency] of [523.25, 659.25, 783.99].entries()) {
      const source = audio.createOscillator();
      const gain = audio.createGain();
      const start = audio.currentTime + index * .105;
      source.frequency.value = frequency;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(.072, start + .012);
      gain.gain.exponentialRampToValueAtTime(.0001, start + .42);
      source.connect(gain).connect(audio.destination);
      source.onended = () => playing.delete(source);
      playing.add(source);
      source.start(start);
      source.stop(start + .43);
    }
  });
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
    const isTap = stage === 0;
    const previous = lastBark.get(dogId);
    // A stalled frame can deliver many releases at once. Keep the gameplay
    // events, but fold excess taps into the burst instead of making clicks.
    const next = previous ? Math.max(now, previous.start + MIN_ATTACK_GAP) : now;
    if (isTap && next > now + MAX_AUDIO_LEAD) return;
    const start = Math.min(next, now + MAX_AUDIO_LEAD);
    fadeTap(previous?.tap, start, now);
    const variantIndex = isTap && previous && now - previous.start < .35 ? previous.nextVariant : 0;
    const variant = TAP_VARIANTS[variantIndex];
    const voice = isTap
      ? play(bark, level * variant.level, pitch + variant.pitchOffset, start, duration + variant.durationOffset, true)
      : play(bark, level, pitch, start, duration);
    lastBark.set(dogId, {
      start,
      tap: isTap ? voice : null,
      nextVariant: isTap ? (variantIndex + 1) % TAP_VARIANTS.length : 0
    });
  });
  return { stop };
}
