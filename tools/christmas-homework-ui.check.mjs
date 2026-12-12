import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const origin = "http://127.0.0.1:5518";
const server = spawn("python3", ["-m", "http.server", "5518", "--bind", "127.0.0.1"], {
  cwd: new URL("..", import.meta.url), stdio: "ignore",
});
let browser;
try {
  for (let attempt = 0; ; attempt++) {
    try { if ((await fetch(origin)).ok) break; } catch { /* wait for server */ }
    if (attempt === 49) throw new Error("Local test server did not start");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN, headless: true });
  const keys = ["soda", "shoulder", "scroll"].map((key) => "christmas-2026-" + key);
  for (const width of [375, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, timezoneId: "America/Los_Angeles", reducedMotion: "reduce" });
    await page.route("**/*", (route) => route.request().url().startsWith(origin + "/") ? route.continue() : route.abort());
    await page.clock.install({ time: new Date("2026-12-12T23:55:00+09:00") });
    await page.goto(origin + "/homework/?mock");
    const card = (key) => page.locator('[data-task-card="' + key + '"]');
    await card(keys[0]).waitFor();
    await page.evaluate(async () => {
      const { getSupabase } = await import("/js/supabase-client.js");
      const client = await getSupabase();
      const { data } = await client.from("characters").select("id,level");
      await client.from("characters").update({ level: 80 }).eq("id", data[0].id);
      const db = JSON.parse(localStorage.getItem("ym-mock-db"));
      db.characters = db.characters.slice(0, 1);
      db.characters[0].level = 80;
      localStorage.setItem("ym-mock-db", JSON.stringify(db));
    });
    await page.reload();
    await page.locator('[data-tab="seasonal"]').click();
    assert.equal(await page.locator("[data-task-card]").count(), 3);
    for (const key of keys) {
      const image = card(key).locator(".hw-card-icon img");
      assert.match(await image.getAttribute("src"), /\/img\/christmas-2026\/(soda|shoulder|scroll)\.svg$/);
      await image.evaluate((img) => img.decode());
      assert.ok(await image.evaluate((img) => img.naturalWidth > 0), "실제 보상 이미지 로드");
      await card(key).locator("[data-manage]").click();
      await card(key).locator("[data-enable]").locator("..").click();
      await card(key).locator("[data-manage]").click();
      await card(key).locator("[data-check]").click();
      await page.waitForFunction((k) => JSON.parse(localStorage.getItem("ym-mock-db")).homework_checks.some((row) => row.task_key === k), key);
      assert.match(await card(key).locator("[data-live-remain]").textContent(), /^\d{2}:\d{2}:\d{2}$/);
    }
    await page.screenshot({ path: `/tmp/ym-christmas-${width}.png`, fullPage: true });
    await page.reload();
    const cell = (key) => card(key).locator("[data-check]");
    for (const key of keys) assert.equal(await cell(key).getAttribute("aria-pressed"), "true");
    await page.clock.fastForward(6 * 60_000);
    await page.waitForFunction((key) => document.querySelector('[data-check="' + key + '"]')?.getAttribute("aria-pressed") === "false", keys[0]);
    assert.equal(await cell(keys[1]).getAttribute("aria-pressed"), "true");
    assert.equal(await cell(keys[2]).getAttribute("aria-pressed"), "true");
    await page.clock.fastForward(25 * 60_000);
    assert.equal(await cell(keys[2]).getAttribute("aria-pressed"), "false");
    assert.equal(await cell(keys[1]).getAttribute("aria-pressed"), "true");
    await page.clock.fastForward(90 * 60_000);
    assert.equal(await cell(keys[1]).getAttribute("aria-pressed"), "false");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    // 두 번째 캐릭터는 같은 숙제라도 별도 체크·취소·재조회가 되어야 한다.
    const ids = await page.evaluate(async () => {
      const { getSupabase } = await import("/js/supabase-client.js");
      const client = await getSupabase();
      const db = JSON.parse(localStorage.getItem("ym-mock-db"));
      const first = db.characters[0], second = crypto.randomUUID();
      await client.from("characters").insert({ ...first, id: second, name: "다른 캐릭터", level: 80 });
      return [first.id, second];
    });
    await page.reload();
    const specific = (key, id) => card(key).locator(`[data-check][data-character="${id}"]`);
    await card(keys[1]).locator("[data-manage]").click();
    await card(keys[1]).locator(`[data-enable][data-character="${ids[1]}"]`).locator("..").click();
    await card(keys[1]).locator("[data-manage]").click();
    await specific(keys[1], ids[1]).click();
    await page.waitForFunction(({key,id}) => JSON.parse(localStorage.getItem("ym-mock-db")).homework_checks.some(r=>r.task_key===key&&r.character_id===id), {key:keys[1],id:ids[1]});
    assert.equal(await specific(keys[1], ids[0]).getAttribute("aria-pressed"), "false");
    await card(keys[1]).locator(`[data-undo][data-character="${ids[1]}"]`).click();
    await page.waitForFunction(({key,id}) => !JSON.parse(localStorage.getItem("ym-mock-db")).homework_checks.some(r=>r.task_key===key&&r.character_id===id), {key:keys[1],id:ids[1]});
    await specific(keys[1], ids[1]).click();
    await page.reload();
    await page.waitForFunction(({key,id}) => document.querySelector(`[data-check="${key}"][data-character="${id}"]`)?.getAttribute("aria-pressed")==="true", {key:keys[1],id:ids[1]});
    const summary = await page.evaluate(async id => {
      const {getSupabase}=await import("/js/supabase-client.js");
      const {loadHomeworkStatus}=await import("/js/homework-status.js");
      return (await loadHomeworkStatus(await getSupabase()))(id).filter(t=>t.key.startsWith("christmas-2026-"));
    }, ids[1]);
    assert.equal(summary.length,1);assert.equal(summary[0].done,true);
    // 저장 실패는 운영 서버가 아니라 가짜 클라이언트에서만 발생시킨다.
    await page.evaluate(async () => {
      const {getSupabase}=await import("/js/supabase-client.js");const client=await getSupabase();const original=client.from;
      client.from=function(table){const query=original.call(client,table);if(table==="homework_checks")query.upsert=()=>Promise.resolve({error:{message:"검증용 저장 실패",code:"TEST"}});return query;};
    });
    await specific(keys[0], ids[0]).click();
    await page.waitForFunction(({key,id}) => document.querySelector(`[data-check="${key}"][data-character="${id}"]`)?.getAttribute("aria-pressed")==="false", {key:keys[0],id:ids[0]});
    const saved = await page.evaluate(()=>JSON.parse(localStorage.getItem("ym-mock-db")).homework_checks);
    const end = Date.parse("2027-01-07T00:00:00+09:00");
    // 한 달을 fastForward하면 브라우저 검사 도구의 32비트 tick 범위를 넘는다.
    // 종료 직전까지는 시스템 시각만 옮기고, 실제 경계는 타이머를 실행하며 확인한다.
    await page.clock.setSystemTime(new Date(end - 1000));
    await page.clock.runFor(999);
    assert.equal(await card(keys[0]).count(), 1);
    await page.clock.runFor(1001);
    await card(keys[0]).waitFor({ state: "hidden" });
    assert.equal(await page.locator('[data-tab="seasonal"]').count(), 0);
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem("ym-mock-db")).homework_checks),saved,"종료 후 기록 삭제 금지");
    console.log(width + "px: 3 cards, save/reload, KST and both cooldowns, expiry, no horizontal overflow");
    await page.close();
  }
} finally {
  await browser?.close();
  if (server.exitCode === null) {
    const stopped = once(server, "exit");
    server.kill();
    await stopped;
  }
}
