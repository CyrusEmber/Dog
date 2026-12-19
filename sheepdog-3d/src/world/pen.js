import { Vector3 } from 'three';
import { clamp, lerp } from '../core/math.js';
import { createLevelPenLayouts, createPenLayout, createStoneWallLayout,
  RAIL_THICKNESS, WING_DEPTH, WING_FLARE } from './enclosure-layout.js';
import { renderPen } from './enclosure-visuals.js';
import { sheepYieldDistance } from '../entities/sheep-personalities.js';
import { GATE_POST_WIDTH } from './sheep-size.js';

const GATE_CLEARANCE = 0.00001;

export function createPen(context, config = {}) {
  const bounds = context.terrain?.bounds;
  const layout = createPenLayout(config, bounds, context.sheep?.list.length);
  return buildPen(context, layout, config.team);
}

function buildPen(context, layout, team) {
  const bounds = context.terrain?.bounds;
  const stone = createStoneWallLayout(bounds);
  const gatePosts = layout.posts.filter(post => post.gate).map(({ x, z }) =>
    ({ x1: x, x2: x, z1: z, z2: z, thickness: GATE_POST_WIDTH }));
  const barriers = [...layout.segments, ...gatePosts, ...stone.segments];
  const gap = layout.width / 2;
  const { spacing } = layout;
  const singleFile = layout.width < 3 * spacing;
  if (context.scene && context.terrain) renderPen(context, layout, team);
  const [insideX, insideZ] = layout.toWorld(0, 1);

  function cutAtGate(from, to) {
    const [x1, z1] = layout.toLocal(from.x, from.z);
    const [x2, z2] = layout.toLocal(to.x, to.z);
    if ((z1 < 0) === (z2 < 0)) return null;
    const fraction = -z1 / (z2 - z1);
    return { x: lerp(x1, x2, fraction), entering: z1 < 0, fraction, depth: z2 - z1 };
  }

  function inGateApproach(x, z) {
    return z >= -16 && z < 0 && Math.abs(x) <= layout.halfWidth + 0.5;
  }

  function reachedGate(x, z) {
    const [side, depth] = layout.toLocal(x, z);
    return Math.abs(side) <= gap + GATE_CLEARANCE && Math.abs(depth) <= 2 * GATE_CLEARANCE;
  }

  return {
    team,
    layout,
    barriers,
    position: new Vector3(...layout.position),
    forward: [insideX - layout.position[0], insideZ - layout.position[2]],

    blocksRoaming(from, to) {
      const crossing = cutAtGate(from, to);
      return crossing !== null && Math.abs(crossing.x) <= gap + 0.6;
    },

    hasCrossed(to, from) {
      const crossing = cutAtGate(from, to);
      return crossing?.entering === true && Math.abs(crossing.x) < gap;
    },

    wrongEntry(sheep, from, to) {
      if (!team || team === sheep.team) return null;
      const crossing = cutAtGate(from, to);
      if (!crossing?.entering || Math.abs(crossing.x) >= gap) return null;
      const fraction = Math.max(0, crossing.fraction - GATE_CLEARANCE / crossing.depth);
      return { fraction, reachedGate };
    },

    routeInside(current, index) {
      const [x] = layout.toLocal(current.x, current.z);
      const lane = clamp(x, -gap * 0.65, gap * 0.65);
      return [layout.toWorld(lane, 3.15), layout.parking(index)];
    },

    inGateTraffic(position) {
      const [x, z] = layout.toLocal(position.x, position.z);
      return z > -8 && z < 3.5 && Math.abs(x) < gap + 2.7;
    },

    inGateApproach(position) {
      return inGateApproach(...layout.toLocal(position.x, position.z));
    },

    gatePressure(flock, dogs) {
      const pressed = new Set();
      const pushers = (Array.isArray(dogs) ? dogs : [dogs]).filter(Boolean).map(dog =>
        ({ dog, dogZ: layout.toLocal(dog.position.x, dog.position.z)[1] }));
      const order = [];
      for (const sheep of flock) {
        if (sheep.state === 'penned') continue;
        const [x, z] = layout.toLocal(sheep.position.x, sheep.position.z);
        if (z <= -8 || z >= 0 || Math.abs(x) >= gap + 2.7) continue;
        order.push({ sheep, x, z });
        const holding = sheep.state === 'yield' && !sheep.behavior?.barkPush;
        const distance = sheepYieldDistance(sheep.personality, holding);
        if (pushers.some(({ dog, dogZ }) => dog.ridingSheep !== sheep && dogZ < z - 0.5 &&
            (sheep.position.distanceTo(dog.position) <= distance || sheep.state === 'flee'))) {
          pressed.add(sheep);
        }
      }
      order.sort((a, b) => a.z - b.z);
      for (const [index, entry] of order.entries()) {
        if (!pressed.has(entry.sheep)) continue;
        for (let j = index + 1; j < order.length; j++) {
          const next = order[j];
          if (next.z - entry.z > 2.2 * spacing) break;
          if (Math.abs(next.x - entry.x) < 1.25 * spacing) pressed.add(next.sheep);
        }
      }
      const waiting = new Set();
      if (singleFile) {
        // Only queue inside the fixed 3.4 m wings. Outside, a sheep beside
        // a wing can be ahead of the centre lane but still need to move back.
        const throat = order.filter(entry => entry.z > -WING_DEPTH - 0.1 && Math.abs(entry.x) < gap + 1.2);
        if (throat.some(({ sheep }) => pressed.has(sheep))) {
          const leader = throat.pop().sheep;
          pressed.add(leader);
          for (const { sheep } of throat) {
            if (pressed.has(sheep)) waiting.add(sheep);
          }
        }
      }
      return { pressed, waiting };
    },

    guideDriven(position, velocity, body) {
      const [x, z] = layout.toLocal(position.x, position.z);
      if (!inGateApproach(x, z)) return;
      const [, forward] = layout.toLocal(position.x + velocity.x, position.z + velocity.z);
      if (forward - z <= 0.30) return;
      const lateral = Math.abs(x);
      const speed = Math.hypot(velocity.x, velocity.z);
      if (z > -1.8 * spacing && lateral < gap) {
        const clearance = spacing > 1 ? body.side + GATE_POST_WIDTH / 2 : 0.78;
        const clear = Math.max(0, gap - clearance);
        const sideSpeed = clamp(-x * 4, -speed, speed);
        const forwardSpeed = lateral > clear ? speed * 0.58 : speed;
        const [vx, vz] = layout.toWorld(x + sideSpeed, z + forwardSpeed);
        velocity.set(vx - position.x, velocity.y, vz - position.z);
        return layout.yaw;
      }
      // 窄门入口先绕过翼栏末端，再沿漏斗朝前走。
      const alignAtWingTip = singleFile && z > -6.2 && z < -WING_DEPTH && lateral > gap + 0.7;
      if (alignAtWingTip && spacing > 1 && lateral > gap + WING_FLARE &&
          z > -WING_DEPTH - body.front - RAIL_THICKNESS / 2) {
        // The inside turn would push a broad torso into the rail end.
        velocity.set(-this.forward[0] * speed, 0, -this.forward[1] * speed);
        return;
      }
      const outsideWing = !alignAtWingTip && z > -4.5 && lateral > gap + Math.max(0, -z) * 0.48 - 0.25;
      const alignOutside = alignAtWingTip || (z > -6.2 && lateral > gap + 1.25);
      // Narrow gates already back up at the wing tip above. At wide gates,
      // keep the shoulder clear of the end post while turning inward.
      if (!singleFile && spacing > 1 && z < -WING_DEPTH && !outsideWing &&
          lateral > gap + WING_FLARE - body.front - RAIL_THICKNESS &&
          z > -WING_DEPTH - body.front - RAIL_THICKNESS) {
        const [tx, tz] = layout.toWorld(x - Math.sign(x), -WING_DEPTH - body.front - RAIL_THICKNESS - .12);
        velocity.set(tx - position.x, 0, tz - position.z).setLength(speed);
        return;
      }
      // Keep the whole turning arc clear of the end post, even for broad
      // shoulders. Turning into the lane starts only after clearing the tip.
      const turnRoom = Math.max(.9, body.front + RAIL_THICKNESS / 2 + .3);
      const [tx, tz] = outsideWing
        ? layout.toWorld(Math.sign(x) * (gap + WING_FLARE + turnRoom), -5.2)
        : alignOutside ? layout.toWorld(0, -5.3) : layout.toWorld(0, 1.7);
      const dx = tx - position.x;
      const dz = tz - position.z;
      const reach = Math.hypot(dx, dz);
      if (reach < 0.001) return;
      const weight = outsideWing || alignOutside ? 0.88 : lerp(0.40, 0.80, 1 + z / 16);
      const vx = lerp(velocity.x, dx * speed / reach, weight);
      const vz = lerp(velocity.z, dz * speed / reach, weight);
      const length = Math.hypot(vx, vz);
      velocity.set(vx * speed / length, velocity.y, vz * speed / length);
    }
  };
}

