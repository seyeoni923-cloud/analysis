import type { Currency, Filters, PriceUnit, StonePriceRecord } from './types';
import { PRICE_UNITS, UNASSIGNED, customColors, customFinishes, isImportVendor } from './options';
import { isUntouchedSeed } from './seed';

export function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function todayISO(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** "45,000", "$27", "₩45,000원", " 8.75 " → number. 실패 시 null */
export function parsePrice(input: string): number | null {
  const cleaned = input.replace(/[,\s$₩원＄]/g, '').replace(/^US/i, '');
  if (cleaned === '' || !/^\d*\.?\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** "53 / 64 / 74.5", "$17/$18" → [53, 64, 74.5]. 하나라도 숫자가 아니면 null */
export function parsePriceList(input: string): number[] | null {
  const parts = input.split('/').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return null;
  const nums = parts.map(parsePrice);
  return nums.every((n): n is number => n !== null) ? nums : null;
}

/** "1180" → {1180,'M2'}, "120M" → {120,'M'}, "30개" → {30,'개'} */
export function parseQuantity(input: string): { quantity: number | null; unit: string } {
  const s = input.trim();
  if (!s) return { quantity: null, unit: 'M2' };
  const m = s.replace(/,/g, '').match(/^(\d*\.?\d+)\s*(.*)$/);
  if (!m) return { quantity: null, unit: 'M2' };
  const unit = m[2].trim() || 'M2';
  return { quantity: Number(m[1]), unit: /^(m2|m²|㎡|헤베)$/i.test(unit) ? 'M2' : /^m$/i.test(unit) ? 'M' : unit };
}

export function unitSuffix(u: PriceUnit): string {
  return PRICE_UNITS.find((p) => p.value === u)?.suffix ?? '';
}

export function formatPrice(price: number, currency: Currency, unit?: PriceUnit): string {
  const base =
    currency === 'USD'
      ? '$' + price.toLocaleString('en-US', { maximumFractionDigits: 2 })
      : price.toLocaleString('ko-KR', { maximumFractionDigits: 0 }) + '원';
  return unit ? base + unitSuffix(unit) : base;
}

/** 단가만(단위 없이): "$53 / $64 / $74.5" — 카드에서는 단위를 금액 아래에 따로 표시 */
export function formatRecordAmount(r: Pick<StonePriceRecord, 'price' | 'extraPrices' | 'currency'>): string {
  return [r.price, ...(r.extraPrices ?? [])].map((p) => formatPrice(p, r.currency)).join(' / ');
}
/** 카드 금액 아래 단위 설명 */
export function unitCaption(u: PriceUnit): string {
  return u === 'M2' ? '헤베당 · m²' : u === 'M' ? '미터당 · m' : u === 'EA' ? '개당' : u === 'PALLET' ? '1파렛트당' : '';
}

/** 기록의 모든 단가 표시: "$53 / $64 / $74.5/m²" */
export function formatRecordPrice(r: Pick<StonePriceRecord, 'price' | 'extraPrices' | 'currency' | 'priceUnit'>): string {
  const all = [r.price, ...(r.extraPrices ?? [])];
  return all.map((p) => formatPrice(p, r.currency)).join(' / ') + unitSuffix(r.priceUnit);
}

/** 숫자만 입력된 두께/폭은 단위 접미사 자동 부착 */
export function normalizeThickness(v: string): string {
  const s = v.trim();
  return /^\d+(\.\d+)?$/.test(s) ? s + 'T' : s.replace(/t$/, 'T');
}
/** 규격 여러 개(2026-12-09 복수 선택): 「500각/600각」. 각 부분을 정리하고 작은 것부터 */
export function normalizeWidth(v: string): string {
  const parts = [...new Set(v.split('/').map((x) => normalizeOneWidth(x)).filter(Boolean))];
  return parts.sort((a, b) => a.localeCompare(b, 'ko', { numeric: true })).join('/');
}
/** 같은 종류(폭 W / 각)만 남김: 마지막에 고른 칩과 종류가 다르면 예전 것은 뺌 */
export function sameKindWidths(next: string, prev: string): string {
  const kind = (x: string) => (/각$/.test(x) ? '각' : /W$/.test(x) ? 'W' : '');
  const list = next.split('/').filter(Boolean);
  const added = list.find((x) => !prev.split('/').includes(x));
  if (!added || !kind(added)) return next;
  return list.filter((x) => !kind(x) || kind(x) === kind(added)).join('/');
}
/** 화면 표시: 「500각/600각」 → 「500각 · 600각」 */
export const widthText = (w: string) => w.split('/').filter(Boolean).join(' · ');
function normalizeOneWidth(v: string): string {
  const s = v.trim();
  // 폭 표기는 두께 30T처럼 숫자 뒤 W로 통일: "800" / "800폭" / "W800" / "800w" → "800W"
  const m = s.match(/^(?:[wW]\s*)?(\d+)\s*(?:폭|[wW])?$/);
  if (m) return m[1] + 'W';
  // 각재·판재 규격 「500 각」 「500角」 → 「500각」
  const g = s.match(/^(\d+)\s*(?:각|角)$/);
  return g ? g[1] + '각' : s;
}

export function splitFinish(f: string): string[] {
  return f.split('/').map((x) => x.trim()).filter(Boolean);
}

// ───── 같은 돌 비교 기준 (2026-12-08 사용자 확정) ─────

/** 띄어쓰기 전부 제거 — 석종이름 비교용 (「인디안 블랙」 = 「인디안블랙」) */
export const NS = (x?: string) => String(x ?? '').replace(/\s+/g, '');
/** 마감 순서 무시 (버너/연마 = 연마/버너) */
export const finKey = (f?: string) => splitFinish(String(f ?? '')).sort().join('/');
/** 규격(W) 미입력 = 600W */
export const W6 = (r: Pick<StonePriceRecord, 'width'>) => String(r.width ?? '').trim() || '600W';
/** 경로: 작업지가 하문이고 경로가 비었으면 하문-인천 */
export function routeOf(r: Pick<StonePriceRecord, 'workLocation' | 'route'>): string {
  const route = String(r.route ?? '').trim();
  return !route && String(r.workLocation ?? '').trim() === '하문' ? '하문-인천' : route;
}
/** 보수 표기 → 저장값 */
export function repairTag(x: string): '보수' | '보수X' {
  return /무보수|[xX×]/.test(x) ? '보수X' : '보수';
}

/**
 * 보수 정리 (DB v10 · 기본 데이터): 이름에 붙은 「보수/보수x」를 repair 필드로 옮김.
 * 「해남고흥석 보수/보수x」 + 추가단가 → 보수(첫 단가) / 보수X(추가단가) 두 기록으로 나눔 (새 id = 원래 id + "-rx").
 * repair 없는 기록은 ''로, 작업지 하문·경로 빈칸은 하문-인천으로.
 */
export function splitRepair(list: StonePriceRecord[]): StonePriceRecord[] {
  const out: StonePriceRecord[] = [];
  const cleanMemo = (x: string) =>
    String(x ?? '')
      .replace(/보수\s*\$?\s*[\d.,]+\s*[·,/]\s*보수\s*[xX×]\s*\$?\s*[\d.,]+/, '')
      .replace(/^\s*[·,/]\s*|\s*[·,/]\s*$/g, '')
      .trim();
  for (const r of list) {
    const name = String(r.stoneName ?? '');
    const both = name.match(/^(.*?)\s*(무보수|보수\s*[xX×]?)\s*\/\s*(무보수|보수\s*[xX×]?)\s*$/);
    if (both && both[1].trim() && (r.extraPrices ?? []).length) {
      const base = both[1].trim();
      out.push(
        { ...r, stoneName: base, repair: repairTag(both[2]), extraPrices: [], memo: cleanMemo(r.memo) },
        { ...r, id: r.id + '-rx', stoneName: base, repair: repairTag(both[3]), price: r.extraPrices[0], extraPrices: r.extraPrices.slice(1), memo: cleanMemo(r.memo) },
      );
      continue;
    }
    const one = name.match(/^(.*?)\s+(무보수|보수\s*[xX×]?)\s*$/);
    if (one && one[1].trim() && !r.repair) out.push({ ...r, stoneName: one[1].trim(), repair: repairTag(one[2]) });
    else out.push(r.repair == null ? { ...r, repair: '' } : r);
  }
  return out.map((r) => (routeOf(r) !== String(r.route ?? '').trim() ? { ...r, route: routeOf(r) } : r));
}

/**
 * 보수/보수X → 한 기록의 구간 단가로 (v12, 2026-12-09).
 * 같은 날·같은 조건의 보수 기록과 보수X 기록을 하나로 합쳐 priceLabels ['보수','보수X'].
 * 짝이 없는 기록은 단가 1개 + 이름 ['보수'] 등. repair 칸은 비움.
 */
export function repairToTiers(list: StonePriceRecord[]): StonePriceRecord[] {
  const out: StonePriceRecord[] = [];
  const groups = new Map<string, StonePriceRecord[]>();
  for (const r of list) {
    if (!r.repair) {
      out.push(r);
      continue;
    }
    const k = [seriesKey({ ...r, repair: '' }), r.date, W6(r)].join('|');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  const order = (x: string) => (x === '보수' ? 0 : x === '보수X' ? 1 : 2);
  for (const g of groups.values()) {
    g.sort((a, b) => order(a.repair) - order(b.repair));
    const prices: number[] = [];
    const labels: string[] = [];
    for (const r of g) {
      const ps = [r.price, ...(r.extraPrices ?? [])];
      ps.forEach((p, i) => {
        const l = r.repair + (i ? ' ' + (i + 1) : '');
        if (labels.some((x) => NS(x) === NS(l))) return;
        prices.push(p);
        labels.push(l);
      });
    }
    const first = g.find((r) => !r.id.endsWith('-rx')) ?? g[0];
    out.push({
      ...first,
      repair: '',
      price: prices[0],
      extraPrices: prices.slice(1),
      priceLabels: labels,
      memo: [...new Set(g.map((r) => r.memo.trim()).filter(Boolean))].join(' / '),
    });
  }
  return out;
}

// ───── 검색 / 필터 ─────

export function matchesSearch(r: StonePriceRecord, q: string): boolean {
  const query = q.trim().toLowerCase();
  if (!query) return true;
  const hay = [r.stoneNumber, r.stoneName, NS(r.stoneName), gradeOf(r) && NS(r.stoneName) + gradeOf(r), r.vendor, r.workLocation, r.route, r.finish, r.thickness, r.stoneType, r.width, r.repair, productOf(r), r.quotationCompany, r.memo]
    .join(' ')
    .toLowerCase();
  // 공백으로 나눈 단어 모두 포함(AND)
  return query.split(/\s+/).every((t) => hay.includes(t));
}

export function matchesFilters(r: StonePriceRecord, f: Filters): boolean {
  if (f.color && r.color !== f.color) return false;
  if (f.thickness && r.thickness !== f.thickness) return false;
  if (f.finish && !splitFinish(r.finish).includes(f.finish)) return false;
  if (f.workLocation) {
    if (f.workLocation === UNASSIGNED) {
      if (r.workLocation.trim()) return false;
    } else if (r.workLocation !== f.workLocation) return false;
  }
  if (f.vendor && r.vendor !== f.vendor) return false;
  if (f.stoneType && r.stoneType !== f.stoneType) return false;
  if (f.product && (productOf(r) || '완제') !== f.product) return false;
  if (f.side && (isImportVendor(r.vendor) ? '수입' : '국내') !== f.side) return false;
  if (f.width && !W6(r).split('/').includes(f.width)) return false;
  return true;
}

// ───── 그룹 / 최저가 ─────

export interface StoneGroup {
  key: string;
  title: string;
  records: StonePriceRecord[];
  vendorCount: number;
  latest: string;
}

export function groupKey(r: StonePriceRecord): string {
  return `${r.stoneNumber.trim()}|${NS(r.stoneName)}`;
}

export type GroupSort = 'count' | 'recent' | 'name' | 'price';
export type ItemSort = 'date' | 'price';

export const GROUP_SORTS: { value: GroupSort; label: string }[] = [
  { value: 'count', label: '건수 많은 순' },
  { value: 'recent', label: '최근 등록 순' },
  { value: 'name', label: '석번·이름 순' },
];
export const ITEM_SORTS: { value: ItemSort; label: string }[] = [
  { value: 'date', label: '최신순' },
  { value: 'price', label: '단가순' },
];

const CUR_ORDER: Record<string, number> = { USD: 0, KRW: 1 };
const UNIT_ORDER: Record<string, number> = { M2: 0, M: 1, EA: 2, PALLET: 3 };

/** 그룹 안 정렬. 가격순은 같은 통화·단위끼리 묶어서 낮은 가격부터 (환산 비교 안 함) */
export function sortItems(recs: StonePriceRecord[], by: ItemSort): StonePriceRecord[] {
  const byDate = (a: StonePriceRecord, b: StonePriceRecord) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt);
  if (by === 'date') return [...recs].sort(byDate);
  return [...recs].sort(
    (a, b) =>
      (CUR_ORDER[a.currency] ?? 9) - (CUR_ORDER[b.currency] ?? 9) ||
      (UNIT_ORDER[a.priceUnit] ?? 9) - (UNIT_ORDER[b.priceUnit] ?? 9) ||
      a.price - b.price ||
      byDate(a, b)
  );
}

/** 「30T」→30, 「40-50T」→40, 빈칸 → 맨 뒤 */
function thickNum(t: string): number {
  const n = parseFloat(String(t ?? '').replace(/[^\d.]/g, ' ').trim());
  return Number.isFinite(n) ? n : 9999;
}

function mostUsedName(recs: StonePriceRecord[]): string {
  const cnt = new Map<string, number>();
  for (const r of recs) {
    const n = r.stoneName.trim();
    if (n) cnt.set(n, (cnt.get(n) ?? 0) + 1);
  }
  return [...cnt.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

export function groupRecords(records: StonePriceRecord[], groupSort: GroupSort = 'count', itemSort: ItemSort = 'date'): StoneGroup[] {
  const map = new Map<string, StonePriceRecord[]>();
  for (const r of records) {
    const k = groupKey(r);
    const arr = map.get(k);
    if (arr) arr.push(r);
    else map.set(k, [r]);
  }
  const groups: StoneGroup[] = [];
  for (const [key, recs] of map) {
    // 묶음 안: 두께 순(20T → 30T → 50T)으로 모으고, 같은 두께 안에서는 고른 정렬
    const sorted = sortItems(recs, itemSort).sort((a, b) => thickNum(a.thickness) - thickNum(b.thickness));
    const first = sorted[0];
    groups.push({
      key,
      // 띄어쓰기만 다른 표기가 섞이면 가장 많이 쓴 표기를 제목으로
      title: [first.stoneNumber.trim(), mostUsedName(recs)].filter(Boolean).join(' ') || '(이름 없음)',
      records: sorted,
      vendorCount: new Set(recs.map((r) => r.vendor.trim())).size,
      latest: recs.reduce((m, r) => { const k = r.date + 'T' + r.updatedAt; return k > m ? k : m; }, ''),
    });
  }
  const byName = (a: StoneGroup, b: StoneGroup) => a.title.localeCompare(b.title, 'ko', { numeric: true });
  // 단가순: 석재 묶음도 가장 낮은 단가가 싼 순 (달러→원, 헤베→미터→개→파렛트 순으로 따로 비교)
  const low = (g: StoneGroup) => sortItems(g.records, 'price')[0];
  if (groupSort === 'price')
    groups.sort((a, b) => {
      const x = low(a), y = low(b);
      return (CUR_ORDER[x.currency] ?? 9) - (CUR_ORDER[y.currency] ?? 9) || (UNIT_ORDER[x.priceUnit] ?? 9) - (UNIT_ORDER[y.priceUnit] ?? 9) || x.price - y.price || byName(a, b);
    });
  else if (groupSort === 'count') groups.sort((a, b) => b.records.length - a.records.length || byName(a, b));
  else if (groupSort === 'recent') groups.sort((a, b) => b.latest.localeCompare(a.latest) || byName(a, b));
  else groups.sort(byName);
  return groups;
}

// ───── 단가 흐름 (같은 조건의 단가를 날짜별로 묶음) ─────

/** 같은 거래처·석재·규격·작업지·운송경로·통화·단위면 같은 「단가 흐름」. 새 단가 추가 시 날짜만 다른 기록이 쌓임 */
/**
 * 카드 묶음 키 (2026-12-08 사용자 확정): 거래처·석번·석종이름(띄어쓰기 무시)·두께·마감(순서 무시)·보수·작업지·경로·통화·단위.
 * 규격(W)는 카드 조건에서 빼고 카드 안 하위 줄로 보여 줌.
 */
/** 제품: '반제' 또는 ''(완제) */
export const gradeOf = (r: Pick<StonePriceRecord, 'grade'>) => String(r.grade ?? '').trim().toUpperCase();
export const productOf = (r: Pick<StonePriceRecord, 'product'>) => (String(r.product ?? '').trim() === '반제' ? '반제' : '');

export function seriesKey(r: StonePriceRecord): string {
  return [r.vendor.trim(), r.stoneNumber.trim(), NS(r.stoneName), r.thickness.trim(), finKey(r.finish), String(r.repair ?? '').trim(), productOf(r), r.workLocation.trim(), routeOf(r), r.currency, r.priceUnit, gradeOf(r)].join('|');
}
/** 항로 키 = 작업지 | 운송 경로 */
export function routeKey(r: StonePriceRecord): string {
  return r.workLocation.trim() + '|' + routeOf(r);
}
/** 항로 탭 이름: 「하문 · 하문-인천」, 비어 있으면 「항로 미입력」 */
export function routeName(r: StonePriceRecord): string {
  return [r.workLocation.trim(), routeOf(r)].filter(Boolean).join(' · ') || '항로 미입력';
}
/** 카드 키 (2026-12-09): 거래처·석재·두께·마감·통화·단위가 같으면 한 카드. 항로(작업지·경로)와 규격(W)은 카드 안 탭 */
export function cardKey(r: StonePriceRecord): string {
  return [r.vendor.trim(), r.stoneNumber.trim(), NS(r.stoneName), r.thickness.trim(), finKey(r.finish), String(r.repair ?? '').trim(), productOf(r), r.currency, r.priceUnit].join('|');
}
/** 단가 흐름(그래프) 키 = 같은 항로(seriesKey) + 규격(W). 그래프·변동은 항로·규격별 */
export function flowKey(r: StonePriceRecord): string {
  return seriesKey(r) + '|' + W6(r);
}
export function buildFlows(records: StonePriceRecord[]): Map<string, StonePriceRecord[]> {
  const m = new Map<string, StonePriceRecord[]>();
  for (const r of records) {
    const k = flowKey(r);
    const arr = m.get(k);
    if (arr) arr.push(r);
    else m.set(k, [r]);
  }
  for (const arr of m.values()) arr.sort(newestFirst);
  return m;
}

const newestFirst = (a: StonePriceRecord, b: StonePriceRecord) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt);

/** 최신 기록 id → 그 흐름의 전체 기록(최신순). 목록 카드는 최신 기록만 보여 준다 */
export function buildSeries(records: StonePriceRecord[]): Map<string, StonePriceRecord[]> {
  const byKey = new Map<string, StonePriceRecord[]>();
  for (const r of records) {
    const k = cardKey(r);
    const arr = byKey.get(k);
    if (arr) arr.push(r);
    else byKey.set(k, [r]);
  }
  // 카드 대표 = 600W(미입력 포함) 최신 기록, 없으면 가장 최신. 값 = [대표, ...카드의 나머지 기록]
  const out = new Map<string, StonePriceRecord[]>();
  for (const arr of byKey.values()) {
    arr.sort(newestFirst);
    const rep = arr.find((a) => W6(a) === '600W') ?? arr[0];
    out.set(rep.id, [rep, ...arr.filter((a) => a !== rep)]);
  }
  return out;
}

/** 카드 안 규격(W) 탭: W별 최신·직전 기록, 규격 이름 순 (2026-12-09 하위 줄 → 탭으로 변경) */
export function widthGroups(card: StonePriceRecord[]): { w: string; now: StonePriceRecord; prev?: StonePriceRecord }[] {
  const m = new Map<string, StonePriceRecord[]>();
  for (const r of card) {
    const w = W6(r);
    if (!m.has(w)) m.set(w, []);
    m.get(w)!.push(r);
  }
  return [...m.entries()]
    .map(([w, list]) => {
      list.sort(newestFirst);
      return { w, now: list[0], prev: list[1] };
    })
    .sort((a, b) => a.w.localeCompare(b.w, 'ko', { numeric: true }));
}

/**
 * 길이 구간별 단가 (2026-12-09): 한 기록의 여러 단가(price + extraPrices)에 메모에서 이름을 붙임.
 * 메모 「길이 1100 이하 $56.5 · 1100 이상 $66.5」 → [{key:'1100이하', label:'1100 이하', price:56.5}, …]
 * 이름을 못 찾으면 「단가1」「단가2」(순서로 비교).
 */
export function priceTiers(r: StonePriceRecord): { key: string; label: string; price: number }[] {
  const prices = [r.price, ...(r.extraPrices ?? [])];
  // 구간 이름이 저장돼 있으면 그대로 사용 (v11~). 보수만 받은 견적처럼 단가 1개짜리도 이름이 있으면 구간
  const pl = (r.priceLabels ?? []).map((l) => l.trim());
  if (pl.length === prices.length && pl.every(Boolean) && new Set(pl.map((l) => NS(l))).size === pl.length)
    return prices.map((price, i) => ({ key: NS(pl[i]), label: pl[i], price }));
  if (prices.length < 2) return [{ key: '#0', label: '', price: r.price }];
  const labels = memoTierLabels(r, prices);
  return prices.map((price, i) => (labels ? { key: NS(labels[i]), label: labels[i], price } : { key: '#' + i, label: '단가' + (i + 1), price }));
}

/** 예전 기록: 메모 「1100 이하 $56.5 · 1100 이상 $66.5」에서 구간 이름 읽기. 모두 읽히면 이름 배열, 아니면 null */
export function memoTierLabels(r: Pick<StonePriceRecord, 'memo'>, prices: number[]): string[] | null {
  if (prices.length < 2) return null;
  const found: { label: string; price: number }[] = [];
  // 「1100 이하 $56.5」 「1100 이하 ₩45,000」 「1100 이하 45,000원」
  for (const m of String(r.memo ?? '').matchAll(/([^·,;/\n$₩]+?)\s*(?:[$₩]\s*(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s*원)/g)) {
    const label = m[1].replace(/^\s*(?:길이|장척|기장|L)\s*/i, '').trim();
    if (label) found.push({ label, price: Number((m[2] ?? m[3]).replace(/,/g, '')) });
  }
  const used = new Set<number>();
  const labels = prices.map((p) => {
    const i = found.findIndex((f, j) => !used.has(j) && f.price === p);
    if (i < 0) return '';
    used.add(i);
    return found[i].label;
  });
  const ok = labels.every(Boolean) && new Set(labels.map((l) => NS(l))).size === labels.length;
  return ok ? labels : null;
}

/**
 * 최저가 id 집합.
 * 비교군 = 같은 석재 그룹 + 같은 통화 + 같은 가격단위 (환율·단위 환산 없음).
 * 비교군에 2건 이상 있을 때만 표시. 동률이면 모두 표시.
 */
/** 카드들의 탭(규격·항로)마다 최신 기록 = 최저가 비교 대상 */
export function latestPerFlow(list: StonePriceRecord[]): StonePriceRecord[] {
  const m = new Map<string, StonePriceRecord>();
  for (const r of list) {
    const k = flowKey(r);
    const cur = m.get(k);
    if (!cur || r.date > cur.date || (r.date === cur.date && r.updatedAt > cur.updatedAt)) m.set(k, r);
  }
  return [...m.values()];
}

export function lowestIds(group: StonePriceRecord[]): Set<string> {
  // 같은 두께·규격·통화·단위 + 항로·마감이 같을 때만 비교 (20T와 30T, 산지와 도착 가격은 비교하지 않음).
  // 항로·마감을 안 적은 기록은 「모름」으로 보고 어느 쪽과도 비교
  const sets = new Map<string, StonePriceRecord[]>();
  for (const r of group) {
    const k = `${r.currency}|${r.priceUnit}|${r.thickness.trim()}|${W6(r)}|${productOf(r)}|${gradeOf(r)}`;
    const arr = sets.get(k);
    if (arr) arr.push(r);
    else sets.set(k, [r]);
  }
  const route = (r: StonePriceRecord) => (r.workLocation.trim() || routeOf(r) ? routeKey(r) : '');
  const fin = (r: StonePriceRecord) => finKey(r.finish);
  const fits = (a: StonePriceRecord, b: StonePriceRecord) =>
    (!route(a) || !route(b) || route(a) === route(b)) && (!fin(a) || !fin(b) || fin(a) === fin(b));
  const ids = new Set<string>();
  for (const arr of sets.values()) {
    for (const r of arr) {
      const peers = arr.filter((o) => o !== r && o.vendor.trim() !== r.vendor.trim() && fits(r, o));
      if (!peers.length) continue;
      if (peers.every((o) => r.price < o.price)) ids.add(r.id);
    }
  }
  return ids;
}

export function isDuplicate(a: Partial<StonePriceRecord>, b: StonePriceRecord): boolean {
  const n = (s?: string) => (s ?? '').trim();
  return (
    n(a.date) === n(b.date) &&
    n(a.vendor) === n(b.vendor) &&
    n(a.stoneNumber) === n(b.stoneNumber) &&
    NS(a.stoneName) === NS(b.stoneName) &&
    n(a.repair) === n(b.repair) &&
    productOf(a) === productOf(b) &&
    gradeOf(a) === gradeOf(b) &&
    n(a.thickness) === n(b.thickness) &&
    finKey(a.finish) === finKey(b.finish) &&
    n(a.width) === n(b.width)
  );
}

// ───── 백업 / CSV ─────

export const BACKUP_APP_ID = 'stone-price-table';

export function toBackupJSON(records: StonePriceRecord[]): string {
  return JSON.stringify({ app: BACKUP_APP_ID, version: 1, exportedAt: new Date().toISOString(), count: records.length, records, colors: customColors().map(({ value, hex }) => ({ value, hex })), finishes: customFinishes() }, null, 2);
}

const STR_FIELDS = ['date', 'vendor', 'stoneNumber', 'stoneName', 'finish', 'thickness', 'stoneType', 'color', 'width', 'repair', 'product', 'grade', 'workLocation', 'route', 'quotationCompany', 'quantityUnit', 'memo'] as const;

/** 백업 JSON 검증 + 정규화. 문제 있으면 throw(Error 메시지는 한국어) */
/** 백업 JSON 안의 사용자 컬러 목록 (없으면 []) */
export function parseBackupColors(text: string): { value?: unknown; hex?: unknown }[] {
  try {
    const c = (JSON.parse(text) as { colors?: unknown })?.colors;
    return Array.isArray(c) ? c : [];
  } catch {
    return [];
  }
}

/** 백업 JSON 안의 사용자 마감 목록 (없으면 []) */
export function parseBackupFinishes(text: string): unknown[] {
  try {
    const f = (JSON.parse(text) as { finishes?: unknown })?.finishes;
    return Array.isArray(f) ? f : [];
  } catch {
    return [];
  }
}

export function parseBackup(text: string): StonePriceRecord[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('JSON 파일 형식이 아닙니다.');
  }
  const obj = data as { app?: string; records?: unknown };
  const list = Array.isArray(data) ? data : obj?.records;
  if (!Array.isArray(list)) throw new Error('석재 단가표 백업 파일이 아닙니다. (records 항목 없음)');
  if (!Array.isArray(data) && obj.app && obj.app !== BACKUP_APP_ID) throw new Error('다른 앱의 백업 파일입니다.');

  const now = new Date().toISOString();
  return list.map((raw, i) => {
    const r = raw as Record<string, unknown>;
    if (!r || typeof r !== 'object') throw new Error(`${i + 1}번째 항목이 올바르지 않습니다.`);
    const price = typeof r.price === 'number' ? r.price : parsePrice(String(r.price ?? ''));
    if (price === null || !Number.isFinite(price)) throw new Error(`${i + 1}번째 항목의 가격이 숫자가 아닙니다.`);
    if (r.currency !== 'USD' && r.currency !== 'KRW') throw new Error(`${i + 1}번째 항목의 통화(currency)가 올바르지 않습니다.`);
    if (!['M2', 'M', 'EA', 'PALLET'].includes(String(r.priceUnit))) throw new Error(`${i + 1}번째 항목의 가격단위(priceUnit)가 올바르지 않습니다.`);
    const rec: Record<string, unknown> = {};
    for (const k of STR_FIELDS) rec[k] = r[k] == null ? '' : String(r[k]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.date as string)) throw new Error(`${i + 1}번째 항목의 날짜 형식이 올바르지 않습니다.`);
    const q = r.quantity;
    return {
      ...(rec as Pick<StonePriceRecord, (typeof STR_FIELDS)[number]>),
      id: typeof r.id === 'string' && r.id ? r.id : uuid(),
      currency: r.currency,
      price,
      extraPrices: Array.isArray(r.extraPrices) ? (r.extraPrices as unknown[]).filter((x): x is number => typeof x === 'number' && Number.isFinite(x)) : [],
      priceLabels: Array.isArray(r.priceLabels) ? (r.priceLabels as unknown[]).map((x) => String(x ?? '')) : [],
      priceUnit: r.priceUnit as PriceUnit,
      quantity: typeof q === 'number' && Number.isFinite(q) ? q : null,
      quantityUnit: (rec.quantityUnit as string) || 'M2',
      createdAt: typeof r.createdAt === 'string' ? r.createdAt : now,
      updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : now,
    } as StonePriceRecord;
  });
}

function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const CSV_HEAD = ['날짜', '거래처', '석번', '석종이름', '마감', '두께', '구분', '컬러', '규격(W)', '보수', '제품', '종류', '작업지', '운송경로', '통화', '단가', '추가단가', '단가구간', '가격단위', '견적문의 업체', '물량', '물량단위', '메모'];

export function toCSV(records: StonePriceRecord[]): string {
  const rows = records.map((r) =>
    [r.date, r.vendor, r.stoneNumber, r.stoneName, r.finish, r.thickness, r.stoneType, r.color, r.width, r.repair ?? '', productOf(r) || '완제', gradeOf(r), r.workLocation, r.route, r.currency, r.price, (r.extraPrices ?? []).join('/'), (r.priceLabels ?? []).join('/'), unitSuffix(r.priceUnit), r.quotationCompany, r.quantity ?? '', r.quantity == null ? '' : r.quantityUnit, r.memo]
      .map(csvCell)
      .join(',')
  );
  // BOM → 엑셀에서 한글 깨짐 방지. 석번은 그대로(문자열) — 엑셀에서 숫자로 보일 수 있음
  return '\uFEFF' + [CSV_HEAD.join(','), ...rows].join('\r\n');
}

// ───── CSV 가져오기 (엑셀 → CSV 저장한 파일, 이 앱이 내보낸 CSV) ─────

/** 파일 바이트 → 문자열. UTF-8로 깨지면 엑셀 기본 CSV(CP949/EUC-KR)로 다시 읽음 */
export function decodeText(buf: ArrayBuffer): string {
  const utf8 = new TextDecoder('utf-8').decode(buf);
  if (!/\uFFFD/.test(utf8)) return utf8.replace(/^\uFEFF/, '');
  try {
    return new TextDecoder('euc-kr').decode(buf).replace(/^\uFEFF/, '');
  } catch {
    return utf8;
  }
}

/** RFC4180 CSV 파서 (따옴표·줄바꿈 포함 셀 지원). 구분자는 쉼표, 탭 파일이면 탭 */
export function parseCSVRows(text: string): string[][] {
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const sep = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** 머리글 이름(공백 무시) → 필드. 엑셀에서 쓰던 비슷한 이름도 허용 */
const CSV_ALIASES: Record<string, string[]> = {
  date: ['날짜', '일자', '견적일'],
  vendor: ['거래처', '업체'],
  stoneNumber: ['석번', '석번호'],
  stoneName: ['석종이름', '석종', '석재명', '석재'],
  finish: ['마감', '가공'],
  thickness: ['두께'],
  stoneType: ['구분', '종류'],
  color: ['컬러', '색상'],
  width: ['규격(W)', '규격(폭)', '규격', 'W', '폭'],
  repair: ['보수'],
  product: ['제품', '완제/반제'],
  grade: ['종류', '등급'],
  workLocation: ['작업지', '작업'],
  route: ['운송경로', '경로', '운송'],
  currency: ['통화'],
  price: ['단가', '가격'],
  extraPrices: ['추가단가'],
  priceLabels: ['단가구간', '구간'],
  priceUnit: ['가격단위', '단위'],
  quotationCompany: ['견적문의업체', '견적문의', '견적업체'],
  quantity: ['물량', '수량'],
  quantityUnit: ['물량단위', '수량단위'],
  memo: ['메모', '비고', '기타메모'],
};

function normDate(v: string): string | null {
  const m = v.trim().match(/^(\d{2,4})[-./년\s]+(\d{1,2})[-./월\s]+(\d{1,2})일?$/);
  if (!m) return null;
  const y = m[1].length === 2 ? '20' + m[1] : m[1];
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function normUnit(v: string): PriceUnit | null {
  const s = v.trim().replace(/^\//, '').replace(/\s/g, '').toLowerCase();
  if (!s || /^(m2|m²|㎡|헤베|헤베당|평방미터)$/.test(s)) return 'M2';
  if (/^(m|미터|미터당)$/.test(s)) return 'M';
  if (/^(개|ea|개당|장)$/.test(s)) return 'EA';
  if (/^(1?파렛트|팔레트|pallet|plt)$/.test(s)) return 'PALLET';
  return null;
}

function normCurrency(v: string, price: string): Currency | null {
  const s = v.trim().toUpperCase();
  if (s === 'USD' || s === '$' || s === '달러') return 'USD';
  if (s === 'KRW' || s === '원' || s === '₩' || s === '원화') return 'KRW';
  if (!s) return /[₩원]/.test(price) ? 'KRW' : 'USD';
  return null;
}

/** CSV 텍스트 → 기록 목록. 문제 있으면 "N행의 ○○" 형태 한국어 에러로 throw */
export function parseCSVRecords(text: string): StonePriceRecord[] {
  const rows = parseCSVRows(text);
  if (rows.length < 2) throw new Error('CSV에 머리글과 데이터 행이 필요합니다.');
  const head = rows[0].map((h) => h.replace(/\s/g, ''));
  const col: Partial<Record<string, number>> = {};
  for (const [field, names] of Object.entries(CSV_ALIASES)) {
    const idx = head.findIndex((h) => names.includes(h));
    if (idx >= 0) col[field] = idx;
  }
  const missing = [['date', '날짜'], ['vendor', '거래처'], ['price', '단가']].filter(([f]) => col[f] === undefined).map(([, n]) => n);
  if (col.stoneNumber === undefined && col.stoneName === undefined) missing.push('석번 또는 석종이름');
  if (missing.length) throw new Error(`머리글에 ${missing.join(', ')} 열이 없습니다.\n첫 줄에 날짜, 거래처, 석번, 석종이름, 단가 같은 열 이름을 넣어 주세요.`);

  const now = new Date().toISOString();
  return rows.slice(1).map((cells, i) => {
    const line = i + 2;
    const get = (f: string) => (col[f] === undefined ? '' : (cells[col[f]!] ?? '').trim());
    const date = normDate(get('date'));
    if (!date) throw new Error(`${line}행의 날짜가 올바르지 않습니다. (예: 2026-12-04)`);
    if (!get('vendor')) throw new Error(`${line}행의 거래처가 비어 있습니다.`);
    if (!get('stoneNumber') && !get('stoneName')) throw new Error(`${line}행에 석번 또는 석종이름이 없습니다.`);
    const rawPrice = get('price');
    const prices = parsePriceList([rawPrice, get('extraPrices')].filter(Boolean).join('/'));
    if (prices === null) throw new Error(`${line}행의 단가가 숫자가 아닙니다. (${rawPrice || '빈칸'})`);
    const [price, ...extraPrices] = prices;
    const currency = normCurrency(get('currency'), rawPrice);
    if (!currency) throw new Error(`${line}행의 통화가 올바르지 않습니다. (USD 또는 KRW)`);
    const priceUnit = normUnit(get('priceUnit'));
    if (!priceUnit) throw new Error(`${line}행의 가격단위가 올바르지 않습니다. (/m², /m, /개, /1파렛트)`);
    const qRaw = get('quantity');
    const q = parseQuantity(qRaw + (qRaw && get('quantityUnit') && /^[\d.,\s]+$/.test(qRaw) ? get('quantityUnit') : ''));
    return {
      id: uuid(),
      date,
      vendor: get('vendor'),
      stoneNumber: get('stoneNumber'),
      stoneName: get('stoneName'),
      finish: splitFinish(get('finish')).join('/'),
      thickness: normalizeThickness(get('thickness')),
      stoneType: get('stoneType'),
      color: get('color'),
      width: normalizeWidth(get('width')),
      repair: get('repair') ? repairTag(get('repair')) : '',
      product: /반제/.test(get('product')) ? '반제' : '',
      grade: get('grade').trim().toUpperCase(),
      workLocation: get('workLocation'),
      route: routeOf({ workLocation: get('workLocation'), route: get('route') }),
      currency,
      price,
      extraPrices,
      priceLabels: get('priceLabels') ? get('priceLabels').split('/').map((x) => x.trim()) : [],
      priceUnit,
      quotationCompany: get('quotationCompany'),
      quantity: q.quantity,
      quantityUnit: q.unit,
      memo: get('memo'),
      createdAt: now,
      updatedAt: now,
    };
  });
}

/** 같은 조건 + 같은 가격 기록이 이미 있으면 true (CSV 재가져오기 시 중복 방지) */
export function isSameEntry(a: StonePriceRecord, b: StonePriceRecord): boolean {
  return isDuplicate(a, b) && a.currency === b.currency && a.priceUnit === b.priceUnit && a.price === b.price && (a.extraPrices ?? []).join('/') === (b.extraPrices ?? []).join('/');
}

/** iPhone: 공유 시트(파일 저장) 우선, 그 외 일반 다운로드 */
/** 저장(또는 공유) 완료 시 true, 사용자가 취소하면 false */
export async function saveFile(content: string | Blob, filename: string, mime: string): Promise<boolean> {
  const blob = typeof content === 'string' ? new Blob([content], { type: mime }) : content;
  const file = new File([blob], filename, { type: mime });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOS && nav.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return true;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

export function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

// ───── 마지막 백업 기록 (이 기기 localStorage) ─────

const BACKUP_KEY = 'stone-price-table:lastBackup';
export const BACKUP_REMIND_DAYS = 14;

export interface BackupInfo {
  at: string; // ISO
  count: number;
}

export function getLastBackup(): BackupInfo | null {
  try {
    const v = JSON.parse(localStorage.getItem(BACKUP_KEY) ?? 'null');
    return v && typeof v.at === 'string' ? v : null;
  } catch {
    return null;
  }
}

export function setLastBackup(count: number) {
  try {
    localStorage.setItem(BACKUP_KEY, JSON.stringify({ at: new Date().toISOString(), count }));
    window.dispatchEvent(new Event('stone-backup'));
  } catch {
    /* 저장 불가 환경은 무시 */
  }
}

export function daysSince(iso: string): number {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

/** 백업 알림이 필요한지: 기록이 있고, 백업한 적 없거나 오래됐고, 그 뒤로 바뀐 기록이 있을 때 */
export function needsBackup(records: StonePriceRecord[], info: BackupInfo | null): boolean {
  if (!records.length) return false;
  const real = records.filter((r) => !r.memo.startsWith('[샘플]') && !isUntouchedSeed(r));
  if (!real.length) return false;
  if (!info) return true;
  if (daysSince(info.at) < BACKUP_REMIND_DAYS) return false;
  return real.some((r) => r.updatedAt > info.at) || real.length !== info.count;
}
