import type { Currency, PriceUnit } from './types';

// 거래처: 수입업체 / 국내업체 (필터·입력 칩이 이 두 줄로 나뉨). 목록에 없는 거래처는 국내 줄 끝에 붙음
export const IMPORT_VENDORS = ['한성무역', '신영석재', '화암석재', '민은석재'];
export const DOMESTIC_VENDORS = ['건성석재', '알래스카타일앤석재', '타이거석재', '산돌석재', '형제석재', '한화무역', '천복무역', '대주스톤', '기타업체'];
export const VENDORS = [...IMPORT_VENDORS, ...DOMESTIC_VENDORS];
export function isImportVendor(v: string): boolean {
  return IMPORT_VENDORS.includes(v.trim());
}

export const FINISHES = ['연마', '버너', '버너브러쉬', '혼드', '잔다듬', '샌딩', '잔다듬브러쉬', '샌딩브러쉬', '레더', '자연면', '무광'];

export const THICKNESSES = ['20T', '30T', '40T', '50T', '100T'];
export const FILTER_THICKNESSES = THICKNESSES;

export const STONE_TYPES = ['화강석', '대리석', '라임스톤'];

export const WIDTHS = ['600폭', '700폭', '800폭', '900폭'];
export const DEFAULT_WIDTH = '600폭'; // 새 단가 추가 시 기본 선택

export const WORK_LOCATIONS = ['산지', '내주(청도)', '하문', '국내'];
export const UNASSIGNED = '미지정';

export const ROUTES = ['하문-인천', '위방-평택', '청도-평택', '연태-평택'];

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
  { value: 'M2', label: '/M2 (헤베당)', suffix: '/M2' },
  { value: 'M', label: '/M (미터당)', suffix: '/M' },
  { value: 'EA', label: '/개 (개당)', suffix: '/개' },
  { value: 'PALLET', label: '/1파렛트', suffix: '/1파렛트' },
];

export function colorHex(color: string): string | null {
  return COLORS.find((c) => c.value === color)?.hex ?? null;
}
