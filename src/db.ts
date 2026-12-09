import Dexie, { type Table } from 'dexie';
import type { StonePhoto, StonePriceRecord } from './types';
import { buildSeedRecords } from './seed';
import { memoTierLabels, repairToTiers, splitRepair } from './utils';

class StoneDB extends Dexie {
  records!: Table<StonePriceRecord, string>;
  photos!: Table<StonePhoto, string>;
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
    // v3: 한 기록에 여러 단가(길이 구간별·보수 여부 등). 기존 기록은 빈 배열
    this.version(3)
      .stores({ records: 'id, date, vendor, stoneNumber, stoneName, updatedAt' })
      .upgrade((tx) =>
        tx.table('records').toCollection().modify((r: Partial<StonePriceRecord>) => {
          if (!Array.isArray(r.extraPrices)) r.extraPrices = [];
        })
      );
    // v4: '알래스카타일앤석재/타이거석재' 한 거래처를 두 업체로 분리 (같은 단가 기록 2건)
    this.version(4)
      .stores({ records: 'id, date, vendor, stoneNumber, stoneName, updatedAt' })
      .upgrade(async (tx) => {
        const t = tx.table('records');
        const joined = await t.where('vendor').equals('알래스카타일앤석재/타이거석재').toArray();
        for (const r of joined as StonePriceRecord[]) {
          await t.update(r.id, { vendor: '알래스카타일앤석재' });
          const id = r.id === 'seed-045' ? 'seed-046' : `${r.id}-tiger`;
          if (!(await t.get(id))) await t.add({ ...r, id, vendor: '타이거석재' });
        }
      });
    // v5: 폭 표기 「800폭」 → 「800W」 (updatedAt은 그대로 → 기본 데이터 상태 유지)
    this.version(5)
      .stores({ records: 'id, date, vendor, stoneNumber, stoneName, updatedAt' })
      .upgrade((tx) =>
        tx
          .table('records')
          .toCollection()
          .modify((r: StonePriceRecord) => {
            const m = (r.width ?? '').trim().match(/^(\d+)\s*폭$/);
            if (m) r.width = m[1] + 'W';
          }),
      );
    // v6: 폭 표기 「800W」 → 「W800」
    this.version(6)
      .stores({ records: 'id, date, vendor, stoneNumber, stoneName, updatedAt' })
      .upgrade((tx) =>
        tx
          .table('records')
          .toCollection()
          .modify((r: StonePriceRecord) => {
            const m = (r.width ?? '').trim().match(/^(\d+)\s*(?:폭|[wW])$/);
            if (m) r.width = 'W' + m[1];
          }),
      );
    // v7: 마감 이름 띄어쓰기 「잔다듬브러쉬」→「잔다듬 브러쉬」, 「샌딩브러쉬」→「샌딩 브러쉬」
    this.version(7)
      .stores({ records: 'id, date, vendor, stoneNumber, stoneName, updatedAt' })
      .upgrade((tx) =>
        tx
          .table('records')
          .toCollection()
          .modify((r: StonePriceRecord) => {
            const f = String(r.finish ?? '');
            const g = f
              .split('/')
              .map((x) => {
                const t = x.trim();
                return t === '잔다듬브러쉬' ? '잔다듬 브러쉬' : t === '샌딩브러쉬' ? '샌딩 브러쉬' : t;
              })
              .join('/');
            if (g !== f && f.includes('브러쉬')) r.finish = g;
          }),
      );
    // v8: 폭 표기를 두께(30T)와 같은 모양으로 「W800」/「800폭」 → 「800W」 (사용자 지정 2026-12-05)
    this.version(8)
      .stores({ records: 'id, date, vendor, stoneNumber, stoneName, updatedAt' })
      .upgrade((tx) =>
        tx
          .table('records')
          .toCollection()
          .modify((r: StonePriceRecord) => {
            const w = (r.width ?? '').trim();
            const m = w.match(/^[wW]\s*(\d+)$/) || w.match(/^(\d+)\s*(?:폭|w)$/);
            if (m && m[1] + 'W' !== w) r.width = m[1] + 'W';
          }),
      );
    // v9: 작업지 하문 + 경로 빈칸 → 하문-인천 (경로가 있으면 그대로)
    this.version(9)
      .stores({ records: 'id, date, vendor, stoneNumber, stoneName, updatedAt' })
      .upgrade((tx) =>
        tx
          .table('records')
          .toCollection()
          .modify((r: StonePriceRecord) => {
            if (String(r.workLocation ?? '').trim() === '하문' && !String(r.route ?? '').trim()) r.route = '하문-인천';
          }),
      );
    // v10: 보수 필드 추가. 「해남고흥석 보수/보수x」+추가단가 → 보수 / 보수X 두 기록, 이름 끝 「보수」「보수x」는 필드로
    this.version(10)
      .stores({ records: 'id, date, vendor, stoneNumber, stoneName, updatedAt' })
      .upgrade(async (tx) => {
        const t = tx.table('records');
        await t.bulkPut(splitRepair(await t.toArray()));
      });
    // v11: 길이 구간 이름을 메모에서 읽어 priceLabels 칸에 저장 (메모는 그대로)
    this.version(11)
      .stores({ records: 'id, date, vendor, stoneNumber, stoneName, updatedAt' })
      .upgrade(async (tx) => {
        await tx.table('records').toCollection().modify((r: StonePriceRecord) => {
          if (Array.isArray(r.priceLabels)) return;
          r.priceLabels = memoTierLabels(r, [r.price, ...(r.extraPrices ?? [])]) ?? [];
        });
      });
    // v12: 보수/보수X 따로 나뉜 기록 → 한 기록의 구간 단가(보수 | 보수X)로 합침
    this.version(12)
      .stores({ records: 'id, date, vendor, stoneNumber, stoneName, updatedAt' })
      .upgrade(async (tx) => {
        const t = tx.table('records');
        const all: StonePriceRecord[] = await t.toArray();
        const merged = repairToTiers(all);
        const keep = new Set(merged.map((r) => r.id));
        await t.bulkDelete(all.filter((r) => !keep.has(r.id)).map((r) => r.id));
        await t.bulkPut(merged);
      });
    // v13: 석재 사진첩. 사진은 이 기기에만 (원본은 줄여서 blob, 목록용 작은 사진 thumb)
    this.version(13).stores({
      records: 'id, date, vendor, stoneNumber, stoneName, updatedAt',
      photos: 'id, stoneKey, createdAt',
    });
  }
}

export const db = new StoneDB();

const SEEDED_KEY = 'stone-price-table:seeded';

/** 처음 실행 + DB가 비어 있을 때만 기본 데이터 46건 삽입. 사용자가 전체 삭제한 뒤에는 다시 넣지 않음 */
export async function seedIfEmpty() {
  try {
    if (localStorage.getItem(SEEDED_KEY)) return;
    if ((await db.records.count()) === 0) await db.records.bulkAdd(buildSeedRecords());
    localStorage.setItem(SEEDED_KEY, new Date().toISOString());
  } catch {
    /* localStorage 불가 환경 등은 무시 */
  }
}

/** 기본 데이터 중 지금 없는 것만 추가. 추가한 건수 반환 */
export async function restoreSeed(): Promise<number> {
  const seed = buildSeedRecords();
  const have = new Set(await db.records.where('id').anyOf(seed.map((r) => r.id)).primaryKeys());
  const missing = seed.filter((r) => !have.has(r.id));
  if (missing.length) await db.records.bulkAdd(missing);
  return missing.length;
}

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
