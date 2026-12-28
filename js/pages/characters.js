import { showGuestPreview } from "../guest-preview.js";
import {
  attachFaceUrls,
  faceMarkup,
  removeCharacterFace,
  saveCharacterFace,
  translateFaceError,
  validateFaceFile,
} from "../character-face.js";
import { translateDbError } from "../db-error.js";
import { BURST_COLORS, burstAt, sfx } from "../effects.js";
import { escapeHtml, formatCount, readBig, readCount, sortByName } from "../format.js";
import { expProgress } from "../exp-progress.js";
import { loadMainCharacter, paintProfileButton } from "../profile.js";
import { filterRows, readLevelFilter } from "../filters.js";
import { availableLabel } from "../homework-calc.js";
import { loadHomeworkStatus } from "../homework-status.js";
import { findJob, jobDisplayName, jobLabel, jobRecord, jobStyle } from "../job-label.js";
import { isHiddenRoute } from "../routes.js";
import { getSupabase } from "../supabase-client.js";
import { notify } from "../toast.js";
import { openQuickStart } from "../quick-start.js";

const baseColumns = "id, account_id, server, name, job, job_id, level, gear_memo, extra_memo";
const tailColumns = "updated_at, jobs(name, color, color_dark)";

function characterSelect({ questsHidden, face, progress }) {
  return [baseColumns, questsHidden ? "quests_hidden" : "", face ? "face_path" : "", progress ? "exp, main_hunt_id" : "", tailColumns]
    .filter(Boolean)
    .join(", ");
}
const mapleland = "메이플랜드";

const blank = {
  id: "",
  account_id: "",
  server: "",
  name: "",
  job: "",
  job_id: "",
  level: "",
  gear_memo: "",
  extra_memo: "",
  pianus_enabled: false,
  papulatus_enabled: false,
  rift_enabled: false,
  quests_hidden: false,
};

