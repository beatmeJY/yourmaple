// 돈 되는 퀘스트 목록 저장(sql/116 money_quests). 퀘스트 정보 화면의 ☆ 버튼과 돈 되는 퀘스트 화면이 함께 쓴다.
import { getSupabase } from "./supabase-client.js";
import { isLoggedIn } from "./session.js";

const missingTable = error => error?.code === "42P01" || error?.code === "PGRST205" || /money_quests|schema cache|does not exist/i.test(error?.message || "");

let cache = null; // { rows, ready } 이 화면 동안 기억(☆ 버튼 표시용)

// rows: [{ quest_source_id, profit(BigInt|null), minutes(number|null), sort_order, created_at }], ready: 116 표가 있는지
export async function loadMoneyQuests({ fresh = false } = {}) {
  if (!isLoggedIn()) return { rows: [], ready: false, guest: true };
  if (cache && !fresh) return cache;
  const supabase = await getSupabase();
  const result = await supabase.from("money_quests").select("quest_source_id, profit, minutes, sort_order, created_at").order("created_at", { ascending: true });
  if (result.error) return { rows: [], ready: !missingTable(result.error), error: result.error };
  const rows = (result.data ?? []).map(row => ({
    quest_source_id: Number(row.quest_source_id),
    profit: row.profit == null ? null : BigInt(row.profit),
    minutes: row.minutes == null ? null : Number(row.minutes),
    sort_order: row.sort_order ?? 0,
    created_at: row.created_at,
  }));
  cache = { rows, ready: true };
  return cache;
}

export const isMoneyQuest = sid => !!cache?.rows.some(row => row.quest_source_id === Number(sid));
// 수익·시간을 적어 둔 줄인지(☆ 로 뺄 때 물어보려고)
export const moneyQuestHasValues = sid => !!cache?.rows.some(row => row.quest_source_id === Number(sid) && (row.profit != null || row.minutes != null));

export async function addMoneyQuest(sid) {
  const supabase = await getSupabase();
  const result = await supabase.from("money_quests").insert({ quest_source_id: Number(sid) });
  if (result.error && result.error.code !== "23505") return { error: result.error };
  if (cache && !isMoneyQuest(sid)) cache.rows.push({ quest_source_id: Number(sid), profit: null, minutes: null, sort_order: 0, created_at: new Date().toISOString() });
  return {};
}

export async function removeMoneyQuest(sid) {
  const supabase = await getSupabase();
  const result = await supabase.from("money_quests").delete().eq("quest_source_id", Number(sid));
  if (result.error) return { error: result.error };
  if (cache) cache.rows = cache.rows.filter(row => row.quest_source_id !== Number(sid));
  return {};
}

// patch: { profit?: BigInt|null, minutes?: number|null }
export async function updateMoneyQuest(sid, patch) {
  const supabase = await getSupabase();
  const body = {};
  if ("profit" in patch) body.profit = patch.profit == null ? null : patch.profit.toString();
  if ("minutes" in patch) body.minutes = patch.minutes;
  const result = await supabase.from("money_quests").update(body).eq("quest_source_id", Number(sid));
  if (result.error) return { error: result.error };
  const row = cache?.rows.find(item => item.quest_source_id === Number(sid));
  if (row) Object.assign(row, patch);
  return {};
}
