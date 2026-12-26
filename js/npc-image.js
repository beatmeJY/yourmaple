import { catalogImage } from "./catalog-image.js";
import { escapeHtml } from "./format.js";

// NPC 그림(2026-12-09, sql/102). 공개 게임 데이터 서버에서 NPC 번호·그림 버전(v)으로 받는다.
// moving=true 면 서 있는 동작(움직이는 그림) 먼저, 안 되면 정지 그림(icon). 버전이 없거나 안 뜨면 옛 버전(gms/83)·한국판(kms/284) 순서,
// 그래도 빈 그림이면 원본 자료의 info/default 그림.
// 다음 그림으로 넘기는 일은 mountCatalogImageFallback(data-alts)이 한다.
const API = "https://maplestory.io/api";
export const safeNpcVersion = v => /^[a-z]{3}\/\d{1,4}$/.test(String(v ?? "")) ? v : "";

// NPC 번호: 목록·맵은 id 가 번호, 상세는 id 가 표의 uuid 이고 source_id 가 번호다.
const npcNumber = npc => [npc?.source_id, npc?.id].map(v => String(v ?? "")).find(v => /^\d+$/.test(v)) ?? "";

export function npcImageUrls(npc, moving = false) {
  const id = npcNumber(npc);
  if (!id) return [];
  const versions = [...new Set([safeNpcVersion(npc.v), "gms/83", "kms/284"].filter(Boolean))];
  const icons = versions.map(v => `${API}/${v}/npc/${id}/icon`);
  // 서 있는 그림·icon 이 모두 빈 그림인 NPC(진진 2091008 등)는 원본의 info/default 칸에만 그림이 있다(2026-12-26 확인).
  // 이 칸은 icon·render 주소가 쓰지 않아, 원본 자료 주소로 맨 끝에 한 번 부른다. 그림은 내려받아 저장하지 않는다.
  const [region, version] = versions[0].split("/");
  const info = `${API}/wz/img/${region.toUpperCase()}/${version}/Npc/${id}.img/info/default`;
  return moving ? [`${API}/${versions[0]}/npc/${id}/render/stand`, ...icons, info] : [...icons, info];
}

export function npcImage(npc, className = "", size = 56, moving = false) {
  const urls = npcImageUrls(npc, moving);
  if (!urls.length) return "";
  // 모두 실패하면(대개 서버의 잠깐 거절) 정지 그림을 한 번 더 부른다.
  const retry = urls[moving ? 1 : 0];
  return catalogImage(urls[0], className, size).replace("<img data-catalog-image", `<img data-catalog-image data-alts="${escapeHtml(urls.slice(1).join(" "))}" data-retry="${escapeHtml(retry)}"`);
}

export const npcHref = npc => `/npcs/${npcNumber(npc)}/`;
