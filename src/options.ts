import type { Currency, PriceUnit } from './types';

// 거래처: 수입업체 / 국내업체 (필터·입력 칩이 이 두 줄로 나뉨). 목록에 없는 거래처는 국내 줄 끝에 붙음
export const IMPORT_VENDORS = ['한성무역', '신영석재', '화암석재', '민은석재', '건성석재'];
export const DOMESTIC_VENDORS = ['알래스카타일앤석재', '타이거석재', '산돌석재', '형제석재', '한화무역', '천복무역', '대주스톤', '기타업체'];
export const VENDORS = [...IMPORT_VENDORS, ...DOMESTIC_VENDORS];
export function isImportVendor(v: string): boolean {
  return IMPORT_VENDORS.includes(v.trim());
}

export const FINISHES = ['연마', '버너', '버너브러쉬', '혼드', '잔다듬', '샌딩', '잔다듬 브러쉬', '샌딩 브러쉬', '레더', '자연면', '무광'];

export const THICKNESSES = ['20T', '30T', '40T', '50T', '100T'];
export const FILTER_THICKNESSES = THICKNESSES;

export const STONE_TYPES = ['화강석', '대리석', '라임스톤'];

export const WIDTHS = ['600W', '700W', '800W', '900W', '200각', '300각', '500각', '600각'];
export const DEFAULT_WIDTH = '600W'; // 새 단가 추가 시 기본 선택

/** 보수 구분 (지금은 해남고흥석만) */
export const REPAIRS = ['보수', '보수X'];

export const WORK_LOCATIONS = ['산지', '내주(청도)', '하문', '국내'];
export const UNASSIGNED = '미지정';

export const ROUTES = ['하문-인천', '위방-평택', '청도-평택', '연태-평택', '일조-평택'];

/** value = 저장값(폼 칩 이름), label = 메인 화면 칩 이름(툴팁), hex = 칩/스트립 색 */
export const COLORS: { value: string; label: string; hex: string }[] = [
  { value: '블랙', label: '검정', hex: '#1f2328' },
  { value: '그레이', label: '회색', hex: '#9aa3ae' },
  { value: '백색', label: '백색', hex: '#ffffff' },
  { value: '노랑', label: '노랑', hex: '#f5c518' },
  { value: '주황', label: '주황', hex: '#f47b20' },
  { value: '레드', label: '레드', hex: '#d92d20' },
  { value: '분홍', label: '분홍', hex: '#f4a3c0' },
];

export const CURRENCIES: { value: Currency; label: string }[] = [
  { value: 'USD', label: '$ (달러 · 수입)' },
  { value: 'KRW', label: '원 (₩ · 국내)' },
];

export const PRICE_UNITS: { value: PriceUnit; label: string; suffix: string }[] = [
  { value: 'M2', label: '/m² (헤베당)', suffix: '/m²' },
  { value: 'M', label: '/m (미터당)', suffix: '/m' },
  { value: 'EA', label: '/개 (개당)', suffix: '/개' },
  { value: 'PALLET', label: '/1파렛트', suffix: '/1파렛트' },
];

/** 사용자가 앱에서 추가한 컬러 (localStorage, JSON 백업에도 포함) */
export interface ColorDef { value: string; label: string; hex: string }
const CUSTOM_COLORS_KEY = 'stone-price-table:colors';

