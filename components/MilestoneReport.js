import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { setAudioModeAsync } from 'expo-audio';
import * as Speech from 'expo-speech';

import PressableScale from './PressableScale';
import { getCollapseWarning } from '../game/collapseWarning';
import {
  REPORT_STATUS,
  SPEECH_MODE_OFF,
  getReportStatus,
  getNextSpeechMode,
} from '../game/milestoneReport';

// iOSは本体のサイレントスイッチがONだと既定で読み上げも無音になるため、
// サイレント時でも再生されるようアプリ読み込み時に一度だけ設定する。
setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});

// Chromeはcancel()直後にspeak()すると発話が無音のまま失われることがあるため、一拍空けて再開する。
const SPEECH_RESTART_DELAY_MS = 50;

/**
 * 節目ごとのニュースと必要に応じた情勢警報を表示する。
 *
 * @param {Object} props
 * @param {string} props.milestoneLabel 節目の表示名。
 * @param {string} [props.headline] generateBeatが返したニュース見出し。
 * @param {string} props.news generateBeatが返したニュース本文。
 * @param {Object} [props.collapsePressure] 非公開の国家状態6指標。
 * @param {Function} [props.onPrevious] 前の節目へ戻る処理。
 * @param {string} [props.previousLabel] 戻るボタンのラベル。
 * @param {Function} [props.onNext] 次の節目へ進む処理。
 * @param {string} [props.nextLabel] 次へボタンのラベル。
 * @param {boolean} [props.isFinal] 最後の節目かどうか。
 * @param {boolean} [props.isLoading] generateBeat呼び出し中かどうか。trueの間はローディング表示に差し替える。
 * @param {boolean} [props.isFallback] #11のタイムアウト・フォールバック機構がフォールバック本文を返したかどうか。
 * @param {boolean} [props.hideNavigation] trueの場合、内蔵の前/次ナビゲーションを描画しない（呼び出し側が別途MilestoneNavigationを表示する場合に使う）。
 */
