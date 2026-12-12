// 퀘스트 화면들이 함께 쓰는 내 캐릭터 목록·깬 퀘스트(sql/090)와 "받을 수 있는 캐릭터" 판정.
// 퀘스트 정보(js/pages/quest-catalog.js)와 돈 되는 퀘스트(js/pages/money-quests.js)가 같은 기준을 쓴다.
import { getSupabase } from "./supabase-client.js";
import { questForJob, questJobIds } from "./quest-job-filter.js";
import { isLoggedIn } from "./session.js";
import { attachFaceUrls, missingFaceColumn } from "./character-face.js";
import { loadMainCharacter, mainCharacterId } from "./profile.js";

const missingTable = error => error?.code === "42P01" || error?.code === "PGRST205" || /character_catalog_quests|schema cache|does not exist/i.test(error?.message || "");

// 내 캐릭터(대표 → 레벨 높은 순). 로그인 전이면 빈 목록.
export async function loadCharacters() {
  if (!isLoggedIn()) return { list: [] };
  const supabase = await getSupabase();
  let result = await supabase.from("characters").select("id, name, level, job, job_id, face_path, jobs(name, color, color_dark)");
  if (result.error && missingFaceColumn(result.error)) result = await supabase.from("characters").select("id, name, level, job, job_id, jobs(name, color, color_dark)");
  if (result.error) return { list: [], error: result.error };
  const list = result.data ?? [];
  await Promise.all([attachFaceUrls(supabase, list), loadMainCharacter()]);
  const mainId = mainCharacterId();
  list.sort((a, b) => Number(b.id === mainId) - Number(a.id === mainId) || (b.level ?? 0) - (a.level ?? 0) || String(a.name).localeCompare(String(b.name), "ko"));
  for (const c of list) c.questIds = questJobIds(c.job_id);
  // 캐릭터마다 깬 퀘스트 번호(090 실행 전이면 표가 없어 null). 줄마다 캐릭터 칩의 체크 상태로 쓴다.
  const done = await supabase.from("character_catalog_quests").select("character_id, quest_source_id").limit(50000);
  const sets = new Map();
  for (const row of done.data ?? []) (sets.get(row.character_id) ?? sets.set(row.character_id, new Set()).get(row.character_id)).add(Number(row.quest_source_id));
  return { list, sets: done.error ? null : sets, tableReady: !done.error || !missingTable(done.error) };
}

// 이 퀘스트를 받을 수 있는 내 캐릭터(레벨이 최소~최대 안, 직업이 맞음). 레벨을 모르면 뺀다.
export const eligible = (q, list) => list.filter(c => c.level != null && (q.min_level == null || c.level >= q.min_level) && (q.max_level == null || c.level <= q.max_level) && questForJob(q, c.questIds));
