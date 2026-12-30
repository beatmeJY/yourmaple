import { monsterCombatFacts, neededMonsterAccuracy } from "../monster-details.js";
import { formatExpPerHp, sortMonsterRows } from "../monster-view.js";
import { catalogRpc, monsterDrops, clearCatalogCache } from "../catalog-api.js";
import { catalogImage, catalogMonsterImage, chaosBadge, isChaosMonster, mountCatalogImageFallback } from "../catalog-image.js";
import { sfx } from "../effects.js";
import { notify } from "../toast.js";
import { escapeHtml, formatCount } from "../format.js";
import { matchesText, parseBound } from "../filters.js";
import { elements, hpPerExp, readElementTokens } from "../monster-merge.js";
import { catalogError } from "../catalog.js";
import { mountHistoryDialog } from "../catalog-history.js";
import { canReviewCatalog } from "../catalog-review.js";
import { mountMonsterEditor } from "../catalog-monster-editor.js";
import { mountMonsterDropsEditor } from "../monster-drops-editor.js";
import { openMonsterImageCheck } from "../monster-image-check.js";
import { openMonsterDelete } from "../monster-delete.js";
import { loadMainCharacter, mainCharacterId } from "../profile.js";
import { renderRecords } from "../record-page.js";
import { monsterSlugFromPath } from "../route-url.js";
import { isHiddenRoute } from "../routes.js";

const columns =
  "id, name, level, hp, exp, required_accuracy, hp_per_exp, accuracy_per_level, weak_elements, resist_elements, updated_at, image_url";

function elementOptions() {
  return elements.map((name) => ({ value: name, label: name, tone: name }));
}

function elementToggles(group) {
  return elements
    .map(
      (name) =>
        `<button class="element-toggle mo-el" type="button" data-element-toggle data-element-group="${group}" data-element="${escapeHtml(name)}" aria-pressed="false">${escapeHtml(name)}</button>`,
    )
    .join("");
}

// 카드·상세의 속성 꼬리표: 약점은 속성 색, 반감은 흐리게.
function elementTags(row) {
  const weak = readElementTokens(row.weak_elements).names;
  const resist = readElementTokens(row.resist_elements).names;
  return [
    ...elements.filter((name) => weak.includes(name)).map((name) => `<span class="element-chip mo-tag" data-element="${escapeHtml(name)}">${escapeHtml(name)} 약점</span>`),
    ...elements.filter((name) => resist.includes(name)).map((name) => `<span class="mo-tag is-resist">${escapeHtml(name)} 반감</span>`),
  ].join("");
}

function initial(name) {
  return [...String(name || "").trim()][0] || "?";
}

function firstElement(row) {
  return readElementTokens(row.weak_elements).names[0] || "";
}

function selectedElements(page, group) {
  return [...page.querySelectorAll(`[data-element-group="${group}"][aria-pressed="true"]`)].map((button) => button.dataset.element);
}

function elementText(value) {
  const picked = new Set(readElementTokens(value).names);
  const names = elements.filter((name) => picked.has(name));
  if (!names.length) return "-";
  return names
    .map((name) => `<span class="element-chip" data-element="${escapeHtml(name)}">${escapeHtml(name)}</span>`)
    .join("");
}

function num(value) {
  return escapeHtml(formatCount(value));
}

function monsterRange(level) {
  if (level >= 80) return { min: 70, max: null };
  const min = Math.max(0, level - 10);
  const max = level >= 70 ? level : level + 10;
  return { min, max };
}

function rangeLabel(range) {
  if (range.max == null) return `${range.min}레벨 이상`;
  return `${range.min}~${range.max}레벨`;
}

const neededAccuracy = neededMonsterAccuracy;

function hpBand(value) {
  if (value == null || value === "") return null;
  const amount = Number(value);
  if (!Number.isFinite(amount)) return null;
  if (amount < 15) return 0;
  return Math.min(7, Math.floor((amount - 15) / 5) + 1);
}

function hpCell(value) {
  const band = hpBand(value);
  if (band == null) return num(value);
  return `<span class="hp-band is-${band}">${num(value)}</span>`;
}

