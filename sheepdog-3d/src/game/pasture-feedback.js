// Observe the rendered sheep once per frame. Guests see the interpolated
// animals, so they need neither gameplay events from the host nor a second score.
export const ENTRY_WINDOW = .48;

// Local co-op shares a camera. Online teammates are not listeners.
export function localDistance(context, pos) {
  const first = context.dog.position;
  const d = Math.hypot(pos.x - first.x, pos.z - first.z);
  const second = context.gamepad && context.dogs[1].position;
  return second ? Math.min(d, Math.hypot(pos.x - second.x, pos.z - second.z)) : d;
}

export function createPastureFeedback(context) {
  const { sheep, events, pen, flow } = context;
  const previous = new Map();
  const streaks = new Map();
  let elapsed = 0;
  let entered = 0;

  events.on('game:reset', () => {
    previous.clear();
    streaks.clear();
    elapsed = 0;
    entered = 0;
  });

  function entry(animal) {
    const gate = pen.forSheep?.(animal) ?? pen;
    const last = streaks.get(gate);
    const count = last && elapsed - last.at < ENTRY_WINDOW ? last.count + 1 : 1;
    streaks.set(gate, { count, at: elapsed });
    const pos = gate.position.clone();
    pos.y = context.terrain.getHeightAt(pos.x, pos.z);
    events.emit('pasture:entry', { id: animal.id, pos, count, final: entered === sheep.list.length });
  }

  return {
    update(dt) {
      const playing = flow.state === 'playing';
      if (!playing && !context.celebrating) return;
      const paused = context.settings?.panel.open;
      if (!paused) elapsed += dt;
      let alert, fright;
      for (const animal of sheep.list) {
        const { id, state, behavior, position } = animal;
        const cue = state === 'penned' ? 'entry' : state === 'flee' || animal.barkJump > 0 ? 'fright'
          : state === 'alert' || behavior.vigilance > .1 || state === 'yield' ? 'alert' : 'calm';
        const old = previous.get(id);
        if (cue === old) continue;
        previous.set(id, cue);
        if (cue === 'entry') {
          entered++;
          if (!paused) entry(animal);
          continue;
        }
        if (paused || !playing || cue === 'calm' || (cue === 'alert' && old === 'fright')) continue;
        // If an entire group reacts at once, favour the nearest face.
        const distance = localDistance(context, position);
        if (cue === 'fright' && distance < (fright?.distance ?? 22)) fright = { id, pos: position, distance };
        if (cue === 'alert' && distance < (alert?.distance ?? 15)) alert = { id, pos: position, distance };
      }
      if (fright) events.emit('pasture:fright', fright);
      else if (alert) events.emit('pasture:alert', alert);
    }
  };
}
