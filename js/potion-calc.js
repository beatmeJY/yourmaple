// 물약 효율 계산. 화면(js/pages/potions.js)과 분리해 검사한다(js/potion-calc.check.mjs).
// 효율 = 가격 ÷ 회복량 = 1 회복당 메소(작을수록 좋다). 가격이 작은 정수라 Number로 계산한다.

// 나이트로드 알케미스트(2026-12-12 사용자 요청): 고정량 물약만 50% 더 회복한다(% 물약은 그대로). 소수점은 버린다.
export const ALCHEMIST_RATE = 1.5;

/** 한 개 회복량. % 물약은 최대치를 알아야 하고(없으면 null), 최대치의 %와 고정량 중 작은 쪽. alchemist 면 고정량 ×1.5. */
export function recoverOf(potion, kind, max = {}, alchemist = false) {
  const flat = potion[kind];
  if (flat) return alchemist ? Math.floor(flat * ALCHEMIST_RATE) : flat;
  const pct = potion[`${kind}Pct`];
  if (!pct) return 0;
  const limit = Number(max[kind]);
  if (!Number.isFinite(limit) || limit <= 0) return null;
  return Math.min(Math.floor((limit * pct) / 100), potion[`${kind}Cap`]);
}

/**
 * 살 곳: 일반 상점·묘묘(켰을 때)·거래소(적었을 때) 중 가장 싼 곳. 같으면 상점 → 묘묘 → 거래소 순.
 * market: 그 물약의 거래소 가격(없으면 null). source = "shop" | "myo" | "market", 가격이 하나도 없으면 price null.
 * same = 묘묘도 상점과 같은 값에 판다(묘묘를 켰을 때만).
 */
export function shopOf(potion, useMyo, market = null) {
  const options = [];
  if (potion.price) options.push({ source: "shop", price: potion.price });
  if (useMyo && potion.myo != null) options.push({ source: "myo", price: potion.myo });
  if (market > 0) options.push({ source: "market", price: market });
  const best = options.reduce((low, option) => (!low || option.price < low.price ? option : low), null);
  return {
    price: best?.price ?? null,
    source: best?.source ?? null,
    myo: best?.source === "myo",
    market: best?.source === "market",
    same: useMyo && potion.myo != null && potion.myo === potion.price,
  };
}

/**
 * 순위표. alchemist = 나이트로드 알케미스트(고정량 물약 ×1.5). tab: "hp" | "mp" | "both"(둘 다 회복하는 것만, HP+MP 합으로).
 * HP·MP 탭에서는 숫자로 HP·MP를 둘 다 채우는 물약(케이크·수박 등)은 뺀다. %로 채우는 물약은 남긴다(2026-11-29 사용자 결정).
 * minRecover: 한 개 회복량이 이만큼 이상인 것만(both 는 HP·MP 각각). 0이면 전체.
 * markets: { [물약 id]: 거래소 가격 }.
 * 반환: { rows: [{ potion, rank, recover, hp, mp, price, source, myo, market, same, perUnit, ratio }],
 *         hidden: % 물약이라 빠진 개수, noPrice: 가격이 없어 빠진 물약(거래소 가격을 적으면 들어감) }
 * perUnit = 1 회복당 메소. ratio = 막대 길이 0.01~1: 그 탭 전체(최소 회복량으로 거르기 전)에서
 *   가장 싼 물약 = 1(100%), 가장 비싼 물약 = 0.01(1%), 사이는 1당 메소에 비례(2026-11-29 사용자 결정).
 *   거르기 전 기준이라 최소 회복량 버튼을 바꿔도 막대 길이는 그대로다.
 */
