export const collie = `
<g stroke="#213536" stroke-linejoin="round" stroke-linecap="round" stroke-width="4">
    <path fill="#354149" d="M-28-31Q-53-56-74-54Q-86-46-77-17Q-73-5-63 4L-47-5M28-31Q53-56 74-54Q86-46 77-17Q73-5 63 4L47-5"/>
    <path fill="#ec9986" stroke="none" d="M-68-39Q-72-26-62-11L-46-27ZM68-39Q72-26 62-11L46-27Z"/>
    <path fill="#303c44" d="M-55-2Q-56-43-21-54L-29-63Q-17-66-7-61L-8-70Q8-69 16-56Q50-54 55-2L65 9L56 12L60 21Q42 48 0 49Q-42 48-60 21L-56 12L-65 9Z"/>
    <path fill="#fffae3" stroke="none" d="M-6-56Q1-60 9-54Q5-32 14-17L23-5Q47 6 53 1L48 11L55 13Q42 42 0 46Q-42 42-55 13L-48 11L-53 1Q-40 5-21-6L-12-17Q-4-36-6-56"/>
    <path d="M-40-19Q-36-25-30-24M30-24Q36-25 40-19" fill="none" stroke="#e5ab65" stroke-width="6"/>
    <g class="pup-happy">
      <path d="M-39-6q8-13 16 0M23-6q8-13 16 0" fill="none" stroke="#fff8dd" stroke-width="4"/>
      <path fill="#64372f" d="M-21 14Q0 22 21 14Q17 35 0 35Q-17 35-21 14Z"/>
      <path fill="#fc9589" d="M-11 25Q0 20 11 25L10 36Q0 50-10 36Z" stroke-width="3"/>
      <path d="M0 25v6" stroke="#ca6256" stroke-width="2"/>
    </g>
    <g class="pup-wait" fill="#fff8dd" stroke="none"><circle cx="-30" cy="-8" r="5"/><circle cx="30" cy="-8" r="5"/></g>
    <path fill="#fffdf0" d="M-26 8Q-13-6 0 4Q13-6 26 8Q25 24 0 15Q-25 24-26 8" stroke-width="3"/>
    <path fill="#1e3036" d="M-11 1Q-8-6 8-2Q15 1 6 8L0 12L-6 8Z"/>
    <path d="M-6 2l4-1" stroke="#839398" stroke-width="2.5"/>
  </g>`;