export function render(root) {
  mountCatalogImageFallback(root);
  let myLevel = null;
  let sortMode = "level";
  let selectedId = "";
  let allRows = [];
  let detailLoadId = 0;
  const dropsCache = new Map();
  // 변경 이력·수정은 도감 관리자만(2026-11-16 사용자 요청, DB 는 sql/069 가 막는다). 화면마다 한 번만 묻는다.
  let reviewer = null;
  let repaintList = () => {};
  // 주소 /monsters/<몬스터 번호>/ 로 열면 그 번호로 검색해 그 몬스터를 고른다. 고른 몬스터는 주소·탭 제목에도 남긴다(2026-11-16 사용자 요청).
  const pathSlug = monsterSlugFromPath(location.pathname);
  let wantSlug = pathSlug;
  let urlTracks = Boolean(pathSlug); // 그냥 /monsters/ 로 열면 첫 몬스터 자동 선택은 주소에 남기지 않고, 직접 고르면 남긴다.
  // 검색·거르기·쪽은 방문 기록 한 칸에 남긴다. 드랍 아이템을 보고 뒤로 오면 보던 목록 그대로다(2026-12-30).
  const kept = history.state?.monsters ?? null;
  const params = new URLSearchParams(location.search);
  if (kept?.sort) sortMode = kept.sort;
  function keepList(page, pageNumber) {
    const q = page.querySelector("[data-search]").value.trim();
    const address = new URLSearchParams(location.search);
    if (q && q !== monsterSlugFromPath(location.pathname)) address.set("q", q); else address.delete("q");
    const query = address.toString();
    history.replaceState({ ...(history.state ?? {}), monsters: {
      q, drop: page.querySelector("[data-drop-search]").value.trim(), page: pageNumber, sort: sortMode,
      weak: selectedElements(page, "weak"), resist: selectedElements(page, "resist"),
      level: page.querySelector("[data-my-level]").value.trim(), range: page.querySelector("[data-level-range-on]").checked,
    } }, "", location.pathname + (query ? `?${query}` : ""));
  }
  const slugOf = (row) => String(row.source_id ?? row.id);
  function syncAddress(row) {
    if (!urlTracks || !row || !root.isConnected) return;
    const path = `/monsters/${encodeURIComponent(slugOf(row))}/`;
    if (location.pathname !== path) history.replaceState(history.state, "", path + location.search);
    const title = `메랜 ${row.name} — 드랍 아이템·확률·경험치 | Your Maple`;
    root.dataset.docTitle = title; // main.js 가 화면을 그린 뒤 제목을 정할 때 이 값을 쓴다.
    document.title = title;
    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) canonical.href = `https://yourmaple.kr${path}`;
  }


  // 드랍 칸: 확률이 높은 순, 막대는 0.01%~100%를 로그 눈금으로(희귀 드랍도 보이게). 확률은 합산하지 않는다.
  function dropTier(rate) {
    if (rate == null) return "is-unknown";
    return rate >= 10 ? "is-common" : rate >= 1 ? "is-uncommon" : rate >= 0.1 ? "is-rare" : "is-epic";
  }
  function dropsHtml(drops) {
    if (!drops.length) return `<div class="mo-drops-head"><h3>드랍 아이템</h3><span class="mo-drops-count">0개</span></div><p class="mo-muted">등록된 드랍 정보가 없어요.</p>`;
    const rate = (drop) => (drop.rate_percent == null ? null : Number(drop.rate_percent));
    const sorted = drops.map((drop, index) => ({ drop, index })).sort((left, right) => (rate(right.drop) ?? -1) - (rate(left.drop) ?? -1) || left.index - right.index);
    const rows = sorted.map(({ drop }, index) => {
      const value = rate(drop);
      const width = value == null ? 0 : Math.max(4, Math.min(100, ((Math.log10(Math.max(value, 0.0001)) + 2) / 4) * 100));
      const label = value == null ? "확률 미상" : `${escapeHtml(drop.rate_percent)}%`;
      const name = drop.item?.name ?? "아이템 정보 없음";
      return `<a class="mo-drop-row ${dropTier(value)}" href="${drop.item?.source_id ? `/items/${encodeURIComponent(drop.item.source_id)}/` : `/items/?id=${encodeURIComponent(drop.item_id)}`}" style="--i:${Math.min(index, 14)}" title="${escapeHtml(name)} · ${label}">
        <span class="mo-drop-icon">${catalogImage(drop.item?.image_url, "catalog-drop-image", 36) || `<i aria-hidden="true">${escapeHtml(initial(drop.item?.name))}</i>`}</span>
        <span class="mo-drop-copy"><strong>${escapeHtml(name)}</strong><span class="mo-drop-bar" aria-hidden="true"><i style="--w:${width}%"></i></span></span>
        <b class="mo-drop-rate">${label}</b>
      </a>`;
    }).join("");
    return `<div class="mo-drops-head"><h3>드랍 아이템</h3><span class="mo-drops-count">${drops.length}개</span></div>
      <p class="mo-drops-hint">확률 높은 순 · 누르면 아이템 정보로 가요</p>
      <div class="mo-drop-list">${rows}</div>`;
  }

  // 오른쪽 상세: 공용 그림·수치·속성·명중 계산. 드랍템은 그 옆 칸(넓은 화면) 또는 아래 칸.
  function paintDetail() {
    const box = root.querySelector("[data-mo-detail]");
    const dropsBox = root.querySelector("[data-mo-drops]");
    if (!box) return;
    const request = ++detailLoadId;
    const row = allRows.find((item) => item.id === selectedId);
    if (!row) {
      box.innerHTML = `<p class="mo-muted">${allRows.length ? "몬스터를 고르면 자세히 보여 줘요." : "공용 도감이 준비되면 명중과 드랍템을 볼 수 있어요."}</p>`;
      if (dropsBox) dropsBox.innerHTML = `<p class="mo-muted">몬스터를 고르면 드랍 아이템을 보여 줘요.</p>`;
      return;
    }
    syncAddress(row);
    const ratio = hpPerExp(row.hp, row.exp);
    const tags = elementTags(row);

    box.innerHTML = `
      <div class="catalog-detail-actions" data-monster-admin></div>
      <div class="mo-stage element-chip" data-element="${escapeHtml(firstElement(row))}">${catalogMonsterImage(row) || `<b>${escapeHtml(initial(row.name))}</b>`}<i aria-hidden="true"></i></div>
      <div class="mo-d-title${isChaosMonster(row.name) ? " is-chaos" : ""}">${isChaosMonster(row.name) ? chaosBadge : ""}<strong>${escapeHtml(row.name)}</strong><span class="mo-badge">Lv.${row.level == null ? "-" : escapeHtml(formatCount(row.level))}</span></div>
      <div class="mo-d-stats">
        <div><span>HP</span><strong>${num(row.hp)}</strong></div>
        <div><span>EXP</span><strong>${num(row.exp)}</strong></div>
        <div><span>1 EXP당 HP</span><strong>${hpCell(ratio)}</strong></div>
        <div><span>1 HP당 EXP</span><strong>${escapeHtml(formatExpPerHp(row.hp,row.exp))}</strong></div>
      </div>
      <section class="mo-combat"><h3>전투 정보</h3><div data-monster-combat><p class="mo-muted">상세 수치를 불러오는 중입니다.</p></div></section>
      <section class="mo-maps" data-monster-maps hidden><h3>나오는 맵</h3><div data-monster-map-list></div></section>
      <div class="mo-d-tags">${tags || `<span class="mo-tag is-resist">속성 없음</span>`}</div>
`;
    if (dropsBox) dropsBox.innerHTML = `<div class="mo-drops-head"><h3>드랍 아이템</h3></div><p class="mo-muted">${escapeHtml(row.name)} 드랍 정보를 불러오는 중입니다.</p>`;
    void catalogRpc("catalog_monster_detail", { p_id: row.id }).then(result => {
      if (request !== detailLoadId || !root.isConnected || selectedId !== row.id) return;
      const facts = box.querySelector("[data-monster-combat]");
      if (result.error || !result.data?.monster) {
        facts.textContent = result.error ? catalogError(result.error) : "상세 전투 정보가 없습니다.";
        return;
      }
      Object.assign(row, result.data.monster);
      facts.innerHTML = monsterCombatFacts(row, myLevel);
      facts.dataset.loaded = row.id;
    });
    // 나오는 맵(sql/076). 맵 정보가 아직 없으면(SQL 실행 전·연결 없음)·맵 메뉴가 관리자 전용일 때 관리자가 아니면 칸을 숨긴다.
    if (!isHiddenRoute("maps")) void catalogRpc("catalog_monster_maps", { p_monster_id: row.id }).then(result => {
      if (request !== detailLoadId || !root.isConnected || selectedId !== row.id) return;
      const section = box.querySelector("[data-monster-maps]");
      const maps = Array.isArray(result.data) ? result.data : [];
      if (result.error || !maps.length) return;
      section.querySelector("[data-monster-map-list]").innerHTML = `<div class="mo-map-chips">${maps.slice(0, 12).map((m, i) => `<a class="mo-map-chip" href="/maps/${encodeURIComponent(String(m.source_id))}/" style="--i:${i}"><b>${escapeHtml(m.name)}</b>${m.street_name ? `<small>${escapeHtml(m.street_name)}</small>` : ""}</a>`).join("")}</div>${maps.length > 12 ? `<a class="mo-map-more" href="/maps/?q=${encodeURIComponent(row.name)}">맵 ${formatCount(maps.length)}곳 모두 보기 →</a>` : ""}`;
      section.hidden = false;
    }).catch(() => {});
    reviewer ??= canReviewCatalog();
    void reviewer.then((allowed) => {
      const actions = box.querySelector("[data-monster-admin]");
      if (!allowed || request !== detailLoadId || !actions?.isConnected) return;
      actions.innerHTML = '<button type="button" class="catalog-history-button" data-open-history>변경 이력</button><button type="button" class="catalog-pill-button" data-check-image>그림 확인</button><button type="button" class="catalog-pill-button" data-edit-monster>몬스터 수정</button><button type="button" class="catalog-pill-button" data-edit-drops>드랍 수정</button><button type="button" class="catalog-pill-button is-danger" data-delete-monster>몬스터 삭제</button>';
      actions.querySelector("[data-delete-monster]").addEventListener("click", () => openMonsterDelete(root, row, () => {
        dropsCache.delete(row.id);
        sfx("check");
        notify(`${row.name}을(를) 공개 도감에서 숨겼어요.`, "success", { label: "삭제한 몬스터 보기", onClick: () => { location.href = "/monster-trash/"; } });
        selectedId = "";
        repaintList();
      }));
      actions.querySelector("[data-check-image]").addEventListener("click", () => openMonsterImageCheck(root, { focusId: row.id, onChanged: () => repaintList() }));
      mountHistoryDialog(actions.querySelector("[data-open-history]"), row.id, "monster", row.name);
      mountMonsterDropsEditor(actions.querySelector("[data-edit-drops]"), root, row.id, row.name, (_saved, summary) => {
        dropsCache.delete(row.id);
        sfx("check");
        const parts = [summary.added && `${summary.added}개 넣음`, summary.removed && `${summary.removed}개 뺌`].filter(Boolean);
        notify(`${row.name} 드랍을 고쳐 공개 도감에 반영했어요.${parts.length ? ` (${parts.join(" · ")})` : ""}`, "success");
        repaintList();
      });
      mountMonsterEditor(actions.querySelector("[data-edit-monster]"), root, row.id, () => {
        dropsCache.delete(row.id);
        sfx("check");
        notify(`${row.name} 정보를 고쳐 공개 도감에 반영했어요.`, "success");
        repaintList();
      });
    });
    const cached = dropsCache.get(row.id);
    const pending = cached && Date.now() - cached.time < 30_000 ? Promise.resolve(cached.result) : monsterDrops(row.id);
    void pending.then(result => {
      if (request !== detailLoadId || !root.isConnected || selectedId !== row.id) return;
      if (!dropsBox) return;
      if (result.error) { dropsBox.innerHTML = `<div class="mo-drops-head"><h3>드랍 아이템</h3></div><p class="mo-muted">${escapeHtml(catalogError(result.error))}</p>`; return; }
      dropsCache.set(row.id, { time: Date.now(), result });
      while (dropsCache.size > 24) dropsCache.delete(dropsCache.keys().next().value);
      dropsBox.innerHTML = dropsHtml(result.data ?? []);
    }).catch(() => {
      if (request === detailLoadId && root.isConnected && dropsBox) dropsBox.innerHTML = `<div class="mo-drops-head"><h3>드랍 아이템</h3></div><p class="mo-muted">드랍 조회에 실패했습니다. 몬스터를 다시 선택해주세요.</p>`;
    });
  }

  // 내 레벨이 바뀌면 고른 몬스터의 필요 명중 칸만 다시 그린다(전투 정보를 다 불러온 뒤에만).
  // 내 레벨 칸 모양: 비었으면 금색 점선·안내, 채우면 레범몬 범위를 체크 옆에 보여 준다.
  function paintMyBox(page) {
    const box = page.querySelector("[data-my-box]");
    if (!box) return;
    box.classList.toggle("is-empty", myLevel == null);
    const chip = box.querySelector("[data-range-chip]");
    if (chip) chip.textContent = myLevel == null ? "" : rangeLabel(monsterRange(myLevel)).replace("레벨", "");
    const hint = box.querySelector("[data-my-hint]");
    if (hint) hint.textContent = myLevel == null ? "넣으면 몬스터마다 필요 명중이 나와요" : `Lv.${myLevel} 기준 필요 명중을 보여 줘요`;
  }

  function paintAccuracy() {
    const facts = root.querySelector("[data-monster-combat]");
    const row = allRows.find((item) => item.id === selectedId);
    if (!facts || !row || facts.dataset.loaded !== row.id) return;
    facts.innerHTML = monsterCombatFacts(row, myLevel);
  }

  return renderRecords(root, {
    title: "몬스터 도감",
    addLabel: "몬스터 추가",
    table: "catalog_monsters",
    readOnly: true,
    paginated: true,
    initialPage: kept?.page ?? 0,
    load: async (supabase, context) => {
      keepList(context.root, context.page);
      const response = await catalogRpc("catalog_search_monsters", {
        p_query: context.root.querySelector("[data-search]").value.trim(),
        p_drop: context.root.querySelector("[data-drop-search]").value.trim(),
        p_min: context.bounds?.min ?? null, p_max: context.bounds?.max ?? null,
        p_weak: selectedElements(context.root, "weak"), p_resist: selectedElements(context.root, "resist"),
        p_sort: sortMode, p_page: context.page,
      }, supabase);
      return { data: response.data?.rows, total: response.data?.total, error: response.error };
    },
    errorMessage: catalogError,
    columns,
    order: "level",
    ascending: true,
    emptyText: "아직 공용 몬스터 정보가 없습니다. 운영자가 도감 데이터를 준비하고 있습니다.",
    initialQuery: String(kept ? kept.q : params.get("q") || pathSlug).slice(0, 100),
    searchLabel: "몬스터명",
    searchPlaceholder: "이름·몬스터 번호",
    searchFields: ["name"],
    levelMode: "point",
    levelField: "level",
    filterClass: "mo-filters",
    levelFilters: `
      <label class="field mo-drop"><span>드랍템</span><input data-drop-search placeholder="드랍템으로 찾기" /></label>
      <div class="mo-me is-empty" data-my-box>
        <label class="mo-me-field">
          <span class="mo-me-tag"><i aria-hidden="true">◎</i>내 레벨</span>
          <span class="mo-me-lv" aria-hidden="true">Lv.</span>
          <input data-my-level inputmode="numeric" maxlength="3" placeholder="예) 80" aria-describedby="mo-me-hint" />
        </label>
        <span class="mo-me-steps"><button type="button" data-my-step="-1" aria-label="내 레벨 1 낮추기">−</button><button type="button" data-my-step="1" aria-label="내 레벨 1 올리기">+</button></span>
        <label class="mo-range-toggle" title="내 레벨에 맞는 레벨 범위 몬스터만 보기"><input type="checkbox" data-level-range-on /><span>레범몬만<small data-range-chip></small></span></label>
        <small class="mo-me-hint" id="mo-me-hint" data-my-hint>넣으면 몬스터마다 필요 명중이 나와요</small>
      </div>
      <div class="mo-els"><div class="mo-el-row"><span>약점</span>${elementToggles("weak")}</div><div class="mo-el-row"><span>반감</span>${elementToggles("resist")}</div></div>
      <button class="mo-ghost" type="button" data-reset-search>초기화</button>
    `,
    layout: ({ formHtml, filtersHtml, extraHtml }) => `
      <div class="mo-page">
        <header class="ym-page-head mo-head">
          <div><h1>몬스터 도감</h1><p>레벨·약점으로 찾고, 1 EXP당 HP로 사냥 효율을 비교해요.</p></div>
          <div><span class="ym-badge">모두가 함께 보는 공용 도감</span><button type="button" class="mo-ghost" data-image-audit hidden>그림 점검</button><a class="mo-ghost" href="/monster-trash/" data-monster-trash hidden>삭제한 몬스터</a><button type="button" class="mo-ghost" data-catalog-reload>새로 확인</button></div>
        </header>
        <div class="mo-layout">
          <div class="mo-main">
            <div class="mo-bar">
              ${filtersHtml}
              <div class="mo-sorts" role="group" aria-label="정렬">
                <button type="button" class="mo-sort is-on" data-sort-mode="level" aria-pressed="true">레벨순</button>
                <button type="button" class="mo-sort" data-sort-mode="eff" aria-pressed="false">효율순</button>
              </div>
            </div>
            ${extraHtml}
            <p class="mo-count" data-mo-count></p>
            <div data-list></div>
          </div>
          <aside class="mo-side">
            <button type="button" class="mo-ghost mo-back-list" data-back-to-list>↑ 목록으로</button>
            <section class="mo-panel mo-combo">
              <div class="mo-detail" data-mo-detail><p class="mo-muted">몬스터를 고르면 자세히 보여 줘요.</p></div>
              <span class="mo-combo-rule" aria-hidden="true"></span>
              <div class="mo-drops-panel" data-mo-drops aria-live="polite"><p class="mo-muted">몬스터를 고르면 드랍 아이템을 보여 줘요.</p></div>
            </section>
          </aside>
        </div>
      </div>`,
    emptyFilterText: "검색 결과가 없습니다. 이름, 드랍템, 약점, 반감, 레벨을 바꿔 보세요.",
    match(row, page) {
      if (!matchesText(row, page.querySelector("[data-drop-search]").value, ["drop_search"])) return false;
      const weakNames = new Set(readElementTokens(row.weak_elements).names);
      const resistNames = new Set(readElementTokens(row.resist_elements).names);
      if (!selectedElements(page, "weak").every((name) => weakNames.has(name))) return false;
      if (!selectedElements(page, "resist").every((name) => resistNames.has(name))) return false;
      return true;
    },
    readBounds(page) {
      const note = page.querySelector("[data-level-range]");
      const parsed = parseBound(page.querySelector("[data-my-level]").value);
      if (parsed.error) {
        myLevel = null;
        paintMyBox(page);
        if (note) {
          note.hidden = false;
          note.textContent = parsed.error;
        }
        return parsed;
      }
      myLevel = parsed.value;
      paintAccuracy();
      paintMyBox(page);
      if (myLevel == null || !page.querySelector("[data-level-range-on]")?.checked) {
        if (note) {
          note.hidden = true;
          note.textContent = "";
        }
        return { min: null, max: null };
      }
      const range = monsterRange(myLevel);
      if (note) {
        note.hidden = false;
        note.textContent = `${rangeLabel(range)} 몬스터입니다. 명중률은 이 레벨 기준이고, 소수점은 올립니다.`;
      }
      return range;
    },
    sortRows(rows) {
      return sortMonsterRows(rows, sortMode);
    },
    renderList(rows, every) {
      allRows = every;
      const values = every.map((row) => hpPerExp(row.hp, row.exp)).filter((value) => value != null);
      const max = values.length ? Math.max(...values) : 0;
      const min = values.length ? Math.min(...values) : 0;
      if (wantSlug && rows.length) {
        const hit = rows.find((row) => slugOf(row) === wantSlug);
        if (hit) selectedId = hit.id;
        wantSlug = "";
      }
      if (!rows.some((row) => row.id === selectedId)) selectedId = rows[0]?.id || "";
      const cards = rows
        .map((row, index) => {
          const ratio = hpPerExp(row.hp, row.exp);
          const width = ratio == null ? 0 : max === min ? 100 : 18 + ((max - ratio) / (max - min)) * 82;
          const accuracy = neededAccuracy(row, myLevel);
          const el = firstElement(row);
          // 작은 가로 카드(2026-11-06 사용자 요청): 그림(레벨 배지) | 이름 / 1 EXP당 HP 막대, 아래 줄 HP·EXP·명중, 속성.
          return `<button type="button" class="mo-card${row.id === selectedId ? " is-on" : ""}${isChaosMonster(row.name) ? " is-chaos" : ""}" data-pick-monster="${row.id}" aria-pressed="${row.id === selectedId}" style="--i:${Math.min(index, 16)}">
            <span class="mo-art element-chip" data-element="${escapeHtml(el)}">${catalogMonsterImage(row) || `<b>${escapeHtml(initial(row.name))}</b>`}<span class="mo-lv">Lv.${row.level == null ? "-" : escapeHtml(formatCount(row.level))}</span></span>
            <span class="mo-name">${isChaosMonster(row.name) ? chaosBadge : ""}<strong title="${escapeHtml(row.name)}">${escapeHtml(row.name)}</strong></span>
            <span class="mo-eff" title="1 HP당 EXP ${escapeHtml(formatExpPerHp(row.hp,row.exp))}">
              <span class="mo-eff-top"><span>1 EXP당 HP</span>${hpCell(ratio)}</span>
              <span class="mo-eff-bar"><i style="width:${width}%"></i></span>
            </span>
            <span class="mo-stats"><span><small>HP</small><strong>${num(row.hp)}</strong></span><span><small>EXP</small><strong>${num(row.exp)}</strong></span>${accuracy != null ? `<span class="mo-acc" title="내 레벨 기준 필요 명중"><small>명중</small><strong>${num(accuracy)}</strong></span>` : ""}</span>
            ${elementTags(row) ? `<span class="mo-tags">${elementTags(row)}</span>` : ""}
          </button>`;
        })
        .join("");
      return `<div class="mo-grid">${cards}</div>`;
    },
    afterPaint(rows, context = {}) {
      const count = root.querySelector("[data-mo-count]");
      if (count) count.textContent = rows.length ? `전체 ${context.total ?? rows.length}마리 · 현재 ${rows.length}마리${sortMode === "eff" ? " · 1 EXP당 HP가 낮을수록 사냥 효율이 좋아요" : ""}` : "";
      if (!rows.some((row) => row.id === selectedId)) selectedId = rows[0]?.id || "";
      paintDetail();
    },
    extraHtml: `<p class="hint" data-level-range hidden></p>`,
    fields: [],
    bind({ root: page, reload, showStatus, repaint, redraw }) {
      repaintList = repaint;
      if (kept) {
        page.querySelector("[data-drop-search]").value = kept.drop ?? "";
        page.querySelector("[data-my-level]").value = kept.level ?? "";
        page.querySelector("[data-level-range-on]").checked = Boolean(kept.range);
        for (const button of page.querySelectorAll("[data-element-toggle]")) {
          const on = (kept[button.dataset.elementGroup] ?? []).includes(button.dataset.element);
          button.setAttribute("aria-pressed", String(on));
          button.classList.toggle("is-on", on);
        }
        for (const button of page.querySelectorAll("[data-sort-mode]")) {
          const on = button.dataset.sortMode === sortMode;
          button.classList.toggle("is-on", on);
          button.setAttribute("aria-pressed", String(on));
        }
      }
      // 처음 내 레벨은 대표 캐릭터 레벨. 비어 있을 때만 채우고, 레범몬 체크는 그대로 꺼 둔다.
      loadMainCharacter().then((state) => {
        const input = page.querySelector("[data-my-level]");
        const main = state.characters.find((item) => item.id === mainCharacterId());
        if (!input || input.value || !main?.level || !root.isConnected) return;
        input.value = String(main.level);
        // 레벨 범위로 거르지 않으므로 목록을 다시 받지 않고 필요 명중만 채운다. 아직 받는 중이면 다 받은 뒤 함께 그려진다.
        if (allRows.length) redraw();
      });
      // 초기화는 레범몬 체크도 끈다(입력칸 값 지우기는 공통 화면이 한다).
      page.addEventListener("click", (event) => {
        if (event.target.closest("[data-reset-search]")) { const box = page.querySelector("[data-level-range-on]"); if (box) box.checked = false; }
      }, true);
      // − / + 로 한 칸씩, 상세의 "내 레벨을 적어 주세요"를 누르면 내 레벨 칸으로 데려가 반짝인다.
      page.addEventListener("click", (event) => {
        const input = page.querySelector("[data-my-level]");
        if (!input) return;
        const step = event.target.closest("[data-my-step]");
        if (step) {
          const now = /^\d+$/.test(input.value.trim()) ? Number(input.value.trim()) : 0;
          const next = Math.min(200, Math.max(1, (now || (Number(step.dataset.myStep) > 0 ? 0 : 2)) + Number(step.dataset.myStep)));
          input.value = String(next);
          input.dispatchEvent(new Event("input", { bubbles: true }));
          return;
        }
        if (event.target.closest("[data-focus-my-level]")) {
          const box = page.querySelector("[data-my-box]");
          box?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
          input.focus({ preventScroll: true });
          box?.classList.remove("is-called"); void box?.offsetWidth; box?.classList.add("is-called");
        }
      });

      // 그림 점검은 도감 관리자에게만 보인다(sql/070).
      reviewer ??= canReviewCatalog();
      void reviewer.then((allowed) => { if (allowed) for (const node of page.querySelectorAll("[data-image-audit],[data-monster-trash]")) node.hidden = false; });

      page.addEventListener("click", (event) => {
        if (event.target.closest("[data-image-audit]")) { openMonsterImageCheck(root, { onChanged: () => repaintList() }); return; }
        if (event.target.closest("[data-catalog-reload]")) { clearCatalogCache(); dropsCache.clear(); repaint(); return; }
        const sortButton = event.target.closest("[data-sort-mode]");
        if (sortButton) {
          sortMode = sortButton.dataset.sortMode;
          sfx("tick");
          for (const button of page.querySelectorAll("[data-sort-mode]")) {
            const on = button === sortButton;
            button.classList.toggle("is-on", on);
            button.setAttribute("aria-pressed", String(on));
          }
          repaint();
          return;
        }
        if (event.target.closest("[data-back-to-list]")) { page.querySelector("[data-pick-monster].is-on")?.scrollIntoView({ behavior: "instant", block: "center" }); return; }
        const card = event.target.closest("[data-pick-monster]");
        if (card && card.dataset.pickMonster !== selectedId) {
          selectedId = card.dataset.pickMonster;
          urlTracks = true;
          sfx("tick");
          for (const item of page.querySelectorAll("[data-pick-monster]")) {
            const on = item.dataset.pickMonster === selectedId;
            item.classList.toggle("is-on", on);
            item.setAttribute("aria-pressed", String(on));
          }
          paintDetail();
          // 좁은 화면은 상세가 카드 아래에 있어 바로 데려가고, "목록으로"로 누른 카드에 돌아온다.
          if (window.matchMedia("(max-width: 1100px)").matches) page.querySelector(".mo-side")?.scrollIntoView({ behavior: "instant", block: "start" });
        }
      });


    },
  });
}