export function customColors(): ColorDef[] {
  try {
    const list = JSON.parse(localStorage.getItem(CUSTOM_COLORS_KEY) ?? '[]');
    if (!Array.isArray(list)) return [];
    return list
      .filter((c) => c && typeof c.value === 'string' && c.value.trim() && /^#[0-9a-f]{6}$/i.test(c.hex))
      .map((c) => ({ value: c.value.trim(), label: c.value.trim(), hex: c.hex }));
  } catch {
    return [];
  }
}
function saveCustomColors(list: ColorDef[]) {
  localStorage.setItem(CUSTOM_COLORS_KEY, JSON.stringify(list.map(({ value, hex }) => ({ value, hex }))));
}
/** 같은 이름이 있으면 색만 바꿈. 기본 컬러 이름이면 false */
export function addCustomColor(name: string, hex: string): boolean {
  const value = name.trim();
  if (!value || COLORS.some((c) => c.value === value || c.label === value)) return false;
  const list = customColors().filter((c) => c.value !== value);
  saveCustomColors([...list, { value, label: value, hex }]);
  return true;
}
export function removeCustomColor(value: string) {
  saveCustomColors(customColors().filter((c) => c.value !== value));
}
/** 백업에서 가져온 컬러 합치기 (기존 것 우선) */
export function mergeCustomColors(list: { value?: unknown; hex?: unknown }[]) {
  const cur = customColors();
  for (const c of list) {
    const v = typeof c.value === 'string' ? c.value.trim() : '';
    if (v && typeof c.hex === 'string' && /^#[0-9a-f]{6}$/i.test(c.hex) && !COLORS.some((b) => b.value === v) && !cur.some((x) => x.value === v))
      cur.push({ value: v, label: v, hex: c.hex });
  }
  saveCustomColors(cur);
}
export function allColors(): ColorDef[] {
  return [...COLORS, ...customColors()];
}

/** 사용자가 앱에서 추가한 마감 (localStorage, JSON 백업에도 포함) */
const CUSTOM_FINISHES_KEY = 'stone-price-table:finishes';
export function customFinishes(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(CUSTOM_FINISHES_KEY) ?? '[]');
    return Array.isArray(list) ? [...new Set(list.filter((x) => typeof x === 'string' && x.trim()).map((x: string) => x.trim()))] : [];
  } catch {
    return [];
  }
}
function saveCustomFinishes(list: string[]) {
  localStorage.setItem(CUSTOM_FINISHES_KEY, JSON.stringify(list));
}
/** 이미 있는 마감이면 false. 「/」는 복수 마감 구분자라 이름에 못 씀 */
export function addCustomFinish(name: string): boolean {
  const v = name.trim().replace(/\//g, '');
  if (!v || allFinishes().includes(v)) return false;
  saveCustomFinishes([...customFinishes(), v]);
  return true;
}
export function removeCustomFinish(v: string) {
  saveCustomFinishes(customFinishes().filter((x) => x !== v));
}
export function mergeCustomFinishes(list: unknown[]) {
  const cur = customFinishes();
  for (const x of list) if (typeof x === 'string' && x.trim() && !FINISHES.includes(x.trim()) && !cur.includes(x.trim())) cur.push(x.trim());
  saveCustomFinishes(cur);
}
export function allFinishes(): string[] {
  return [...FINISHES, ...customFinishes()];
}

/** 거래처별 카드 왼쪽 색 띠·거래처 이름 색 (빨강/초록은 ▲▼·최저가와 헷갈려 피함) */
const VENDOR_COLORS: Record<string, string> = {
  한성무역: '#1e3a8a',
  신영석재: '#ea580c',
  화암석재: '#7c3aed',
  민은석재: '#0891b2',
  건성석재: '#db2777',
  알래스카타일앤석재: '#0d9488',
  타이거석재: '#ca8a04',
  산돌석재: '#65a30d',
  형제석재: '#a16207',
  한화무역: '#4f46e5',
  천복무역: '#be185d',
  대주스톤: '#475569',
  기타업체: '#9ca3af',
};
const VENDOR_FALLBACK = ['#0369a1', '#9333ea', '#c2410c', '#0f766e', '#854d0e', '#6d28d9', '#155e75', '#86198f'];
export function vendorColor(v: string): string {
  const k = v.trim();
  if (VENDOR_COLORS[k]) return VENDOR_COLORS[k];
  let h = 0;
  for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return VENDOR_FALLBACK[h % VENDOR_FALLBACK.length];
}

/** 물량 단위 표시: 저장값 M2 → m², M → m (저장값은 그대로) */
export function qtyUnitLabel(u: string): string {
  return u === 'M2' ? 'm²' : u === 'M' ? 'm' : u;
}

export function colorHex(color: string): string | null {
  return allColors().find((c) => c.value === color)?.hex ?? null;
}
