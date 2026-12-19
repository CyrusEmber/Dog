export const PARTY_PHASES = ['观察羊群', '合作推进', '混乱爆发', '最后救场'];
const STRAY_DISTANCE_SQ = 6 ** 2;
const STRAY_SECONDS = 2;

export function partyPhase(timeLeft) {
  if (timeLeft > 150) return 0;
  if (timeLeft > 80) return 1;
  if (timeLeft > 40) return 2;
  return 3;
}

const awards = [
  ['最佳捣蛋狗', p => p.barks], ['羊群灾难制造者', p => p.startles],
  ['救场英雄', p => Number(p.rescue)], ['意外导航员', p => p.wrong], ['最勤奋的狗', p => p.distance]
];

export function createPartyRound(context, level, trackStrays = true) {
  const { events } = context;
  const stats = new Map();
  const pressures = new Map();
  const isolatedSince = new Map();
  const strays = new Set();
  let lastPhase = 0;
  let seconds = 0;
  let rescuedStray = false;
  let food = level.food ?? [];
  function player(id) {
    if (!stats.has(id)) stats.set(id, {
      id, distance: 0, sprint: 0, barks: 0, startles: 0, penned: 0, collisions: 0, wrong: 0, rescue: false, position: null
    });
    return stats.get(id);
  }
  function latest(id) {
    return [...(pressures.get(id) ?? [])].filter(([, at]) => seconds - at <= 5).sort((a, b) => b[1] - a[1]);
  }
  events.on('game:reset', () => {
    stats.clear();
    pressures.clear();
    isolatedSince.clear();
    strays.clear();
    lastPhase = seconds = 0;
    rescuedStray = false;
    food = level.food ?? [];
  });
  events.on('dog:bark', ({ dogId }) => { if (dogId != null) player(dogId).barks++; });
  events.on('dog:contact', ({ ids }) => { for (const id of ids) player(id).collisions++; });
  events.on('sheep:startled', ({ dogId }) => { if (dogId != null) player(dogId).startles++; });
  events.on('sheep:wrong-pen', ({ id }) => {
    const contributor = latest(id)[0];
    if (contributor) player(contributor[0]).wrong++;
  });
  events.on('sheep:penned', ({ id }) => {
    const contributors = latest(id);
    for (const [dogId] of contributors) player(dogId).penned++;
    if (contributors.length && context.sheep.list.every(sheep => sheep.state === 'penned')) player(contributors[0][0]).rescue = true;
    pressures.delete(id);
    isolatedSince.delete(id);
    if (strays.delete(id)) rescuedStray = true;
  });
  return {
    get food() { return food; },
    get phase() { return partyPhase(context.flow?.timeLeft ?? 180); },
    pressure(sheepId, dogId) {
      if (dogId == null) return;
      if (!pressures.has(sheepId)) pressures.set(sheepId, new Map());
      pressures.get(sheepId).set(dogId, seconds);
    },
    update(dt) {
      seconds += dt;
      const phase = this.phase;
      if (phase !== lastPhase) {
        lastPhase = phase;
        if (phase === 2 && level.chaosFood?.length) {
          food = [...food, ...level.chaosFood];
          events.emit('party:food');
        }
      }
      for (const dog of context.dogs) {
        const result = player(dog.id);
        if (result.position) result.distance += result.position.distanceTo(dog.position);
        else result.position = dog.position.clone();
        result.position.copy(dog.position);
        if (dog.sprinting && dog.speed > 0.1) result.sprint += dt;
      }
      const flock = context.sheep.list;
      if (flock.length < 2 || !trackStrays) return;
      for (const sheep of flock) {
        if (sheep.state === 'penned' || strays.has(sheep.id)) continue;
        const together = flock.some(other => other !== sheep &&
          (other.position.x - sheep.position.x) ** 2 + (other.position.z - sheep.position.z) ** 2 <= STRAY_DISTANCE_SQ);
        if (together) isolatedSince.delete(sheep.id);
        else if (!isolatedSince.has(sheep.id)) isolatedSince.set(sheep.id, seconds);
        else if (seconds - isolatedSince.get(sheep.id) >= STRAY_SECONDS) strays.add(sheep.id);
      }
    },
    results(result, time) {
      const players = [...stats.values()];
      const team = [];
      if (result === 'victory') {
        team.push('完美牧羊');
        if (time < 180 * 0.8) team.push('高效团队');
        if (rescuedStray && !strays.size) team.push('救援专家');
      }
      if (players.reduce((sum, dog) => sum + dog.startles, 0) < 3) team.push('温柔牧羊');
      const awarded = new Set();
      const winners = [];
      const names = players.map(p => context.network?.name(p.id) ?? `${p.id + 1}P`);
      const duplicate = new Set(names).size !== names.length;
      const labels = new Map(players.map(({ id }, i) => [id, duplicate ? `${id + 1}P · ${names[i]}` : names[i]]));
      for (const [title, score] of awards) {
        const candidate = [...players].sort((a, b) => score(b) - score(a) || a.id - b.id)[0];
        if (!candidate || awarded.has(candidate.id) || !(score(candidate) > 0 || title === '最勤奋的狗')) continue;
        winners.push({ title, name: labels.get(candidate.id) });
        awarded.add(candidate.id);
      }
      return { team, awards: winners, players: players.map(({ id, position, ...player }) =>
        ({ ...player, name: labels.get(id) })) };
    }
  };
}
