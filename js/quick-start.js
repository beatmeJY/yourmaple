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
export function readQuickStart(blocks, existingNames = new Set(), jobs = []) {
  const value = [], seen = new Set(existingNames);
  for (const block of blocks) {
    const rows = block.rows.filter(r => r.name.trim() || r.level.trim() || r.job_id);
    if (!rows.length) continue;
    const accountName = block.name.trim();
    if (!accountName) return { error: "계정 이름을 적어 주세요.", field: block.nameField };
    if (accountName.length > 30) return { error: "계정 이름이 너무 깁니다.", field: block.nameField };
    if (rows.length > ACCOUNT_LIMIT) return { error: "한 계정에는 캐릭터를 6개까지 만들 수 있어요.", field: block.nameField };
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
    supabase.from("characters").select("name"),
  ]);
  const jobs = jobResult.data ?? [];
  const accountNames = new Set((accountResult.data ?? []).map(a => a.name));
  const existing = new Set((characterResult.data ?? []).map(c => c.name));
  const options = jobOptions(jobs);
  const firstName = accountNames.has("본계정") ? `계정 ${accountNames.size + 1}` : "본계정";

  const dialog = document.createElement("dialog");
  dialog.className = "catalog-history-dialog qs-dialog";
  dialog.setAttribute("aria-labelledby", "qs-title");
  dialog.innerHTML = `<form method="dialog" novalidate>
    <header class="catalog-history-dialog-head"><div><span class="ym-chip">빠른 시작</span><h2 id="qs-title">계정·캐릭터 한 번에 만들기</h2></div><button type="button" class="mo-ghost" data-close aria-label="닫기">닫기 ×</button></header>
    <p class="qs-lead">캐릭터 이름을 쓰면 아래에 칸이 하나 더 생겨요. 레벨·직업은 비워도 되고 나중에 캐릭터 관리에서 고칠 수 있어요.</p>
    <div class="qs-accounts" data-qs-accounts></div>
    <p class="qs-status" data-qs-status role="status" aria-live="polite"></p>
    <footer class="qs-foot"><button type="button" class="mo-ghost" data-close>취소</button><button type="submit" class="ym-add qs-save" data-qs-save>만들기</button></footer>
  </form>`;
  document.body.append(dialog);
  const box = dialog.querySelector("[data-qs-accounts]");
  const status = dialog.querySelector("[data-qs-status]");

  const rowHtml = () => `<li class="qs-row"><input class="qs-name" data-qs-name maxlength="30" placeholder="캐릭터 이름" autocomplete="off" aria-label="캐릭터 이름" /><input class="qs-level" data-qs-level type="number" inputmode="numeric" min="1" max="200" placeholder="레벨" aria-label="레벨" /><select class="qs-job" data-qs-job aria-label="직업">${options}</select></li>`;
  const accountHtml = (name, index) => `<section class="qs-account ym-glass" style="--i:${index}"><label class="qs-account-name"><span>계정</span><input data-qs-account maxlength="30" value="${escapeHtml(name)}" placeholder="계정 이름" aria-label="계정 이름" /></label><ol class="qs-rows">${rowHtml()}</ol><small class="qs-count" data-qs-count>0 / 6</small></section>`;
  const addAccount = () => {
    const n = box.children.length;
    if (n >= MAX_ACCOUNTS) return;
    let name = n === 0 ? firstName : `계정 ${accountNames.size + n + 1}`;
    if (n === 1 && !accountNames.size) name = "부계정";
    box.insertAdjacentHTML("beforeend", accountHtml(name, n));
  };
  // 마지막 칸에 이름이 들어가면 빈 칸을 하나 더, 마지막 계정에 캐릭터가 생기면 빈 계정을 하나 더 붙인다.
  const grow = () => {
    for (const account of box.children) {
      const list = account.querySelector(".qs-rows");
      const rows = [...list.children];
      const filled = rows.filter(r => r.querySelector("[data-qs-name]").value.trim()).length;
      const last = rows[rows.length - 1];
      if (last.querySelector("[data-qs-name]").value.trim() && rows.length < ACCOUNT_LIMIT) list.insertAdjacentHTML("beforeend", rowHtml());
      // 비어 있는 칸이 둘 넘게 끝에 남으면 하나만 남긴다(이름을 지웠을 때).
      let tail = [...list.children];
      while (tail.length > 1 && !tail[tail.length - 1].querySelector("[data-qs-name]").value.trim() && !tail[tail.length - 2].querySelector("[data-qs-name]").value.trim() && !tail[tail.length - 1].contains(document.activeElement)) { tail[tail.length - 1].remove(); tail = [...list.children]; }
      account.querySelector("[data-qs-count]").textContent = `${filled} / ${ACCOUNT_LIMIT}`;
    }
    const lastAccount = box.lastElementChild;
    if (lastAccount && [...lastAccount.querySelectorAll("[data-qs-name]")].some(i => i.value.trim())) addAccount();
  };
  addAccount();

  const close = () => { dialog.close(); };
  dialog.addEventListener("close", () => dialog.remove());
  dialog.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", close));
  dialog.addEventListener("input", event => { if (event.target.matches("[data-qs-name]")) grow(); status.textContent = ""; dialog.querySelectorAll(".is-invalid").forEach(el => el.classList.remove("is-invalid")); });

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
    const parsed = readQuickStart(blocks, existing, jobs);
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
      const created = await supabase.from("accounts").insert({ name: account.name }).select("id, name").single();
      if (created.error) { save.disabled = false; status.textContent = `계정을 만들지 못했어요. ${translateDbError(created.error)}`; return finishPartial(); }
      madeAccounts.push(created.data);
      const rows = account.characters.map(c => ({ account_id: created.data.id, server: QUICK_START_SERVER, name: c.name, level: c.level, job_id: c.job_id, job: jobs.find(j => j.id === c.job_id)?.name ?? null }));
      const inserted = await supabase.from("characters").insert(rows).select("id, name");
      if (inserted.error) { save.disabled = false; status.textContent = `캐릭터를 만들지 못했어요. ${translateDbError(inserted.error)}`; return finishPartial(); }
      madeCharacters.push(...(inserted.data ?? []));
    }
    dialog.close();
    sfx("check");
    notify(`계정 ${madeAccounts.length}개, 캐릭터 ${madeCharacters.length}명을 만들었어요.`, "success");
    onDone?.({ accounts: madeAccounts, characters: madeCharacters });

    // 중간에 실패하면 이미 만든 것은 남기고 알린다(다시 누르면 중복이 되지 않게 창을 닫는다).
    function finishPartial() {
      if (!madeAccounts.length) return;
      dialog.close();
      notify(`일부만 만들었어요(계정 ${madeAccounts.length}개, 캐릭터 ${madeCharacters.length}명). 나머지는 캐릭터 관리에서 넣어 주세요.`, "error");
      onDone?.({ accounts: madeAccounts, characters: madeCharacters });
    }
  });

  dialog.showModal();
  box.querySelector("[data-qs-name]")?.focus();
}