// A border collie and its flock peeking over the result card.
export const meadow = `
<svg class="result-meadow" viewBox="0 0 520 142" aria-hidden="true">
  <defs>
    <linearGradient id="dawn" x2="0" y2="1">
      <stop stop-color="#8bd9cb"/><stop offset=".82" stop-color="#fff4b4"/>
    </linearGradient>
    <path id="glint" d="M0-11 Q2-2 9 0 Q2 2 0 11 Q-2 2-9 0 Q-2-2 0-11" fill="#ffdc57" stroke="#a25d24" stroke-width="1.6"/>
    <g id="hill-tree">
      <path fill="#815d39" d="M-2 0L-3-20H3L2 0Z"/>
      <path fill="#378067" d="M1-9C-23-7-10-46 0-46C12-46 23-7 1-9"/>
      <path fill="#70ab59" d="M-11-19C-13-30-2-52 4-44Q13-23-11-19"/>
    </g>
    <g id="little-ewe" stroke="#303c34" stroke-width="3.4" stroke-linejoin="round">
      <path fill="#e4d7ac" d="M-47 3Q-59-13-42-24Q-45-41-27-41Q-19-57-3-50Q10-61 21-48Q39-52 41-34Q58-31 51-12Q63-1 49 11Q51 28 32 30Q21 45 5 37Q-7 47-20 36Q-39 40-40 24Q-59 21-47 3Z"/>
      <path fill="#fffdf0" stroke="none" d="M-44 2Q-55-12-39-22Q-42-38-25-38Q-18-54-1-46Q11-57 20-44Q36-48 38-31Q54-29 47-10Q58 0 44 9Q31 27 0 27Q-29 27-44 2"/>
      <path fill="#554640" d="M-20-12Q-42-24-55-6Q-48 11-22 1M20-12Q42-24 55-6Q48 11 22 1"/>
      <path fill="#4b403c" d="M-25-7C-25-39 25-39 25-7L22 12C18 36-18 36-22 12Z"/>
      <path fill="#fffdf2" d="M-26-10Q-37-25-23-27Q-20-40-8-35Q2-44 11-34Q23-37 25-25Q36-13 21-10Q17-5 9-10Q2-5-4-11Q-16-6-18-12Q-22-8-26-10Z"/>
      <path fill="none" stroke="#fff7d8" stroke-width="3" stroke-linecap="round" d="M-17 4q4-7 8 0M9 4q4-7 8 0M-5 15q3 4 5 0q3 4 5 0"/>
      <path fill="#ffb5a4" stroke="none" d="M-5 10Q0 6 5 10L0 15Z"/>
    </g>
  </defs>
  <path fill="url(#dawn)" d="M0 0H520V142H0Z"/>
  <circle cx="260" cy="119" r="111" fill="#ffe48a" stroke="#fff7c9" stroke-width="5"/>
  <path fill="#fffde8" d="M-6 46Q8 34 27 37C35 14 69 14 74 37Q95 29 107 46ZM389 52Q402 38 423 42Q431 13 460 25Q471 28 476 40Q507 31 530 52Z"/>
  <path fill="#70b693" d="M0 84Q109 33 249 103Q399 42 520 77V141H0Z"/>
  <path fill="#9fc75f" d="M0 72Q113 82 292 116Q431 72 520 65V141H0Z"/>
  <g transform="translate(53 106)"><use href="#hill-tree" transform="scale(1.2)"/><use href="#hill-tree" transform="translate(-29 -8) scale(.75)"/></g>
  <g transform="translate(467 104)"><use href="#hill-tree" transform="scale(1.25)"/><use href="#hill-tree" transform="translate(28 -9) scale(.72)"/></g>
  <path fill="#5e9852" d="M0 92Q140 98 220 131Q361 109 520 86V142H0Z"/>
  <g stroke="#ae7339" fill="none" stroke-width="6"><path d="M0 111L94 127M426 127L520 111M19 100V130M65 109V134M501 100V130M455 109V134"/></g>
  <path stroke="#ffe3a5" fill="none" stroke-width="2" d="M0 108L94 124M426 124L520 108"/>
  <use href="#little-ewe" transform="translate(146 115) rotate(-10) scale(.85)"/>
  <use href="#little-ewe" transform="translate(375 115) rotate(10) scale(.85)"/>
  <g transform="translate(260 93)">${collie}</g>
  <g class="result-glints">
    <use href="#glint" transform="translate(137 51) scale(1.24)"/>
    <use href="#glint" transform="translate(165 25) scale(.69)"/>
    <use href="#glint" transform="translate(388 41) scale(1.22)"/>
    <use href="#glint" transform="translate(359 22) scale(.65)"/>
    <path d="M111 64l-7 8M410 68l7 7M214 13l-5-8M307 14l5-8" stroke="#fffdf2" stroke-width="5" stroke-linecap="round"/>
  </g>
  <path d="M0 122Q90 137 260 133Q430 137 520 122V142H0Z" fill="#fff6d9"/>
</svg>`;

const paths = {
  sheep: '<path d="M6 16a4 4 0 0 1-2-7q0-5 5-5 3-4 6 0 6-1 6 5a4 4 0 0 1-2 7M7 12q5-5 10 0v5a5 5 0 0 1-10 0zM4 14l3-1m10 0 3 1M10 15v.5m4-.5v.5"/>',
  clock: '<circle cx="12" cy="14" r="8"/><path d="M10 2h4m-2 0v4m7 2 2-2m-9 4v4l3 2"/>',
  again: '<path d="M3 4v6h6M3 10a9 9 0 1 1 1 7"/>',
  shuffle: '<path d="M3 6h2c5 0 8 12 13 12h3m-3-3 3 3-3 3M3 18h2q2 0 4-3m6-7q1-2 3-2h3m-3-3 3 3-3 3"/>',
  next: '<path d="m9 5 7 7-7 7"/>',
  '高效团队': '<path d="M14 2 4 14h7l-1 8 10-12h-7z"/>',
  '温柔牧羊': '<path d="M12 21 4 13C-3 5 8 0 12 7c4-7 15-2 8 6Z"/>',
  '救援专家': '<circle cx="12" cy="12" r="9"/><path d="M12 7v10m-5-5h10"/>',
  '完美牧羊': '<path d="m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z"/>',
  tick: '<path d="m5 12 5 5L20 6"/>'
};
export function icon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">${Object.hasOwn(paths, name) ? paths[name] : paths.tick}</svg>`;
}
