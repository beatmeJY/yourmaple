// 맵 줄임말 검색 (2026-12-18 사용자 요청: "망2" → 망각의 길2).
// 띄어쓰기·대소문자 무시. 순위: 맵 번호·이름이 똑같음 → 이름이 그 글자로 시작 → 이름에 그대로 들어 있음
// → 적은 글자가 이름에 순서대로 들어 있음(첫 글자부터면 먼저) → 지역 이름에 들어 있음.
// 같은 순위에서는 적은 숫자가 이름의 숫자와 통째로 같은 맵(망2 → 망각의 길2, 망각의 길12 아님), 글자가 가까이 모인 맵, 짧은 이름 순.
import { normalizeMapSearch } from "./map-search.js";

const numbersOf = (text) => String(text ?? "").match(/\d+/g) ?? [];

// 이름(글자 배열)에 query 글자가 순서대로 들어 있는 가장 짧은 구간. { start, span, positions } 또는 null
function tightestSubsequence(name, query) {
  let best = null;
  for (let start = 0; start < name.length; start += 1) {
    if (name[start] !== query[0]) continue;
    const positions = [start];
    for (let i = start + 1; i < name.length && positions.length < query.length; i += 1) {
      if (name[i] === query[positions.length]) positions.push(i);
    }
    if (positions.length < query.length) break; // 더 뒤에서 시작해도 모자란다
    const span = positions[positions.length - 1] - start + 1;
    if (!best || span < best.span) best = { start, span, positions };
  }
  return best;
}

/** 맵 하나가 검색어에 맞는지. 맞으면 { rank, numberMiss, span, positions }(positions: 띄어쓰기 뺀 이름의 글자 자리), 아니면 null */
export function mapMatch(map, query) {
  const q = [...normalizeMapSearch(query)];
  if (!q.length) return null;
  const text = q.join("");
  const name = [...normalizeMapSearch(map.name)];
  const plain = name.join("");
  const wanted = numbersOf(text);
  const numberMiss = wanted.length && !wanted.every((number) => numbersOf(map.name).includes(number)) ? 1 : 0;
  const range = (from, length) => Array.from({ length }, (_, i) => from + i);
  if (text === String(map.source_id) || plain === text) return { rank: 0, numberMiss: 0, span: name.length, positions: range(0, name.length) };
  if (plain.startsWith(text)) return { rank: 1, numberMiss, span: q.length, positions: range(0, q.length) };
  const at = plain.indexOf(text);
  if (at >= 0) return { rank: 2, numberMiss, span: q.length, positions: range([...plain.slice(0, at)].length, q.length) };
  const sub = tightestSubsequence(name, q);
  if (sub) return { rank: sub.start === 0 ? 3 : 4, numberMiss, span: sub.span, positions: sub.positions };
  if (normalizeMapSearch(map.street_name).includes(text)) return { rank: 5, numberMiss, span: name.length, positions: [] };
  return null;
}

/** 검색어에 맞는 맵을 잘 맞는 순으로 limit 개. 결과: [{ map, match }] */
export function searchMaps(maps, query, limit = 8) {
  const found = [];
  for (const map of maps) {
    const match = mapMatch(map, query);
    if (match) found.push({ map, match });
  }
  found.sort((a, b) => a.match.rank - b.match.rank
    || a.match.numberMiss - b.match.numberMiss
    || a.match.span - b.match.span
    || [...normalizeMapSearch(a.map.name)].length - [...normalizeMapSearch(b.map.name)].length
    || Number(a.map.source_id) - Number(b.map.source_id));
  return found.slice(0, limit);
}

/** 원래 이름(띄어쓰기 포함)에서 맞은 글자 자리. positions 는 띄어쓰기 뺀 자리. 결과: [{ char, hit }] */
export function markName(name, positions) {
  const hits = new Set(positions);
  let index = 0;
  return [...String(name ?? "")].map((char) => {
    if (/\s/.test(char)) return { char, hit: false };
    const hit = hits.has(index);
    index += 1;
    return { char, hit };
  });
}
