import { applyAmountCommas, escapeHtml, formatCount, readBig } from "../format.js";
import { getSupabase } from "../supabase-client.js";
import { translateDbError } from "../db-error.js";
import { notify } from "../toast.js";
import { burstAt, sfx } from "../effects.js";
import { isLoggedIn, requireLogin, restoreFields, snapshotFields, takeDraft } from "../session.js";
import { buyPoints, cashForMeso, cashMesoPer10k, exchangeWonPer1m, mesoForCash, mesoShort, sellMeso } from "../meso-point-calc.js";

// 현금·메소·포인트 계산기(2026-11-28 사용자 요청).
// 세 상황 중 하나를 고르면 두 방법을 비교해 이득인 쪽과 이득 금액을 먼저 보인다(2026-12-30 사용자 요청).
//   캐시템 살 때: 직접 충전 / 거래소에서 메소로 포인트 사기 · 메소 살 때: 충전한 포인트를 팔기 / 현금 거래 · 메소 팔 때: 포인트 사기 / 현금 거래
// 시세 두 개는 사용자가 적는다(자동 수집 없음). 로그인하면 시세를 기록하고 다시 불러올 수 있다(sql/082).
// 입력값은 이 기기에도 기억한다(편의용).
const ROUTE = "meso-point";
const STORE_KEY = "maple-note-meso-point";
const TABS = [
  { id: "item", label: "캐시템 살 때", hint: "충전 vs 메소로 포인트" },
  { id: "buy", label: "메소 살 때", hint: "월드코인 vs 현금" },
  { id: "sell", label: "메소 팔 때", hint: "포인트 vs 현금" },
];
const MESO_PRESETS = [["1억", 100000000], ["3억", 300000000], ["5억", 500000000], ["10억", 1000000000]];
const PRESETS = {
  points: [["고순돌 900", 900, "https://maplestory.io/api/gms/83/item/5041000/icon"], ["1,000", 1000], ["3,000", 3000], ["5,000", 5000], ["10,000", 10000]],
  meso: MESO_PRESETS,
  won: [["1만원", 10000], ["3만원", 30000], ["5만원", 50000], ["10만원", 100000]],
  sell: MESO_PRESETS,
};
const LIMITS = {
  points: { label: "포인트 가격", max: 100000000n },
  exchange: { label: "게임 내 교환 시세", max: 1000000000000n },
  cash: { label: "현금 거래 시세", max: 1000000n },
  meso: { label: "살 메소", max: 10n ** 15n },
  won: { label: "쓸 돈", max: 10n ** 10n },
  sell: { label: "팔 메소", max: 10n ** 15n },
};

function loadStore() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

function saveStore(value) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(value));
  } catch {
    // 저장이 막혀도 화면은 그대로 쓴다
  }
}

/** 입력칸 읽기: 빈칸 = null, 0·범위 밖·숫자 아님 = error */
function readField(key, value) {
  const { label, max } = LIMITS[key];
  const parsed = readBig(value, label, 1n);
  if (parsed.error) return parsed;
  if (parsed.value != null && parsed.value > max) return { error: `${label} 숫자가 너무 커요.` };
  return parsed;
}

