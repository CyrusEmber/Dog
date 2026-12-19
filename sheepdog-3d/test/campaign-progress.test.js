import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignPath } from '../src/game/campaign.js';
import { completeCampaignStage, getCampaignReviewStages, readCampaignProgress } from '../src/game/campaign-progress.js';

const STORAGE_KEY = 'sheepdog.campaign.progress';
const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
let data;

test.beforeEach(() => {
  data = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value)
    }
  });
});

test.afterEach(() => {
  if (storageDescriptor) Object.defineProperty(globalThis, 'localStorage', storageDescriptor);
  else delete globalThis.localStorage;
});

test('fresh progress starts at the first lesson', () => {
  const progress = readCampaignProgress();
  assert.deepEqual(progress, {
    resume: campaignPath[0], completed: [], skills: {}
  });
  assert.deepEqual(getCampaignReviewStages(progress), []);
});

test('winning each stage persists the next stage and only achieved skills', () => {
  const [first, second, third] = campaignPath;
  assert.deepEqual(completeCampaignStage(first, ['站位']), {
    resume: second, completed: [first], skills: { [first]: ['站位'] }
  });
  completeCampaignStage(second);
  assert.deepEqual(readCampaignProgress(), {
    resume: third, completed: [first, second], skills: { [first]: ['站位'] }
  });
});

test('replaying a completed stage retains progress and the best skill record', () => {
  const [first, second, third] = campaignPath;
  completeCampaignStage(first, ['站位', '有效吠叫']);
  completeCampaignStage(second, ['侧面引导']);
  completeCampaignStage(first);
  completeCampaignStage(first, ['及时跟进', '站位']);
  assert.deepEqual(readCampaignProgress(), {
    resume: third,
    completed: [first, second],
    skills: { [first]: ['站位', '有效吠叫', '及时跟进'], [second]: ['侧面引导'] }
  });
});

test('the turning lesson resumes at the mirror exercise, then the third lesson and first formal challenge', () => {
  completeCampaignStage('tutorial-01');
  assert.equal(completeCampaignStage('tutorial-02').resume, 'tutorial-02-mirror');
  assert.equal(completeCampaignStage('tutorial-02-mirror').resume, 'tutorial-03');
  assert.equal(completeCampaignStage('tutorial-03').resume, 'party-meadow');
  assert.equal(completeCampaignStage('tutorial-02').resume, 'party-meadow');
  assert.deepEqual(readCampaignProgress().completed, ['tutorial-01', 'tutorial-02', 'tutorial-02-mirror', 'tutorial-03']);
});

test('direct entry unlocks earlier skipped stages without recording their completion', () => {
  completeCampaignStage('tutorial-02', ['侧面引导']);
  const progress = readCampaignProgress();
  assert.deepEqual(progress, {
    resume: 'tutorial-02-mirror', completed: ['tutorial-02'], skills: { 'tutorial-02': ['侧面引导'] }
  });
  assert.deepEqual(getCampaignReviewStages(progress), ['tutorial-01', 'tutorial-02']);

  completeCampaignStage('tutorial-03');
  const advanced = readCampaignProgress();
  assert.deepEqual(advanced.completed, ['tutorial-02', 'tutorial-03']);
  assert.equal(advanced.resume, 'party-meadow');
  assert.deepEqual(getCampaignReviewStages(advanced), ['tutorial-01', 'tutorial-02', 'tutorial-02-mirror', 'tutorial-03']);
});

test('winning the final stage with gaps resumes at the earliest gap and does not duplicate the continue button', () => {
  const last = campaignPath.at(-1);
  completeCampaignStage(last);
  completeCampaignStage('tutorial-02', ['侧面引导']);
  const progress = readCampaignProgress();
  assert.deepEqual(progress.completed, ['tutorial-02', last]);
  assert.equal(progress.resume, 'tutorial-01');
  assert.deepEqual(getCampaignReviewStages(progress), campaignPath.slice(1));

  completeCampaignStage('tutorial-01');
  const advanced = readCampaignProgress();
  assert.equal(advanced.resume, 'tutorial-02-mirror');
  assert.deepEqual(getCampaignReviewStages(advanced), campaignPath.filter(name => name !== 'tutorial-02-mirror'));
  assert.deepEqual(advanced.skills, { 'tutorial-02': ['侧面引导'] });
});

test('an unrelated level cannot update campaign progress', () => {
  completeCampaignStage('default', ['站位']);
  assert.equal(data.size, 0);
  assert.deepEqual(readCampaignProgress().completed, []);
});

test('after the final stage all actual victories remain recorded', () => {
  for (const stage of campaignPath) completeCampaignStage(stage);
  const progress = readCampaignProgress();
  assert.deepEqual(progress, {
    resume: campaignPath.at(-1), completed: campaignPath, skills: {}
  });
  assert.deepEqual(getCampaignReviewStages(progress), campaignPath);
});

test('invalid JSON and unexpected storage values fall back to valid progress', () => {
  for (const raw of ['{broken', '42', 'null', '[]', '{"completed":"tutorial-01"}']) {
    data.set(STORAGE_KEY, raw);
    assert.deepEqual(readCampaignProgress(), {
      resume: campaignPath[0], completed: [], skills: {}
    });
  }
  const [first, second] = campaignPath;
  data.set(STORAGE_KEY, JSON.stringify({
    resume: 'unknown',
    completed: [first, first, 'unknown', 1],
    skills: { [first]: ['站位', '', null, ' 站位 ', 7], [second]: ['有效吠叫'] }
  }));
  assert.deepEqual(readCampaignProgress(), {
    resume: second, completed: [first], skills: { [first]: ['站位'] }
  });
});

test('disabled or full browser storage does not prevent the next-stage result', () => {
  const [first, second] = campaignPath;
  const blocked = () => { throw new Error('storage unavailable'); };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: blocked });
  assert.equal(readCampaignProgress().resume, first);
  assert.deepEqual(completeCampaignStage(first, ['站位']), {
    resume: second, completed: [first], skills: { [first]: ['站位'] }
  });

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => null, setItem: blocked }
  });
  assert.equal(completeCampaignStage(first).resume, second);
});
