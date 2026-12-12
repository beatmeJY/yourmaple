import { getSupabase } from "./supabase-client.js";
export async function loadRecommendations(all = false) {
  const client = await getSupabase();
  const result = await client.rpc("money_quest_recommendations_list", { p_all: all });
  const missing = result.error && (/PGRST202|42883/.test(result.error.code || "") || /Could not find the function|does not exist/.test(result.error.message || ""));
  return { rows: result.data || [], ready: !missing, error: result.error };
}
export async function saveRecommendation(row) {
  const client = await getSupabase();
  return client.rpc("money_quest_recommendation_save", {
    p_quest_source_id: Number(row.quest_source_id), p_enabled: row.enabled,
    p_note: row.note, p_sort_order: Number(row.sort_order), p_revision: row.revision || 0,
  });
}
