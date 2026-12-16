const { NATION_STATE_KEYS } = require('./nationState');

/**
 * 現在より前の節目で生成済みの出来事を、節目定義の順番で取り出す。
 *
 * @param {{ key: string, label: string }[]} milestones 節目定義。
 * @param {Record<string, { news?: string, memo?: string }>} reports 節目ごとの生成結果。
 * @param {number} currentIndex 現在の節目インデックス。
 * @returns {{ milestoneLabel: string, news: string, memo: string }[]} 時系列の出来事。
 */
function getPreviousMilestoneEvents(milestones, reports, currentIndex) {
  return milestones
    .slice(0, Math.max(0, currentIndex))
    .flatMap((milestone) => {
      const report = reports?.[milestone.key];
      const news = typeof report?.news === 'string' ? report.news.trim() : '';
      const memo = typeof report?.memo === 'string' ? report.memo.trim() : '';

      if (!news && !memo) return [];

      return [{
        milestoneLabel: milestone.label,
        news,
        memo,
      }];
    });
}

function excerpt(value, max) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/g, ' ').trim();
  const characters = Array.from(text);
  return characters.length > max ? characters.slice(0, max - 1).join('') + '…' : text;
}

/** Include the last committed report, but never later or unfinished events. */
function buildEndingStoryContext(milestones, reports, currentIndex) {
  const completed = milestones
    .slice(0, Math.max(0, currentIndex + 1))
    .filter(({ key }) => reports?.[key]);
  const events = completed.flatMap(({ key, label }) => {
    const { headline, news } = reports[key];
    const event = { milestone: label, headline: excerpt(headline, 80), news: excerpt(news, 240) };
    return event.headline || event.news ? [event] : [];
  });
  const last = completed.at(-1);
  const finalReport = reports?.[last?.key];
  const state = finalReport?.collapsePressure;
  const validState = NATION_STATE_KEYS.every((key) =>
    Number.isInteger(state?.[key]) && state[key] >= 0 && state[key] <= 100);
  return {
    events,
    finalMilestone: last?.label ?? null,
    finalState: validState ? Object.fromEntries(NATION_STATE_KEYS.map((key) => [key, state[key]])) : null,
    collapseRoute: finalReport?.collapseRoute ?? null,
  };
}

module.exports = { buildEndingStoryContext, getPreviousMilestoneEvents };
