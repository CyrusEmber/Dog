export const DAYLIGHT = { dawn: 0.25, morning: 0.35, noon: 0.5, afternoon: 0.65, dusk: 0.75, night: 0.95 };

export function parseParams(search = location.search) {
  const url = new URLSearchParams(search);
  return {
    seed:    parseInt(url.get('seed'))        || Date.now(),
    debug:   url.has('debug'),
    test:    url.has('test'),
    weather: url.get('weather')               || 'clear',
    time:    url.get('time')                  || 'noon',
    level:   url.get('level')                 || 'default',
    fov:     parseFloat(url.get('fov'))       || 75,
    q:       url.get('q')                     || undefined,
    post:    url.get('post')                  || undefined,
    dt:      url.has('dt') ? parseFloat(url.get('dt')) : undefined
  };
}
