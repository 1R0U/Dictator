// ログイン中はSupabase、未ログイン時は端末内に結果を保存する。
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createHistoryClient, supabase } from '../lib/supabase';

const STORAGE_KEY = '@dictator/history';
const MAX_ENTRIES = 20;

async function readLocalEntries(durable = false) {
  const raw = await (durable ? AsyncStorage.getDurableItem(STORAGE_KEY) : AsyncStorage.getItem(STORAGE_KEY));
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

function appendResult(entries, result, runId) {
  const existing = runId ? entries.find((entry) => entry?.runId === runId) : null;
  if (existing) return { entries, result: existing };
  const entry = { ...result, ...(runId ? { runId } : {}), savedAt: new Date().toISOString() };
  return { entries: [...entries, entry].slice(-MAX_ENTRIES), result: entry };
}

async function appendLocalEntry(result, requireDurableLocal, runId) {
  if (requireDurableLocal) {
    return AsyncStorage.updateDurableItem(STORAGE_KEY, (raw) => {
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) throw new Error('Saved history is not an array');
      const next = appendResult(parsed, result, runId);
      return { value: next.entries === parsed ? undefined : JSON.stringify(next.entries), result: next.result };
    });
  }
  const next = appendResult(await readLocalEntries(), result, runId);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next.entries));
  return next.result;
}

async function getHistoryUser() {
  if (!supabase) return null;
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!session) return null;
  const accessToken = session.access_token;
  const { data: { user }, error } = await supabase.auth.getUser(accessToken);
  if (error) throw error;
  if (!user) throw new Error('Unable to verify history owner');
  return { id: user.id, accessToken };
}

async function saveToSupabase(entry, user) {
  const client = createHistoryClient(user.accessToken);
  const { error } = await client.from('game_results').insert({
    user_id: user.id,
    declaration_summary: entry.declarationSummary ?? '',
    desire_axes: entry.desireAxes ?? {},
    desire_scale_version: entry.desireScaleVersion ?? null,
    figure_diagnosis: entry.figureDiagnosis ?? null,
    ending_type: entry.endingType ?? '',
    ending_headline: entry.endingTitle ?? '',
    ending_body: entry.endingBody ?? '',
    additional_declarations: entry.additionalDeclarations ?? [],
  });
  if (error) throw error;
}

let saveQueue = Promise.resolve();

export function saveResult(result, { requireDurableLocal = false, runId } = {}) {
  // Bind verification to the captured session before waiting for earlier saves.
  const historyUser = getHistoryUser();
  // Observe early failures while queued; the original promise still rejects below.
  historyUser.catch(() => {});
  const run = saveQueue.then(async () => {
    const user = await historyUser;
    if (!user) return appendLocalEntry(result, requireDurableLocal, runId);
    const entry = { ...result, savedAt: new Date().toISOString() };
    await saveToSupabase(entry, user);
    return entry;
  });
  saveQueue = run.catch(() => {});
  return run;
}

export async function loadResults() {
  await saveQueue;
  const user = await getHistoryUser();
  if (!user) {
    const entries = await readLocalEntries(true);
    return entries.reverse();
  }
  const { data, error } = await createHistoryClient(user.accessToken)
    .from('game_results')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(MAX_ENTRIES);
  if (error) throw error;
  return (data ?? []).map((row) => ({
    declarationSummary: row.declaration_summary,
    desireAxes: row.desire_axes,
    desireScaleVersion: row.desire_scale_version,
    figureDiagnosis: row.figure_diagnosis,
    endingType: row.ending_type,
    endingTitle: row.ending_headline,
    endingBody: row.ending_body,
    additionalDeclarations: row.additional_declarations,
    savedAt: row.created_at,
  }));
}
