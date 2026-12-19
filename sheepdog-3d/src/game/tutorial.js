import { barkProfile } from '../entities/bark.js';
import { keepSpawnInsideStoneWall } from '../world/enclosure-layout.js';
import { createPractice } from './tutorial-practice.js';

const SETTLE_TIME = .4;
const OBSERVE_TIME = 1.5;
const READ_TIME = 2.5;
const REMIND_AFTER = 5;

// Only the pen crossing wins. The player can drive the sheep past the
// practice spot, or even bark successfully before reaching it.
export function createTutorial(context, config) {
  const { kind = 'intro', approachDistance, stanceRadius, grazingRadius } = config;
  const { events, pen, fieldBounds } = context;
  const sheep = context.sheep.list[0];
  const gate = pen.position;
  const gateTarget = { kind: 'gate', x: gate.x, z: gate.z };
  const patch = { x: sheep.position.x, z: sheep.position.z, radius: grazingRadius };
  const lesson = { kind, update, grazingPatch: patch, stanceRadius };
  const firstSpot = stance(patch, approachDistance, 'approach');
  const layout = { firstSpot, gateTarget, stance };
  const exercise = kind === 'intro' ? createIntro(context, config, lesson, layout)
    : createPractice(context, config, lesson, layout);

  function stance(p, gap, kind) {
    const dx = p.x - gate.x, dz = p.z - gate.z;
    const length = Math.max(.01, Math.hypot(dx, dz));
    const [x, z] = keepSpawnInsideStoneWall([p.x + gap * dx / length, p.z + gap * dz / length], fieldBounds, 1.5);
    // At the wall, never point into the sheep itself.
    if ((x - p.x) * dx + (z - p.z) * dz < 2.6 * length) return null;
    return { x, z, kind };
  }

  function reset() {
    patch.x = sheep.position.x;
    patch.z = sheep.position.z;
    exercise.reset();
    update(0);
  }

  function update(dt) {
    const driven = sheep.state === 'yield' || sheep.state === 'flee' || sheep.state === 'recover';
    if (driven) {
      // After a drive the sheep grazes where it stopped, never back at spawn.
      patch.x = sheep.position.x;
      patch.z = sheep.position.z;
    }
    exercise.update(dt, driven);
  }

  events.on('game:reset', reset);
  reset();
  return lesson;
}

