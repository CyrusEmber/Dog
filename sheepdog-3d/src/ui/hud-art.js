import { collie } from './result-art.js';

const paw = `<path d="M-10 5Q-8 0-3-3Q0-5 3-3Q8 0 10 5C12 12 6 10 0 9C-6 10-12 12-10 5Z"/>
  <ellipse cx="-10" cy="-4" rx="3.1" ry="4.4" transform="rotate(-29 -10 -4)"/>
  <ellipse cx="-3.7" cy="-10" rx="3.1" ry="4.6"/><ellipse cx="3.7" cy="-10" rx="3.1" ry="4.6"/>
  <ellipse cx="10" cy="-4" rx="3.1" ry="4.4" transform="rotate(29 10 -4)"/>`;

// A cream silhouette reads at key-hint size. Give the two actions different
// poses as well as different trails so their outlines still work in motion.
const running = `
  <g class="hud-run-lines" stroke="var(--accent)" stroke-width="3.2" stroke-linecap="round">
    <path d="M8 12H30M3 18H21M5 32H13"/>
  </g>
  <g class="hud-run-dog">
    <path d="M22 24Q13 24 11 18Q12 30 22 29L18 33L8 38Q5 42 12 42L26 36L32 31L41 32L47 37L58 36Q63 35 59 32L50 32L46 28L51 23Q58 25 61 18L61 16L55 15L51 10L42 6L43 15L39 21Q26 17 22 24Z"/>
    <path fill="var(--accent)" d="M39 18L46 25L43 28L36 21L28 19L32 17L27 14Z"/>
    <circle fill="#1c382f" cx="52" cy="16.5" r="1.5"/>
  </g>`;

const jumping = `
  <g class="hud-jump-arc" fill="none" stroke="var(--accent)" stroke-linecap="round" stroke-linejoin="round" stroke-width="3.4">
    <path d="M9 39Q3 20 26 9" stroke-dasharray="2 6"/><path d="M20 7L29 7L26 15"/>
  </g>
  <g class="hud-jump-dog">
    <path d="M25 28Q17 32 15 23Q12 33 21 35L18 42Q16 46 22 45L30 37L37 40L38 43Q44 46 43 40L40 33Q47 29 48 23L58 20Q63 16 57 16L50 17Q58 13 55 7L48 9L43 6L35 5L36 15L32 20Z"/>
    <path fill="var(--accent)" d="M35 15L48 21L45 24L34 19L25 23L27 19L23 18Z"/>
    <circle fill="#1c382f" cx="46" cy="11.5" r="1.6"/>
  </g>`;

function action(id, name, key, art) {
  return `<span id="hud-${id}" class="hud-medal" role="img" aria-label="${key} ${name}">
    <svg viewBox="0 0 64 50" fill="currentColor" aria-hidden="true">${art}</svg>
    <kbd>${key}</kbd>
  </span>`;
}

export const controls = `
  <div id="hud-move">
    ${action('walk', '移动', 'WASD', `
      <g transform="translate(22 31) rotate(-18)"><g class="paw-left">${paw}</g></g>
      <g transform="translate(42 18) rotate(16)"><g class="paw-right" fill="var(--accent)">${paw}</g></g>`)}
    ${action('sprint', '冲刺', 'Shift', running)}
    ${action('jump', '跳跃', '空格', jumping)}
  </div>
  <div id="hud-bark">
    <div id="hud-bark-meter" aria-hidden="true"></div>
    <svg class="hud-portrait" viewBox="0 0 180 166" aria-hidden="true">
      <g transform="translate(90 89)"><g class="portrait-face">${collie}</g></g>
      <g class="voice-rays" stroke-linecap="round" fill="none">
        <path d="M12 75L-5 67M10 94L-10 97M168 75L185 67M170 94L190 97"/>
        <path class="voice-outer" d="M-21 58Q-32 84-23 110M201 58Q212 84 203 110"/>
      </g>
    </svg>
    <kbd id="hud-bark-key">E</kbd>
    <span class="hud-sr" id="hud-bark-label">吠叫</span>
    <span id="hud-bark-hint" class="hud-sr">点按轻叫 · 长按蓄力</span>
    <span id="hud-range" aria-hidden="true" hidden></span>
  </div>`;

