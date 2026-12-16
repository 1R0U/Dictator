import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { mapDesire } from './api/mapDesire';
import { extrapolateMissedDeclarations, moveDesireAxesTowardNeutral } from './game/desireScale';
import { generateBeat } from './api/generateBeat';
import { generateEnding } from './api/generateEnding';
import { generateFigureDiagnosis } from './api/generateFigureDiagnosis';
import CheckupEvent from './components/CheckupEvent';
import Codex from './components/Codex';
import DeclarationForm from './components/DeclarationForm';
import EndingReveal from './components/EndingReveal';
import EndingNews from './components/EndingNews';
import History from './components/History';
import HistoryDetail from './components/HistoryDetail';
import MilestoneReport, { MilestoneNavigation } from './components/MilestoneReport';
import ScreenContainer from './components/ScreenContainer';
import TitleScreen from './components/TitleScreen';
import { unlockCodexEntry } from './data/codex';
import { saveResult } from './data/history';
import { MILESTONES } from './data/milestones';
import {
  completeCheckup,
  getPreviousDeclarationTexts,
  getVisibleAdditionalDeclarations,
  prepareCheckupDeclaration,
  shouldShowCheckup,
} from './game/checkup';
import { createGenerationInput } from './game/declaration';
import { createCheckpointStore } from './game/checkpoint';
import { applyMapping, createInitialMeter } from './game/meter';
import { matchFigure } from './game/figureMatch';
import {
  advanceCollapseState,
  determineCollapseRoute,
  shouldTriggerNationCollapse,
} from './game/milestoneEnding';
import { decideEnding } from './game/decideEnding';
import { isMilestoneReportPending } from './game/milestoneReport';
import { STAGES } from './game/navigation';
import { buildEndingStoryContext, getPreviousMilestoneEvents } from './game/storyContext';
import { createHistoryResult } from './game/historyView';
import { playSoundEffect } from './utils/sound';
import {
  createEndingNewsScenes,
} from './game/endingNews';

const checkpointStore = createCheckpointStore(
  () => typeof window === 'undefined' ? null : window.localStorage,
  MILESTONES,
);

// desireAxesが未設定（通常発生しない）な場合のみ使うフォールバック値。
const FALLBACK_FINAL_METER = Object.freeze({
  domination: 82,
  egoism: 44,
  innovation: 28,
  prestige: 14,
  madness: 44,
});
// エンディング型の判定ロジック（#6/#25）が未実装のため、型自体は仮固定。

const FALLBACK_ENDING_HEADLINE = '黄金色の静寂';
const FALLBACK_ENDING_BODY =
  '国はあなたの宣言を忠実に実行し続けた。やがて人々は命令に従うことだけを覚え、静かな繁栄と引き換えに、自ら選ぶ未来を手放した。';

/**
 * 未実装の遷移先に共通のプレースホルダー画面を表示する。
 */
function DestinationPlaceholder({ eyebrow, title, children, scrollViewRef }) {
  return (
    <ScreenContainer
      contentStyle={styles.destinationContent}
      keyboardAvoiding
      scrollProps={{
        keyboardDismissMode: Platform.OS === 'ios' ? 'interactive' : 'on-drag',
        keyboardShouldPersistTaps: 'always',
        ref: scrollViewRef,
      }}
    >
      <Text style={styles.eyebrow}>{eyebrow}</Text>
      <Text style={styles.destinationTitle}>{title}</Text>
      {children}
    </ScreenContainer>
  );
}

/**
 * 節目ごとの宣言内容、表裏レポート、欲望軸を表示する。
 */
