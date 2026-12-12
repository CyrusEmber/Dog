import { BARK_MAX_STAGE, barkProfile } from '../entities/bark.js';
import { keepSpawnInsideStoneWall } from '../world/enclosure-layout.js';

// Teach through the normal simulation. The prompts can adapt or be skipped,
// but the only victory condition is the actual crossing of the pen entrance.
export function createTutorial(context, { approachDistance, followDistance, grazingRadius }) {
  const { dog, events, pen, input, fieldBounds } = context;
  const sheep = context.sheep.list[0];
  const start = dog.position.clone();
  const gate = pen.position;
  const gateTarget = { kind: 'gate', x: gate.x, z: gate.z };
  const reach = barkProfile(BARK_MAX_STAGE).range;
  // Let the sheep graze nearby while the player reads the controls. The
  // restriction applies only to free grazing, never to steering or contact.
  const patch = { x: sheep.position.x, z: sheep.position.z, radius: grazingRadius };
  const lesson = {
    update,
    get grazingPatch() { return lesson.step === 'approach' ? patch : null; }
  };
  let feedback, feedbackLeft, idle, correcting;

  function reset() {
    lesson.step = 'approach';
    lesson.moved = lesson.barked = correcting = false;
    feedbackLeft = idle = 0;
    update(0);
  }

  function show(hint, key, target) {
    lesson.hint = hint;
    lesson.key = key;
    lesson.target = target;
  }

  events.on('game:reset', reset);
  events.on('sheep:heard-bark', ({ id, dogId }) => {
    if (dogId !== dog.id || id !== sheep.id || lesson.barked) return;
    lesson.barked = true;
    feedback = '它听见了！小羊会往远离你的方向走。';
    feedbackLeft = 1.65;
  });
  events.on('dog:bark', ({ pos, dogId, stage }) => {
    if (dogId !== dog.id || lesson.barked) return;
    const distance = sheep.position.distanceTo(pos);
    if (distance <= barkProfile(stage).range) return;
    feedback = distance > reach ? '离得太远了，先走近一点。' : '这声太轻了，按住 E 直到大叫。';
    feedbackLeft = 2;
  });

  function update(dt) {
    const p = sheep.position, d = dog.position;
    const distance = d.distanceTo(p);
    const dx = p.x - gate.x, dz = p.z - gate.z;
    const toGate = Math.max(.01, Math.hypot(dx, dz));
    // Positive alignment means the sheep is between the dog and the gate.
    const alignment = ((d.x - p.x) * dx + (d.z - p.z) * dz) / (Math.max(.01, distance) * toGate);
    correcting = alignment < (correcting ? .68 : .38);
    if (input.move.x || input.move.y) {
      idle = 0;
      if (Math.hypot(d.x - start.x, d.z - start.z) > .7) lesson.moved = true;
    } else idle += dt;
    if (lesson.moved && lesson.step === 'approach' && distance <= approachDistance + 1) lesson.step = 'bark';
    // A player who drove the sheep all the way to the gate can finish silently.
    if (lesson.barked || (lesson.moved && pen.inGateTraffic(p))) lesson.step = 'herd';

    const approach = lesson.step === 'approach';
    const herd = lesson.step === 'herd';
    function guideToStance(hint, key = 'move') {
      const gap = herd ? followDistance : approachDistance;
      const [x, z] = keepSpawnInsideStoneWall([p.x + gap * dx / toGate, p.z + gap * dz / toGate], fieldBounds, 1.5);
      // A wall may leave no standing room on the far side of the sheep.
      if ((x - p.x) * dx + (z - p.z) * dz < 2.6 * toGate) {
        return show('小羊贴墙了，绕到侧面沿墙慢慢赶。', 'move', null);
      }
      show(hint, key, { x, z, kind: approach ? 'approach' : 'behind' });
    }

    feedbackLeft -= dt;
    if (feedbackLeft > 0) {
      return show(feedback, lesson.barked ? '' : distance > reach ? 'move' : 'bark', herd ? gateTarget : null);
    }
    if (correcting && (lesson.moved || herd)) {
      return guideToStance('绕到金色爪印处，让小羊面对圈门。');
    }
    if (approach || distance > reach) {
      const yaw = context.dogCamera?.yaw ?? 0;
      const facing = ((d.x - p.x) * Math.sin(yaw) + (d.z - p.z) * Math.cos(yaw)) / distance;
      if (idle > 3 && facing < .55) return guideToStance('用左右方向键转动视角，找到小羊。', '');
      return guideToStance(idle > 6 && facing > .93 ? '按住 W 向前走，靠近小羊。' : '用 WASD 移动，走到金色爪印处。');
    }
    if (!herd) {
      return show(dog.barkCharge > .1 ? '继续按住 E，蓄满后会自动大叫。' : '停下脚步，按住 E 叫一声。', 'bark', null);
    }
    if (distance < 2.6) return show('离得太近了，后退几步给它留点空间。', 'move', null);
    if (idle > 5 && distance > followDistance + 2) {
      return guideToStance('跟上小羊，走近它就会继续往前。');
    }
    show('跟在小羊身后，把它赶进金色标记的圈门。', 'move', gateTarget);
  }

  reset();
  return lesson;
}