export const watch = `<svg viewBox="0 0 36 40" aria-hidden="true" stroke-linecap="round" stroke-width="2.4">
  <g stroke="#f5b345" fill="none"><circle cx="18" cy="6" r="4"/><path d="M28 12l3-3"/></g>
  <path d="M14 8h8" stroke="#fff0a2" stroke-width="4"/>
  <circle cx="18" cy="23" r="15" fill="#ffce55" stroke="#ffe89d"/>
  <circle cx="18" cy="23" r="11.5" fill="#fffbe6" stroke="#c28136" stroke-width="1.6"/>
  <path d="M18 23l-5-3" stroke="#254436" stroke-width="3"/>
  <path id="hud-hand" d="M18 23v-9" stroke="#254436" stroke-width="2.6"/>
  <circle cx="18" cy="23" r="2.5" fill="#ea6a3a"/>
</svg>`;

export const flag = `<svg viewBox="0 0 36 36" aria-hidden="true" stroke-linejoin="round">
  <path fill="#ffcd58" stroke="#ffed9b" stroke-width="2" d="M8 6Q15 2 21 6Q26 9 32 6L29 14L32 21Q26 24 20 21Q14 17 8 21Z"/>
  <path stroke="#fff5d7" stroke-linecap="round" stroke-width="4" d="M7 5V31"/>
  <path fill="#b56731" d="M17 8Q18 13 23 14Q18 15 17 20Q16 15 12 14Q16 13 17 8"/>
</svg>`;

export const sheepFace = `<svg class="hud-sheep" viewBox="0 0 72 72" aria-hidden="true">
  <g stroke="#233c33" stroke-width="2.4" stroke-linejoin="round">
    <circle cx="36" cy="36" r="34" fill="#ffcc60"/>
    <circle cx="36" cy="36" r="31" stroke="#fff2b2" fill="none"/>
    <path fill="#e6dfbe" d="M14 38C5 33 9 20 17 20Q18 10 29 12C33 5 46 7 48 14Q58 12 59 22C67 25 67 35 61 39Q64 49 54 51C52 60 42 61 37 58Q28 63 22 55Q10 54 14 38Z"/>
    <path fill="#fffbed" stroke="none" d="M16 37C8 31 12 21 19 22Q20 12 30 14C34 7 44 9 47 16Q57 14 57 24C65 27 63 35 59 37Q58 47 49 47L21 49Q13 46 16 37Z"/>
    <path fill="#544842" d="M26 29Q14 24 7 33Q8 44 23 39M46 29Q58 24 65 33Q64 44 49 39"/>
    <path fill="#4b403c" d="M21 35C21 18 51 18 51 35L49 44C45 57 27 57 23 44Z"/>
    <path fill="#fffdf0" d="M20 31Q16 24 24 21Q24 14 33 16Q40 10 45 18Q55 18 53 28Q50 35 43 30Q39 35 34 30Q28 35 26 30Q22 34 20 31Z"/>
  </g>
  <path class="ewe-smile" d="M26 38q3-5 6 0m8 0q3-5 6 0" fill="none" stroke="#fff9da" stroke-width="2" stroke-linecap="round"/>
  <g class="ewe-eyes" fill="#fff9da"><ellipse cx="29" cy="37" rx="1.8" ry="2.6"/><ellipse cx="43" cy="37" rx="1.8" ry="2.6"/></g>
  <path d="M33 42Q36 39 39 42L36 45Z" fill="#ffb4a1"/>
  <path d="M36 44V46M32 46Q34 49 36 46Q38 49 40 46" fill="none" stroke="#fff4d7" stroke-linecap="round" stroke-width="1.4"/>
</svg>`;
