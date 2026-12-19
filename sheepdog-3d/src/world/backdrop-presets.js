// Anchors run from 0 to 1 along a field edge. Offsets and heights are in metres.
// Keep these data-only so the editor can list themes without loading the models.
export const BACKDROP_PRESETS = {
  'meadow-farm': {
    label: '山谷农庄',
    fieldPitch: 24, overviewPitch: 26,
    barn: { edge: 'north', at: 0.375, offset: 33.5, yaw: 0.32 },
    cottage: { edge: 'north', at: 0.657, offset: 23, yaw: -0.35 },
    farmGateX: -9,
    soilColor: 0xa07a4e,
    roundRidges: true,
    shelfHeight: 1.85,
    ridges: [
      { distance: 68, height: 13, relief: 7, color: 0x97ae60 },
      { distance: 121, height: 25, relief: 13, color: 0x76998a },
      { distance: 228, height: 49, relief: 18, color: 0x95a9b2 }
    ],
    groves: {
      north: [0.01, 0.09, 0.19, 0.53, 0.8, 0.91, 0.98],
      east: [0.03, 0.14, 0.23, 0.51, 0.62, 0.81, 0.96],
      south: [0.08, 0.16, 0.37, 0.44, 0.64, 0.81, 0.97],
      west: [0.06, 0.24, 0.36, 0.61, 0.7, 0.86, 0.98]
    }
  },
  'hay-farm': {
    label: '初夏牧场',
    overviewPitch: 29,
    barn: { edge: 'north', at: 0.32, offset: 35, yaw: -0.08 },
    shelfHeight: 1.6,
    ridges: [
      { distance: 72, height: 12, relief: 7, color: 0x819e59 },
      { distance: 158, height: 29, relief: 12, color: 0x72988b }
    ],
    // Leave gaps along the walls, especially behind the pen.
    groves: {
      north: [0.05, 0.14, 0.73, 0.81, 0.96],
      east: [0.17, 0.47, 0.74],
      south: [0.08, 0.24, 0.42, 0.81, 0.9],
      west: [0.08, 0.3, 0.67, 0.79]
    }
  }
};

export function getBackdropPreset(id) {
  return typeof id === 'string' && Object.hasOwn(BACKDROP_PRESETS, id) ? BACKDROP_PRESETS[id] : undefined;
}

// A level terrace outside the wall supports the decorations, even on small maps.
export const SHELF_START = 8;
export const SHELF_END = 50;