export async function render(root) {
  root.innerHTML = `
    <div class="char-page character-page">
    <header class="ym-page-head char-head">
      <div class="char-head-copy">
        <h1>캐릭터</h1>
        <p>계정마다 6명까지 둡니다. 보스 칸을 누르면 그 시각으로 도전 기록이 남습니다.</p>
      </div>
      <div class="char-head-actions" data-character-actions hidden>
        <button class="ym-chip" type="button" data-servers>서버 선택</button>
        <button class="ym-chip" type="button" data-add-account>+ 계정 추가</button>
        <button class="ym-add" type="button" data-add>+ 캐릭터 추가</button>
      </div>
    </header>
    <div data-gate></div>
    <div class="char-layout" data-workspace hidden>
      <div class="char-main">
        <div class="char-toolbar">
          <div class="character-board-head char-server"><h2 data-server-title></h2></div>
          <label class="ym-search"><span class="ym-search-icon" aria-hidden="true"></span><input data-search type="search" placeholder="이름·직업·메모 (예: 전사, 아란)" aria-label="캐릭터 검색" /></label>
          <label class="char-level">
            <span>Lv</span>
            <input data-level-min inputmode="numeric" placeholder="최소" aria-label="레벨 최소" />
            <i aria-hidden="true">~</i>
            <input data-level-max inputmode="numeric" placeholder="최대" aria-label="레벨 최대" />
          </label>
          <div class="char-families" role="group" aria-label="직업 계열" data-char-families></div>
          <span class="char-view" role="group" aria-label="보기 방식">
            <button class="ym-chip" type="button" data-char-view="account">계정별</button>
            <button class="ym-chip" type="button" data-char-view="level">레벨순</button>
          </span>
        </div>
        <div data-list></div>
      </div>
      <aside class="char-side ym-glass">
        <div class="char-side-idle">
          <span class="char-side-orb" aria-hidden="true">캐</span>
          <strong>캐릭터 카드를 눌러 보세요</strong>
          <p>이름·직업·레벨·얼굴·메모를 여기서 고칩니다. 보스 숙제는 숙제 체크리스트로 옮겼어요.</p>
        </div>
      <form class="editor char-form" id="account-form" hidden>
        <h2 data-account-title>계정 추가</h2>
        <label class="field"><span>계정 이름</span><input name="name" required placeholder="예: 본계정" /></label>
        <div class="button-row">
          <button class="primary-button" type="submit">저장</button>
          <button class="secondary-button" type="button" data-cancel-account>취소</button>
        </div>
      </form>
      <form class="editor char-form" id="character-form" hidden>
        <div class="char-form-head"><h2 data-form-title>캐릭터 추가</h2><small class="char-autosave" data-autosave aria-live="polite"></small></div>
        <div class="char-form-body">
        <label class="field"><span>계정</span><select name="account_id" required></select></label>
        <label class="field"><span>캐릭터명</span><input name="name" required /></label>
        <div class="field span-all face-field">
          <span>얼굴</span>
          <div class="face-field-row">
            <span class="face-preview" data-face-preview><span class="char-face is-empty">없음</span></span>
            <input name="face" type="file" accept="image/png,image/jpeg,image/webp,image/gif" aria-label="얼굴 사진" />
            <button class="text-button" type="button" data-clear-face hidden>얼굴 지우기</button>
          </div>
          <small class="field-note">캐릭터, 홈, 무릉에 보입니다. png, jpg, webp, gif, 2MB 이하.</small>
          <small class="field-note" data-face-migrate hidden>얼굴을 저장하려면 Supabase SQL Editor에서 sql/026_character_face.sql 을 실행해 주세요.</small>
        </div>
        <label class="field">
          <span>직업</span>
          <select name="job_id"></select>
          <small class="field-note" data-job-note hidden></small>
        </label>
        <label class="field"><span>레벨</span><input name="level" inputmode="numeric" /></label>
        <label class="field" data-progress-field><span>경험치 <small class="char-exp-hint" data-exp-hint></small></span><input name="exp" inputmode="numeric" placeholder="현재 레벨에서 쌓은 경험치" autocomplete="off" /></label>
        <label class="field" data-progress-field><span>대표 사냥터</span><select name="main_hunt_id"></select><small class="field-note">홈의 "다음 레벨까지 남은 시간"에 씁니다.</small></label>
        <label class="field"><span>장비/스펙 메모</span><textarea name="gear_memo"></textarea></label>
        <label class="field"><span>기타 메모</span><textarea name="extra_memo"></textarea></label>
        <div class="boss-fields span-all" data-quests-hidden-fields>
          <div class="boss-switches">
            <label class="char-switch"><input type="checkbox" name="quests_hidden" /><span>퀘스트에 표시하지 않기</span><span class="char-switch-track" aria-hidden="true"></span></label>
          </div>
          <p class="field-note">켜면 이 캐릭터는 퀘스트 완료 표와 합계에서 빠집니다. 이미 체크한 완료 기록은 그대로 남습니다.</p>
        </div>
        </div>
        <div class="button-row">
          <button class="primary-button" type="submit" data-save>저장</button>
          <button class="secondary-button" type="button" data-cancel>취소</button>
        </div>
      </form>
      </aside>
    </div>
    </div>
  `;
  if (showGuestPreview(root, "로그인하고 캐릭터 관리하기")) return;


  const list = root.querySelector("[data-list]");
  const gate = root.querySelector("[data-gate]");
  const workspace = root.querySelector("[data-workspace]");
  const actions = root.querySelector("[data-character-actions]");
  const form = root.querySelector("#character-form");
  const accountForm = root.querySelector("#account-form");
  const title = root.querySelector("[data-form-title]");
  let rows = [];
  let accounts = [];
  let jobs = [];
  let loadId = 0;
  let questsHiddenReady = true;
  let faceReady = false;
  let progressReady = true;
  let hunts = [];
  let curve = new Map();
  let homeworkStatus = null; // 캐릭터 id → 숙제 요약 (숙제 체크리스트와 같은 기준, 읽기 전용)
  let autosaveTimer = 0;
  const autosaveLabel = root.querySelector("[data-autosave]");
  let faceRemoved = false;
  let faceObjectUrl = "";
  const questsHiddenFields = root.querySelector("[data-quests-hidden-fields]");
  let selectedServer = "메이플랜드";
  const extraServers = new Set();
  const jobNote = root.querySelector("[data-job-note]");

  function showStatus(text, kind) {
    notify(text, kind);
  }

  function countFor(accountId, ignoreId = "") {
    return rows.filter((row) => row.account_id === accountId && row.id !== ignoreId).length;
  }

  function fillAccountOptions(selectedId) {
    const select = form.elements.account_id;
    select.innerHTML = accounts
      .map((account) => {
        const count = countFor(account.id);
        return `<option value="${account.id}">${escapeHtml(account.name)} (${count}/6)</option>`;
      })
      .join("");
    if (selectedId) select.value = selectedId;
  }

  function fillJobOptions(selectedId) {
    const select = form.elements.job_id;
    const groups = [];
    for (const job of jobs) {
      let group = groups.find((item) => item.family === job.family);
      if (!group) {
        group = { family: job.family, jobs: [] };
        groups.push(group);
      }
      group.jobs.push(job);
    }
    const body = groups
      .map((group) => {
        const options = group.jobs
          .map((job) => {
            const label = job.rank ? `${job.rank}차 ${jobDisplayName(job)}` : jobDisplayName(job);
            return `<option value="${escapeHtml(job.id)}">${escapeHtml(label)}</option>`;
          })
          .join("");
        return `<optgroup label="${escapeHtml(group.family)}">${options}</optgroup>`;
      })
      .join("");
    select.innerHTML = `<option value="">선택 안 함</option>${body}`;
    select.value = selectedId && jobs.some((job) => job.id === selectedId) ? selectedId : "";
  }

  function fillForm(character) {
    if (!accounts.length) {
      showStatus("먼저 계정을 만들어 주세요.", "error");
      return;
    }
    form.hidden = false;
    form.dataset.editingId = character.id || "";
    title.textContent = character.id ? "캐릭터 수정" : "캐릭터 추가";
    fillAccountOptions(character.account_id || accounts[0].id);
    fillJobOptions(character.job_id || "");
    fillHuntOptions(character.id || "", character.main_hunt_id || "");
    const linked = Boolean(character.job_id && jobs.some((job) => job.id === character.job_id));
    form.dataset.legacyJob = linked ? "" : character.job || "";
    jobNote.hidden = !form.dataset.legacyJob;
    jobNote.textContent = form.dataset.legacyJob
      ? `목록에 없는 직업입니다: ${character.job}. 다른 직업을 고르지 않으면 이 이름을 유지합니다.`
      : "";
    for (const [key, value] of Object.entries(character)) {
      const field = form.elements.namedItem(key);
      if (
        field &&
        field.type !== "file" &&
        key !== "account_id" &&
        key !== "job_id" &&
        key !== "jobs" &&
        key !== "quests_hidden" &&
        key !== "main_hunt_id" &&
        !key.endsWith("_enabled")
      ) {
        field.value = value ?? "";
      }
    }
    if (form.elements.quests_hidden) form.elements.quests_hidden.checked = Boolean(character.quests_hidden);
    faceRemoved = false;
    releaseFacePreview();
    form.elements.face.value = "";
    form.dataset.facePath = character.face_path || "";
    syncFaceField();
    paintFacePreview(character.face_url || "");
    clearTimeout(autosaveTimer);
    paintExpHint();
    autosaveLabel.textContent = character.id ? "레벨·경험치·메모·스위치는 바로 저장됩니다" : "";
    autosaveLabel.className = "char-autosave";
    form.querySelector("[data-save]").textContent = character.id ? "이름·직업·얼굴 저장" : "저장";
    markEditing();
    form.elements.name.focus({ preventScroll: true });
    // 좁은 화면에서는 편집 칸이 목록 아래에 있으므로 그쪽으로 내려 준다.
    if (window.matchMedia("(max-width: 979px)").matches) form.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  // 대표 사냥터 후보: 이 캐릭터의 사냥 기록. 비워 두면 가장 좋은 기록을 쓴다.
  function fillHuntOptions(characterId, selectedId) {
    const select = form.elements.main_hunt_id;
    const own = hunts.filter((hunt) => hunt.character_id === characterId);
    select.innerHTML = [
      `<option value="">${own.length ? "자동 · 가장 좋은 기록" : "사냥 기록 없음"}</option>`,
      ...own.map(
        (hunt) =>
          `<option value="${escapeHtml(hunt.id)}">${escapeHtml(hunt.title || "이름 없는 기록")} · Lv.${escapeHtml(formatCount(hunt.level))} · 시간당 ${escapeHtml(formatCount(hunt.exp_per_hour))}</option>`,
      ),
    ].join("");
    select.value = own.some((hunt) => hunt.id === selectedId) ? selectedId : "";
    select.disabled = !own.length;
  }

  // 경험치 칸 옆에 이번 레벨 진행률을 보여 준다(레벨업 계산의 경험치 표 기준).
  function paintExpHint() {
    const hint = form.querySelector("[data-exp-hint]");
    if (!hint) return;
    const level = Number(form.elements.level.value);
    const exp = readBig(form.elements.exp.value, "경험치");
    if (exp.error || exp.value == null) {
      hint.textContent = curve.has(level) ? `/ ${formatCount(curve.get(level))}` : "";
      return;
    }
    const result = expProgress({ level, exp: exp.value, curve });
    hint.textContent =
      result.state === "ok" ? `${result.percent}% / ${formatCount(result.need)}` : result.state === "over" ? "이 레벨 필요 경험치보다 큽니다" : "";
    hint.classList.toggle("is-error", result.state === "over");
  }

  // 지금 고치는 캐릭터 카드를 강조한다.
  function markEditing() {
    const id = form.hidden ? "" : form.dataset.editingId;
    for (const card of list.querySelectorAll(".character-row")) {
      card.classList.toggle("is-editing", Boolean(id) && card.querySelector(`[data-edit="${CSS.escape(id)}"]`) !== null);
    }
  }

  function closeForm() {
    clearTimeout(autosaveTimer);
    form.hidden = true;
    form.dataset.editingId = "";
    form.dataset.legacyJob = "";
    form.dataset.facePath = "";
    jobNote.hidden = true;
    faceRemoved = false;
    releaseFacePreview();
    form.reset();
    paintFacePreview("");
    markEditing();
  }

  function syncFaceField() {
    const note = form.querySelector("[data-face-migrate]");
    if (note) note.hidden = faceReady;
    if (form.elements.face) form.elements.face.disabled = !faceReady;
  }

  function releaseFacePreview() {
    if (!faceObjectUrl) return;
    URL.revokeObjectURL(faceObjectUrl);
    faceObjectUrl = "";
  }

  function paintFacePreview(src) {
    const preview = form.querySelector("[data-face-preview]");
    const clear = form.querySelector("[data-clear-face]");
    if (!preview) return;
    if (src) {
      preview.innerHTML = `<img class="char-face" src="${escapeHtml(src)}" alt="" />`;
      if (clear) clear.hidden = !faceReady;
    } else {
      preview.innerHTML = `<span class="char-face is-empty">없음</span>`;
      if (clear) clear.hidden = true;
    }
  }

  // 얼굴 사진이 없으면 직업 색 테두리 안에 이름 첫 글자를 보여 준다.
  function faceHtml(row) {
    if (row.face_url) return faceMarkup(row.face_url);
    return `<span class="char-face is-letter" aria-hidden="true">${escapeHtml([...String(row.name ?? "").trim()][0] || "?")}</span>`;
  }

  function expBar(row) {
    if (!progressReady) return "";
    const result = expProgress({ level: row.level, exp: row.exp, curve });
    if (result.state !== "ok") return "";
    return `<span class="char-exp" title="경험치 ${escapeHtml(formatCount(result.current))} / ${escapeHtml(formatCount(result.need))}"><span class="char-exp-track"><i style="--w:${Math.max(1, result.ratio * 100)}%"></i></span><span>${result.percent}%</span></span>`;
  }

  // 카드 아래 숙제 칩: 할 수 있으면 색, 이미 했으면(다시 가능 전) 회색. 누르면 숙제 체크리스트로 간다.
  function homeworkChips(row) {
    const items = homeworkStatus ? homeworkStatus(row.id) : [];
    if (!items.length) return "";
    const now = Date.now();
    return `<a class="char-hw" href="/homework/" aria-label="${escapeHtml(row.name)} 숙제: ${escapeHtml(items.map((item) => `${item.name} ${item.done ? "완료" : "가능"}`).join(", "))}">${items
      .map((item) => `<span class="char-hw-chip${item.custom ? " is-custom" : ` is-${item.key}`}${item.done ? " is-done" : ""}" title="${escapeHtml(item.done ? `${item.name} 완료 · ${availableLabel(item.next, now)}부터 다시 가능` : `${item.name} 지금 가능`)}">${item.done ? "✓ " : ""}${escapeHtml(item.short)}</span>`)
      .join("")}</a>`;
  }

  // 보기 방식: 계정별(기본) / 레벨순(모든 계정을 한 판에 레벨 높은 순, 2026-10-27 사용자 요청). 이 기기에 기억한다.
  const VIEW_KEY = "maple-note-characters-view";
  let viewMode = "account";
  try {
    if (localStorage.getItem(VIEW_KEY) === "level") viewMode = "level";
  } catch {
    // 저장소를 못 쓰면 계정별로 시작한다.
  }

  // 직업 계열로 나눠 보기(2026-12-28 사용자 요청): 전체 · 전사 · 마법사 · 궁수 · 도적 · 해적 (+ 직업 미정). 아란·소울마스터 같은
  // 직업도 DB jobs.family 를 따라 묶인다(아란 = 전사, sql/093). 고른 계열은 이 기기에 기억한다.
  const FAMILIES = ["전사", "마법사", "궁수", "도적", "해적"];
  const FAMILY_COLORS = { 전사: "#f87171", 마법사: "#38bdf8", 궁수: "#4ade80", 도적: "#d8b4fe", 해적: "#c4a484" };
  const NO_FAMILY = "직업 미정";
  const FAMILY_KEY = "maple-note-characters-family";
  let familyPick = "";
  try {
    familyPick = localStorage.getItem(FAMILY_KEY) || "";
  } catch {
    // 저장소를 못 쓰면 전체로 시작한다.
  }

  function jobOf(row) {
    return jobs.find((job) => job.id === row.job_id) || findJob(jobs, row.job) || null;
  }

  function familyOf(row) {
    const family = jobOf(row)?.family;
    return FAMILIES.includes(family) ? family : NO_FAMILY;
  }

  function paintFamilies(serverRows) {
    const box = root.querySelector("[data-char-families]");
    if (!box) return;
    const counts = new Map();
    for (const row of serverRows) counts.set(familyOf(row), (counts.get(familyOf(row)) ?? 0) + 1);
    const names = [...FAMILIES, ...(counts.get(NO_FAMILY) ? [NO_FAMILY] : [])];
    if (familyPick && !names.includes(familyPick)) familyPick = "";
    const chip = (value, label, count) => `<button type="button" class="char-family${familyPick === value ? " is-on" : ""}${count ? "" : " is-zero"}" data-char-family="${escapeHtml(value)}" aria-pressed="${familyPick === value}"${FAMILY_COLORS[value] ? ` style="--fam:${FAMILY_COLORS[value]}"` : ""}><i aria-hidden="true"></i>${escapeHtml(label)}<b>${count}</b></button>`;
    box.innerHTML = chip("", "전체", serverRows.length) + names.map((name) => chip(name, name, counts.get(name) ?? 0)).join("");
  }

  function paintViewToggle() {
    for (const button of root.querySelectorAll("[data-char-view]")) {
      button.setAttribute("aria-pressed", String(button.dataset.charView === viewMode));
    }
  }

  function expOf(row) {
    try {
      return BigInt(row.exp ?? 0);
    } catch {
      return 0n;
    }
  }

  // 레벨 높은 순 → 같은 레벨이면 경험치 많은 순 → 이름순
  function compareLevel(a, b) {
    const level = (b.level ?? -1) - (a.level ?? -1);
    if (level) return level;
    const exp = expOf(b) - expOf(a);
    if (exp) return exp > 0n ? 1 : -1;
    return a.name.localeCompare(b.name, "ko");
  }

  // 레벨순 카드의 계정 표시: 계정마다 다른 색(계정 순서대로 돌려 씀), 한 줄로 줄이고 전체 이름은 title
  const ACCOUNT_HUES = [295, 25, 150, 210, 85, 340, 180, 260];

  function accountBadge(account) {
    if (!account) return "";
    const order = Math.max(0, accounts.findIndex((item) => item.id === account.id));
    return `<span class="char-account" style="--acc:${ACCOUNT_HUES[order % ACCOUNT_HUES.length]}" title="${escapeHtml(account.name)}"><i aria-hidden="true"></i><span>${escapeHtml(account.name)}</span></span>`;
  }

  function characterCard(row, index, { account = null } = {}) {
    const job = jobRecord(row) || findJob(jobs, row.job);
    const style = [jobStyle(job), `--i:${Math.min(index, 12)}`].filter(Boolean).join(";");
    const jobText = job ? jobLabel(jobDisplayName(job), job) : escapeHtml(row.job || "직업 없음");
    const notes = [
      row.gear_memo ? ["장비", row.gear_memo] : null,
      row.extra_memo ? ["기타", row.extra_memo] : null,
    ].filter(Boolean);
    const noteHtml = notes.length
      ? `<div class="character-notes">${notes
          .map(([label, text]) => `<p class="character-note"><span>${label}</span>${escapeHtml(text)}</p>`)
          .join("")}</div>`
      : "";
    const editing = form.dataset.editingId === row.id;
    return `
      <li class="character-row${editing ? " is-editing" : ""}" style="${style}">
        <span class="char-card-bar" aria-hidden="true"></span>
        <button class="character-row-main" type="button" data-edit="${row.id}" aria-label="${escapeHtml(row.name)} 고치기">
          ${faceHtml(row)}
          <span class="character-copy">
            <span class="character-title"><strong class="character-name">${escapeHtml(row.name)}</strong><span class="character-level">Lv.${escapeHtml(formatCount(row.level))}</span></span>
            <span class="character-job">${jobText}${row.quests_hidden && !isHiddenRoute("my-quests") ? `<span class="tag">퀘스트 제외</span>` : ""}</span>
          </span>
        </button>
        ${expBar(row)}
        <span class="row-actions">
          <button class="text-button" type="button" data-edit="${row.id}">수정</button>
          <button class="text-button is-danger" type="button" data-delete="${row.id}">삭제</button>
        </span>
        ${account ? `<div class="char-account-line">${accountBadge(account)}</div>` : ""}
        ${homeworkChips(row)}
        ${noteHtml}
      </li>
    `;
  }

  function serverNames() {
    const names = new Set(rows.map((row) => row.server).filter(Boolean));
    for (const name of extraServers) names.add(name);
    names.add(mapleland);
    const rest = [...names].filter((name) => name !== mapleland).sort((a, b) => a.localeCompare(b, "ko"));
    return [mapleland, ...rest];
  }

  function serverPick(name) {
    const count = rows.filter((row) => row.server === name).length;
    if (name === mapleland) {
      return `<button class="server-pick server-pick-brand" type="button" data-open-server="${escapeHtml(name)}" aria-label="메이플랜드, ${count}명"><img src="img/mapleland.png" alt="" /><span>${count}명</span></button>`;
    }
    return `<button class="server-pick" type="button" data-open-server="${escapeHtml(name)}"><strong>${escapeHtml(name)}</strong><span>${count}명</span></button>`;
  }

  function paintGate() {
    selectedServer = "";
    workspace.hidden = true;
    actions.hidden = true;
    gate.hidden = false;
    closeForm();
    accountForm.hidden = true;
    const names = serverNames();
    const picks = `<div class="server-picks">${names.map((name) => serverPick(name)).join("")}</div>`;
    gate.innerHTML = `
      <div class="server-gate ym-glass">
        <div class="character-board-head">
          <h2>서버 선택</h2>
          <p>캐릭터는 서버별로 따로 모아 봅니다.</p>
        </div>
        ${picks}
        <form class="server-new" data-new-server>
          <label class="field"><span>다른 서버</span><input name="server" placeholder="서버 이름" /></label>
          <button class="primary-button" type="submit">들어가기</button>
        </form>
      </div>
    `;
  }

  function openServer(name) {
    selectedServer = name;
    extraServers.add(name);
    gate.hidden = true;
    workspace.hidden = false;
    actions.hidden = false;
    const title = root.querySelector("[data-server-title]");
    if (name === mapleland) {
      title.innerHTML = `<button class="server-brand" type="button" data-servers aria-label="메이플랜드, 서버 선택"><img src="img/mapleland.png" alt="" /></button>`;
    } else {
      title.textContent = name;
    }
    paintList();
  }

  function paintList() {
    if (!selectedServer) {
      paintGate();
      return;
    }
    const serverRows = rows.filter((row) => row.server === selectedServer);
    if (!accounts.length) {
      // 처음 온 사람은 계정 → 캐릭터를 따로 만들지 않고 한 창에서 같이 만든다(2026-12-09 사용자 요청, js/quick-start.js).
      list.innerHTML = `<div class="qs-empty ym-glass"><button type="button" class="qc-add-char is-big" data-quick-start aria-label="계정·캐릭터 만들기"><i aria-hidden="true"></i></button><div><b>아직 캐릭터가 없어요</b><small>+ 를 눌러 계정과 캐릭터를 한 번에 만들어 보세요.</small></div></div>`;
      return;
    }
    paintFamilies(serverRows);
    // 검색은 이름·메모에 더해 직업 이름과 계열도 본다("전사"·"아란"으로 찾기).
    const searchable = serverRows
      .filter((row) => !familyPick || familyOf(row) === familyPick)
      .map((row) => ({ ...row, job_search: [jobOf(row) ? jobDisplayName(jobOf(row)) : row.job, familyOf(row)].filter(Boolean).join(" ") }));
    const filtered = filterRows(searchable, {
      query: root.querySelector("[data-search]").value,
      fields: ["name", "gear_memo", "extra_memo", "job_search"],
      levelMode: "point",
      levelField: "level",
      filter: readLevelFilter(
        root.querySelector("[data-level-min]").value,
        root.querySelector("[data-level-max]").value,
      ),
    });
    if (filtered.error) {
      list.innerHTML = `<p class="empty">${filtered.error}</p>`;
      return;
    }
    const visibleRows = filtered.rows;
    const searching = Boolean(
      familyPick ||
      root.querySelector("[data-search]").value.trim() ||
        root.querySelector("[data-level-min]").value.trim() ||
        root.querySelector("[data-level-max]").value.trim(),
    );
    paintViewToggle();
    if (viewMode === "level") {
      const accountById = new Map(accounts.map((account) => [account.id, account]));
      const ranked = [...visibleRows].sort(compareLevel);
      list.innerHTML = ranked.length
        ? `<div class="character-accounts is-level"><section class="account-block ym-glass char-level-block">
            <div class="account-head"><h2>레벨순</h2><span class="char-pips-count">${ranked.length}명</span></div>
            <ul class="character-rows">${ranked.map((row, index) => characterCard(row, index, { account: accountById.get(row.account_id) ?? null })).join("")}</ul>
          </section></div>`
        : `<p class="empty">${searching ? "검색 결과가 없습니다. 검색어·레벨 범위·직업 계열을 바꿔 보세요." : "이 서버에는 아직 캐릭터가 없습니다. 캐릭터 추가로 넣어 주세요."}</p>`;
      return;
    }
    let cardIndex = 0;
    const blocks = accounts
      .map((account, accountIndex) => {
        const members = visibleRows
          .filter((row) => row.account_id === account.id)
          .sort((a, b) => (b.level ?? -1) - (a.level ?? -1) || a.name.localeCompare(b.name, "ko"));
        if (!members.length && (searching || countFor(account.id) > 0)) return "";
        const count = countFor(account.id);
        const full = count >= 6;
        const pips = Array.from({ length: 6 }, (_, slot) => `<i class="${slot < count ? "is-on" : ""}"></i>`).join("");
        // 검색 중이 아니면 남은 칸을 점선 카드로 보여 주고, 누르면 이 계정에 캐릭터를 추가한다.
        const slot = !full && !searching
          ? `<li class="char-slot"><button type="button" data-add-character="${account.id}">+ 캐릭터 추가 <span>빈 칸 ${6 - count}</span></button></li>`
          : "";
        return `
          <section class="account-block ym-glass" style="--g:${Math.min(accountIndex, 6)}">
            <div class="account-head">
              <h2 title="${escapeHtml(account.name)}">${escapeHtml(account.name)}</h2>
              <span class="char-pips" aria-hidden="true">${pips}</span>
              <span class="char-pips-count${full ? " is-full" : ""}">${count}/6</span>
              <div class="account-tools">
                <button class="text-button" type="button" data-edit-account="${account.id}">이름 변경</button>
                <button class="text-button is-danger" type="button" data-delete-account="${account.id}">삭제</button>
              </div>
            </div>
            <ul class="character-rows">${members.map((row) => characterCard(row, cardIndex++)).join("")}${slot}</ul>
          </section>
        `;
      })
      .join("");
    list.innerHTML = blocks
      ? `<div class="character-accounts">${blocks}</div>`
      : `<p class="empty">${
          searching
            ? "검색 결과가 없습니다. 검색어·레벨 범위·직업 계열을 바꿔 보세요."
            : "이 서버에는 아직 캐릭터가 없습니다. 캐릭터 추가로 넣어 주세요."
        }</p>`;
  }

  function columnMissing(error, pattern) {
    const raw = error?.message || "";
    return pattern.test(raw) && /could not find|schema cache|does not exist/i.test(raw);
  }

  function questsHiddenMissing(error) {
    return columnMissing(error, /quests_hidden/);
  }

  // sql/029 실행 전이면 exp·main_hunt_id 칸이 없다. 경고 없이 빼고 읽는다(새 기능이라 안내는 폼에서).
  function progressColumnMissing(error) {
    const raw = `${error?.message || ""} ${error?.details || ""}`;
    return /\bexp\b|main_hunt_id/i.test(raw) && /could not find|schema cache|does not exist/i.test(raw);
  }

  function faceColumnMissing(error) {
    const raw = `${error?.message || ""} ${error?.details || ""}`;
    return /face_path/i.test(raw) && /could not find|schema cache|does not exist/i.test(raw);
  }

  async function loadCharacters() {
    const current = ++loadId;
    list.innerHTML = `<p class="empty">캐릭터를 불러오는 중입니다.</p>`;
    const supabase = await getSupabase();
    const [accountResult, jobResult, huntResult, curveResult] = await Promise.all([
      supabase.from("accounts").select("id, name").order("name"),
      supabase.from("jobs").select("id, family, rank, name, color, color_dark, sort_order").order("sort_order"),
      supabase.from("hunts").select("id, title, character_id, level, exp_per_hour, created_at").order("created_at", { ascending: false }),
      supabase.from("level_exp").select("level, exp_to_next"),
    ]);
    if (current !== loadId || !list.isConnected) return;
    let withQuestsHidden = true;
    let withFace = true;
    let withProgress = true;
    let columnWarning = null;
    let characters = await supabase
      .from("characters")
      .select(characterSelect({ questsHidden: withQuestsHidden, face: withFace, progress: withProgress }))
      .order("updated_at", { ascending: false });
    while (
      characters.error &&
      (questsHiddenMissing(characters.error) ||
        faceColumnMissing(characters.error) ||
        progressColumnMissing(characters.error))
    ) {
      const nextQuests = withQuestsHidden && !questsHiddenMissing(characters.error);
      const nextFace = withFace && !faceColumnMissing(characters.error);
      const nextProgress = withProgress && !progressColumnMissing(characters.error);
      if (nextQuests === withQuestsHidden && nextFace === withFace && nextProgress === withProgress) break;
      if (questsHiddenMissing(characters.error)) {
        columnWarning = columnWarning || characters.error;
      }
      withQuestsHidden = nextQuests;
      withFace = nextFace;
      withProgress = nextProgress;
      characters = await supabase
        .from("characters")
        .select(characterSelect({ questsHidden: withQuestsHidden, face: withFace, progress: withProgress }))
        .order("updated_at", { ascending: false });
      if (current !== loadId || !list.isConnected) return;
    }
    const error = accountResult.error || characters.error || jobResult.error;
    if (error) {
      rows = [];
      accounts = [];
      jobs = [];
      list.innerHTML = "";
      showStatus(translateDbError(error), "error");
      return;
    }
    questsHiddenReady = withQuestsHidden;
    faceReady = withFace;
    progressReady = withProgress;
    hunts = huntResult.error ? [] : huntResult.data ?? [];
    curve = new Map((curveResult.error ? [] : curveResult.data ?? []).map((row) => [row.level, row.exp_to_next]));
    for (const field of form.querySelectorAll("[data-progress-field]")) field.hidden = !progressReady;
    syncFaceField();
    // 퀘스트 화면을 숨긴 동안(routes.js dev)은 퀘스트 관련 칸·배지도 숨긴다.
    questsHiddenFields.hidden = !questsHiddenReady || isHiddenRoute("my-quests");
    accounts = sortByName(accountResult.data ?? []);
    jobs = jobResult.data ?? [];
    rows = characters.data ?? [];
    if (withFace) await attachFaceUrls(supabase, rows);
    if (current !== loadId || !list.isConnected) return;
    if (columnWarning) showStatus(translateDbError(columnWarning), "error");
    if (selectedServer) openServer(selectedServer);
    else paintGate();
    // 숙제 요약은 카드를 먼저 그린 뒤 따로 불러와 붙인다.
    const status = await loadHomeworkStatus(supabase);
    if (current !== loadId || !list.isConnected) return;
    homeworkStatus = status;
    if (selectedServer) paintList();
  }

  function readForm() {
    const accountId = form.elements.account_id.value;
    const name = form.elements.name.value.trim();
    if (!selectedServer) return { error: "서버를 먼저 선택해 주세요." };
    if (!accounts.length) return { error: "먼저 계정을 만들어 주세요." };
    if (!accountId) return { error: "캐릭터를 넣을 계정을 선택해 주세요." };
    if (!name) return { error: "캐릭터명을 입력해 주세요." };
    const editingId = form.dataset.editingId || "";
    if (countFor(accountId, editingId) >= 6) {
      return { error: "한 계정에는 캐릭터를 6개까지 만들 수 있습니다." };
    }
    const level = readCount(form.elements.level.value, "레벨", 1);
    if (level.error) return level;
    const exp = progressReady ? readBig(form.elements.exp.value, "경험치") : { value: null };
    if (exp.error) return exp;
    return {
      value: {
        account_id: accountId,
        server: selectedServer,
        name,
        job_id: form.elements.job_id.value || null,
        job: jobs.find((job) => job.id === form.elements.job_id.value)?.name || form.dataset.legacyJob || null,
        level: level.value,
        gear_memo: form.elements.gear_memo.value.trim() || null,
        extra_memo: form.elements.extra_memo.value.trim() || null,
        ...(questsHiddenReady ? { quests_hidden: form.elements.quests_hidden.checked } : {}),
        ...(progressReady ? { exp: exp.value == null ? null : exp.value.toString(), main_hunt_id: form.elements.main_hunt_id.value || null } : {}),
      },
    };
  }

  root.addEventListener("input", (event) => {
    if (event.target.closest("[data-search], [data-level-min], [data-level-max]")) paintList();
    if (event.target === form.elements.level || event.target === form.elements.exp) paintExpHint();
    if (event.target === form.elements.gear_memo || event.target === form.elements.extra_memo) {
      clearTimeout(autosaveTimer);
      const name = event.target.name;
      autosaveTimer = setTimeout(() => saveInstant(name), 800);
    }
  });

  // ── 즉시 저장: 수정 중인 캐릭터의 레벨·경험치·대표 사냥터·메모·스위치(사용자 결정 2026-10-10) ──
  // 이름·직업·계정·얼굴은 실수로 바뀌면 되돌리기 어려우므로 저장 버튼으로만 바꾼다.
  const instantFields = new Set(["level", "exp", "main_hunt_id", "gear_memo", "extra_memo", "quests_hidden"]);

  function instantValue(name) {
    const field = form.elements.namedItem(name);
    if (name === "level") {
      const level = readCount(field.value, "레벨", 1);
      if (level.error) return level;
      return level.value == null ? { error: "레벨을 입력해 주세요." } : level;
    }
    if (name === "exp") {
      const exp = readBig(field.value, "경험치");
      return exp.error ? exp : { value: exp.value == null ? null : exp.value.toString() };
    }
    if (name === "main_hunt_id") return { value: field.value || null };
    if (name === "gear_memo" || name === "extra_memo") return { value: field.value.trim() || null };
    return { value: field.checked };
  }

  function showAutosave(text, kind) {
    autosaveLabel.textContent = text;
    autosaveLabel.className = `char-autosave${kind ? ` is-${kind}` : ""}`;
  }

  async function saveInstant(name) {
    const id = form.dataset.editingId;
    if (!id || form.hidden || !instantFields.has(name)) return;
    if ((name === "exp" || name === "main_hunt_id") && !progressReady) return;
    const row = rows.find((item) => item.id === id);
    if (!row) return;
    const parsed = instantValue(name);
    if (parsed.error) {
      showAutosave(parsed.error, "error");
      return;
    }
    if (String(row[name] ?? "") === String(parsed.value ?? "")) return;
    showAutosave("저장 중…", "saving");
    const supabase = await getSupabase();
    const { error } = await supabase.from("characters").update({ [name]: parsed.value }).eq("id", id);
    if (!list.isConnected) return;
    if (error) {
      sfx("fail");
      showAutosave(translateDbError(error), "error");
      return;
    }
    row[name] = parsed.value;
    if (typeof parsed.value === "boolean") sfx(parsed.value ? "check" : "uncheck");
    else sfx("tick");
    showAutosave("저장됨 ✓", "saved");
    if (form.dataset.editingId === id) paintList();
    if (name === "level") refreshProfile();
  }

  form.addEventListener("change", (event) => {
    const name = event.target.name;
    if (!name || !instantFields.has(name)) return;
    if (name === "gear_memo" || name === "extra_memo") clearTimeout(autosaveTimer);
    saveInstant(name);
  });

  // 수정 중 숫자 칸에서 Enter는 폼 전체 저장(폼 닫힘) 대신 그 칸만 저장한다.
  form.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !form.dataset.editingId) return;
    if (event.target !== form.elements.level && event.target !== form.elements.exp) return;
    event.preventDefault();
    event.target.blur();
  });

  // 헤더 프로필(대표 캐릭터 목록)도 이름·레벨·얼굴 변경을 따라가게 한다.
  function refreshProfile() {
    loadMainCharacter(true).then(paintProfileButton);
  }

  root.addEventListener("submit", (event) => {
    const serverForm = event.target.closest("[data-new-server]");
    if (!serverForm) return;
    event.preventDefault();
    const name = serverForm.elements.server.value.trim();
    if (!name) {
      showStatus("서버 이름을 입력해 주세요.", "error");
      return;
    }
    openServer(name);
  });

  root.addEventListener("click", async (event) => {
    const familyButton = event.target.closest("[data-char-family]");
    if (familyButton) {
      const next = familyButton.dataset.charFamily;
      familyPick = familyPick === next ? "" : next;
      try {
        localStorage.setItem(FAMILY_KEY, familyPick);
      } catch {
        // 기억만 못 한다.
      }
      sfx("tick");
      paintList();
      root.querySelector(`[data-char-family="${CSS.escape(familyPick)}"]`)?.focus();
      return;
    }
    const viewButton = event.target.closest("[data-char-view]");
    if (viewButton) {
      if (viewButton.dataset.charView === viewMode) return;
      viewMode = viewButton.dataset.charView === "level" ? "level" : "account";
      try {
        localStorage.setItem(VIEW_KEY, viewMode);
      } catch {
        // 기억만 못 한다.
      }
      sfx("tick");
      paintList();
      return;
    }
    const openServerButton = event.target.closest("[data-open-server]");
    if (openServerButton) openServer(openServerButton.dataset.openServer);
    if (event.target.closest("[data-servers]")) paintGate();
    if (event.target.closest("[data-quick-start]")) {
      sfx("tick");
      void openQuickStart({ onDone: () => void loadCharacters() });
      return;
    }
    if (event.target.closest("[data-add-account]")) {
      accountForm.hidden = false;
      accountForm.dataset.editingId = "";
      root.querySelector("[data-account-title]").textContent = "계정 추가";
      accountForm.reset();
      accountForm.elements.name.focus();
    }
    if (event.target.closest("[data-cancel-account]")) {
      accountForm.hidden = true;
      accountForm.dataset.editingId = "";
    }
    if (event.target.closest("[data-add]")) {
      showStatus("", "info");
      fillForm(blank);
    }
    if (event.target.closest("[data-cancel]")) closeForm();

    const addForAccount = event.target.closest("[data-add-character]");
    if (addForAccount) {
      if (addForAccount.disabled) return;
      showStatus("", "info");
      fillForm({ ...blank, account_id: addForAccount.dataset.addCharacter });
    }

    const editAccountButton = event.target.closest("[data-edit-account]");
    if (editAccountButton) {
      const account = accounts.find((item) => item.id === editAccountButton.dataset.editAccount);
      if (!account) return;
      accountForm.hidden = false;
      accountForm.dataset.editingId = account.id;
      root.querySelector("[data-account-title]").textContent = "계정 이름 수정";
      accountForm.elements.name.value = account.name;
      accountForm.elements.name.focus();
    }

    const deleteAccountButton = event.target.closest("[data-delete-account]");
    if (deleteAccountButton) {
      const account = accounts.find((item) => item.id === deleteAccountButton.dataset.deleteAccount);
      if (!account) return;
      if (!window.confirm(`${account.name} 계정을 삭제할까요? 캐릭터가 있으면 삭제되지 않습니다.`)) return;
      const supabase = await getSupabase();
      const { error } = await supabase.from("accounts").delete().eq("id", account.id);
      if (error) {
        showStatus(translateDbError(error), "error");
        return;
      }
      showStatus("계정을 삭제했습니다.", "info");
      await loadCharacters();
    }

    const editButton = event.target.closest("[data-edit]");
    if (editButton) {
      const row = rows.find((item) => item.id === editButton.dataset.edit);
      if (!row) return;
      showStatus("", "info");
      fillForm(row);
    }

    const deleteButton = event.target.closest("[data-delete]");
    if (!deleteButton) return;
    const row = rows.find((item) => item.id === deleteButton.dataset.delete);
    if (!row) return;
    if (!window.confirm(`${row.name} 캐릭터를 삭제할까요? 삭제한 내용은 되돌릴 수 없습니다.`)) return;
    deleteButton.disabled = true;
    const supabase = await getSupabase();
    const { error } = await supabase.from("characters").delete().eq("id", row.id);
    if (error) {
      deleteButton.disabled = false;
      showStatus(translateDbError(error), "error");
      return;
    }
    await removeCharacterFace(supabase, row.face_path);
    sfx("fail");
    if (form.dataset.editingId === row.id) closeForm();
    showStatus("캐릭터를 삭제했습니다.", "info");
    await loadCharacters();
    refreshProfile();
  });

  accountForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = accountForm.elements.name.value.trim();
    if (!name) {
      showStatus("계정 이름을 입력해 주세요.", "error");
      return;
    }
    const supabase = await getSupabase();
    const id = accountForm.dataset.editingId;
    const query = id
      ? supabase.from("accounts").update({ name }).eq("id", id)
      : supabase.from("accounts").insert({ name });
    const { error } = await query;
    if (error) {
      showStatus(translateDbError(error), "error");
      return;
    }
    sfx("check");
    burstAt(accountForm.querySelector("button[type='submit']"), BURST_COLORS.mid, 22, 1);
    accountForm.hidden = true;
    accountForm.dataset.editingId = "";
    showStatus(id ? "계정 이름을 수정했습니다." : "계정을 저장했습니다.", "info");
    await loadCharacters();
  });

  form.elements.face.addEventListener("change", () => {
    const file = form.elements.face.files?.[0];
    if (!file) return;
    const check = validateFaceFile(file);
    if (check.error) {
      form.elements.face.value = "";
      showStatus(check.error, "error");
      return;
    }
    faceRemoved = false;
    releaseFacePreview();
    faceObjectUrl = URL.createObjectURL(file);
    paintFacePreview(faceObjectUrl);
  });

  form.querySelector("[data-clear-face]").addEventListener("click", () => {
    form.elements.face.value = "";
    faceRemoved = true;
    releaseFacePreview();
    paintFacePreview("");
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const parsed = readForm();
    if (parsed.error) {
      showStatus(parsed.error, "error");
      return;
    }
    const file = form.elements.face.files?.[0] || null;
    if (file) {
      const check = validateFaceFile(file);
      if (check.error) {
        showStatus(check.error, "error");
        return;
      }
    }
    const saveButton = form.querySelector("[data-save]");
    saveButton.disabled = true;
    showStatus("저장하는 중입니다.", "info");
    try {
      const supabase = await getSupabase();
      const id = form.dataset.editingId;
      const creating = !id;
      const query = id
        ? supabase.from("characters").update(parsed.value).eq("id", id).select("id").single()
        : supabase.from("characters").insert(parsed.value).select("id").single();
      const { data, error } = await query;
      if (error) {
        showStatus(translateDbError(error), "error");
        return;
      }
      const characterId = data.id;
      form.dataset.editingId = characterId;
      if (faceReady && (file || faceRemoved)) {
        const faceResult = await saveCharacterFace(supabase, {
          characterId,
          file,
          previousPath: form.dataset.facePath || "",
          remove: faceRemoved && !file,
        });
        if (faceResult.error) {
          title.textContent = "캐릭터 수정";
          showStatus(
            creating
              ? `캐릭터는 저장했습니다. ${translateFaceError(faceResult.error)}`
              : translateFaceError(faceResult.error),
            "error",
          );
          return;
        }
        if (faceResult.changed) {
          const { error: faceError } = await supabase
            .from("characters")
            .update({ face_path: faceResult.path })
            .eq("id", characterId);
          if (faceError) {
            title.textContent = "캐릭터 수정";
            showStatus(
              creating ? `캐릭터는 저장했습니다. ${translateDbError(faceError)}` : translateDbError(faceError),
              "error",
            );
            return;
          }
        }
      }
      sfx("check");
      burstAt(saveButton, BURST_COLORS.mid, 22, 1);
      closeForm();
      showStatus(creating ? "캐릭터를 저장했습니다." : "캐릭터를 수정했습니다.", "info");
      await loadCharacters();
      refreshProfile();
    } catch (error) {
      showStatus(translateFaceError(error), "error");
    } finally {
      saveButton.disabled = false;
    }
  });

  await loadCharacters();
}
