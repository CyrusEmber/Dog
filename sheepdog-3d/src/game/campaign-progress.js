import { campaignPath } from './campaign.js';

const STORAGE_KEY = 'sheepdog.campaign.progress';

function skillList(value) {
  if (!Array.isArray(value)) return [];
  const strings = value.filter(skill => typeof skill === 'string' && skill.trim());
  return [...new Set(strings.map(skill => skill.trim()))];
}

function normalizeProgress(saved) {
  const recorded = Array.isArray(saved?.completed) ? saved.completed : [];
  const completed = campaignPath.filter(name => recorded.includes(name));
  const skills = {};
  for (const name of completed) {
    const achieved = skillList(saved?.skills?.[name]);
    if (achieved.length) skills[name] = achieved;
  }
  const furthest = campaignPath.indexOf(completed.at(-1));
  const resume = campaignPath[furthest + 1]
    ?? campaignPath.find(name => !completed.includes(name))
    ?? campaignPath.at(-1);
  return { resume, completed, skills };
}

export function getCampaignReviewStages(progress) {
  if (progress.completed.length === campaignPath.length) return [...campaignPath];
  const furthest = campaignPath.indexOf(progress.completed.at(-1));
  return campaignPath.slice(0, furthest + 1).filter(name => name !== progress.resume);
}

export function readCampaignProgress() {
  try {
    return normalizeProgress(JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return normalizeProgress(null);
  }
}

export function completeCampaignStage(name, skills = []) {
  const progress = readCampaignProgress();
  if (!campaignPath.includes(name)) return progress;

  progress.completed.push(name);
  progress.skills[name] = [...(progress.skills[name] ?? []), ...skillList(skills)];
  const updated = normalizeProgress(progress);
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Play can continue even if browser storage is disabled or full.
  }
  return updated;
}