export default function MilestoneReport({
  milestoneLabel,
  headline,
  news,
  collapsePressure,
  onPrevious,
  previousLabel = '前の節目へ戻る',
  onNext,
  nextLabel = '次の節目へ',
  isFinal = false,
  isLoading = false,
  isFallback = false,
  hideNavigation = false,
}) {
  const collapseWarning = getCollapseWarning(collapsePressure);
  const status = getReportStatus({ isLoading, isFallback });
  const [speechMode, setSpeechMode] = useState(SPEECH_MODE_OFF);
  const speechRestartTimeoutRef = useRef(null);
  const speechSessionRef = useRef(0);
  const [scrollMetrics, setScrollMetrics] = useState({ containerHeight: 0, contentHeight: 0, scrollY: 0 });
  const canScrollBody = scrollMetrics.contentHeight > scrollMetrics.containerHeight + 1;
  const scrollThumbHeight = canScrollBody
    ? Math.min(
        scrollMetrics.containerHeight,
        Math.max(24, (scrollMetrics.containerHeight / scrollMetrics.contentHeight) * scrollMetrics.containerHeight),
      )
    : 0;
  const scrollThumbTrackSpace = Math.max(0, scrollMetrics.containerHeight - scrollThumbHeight);
  const scrollThumbTop = canScrollBody
    ? Math.min(
        scrollThumbTrackSpace,
        Math.max(
          0,
          (scrollMetrics.scrollY / (scrollMetrics.contentHeight - scrollMetrics.containerHeight)) *
            scrollThumbTrackSpace,
        ),
      )
    : 0;

  const stopSpeaking = async () => {
    speechSessionRef.current += 1; // 発話中に途中で切り替えた場合、古い発話のコールバックが後から状態を上書きしないようにする
    if (speechRestartTimeoutRef.current) {
      clearTimeout(speechRestartTimeoutRef.current);
      speechRestartTimeoutRef.current = null;
    }
    await Speech.stop();
    setSpeechMode(SPEECH_MODE_OFF);
  };

  useEffect(() => {
    stopSpeaking();
    setScrollMetrics((current) => ({ ...current, scrollY: 0 }));
  }, [milestoneLabel]);

  useEffect(() => () => stopSpeaking(), []);

  const speak = async (rate) => {
    await stopSpeaking(); // Androidはspeak()がQUEUE_ADDのため、前の発話の停止を待ってから次を予約する
    const session = ++speechSessionRef.current;
    setSpeechMode(rate);
    speechRestartTimeoutRef.current = setTimeout(() => {
      speechRestartTimeoutRef.current = null;
      if (speechSessionRef.current !== session) return; // 待機中にさらに切り替えられていたら発話しない
      Speech.speak(news, {
        language: 'ja-JP',
        rate,
        onDone: () => {
          if (speechSessionRef.current === session) setSpeechMode(SPEECH_MODE_OFF);
        },
        onStopped: () => {
          if (speechSessionRef.current === session) setSpeechMode(SPEECH_MODE_OFF);
        },
        onError: (error) => {
          console.warn('MilestoneReport speech error:', error);
          if (speechSessionRef.current === session) setSpeechMode(SPEECH_MODE_OFF);
        },
      });
    }, SPEECH_RESTART_DELAY_MS);
  };

  const handleCycleSpeech = () => {
    const nextMode = getNextSpeechMode(speechMode);
    if (nextMode === SPEECH_MODE_OFF) {
      stopSpeaking();
    } else {
      speak(nextMode);
    }
  };

  const speechLabel = speechMode === SPEECH_MODE_OFF ? '読み上げなし' : `×${speechMode}`;

  return (
    <View style={styles.container}>
      {status === REPORT_STATUS.LOADING ? (
        <View accessibilityLiveRegion="polite" style={styles.loading}>
          <ActivityIndicator color="#b9985a" size="large" />
          <Text style={styles.loadingText}>{milestoneLabel}の情報を集めています…</Text>
        </View>
      ) : (
        <>
          {status === REPORT_STATUS.FALLBACK ? (
            <Text accessibilityLiveRegion="polite" style={styles.fallbackNotice}>
              通信状況により、代替の速報を表示しています
            </Text>
          ) : null}
          <View accessibilityLiveRegion="polite" style={styles.report}>
            <View style={styles.reportHeader}>
              <Text style={styles.badge}>DICTATOR TIMES</Text>
              <Text style={styles.milestone}>{milestoneLabel}</Text>
            </View>
            <View style={styles.headingRule} />
            <Text accessibilityRole="header" style={headline ? styles.heading : styles.headingFallback}>
              {headline || '国家からの最新報道'}
            </Text>
            <View style={styles.speechControls}>
              <PressableScale
                accessibilityLabel={`読み上げ: ${speechLabel}。タップで切り替え`}
                accessibilityRole="button"
                glowColor="#d8c9aa"
                onPress={handleCycleSpeech}
                style={({ pressed }) => [styles.speechButton, pressed && styles.pressed]}
              >
                <Text style={styles.speechButtonText}>
                  {speechMode === SPEECH_MODE_OFF ? '' : '▶ '}
                  {speechLabel}
                </Text>
              </PressableScale>
            </View>
            <View style={styles.rule} />
            <View style={styles.bodyScrollWrap}>
              <ScrollView
                key={milestoneLabel}
                nestedScrollEnabled
                onContentSizeChange={(_width, height) => (
                  setScrollMetrics((current) => ({ ...current, contentHeight: height }))
                )}
                onLayout={(e) => {
                  const height = e.nativeEvent.layout.height;
                  setScrollMetrics((current) => ({ ...current, containerHeight: height }));
                }}
                onScroll={(e) => {
                  const y = e.nativeEvent.contentOffset.y;
                  setScrollMetrics((current) => ({ ...current, scrollY: y }));
                }}
                scrollEventThrottle={16}
                showsVerticalScrollIndicator={false}
                style={styles.bodyScroll}
                contentContainerStyle={styles.bodyScrollContent}
              >
                <Text style={styles.body}>{news}</Text>
              </ScrollView>
              {canScrollBody ? (
                <View style={styles.scrollTrack}>
                  <View
                    style={[
                      styles.scrollThumb,

                      { height: scrollThumbHeight, top: scrollThumbTop },
                    ]}
                  />
                </View>
              ) : null}
            </View>
          </View>
          {collapseWarning ? (
            <View accessibilityLiveRegion="polite" style={styles.warning}>
              <Text style={styles.warningTitle}>情勢警報</Text>
              <Text style={styles.warningBody}>{collapseWarning.message}</Text>
            </View>
          ) : null}
        </>
      )}
      {!hideNavigation ? (
        <MilestoneNavigation
          isFinal={isFinal}
          nextLabel={nextLabel}
          onNext={onNext}
          onPrevious={onPrevious}
          previousLabel={previousLabel}
        />
      ) : null}
    </View>
  );
}

/**
 * 前/次の節目へ移動するナビゲーションボタン。MilestoneReport内蔵の他、
 * スクロール外の固定バーとしても呼び出せるよう単独で公開する。
 *
 * @param {Object} props
 * @param {Function} [props.onPrevious] 前の節目へ戻る処理。
 * @param {string} [props.previousLabel] 戻るボタンのラベル。
 * @param {Function} [props.onNext] 次の節目へ進む処理。
 * @param {string} [props.nextLabel] 次へボタンのラベル。
 * @param {boolean} [props.isFinal] 最後の節目かどうか。
 */