function createIntro(context, { stanceRadius, followDistance }, lesson, { firstSpot, gateTarget, stance }) {
  const { dog, events, pen, input } = context;
  const sheep = context.sheep.list[0];
  const start = dog.position.clone();
  const gate = pen.position;
  let feedback, feedbackLeft, idle, settled, wrongSide, correcting, catchingUp, hintAge;

  function reset() {
    lesson.step = 'approach';
    lesson.moved = lesson.barked = correcting = catchingUp = false;
    feedbackLeft = idle = settled = wrongSide = hintAge = 0;
  }

  function show(hint, key, target = null, passive = false) {
    // Ordinary reminders get reading time. An action, a new goal or a
    // change of direction can replace the old instruction immediately.
    if (passive && hintAge < READ_TIME && key === lesson.key && target === lesson.target) return;
    if (lesson.hint !== hint) hintAge = 0;
    lesson.hint = hint;
    lesson.key = key;
    lesson.target = target;
  }

  events.on('sheep:heard-bark', ({ id, dogId }) => {
    if (dogId !== dog.id || id !== sheep.id || lesson.barked) return;
    lesson.barked = true;
    feedback = '它听见了！看，小羊正往远离你的方向走。';
    feedbackLeft = OBSERVE_TIME;
  });
  events.on('dog:bark', ({ pos, dogId, stage }) => {
    if (dogId !== dog.id || lesson.barked || lesson.step !== 'bark') return;
    const distance = sheep.position.distanceTo(pos);
    if (distance <= barkProfile(stage).range) return;
    feedback = '这声太轻了，按住 E 直到大叫。';
    feedbackLeft = READ_TIME;
  });

  function update(dt, driven) {
    const p = sheep.position, d = dog.position;
    const distance = d.distanceTo(p);
    const moving = !!(input.move.x || input.move.y);
    const charging = dog.barkCharge > .1;
    if (moving && Math.hypot(d.x - start.x, d.z - start.z) > .7) lesson.moved = true;
    hintAge += dt;
    idle = moving || charging ? 0 : idle + dt;
    lesson.canRetry = idle >= 20;

    // The first ring stays on the ground while the sheep grazes. Walking
    // through it must not flash the bark prompt or interrupt a silent drive.
    const inSpot = firstSpot && Math.hypot(d.x - firstSpot.x, d.z - firstSpot.z) <= stanceRadius;
    settled = inSpot && !moving && dog.speed < .5 && dog.onGround ? settled + dt : 0;
    const previous = lesson.step;
    if (previous !== 'herd') {
      if (lesson.barked || (lesson.moved && (driven || pen.inGateTraffic(p)))) lesson.step = 'herd';
      else if (!inSpot) lesson.step = 'approach';
      else if (lesson.moved && settled >= SETTLE_TIME) lesson.step = 'bark';
    }
    const herd = lesson.step === 'herd';
    lesson.watching = !herd && inSpot;
    if (previous !== lesson.step) {
      idle = 0;
      if (!lesson.barked) feedbackLeft = 0;
    }

    // A retry can replace a miss immediately. Reading the result of a
    // successful bark never counts towards the next step's idle reminder.
    if (feedbackLeft > 0 && (lesson.barked || (!charging && !moving))) {
      feedbackLeft -= dt;
      idle = 0;
      return show(feedback, lesson.barked ? '' : 'bark', herd ? gateTarget : null);
    }
    feedbackLeft = 0;

    const dx = p.x - gate.x, dz = p.z - gate.z;
    const toGate = Math.hypot(dx, dz);
    const alignment = ((d.x - p.x) * dx + (d.z - p.z) * dz) / Math.max(.01, distance * toGate);
    if (toGate < 1 || alignment >= .68) {
      wrongSide = 0;
      correcting = false;
    } else if (alignment < .38 && (lesson.moved || herd)) {
      wrongSide += dt;
      if (wrongSide >= 1) correcting = true;
    } else wrongSide = 0;

    const remind = idle >= REMIND_AFTER;
    if (distance <= followDistance + 2) catchingUp = false;
    else if (herd && remind) catchingUp = true;
    if (correcting && !herd) return show('绕到金圈里，让小羊站在你和圈门之间。', 'move', firstSpot);
    if (correcting || catchingUp) {
      const spot = stance(p, followDistance, 'behind');
      if (!spot) return show('小羊贴墙了，绕到侧面沿墙慢慢赶。', 'move');
      const last = lesson.target;
      const keep = last?.kind === 'behind' && Math.hypot(last.x - spot.x, last.z - spot.z) < stanceRadius;
      return show(correcting ? '绕到金色爪印处，让小羊面对圈门。' : '跟上小羊，走近它就会继续往前。',
        'move', keep ? last : spot);
    }
    if (lesson.step === 'approach') {
      const yaw = context.dogCamera?.yaw ?? 0;
      const forward = point => (d.x - point.x) * Math.sin(yaw) + (d.z - point.z) * Math.cos(yaw);
      if (remind && forward(p) < .55 * distance) return show('用左右方向键转动视角，找到小羊。', '', firstSpot);
      if (remind && firstSpot) {
        const facing = forward(firstSpot) / Math.max(.01, Math.hypot(d.x - firstSpot.x, d.z - firstSpot.z));
        if (facing < -.93) return show('按 S 退回金圈，松开按键站稳。', 'move', firstSpot, true);
        if (facing > .93) return show('按住 W 向前走，到了金圈里就松开。', 'move', firstSpot, true);
      }
      return show('用 WASD 走到金圈里，松开按键站稳。', 'move', firstSpot, true);
    }
    if (!herd) {
      if (charging) return show('继续按住 E，蓄满后会自动大叫。', 'bark');
      if (remind) return show('长按 E 不松手，直到牧羊犬叫出声。', 'bark', null, true);
      return show('按住 E 叫一声，看看小羊的反应。', 'bark');
    }
    if (distance < 2.6) return show('离得太近了，后退几步给它留点空间。', 'move');
    show('跟在小羊身后，把它赶进金色标记的圈门。', 'move', gateTarget);
  }

  return { reset, update };
}