export function rankPotions(potions, { tab = "hp", useMyo = false, alchemist = false, max = {}, minRecover = 0, markets = {} } = {}) {
  let hidden = 0;
  const all = [];
  const noPrice = [];
  for (const potion of potions) {
    // 한쪽 탭에서는 숫자로 둘 다 채우는 물약을 뺀다(%로 채우면 남김)
    if (tab !== "both" && potion.hp && potion.mp) continue;
    const hp = recoverOf(potion, "hp", max, alchemist);
    const mp = recoverOf(potion, "mp", max, alchemist);
    const wants = tab === "both" ? [hp, mp] : [tab === "hp" ? hp : mp];
    if (wants.some((value) => value === 0)) continue;
    if (wants.some((value) => value === null)) {
      hidden += 1;
      continue;
    }
    const recover = wants.reduce((sum, value) => sum + value, 0);
    const shop = shopOf(potion, useMyo, markets[potion.id] ?? null);
    if (shop.price == null) {
      if (!wants.some((value) => value < minRecover)) noPrice.push(potion);
      continue;
    }
    all.push({ potion, hp, mp, recover, ...shop, perUnit: shop.price / recover, low: wants.some((value) => value < minRecover) });
  }
  const best = Math.min(...all.map((row) => row.perUnit));
  const worst = Math.max(...all.map((row) => row.perUnit));
  const rows = all.filter((row) => !row.low);
  rows.sort((a, b) => a.perUnit - b.perUnit || b.recover - a.recover || a.potion.name.localeCompare(b.potion.name, "ko"));
  let rank = 0;
  rows.forEach((row, index) => {
    delete row.low;
    // 효율이 같으면 같은 순위
    if (index === 0 || row.perUnit !== rows[index - 1].perUnit) rank = index + 1;
    row.rank = rank;
    row.ratio = worst > best ? (1 + (99 * (worst - row.perUnit)) / (worst - best)) / 100 : 1;
  });
  return { rows, hidden, noPrice };
}

