const { getAssessmentStart } = require('./nationStateAssessment');

// Do not display obsolete memo sections or the state metadata as news.
function extractBeatNews(text) {
  if (typeof text !== 'string') return null;
  const headlineMarker = /^### HEADLINE[ \t]*\r?$/m;
  const newsMarker = /^### NEWS[ \t]*\r?$/m;
  const newsSection = newsMarker.exec(text);
  if (!newsSection) return null;
  const newsStart = newsSection.index + newsSection[0].length;
  const headlineSection = headlineMarker.exec(text);
  const headline = headlineSection && headlineSection.index < newsSection.index
    ? text.slice(headlineSection.index + headlineSection[0].length, newsSection.index).trim()
    : '';
  const article = text.slice(newsStart, getAssessmentStart(text, newsSection.index));
  const legacyMemo = /^### MEMO[ \t]*\r?$/m.exec(article);
  const news = (legacyMemo ? article.slice(0, legacyMemo.index) : article).trim();
  return news ? { headline, news } : null;
}

module.exports = { extractBeatNews };