export function createPens(context, level) {
  const layouts = createLevelPenLayouts(level, context.terrain?.bounds);
  const pens = layouts.map(layout => buildPen(context, layout, layout.team));
  const first = pens[0];
  if (pens.length === 1) return first;
  return {
    ...first,
    layouts,
    barriers: [...first.barriers, ...pens.slice(1).flatMap(pen => pen.barriers.filter(barrier => barrier.kind !== 'stone'))],
    forSheep: sheep => pens.find(pen => pen.team === sheep.team) ?? first,
    crossed: (to, from) => pens.find(pen => pen.hasCrossed(to, from)),
    wrongEntry(sheep, from, to) {
      let closest = null;
      for (const pen of pens) {
        const entry = pen.wrongEntry(sheep, from, to);
        if (entry && (!closest || entry.fraction < closest.fraction)) closest = entry;
      }
      return closest;
    },
    blocksRoaming: (from, to) => pens.some(pen => pen.blocksRoaming(from, to)),
    gatePressure(flock, dogs) {
      const pressed = new Set();
      const waiting = new Set();
      for (const pen of pens) {
        const state = pen.gatePressure(flock.filter(sheep => sheep.team === pen.team), dogs);
        for (const sheep of state.pressed) pressed.add(sheep);
        for (const sheep of state.waiting) waiting.add(sheep);
      }
      return { pressed, waiting };
    }
  };
}
