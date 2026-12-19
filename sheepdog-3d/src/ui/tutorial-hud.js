import { createTutorialGuide } from './tutorial-guide.js';

const STEP_LABELS = { approach: '靠近小羊', bark: '试试吠叫', herd: '送羊入圈' };

export function createTutorialHUD(root, context) {
  const { tutorial } = context;
  root.classList.add('learning');
  root.querySelector('#hud-timer').hidden = context.flow.timeLeft === null;
  const card = document.createElement('aside');
  card.id = 'lesson-hint';
  card.innerHTML = `
    <svg viewBox="0 0 48 48" aria-hidden="true" fill="currentColor">
      <circle cx="24" cy="24" r="22" fill="#ffcf61" stroke="#ffe7a5" stroke-width="2"/>
      <ellipse cx="12" cy="21" rx="3.5" ry="4.8" transform="rotate(-28 12 21)"/>
      <ellipse cx="19.5" cy="14" rx="3.7" ry="5" transform="rotate(-12 19.5 14)"/>
      <ellipse cx="28.5" cy="14" rx="3.7" ry="5" transform="rotate(12 28.5 14)"/>
      <ellipse cx="36" cy="21" rx="3.5" ry="4.8" transform="rotate(28 36 21)"/>
      <path d="M14 31Q24 13 34 31C38 39 29 37 24 36C19 37 10 39 14 31Z"/>
    </svg>
    <div>
      <div class="lesson-heading"><b></b><span></span><i aria-hidden="true"></i></div>
      <div role="status" aria-live="polite"></div>
    </div>
    <button type="button" hidden>R　重练这一段</button>`;
  card.querySelector('b').textContent = tutorial.title;
  const label = card.querySelector('span');
  const line = card.querySelector('[role="status"]');
  const retry = card.querySelector('button');
  function restart() {
    if (!tutorial.canRetry || context.flow.state !== 'playing' || context.settings?.panel.open) return;
    context.input.setEnabled(false);
    context.resetWorld();
  }
  retry.onclick = restart;
  window.addEventListener('keydown', event => {
    if (event.code === 'KeyR' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) restart();
  });
  const marker = document.createElement('div');
  marker.id = 'lesson-marker';
  marker.setAttribute('aria-hidden', 'true');
  marker.innerHTML = `
    <svg class="pointer" viewBox="0 0 40 24">
      <path fill="#ffcf43" stroke="#294539" stroke-width="2" stroke-linejoin="round"
        d="M2 4 Q2 1 5 2 L20 10 35 2 Q38 1 38 4 L38 10 20 22 2 10Z"/>
    </svg>`;
  marker.prepend(card.querySelector('svg').cloneNode(true));
  root.appendChild(marker);
  root.appendChild(card);
  const updateGuide = createTutorialGuide(context, marker);
  return hidden => {
    updateGuide(hidden);
    if (hidden) return;
    if (card.dataset.step !== tutorial.step) card.dataset.step = tutorial.step;
    const text = tutorial.label ?? STEP_LABELS[tutorial.step];
    if (label.textContent !== text) label.textContent = text;
    if (retry.hidden !== !tutorial.canRetry) retry.hidden = !tutorial.canRetry;
    if (root.dataset.cue !== tutorial.key) root.dataset.cue = tutorial.key;
    if (line.textContent !== tutorial.hint) line.textContent = tutorial.hint;
  };
}
