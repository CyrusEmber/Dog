import { BARK_CHARGE_TIME, BARK_MAX_STAGE, barkProfile, barkStageForHold } from '../entities/bark.js';
import { sheepYieldDistance } from '../entities/sheep-personalities.js';

const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const farLimit = barkProfile(BARK_MAX_STAGE - 1).range;
const fullRange = barkProfile(BARK_MAX_STAGE).range;

// The same stage may be completed with different skills. Only count a
// placement or a bark when it produces useful motion in the actual flock.
export function createPractice(context, config, lesson, { firstSpot, gateTarget, stance }) {
  const { dog, events } = context;
  const sheep = context.sheep.list[0];
  const mirror = lesson.kind === 'mirror';
  const distanceLesson = lesson.kind === 'distance';
  const side = Math.sign(gateTarget.x - sheep.position.x);
  const startX = dog.position.x;
  const pressure = sheepYieldDistance(sheep.personality);
  let stalled, help, bestGap, bestGate, previousGate, previousX, sideTravel, quietTravel;
  let approach, driving, feedback, feedbackLeft, sinceBark, farShot, sounded, lastRange, wrongSide;

  function reset() {
    lesson.farBark = lesson.gentle = lesson.turned = lesson.barked = false;
    lesson.assisted = lesson.canRetry = lesson.watching = false;
    lesson.range = lastRange = 0;
    lesson.rangeOrigin = null;
    lesson.rangeHit = false;
    help = 0;
    approach = driving = sounded = false;
    farShot = null;
    sinceBark = Infinity;
    feedbackLeft = stalled = sideTravel = quietTravel = wrongSide = 0;
    previousX = sheep.position.x;
    bestGate = previousGate = gap(sheep.position, gateTarget);
    bestGap = gap(dog.position, firstSpot ?? sheep.position);
    lesson.target = null;
  }

  function respond(text, seconds) {
    feedback = text;
    feedbackLeft = seconds;
    stalled = 0;
  }

  events.on('sheep:heard-bark', ({ id, dogId, stage }) => {
    if (id !== sheep.id || dogId !== dog.id) return;
    const first = !lesson.barked;
    lesson.barked = true;
    if (!distanceLesson) return;
    const distance = dog.position.distanceTo(sheep.position);
    if (stage === BARK_MAX_STAGE && distance > farLimit && !lesson.farBark) {
      farShot = { start: gap(sheep.position, gateTarget), left: 1.5 };
    }
    if (first) respond('它听见了！看它往哪边跑。', 1.5);
    else if (distance <= pressure + 1) respond('它已经在动了，松开 E，跟在它身后。', 2.5);
  });

  events.on('dog:bark', ({ dogId, pos, stage }) => {
    if (dogId !== dog.id || !distanceLesson) return;
    sinceBark = 0;
    lastRange = barkProfile(stage).range;
    sounded = true;
    const distance = pos.distanceTo(sheep.position);
    lesson.rangeOrigin = pos;
    lesson.rangeHit = distance <= lastRange;
    if (distance > lastRange && !driving) {
      respond(distance > fullRange ? '太远了，靠近一些再叫。'
        : '这声只传了 ' + lastRange + ' 米。按住 E，直到大叫。', 2.5);
    }
  });

  function show(step, label, hint, key, target) {
    lesson.step = step;
    lesson.label = label;
    lesson.hint = hint;
    lesson.key = key;
    lesson.target = target;
  }

  function update(dt, driven) {
    const p = sheep.position, d = dog.position;
    const distance = d.distanceTo(p);
    const toGate = gap(p, gateTarget);
    const gain = previousGate - toGate;
    const lateral = (p.x - previousX) * side;
    previousGate = toGate;
    previousX = p.x;
    const alignment = ((d.x - p.x) * (p.x - gateTarget.x) + (d.z - p.z) * (p.z - gateTarget.z)) /
      Math.max(.01, toGate * distance);
    const placed = firstSpot && gap(d, firstSpot) <= config.stanceRadius;
    const charging = dog.barkCharge > 0;
    const wasDriving = driving;
    driving ||= driven || lesson.barked;
    const wasApproach = approach;
    approach = placed || (alignment > .92 && distance < config.approachDistance + 1);
    lesson.watching = !driving && placed;
    sinceBark += dt;

    if (distanceLesson) {
      if (charging) lesson.rangeOrigin = null;
      lesson.range = charging ? barkProfile(barkStageForHold(dog.barkCharge * BARK_CHARGE_TIME)).range
        : sinceBark <= 1.5 ? lastRange : 0;
      if (farShot !== null) {
        farShot.left -= dt;
        if (farShot.left < 0) farShot = null;
        else if (farShot.start - toGate >= .7) {
          lesson.farBark = true;
          farShot = null;
        }
      }
      // A shout alone, passive gate guidance or a grazing step cannot earn this.
      const forward = (dog.velocity.x * (p.x - d.x) + dog.velocity.z * (p.z - d.z)) / Math.max(.01, distance);
      if (distance <= pressure && sheep.state === 'yield' && alignment > .65 &&
          sinceBark > 1.5 && !charging && !sheep.behavior.barkPush) {
        quietTravel = Math.max(0, quietTravel + Math.min(gain, forward * dt));
        if (quietTravel >= 1.2) lesson.gentle = true;
      } else quietTravel = 0;
    } else {
      // Steering near a gate can move a sheep sideways by itself. Require
      // the dog to have left the starting line and be on the pushing flank.
      if (driven && alignment > .70 && (p.x - d.x) * side > 1.5 && Math.abs(d.x - startX) > 1.5) {
        sideTravel = Math.max(0, sideTravel + Math.min(lateral, gain));
        if (sideTravel >= .8) lesson.turned = true;
      } else sideTravel = 0;
    }

    if (driving !== wasDriving || (!driving && approach && !wasApproach)) {
      stalled = help = 0;
      bestGap = distance;
      if (!lesson.barked) feedbackLeft = 0;
    }
    if (charging && !driving) feedbackLeft = 0;
    const observing = feedbackLeft > 0;
    feedbackLeft = Math.max(0, feedbackLeft - dt);
    // Count progress, not keystrokes. Walking in circles shouldn't suppress help.
    const remaining = !approach && !driving && firstSpot ? gap(d, firstSpot) : distance;
    if (remaining < bestGap - .7 || (driving && toGate < bestGate - .6)) {
      bestGap = Math.min(bestGap, remaining);
      if (driving && toGate < bestGate - .6) {
        bestGate = toGate;
        help = 0;
      }
      stalled = 0;
    } else if (!charging && !observing) stalled += dt;
    // Do not remove the paw print the moment the player starts walking to it.
    help = Math.max(help, stalled);
    lesson.canRetry = stalled >= 20;
    wrongSide = driving && alignment < .4 && toGate > 1 ? wrongSide + dt : 0;
    lesson.direction = !distanceLesson && (!mirror || help >= 10);
    if (mirror && !lesson.turned && lesson.direction) lesson.assisted = true;

    if (distanceLesson && observing) {
      return show(driving ? 'herd' : 'bark', driving ? '观察反应' : '声音够远吗', feedback,
        driving ? '' : 'bark', driving ? gateTarget : null);
    }
    if (distanceLesson && !driving) {
      if (distance > fullRange) return show('approach', '靠近小羊', '大叫最远能传 ' + fullRange + ' 米。先往前走几步。', 'move', firstSpot);
      if (charging) return show('bark', '蓄力吠叫', '继续按住 E，看看声圈能不能碰到羊。', 'bark', null);
      if (!sounded && stalled < 5) return show('approach', '试试轻叫', '站在这里轻点 E，看看声音能传多远。', 'bark', null);
      return show('bark', '蓄力吠叫', '按住 E 蓄满，让声圈碰到小羊。', 'bark', null);
    }
    if (!driving && !approach) {
      if (!mirror) return show('approach', '示范 · 绕到侧面',
        stalled < 5 ? '门在右边。绕到羊的左后方，踩住金圈。' : '走向左侧爪印，让羊站在你和圈门之间。', 'move', firstSpot);
      if (help < 5) return show('approach', '独立练习', '这次圈门换边了。试着把羊送进左边的门。', 'move', gateTarget);
      if (help < 10) return show('approach', '观察站位', '想让羊往左走，应该从哪边靠近？', 'move', gateTarget);
      if (help < 15) return show('approach', '观察方向', '看地上的箭头，绕到箭尾的方向。', 'move', gateTarget);
      return show('approach', '调整站位', '绕到右后方的金圈，朝圈门慢慢推。', 'move', firstSpot);
    }
    if (!driving && placed) {
      return show('steer', '带它转向', '站位对了！从这里朝小羊走，跟着它转向。', 'move', gateTarget);
    }

    if (mirror && !lesson.turned && help < 10) {
      return show('steer', '独立练习', help >= 5 ? '看一看羊的去向，想想该从哪边靠近。'
        : '试着改变羊的方向，把它送进左边的门。', 'move', gateTarget);
    }
    const needsSpot = help >= 15 || (wrongSide >= 1 && !mirror) || (help >= 5 && !mirror && distance > pressure);
    if (needsSpot && (distance > pressure || alignment < .65)) {
      const spot = driving ? stance(p, config.followDistance, 'behind') : firstSpot;
      if (!spot) return show('herd', '调整站位', '小羊贴墙了，从侧面沿墙慢慢赶。', 'move', null);
      const last = lesson.target;
      const keep = last?.kind === spot.kind && gap(last, spot) < config.stanceRadius;
      return show('herd', '调整站位', '绕向金色爪印，再从羊身后靠近。', 'move', keep ? last : spot);
    }
    if (wrongSide >= 1) return show('herd', '调整方向', '绕到羊身后，让羊站在你和圈门之间。', 'move', gateTarget);
    if (distance < 2.6) return show('herd', '留出空间', '靠得太近了，后退两步让它转身。', 'move', gateTarget);
    if (distanceLesson) {
      return show('herd', '轻轻跟进', lesson.gentle ? '保持节奏，送它进圈。'
        : '先别叫。跟在羊身后，靠近就能让它向前走。', 'move', gateTarget);
    }
    if (!lesson.turned && !mirror) {
      return show('steer', '带它转向', '从羊的左后方往右前方走，带它转向。', 'move', gateTarget);
    }
    return show('herd', mirror ? '独立练习' : '送羊入圈', stalled >= 5
      ? '让羊站在你和门之间，从后面跟上。' : '跟着小羊的脚步，把它送进圈门。', 'move', gateTarget);
  }

  return { reset, update };
}