const grouped = (value) => String(value).replace(/\D/g, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const wonText = (value) => `${formatCount(value)}원`;
const abs = (value) => (value < 0n ? -value : value);

/** 두 방법 비교. better = 이득인 쪽 번호(0·1), 같으면 -1, 시세가 없으면 null */
function pick(first, second, want) {
  if (first == null || second == null) return null;
  if (first === second) return -1;
  return (first < second) === (want === "low") ? 0 : 1;
}

/** 지금 상황의 결과: 카드 두 장과 결론. 시세가 비면 그 카드만 비워 둔다. */
function buildResult(tab, amountKey, amount, rates) {
  if (tab === "item") {
    const r = buyPoints(amount, rates);
    const coins = (Number(amount) * 1400) / 10000;
    const better = pick(r.won, r.mesoWon, "low");
    return {
      better,
      gain: r.saving == null ? "" : wonText(abs(r.saving)),
      verdict: ["직접 충전하세요", "거래소에서 메소로 사세요"],
      cards: [
        { kind: "charge", label: "직접 충전", value: formatCount(r.won), unit: "원", sub: `월드코인 ${coins.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}개` },
        { kind: "point", label: "거래소에서 메소로 포인트 사기", need: "exchange", value: r.meso != null ? mesoShort(r.meso) : null, unit: "메소", sub: r.mesoWon != null ? `현금으로 치면 ${wonText(r.mesoWon)}` : r.meso != null ? "메소 현금 시세를 적으면 원으로도 보여요" : "" },
      ],
      extra: r.cashMeso == null ? "" : `충전할 <b>${wonText(r.won)}</b>으로 현금 거래를 하면 <b>${escapeHtml(mesoShort(r.cashMeso))} 메소</b>${
        r.left == null ? "예요." : r.left === 0n ? "라 포인트 값과 딱 같아요." : r.left > 0n ? `. 포인트를 사고도 <b class="is-good">${escapeHtml(mesoShort(r.left))} 메소</b>가 남아요.` : `. 포인트를 사기에는 <b class="is-bad">${escapeHtml(mesoShort(-r.left))} 메소</b>가 모자라요.`}`,
    };
  }
  if (tab === "buy") {
    const byMeso = amountKey === "meso";
    const r = byMeso ? cashForMeso(amount, rates) : mesoForCash(amount, rates);
    const show = (value) => (value == null ? null : byMeso ? formatCount(value) : mesoShort(value));
    const points = r.points != null ? `${formatCount(r.points)}포인트를 거래소에 팔기` : "";
    return {
      better: pick(r.viaPoint, r.viaCash, byMeso ? "low" : "high"),
      gain: r.viaPoint == null || r.viaCash == null ? "" : byMeso ? wonText(abs(r.viaPoint - r.viaCash)) : `${mesoShort(abs(r.viaPoint - r.viaCash))} 메소`,
      verdict: ["월드코인을 충전해 포인트를 파세요", "현금 거래로 사세요"],
      cards: [
        { kind: "point", label: "월드코인 충전 → 포인트 팔기", need: "exchange", value: show(r.viaPoint), unit: byMeso ? "원" : "메소", sub: points },
        { kind: "cash", label: "현금 거래로 메소 사기", need: "cash", value: show(r.viaCash), unit: byMeso ? "원" : "메소", sub: rates.cash != null ? `100만 메소당 ${wonText(rates.cash)}` : "" },
      ],
    };
  }
  const r = sellMeso(amount, rates);
  return {
    better: pick(r.pointWon, r.viaCash, "high"),
    gain: r.pointWon == null || r.viaCash == null ? "" : wonText(abs(r.pointWon - r.viaCash)),
    verdict: ["메소로 포인트를 사세요", "현금 거래로 파세요"],
    cards: [
      { kind: "point", label: "메소로 포인트 사기", need: "exchange", value: r.points != null ? formatCount(r.points) : null, unit: "포인트", sub: r.pointWon != null ? `직접 충전하면 ${wonText(r.pointWon)}어치` : "" },
      { kind: "cash", label: "현금 받고 팔기", need: "cash", value: r.viaCash != null ? formatCount(r.viaCash) : null, unit: "원", sub: rates.cash != null ? `100만 메소당 ${wonText(rates.cash)}` : "" },
    ],
    extra: "포인트는 현금으로 되돌릴 수 없어요. 캐시템을 살 계획이 있을 때 포인트 쪽이 이득이에요.",
  };
}

function formatWhen(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return new Intl.DateTimeFormat("ko-KR", { year: "2-digit", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
}

function deltaText(now, before, unit) {
  if (before == null) return "";
  const diff = BigInt(now) - BigInt(before);
  if (diff === 0n) return `<small class="mpc-delta">변화 없음</small>`;
  const shown = unit === "meso" ? mesoShort(diff < 0n ? -diff : diff) : formatCount(diff < 0n ? -diff : diff);
  return `<small class="mpc-delta ${diff > 0n ? "is-up" : "is-down"}">${diff > 0n ? "▲" : "▼"} ${escapeHtml(shown)}</small>`;
}

export function render(root) {
  const stored = loadStore();
  const initial = (key) => (stored[key] && !readField(key, stored[key]).error ? grouped(stored[key]) : "");
  let history = [];
  let historyError = "";
  let loadId = 0;
  let saving = false;
  let tab = TABS.some((item) => item.id === stored.tab) ? stored.tab : "item";
  let buyBy = stored.buyBy === "won" ? "won" : "meso"; // 메소 살 때: 살 메소로 / 쓸 돈으로
  const amountField = (key, label, unit, fallback) => `
    <div class="mpc-amount" data-amount="${key}">
      <label class="mpc-field is-point"><span>${label}</span>
        <span class="mpc-input-wrap"><input data-field="${key}" inputmode="numeric" autocomplete="off" value="${escapeHtml(initial(key) || fallback)}" /><em>${unit}</em></span></label>
      <div class="mpc-presets" role="group" aria-label="${label} 바로 고르기">${PRESETS[key]
        .map(([text, value, icon]) => `<button type="button" class="mpc-chip" data-preset="${value}" data-preset-field="${key}">${icon ? `<img src="${icon}" alt="" width="20" height="20" decoding="async" />` : ""}${text}</button>`)
        .join("")}</div>
    </div>`;

  root.innerHTML = `
    <div class="mpc-page">
      <header class="mpc-head">
        <span class="mpc-head-art" aria-hidden="true"><img src="https://maplestory.io/api/gms/200/item/5680148/icon?resize=2" alt="" width="44" height="44" decoding="async" /></span>
        <div class="mpc-head-copy">
          <p class="mpc-kicker">현금 · 메소 · 메이플포인트</p>
          <h1>어느 쪽이 이득일까?</h1>
          <p>시세 두 개를 적고 상황을 고르면 <b>이득인 방법</b>을 바로 알려 줘요.</p>
        </div>
      </header>

      <section class="mpc-rates ym-glass" aria-label="시세">
        <div class="mpc-rate-grid">
          <label class="mpc-rate is-exchange">
            <span class="mpc-rate-title">거래소 포인트 시세</span>
            <span class="mpc-rate-line">1만 포인트당 <span class="mpc-input-wrap is-small"><input data-field="exchange" inputmode="numeric" autocomplete="off" placeholder="예: 30,000,000" value="${escapeHtml(initial("exchange"))}" /></span> 메소</span>
            <small class="mpc-rate-hint" data-rate-hint="exchange"></small>
          </label>
          <label class="mpc-rate is-cash">
            <span class="mpc-rate-title">메소 현금 시세</span>
            <span class="mpc-rate-line">100만 메소당 <span class="mpc-input-wrap is-small"><input data-field="cash" inputmode="numeric" autocomplete="off" placeholder="예: 300" value="${escapeHtml(initial("cash"))}" /></span> 원</span>
            <small class="mpc-rate-hint" data-rate-hint="cash"></small>
          </label>
        </div>
      </section>

      <section class="mpc-hero ym-glass" aria-label="방법 비교">
        <div class="mpc-tabs" role="group" aria-label="상황 고르기">${TABS.map((item) => `<button type="button" class="mpc-tab" data-tab="${item.id}"><b>${item.label}</b><small>${item.hint}</small></button>`).join("")}</div>
        <div class="mpc-by" data-buy-by role="group" aria-label="무엇으로 계산할까요">
          <button type="button" class="mpc-chip" data-by="meso">살 메소로</button><button type="button" class="mpc-chip" data-by="won">쓸 돈으로</button>
        </div>
        ${amountField("points", "캐시템 포인트 가격", "포인트", "900")}
        ${amountField("meso", "살 메소", "메소", "100,000,000")}
        ${amountField("won", "쓸 돈", "원", "10,000")}
        ${amountField("sell", "팔 메소", "메소", "100,000,000")}
        <p class="mpc-reading" data-reading></p>
        <div class="mpc-verdict" data-verdict aria-live="polite"></div>
        <div class="mpc-compare" data-compare></div>
        <p class="mpc-extra" data-extra></p>
      </section>

      <section class="mpc-rates ym-glass" aria-label="시세 기록">
        <div class="mpc-section-head">
          <h2>시세 기록</h2>
          <button type="button" class="mpc-history-btn" data-open-history>기록 <b data-history-count>0</b>개</button>
        </div>
        <div class="mpc-save-row">
          <input class="mpc-memo" data-field-memo maxlength="100" autocomplete="off" placeholder="메모 (선택)" aria-label="시세 메모" />
          <button type="button" class="mpc-save" data-save-rate>시세 기록</button>
        </div>
        <p class="mpc-last" data-last-rate></p>
      </section>
      <p class="mpc-note">월드코인 1개 = 7.5원, 1만 포인트 = 1,400 월드코인 = 10,500원 기준이에요. 거래소 수수료 5%는 어느 방법이든 똑같이 떼서 빼고 비교했어요. 포인트는 필요한 만큼 살 수 있다고 봐요.</p>

      <dialog class="belt-history-dialog mpc-dialog" data-history-dialog>
        <div class="belt-history-head">
          <h2>시세 기록</h2>
          <button class="text-button" type="button" data-close-history aria-label="닫기">닫기</button>
        </div>
        <div data-history-body></div>
        <p class="hint">새 시세는 화면의 시세 칸에 적고 "시세 기록"을 누르면 쌓여요. "불러오기"를 누르면 그 시세로 다시 계산해요.</p>
      </dialog>
    </div>
  `;

  const field = (key) => root.querySelector(`[data-field="${key}"]`);
  const dialog = root.querySelector("[data-history-dialog]");

  function readAll() {
    const values = {};
    const errors = {};
    for (const key of Object.keys(LIMITS)) {
      const input = field(key);
      const parsed = readField(key, input.value);
      input.classList.toggle("is-invalid", Boolean(parsed.error));
      input.setAttribute("aria-invalid", parsed.error ? "true" : "false");
      if (parsed.error) errors[key] = parsed.error;
      values[key] = parsed.error ? null : parsed.value;
    }
    return { values, errors };
  }

  function update({ animate = false } = {}) {
    const { values, errors } = readAll();
    const rates = { exchange: values.exchange, cash: values.cash };
    saveStore({ tab, buyBy, ...Object.fromEntries(Object.keys(LIMITS).map((key) => [key, field(key).value])) });
    const amountKey = { item: "points", buy: buyBy, sell: "sell" }[tab];
    const amount = values[amountKey];

    for (const button of root.querySelectorAll("[data-tab]")) button.setAttribute("aria-pressed", String(button.dataset.tab === tab));
    for (const button of root.querySelectorAll("[data-by]")) button.setAttribute("aria-pressed", String(button.dataset.by === buyBy));
    root.querySelector("[data-buy-by]").hidden = tab !== "buy";
    for (const box of root.querySelectorAll("[data-amount]")) box.hidden = box.dataset.amount !== amountKey;
    for (const button of root.querySelectorAll(`[data-preset-field="${amountKey}"]`)) button.setAttribute("aria-pressed", String(amount != null && BigInt(button.dataset.preset) === amount));
    const reading = root.querySelector("[data-reading]");
    reading.innerHTML = errors[amountKey] ? `<span class="mpc-error">${escapeHtml(errors[amountKey])}</span>` : amount != null && LIMITS[amountKey].max === 10n ** 15n ? `${escapeHtml(mesoShort(amount))} 메소` : "";

    const verdict = root.querySelector("[data-verdict]");
    const compare = root.querySelector("[data-compare]");
    const extra = root.querySelector("[data-extra]");
    const result = amount != null ? buildResult(tab, amountKey, amount, rates) : null;
    compare.innerHTML = (result?.cards ?? [])
      .map((card, index) => {
        const best = result.better === index;
        return `<article class="mpc-card is-${card.kind}${best ? " is-best" : ""}">
          <span class="mpc-card-label">${card.label}${best ? `<em>${escapeHtml(result.gain)} 이득</em>` : ""}</span>
          <strong class="mpc-card-value">${card.value != null ? `${escapeHtml(card.value)}<small>${card.unit}</small>` : `<button type="button" class="mpc-need" data-need="${card.need}">${card.need === "cash" ? "메소 현금 시세" : "거래소 포인트 시세"}를 적어 주세요 ↑</button>`}</strong>
          <span class="mpc-card-sub">${escapeHtml(card.sub)}</span>
        </article>`;
      })
      .join("");
    extra.innerHTML = result?.extra ?? "";
    extra.hidden = !result?.extra;
    if (!result || result.better == null) {
      verdict.className = "mpc-verdict is-wait";
      verdict.innerHTML = `<span>${!result ? "금액을 적어 주세요." : "위의 시세 두 개를 적으면 이득인 방법을 알려 줘요."}</span>`;
    } else if (result.better === -1) {
      verdict.className = "mpc-verdict is-wait";
      verdict.innerHTML = "<strong>두 방법이 같아요</strong>";
    } else {
      verdict.className = `mpc-verdict is-${result.cards[result.better].kind}${animate ? " is-pop" : ""}`;
      verdict.innerHTML = `<span>지금 시세라면</span><strong>${result.verdict[result.better]}</strong><b>${escapeHtml(result.gain)} 이득</b>`;
    }

    // 시세 보조 문구: 서로 다른 단위로 바꿔 보기
    const exHint = root.querySelector('[data-rate-hint="exchange"]');
    exHint.innerHTML = errors.exchange
      ? `<span class="mpc-error">${escapeHtml(errors.exchange)}</span>`
      : rates.exchange != null
        ? `${escapeHtml(mesoShort(rates.exchange))} 메소 · 현금으로 치면 100만당 ${escapeHtml(exchangeWonPer1m(rates.exchange).toLocaleString("ko-KR"))}원`
        : "거래소에서 1만 포인트를 사고파는 메소";
    const cashHint = root.querySelector('[data-rate-hint="cash"]');
    cashHint.innerHTML = errors.cash
      ? `<span class="mpc-error">${escapeHtml(errors.cash)}</span>`
      : rates.cash != null
        ? `1만 포인트 값(10,500원)이면 ${escapeHtml(mesoShort(cashMesoPer10k(rates.cash)))} 메소`
        : "유저끼리 메소를 사고파는 값";

    paintSave();
  }

  // ── 시세 기록 ──────────────────────────────────────────
  function currentRates() {
    const exchange = readField("exchange", field("exchange").value);
    const cash = readField("cash", field("cash").value);
    return { exchange, cash };
  }

  function paintSave() {
    const button = root.querySelector("[data-save-rate]");
    const { exchange, cash } = currentRates();
    const ready = exchange.value != null && cash.value != null;
    const latest = history[0];
    const same = ready && latest && BigInt(latest.exchange_meso) === exchange.value && BigInt(latest.cash_won) === cash.value;
    button.disabled = saving || !ready;
    button.textContent = saving ? "기록 중…" : same ? "같은 시세 다시 기록" : "시세 기록";
    root.querySelector("[data-history-count]").textContent = String(history.length);
    const last = root.querySelector("[data-last-rate]");
    if (historyError) last.innerHTML = `<span class="mpc-error">${escapeHtml(historyError)}</span>`;
    else if (!isLoggedIn()) last.textContent = "로그인하면 시세를 기록해 두고 나중에 불러올 수 있어요.";
    else if (latest) last.innerHTML = `마지막 기록 <b>${escapeHtml(formatWhen(latest.created_at))}</b> · 교환 ${escapeHtml(mesoShort(BigInt(latest.exchange_meso)))} · 현금 ${escapeHtml(formatCount(latest.cash_won))}원${same ? ' <span class="mpc-tag">지금 시세와 같음</span>' : ""}`;
    else last.textContent = "아직 기록한 시세가 없어요.";
  }

  async function loadHistory({ fillIfEmpty = false } = {}) {
    const current = ++loadId;
    if (!isLoggedIn()) {
      history = [];
      historyError = "";
      paintSave();
      return;
    }
    const supabase = await getSupabase();
    const { data, error } = await supabase.from("meso_point_rates").select("id, exchange_meso, cash_won, memo, created_at").order("created_at", { ascending: false });
    if (current !== loadId || !root.isConnected) return;
    // 표가 아직 없으면(sql/082 실행 전) 계산은 그대로 쓰고 기록만 안내한다
    historyError = error ? (/meso_point_rates/.test(error.message || "") || error.code === "42P01" || error.code === "PGRST205" ? "시세 기록은 준비 중이에요. 계산은 그대로 쓸 수 있어요." : translateDbError(error)) : "";
    history = error ? [] : data ?? [];
    if (fillIfEmpty && history[0] && !field("exchange").value && !field("cash").value) {
      field("exchange").value = grouped(history[0].exchange_meso);
      field("cash").value = grouped(history[0].cash_won);
      update();
    }
    paintSave();
    if (dialog.open) paintHistory();
  }

  async function saveRate(button) {
    if (saving) return;
    const { exchange, cash } = currentRates();
    if (exchange.error || cash.error || exchange.value == null || cash.value == null) {
      notify(exchange.error || cash.error || "시세 두 개를 모두 적어 주세요.", "error");
      (exchange.error || exchange.value == null ? field("exchange") : field("cash")).focus();
      return;
    }
    if (!requireLogin("시세 기록은 로그인한 계정에 저장돼요.", { fields: snapshotFields(root) })) return;
    saving = true;
    paintSave();
    try {
      const memo = root.querySelector("[data-field-memo]").value.trim();
      const supabase = await getSupabase();
      const { error } = await supabase.from("meso_point_rates").insert({ exchange_meso: exchange.value.toString(), cash_won: Number(cash.value), memo: memo || null });
      if (!root.isConnected) return;
      if (error) {
        notify(translateDbError(error), "error");
        return;
      }
      sfx("check");
      if (button?.isConnected) burstAt(button, ["#ffe28a", "#8fd3ff", "#9ff0b8"], 18, 0.8);
      notify("시세를 기록했어요.");
      root.querySelector("[data-field-memo]").value = "";
      await loadHistory();
    } finally {
      saving = false;
      if (root.isConnected) paintSave();
    }
  }

  function paintHistory() {
    const body = root.querySelector("[data-history-body]");
    if (historyError) {
      body.innerHTML = `<p class="hint">${escapeHtml(historyError)}</p>`;
      return;
    }
    if (!history.length) {
      body.innerHTML = `<p class="hint">${isLoggedIn() ? "아직 기록이 없어요." : "로그인하면 시세를 기록할 수 있어요."}</p>`;
      return;
    }
    body.innerHTML = `<ol class="mpc-history">${history
      .map((row, index) => {
        const older = history[index + 1];
        return `<li class="mpc-history-row" style="--i:${Math.min(index, 12)}">
          <span class="mpc-history-when">${escapeHtml(formatWhen(row.created_at))}${row.memo ? `<small>${escapeHtml(row.memo)}</small>` : ""}</span>
          <span class="mpc-history-val is-exchange"><small>교환 1만P</small><b>${escapeHtml(mesoShort(BigInt(row.exchange_meso)))}</b>${deltaText(row.exchange_meso, older?.exchange_meso, "meso")}</span>
          <span class="mpc-history-val is-cash"><small>현금 100만</small><b>${escapeHtml(formatCount(row.cash_won))}원</b>${deltaText(row.cash_won, older?.cash_won, "won")}</span>
          <span class="mpc-history-act">
            <button type="button" class="mpc-chip" data-load-rate="${escapeHtml(row.id)}">불러오기</button>
            <button type="button" class="text-button is-danger" data-delete-rate="${escapeHtml(row.id)}">삭제</button>
          </span>
        </li>`;
      })
      .join("")}</ol>`;
  }

  function loadRate(id) {
    const row = history.find((item) => item.id === id);
    if (!row) return;
    field("exchange").value = grouped(row.exchange_meso);
    field("cash").value = grouped(row.cash_won);
    update({ animate: true });
    dialog.close();
    sfx("tick");
    notify(`${formatWhen(row.created_at)} 시세로 다시 계산했어요.`);
  }

  async function deleteRate(id) {
    const row = history.find((item) => item.id === id);
    if (!row) return;
    if (!window.confirm(`${formatWhen(row.created_at)} 시세 기록(교환 ${mesoShort(BigInt(row.exchange_meso))} · 현금 ${formatCount(row.cash_won)}원)을 삭제할까요?`)) return;
    const supabase = await getSupabase();
    const { error } = await supabase.from("meso_point_rates").delete().eq("id", id);
    if (!root.isConnected) return;
    if (error) {
      notify(translateDbError(error), "error");
      return;
    }
    notify("시세 기록을 삭제했어요.");
    await loadHistory();
  }

  // ── 이벤트 ────────────────────────────────────────────
  root.addEventListener("input", (event) => {
    if (!event.target.matches("[data-field]")) return;
    // 숫자만 적었을 때 쉼표를 넣는다. 다른 글자가 섞이면 그대로 두고 오류를 알린다.
    if (/^[\d,\s]*$/.test(event.target.value)) applyAmountCommas(event.target);
    update();
  });
  root.addEventListener("click", (event) => {
    const preset = event.target.closest("[data-preset]");
    if (preset) {
      field(preset.dataset.presetField).value = grouped(preset.dataset.preset);
      sfx("tick");
      update({ animate: true });
      return;
    }
    const tabButton = event.target.closest("[data-tab]");
    const byButton = event.target.closest("[data-by]");
    if (tabButton || byButton) {
      if (tabButton) tab = tabButton.dataset.tab;
      else buyBy = byButton.dataset.by;
      sfx("tick");
      update({ animate: true });
      return;
    }
    const need = event.target.closest("[data-need]");
    if (need) {
      field(need.dataset.need).focus();
      return;
    }
    if (event.target.closest("[data-save-rate]")) {
      saveRate(event.target.closest("[data-save-rate]"));
      return;
    }
    if (event.target.closest("[data-open-history]")) {
      paintHistory();
      if (!dialog.open) dialog.showModal();
      return;
    }
    if (event.target.closest("[data-close-history]")) {
      dialog.close();
      return;
    }
    const load = event.target.closest("[data-load-rate]");
    if (load) {
      loadRate(load.dataset.loadRate);
      return;
    }
    const del = event.target.closest("[data-delete-rate]");
    if (del) deleteRate(del.dataset.deleteRate);
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });

  update();
  // 로그인하러 가기 전에 적던 값이 있으면 되살린다(저장은 사용자가 다시 누른다)
  const draft = takeDraft(ROUTE);
  if (draft) {
    restoreFields(root, draft.fields);
    update();
    notify("로그인했어요. 적어 둔 시세를 그대로 채워 뒀으니 \"시세 기록\"을 눌러 주세요.", "info");
  }
  loadHistory({ fillIfEmpty: true });
}
