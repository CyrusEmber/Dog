const LEVELS = {
  default: {
    sheep: [
      { pos: [10, 10], personality: 'normal' },
      { pos: [12, 10], personality: 'normal' },
      { pos: [14, 10], personality: 'normal' },
      { pos: [10, 15], personality: 'normal' },
      { pos: [12, 15], personality: 'normal' },
      { pos: [14, 15], personality: 'normal' },
      { pos: [20, 10], personality: 'normal' },
      { pos: [22, 10], personality: 'normal' },
      { pos: [20, 15], personality: 'normal' },
      { pos: [22, 15], personality: 'normal' },
      { pos: [30, 10], personality: 'normal' },
      { pos: [30, 15], personality: 'normal' }
    ],
    pen: { pos: [40, 0, -20], width: 3.0, rotation: 90 },
    dogStart: [0, 0]
  },

  test: {
    sheep: [
      { pos: [5, 5], personality: 'normal' },
      { pos: [8, 5], personality: 'normal' },
      { pos: [5, 8], personality: 'normal' },
      { pos: [15, 10], personality: 'normal' },
      { pos: [18, 12], personality: 'normal' },
      { pos: [25, 8], personality: 'normal' },
      { pos: [28, 10], personality: 'normal' },
      { pos: [30, 15], personality: 'normal' },
      { pos: [32, 15], personality: 'normal' },
      { pos: [10, 20], personality: 'normal' },
      { pos: [15, 22], personality: 'normal' },
      { pos: [20, 20], personality: 'normal' }
    ],
    pen: { pos: [35, 0, -25], width: 3.5, rotation: 45 },
    dogStart: [-5, -5]
  }
};

export function loadLevel(levelName = 'default') {
  const level = LEVELS[levelName];
  if (!level) {
    console.warn(`Level "${levelName}" not found, fallback to default`);
    return loadLevel('default');
  }

  return {
    sheep:     level.sheep     || [],
    pen:       level.pen       || { pos: [40, 0, -20], width: 3.0, rotation: 90 },
    dogStart:  level.dogStart  || [0, 0],
    obstacles: level.obstacles || []
  };
}

export function getLevel(name) {
  return LEVELS[name] || null;
}

export function getLevelNames() {
  return Object.keys(LEVELS);
}

export function saveLevel(name, data) {
  LEVELS[name] = data;
  console.log(`Level "${name}" saved:`, data);
}

export function exportLevel(name) {
  const level = LEVELS[name];
  if (!level) return null;
  return JSON.stringify(level, null, 2);
}

export function importLevel(name, json) {
  try {
    const data = JSON.parse(json);
    LEVELS[name] = data;
    return true;
  } catch (err) {
    console.error('Import failed:', err);
    return false;
  }
}
