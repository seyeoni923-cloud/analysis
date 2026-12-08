import type { StonePriceRecord } from './types';
import { uuid } from './utils';

// 설정 > "샘플 데이터 넣기"로만 추가된다. 자동 삽입하지 않음.
// 값은 화면 녹화에 보이던 예시를 참고한 것이며 실거래 데이터가 아님 → 메모에 [샘플] 표시.
type S = [string, string, string, string, string, string, string, number, string?, string?];
// [거래처, 작업지, 석번, 석종, 마감, 두께, 폭, 단가(USD/M2), 구분, 컬러]
const rows: S[] = [
  ['신영석재', '산지', '602', '포천석', '', '20T', '', 8.75, '화강석', '그레이'],
  ['신영석재', '산지', '602', '포천석', '', '30T', '', 9.9, '화강석', '그레이'],
  ['한성무역', '', '602', '포천석', '', '30T', '', 10, '화강석', '그레이'],
  ['신영석재', '산지', '602', '포천석', '', '30T', '800W', 13, '화강석', '그레이'],
  ['한성무역', '하문', '', '앙골라블랙', '연마', '20T', '', 20.5, '화강석', '블랙'],
  ['한성무역', '하문', '', '앙골라블랙', '연마', '30T', '', 24.5, '화강석', '블랙'],
  ['한성무역', '하문', '', '해남고흥석', '잔다듬', '30T', '', 16.8, '화강석', '그레이'],
  ['한성무역', '하문', '', '해남고흥석', '연마', '30T', '', 17, '화강석', '그레이'],
  ['화암석재', '내주(청도)', '303', '염색 사비석', '잔다듬', '30T', '', 15, '화강석', '레드'],
  ['화암석재', '내주(청도)', '303', '염색 사비석', '잔다듬', '30T', '', 15.3, '화강석', '레드'],
  ['한성무역', '하문', '', '칼멘레드', '연마', '20T', '', 27.8, '화강석', '레드'],
];

export function buildSampleRecords(): StonePriceRecord[] {
  const now = new Date().toISOString();
  return rows.map(([vendor, workLocation, stoneNumber, stoneName, finish, thickness, width, price, stoneType = '', color = '']) => ({
    id: uuid(),
    date: now.slice(0, 10),
    vendor,
    stoneNumber,
    stoneName,
    finish,
    thickness,
    stoneType,
    color,
    width,
    repair: '',
    workLocation,
    route: workLocation === '하문' ? '하문-인천' : '',
    currency: 'USD',
    price,
    extraPrices: [],
    priceUnit: 'M2',
    quotationCompany: '',
    quantity: null,
    quantityUnit: 'M2',
    memo: '[샘플]',
    createdAt: now,
    updatedAt: now,
  }));
}
