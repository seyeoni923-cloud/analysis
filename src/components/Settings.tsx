import { useRef, useState, type ChangeEvent } from 'react';
import type { StonePriceRecord } from '../types';
import { db } from '../db';
import { parseBackup, saveFile, stamp, toBackupJSON, toCSV } from '../utils';
import { buildSampleRecords } from '../sample';
import { alertDialog, confirmDialog } from './Dialog';

interface Props {
  records: StonePriceRecord[];
  onClose: () => void;
  toast: (msg: string) => void;
}

export default function Settings({ records, onClose, toast }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<StonePriceRecord[] | null>(null);

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const list = parseBackup(await f.text());
      if (!list.length) throw new Error('백업 파일에 기록이 없습니다.');
      setPending(list);
    } catch (err) {
      await alertDialog((err as Error).message, { title: '가져오기 실패' });
    }
  }

  async function applyImport(mode: 'merge' | 'replace') {
    if (!pending) return;
    if (mode === 'replace' && !(await confirmDialog(`현재 기록 ${records.length}건을 모두 지우고 백업 ${pending.length}건으로 바꿉니다. 계속할까요?`, { title: '전체 교체', okText: '교체', danger: true }))) return;
    await db.transaction('rw', db.records, async () => {
      if (mode === 'replace') await db.records.clear();
      await db.records.bulkPut(pending);
    });
    const existing = new Set(records.map((r) => r.id));
    const updated = pending.filter((r) => existing.has(r.id)).length;
    setPending(null);
    toast(mode === 'replace' ? `${pending.length}건으로 교체했습니다` : `가져오기 완료: 새 기록 ${pending.length - updated}건, 덮어쓰기 ${updated}건`);
  }

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="데이터 관리">
        <div className="sheet-head">
          <h2>데이터 관리</h2>
          <button type="button" className="btn-ghost sm" onClick={onClose}>× 닫기</button>
        </div>
        <div className="sheet-body">
          <p className="note">
            데이터는 <b>이 기기의 브라우저</b>에만 저장됩니다. 다른 기기와 자동 동기화되지 않고, 사파리 방문 기록·웹사이트 데이터를 지우면 함께 지워질 수 있으니 <b>주기적으로 백업</b>하세요.
          </p>
          <div className="stat">현재 저장된 기록: <b>{records.length}건</b></div>

          <h3 className="sec">백업</h3>
          <button type="button" className="btn-primary block" disabled={!records.length} onClick={() => saveFile(toBackupJSON(records), `석재단가표_백업_${stamp()}.json`, 'application/json').then(() => toast('백업 파일을 만들었습니다'))}>
            JSON 백업 내보내기
          </button>
          <button type="button" className="btn-outline block" onClick={() => fileRef.current?.click()}>
            JSON 백업 가져오기
          </button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={onFile} />

          {pending && (
            <div className="import-box">
              <div>백업 파일에서 <b>{pending.length}건</b>을 읽었습니다. 어떻게 가져올까요?</div>
              <button type="button" className="btn-primary block" onClick={() => applyImport('merge')}>합치기 (같은 기록은 백업 내용으로 덮어쓰기)</button>
              <button type="button" className="btn-danger block" onClick={() => applyImport('replace')}>전체 교체 (현재 기록 삭제)</button>
              <button type="button" className="btn-ghost block" onClick={() => setPending(null)}>취소</button>
            </div>
          )}

          <h3 className="sec">엑셀</h3>
          <button type="button" className="btn-outline block" disabled={!records.length} onClick={() => saveFile(toCSV(records), `석재단가표_${stamp()}.csv`, 'text/csv;charset=utf-8').then(() => toast('CSV 파일을 만들었습니다'))}>
            CSV 내보내기 (엑셀용)
          </button>

          <h3 className="sec">기타</h3>
          <button
            type="button"
            className="btn-outline block"
            onClick={async () => {
              if (!(await confirmDialog('예시 기록 11건을 추가합니다. (메모에 [샘플] 표시)\n계속할까요?', { okText: '추가' }))) return;
              await db.records.bulkPut(buildSampleRecords());
              toast('샘플 데이터를 넣었습니다');
            }}
          >
            샘플 데이터 넣기
          </button>
          <button
            type="button"
            className="btn-outline block"
            disabled={!records.some((r) => r.memo.startsWith('[샘플]'))}
            onClick={async () => {
              const ids = records.filter((r) => r.memo.startsWith('[샘플]')).map((r) => r.id);
              if (!(await confirmDialog(`샘플 기록 ${ids.length}건을 삭제할까요?`, { okText: '삭제', danger: true }))) return;
              await db.records.bulkDelete(ids);
              toast('샘플 데이터를 지웠습니다');
            }}
          >
            샘플 데이터만 지우기
          </button>
          <button
            type="button"
            className="btn-danger block"
            disabled={!records.length}
            onClick={async () => {
              if (!(await confirmDialog(`전체 ${records.length}건을 삭제합니다. 되돌릴 수 없습니다.\n먼저 백업했나요?`, { title: '전체 데이터 삭제', okText: '계속', danger: true }))) return;
              if (!(await confirmDialog('정말 모두 삭제할까요?', { okText: '모두 삭제', danger: true }))) return;
              await db.records.clear();
              toast('전체 삭제했습니다');
            }}
          >
            전체 데이터 삭제
          </button>
        </div>
      </div>
    </div>
  );
}