function DayGenerationScreen({
  declaration,
  milestone,
  previousMilestone,
  nextMilestone,
  onPrevious,
  onNext,
  onFinish,
  isFinishing,
  isPreparingEnding,
  isCollapsePending,
  showCheckup,
  additionalDeclarations = [],
  onSkipCheckup,
  onSubmitAdditionalDeclaration,
  report,
  isReportLoading,
  checkpointStatus,
  onRetryCheckpoint,
}) {
  const nextLabel = isPreparingEnding
    ? '\u30cb\u30e5\u30fc\u30b9\u3092\u6e96\u5099\u4e2d\u2026'
    : isFinishing
    ? '時間を進めています…'
    : nextMilestone
    ? `${nextMilestone.label}へ進む`
    : '\u30cb\u30e5\u30fc\u30b9\u3092\u59cb\u3081\u308b';
  // 前時点の国家状態を確実に保存してから進ませ、次の節目が初期値70%へ戻る競合を防ぐ。
  const isNextDisabled = isFinishing || isPreparingEnding || isReportLoading;
  const onNextAction = isCollapsePending ? onFinish : (nextMilestone ? onNext : onFinish);

  return (
    <ScreenContainer
      contentStyle={styles.destinationContent}
      keyboardAvoiding
      scrollProps={{
        keyboardDismissMode: Platform.OS === 'ios' ? 'interactive' : 'on-drag',
        keyboardShouldPersistTaps: 'always',
      }}
      stickyFooter={!showCheckup ? (
        <View style={[styles.stickyNavigationBar, { pointerEvents: 'box-none' }]}>
          <View style={styles.stickyNavigationInner}>
            <MilestoneNavigation
              isFinal={!nextMilestone && !isCollapsePending}
              nextLabel={nextLabel}
              nextDisabled={isNextDisabled}
              previousDisabled={isNextDisabled}
              onNext={onNextAction}
              onPrevious={previousMilestone ? onPrevious : undefined}
              previousLabel={previousMilestone ? `${previousMilestone.label}へ戻る` : undefined}
            />
          </View>
        </View>
      ) : null}
    >
      <Text style={styles.eyebrow}>MILESTONE</Text>
      <Text style={styles.destinationTitle}>{milestone.label}</Text>
      <View style={styles.declarationBlock}>
        <Text style={styles.destinationDeclaration}>「{declaration}」</Text>
        {additionalDeclarations.map((item, index) => (
          <Text
            key={`${item.milestoneKey}-${index}`}
            style={styles.additionalDeclaration}
          >
            追加宣言「{item.declaration}」
          </Text>
        ))}
      </View>
      {checkpointStatus === 'unavailable' || checkpointStatus === 'changed' ? (
        <View style={styles.checkpointNotice}>
          <Text accessibilityRole="alert" style={styles.checkpointText}>
            {checkpointStatus === 'changed'
              ? '別のタブなどでセーブが更新されました。このタブの進行は自動保存されません。'
              : 'このブラウザに進行を保存できませんでした。再試行が成功するまでは、このタブを閉じないでください。'}
          </Text>
          {checkpointStatus === 'unavailable' ? (
            <Pressable accessibilityRole="button" onPress={onRetryCheckpoint} style={styles.checkpointRetry}>
              <Text style={styles.checkpointText}>途中保存を再試行</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {showCheckup ? (
        <CheckupEvent
          key={milestone.key}
          milestoneLabel={milestone.label}
          onSkip={onSkipCheckup}
          onSubmit={onSubmitAdditionalDeclaration}
        />
      ) : (
        <MilestoneReport
          collapsePressure={report?.collapsePressure}
          headline={report?.headline ?? ''}
          hideNavigation
          isFallback={report?.isFallback ?? false}
          isLoading={isReportLoading}
          key={milestone.key}
          memo={report?.memo ?? ''}
          milestoneLabel={milestone.label}
          news={report?.news ?? ''}
        />
      )}
    </ScreenContainer>
  );
}

/**
 * アプリ全体の画面遷移と、生成処理へ渡す宣言入力を管理する。
 */
export default function App() {
  const [savedCheckpoint, setSavedCheckpoint] = useState(null);
  const [checkpointStatus, setCheckpointStatus] = useState(null);
  const [checkpointAttempt, setCheckpointAttempt] = useState(0);
  const checkpointSession = useRef(null);
  const [runId, setRunId] = useState(null);
  const [endingMeter, setEndingMeter] = useState(null);
  const checkupPendingRef = useRef(false);
  const openingRequestRef = useRef(null);
  const milestonePositionRef = useRef(0);
  const endingSaveRef = useRef(null);
  const [endingSaveStatus, setEndingSaveStatus] = useState('idle');
  const [stage, setStage] = useState(STAGES.TITLE);
  const [generationInput, setGenerationInput] = useState(null);
  const [desireAxes, setDesireAxes] = useState(null);
  const [milestoneIndex, setMilestoneIndex] = useState(0);
  const [handledCheckups, setHandledCheckups] = useState([]);
  const [additionalDeclarations, setAdditionalDeclarations] = useState([]);
  const [milestoneReports, setMilestoneReports] = useState({});
  const [selectedHistoryResult, setSelectedHistoryResult] = useState(null);
  const [loadingMilestoneKey, setLoadingMilestoneKey] = useState(null);
  const [endingReport, setEndingReport] = useState(null);
  const [endingType, setEndingType] = useState(null);
  const [figureDiagnosis, setFigureDiagnosis] = useState(null);
  const [isEndingLoading, setIsEndingLoading] = useState(false);
  const [endingNewsScenes, setEndingNewsScenes] = useState([]);
  const [hasEndingPreparationStarted, setHasEndingPreparationStarted] = useState(false);
  const generatingMilestonesRef = useRef(new Set());
  const endingPreparationRef = useRef(false);
  const endingScrollRef = useRef(null);

  useLayoutEffect(() => {
    if (stage === STAGES.TITLE) setSavedCheckpoint(checkpointStore.read());
  }, [stage]);

  useLayoutEffect(() => {
    if (stage !== STAGES.DAY_GENERATION || !runId) return;
    setCheckpointStatus(checkpointSession.current?.write({
      runId, generationInput, desireAxes, milestoneIndex, handledCheckups,
      additionalDeclarations, milestoneReports,
    }) ?? 'unavailable');
  }, [runId, stage, generationInput, desireAxes, milestoneIndex, handledCheckups,
    additionalDeclarations, milestoneReports, checkpointAttempt]);

  const handleResume = () => {
    const session = checkpointStore.open();
    const saved = session.snapshot;
    if (!saved) {
      setSavedCheckpoint(null);
      return;
    }
    checkpointSession.current = session;
    endingSaveRef.current = null;
    setEndingSaveStatus('idle');
    setRunId(saved.runId);
    setGenerationInput(saved.generationInput);
    setDesireAxes(saved.desireAxes);
    milestonePositionRef.current = saved.milestoneIndex;
    setMilestoneIndex(saved.milestoneIndex);
    setHandledCheckups(saved.handledCheckups);
    setAdditionalDeclarations(saved.additionalDeclarations);
    setMilestoneReports(saved.milestoneReports);
    setStage(STAGES.DAY_GENERATION);
  };

  /** 開いているフォームの送信だけを確定する。無効な宣言ではプレイを初期化しない。 */
  const handleDeclarationSubmit = async (declaration, tone) => {
    if (openingRequestRef.current) return;
    const request = Symbol('opening declaration');
    openingRequestRef.current = request;
    try {
      const nextGenerationInput = createGenerationInput(declaration, tone);
      const result = await mapDesire(nextGenerationInput.declaration);
      if (openingRequestRef.current !== request) return;
      if (result.valid === false) {
        alert("宣言の内容を理解できませんでした。国家の法律や政策として意味のある宣言を入力してください。");
        return;
      }

      milestonePositionRef.current = 0;
      setGenerationInput(nextGenerationInput);
      setMilestoneIndex(0);
      setHandledCheckups([]);
      setAdditionalDeclarations([]);
      setMilestoneReports({});
      setLoadingMilestoneKey(null);
      setEndingNewsScenes([]);
      setHasEndingPreparationStarted(false);
      endingPreparationRef.current = false;
      endingSaveRef.current = null;
      setEndingSaveStatus('idle');
      setRunId(globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);
      setDesireAxes(applyMapping(createInitialMeter(), result, 0));
      setStage(STAGES.DAY_GENERATION);
    } finally {
      if (openingRequestRef.current === request) openingRequestRef.current = null;
    }
  };

  /** 現在までの宣言を踏まえたNEWS/MEMOを生成して節目に保存する。 */
  const generateCurrentMilestoneReport = async (declarations, meter = desireAxes, onCommit) => {
    const milestone = MILESTONES[milestoneIndex];
    if (generatingMilestonesRef.current.has(milestone.key)) return;

    generatingMilestonesRef.current.add(milestone.key);
    setLoadingMilestoneKey(milestone.key);
    try {
      const previousReport = MILESTONES
        .slice(0, milestoneIndex)
        .map((item) => milestoneReports[item.key])
        .filter(Boolean)
        .at(-1);
      const report = await generateBeat({
        declaration: generationInput.declaration,
        milestoneLabel: milestone.label,
        meter,
        previousDeclarations: getPreviousDeclarationTexts(declarations),
        previousEvents: getPreviousMilestoneEvents(
          MILESTONES,
          milestoneReports,
          milestoneIndex,
        ),
        tone: generationInput.tone,
        previousState: previousReport?.collapsePressure,
      });
      const collapseState = advanceCollapseState({
        previousPressure: previousReport?.collapsePressure,
        stateDelta: report.stateDelta,
      });
      const collapseRoute = shouldTriggerNationCollapse(
        collapseState.pressure,
        report.collapseSignals,
      )
        ? determineCollapseRoute(collapseState.pressure, report.collapseSignals)
        : null;

      setMilestoneReports((current) => ({
        ...current,
        [milestone.key]: {
          ...report,
          collapseRisk: collapseState.risk,
          collapsePressure: collapseState.pressure,
          collapseRoute,
          collapseSignals: report.collapseSignals,
          desireAxesSnapshot: { ...meter },
        },
      }));
      onCommit?.();
    } finally {
      generatingMilestonesRef.current.delete(milestone.key);
      setLoadingMilestoneKey((current) => (current === milestone.key ? null : current));
    }
  };

  /** 検診のない節目へ到達した時点で、宣言と過去の流れを使ってレポートを生成する。 */
  useEffect(() => {
    if (stage !== STAGES.DAY_GENERATION || !generationInput || !desireAxes) return;

    const milestone = MILESTONES[milestoneIndex];
    if (
      shouldShowCheckup(milestone, handledCheckups)
      || milestoneReports[milestone.key]
      || loadingMilestoneKey === milestone.key
    ) return;

    generateCurrentMilestoneReport(additionalDeclarations).catch((err) => {
      console.warn('generateCurrentMilestoneReport: failed', err.message);
    });
  }, [
    additionalDeclarations,
    desireAxes,
    generationInput,
    handledCheckups,
    loadingMilestoneKey,
    milestoneIndex,
    milestoneReports,
    stage,
  ]);

  /** 検診とレポートを一緒に確定する。途中で閉じた場合は検診の前から再開する。 */
  const handleCheckup = async (declaration) => {
    if (checkupPendingRef.current || milestonePositionRef.current !== milestoneIndex) return;
    checkupPendingRef.current = true;
    const milestoneKey = MILESTONES[milestoneIndex].key;
    try {
      const prepared = declaration === undefined
        ? null
        : await prepareCheckupDeclaration(milestoneKey, declaration, mapDesire);
      // Only explicit invalidity from the existing mapper rejects a checkup.
      if (declaration !== undefined && !prepared) return false;
      const nextDeclarations = prepared
        ? [...additionalDeclarations, prepared.declaration]
        : additionalDeclarations;
      const nextDesireAxes = prepared
        ? applyMapping(desireAxes, prepared.mapping, Math.min(nextDeclarations.length, 3))
        : moveDesireAxesTowardNeutral(desireAxes);
      await generateCurrentMilestoneReport(nextDeclarations, nextDesireAxes, () => {
        setDesireAxes(nextDesireAxes);
        setAdditionalDeclarations(nextDeclarations);
        setHandledCheckups((current) => completeCheckup(current, milestoneKey));
      });
    } finally {
      checkupPendingRef.current = false;
    }
  };

  /**
   * 選択トーンを反映したエンディングを生成し、結末画面へ進む。
   *
   * @param {string} [forcedEndingType] 50年時点の国の滅亡分岐など、型を強制する場合に指定する。
   */
  const handleFinish = async (forcedEndingType, navigateWhenReady = false) => {
    if (endingPreparationRef.current) return;
    endingPreparationRef.current = true;
    setHasEndingPreparationStarted(true);
    setIsEndingLoading(true);

    const resolvedEndingType = forcedEndingType ?? decideEnding(desireAxes);
    const newsScenes = createEndingNewsScenes(MILESTONES, milestoneReports);
    setEndingNewsScenes(newsScenes);

    try {
      const isCollapseEnding = Boolean(resolvedEndingType?.startsWith('collapse'));
      let meter = desireAxes ?? FALLBACK_FINAL_METER;
      if (desireAxes && isCollapseEnding) {
        meter = extrapolateMissedDeclarations(desireAxes, handledCheckups.length);
      }
      setEndingMeter(meter);
      const match = matchFigure(meter);

      const [ending, diagnosis] = await Promise.all([
        generateEnding({
          declaration: generationInput.declaration,
          endingType: resolvedEndingType,
          meter,
          storyContext: buildEndingStoryContext(MILESTONES, milestoneReports, milestoneIndex),
          previousDeclarations: getPreviousDeclarationTexts(additionalDeclarations),
          tone: generationInput.tone,
        }),
        match
          ? generateFigureDiagnosis({
            figure: match.figure,
            desireAxes: meter,
          }).catch((err) => {
            console.warn('handleFinish: figure diagnosis failed', err.message);
            return null;
          })
          : Promise.resolve(null),
      ]);

      setEndingReport(ending);
      setEndingType(resolvedEndingType);
      setFigureDiagnosis(match && diagnosis ? { figure: match.figure, ...diagnosis } : null);
    } catch (err) {
      console.warn('handleFinish: failed to generate ending', err.message);
    } finally {
      setIsEndingLoading(false);
      if (navigateWhenReady) {
        setStage(newsScenes.length ? STAGES.ENDING_NEWS : STAGES.ENDING);
      }
    }
  };

  useEffect(() => {
    const isFinalMilestone = milestoneIndex === MILESTONES.length - 1;
    const finalReport = MILESTONES.at(-1) && milestoneReports[MILESTONES.at(-1).key];
    if (
      stage === STAGES.DAY_GENERATION
      && isFinalMilestone
      && finalReport
      && !hasEndingPreparationStarted
    ) {
      handleFinish(finalReport.collapseRoute ?? undefined);
    }
  }, [hasEndingPreparationStarted, milestoneIndex, milestoneReports, stage]);

  /** 結末が表示されたら、演出を開くかどうかにかかわらず結果を記録する。 */
  const saveEndingResult = useCallback((retry = false) => {
    if (!runId) return;
    const prior = endingSaveRef.current;
    if (prior?.runId === runId && (!retry || prior.status !== 'failed')) return;
    const attempt = { runId, status: 'saving' };
    endingSaveRef.current = attempt;
    setEndingSaveStatus('saving');
    const session = checkpointSession.current;
    saveResult(createHistoryResult({
      declarationSummary: generationInput?.declaration ?? '',
      additionalDeclarations,
      desireAxes: endingMeter ?? desireAxes ?? FALLBACK_FINAL_METER,
      endingBody: endingReport?.body ?? FALLBACK_ENDING_BODY,
      endingType,
      endingTitle: endingReport?.title ?? FALLBACK_ENDING_HEADLINE,
      figureDiagnosis: figureDiagnosis ?? null,
    }), { requireDurableLocal: true, runId }).then(() => {
      session?.clear(runId);
      if (endingSaveRef.current !== attempt) return;
      attempt.status = 'saved';
      setEndingSaveStatus('saved');
      setSavedCheckpoint(checkpointStore.read());
    }).catch((err) => {
      if (endingSaveRef.current !== attempt) return;
      attempt.status = 'failed';
      setEndingSaveStatus('failed');
      console.warn('saveEndingResult: failed to save result', err.message);
    });
  }, [additionalDeclarations, desireAxes, endingMeter, endingReport, endingType, figureDiagnosis, generationInput, runId]);

  useEffect(() => {
    if (stage === STAGES.ENDING) saveEndingResult();
  }, [saveEndingResult, stage]);

  /** 図鑑への登録はこれまで通り、開示演出が終わったときに行う。 */
  const handleEndingRevealComplete = () => {
    if (endingType?.startsWith('collapse')) {
      unlockCodexEntry('collapse', endingType).catch((err) => {
        console.warn('handleEndingRevealComplete: failed to unlock collapse codex entry', err.message);
      });
    }
  };

  /** エンディング表示後にプレイ状態を初期化してホームへ戻る。 */
  const handleReturnHome = () => {
    if (endingSaveRef.current?.status === 'saving') return;
    endingSaveRef.current = null;
    setEndingSaveStatus('idle');
    milestonePositionRef.current = null;
    setRunId(null);
    setEndingMeter(null);
    setGenerationInput(null);
    setDesireAxes(null);
    setMilestoneIndex(0);
    setHandledCheckups([]);
    setAdditionalDeclarations([]);
    setMilestoneReports({});
    setLoadingMilestoneKey(null);
    setEndingReport(null);
    setEndingType(null);
    setFigureDiagnosis(null);
    setIsEndingLoading(false);
    setEndingNewsScenes([]);
    setHasEndingPreparationStarted(false);
    endingPreparationRef.current = false;
    setStage(STAGES.TITLE);
  };

  let screen;

  switch (stage) {
    case STAGES.DECLARATION:
      screen = (
        <DeclarationForm
          onBack={() => {
            openingRequestRef.current = null;
            setStage(STAGES.TITLE);
          }}
          onSubmit={handleDeclarationSubmit}
        />
      );
      break;
    case STAGES.HISTORY:
      screen = (
        <History
          onBack={() => setStage(STAGES.TITLE)}
          onSelect={(result) => {
            setSelectedHistoryResult(result);
            setStage(STAGES.HISTORY_DETAIL);
          }}
        />
      );
      break;
    case STAGES.HISTORY_DETAIL:
      screen = (
        <HistoryDetail
          onBack={() => setStage(STAGES.HISTORY)}
          result={selectedHistoryResult}
        />
      );
      break;
    case STAGES.DAY_GENERATION: {
      const milestone = MILESTONES[milestoneIndex];
      const showCheckup = shouldShowCheckup(milestone, handledCheckups);
      const visibleAdditionalDeclarations = getVisibleAdditionalDeclarations(
        additionalDeclarations,
        MILESTONES,
        milestoneIndex,
      );
      const collapseRoute = milestoneReports[milestone.key]?.collapseRoute;
      const nextMilestone = MILESTONES[milestoneIndex + 1];
      const isFinalMilestone = !nextMilestone;
      const isPreparingEnding = isFinalMilestone
        && (!hasEndingPreparationStarted || isEndingLoading);
      const isReportLoading = isMilestoneReportPending({
        isLoading: loadingMilestoneKey === milestone.key,
        showCheckup,
        report: milestoneReports[milestone.key],
      });
      const canNavigate = () => !showCheckup && !isReportLoading && !isPreparingEnding && !isEndingLoading
        && !checkupPendingRef.current && !generatingMilestonesRef.current.has(milestone.key)
        && milestonePositionRef.current === milestoneIndex;
      const moveMilestone = (index) => {
        if (!canNavigate() || !MILESTONES[index]) return;
        // Update synchronously so a second click on the old screen cannot skip a milestone.
        milestonePositionRef.current = index;
        setMilestoneIndex(index);
      };

      screen = (
        <DayGenerationScreen
          declaration={generationInput?.declaration ?? ''}
          milestone={milestone}
          previousMilestone={MILESTONES[milestoneIndex - 1]}
          nextMilestone={nextMilestone}
          onPrevious={() => moveMilestone(milestoneIndex - 1)}
          onNext={() => {
            if (!canNavigate()) return;
            playSoundEffect('advance');
            moveMilestone(milestoneIndex + 1);
          }}
          onFinish={() => {
            if (!canNavigate()) return;
            milestonePositionRef.current = null;
            if (isFinalMilestone && hasEndingPreparationStarted) {
              setStage(endingNewsScenes.length ? STAGES.ENDING_NEWS : STAGES.ENDING);
              return;
            }
            handleFinish(collapseRoute ?? undefined, true);
          }}
          isFinishing={isEndingLoading}
          isPreparingEnding={isPreparingEnding}
          isCollapsePending={Boolean(collapseRoute)}
          showCheckup={showCheckup}
          additionalDeclarations={visibleAdditionalDeclarations}
          onSkipCheckup={() => handleCheckup()}
          onSubmitAdditionalDeclaration={handleCheckup}
          checkpointStatus={checkpointStatus}
          onRetryCheckpoint={() => setCheckpointAttempt((count) => count + 1)}
          report={milestoneReports[milestone.key]}
          isReportLoading={isReportLoading}
        />
      );
      break;
    }
    case STAGES.ENDING: {
      const returnDisabled = endingSaveStatus === 'idle' || endingSaveStatus === 'saving';
      screen = (
        <DestinationPlaceholder
          eyebrow="FINAL REPORT"
          scrollViewRef={endingScrollRef}
          title="世界の結末"
        >
          <View style={styles.checkpointNotice}>
            <Text accessibilityLiveRegion="polite" style={styles.checkpointText}>
              {endingSaveStatus === 'saved'
                ? '記録庫に保存しました。'
                : endingSaveStatus === 'failed'
                  ? '記録庫に保存できませんでした。画面を閉じる前に再試行してください。'
                  : '記録庫に保存中…'}
            </Text>
            {endingSaveStatus === 'failed' ? (
              <Pressable accessibilityRole="button" onPress={() => saveEndingResult(true)} style={styles.checkpointRetry}>
                <Text style={styles.checkpointText}>結果の保存を再試行</Text>
              </Pressable>
            ) : null}
          </View>
          <EndingReveal
            body={endingReport?.body ?? FALLBACK_ENDING_BODY}
            enableCollapseIntro
            endingType={endingType}
            figureDiagnosis={figureDiagnosis}
            finalMeter={endingMeter ?? desireAxes ?? FALLBACK_FINAL_METER}
            headline={endingReport?.title ?? FALLBACK_ENDING_HEADLINE}
            onRevealComplete={handleEndingRevealComplete}
            onReturnHome={handleReturnHome}
            returnDisabled={returnDisabled}
            scrollViewRef={endingScrollRef}
          />
        </DestinationPlaceholder>
      );
      break;
    }
    case STAGES.ENDING_NEWS:
      screen = (
        <EndingNews
          audioUri={null}
          narrationError={null}
          onComplete={() => setStage(STAGES.ENDING)}
          scenes={endingNewsScenes}
        />
      );
      break;
    case STAGES.CODEX:
      screen = (
        <Codex onBack={() => setStage(STAGES.TITLE)} />
      );
      break;
    default:
      screen = (
        <TitleScreen
          onResume={savedCheckpoint ? handleResume : undefined}
          onOpenCodex={() => setStage(STAGES.CODEX)}
          onStart={() => {
            checkpointSession.current = checkpointStore.open();
            setStage(STAGES.DECLARATION);
          }}
          onOpenHistory={() => {
            setSelectedHistoryResult(null);
            setStage(STAGES.HISTORY);
          }}
        />
      );
  }

  return (
    <>
      {screen}
      <StatusBar style="light" />
    </>
  );
}

const styles = StyleSheet.create({
  checkpointNotice: {
    width: '100%', maxWidth: 520, padding: 12, marginBottom: 12,
    borderWidth: 1, borderColor: '#b9985a', backgroundColor: '#27201a',
  },
  checkpointText: { color: '#f3eee4', fontSize: 14, lineHeight: 21 },
  checkpointRetry: { alignSelf: 'flex-start', paddingVertical: 8, marginTop: 4 },
  stickyNavigationBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    paddingHorizontal: 32,
    paddingBottom: 20,
  },
  stickyNavigationInner: {
    width: '100%',
    maxWidth: 520,
  },
  destinationContent: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    paddingBottom: 140,
  },
  eyebrow: {
    marginBottom: 12,
    color: '#b9985a',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 3,
  },
  destinationTitle: {
    color: '#f3eee4',
    fontSize: 32,
    fontWeight: '700',
    letterSpacing: 2,
  },
  declarationBlock: {
    marginVertical: 24,
    alignItems: 'center',
  },
  destinationDeclaration: {
    maxWidth: 320,
    color: '#a9a39a',
    fontSize: 15,
    lineHeight: 24,
    textAlign: 'center',
  },
  additionalDeclaration: {
    marginTop: 6,
    maxWidth: 520,
    color: '#d8c9aa',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 22,
    textAlign: 'center',
  },
});
