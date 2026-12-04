import Dexie, { type Table } from 'dexie';
import type { StonePriceRecord } from './types';

class StoneDB extends Dexie {
  records!: Table<StonePriceRecord, string>;
  constructor() {
    super('stone-price-table');
    this.version(1).stores({
      records: 'id, date, vendor, stoneNumber, stoneName, updatedAt',
    });
    // v2: 운송 경로(route) 필드 추가. 인덱스 변경 없음, 기존 기록에 빈 값 채움
    this.version(2)
      .stores({ records: 'id, date, vendor, stoneNumber, stoneName, updatedAt' })
      .upgrade((tx) =>
        tx.table('records').toCollection().modify((r: Partial<StonePriceRecord>) => {
          if (typeof r.route !== 'string') r.route = '';
        })
      );
  }
}

export const db = new StoneDB();

/** 브라우저에 "지우지 말아 달라"고 요청 (지원 브라우저에서만 효과) */
export async function requestPersistentStorage() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    /* 무시 */
  }
}
