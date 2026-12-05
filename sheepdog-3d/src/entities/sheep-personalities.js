export const SHEEP_PERSONALITY_LABELS = Object.freeze({
  normal: '普通',
  timid: '胆小',
  foodie: '贪吃',
  mischievous: '调皮',
  leader: '领头'
});

export function normalizeSheepPersonality(value) {
  return typeof value === 'string' && Object.hasOwn(SHEEP_PERSONALITY_LABELS, value)
    ? value
    : 'normal';
}
