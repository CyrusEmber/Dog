const pen = (x, z, width = 4.6) => ({ pos: [x, 0, z], width, rotation: 180 });
const flock = (x, z, count, personalities, team) => Array.from({ length: count }, (_, i) => ({
  pos: [x + (i % 3 - 1) * 2.35, z + Math.floor(i / 3) * 2.35],
  personality: personalities[i % personalities.length],
  ...(team ? { team } : {})
}));

// Solo lessons lead into the existing five challenges. They use the same
// pressure and bark rules, without a party countdown or scoring overlay.
export const LESSONS = {
  'tutorial-01': {
    title: '初识牧场', seed: 123, party: true, timeLimit: null,
    tutorial: { approachDistance: 10, stanceRadius: 1.5, followDistance: 5, grazingRadius: .5 },
    sheepScale: 1.75, backdrop: 'hay-farm',
    sheep: [{ pos: [0, 5], sizeClass: 'medium', personality: 'normal' }],
    dogStart: [0, 20], pen: pen(0, -6, 8),
    props: [[-16, -17], [-19, -15], [14, -20], [21, 4], [-25, 12]]
      .map(pos => ({ type: 'tree', pos }))
  }
};

export const CAMPAIGN = {
  'party-meadow': {
    title: '绿色牧场', objective: '用站位和吠叫把 15 只羊送回羊圈', seed: 631, party: true,
    sheep: flock(0, -1, 15, ['normal']), pen: pen(0, -10), dogStart: [0, 17], props: []
  },
  'party-narrow': {
    title: '狭窄入口', objective: '从后方推进，从侧面引导，依次通过窄门', seed: 738, party: true,
    sheep: flock(0, -2, 15, ['normal', 'normal', 'timid']), pen: pen(0, -11, 2.2), dogStart: [0, 17], props: []
  },
  'party-colors': {
    title: '分羊行动', objective: '红羊进红圈，蓝羊进蓝圈', seed: 864, party: true,
    sheep: [...flock(-14, 0, 10, ['normal'], 'red'), ...flock(14, 0, 10, ['normal'], 'blue')],
    pen: pen(-16, -11),
    pens: [{ ...pen(-16, -11), team: 'red' }, { ...pen(16, -11), team: 'blue' }],
    dogStart: [0, 19], props: []
  },
  'party-bridge': {
    title: '过河', objective: '把羊赶过木桥，再送进对岸羊圈', seed: 813, party: true,
    sheep: flock(0, 5, 20, ['normal', 'foodie', 'normal']), pen: pen(0, -12), dogStart: [0, 24],
    river: { z: 0, width: 5, bridgeX: 0, bridgeWidth: 4.4 }, food: [[-2, 5], [2, 5]], props: []
  },
  'party-food': {
    title: '贪吃的羊', objective: '留意食物点和突然脱群的羊，把 25 只羊送进圈', seed: 936, party: true,
    sheep: flock(0, -2, 25, ['normal', 'foodie', 'normal', 'mischievous', 'leader']),
    pen: pen(0, -11, 6), dogStart: [0, 23], food: [[-6, 4], [6, 7], [-5, 14]],
    chaosFood: [[5, -4], [-6, 0]], props: []
  }
};

export const campaignNames = Object.keys(CAMPAIGN);
export const campaignPath = [...Object.keys(LESSONS), ...campaignNames];
export function nextCampaignLevel(name) {
  const index = campaignPath.indexOf(name);
  return index < 0 ? undefined : campaignPath[index + 1];
}
