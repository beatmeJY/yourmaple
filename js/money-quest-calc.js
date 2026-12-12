// 돈 되는 퀘스트 계산(2026-12-12 사용자 요청, sql/116). 1회 수익·걸리는 시간은 사용자가 적고, 안 적은 칸은 계산·표시하지 않는다.
// 메소는 BigInt 로 계산한다(1회 수익 × 안 깬 캐릭터 수).
export const MAX_PROFIT = 999_999_999_999n;
export const MAX_MINUTES = 1440;

// "50만", "1억 2000만", "1,500,000" 처럼 적어도 읽는다. 비우면 null(=안 적음).
export function readProfit(text) {
  const raw = String(text ?? "").replace(/[,\s]/g, "").replace(/메소$/, "");
  if (!raw) return { value: null };
  let value;
  if (/^\d+$/.test(raw)) value = BigInt(raw);
  else {
    const match = raw.match(/^(?:(\d+)억)?(?:(\d+)만)?(\d+)?$/);
    if (!match || (!match[1] && !match[2])) return { error: "1회 수익은 숫자로 적어 주세요(예: 500000, 50만)." };
    value = BigInt(match[1] ?? 0) * 100_000_000n + BigInt(match[2] ?? 0) * 10_000n + BigInt(match[3] ?? 0);
  }
  if (value > MAX_PROFIT) return { error: "1회 수익이 너무 커요." };
  return { value };
}

// 분 단위, 소수 한 자리까지(예: 7.5). "1시간 30분"·"1:30" 도 읽는다. 비우면 null.
export function readMinutes(text) {
  const raw = String(text ?? "").replace(/\s/g, "").replace(/분$/, "");
  if (!raw) return { value: null };
  let value;
  const hm = raw.match(/^(\d+)(?:시간|:)(\d{1,2})?$/);
  if (hm) value = Number(hm[1]) * 60 + Number(hm[2] ?? 0);
  else if (/^\d+(\.\d)?$/.test(raw)) value = Number(raw);
  else return { error: "걸리는 시간은 분으로 적어 주세요(예: 15, 7.5, 1:30)." };
  if (!(value > 0)) return { error: "걸리는 시간은 0분보다 길어야 해요." };
  if (value > MAX_MINUTES) return { error: "걸리는 시간은 하루(1440분)까지 적을 수 있어요." };
  return { value };
}

// 한 퀘스트 줄: left = 아직 안 깬(받을 수 있는) 캐릭터 수.
export function questMoney({ profit = null, minutes = null, left = 0 }) {
  const remain = profit == null ? null : profit * BigInt(left);
  const remainMinutes = minutes == null ? null : minutes * left;
  // 시간당 = 1회 수익 × 60 ÷ 분(분은 소수 한 자리라 10배 해서 정수로 나눔)
  const perHour = profit == null || minutes == null ? null : (profit * 600n) / BigInt(Math.round(minutes * 10));
  return { remain, remainMinutes, perHour };
}

// 모든 줄의 합계. 안 적은 칸은 빼고 더한다(적은 퀘스트 수도 함께).
export function moneyTotal(rows) {
  let remain = 0n, minutes = 0, slots = 0, priced = 0, timed = 0;
  for (const row of rows) {
    const m = questMoney(row);
    slots += row.left;
    if (m.remain != null) { remain += m.remain; priced += 1; }
    if (m.remainMinutes != null) { minutes += m.remainMinutes; timed += 1; }
  }
  return { remain, minutes, slots, priced, timed, perHour: minutes > 0 && priced === timed && priced > 0 ? (remain * 600n) / BigInt(Math.round(minutes * 10)) : null };
}

// 정렬: hour = 시간당 높은 순, remain = 남은 수익 큰 순, added = 넣은 순. 값 없는 줄은 뒤로.
export function sortMoney(rows, mode) {
  const key = row => { const m = questMoney(row); return mode === "hour" ? m.perHour : mode === "remain" ? m.remain : null; };
  if (mode !== "hour" && mode !== "remain") return [...rows].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  return [...rows].sort((a, b) => {
    const x = key(a), y = key(b);
    if (x == null && y == null) return (a.order ?? 0) - (b.order ?? 0);
    if (x == null) return 1;
    if (y == null) return -1;
    return x === y ? (a.order ?? 0) - (b.order ?? 0) : y > x ? 1 : -1;
  });
}

// 분 → "1시간 30분" / "45분" / "7.5분"
export function minutesText(value) {
  if (value == null) return "";
  const rounded = Math.round(value * 10) / 10;
  if (rounded < 60) return `${rounded}분`;
  const h = Math.floor(rounded / 60), m = Math.round((rounded - h * 60) * 10) / 10;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}

// 큰 메소를 짧게: 1억 2,345만 / 50만 / 3,000
export function mesoShort(value) {
  if (value == null) return "";
  const v = BigInt(value), eok = v / 100_000_000n, man = (v % 100_000_000n) / 10_000n, rest = v % 10_000n;
  const f = n => n.toLocaleString("ko-KR");
  if (eok > 0n) return `${f(eok)}억${man ? ` ${f(man)}만` : ""}`;
  if (man > 0n) return rest ? `${f(man)}만 ${f(rest)}` : `${f(man)}만`;
  return f(rest);
}
