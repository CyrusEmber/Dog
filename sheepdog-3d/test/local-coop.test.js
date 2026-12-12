import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { createDogCamera } from '../src/camera/camera.js';
import { createEventBus } from '../src/core/events.js';
import { createSimulationStep } from '../src/game/simulation.js';
import { createGamepadInput } from '../src/input/gamepad.js';

test('the shared simulation applies peers before local input and publishes after authoritative updates', () => {
  const order = [];
  const record = name => () => order.push(name);
  const dog = { position: new Vector3(), update: record('dog') };
  const secondDog = { position: new Vector3(5, 0, 0), update: record('dog2') };
  const game = {
    events: createEventBus(), dog, dogs: [dog, secondDog], input: { update: record('input') },
    sheep: { update: record('sheep') }, party: { update: record('party') },
    flow: { state: 'playing', update: record('flow') },
    gamepad: { connected: true, update: record('gamepad'), intent() {} }
  };
  const step = createSimulationStep(game);
  step(1 / 60);
  assert.deepEqual(order.splice(0), ['gamepad', 'input', 'dog', 'dog2', 'party', 'sheep', 'flow']);

  delete game.gamepad;
  game.network = { host: true, playing: true, phase: 'playing',
    applyRemote: record('receive'), publishFrame: record('send') };
  step(1 / 60);
  assert.deepEqual(order.splice(0), ['receive', 'input', 'dog', 'party', 'sheep', 'flow', 'send']);

  game.network.host = false;
  step(1 / 60);
  assert.deepEqual(order, ['receive', 'input', 'dog', 'send']);
});

test('the second player uses standard gamepad axes, held actions and a jump edge', () => {
  const pad = {
    connected: true, mapping: 'standard', index: 1, axes: [0.08, -0.1],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false }))
  };
  let pads = [null, pad];
  const controls = createGamepadInput(() => pads);
  const camera = { yaw: 0.4, pitch: 0.8 };
  controls.update();
  assert.equal(controls.connected, true);
  assert.equal(Math.hypot(controls.intent(camera).moveX, controls.intent(camera).moveY), 0);

  pad.axes = [1, -1];
  for (const index of [0, 1, 7]) pad.buttons[index].pressed = true;
  controls.update();
  const input = controls.intent(camera);
  assert(Math.abs(Math.hypot(input.moveX, input.moveY) - 1) < 1e-9);
  assert(input.moveX > 0 && input.moveY > 0);
  assert.deepEqual([input.jump, input.bark, input.sprint], [true, true, true]);
  assert.deepEqual([input.camYaw, input.camPitch], [0.4, 0.8]);
  controls.update();
  assert.equal(controls.intent(camera).jump, false);

  pads = [];
  controls.update();
  assert.equal(controls.connected, false);
  assert.deepEqual(controls.intent(camera), {
    moveX: 0, moveY: 0, jump: false, bark: false, sprint: false, camYaw: 0.4, camPitch: 0.8
  });
  pads = [null, pad];
  controls.update();
  assert.equal(controls.connected, true);
  assert.equal(controls.intent(camera).jump, false);
  assert.equal(controls.intent(camera).bark, false);
  pad.buttons[1].pressed = false;
  controls.update();
  pad.buttons[1].pressed = true;
  controls.update();
  assert.equal(controls.intent(camera).bark, true);
});

test('the shared camera follows the midpoint and widens to keep both dogs visible', () => {
  const dog = { position: new Vector3(-1.5, 0.7, 0), speed: 0 };
  const partner = { position: new Vector3(1.5, 0.7, 0), speed: 0 };
  const camera = new PerspectiveCamera(75, 16 / 9, 0.1, 1000);
  const shared = createDogCamera({
    camera, dog, dogs: [dog, partner], sheep: { list: [] }, input: { look: { dx: 0, dy: 0 } }
  });
  const advance = () => {
    for (let i = 0; i < 480; i++) shared.update(1 / 60);
    camera.updateMatrixWorld();
  };
  advance();
  const initialDistance = camera.position.length();
  dog.position.x = -6;
  partner.position.x = 10;
  advance();
  assert(camera.position.distanceTo(new Vector3(2, 0, 0)) > initialDistance);
  assert(Math.abs(camera.position.x - 2) < 1e-6);
  for (const player of [dog, partner]) {
    const point = player.position.clone().project(camera);
    assert(Math.abs(point.x) < 1 && Math.abs(point.y) < 1);
  }
});
