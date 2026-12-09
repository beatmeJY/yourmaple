// 계정·캐릭터 한 번에 만들기(2026-12-09 사용자 요청): 처음 온 사람이 계정을 만들고 → 캐릭터를 따로 만드는 번거로움을 줄인다.
// 캐릭터 이름을 쓰면 아래에 빈 칸이 하나 더 생기고(계정당 6칸), 마지막 계정에 캐릭터를 쓰면 계정 칸도 하나 더 생긴다.
// 빈 칸은 저장할 때 무시한다. 서버는 메이플랜드. 레벨·직업은 비워도 되고 나중에 캐릭터 관리에서 고칠 수 있다.
import { translateDbError } from "./db-error.js";
import { sfx } from "./effects.js";
import { escapeHtml } from "./format.js";
import { jobDisplayName, maxLevelOf } from "./job-label.js";
import { getSupabase } from "./supabase-client.js";
import { notify } from "./toast.js";

export const QUICK_START_SERVER = "메이플랜드";
const ACCOUNT_LIMIT = 6;
const MAX_ACCOUNTS = 10;

function jobOptions(jobs) {
  const groups = [];
  for (const job of jobs) {
    let group = groups.find(g => g.family === job.family);
    if (!group) groups.push(group = { family: job.family, jobs: [] });
    group.jobs.push(job);
  }
  return `<option value="">직업 (나중에)</option>${groups.map(g => `<optgroup label="${escapeHtml(g.family)}">${g.jobs.map(job => `<option value="${escapeHtml(job.id)}">${escapeHtml(job.rank ? `${job.rank}차 ${jobDisplayName(job)}` : jobDisplayName(job))}</option>`).join("")}</optgroup>`).join("")}`;
}

/** 화면의 칸을 읽어 저장할 계정·캐릭터 목록으로. 결과: { value: [{ name, characters: [{ name, level, job_id }] }] } 또는 { error, field } */
export function readQuickStart(blocks, existingNames = new Set(), jobs = [], used = new Map()) {
  const value = [], seen = new Set(existingNames);
  for (const block of blocks) {
    const rows = block.rows.filter(r => r.name.trim() || r.level.trim() || r.job_id);
    if (!rows.length) continue;
    const accountName = block.name.trim();
    if (!accountName) return { error: "계정 이름을 적어 주세요.", field: block.nameField };
    if (accountName.length > 30) return { error: "계정 이름이 너무 깁니다.", field: block.nameField };
    // 이미 있는 계정 이름이면 그 계정에 넣는다(남은 자리만큼).
    const room = ACCOUNT_LIMIT - (used.get(accountName) ?? 0);
    if (rows.length > room) return { error: room > 0 ? `"${accountName}" 계정에는 ${room}명만 더 넣을 수 있어요(계정당 6명).` : `"${accountName}" 계정은 6명이 다 찼어요. 다른 계정 이름을 적어 주세요.`, field: block.nameField };
    const characters = [];
    for (const row of rows) {
      const name = row.name.trim();
      if (!name) return { error: "캐릭터 이름을 적어 주세요.", field: row.nameField };
      if (name.length > 30) return { error: "캐릭터 이름이 너무 깁니다.", field: row.nameField };
      if (seen.has(name)) return { error: `"${name}" 캐릭터가 이미 있어요.`, field: row.nameField };
      seen.add(name);
      let level = null;
      if (row.level.trim()) {
        level = Number(row.level.trim());
        const jobName = jobs.find(j => j.id === row.job_id)?.name ?? "";
        const max = maxLevelOf(jobName);
        if (!Number.isInteger(level) || level < 1 || level > max) return { error: `레벨은 1~${max} 사이 정수로 적어 주세요.`, field: row.levelField };
      }
      characters.push({ name, level, job_id: row.job_id || null });
    }
    value.push({ name: accountName, characters });
  }
  if (!value.length) return { error: "캐릭터 이름을 하나 이상 적어 주세요.", field: blocks[0]?.rows[0]?.nameField };
  return { value };
}

