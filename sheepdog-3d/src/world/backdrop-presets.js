// Anchors run from 0 to 1 along a field edge. Offsets and heights are in metres.
// Keep these data-only so the editor can list themes without loading the models.
export const BACKDROP_PRESETS = {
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
