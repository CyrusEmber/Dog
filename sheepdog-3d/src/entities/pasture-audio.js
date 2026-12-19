import { localDistance } from '../game/pasture-feedback.js';

const clamp = n => Math.max(0, Math.min(1, n));

// Distance follows the dog, not the camera boom. Keep bites audible just
// outside the 8 m flight zone, then fade to silence before 16 m.
export function animalMix(listener, right, pos, bite, distance) {
  const dx = pos.x - listener.x, dz = pos.z - listener.z;
  const radius = Math.hypot(dx, dz);
  const falloff = clamp(((distance ?? radius) - 4) / (bite ? 12 : 23));
  const gain = 1 - falloff * falloff * (3 - 2 * falloff);
  const pan = .82 * (dx * right[0] + dz * right[2]) / Math.max(1, radius);
  return { gain, pan };
}

export async function createPastureAudio(context, urls) {
  const { events, barkAudio: { audio, load }, dog, camera, params } = context;
  const [bleat, alarm, ...bites] = await Promise.all([urls.bleat, urls.alarm, ...urls.bites].map(load));
  const voices = new Set();
  const notes = new Set();
  let ended = false;
  let nextBite = 0, nextBleat = 0, nextAlarm = 0, nextBell = 0, variant = 0, nearest;
  const audible = () => audio.state === 'running' && !document.hidden && !context.settings?.panel.open;
  const midpoint = { x: 0, z: 0 };
  function mix(pos, bite) {
    const right = camera.matrixWorld.elements;
    if (!context.gamepad) return animalMix(dog.position, right, pos, bite);
    // Pan across the shared view, attenuate from the nearer player.
    const second = context.dogs[1].position;
    midpoint.x = (dog.position.x + second.x) / 2;
    midpoint.z = (dog.position.z + second.z) / 2;
    return animalMix(midpoint, right, pos, bite, localDistance(context, pos));
  }

  function animal({ id, pos }, buffer, volume, bite = false) {
    if (!audible() || !params.animalVolume || context.flow.state !== 'playing') return;
    const { gain, pan } = mix(pos, bite);
    if (gain <= .01) return;
    const sheep = context.sheep.list[id];
    const source = audio.createBufferSource();
    const level = audio.createGain();
    const stereo = audio.createStereoPanner();
    const base = volume * params.animalVolume / 100;
    source.buffer = buffer;
    source.playbackRate.value = (sheep.sizeClass === 'lamb' ? 1.16 : 1) * (.955 + Math.random() * .09);
    stereo.pan.value = pan;
    level.gain.value = base * gain;
    source.connect(level).connect(stereo).connect(audio.destination);
    const voice = { source, level, stereo, base, sheep, bite, pos };
    voices.add(voice);
    source.onended = () => voices.delete(voice);
    source.start();
  }

  // A soft bell with a short, higher partial. Rapid crossings land on one
  // pentatonic run, with space left for the final cadence.
  function bell(hz, at, volume, duration) {
    if (!audible() || !params.cueVolume) return;
    for (const partial of [1, 2.01]) {
      const tone = audio.createOscillator();
      const amp = audio.createGain();
      tone.frequency.value = hz * partial;
      amp.gain.setValueAtTime(0, at);
      amp.gain.linearRampToValueAtTime(volume * params.cueVolume / (100 * partial ** 3), at + .009);
      amp.gain.exponentialRampToValueAtTime(.0001, at + duration / partial);
      tone.connect(amp).connect(audio.destination);
      tone.onended = () => notes.delete(tone);
      notes.add(tone);
      tone.start(at);
      tone.stop(at + duration / partial + .01);
    }
  }

  function stop() {
    for (const { source } of voices) source.stop();
    for (const note of notes) note.stop();
    voices.clear();
    notes.clear();
    nearest = null;
    nextBite = nextBleat = nextAlarm = nextBell = 0;
  }

  events.on('pasture:bite', cue => {
    if (!audible() || audio.currentTime < nextBite) return;
    const distance = localDistance(context, cue.pos);
    if (distance < (nearest?.distance ?? 16)) nearest = { ...cue, distance };
  });
  events.on('pasture:alert', cue => {
    if (audio.currentTime < nextBleat) return;
    animal(cue, bleat, .48);
    nextBleat = audio.currentTime + 3.5;
  });
  events.on('pasture:fright', cue => {
    if (audio.currentTime < nextAlarm) return;
    animal(cue, alarm, .62);
    nextAlarm = audio.currentTime + 1.3;
    nextBleat = audio.currentTime + 3;
  });
  events.on('pasture:entry', ({ count, final }) => {
    if (final || context.flow.state !== 'playing' || audio.currentTime < nextBell) return;
    const scale = [523.25, 587.33, 659.25, 784, 880, 1046.5];
    bell(scale[Math.min(count, scale.length) - 1], audio.currentTime, .087, .39);
    nextBell = audio.currentTime + .11;
  });
  events.on('game:end', ({ result }) => {
    // A reconnect can deliver the same round's result again.
    if (ended) return;
    ended = true;
    stop();
    if (result !== 'victory') return;
    [523.25, 659.25, 784, 1046.5].forEach((hz, i) => bell(hz, audio.currentTime + i * .122, .087, i === 3 ? .88 : .5));
  });
  events.on('game:reset', () => {
    ended = false;
    stop();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });

  function update() {
    const now = audio.currentTime;
    if (nearest) {
      const cue = nearest;
      nearest = null;
      if (context.sheep.list[cue.id].grazeTime > 0) {
        variant = (variant + 1 + Math.floor(Math.random() * (bites.length - 1))) % bites.length;
        animal(cue, bites[variant], .97, true);
        nextBite = now + .125;
      }
    }
    for (const voice of voices) {
      const { base, level, stereo, source, sheep, bite, pos } = voice;
      const { gain, pan } = mix(bite ? pos : sheep.position, bite);
      if (!gain || (bite && !sheep.grazeTime)) {
        level.gain.setTargetAtTime(0, now, .012);
        source.stop(now + .05);
        voices.delete(voice);
        continue;
      }
      level.gain.setTargetAtTime(base * gain, now, .04);
      stereo.pan.setTargetAtTime(pan, now, .04);
    }
  }

  return { update, stop };
}