/** 계정·캐릭터 만들기 창을 연다. 만들면 onDone({ accounts, characters }) */
export async function openQuickStart({ onDone } = {}) {
  const supabase = await getSupabase();
  const [jobResult, accountResult, characterResult] = await Promise.all([
    supabase.from("jobs").select("id, family, rank, name, color, color_dark, sort_order").order("sort_order"),
    supabase.from("accounts").select("id, name"),
    supabase.from("characters").select("name, account_id"),
  ]);
  const jobs = jobResult.data ?? [];
  const accountList = accountResult.data ?? [];
  const accountNames = new Set(accountList.map(a => a.name));
  const existing = new Set((characterResult.data ?? []).map(c => c.name));
  // 계정 이름 → 이미 있는 캐릭터 수(같은 이름을 적으면 그 계정에 넣는다)
  const used = new Map(accountList.map(a => [a.name, (characterResult.data ?? []).filter(c => c.account_id === a.id).length]));
  const accountId = new Map(accountList.map(a => [a.name, a.id]));
  const options = jobOptions(jobs);
  // 자리가 남은 계정이 있으면 그 계정부터, 없으면 새 계정 이름.
  const roomy = accountList.find(a => (used.get(a.name) ?? 0) < ACCOUNT_LIMIT)?.name;
  const firstName = roomy ?? (accountNames.has("본계정") ? `계정 ${accountNames.size + 1}` : "본계정");

  const dialog = document.createElement("dialog");
  dialog.className = "catalog-history-dialog qs-dialog";
  dialog.setAttribute("aria-labelledby", "qs-title");
  dialog.innerHTML = `<form method="dialog" novalidate>
    <header class="catalog-history-dialog-head"><div><span class="ym-chip">빠른 시작</span><h2 id="qs-title">${accountList.length ? "캐릭터 더 등록하기" : "계정·캐릭터 한 번에 만들기"}</h2></div><button type="button" class="mo-ghost" data-close aria-label="닫기">닫기 ×</button></header>
    <p class="qs-lead">캐릭터 이름을 쓰면 아래에 칸이 하나 더 생겨요. 레벨·직업은 비워도 되고 나중에 캐릭터 관리에서 고칠 수 있어요.</p>
    <div class="qs-accounts" data-qs-accounts></div>
    <button type="button" class="qs-more-acc" data-qs-more-acc>+ 다른 계정에도 넣기</button>
    <p class="qs-status" data-qs-status role="status" aria-live="polite"></p>
    <footer class="qs-foot"><button type="button" class="mo-ghost" data-close>취소</button><button type="submit" class="ym-add qs-save" data-qs-save>만들기</button></footer>
  </form>`;
  document.body.append(dialog);
  const box = dialog.querySelector("[data-qs-accounts]");
  const moreAccount = dialog.querySelector("[data-qs-more-acc]");
  const status = dialog.querySelector("[data-qs-status]");

  const rowHtml = () => `<li class="qs-row"><input class="qs-name" data-qs-name maxlength="30" placeholder="캐릭터 이름" autocomplete="off" aria-label="캐릭터 이름" /><input class="qs-level" data-qs-level type="number" inputmode="numeric" min="1" max="200" placeholder="레벨" aria-label="레벨" /><select class="qs-job" data-qs-job aria-label="직업">${options}</select></li>`;
  // 계정 칸: 이미 있는 계정은 작은 버튼으로 고르고(2026-12-09 사용자 요청), "+ 새 계정"을 고르면 이름을 쓴다.
  const pickHtml = name => accountList.length ? `<div class="qs-acc-pick" data-qs-pick-row role="radiogroup" aria-label="넣을 계정"><button type="button" class="qs-acc-chip is-new${accountNames.has(name) ? "" : " is-on"}" data-qs-pick="" role="radio" aria-checked="${!accountNames.has(name)}"><b>+ 새 계정</b></button>${accountList.map(a => {
    const n = used.get(a.name) ?? 0, full = n >= ACCOUNT_LIMIT;
    return `<button type="button" class="qs-acc-chip${a.name === name ? " is-on" : ""}" data-qs-pick="${escapeHtml(a.name)}" role="radio" aria-checked="${a.name === name}"${full ? " disabled" : ""} title="${escapeHtml(a.name)} · ${n}/${ACCOUNT_LIMIT}${full ? " · 자리 없음" : ""}"><b>${escapeHtml(a.name)}</b><small>${n}/${ACCOUNT_LIMIT}</small></button>`;
  }).join("")}</div>` : "";
  const accountHtml = (name, index) => {
    const isOld = accountNames.has(name);
    const newName = isOld ? nextNewName() : name;
    return `<section class="qs-account ym-glass${isOld ? " is-existing" : " is-new"}" style="--i:${index}" data-new-name="${escapeHtml(newName)}">${index ? `<button type="button" class="qs-acc-remove" data-qs-remove aria-label="이 계정 칸 빼기" title="이 계정 칸 빼기">×</button>` : ""}${pickHtml(name)}<label class="qs-account-name"><span>${isOld ? "계정" : "새 계정"}</span><input data-qs-account maxlength="30" value="${escapeHtml(name)}" placeholder="새 계정 이름" aria-label="계정 이름" /></label><ol class="qs-rows">${rowHtml()}</ol><small class="qs-count" data-qs-count>${used.get(name) ?? 0} / 6${used.get(name) ? " · 있는 계정" : ""}</small></section>`;
  };
  // 아직 없는 계정 이름(본계정 → 부계정 → 계정 n)
  const nextNewName = () => {
    const taken = new Set([...accountNames, ...[...box.querySelectorAll("[data-qs-account]")].map(i => i.value.trim()), ...[...box.querySelectorAll("[data-new-name]")].map(el => el.dataset.newName)]);
    for (const c of ["본계정", "부계정"]) if (!taken.has(c)) return c;
    let k = accountNames.size + 1;
    while (taken.has(`계정 ${k}`)) k += 1;
    return `계정 ${k}`;
  };
  const addAccount = () => {
    const n = box.children.length;
    if (n >= MAX_ACCOUNTS) return;
    box.insertAdjacentHTML("beforeend", accountHtml(n === 0 ? firstName : nextNewName(), n));
  };
  // 계정 버튼 고르기: 있는 계정이면 이름 칸을 숨기고, 새 계정이면 이름 칸을 보인다.
  const pickAccount = button => {
    const account = button.closest(".qs-account");
    const input = account.querySelector("[data-qs-account]");
    const name = button.dataset.qsPick;
    if (!name && account.classList.contains("is-new")) { input.focus(); return; }
    if (account.classList.contains("is-new") && input.value.trim() && !accountNames.has(input.value.trim())) account.dataset.newName = input.value.trim();
    input.value = name || account.dataset.newName || nextNewName();
    account.classList.toggle("is-existing", !!name);
    account.classList.toggle("is-new", !name);
    account.querySelector(".qs-account-name span").textContent = name ? "계정" : "새 계정";
    account.querySelectorAll("[data-qs-pick]").forEach(b => { const on = b === button; b.classList.toggle("is-on", on); b.setAttribute("aria-checked", on); });
    button.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest", inline: "nearest" });
    sfx("tick");
    grow();
    if (!name) { input.focus(); input.select(); } else account.querySelector("[data-qs-name]")?.focus();
  };
  // 마지막 칸에 이름이 들어가면 빈 칸을 하나 더, 마지막 계정에 캐릭터가 생기면 빈 계정을 하나 더 붙인다.
  const grow = () => {
    for (const account of box.children) {
      const list = account.querySelector(".qs-rows");
      const rows = [...list.children];
      const filled = rows.filter(r => r.querySelector("[data-qs-name]").value.trim()).length;
      const last = rows[rows.length - 1];
      const room = ACCOUNT_LIMIT - (used.get(account.querySelector("[data-qs-account]").value.trim()) ?? 0);
      if (last.querySelector("[data-qs-name]").value.trim() && rows.length < room) list.insertAdjacentHTML("beforeend", rowHtml());
      // 비어 있는 칸이 둘 넘게 끝에 남으면 하나만 남긴다(이름을 지웠을 때).
      let tail = [...list.children];
      while (tail.length > 1 && !tail[tail.length - 1].querySelector("[data-qs-name]").value.trim() && !tail[tail.length - 2].querySelector("[data-qs-name]").value.trim() && !tail[tail.length - 1].contains(document.activeElement)) { tail[tail.length - 1].remove(); tail = [...list.children]; }
      const base = used.get(account.querySelector("[data-qs-account]").value.trim()) ?? 0;
      account.querySelector("[data-qs-count]").textContent = `${base + filled} / ${ACCOUNT_LIMIT}${base ? " · 있는 계정" : ""}`;
    }
    moreAccount.hidden = box.children.length >= MAX_ACCOUNTS;
  };
  addAccount();

  const close = () => { dialog.close(); };
  dialog.addEventListener("close", () => dialog.remove());
  dialog.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", close));
  box.addEventListener("click", event => { const b = event.target.closest("[data-qs-pick]"); if (b && !b.disabled) pickAccount(b); });
  // 계정 칸은 자동으로 늘리지 않고 버튼으로만 더한다(2026-12-09 사용자 지적: 이름을 쓰면 계정 칸이 둘 생겨 헷갈림).
  moreAccount.addEventListener("click", () => { addAccount(); grow(); box.lastElementChild?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); box.lastElementChild?.querySelector("[data-qs-name]")?.focus(); });
  box.addEventListener("click", event => { const r = event.target.closest("[data-qs-remove]"); if (r) { r.closest(".qs-account").remove(); grow(); moreAccount.focus(); } });
  // 계정 버튼 줄: 세로 휠도 가로로 부드럽게 넘긴다.
  box.addEventListener("wheel", event => {
    const row = event.target.closest("[data-qs-pick-row]");
    if (!row || row.scrollWidth <= row.clientWidth || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    event.preventDefault();
    row.scrollBy({ left: event.deltaY, behavior: "smooth" });
  }, { passive: false });
  // 버튼 줄 양끝 흐림: 더 넘길 쪽만 흐리게
  const edge = row => { row.classList.toggle("can-left", row.scrollLeft > 2); row.classList.toggle("can-right", row.scrollLeft + row.clientWidth < row.scrollWidth - 2); };
  box.addEventListener("scroll", event => { if (event.target.matches?.("[data-qs-pick-row]")) edge(event.target); }, true);
  const edges = () => box.querySelectorAll("[data-qs-pick-row]").forEach(edge);
  new MutationObserver(edges).observe(box, { childList: true });
  dialog.addEventListener("input", event => { if (event.target.matches("[data-qs-name], [data-qs-account]")) grow(); status.textContent = ""; dialog.querySelectorAll(".is-invalid").forEach(el => el.classList.remove("is-invalid")); });

  dialog.querySelector("form").addEventListener("submit", async event => {
    event.preventDefault();
    const blocks = [...box.children].map(account => ({
      name: account.querySelector("[data-qs-account]").value,
      nameField: account.querySelector("[data-qs-account]"),
      rows: [...account.querySelectorAll(".qs-row")].map(row => ({
        name: row.querySelector("[data-qs-name]").value, nameField: row.querySelector("[data-qs-name]"),
        level: row.querySelector("[data-qs-level]").value, levelField: row.querySelector("[data-qs-level]"),
        job_id: row.querySelector("[data-qs-job]").value,
      })),
    }));
    const parsed = readQuickStart(blocks, existing, jobs, used);
    if (parsed.error) {
      status.textContent = parsed.error;
      parsed.field?.classList.add("is-invalid");
      parsed.field?.focus();
      sfx("fail");
      return;
    }
    const save = dialog.querySelector("[data-qs-save]");
    save.disabled = true;
    status.textContent = "만드는 중이에요.";
    const madeAccounts = [], madeCharacters = [];
    for (const account of parsed.value) {
      let created = accountId.has(account.name) ? { data: { id: accountId.get(account.name), name: account.name } } : null;
      if (!created) {
        created = await supabase.from("accounts").insert({ name: account.name }).select("id, name").single();
        if (created.error) { save.disabled = false; status.textContent = `계정을 만들지 못했어요. ${translateDbError(created.error)}`; return finishPartial(); }
        madeAccounts.push(created.data);
      }
      const rows = account.characters.map(c => ({ account_id: created.data.id, server: QUICK_START_SERVER, name: c.name, level: c.level, job_id: c.job_id, job: jobs.find(j => j.id === c.job_id)?.name ?? null }));
      const inserted = await supabase.from("characters").insert(rows).select("id, name");
      if (inserted.error) { save.disabled = false; status.textContent = `캐릭터를 만들지 못했어요. ${translateDbError(inserted.error)}`; return finishPartial(); }
      madeCharacters.push(...(inserted.data ?? []));
    }
    dialog.close();
    sfx("check");
    notify(madeAccounts.length ? `계정 ${madeAccounts.length}개, 캐릭터 ${madeCharacters.length}명을 만들었어요.` : `캐릭터 ${madeCharacters.length}명을 넣었어요.`, "success");
    onDone?.({ accounts: madeAccounts, characters: madeCharacters });

    // 중간에 실패하면 이미 만든 것은 남기고 알린다(다시 누르면 중복이 되지 않게 창을 닫는다).
    function finishPartial() {
      if (!madeAccounts.length && !madeCharacters.length) return;
      dialog.close();
      notify(`일부만 만들었어요(계정 ${madeAccounts.length}개, 캐릭터 ${madeCharacters.length}명). 나머지는 캐릭터 관리에서 넣어 주세요.`, "error");
      onDone?.({ accounts: madeAccounts, characters: madeCharacters });
    }
  });

  dialog.showModal();
  edges();
  box.querySelector(".qs-acc-chip.is-on")?.scrollIntoView({ block: "nearest", inline: "center" });
  box.querySelector("[data-qs-name]")?.focus();
}

