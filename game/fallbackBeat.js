const { normalizeNationStateDelta } = require('./nationState');
const { normalizeCollapseSignals } = require('./nationStateAssessment');

// Only apply consequences for unambiguous fictional policy categories. The text and delta
// are kept together so the regular nation-state logic never contradicts a fallback headline.
const EFFECTS = Object.freeze([
  {
    matches: /(?:国庫|国費|公費|税金).{0,16}(?:使い切|浪費|私物化|使い放題)/u,
    headline: '公費の支払いに遅れ',
    outcome: '予算の余裕がなくなり、行政の支払いが先送りされました。',
    delta: { treasury: -15, governance: -4 },
  },
  {
    matches: /(?:国民|市民|住民|反対派).{0,16}(?:追放|弾圧|排除)/u,
    headline: '反発が各地に広がる',
    outcome: '住民の反発が強まり、治安が悪化し、政府への信頼も低下しました。',
    delta: { publicOrder: -16, approval: -12 },
  },
  {
    matches: /(?:図書館|学校|病院|診療所|公共交通|鉄道|水道).{0,12}(?:廃止|閉鎖|解体)/u,
    headline: '生活サービスに支障',
    outcome: '身近なサービスが途切れ、生活基盤が弱まり、住民の不満が増えました。',
    delta: { infrastructure: -15, approval: -5 },
  },
  {
    matches: /(?:図書館|学校|病院|診療所|公共交通|鉄道|水道).{0,12}(?:開く|作る|つくる|増やす|整備|改善|建て|無料化)/u,
    headline: '公共サービスの利用が広がる',
    outcome: '公共サービスが使いやすくなり、住民から好意的な反応が出ました。一方、整備費用で国庫の余裕は減りました。',
    delta: { infrastructure: 5, approval: 4, treasury: -3 },
  },
]);

const UNCERTAIN_POLICY = /(?:しない|さない|らない|させない|めない|違法と|禁止する|から守|ないよう|しなくて|せず|しないで|を(?:禁じ|禁止|防ぐ|防止|取り消|止め|中止|検討)|という(?:案|噂)|かもしれない|べきか|[?？])/u;

function createContextualFallback({ allDeclarations, milestoneLabel, previousEvents, collapseTemplate }) {
  const latestDeclaration = allDeclarations.at(-1) || 'これまでの宣言';
  const previousNews = previousEvents.at(-1)?.news?.trim().slice(0, 90);
  const continuity = previousNews ? `前時点の「${previousNews}」という状況を受け、` : '';
  const text = latestDeclaration.normalize('NFKC');
  const effect = !collapseTemplate && !UNCERTAIN_POLICY.test(text)
    ? EFFECTS.find(({ matches }) => matches.test(text))
    : undefined;
  const state = {
    stateDelta: normalizeNationStateDelta(effect?.delta),
    collapseSignals: normalizeCollapseSignals(),
    isFallback: true,
  };

  if (collapseTemplate) {
    return {
      ...state,
      headline: `${milestoneLabel}、${collapseTemplate.label}で国家滅亡`,
      news: `【${milestoneLabel}】${continuity}${collapseTemplate.body}`,
      memo: `側近メモ：それまでの宣言と出来事を経て、${collapseTemplate.label}は確定した。`,
    };
  }

  if (effect) {
    return {
      ...state,
      headline: `${milestoneLabel}、${effect.headline}`,
      news: `【${milestoneLabel}】${continuity}「${latestDeclaration}」の運用が進みました。${effect.outcome}`,
      memo: `側近メモ：${effect.outcome}`,
    };
  }

  return {
    ...state,
    headline: `${milestoneLabel}、「${latestDeclaration}」の運用続く`,
    news: `【${milestoneLabel}】${continuity}「${latestDeclaration}」の運用が国の制度と暮らしへ広がり続けています。`,
    memo: `側近メモ：${continuity || '布告直後から、'}「${latestDeclaration}」の解釈と実行をめぐる動きを引き続き監視している。`,
  };
}

module.exports = { createContextualFallback };