/** 1 회복당 메소 표시: 소수 둘째 자리까지 */
export function perUnitText(value) {
  return value.toLocaleString("ko-KR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ── 펫 물약 세팅(2026-11-29 사용자 요청) ─────────────────────────────
// 펫은 HP·MP가 정한 % 아래로 내려가면 물약을 하나 먹고, 그래도 아래면 다음 행동(스킬)에 하나 더 먹는다.
// target = 버틸 피해 기준(예: 파풀라투스 피해 4,000 미만 → 4,000). 맞기 전에 target 이상이면 1이라도 남아 산다.
//   권장 % = target ÷ 최대치를 2.5% 단위로 올림(2.5~97.5%), keep = 그 %의 HP(이 값 아래면 펫이 먹음).
//   2026-11-29 사용자 정정: 맞은 뒤 HP는 1까지 떨어질 수 있다고 본다(여러 번 맞거나 먹기 전에 또 맞는 경우).
//   HP 1에서 먹은 뒤에도 keep 아래면 펫이 한 번 더 먹어 크게 손해다(예: 10,200의 40% = 4,080, 치즈 4,000 → 두 번 먹어 8천).
//   딱 맞는 세팅 = keep ≥ target(안 죽음)이고 1 + 회복량 × 개수 ≥ keep(더 안 먹음).
//     안전 세팅 = 1개, 가성비 세팅 = 같은 물약 2개(1개로는 keep에 못 닿고 2개로 닿음, 펫 물약 칸은 하나).
//     3개부터는 다음 피격 전에 세 번 먹기 빠듯해 보지 않는다(사용자 결정).
//   아슬한 세팅 = 권장 %에선 조금 모자라지만 %를 낮추면 딱 닿는 물약. 낮춘 기준선(keep') ~ target − 1 HP 에서는
//     펫이 안 먹어 target 미만 피해에도 죽을 수 있다(danger). 딱 맞는 것보다 싸거나 딱 맞는 게 없을 때만 알려 주고,
//     쓸지는 사용자가 고른다(이 체력에서 안 죽을 자신이 있는지).
export const PET_STEP = 2.5;
export const PET_MIN = 2.5;
export const PET_MAX = 97.5;
const PET_STEPS = Array.from({ length: Math.round((PET_MAX - PET_MIN) / PET_STEP) + 1 }, (_, i) => PET_MIN + i * PET_STEP);

/** 권장 %: 목표가 최대치의 97.5%를 넘으면 null(세팅으로 못 지킴) */
export function petPercent(target, max) {
  if (!(target > 0) || !(max > 0)) return null;
  // 0.1% 단위 정수로 나눠 부동소수 오차를 피한다: 4,000 / 10,000 → 400 / 25 = 16칸 = 40%
  const steps = Math.ceil((target * 1000) / max / (PET_STEP * 10) - 1e-9);
  const percent = Math.max(PET_MIN, steps * PET_STEP);
  return percent > PET_MAX ? null : percent;
}

/** 그 %에서 펫이 먹기 시작하는 HP(이 값 아래면 먹음) */
export const petKeep = (max, percent) => Math.ceil((max * percent * 10) / 1000 - 1e-9);

/**
 * 펫 물약 세팅. kind = "hp" | "mp", target = 버틸 양, max = { hp, mp }.
 * 반환: { percent, keep, safe, value }. safe(1개)·value(2개) = { fit, risky }.
 *   fit   = 권장 %에 딱 맞는 가장 싼 물약 또는 null
 *   risky = %를 낮춰야 딱 맞는 가장 싼 물약(fit 보다 쌀 때나 fit 이 없을 때만) 또는 null
 *   각 물약: { potion, count, recover, price, source, cost(피격 1번 값), percent, keep, danger: [from, to] | null }
 */
export function petPlan(potions, { kind = "hp", target, max = {}, useMyo = false, alchemist = false, markets = {} } = {}) {
  const maxValue = Number(max[kind]);
  const percent = petPercent(target, maxValue);
  const empty = { fit: null, risky: null };
  if (percent == null) return { percent: null, keep: null, safe: empty, value: empty };
  const keep = petKeep(maxValue, percent);
  const found = { 1: { fit: null, risky: null }, 2: { fit: null, risky: null } };
  const better = (current, next) => !current || next.cost < current.cost || (next.cost === current.cost && next.recover > current.recover);
  for (const potion of potions) {
    const recover = recoverOf(potion, kind, max, alchemist);
    if (!recover) continue;
    const shop = shopOf(potion, useMyo, markets[potion.id] ?? null);
    if (shop.price == null) continue;
    for (const count of [1, 2]) {
      const reach = 1 + recover * count; // HP 1에서 count개 먹은 뒤
      const before = 1 + recover * (count - 1); // 한 개 덜 먹은 뒤(여기서 이미 닿으면 더 적은 개수 세팅)
      const base = { potion, count, recover, price: shop.price, source: shop.source, cost: shop.price * count };
      if (reach >= keep) {
        if (before < keep && better(found[count].fit, { ...base })) found[count].fit = { ...base, percent, keep, danger: null };
        continue;
      }
      // 권장 %에선 모자람: %를 낮춰 딱 닿는 가장 높은 % (그래도 count개 다 먹어야 닿는 것만, 먹은 뒤 target 이상이어야 다음 피격에 안 죽음)
      if (reach < target) continue;
      const low = [...PET_STEPS].reverse().find((step) => step < percent && petKeep(maxValue, step) <= reach && petKeep(maxValue, step) > before);
      if (low == null) continue;
      const lowKeep = petKeep(maxValue, low);
      const next = { ...base, percent: low, keep: lowKeep, danger: lowKeep < target ? [lowKeep, target - 1] : null };
      if (better(found[count].risky, next)) found[count].risky = next;
    }
  }
  for (const count of [1, 2]) {
    const { fit, risky } = found[count];
    if (fit && risky && risky.cost >= fit.cost) found[count].risky = null;
  }
  return { percent, keep, safe: found[1], value: found[2] };
}