/** 내 캐릭터 레벨을 한 창에서 고친다(2026-12-09 사용자 요청: 받을 캐릭터가 없을 때 레벨 조정).
 *  characters: { id, name, level, job, jobs? }[], need: { min, max, name } 이 퀘스트가 원하는 레벨(안내용). 고친 캐릭터만 저장한다. */
export function openLevelEditor(characters, { need = null, onDone } = {}) {
  const dialog = document.createElement("dialog");
  dialog.className = "catalog-history-dialog qs-dialog";
  dialog.setAttribute("aria-labelledby", "ql-edit-title");
  const needText = need && (need.min != null || need.max != null) ? `${need.name ? `"${escapeHtml(need.name)}"은(는) ` : ""}Lv.${need.min ?? 1}${need.max != null ? `~${need.max}` : " 이상"} 캐릭터가 받을 수 있어요.` : "";
  const jobName = c => c.jobs?.name ?? c.job ?? "";
  dialog.innerHTML = `<form method="dialog" novalidate>
    <header class="catalog-history-dialog-head"><div><span class="ym-chip">레벨 조정</span><h2 id="ql-edit-title">내 캐릭터 레벨 고치기</h2></div><button type="button" class="mo-ghost" data-close aria-label="닫기">닫기 ×</button></header>
    <p class="qs-lead">${needText ? `<b class="qs-need">${needText}</b> ` : ""}레벨이 올랐으면 고쳐 주세요. 바꾼 캐릭터만 저장돼요.</p>
    <ul class="qs-levels">${characters.map((c, i) => {
      const ok = need && c.level != null && (need.min == null || c.level >= need.min) && (need.max == null || c.level <= need.max);
      return `<li class="qs-level-row" style="--i:${Math.min(i, 12)}"><span class="qs-level-name"><b>${escapeHtml(c.name)}</b><small>${escapeHtml(jobName(c) || "직업 미정")}</small></span><label class="qs-level-input${ok ? " is-ok" : ""}"><span>Lv.</span><input type="number" inputmode="numeric" min="1" max="${maxLevelOf(jobName(c))}" value="${c.level ?? ""}" data-ql-id="${escapeHtml(c.id)}" data-ql-old="${c.level ?? ""}" aria-label="${escapeHtml(c.name)} 레벨" /></label></li>`;
    }).join("")}</ul>
    <p class="qs-status" data-qs-status role="status" aria-live="polite"></p>
    <footer class="qs-foot"><button type="button" class="mo-ghost" data-close>취소</button><button type="submit" class="ym-add qs-save" data-qs-save>저장</button></footer>
  </form>`;
  document.body.append(dialog);
  const status = dialog.querySelector("[data-qs-status]");
  dialog.addEventListener("close", () => dialog.remove());
  dialog.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", () => dialog.close()));
  dialog.addEventListener("input", event => {
    const input = event.target.closest("[data-ql-id]");
    if (!input) return;
    status.textContent = "";
    input.classList.remove("is-invalid");
    const v = Number(input.value);
    input.closest(".qs-level-input").classList.toggle("is-ok", !!need && input.value !== "" && (need.min == null || v >= need.min) && (need.max == null || v <= need.max));
  });
  dialog.querySelector("form").addEventListener("submit", async event => {
    event.preventDefault();
    const changes = [];
    for (const input of dialog.querySelectorAll("[data-ql-id]")) {
      if (input.value.trim() === input.dataset.qlOld) continue;
      const c = characters.find(x => String(x.id) === input.dataset.qlId);
      const max = maxLevelOf(jobName(c));
      const level = input.value.trim() === "" ? null : Number(input.value);
      if (level != null && (!Number.isInteger(level) || level < 1 || level > max)) {
        status.textContent = `${c.name}의 레벨은 1~${max} 사이 정수로 적어 주세요.`;
        input.classList.add("is-invalid"); input.focus(); sfx("fail");
        return;
      }
      changes.push({ id: c.id, level });
    }
    if (!changes.length) { dialog.close(); return; }
    const save = dialog.querySelector("[data-qs-save]");
    save.disabled = true;
    status.textContent = "저장하는 중이에요.";
    const supabase = await getSupabase();
    for (const change of changes) {
      const result = await supabase.from("characters").update({ level: change.level }).eq("id", change.id);
      if (result.error) { save.disabled = false; status.textContent = `레벨을 저장하지 못했어요. ${translateDbError(result.error)}`; return; }
    }
    dialog.close();
    sfx("check");
    notify(`캐릭터 ${changes.length}명의 레벨을 고쳤어요.`, "success");
    onDone?.();
  });
  dialog.showModal();
  dialog.querySelector("[data-ql-id]")?.focus();
}
