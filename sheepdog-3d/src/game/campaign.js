const pen = (x, z, width = 4.6) => ({ pos: [x, 0, z], width, rotation: 180 });
// Spread sizes throughout the rows. The first 10/15/20/25 entries maintain
// the intended proportions, including identical counts in the two colour teams.
const flockSizes = [
  'medium', 'large', 'small', 'lamb', 'medium', 'medium', 'large', 'small', 'medium', 'medium',
  'lamb', 'large', 'small', 'medium', 'medium',
  'large', 'medium', 'lamb', 'medium', 'small',
  'medium', 'large', 'medium', 'small', 'medium'
];
const flockSizeProfile = { sheepSizeProfile: 'campaign', sizeVariation: .15 };
const flock = (x, z, count, personalities, team) => Array.from({ length: count }, (_, i) => ({
  pos: [x + (i % 3 - 1) * 2.35, z + Math.floor(i / 3) * 2.35],
  personality: personalities[i % personalities.length],
  sizeClass: flockSizes[i],
  ...(team ? { team } : {})
}));

// All three solo lessons use the same pressure, bark and pen rules. Each
// half of the turning exercise has its own checkpoint and retry position.
function lesson(title, kind, gateX = 0) {
  return {
    title, seed: 123, party: true, timeLimit: null,
    tutorial: { kind, approachDistance: 10, stanceRadius: 1.5, followDistance: 5, grazingRadius: .5 },
    sheepScale: 1.75, backdrop: 'hay-farm',
    sheep: [{ pos: [0, 5], sizeClass: 'medium', personality: 'normal' }],
    dogStart: [0, 20], pen: pen(gateX, -6, 8),
    props: (gateX ? [[-24, -17], [24, -17], [0, -21], [24, 9], [-24, 9]]
      : [[-16, -17], [-19, -15], [14, -20], [21, 4], [-25, 12]]).map(pos => ({ type: 'tree', pos }))
  };
}

export const LESSONS = {
  'tutorial-01': lesson('初识牧场', 'intro'),
  'tutorial-02': lesson('换个方向', 'turn', 12),
  'tutorial-02-mirror': lesson('换个方向', 'mirror', -12),
  'tutorial-03': lesson('恰到好处', 'distance')
};

export const CAMPAIGN = {
  'party-meadow': {
    title: '绿色牧场', objective: '送 15 只羊归圈', seed: 631, party: true, ...flockSizeProfile,
    sheep: flock(0, -1, 15, ['normal']), pen: { ...pen(2, -10.5), rotation: 168 },
    dogStart: [0, 17], props: [], backdrop: 'meadow-farm',
    // Worn ground at the mouth widens into the pen. The second track
    // skirts the west fence and leads to the closed farm gate.
    bareGround: [
      { points: [[1.3, -7.3], [1.9, -10.3], [2.6, -13.6]], radius: 1.45 },
      { points: [[0.4, -5.4], [1, -7.4], [2.8, -11.8], [4.9, -15.8]], radius: 0.71 },
      { points: [[2.3, -12.4], [0.3, -15.7], [0.5, -17.4]], radius: 0.86 },
      { points: [[0.6, -6.7], [-1.9, -6.5], [-4.8, -7.7], [-7, -10.4], [-8.5, -14.3],
        [-8.1, -19.3], [-8.8, -24.2], [-9, -28.29]], radius: 0.78 }
    ].map(stroke => ({ ...stroke, worn: true }))
  },
  'party-narrow': {
    title: '狭窄入口', objective: '依次通过窄门', seed: 738, party: true, ...flockSizeProfile,
    sheep: flock(0, -2, 15, ['normal', 'normal', 'timid']), pen: pen(0, -11, 2.2), dogStart: [0, 17], props: []
  },
  'party-colors': {
    title: '分羊行动', objective: '红羊进红圈，蓝羊进蓝圈', seed: 864, party: true, ...flockSizeProfile,
    sheep: [...flock(-14, 0, 10, ['normal'], 'red'), ...flock(14, 0, 10, ['normal'], 'blue')],
    pen: pen(-16, -11),
    pens: [{ ...pen(-16, -11), team: 'red' }, { ...pen(16, -11), team: 'blue' }],
    dogStart: [0, 19], props: []
  },
  'party-bridge': {
    title: '过河', objective: '过桥，送羊归圈', seed: 813, party: true, ...flockSizeProfile,
    sheep: flock(0, 5, 20, ['normal', 'foodie', 'normal']), pen: pen(0, -12), dogStart: [0, 24],
    river: { z: 0, width: 5, bridgeX: 0, bridgeWidth: 4.4 }, food: [[-2, 5], [2, 5]], props: []
  },
  'party-food': {
    title: '贪吃的羊', objective: '留意贪吃掉队的羊', seed: 936, party: true, ...flockSizeProfile,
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
