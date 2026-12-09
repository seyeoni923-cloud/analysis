export type Currency = 'USD' | 'KRW';
export type PriceUnit = 'M2' | 'M' | 'EA' | 'PALLET';

export interface StonePriceRecord {
  id: string;
  date: string; // YYYY-MM-DD
  vendor: string; // 거래처
  stoneNumber: string; // 석번 (문자열, leading zero 보존)
  stoneName: string; // 석종 이름
  finish: string; // 마감 (복수 선택 시 "연마/버너")
  thickness: string; // 두께 "20T", "40-50T"
  stoneType: string; // 구분
  color: string; // 컬러
  width: string; // 규격(W) "800W"
  /** 보수 구분 (v10): '' / '보수' / '보수X'. 지금은 해남고흥석만 */
  repair: string;
  /** 제품 (2026-12-09): '' = 완제, '반제' = 반제. 반제는 완제와 따로 비교 */
  product?: string;
  /** 종류 (2026-12-10): 같은 돌의 A·B·J 등. 한 카드 안 탭으로 나뉨 */
  grade?: string;
  workLocation: string; // 작업지
  route: string; // 운송 경로 "하문-인천" (v2 추가, 없으면 '')
  currency: Currency;
  price: number; // 대표 단가(첫 번째). 최저가 비교·정렬 기준
  extraPrices: number[]; // 추가 단가 (v3). '$53 / $64 / $74.5' → price 53, extraPrices [64, 74.5]
  /** 길이 구간 이름 (v11). [price, ...extraPrices] 와 같은 순서. 예: ['1100 이하','1100 이상']. 없으면 [] */
  priceLabels?: string[];
  priceUnit: PriceUnit;
  quotationCompany: string; // 견적문의 업체
  quantity: number | null;
  quantityUnit: string; // 기본 M2
  memo: string;
  createdAt: string;
  updatedAt: string;
}

/** 석재 사진 (DB v13). stoneKey = 석번|석종이름(띄어쓰기 무시) — 단가표 석재 묶음과 같음 */
export interface StonePhoto {
  id: string;
  stoneKey: string;
  /** 저장할 때의 석재 이름 (보내기 파일 이름·백업용) */
  stoneTitle: string;
  /** 짧은 이름: 「진한 블랙」 「12월 입고분」 등 */
  label: string;
  /** 아이폰 사파리는 IndexedDB에 넣은 큰 Blob을 나중에 못 읽는 경우가 있어
   *  2026-12-10부터 사진 데이터는 ArrayBuffer(data/thumbData)로 저장. blob/thumb는 예전 사진용 */
  data?: ArrayBuffer;
  thumbData?: ArrayBuffer;
  blob?: Blob;
  thumb?: Blob;
  w: number;
  h: number;
  createdAt: string;
}

export interface Filters {
  color: string;
  thickness: string;
  finish: string;
  workLocation: string;
  vendor: string;
  stoneType: string;
  /** 수입/국내 (2026-12-09): '' 전체 / '수입' / '국내' */
  side: string;
  /** 제품: '' 전체 / '완제' / '반제' */
  product: string;
  /** 규격(폭·각). 카드 안 규격 탭 중 하나라도 맞으면 보여 줌 */
  width: string;
}

export const EMPTY_FILTERS: Filters = {
  color: '',
  thickness: '',
  finish: '',
  workLocation: '',
  vendor: '',
  stoneType: '',
  product: '',
  side: '',
  width: '',
};
