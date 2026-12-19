// A win always unlocks the next exercise. Only observed skills get a check mark.
export function tutorialResult(lesson) {
  const skills = [];
  let title, summary;
  let next = '下一关';
  if (lesson.kind === 'turn') {
    title = '换个方向 · 1/2';
    summary = lesson.turned ? '从左后方靠近，羊就往右走。换一边试试！'
      : '羊进圈了！再练时，试着从羊的左后方靠近。';
    if (lesson.turned) skills.push('向右驱赶');
    next = '换边再试';
  } else if (lesson.kind === 'mirror') {
    title = '换个方向 · 完成！';
    summary = lesson.turned ? '门在左边，从右后方跟上就能带羊转向。'
      : '羊进圈了！再练时，试着从羊的右后方靠近。';
    if (lesson.turned) {
      skills.push('向左驱赶');
      if (!lesson.assisted) skills.push('独立判断站位');
    }
  } else if (lesson.kind === 'distance') {
    title = '恰到好处 · 完成！';
    if (lesson.farBark) skills.push('远距离吠叫');
    if (lesson.gentle) skills.push('温和跟进');
    summary = !lesson.farBark ? '羊进圈了！下次试试在起点按住 E，等大叫发出。'
      : !lesson.gentle ? '远处的羊听见了！下次试着停下吠叫，走近它。'
      : '远处叫一声，近处靠走位。准备好带领 15 只羊了吗？';
    next = '挑战绿色牧场';
  } else {
    title = '初次放牧成功！';
    summary = '1 / 1 已归圈';
    if (lesson.moved) skills.push('基础移动');
    if (lesson.barked) skills.push('有效吠叫');
    skills.push('单羊入圈');
  }
  return { title, summary, skills, next };
}
