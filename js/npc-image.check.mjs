// NPC 그림 주소 순서: 서 있는 그림 → icon(버전별) → 원본 info/default(진진처럼 앞의 그림이 모두 빈 그림일 때).
import assert from "node:assert/strict";
import { npcImageUrls, npcImage } from "./npc-image.js";
const API = "https://maplestory.io/api";
assert.deepEqual(npcImageUrls({ id: 2091008, v: "gms/92" }, true), [
  `${API}/gms/92/npc/2091008/render/stand`,
  `${API}/gms/92/npc/2091008/icon`, `${API}/gms/83/npc/2091008/icon`, `${API}/kms/284/npc/2091008/icon`,
  `${API}/wz/img/GMS/92/Npc/2091008.img/info/default`,
]);
assert.deepEqual(npcImageUrls({ source_id: "2091008", id: "uuid-x", v: "kms/284" }).at(-1), `${API}/wz/img/KMS/284/Npc/2091008.img/info/default`);
assert.equal(npcImageUrls({ id: 9010000 }).at(-1), `${API}/wz/img/GMS/83/Npc/9010000.img/info/default`, "버전 없으면 gms/83");
assert.equal(npcImageUrls({ id: 1, v: "bad/../x" })[0], `${API}/gms/83/npc/1/icon`, "이상한 버전은 안 씀");
assert.deepEqual(npcImageUrls({ id: "abc" }), []);
const html = npcImage({ id: 2091008, v: "gms/92" }, "x", 48, true);
assert.match(html, /data-alts="[^"]*info\/default"/);
assert.match(html, new RegExp(`data-retry="${API}/gms/92/npc/2091008/icon"`));
console.log("npc-image: 주소 순서(stand → icon → info/default)·버전 없음·이상한 버전·번호 없음 통과");