export function MilestoneNavigation({
  onPrevious,
  previousLabel,
  onNext,
  nextLabel,
  nextDisabled = false,
  previousDisabled = false,
  isFinal = false,
}) {
  return (
    <>
      {onPrevious || onNext ? (
        <View style={styles.navigation}>
          {onPrevious ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityState={{ disabled: previousDisabled }}
              disabled={previousDisabled}
              glowColor="#8e8982"
              onPress={onPrevious}
              style={({ pressed }) => [
                styles.navigationButton,
                styles.previousButton,
                previousDisabled && styles.disabledNavigationButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.previousArrow}>←</Text>
              <Text style={styles.previousButtonText}>{previousLabel}</Text>
            </PressableScale>
          ) : null}
          {onNext ? (
            <PressableScale
              accessibilityRole="button"
              accessibilityState={{ disabled: nextDisabled }}
              disabled={nextDisabled}
              flashy
              glowColor="#b9985a"
              onPress={onNext}
              style={({ pressed }) => [
                styles.navigationButton,
                styles.nextButton,
                nextDisabled && styles.disabledNavigationButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.nextButtonText}>{nextLabel}</Text>
              <Text style={styles.nextArrow}>→</Text>
            </PressableScale>
          ) : null}
        </View>
      ) : null}
      {isFinal ? (
        <Text style={styles.finalMilestone}>最後の節目に到達しました</Text>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    maxWidth: 520,
  },
  pressed: {
    opacity: 0.7,
  },
  loading: {
    minHeight: 300,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    borderWidth: 1,
    borderColor: '#38353a',
    backgroundColor: '#111114',
  },
  loadingText: {
    color: '#d8c9aa',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1,
    textAlign: 'center',
  },
  fallbackNotice: {
    marginBottom: 10,
    padding: 10,
    color: '#d98b8f',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    textAlign: 'center',
    borderWidth: 1,
    borderColor: '#7e2024',
    backgroundColor: '#1c1315',
  },
  speechControls: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 4,
  },
  speechButton: {
    minHeight: 44,
    paddingHorizontal: 6,
    justifyContent: 'center',
  },
  speechButtonText: { color: '#5d302e', fontSize: 12, fontWeight: '800' },
  report: {
    padding: 20,
    borderWidth: 1,
    borderColor: '#b9985a',
    backgroundColor: '#eee6d6',
  },
  reportHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  badge: {
    color: '#7e2024',
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 2,
  },
  milestone: {
    color: '#625e58',
    fontSize: 11,
    fontWeight: '700',
  },
  headingRule: {
    marginTop: 18,
    height: 1,
    backgroundColor: '#b9985a',
    opacity: 0.6,
  },
  heading: {
    color: '#171316',
    fontSize: 24,
    fontWeight: '900',
    lineHeight: 32,
    marginTop: 16,
  },
  headingFallback: {
    color: '#171316',
    fontSize: 19,
    fontWeight: '800',
    lineHeight: 26,
    marginTop: 16,
  },
  rule: {
    width: 48,
    height: 3,
    marginBottom: 14,
    backgroundColor: '#7e2024',
  },
  bodyScrollWrap: {
    position: 'relative',
  },
  bodyScroll: {
    maxHeight: 320,
  },
  bodyScrollContent: {
    paddingRight: 14,
    paddingBottom: 4,
  },
  scrollTrack: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(0, 0, 0, 0.08)',
    pointerEvents: 'none',
  },
  scrollThumb: {
    position: 'absolute',
    right: 0,
    width: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
  },
  body: {
    color: '#302d29',
    fontSize: 16,
    lineHeight: 28,
  },
  warning: {
    marginTop: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#7e2024',
    backgroundColor: '#1c1315',
  },
  warningTitle: { color: '#efa6aa', fontSize: 12, fontWeight: '800' },
  warningBody: { color: '#f3eee4', fontSize: 13, lineHeight: 20, marginTop: 4 },
  navigation: {
    marginTop: 16,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
  },
  navigationButton: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
    elevation: 6,
  },
  previousButton: {
    borderWidth: 1,
    borderColor: '#625e58',
    backgroundColor: '#17171a',
  },
  previousButtonText: {
    color: '#d8c9aa',
    fontSize: 12,
    fontWeight: '800',
  },
  previousArrow: {
    color: '#d8c9aa',
    fontSize: 20,
    fontWeight: '700',
  },
  nextButton: {
    backgroundColor: '#b9985a',
  },
  disabledNavigationButton: {
    opacity: 0.42,
  },
  nextButtonText: {
    color: '#111114',
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 1,
  },
  nextArrow: {
    color: '#111114',
    fontSize: 20,
    fontWeight: '700',
  },
  finalMilestone: {
    marginTop: 20,
    color: '#b9985a',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textAlign: 'center',
  },
});
