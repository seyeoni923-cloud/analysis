import type { Currency, Filters, PriceUnit, StonePriceRecord } from './types';
import { PRICE_UNITS, UNASSIGNED } from './options';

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

/** "1180" → {1180,'M2'}, "120M" → {120,'M'}, "30개" → {30,'개'} */
export function parseQuantity(input: string): { quantity: number | null; unit: string } {
  const s = input.trim();
  if (!s) return { quantity: null, unit: 'M2' };
  const m = s.replace(/,/g, '').match(/^(\d*\.?\d+)\s*(.*)$/);
  if (!m) return { quantity: null, unit: 'M2' };
  const unit = m[2].trim() || 'M2';
  return { quantity: Number(m[1]), unit: /^(m2|㎡|헤베)$/i.test(unit) ? 'M2' : unit };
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

/** 숫자만 입력된 두께/폭은 단위 접미사 자동 부착 */
export function normalizeThickness(v: string): string {
  const s = v.trim();
  return /^\d+(\.\d+)?$/.test(s) ? s + 'T' : s.replace(/t$/, 'T');
}
export function normalizeWidth(v: string): string {
  const s = v.trim();
  return /^\d+$/.test(s) ? s + '폭' : s;
}

export function splitFinish(f: string): string[] {
  return f.split('/').map((x) => x.trim()).filter(Boolean);
}

// ───── 검색 / 필터 ─────

export function matchesSearch(r: StonePriceRecord, q: string): boolean {
  const query = q.trim().toLowerCase();
  if (!query) return true;
  const hay = [r.stoneNumber, r.stoneName, r.vendor, r.workLocation, r.finish, r.thickness, r.stoneType, r.width, r.quotationCompany, r.memo]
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
  return `${r.stoneNumber.trim()}|${r.stoneName.trim()}`;
}

export function groupRecords(records: StonePriceRecord[]): StoneGroup[] {
  const map = new Map<string, StonePriceRecord[]>();
  for (const r of records) {
    const k = groupKey(r);
    const arr = map.get(k);
    if (arr) arr.push(r);
    else map.set(k, [r]);
  }
  const groups: StoneGroup[] = [];
  for (const [key, recs] of map) {
    recs.sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
    const first = recs[0];
    groups.push({
      key,
      title: [first.stoneNumber.trim(), first.stoneName.trim()].filter(Boolean).join(' ') || '(이름 없음)',
      records: recs,
      vendorCount: new Set(recs.map((r) => r.vendor.trim())).size,
      latest: recs.reduce((m, r) => (r.updatedAt > m ? r.updatedAt : m), ''),
    });
  }
  // 건수 많은 순 → 석번/이름 순
  groups.sort((a, b) => b.records.length - a.records.length || a.title.localeCompare(b.title, 'ko', { numeric: true }));
  return groups;
}

/**
 * 최저가 id 집합.
 * 비교군 = 같은 석재 그룹 + 같은 통화 + 같은 가격단위 (환율·단위 환산 없음).
 * 비교군에 2건 이상 있을 때만 표시. 동률이면 모두 표시.
 */
export function lowestIds(group: StonePriceRecord[]): Set<string> {
  const sets = new Map<string, StonePriceRecord[]>();
  for (const r of group) {
    const k = `${r.currency}|${r.priceUnit}`;
    const arr = sets.get(k);
    if (arr) arr.push(r);
    else sets.set(k, [r]);
  }
  const ids = new Set<string>();
  for (const arr of sets.values()) {
    if (arr.length < 2) continue;
    const min = Math.min(...arr.map((r) => r.price));
    if (arr.every((r) => r.price === min)) continue; // 모두 같은 가격이면 의미 없음
    arr.filter((r) => r.price === min).forEach((r) => ids.add(r.id));
  }
  return ids;
}

export function isDuplicate(a: Partial<StonePriceRecord>, b: StonePriceRecord): boolean {
  const n = (s?: string) => (s ?? '').trim();
  return (
    n(a.date) === n(b.date) &&
    n(a.vendor) === n(b.vendor) &&
    n(a.stoneNumber) === n(b.stoneNumber) &&
    n(a.stoneName) === n(b.stoneName) &&
    n(a.thickness) === n(b.thickness) &&
    n(a.finish) === n(b.finish) &&
    n(a.width) === n(b.width)
  );
}

// ───── 백업 / CSV ─────

export const BACKUP_APP_ID = 'stone-price-table';

export function toBackupJSON(records: StonePriceRecord[]): string {
  return JSON.stringify({ app: BACKUP_APP_ID, version: 1, exportedAt: new Date().toISOString(), count: records.length, records }, null, 2);
}

const STR_FIELDS = ['date', 'vendor', 'stoneNumber', 'stoneName', 'finish', 'thickness', 'stoneType', 'color', 'width', 'workLocation', 'quotationCompany', 'quantityUnit', 'memo'] as const;

/** 백업 JSON 검증 + 정규화. 문제 있으면 throw(Error 메시지는 한국어) */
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

export function toCSV(records: StonePriceRecord[]): string {
  const head = ['날짜', '거래처', '석번', '석종이름', '마감', '두께', '구분', '컬러', '규격(폭)', '작업지', '통화', '단가', '가격단위', '견적문의 업체', '물량', '물량단위', '메모'];
  const rows = records.map((r) =>
    [r.date, r.vendor, r.stoneNumber, r.stoneName, r.finish, r.thickness, r.stoneType, r.color, r.width, r.workLocation, r.currency, r.price, unitSuffix(r.priceUnit), r.quotationCompany, r.quantity ?? '', r.quantity == null ? '' : r.quantityUnit, r.memo]
      .map(csvCell)
      .join(',')
  );
  // BOM → 엑셀에서 한글 깨짐 방지. 석번은 그대로(문자열) — 엑셀에서 숫자로 보일 수 있음
  return '﻿' + [head.join(','), ...rows].join('\r\n');
}

/** iPhone: 공유 시트(파일 저장) 우선, 그 외 일반 다운로드 */
export async function saveFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const file = new File([blob], filename, { type: mime });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOS && nav.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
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
}

export function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}
