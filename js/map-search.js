export const normalizeMapSearch = value => String(value ?? '').replace(/\s+/g,'').toLocaleLowerCase('ko');
export function isExactMapMatch(map, query) {
  const q=normalizeMapSearch(query);
  return !!q && [map.name,String(map.source_id),String(map.name??'').split(/[:：]/).at(-1)].some(value=>normalizeMapSearch(value)===q);
}
export const compareExactMaps = (a,b,query) => Number(isExactMapMatch(b,query))-Number(isExactMapMatch(a,query));
