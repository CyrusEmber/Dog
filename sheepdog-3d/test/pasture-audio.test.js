import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { createEventBus } from '../src/core/events.js';
import { createPastureAudio, animalMix } from '../src/entities/pasture-audio.js';
import { createGameFlow } from '../src/game/flow.js';

async function setup(t) {
  const originalDocument = globalThis.document;
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  t.after(() => { globalThis.document = originalDocument; });
  const sources = [], tones = [];
  const param = () => ({
    value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
    setTargetAtTime(value) { this.value = value; }
  });
  const node = () => ({ connect(next) { this.output = next; return next; } });
  const voice = played => ({
    ...node(), stops: [], start(at = audio.currentTime) { this.startAt = at; played.push(this); },
    stop(at = 0) { this.stops.push(at); }
  });
  const audio = {
    state: 'running', currentTime: 1, destination: {},
    createBufferSource: () => ({ ...voice(sources), playbackRate: {} }),
    createOscillator: () => ({ ...voice(tones), frequency: {} }),
    createGain: () => ({ ...node(), gain: param() }),
    createStereoPanner: () => ({ ...node(), pan: param() })
  };
  const urls = { bleat: 'bleat', alarm: 'alarm', bites: ['bite1', 'bite2', 'bite3'] };
  const camera = new PerspectiveCamera();
  const context = {
    camera, dog: { position: new Vector3() }, events: createEventBus(),
    sheep: { list: [9, -12, 18, 30].map(x => ({ position: new Vector3(x, 0, 0), grazeTime: 1, sizeClass: 'adult' })) },
    params: { animalVolume: 100, cueVolume: 100 }, settings: { panel: { open: false } },
    barkAudio: { audio, load: async url => url }
  };
  context.flow = createGameFlow(context);
  const pasture = await createPastureAudio(context, urls);
  const cue = (type, id) => context.events.emit(`pasture:${type}`, { id, pos: context.sheep.list[id].position.clone() });
  const entry = (count, final = false) => context.events.emit('pasture:entry', { count, final });
  return { audio, pasture, context, sources, tones, urls, cue, entry };
}

test('animal gain falls off from the dog and pan follows camera orientation', () => {
  const dog = new Vector3();
  const camera = new PerspectiveCamera();
  camera.position.set(80, 40, 80);
  camera.updateMatrixWorld();
  const mix = (x, bite = true) => animalMix(dog, camera.matrixWorld.elements, new Vector3(x, 5, 0), bite);
  assert.equal(mix(3).gain, 1);
  assert.ok(mix(9).gain > mix(12).gain && mix(12).gain > 0);
  assert.equal(mix(16).gain, 0);
  assert.ok(mix(16, false).gain > 0);
  assert.equal(mix(27, false).gain, 0);
  assert.ok(mix(9).pan > 0 && mix(-9).pan < 0);
  camera.rotation.y = Math.PI;
  camera.updateMatrixWorld();
  assert.ok(mix(9).pan < 0);
});

test('only local teammates extend hearing and stereo remains relative to the shared view', async t => {
  const { pasture, context, sources, cue } = await setup(t);
  context.dogs = [context.dog, { position: new Vector3(32, 0, 0) }];
  cue('bite', 3);
  pasture.update();
  assert.equal(sources.length, 0);
  context.gamepad = {};
  cue('bite', 3);
  pasture.update();
  assert.equal(sources.length, 1);
  assert.equal(sources[0].output.gain.value, .97);
  assert.ok(sources[0].output.output.pan.value > 0);
});

test('one nearby bite uses a recorded variant, and releases the voice when a sheep stops grazing', async t => {
  const { audio, pasture, context, sources, tones, urls, cue } = await setup(t);
  cue('bite', 1);
  cue('bite', 0);
  assert.equal(sources.length, 0);
  pasture.update();
  assert.equal(sources.length, 1);
  const [bite] = sources;
  assert.ok(urls.bites.includes(bite.buffer));
  assert.equal(tones.length, 0);
  assert.ok(bite.output.output.pan.value > 0);
  cue('bite', 0);
  pasture.update();
  assert.equal(sources.length, 1);
  audio.currentTime += .2;
  cue('bite', 2);
  pasture.update();
  assert.equal(sources.length, 1);
  context.sheep.list[0].grazeTime = 0;
  pasture.update();
  assert.equal(bite.output.gain.value, 0);
  assert.ok(bite.stops.length > 0);
  cue('bite', 0);
  pasture.update();
  assert.equal(sources.length, 1);
  cue('bite', 1);
  pasture.update();
  assert.equal(sources.length, 2);
  assert.notEqual(sources[1].buffer, bite.buffer);
  assert.ok(sources[1].output.output.pan.value < 0);
});

test('alert and fright use separate samples and mute prevents new voices and bells', async t => {
  const { audio, pasture, context, sources, tones, urls, cue, entry } = await setup(t);
  cue('alert', 0);
  cue('fright', 0);
  cue('fright', 0);
  assert.deepEqual(sources.map(s => s.buffer), [urls.bleat, urls.alarm]);
  pasture.stop();

  const attempt = () => {
    audio.currentTime += 5;
    cue('alert', 0);
    cue('fright', 0);
    cue('bite', 0);
    pasture.update();
    entry(1);
    assert.equal(sources.length, 2);
    assert.equal(tones.length, 0);
  };
  context.settings.panel.open = true;
  attempt();
  context.settings.panel.open = false;
  context.params.animalVolume = context.params.cueVolume = 0;
  attempt();
});

test('rapid entries are throttled and a winning round schedules one four-note cadence', async t => {
  const { audio, context, tones, entry } = await setup(t);
  const pen = () => context.events.emit('sheep:penned');
  pen(); entry(1);
  audio.currentTime += .05;
  pen(); entry(2);
  assert.equal(tones.length, 2);
  audio.currentTime += .2;
  pen(); entry(3);
  assert.equal(tones.length, 4);
  assert.ok(tones[2].frequency.value > tones[0].frequency.value);

  pen(); entry(4, true);
  assert.equal(context.flow.state, 'victory');
  const victory = tones.slice(4);
  assert.equal(victory.length, 8);
  const melody = victory.filter((_, i) => i % 2 === 0);
  assert.ok(melody.every((tone, i) => !i || tone.startAt > melody[i - 1].startAt));
  pen(); entry(4, true);
  assert.equal(tones.length, 12);
});

test('reconnecting to a completed round does not replay or cut off the victory music', async t => {
  const { context, tones } = await setup(t);
  const result = () => context.events.emit('game:end', { result: 'victory' });
  result();
  result();
  assert.equal(tones.length, 8);
  assert.ok(tones.every(tone => tone.stops.length === 1));
  context.events.emit('game:reset');
  result();
  assert.equal(tones.length, 16);
});

test('reset stops active sources and scheduled bells, discards a queued bite and rearms cues', async t => {
  const { context, pasture, sources, tones, cue, entry } = await setup(t);
  cue('alert', 0);
  entry(1);
  cue('bite', 0);
  context.events.emit('game:reset');
  assert.ok([...sources, ...tones].every(voice => voice.stops.at(-1) === 0));
  pasture.update();
  assert.equal(sources.length, 1);
  cue('alert', 0);
  entry(1);
  assert.equal(sources.length, 2);
  assert.equal(tones.length, 4);
});
