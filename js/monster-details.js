import { escapeHtml, formatCount } from "./format.js";

// 옛 명중 공식(2026-12-26 사용자 확인 [진술]): 필요 명중 = (55 + 2 × 레벨 차이) × 몬스터 회피 ÷ 15.
// 저장된 필요 명중은 같은 레벨 기준 회피 × 3.666 이라 회피 = 필요 명중 ÷ 3.666,
// 내 레벨이 낮으면 1레벨마다 회피 × 2/15 씩 더 필요하다(관리자가 적은 레벨당 증가가 있으면 그 값).
export const ACCURACY_PER_AVOID = 3.666;

export function accuracyPerLevel(row) {
  if (row.accuracy_per_level != null) return Number(row.accuracy_per_level);
  if (row.required_accuracy == null) return null;
  return (Number(row.required_accuracy) / ACCURACY_PER_AVOID) * 2 / 15;
}

export function neededMonsterAccuracy(row, myLevel) {
  if (myLevel == null || row.required_accuracy == null) return null;
  const reference = row.accuracy_reference_level ?? row.level;
  if (reference == null) return null;
  const gap = Math.max(0, reference - myLevel);
  const raw = Number(row.required_accuracy) + gap * (gap > 0 ? accuracyPerLevel(row) : 0);
  return Math.ceil(Math.round(raw * 1e6) / 1e6);
}

// 필요 명중 칸: 왼쪽은 몬스터 기준 레벨 값, 점선 오른쪽은 내 레벨 기준 값(2026-12-26 사용자 요청: 레벨만 넣으면 필요 명중만 보여 줌).
function accuracyCell(row, myLevel) {
  const reference = row.accuracy_reference_level ?? row.level;
  const base = row.required_accuracy == null ? `<span class="mo-muted">미제공</span>` : escapeHtml(formatCount(row.required_accuracy));
  const need = neededMonsterAccuracy(row, myLevel);
  const per = accuracyPerLevel(row);
  const mine = myLevel == null
    ? `<dt>내 레벨 필요 명중</dt><dd><button type="button" class="mo-acc-ask" data-focus-my-level>내 레벨 적기 <span aria-hidden="true">↖</span></button></dd>`
    : `<dt>Lv.${escapeHtml(String(myLevel))} 필요 명중</dt><dd data-my-accuracy>${need == null ? `<span class="mo-muted">미제공</span>` : escapeHtml(formatCount(need))}</dd>`;
  const hint = !per || row.required_accuracy == null ? "" : `<small class="mo-acc-per">레벨이 낮으면 1레벨마다 +${escapeHtml(formatCount(Math.round(per * 1000) / 1000))}</small>`;
  return `<div class="mo-acc-cell"><div><dt>${reference == null ? "기준 레벨 미제공" : `Lv.${escapeHtml(String(reference))}`} 필요 명중</dt><dd>${base}</dd>${hint}</div><div class="mo-acc-mine">${mine}</div></div>`;
}

export function monsterCombatFacts(row, myLevel = null) {
  const fields = [["MP", row.mp],
    ["물리 공격력", row.physical_attack], ["마법 공격력", row.magic_attack], ["물리 방어력", row.physical_defense], ["마법 방어력", row.magic_defense],
    ["이동속도", row.movement_speed], ["넉백 기준 피해량", row.knockback_damage], ["메소", row.meso_value]];
  return `<dl class="mo-combat-grid">${accuracyCell(row, myLevel)}${fields.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${value == null ? `<span class="mo-muted">미제공</span>` : escapeHtml(formatCount(value))}</dd></div>`).join("")}</dl>`;
}
