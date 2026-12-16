const { canSubmitAdditionalDeclaration } = require('./checkup');
const { canStartDeclaration } = require('./declaration');
const { DESIRE_KEYS, DESIRE_MIN, DESIRE_MAX } = require('./desireScale');
const { COLLAPSE_ROUTES } = require('./milestoneEnding');
const { NATION_STATE_KEYS } = require('./nationState');

const CHECKPOINT_KEY = '@dictator/current-play';
const VERSION = 1;
const MAX_JSON_LENGTH = 500_000;
const ROUTES = new Set(Object.values(COLLAPSE_ROUTES));

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const inRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const isText = (value, max) => typeof value === 'string' && value.length <= max && value.trim() !== '';
const hasNumbers = (record, keys, min, max) =>
  isRecord(record) && keys.every((key) => Object.hasOwn(record, key) && inRange(record[key], min, max));
const hasAxes = (axes) => hasNumbers(axes, DESIRE_KEYS, DESIRE_MIN, DESIRE_MAX);

function validateReport(report) {
  return isRecord(report)
    // Legacy checkpoints can still contain an unused memo.
    && ['headline', 'news'].every((field) => isText(report[field], 16_000))
    && typeof report.isFallback === 'boolean'
    && hasNumbers(report.collapsePressure, NATION_STATE_KEYS, 0, 100)
    && inRange(report.collapseRisk, 0, 100)
    && (report.collapseRoute === null || ROUTES.has(report.collapseRoute))
    && hasAxes(report.desireAxesSnapshot);
}

/** 保存された進行だけを復元する。生成中のフラグや未確定の宣言は保存しない。 */
function parseCheckpoint(raw, milestones) {
  if (typeof raw !== 'string' || raw.length > MAX_JSON_LENGTH) return null;
  try {
    const value = JSON.parse(raw);
    if (!isRecord(value) || value.version !== VERSION || !isText(value.runId, 100)) return null;
    const { generationInput, milestoneIndex, desireAxes, handledCheckups, additionalDeclarations, milestoneReports } = value;
    if (!isRecord(generationInput) || !isText(generationInput.declaration, 500)
      || !canStartDeclaration(generationInput.declaration, generationInput.tone)
      || !inRange(milestoneIndex, 0, milestones.length - 1) || !hasAxes(desireAxes)
      || !Array.isArray(handledCheckups) || !Array.isArray(additionalDeclarations)
      || !isRecord(milestoneReports)) return null;

    const reportKeys = Object.keys(milestoneReports);
    if (reportKeys.length > milestones.length || milestoneIndex > reportKeys.length) return null;
    // 初日から連続した確定レポートだけを受け付ける。現在位置は、見返している節目か次の未確定の節目。
    const completed = milestones.slice(0, reportKeys.length);
    if (completed.some(({ key }) => !Object.hasOwn(milestoneReports, key) || !validateReport(milestoneReports[key]))) return null;
    const expectedCheckups = completed.filter((milestone) => milestone.hasCheckup).map(({ key }) => key);
    if (handledCheckups.length !== expectedCheckups.length
      || expectedCheckups.some((key, index) => key !== handledCheckups[index])) return null;

    let previousCheckup = -1;
    for (const item of additionalDeclarations) {
      if (!isRecord(item) || typeof item.declaration !== 'string'
        || !canSubmitAdditionalDeclaration(item.declaration)) return null;
      const index = expectedCheckups.indexOf(item.milestoneKey);
      if (index <= previousCheckup) return null;
      previousCheckup = index;
    }

    // 滅亡が確定したレポートより先へ進む保存データは扱わない。
    const collapseIndex = completed.findIndex(({ key }) => milestoneReports[key].collapseRoute !== null);
    if (collapseIndex >= 0 && (collapseIndex !== reportKeys.length - 1 || milestoneIndex > collapseIndex)) return null;
    return { runId: value.runId, generationInput, milestoneIndex, desireAxes, handledCheckups, additionalDeclarations, milestoneReports };
  } catch {
    return null;
  }
}

/** ブラウザ内の保存枠。各タブは最後に読んだ版または書いた版を更新できる。 */
function createCheckpointStore(getStorage, milestones) {
  function readRaw() {
    try {
      const storage = getStorage();
      return storage ? storage.getItem(CHECKPOINT_KEY) : undefined;
    } catch {
      return undefined;
    }
  }

  return {
    read: () => parseCheckpoint(readRaw(), milestones),
    open() {
      let expected = readRaw();
      const snapshot = parseCheckpoint(expected, milestones);
      return {
        snapshot,
        write(next) {
          try {
            const storage = getStorage();
            if (!storage) return 'unavailable';
            const current = storage.getItem(CHECKPOINT_KEY);
            // 保存を読めなかった場合、復旧したときも既存データには触らない。
            if ((expected === undefined ? null : expected) !== current) return 'changed';
            // 同じ進行の再開でも新しい版にし、前のタブに上書きさせない。
            const editId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
            const raw = JSON.stringify({ ...next, version: VERSION, editId });
            if (!parseCheckpoint(raw, milestones)) return 'unavailable';
            storage.setItem(CHECKPOINT_KEY, raw);
            expected = raw;
            return 'saved';
          } catch {
            return 'unavailable';
          }
        },
        clear(runId) {
          try {
            const storage = getStorage();
            if (!storage || parseCheckpoint(expected, milestones)?.runId !== runId) return;
            // 同じプレイでも、別タブが更新した後なら消さない。
            if (storage.getItem(CHECKPOINT_KEY) !== expected) return;
            storage.removeItem(CHECKPOINT_KEY);
            expected = null;
          } catch {
            // 途中データの削除に失敗しても、結末の表示は妨げない。
          }
        },
      };
    },
  };
}

module.exports = { CHECKPOINT_KEY, createCheckpointStore, parseCheckpoint };
