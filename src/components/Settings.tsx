import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import type { StonePriceRecord } from '../types';
import { db, restoreSeed } from '../db';
import { customColors, customFinishes, mergeCustomColors, mergeCustomFinishes, removeCustomColor, removeCustomFinish } from '../options';
import { photoBackupBlob, importPhotoBackup } from '../photos';
import { parseBackupColors, parseBackupFinishes, BACKUP_REMIND_DAYS, daysSince, decodeText, getLastBackup, isSameEntry, parseBackup, parseCSVRecords, saveFile, setLastBackup, stamp, toBackupJSON, toCSV } from '../utils';
import { alertDialog, confirmDialog } from './Dialog';

interface Props {
  records: StonePriceRecord[];
  onClose: () => void;
  toast: (msg: string) => void;
}

export default function Settings({ records, onClose, toast }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const csvRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ kind: 'json' | 'csv'; list: StonePriceRecord[]; colors?: { value?: unknown; hex?: unknown }[]; finishes?: unknown[] } | null>(null);
  const [finishes, setFinishes] = useState(customFinishes);
  const [colors, setColors] = useState(customColors);
  const [lastBackup, setLastBackupState] = useState(getLastBackup);

  async function onFile(e: ChangeEvent<HTMLInputElement>, kind: 'json' | 'csv') {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const text = kind === 'json' ? await f.text() : '';
      const list = kind === 'json' ? parseBackup(text) : parseCSVRecords(decodeText(await f.arrayBuffer()));
      if (!list.length) throw new Error('파일에 기록이 없습니다.');
      setPending({ kind, list, colors: kind === 'json' ? parseBackupColors(text) : [], finishes: kind === 'json' ? parseBackupFinishes(text) : [] });
    } catch (err) {
      await alertDialog((err as Error).message, { title: '가져오기 실패' });
    }
  }

  // CSV는 id가 없으므로 같은 조건·같은 가격 기록은 건너뜀 (같은 파일을 두 번 가져와도 중복 안 생김)
  const csvSkip = pending?.kind === 'csv' ? pending.list.filter((p) => records.some((r) => isSameEntry(p, r))).length : 0;

  async function applyImport(mode: 'merge' | 'replace') {
    if (!pending) return;
    const { kind, list } = pending;
    const label = kind === 'json' ? '백업' : 'CSV';
    if (mode === 'replace' && !(await confirmDialog(`현재 기록 ${records.length}건을 모두 지우고 ${label} ${list.length}건으로 바꿉니다. 계속할까요?`, { title: '전체 교체', okText: '교체', danger: true }))) return;
    const toPut = mode === 'merge' && kind === 'csv' ? list.filter((p) => !records.some((r) => isSameEntry(p, r))) : list;
    await db.transaction('rw', db.records, async () => {
      if (mode === 'replace') await db.records.clear();
      await db.records.bulkPut(toPut);
    });
    if (pending.colors?.length) {
      mergeCustomColors(pending.colors);
      setColors(customColors());
    }
    if (pending.finishes?.length) {
      mergeCustomFinishes(pending.finishes);
      setFinishes(customFinishes());
    }
    setPending(null);
    if (mode === 'replace') return toast(`${list.length}건으로 교체했습니다`);
    if (kind === 'csv') return toast(`CSV 가져오기 완료: 새 기록 ${toPut.length}건` + (list.length - toPut.length ? `, 중복 ${list.length - toPut.length}건 건너뜀` : ''));
    const existing = new Set(records.map((r) => r.id));
    const updated = list.filter((r) => existing.has(r.id)).length;
    toast(`가져오기 완료: 새 기록 ${list.length - updated}건, 덮어쓰기 ${updated}건`);
  }

  const photoRef = useRef<HTMLInputElement>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  async function exportPhotos() {
    setPhotoBusy(true);
    try {
      const { blob, count } = await photoBackupBlob();
      if (!count) return alertDialog('저장된 사진이 없습니다.');
      if (await saveFile(blob, `석재사진_백업_${stamp()}.json`, 'application/json')) toast(`사진 ${count}장 백업 파일을 만들었습니다`);
    } finally {
      setPhotoBusy(false);
    }
  }
  async function importPhotos(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setPhotoBusy(true);
    try {
      const n = await importPhotoBackup(await f.text());
      toast(n ? `사진 ${n}장을 가져왔습니다` : '새로 가져올 사진이 없습니다 (이미 있음)');
    } catch (err) {
      alertDialog((err as Error).message);
    } finally {
      setPhotoBusy(false);
    }
  }

  async function exportJSON() {
    const ok = await saveFile(toBackupJSON(records), `석재단가표_백업_${stamp()}.json`, 'application/json');
    if (!ok) return;
    setLastBackup(records.length);
    setLastBackupState(getLastBackup());
    toast('백업 파일을 만들었습니다');
  }

  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (pending) boxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [pending]);

  const backupAge = lastBackup ? daysSince(lastBackup.at) : null;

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
          <div className={'backup-when' + (backupAge === null || backupAge >= BACKUP_REMIND_DAYS ? ' warn' : '')}>
            {lastBackup
              ? `마지막 백업: ${lastBackup.at.slice(0, 10)} (${backupAge === 0 ? '오늘' : `${backupAge}일 전`}, ${lastBackup.count}건)`
              : '이 기기에서 아직 백업한 적이 없습니다'}
          </div>
          <button type="button" className="btn-primary block" disabled={!records.length} onClick={exportJSON}>
            JSON 백업 내보내기
          </button>
          <button type="button" className="btn-outline block" onClick={() => fileRef.current?.click()}>
            JSON 백업 가져오기
          </button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => onFile(e, 'json')} />
          <input ref={csvRef} type="file" accept=".csv,.txt,text/csv,text/plain" hidden onChange={(e) => onFile(e, 'csv')} />

          {pending && (
            <div className="import-box" ref={boxRef}>
              <div>
                {pending.kind === 'json' ? '백업 파일' : 'CSV 파일'}에서 <b>{pending.list.length}건</b>을 읽었습니다. 어떻게 가져올까요?
              </div>
              {csvSkip > 0 && <div className="import-skip">이미 같은 기록(날짜·거래처·석재·규격·단가 동일) {csvSkip}건은 합치기 때 건너뜁니다.</div>}
              <button type="button" className="btn-primary block" onClick={() => applyImport('merge')}>
                {pending.kind === 'json' ? '합치기 (같은 기록은 백업 내용으로 덮어쓰기)' : '합치기 (현재 기록에 추가)'}
              </button>
              <button type="button" className="btn-danger block" onClick={() => applyImport('replace')}>전체 교체 (현재 기록 삭제)</button>
              <button type="button" className="btn-ghost block" onClick={() => setPending(null)}>취소</button>
            </div>
          )}

          <h3 className="sec">사진 백업</h3>
          <p className="note sm-note">석재 사진은 파일이 커서 단가 백업과 따로 만듭니다. 만든 파일은 iCloud Drive나 파일 앱에 저장해 두세요.</p>
          <button type="button" className="btn-outline block" disabled={photoBusy} onClick={exportPhotos}>
            {photoBusy ? '만드는 중…' : '사진 백업 내보내기'}
          </button>
          <button type="button" className="btn-outline block" disabled={photoBusy} onClick={() => photoRef.current?.click()}>
            사진 백업 가져오기
          </button>
          <input ref={photoRef} type="file" accept=".json,application/json" hidden onChange={importPhotos} />

          <h3 className="sec">엑셀</h3>
          <button type="button" className="btn-outline block" disabled={!records.length} onClick={() => saveFile(toCSV(records), `석재단가표_${stamp()}.csv`, 'text/csv;charset=utf-8').then(() => toast('CSV 파일을 만들었습니다'))}>
            CSV 내보내기 (엑셀용)
          </button>
          <button type="button" className="btn-outline block" onClick={() => csvRef.current?.click()}>
            CSV 가져오기 (엑셀 → CSV 저장한 파일)
          </button>
          <p className="note sm-note">
            첫 줄에 열 이름이 있어야 합니다. 꼭 필요한 열: <b>날짜, 거래처, 석번 또는 석종이름, 단가</b>. 나머지(마감, 두께, 구분, 컬러, 규격(W), 작업지, 운송경로, 통화, 가격단위, 견적문의 업체, 물량, 메모)는 있으면 읽습니다. 통화가 없으면 $, 가격단위가 없으면 /m²로 봅니다. 「CSV 내보내기」로 만든 파일 형식을 그대로 쓰면 가장 확실합니다.
          </p>

          <h3 className="sec">내가 추가한 컬러</h3>
          {colors.length ? (
            <ul className="color-manage">
              {colors.map((c) => (
                <li key={c.value}>
                  <span className="swatch sm" style={{ background: c.hex }} />
                  <span className="grow">{c.value}</span>
                  <button
                    type="button"
                    className="link sm danger"
                    onClick={async () => {
                      const n = records.filter((r) => r.color === c.value).length;
                      if (!(await confirmDialog(`「${c.value}」 컬러를 목록에서 뺄까요?` + (n ? `\n이 컬러로 지정된 기록 ${n}건은 컬러 이름은 남고 색 띠만 기본색으로 보입니다.` : ''), { okText: '빼기', danger: true }))) return;
                      removeCustomColor(c.value);
                      setColors(customColors());
                    }}
                  >
                    삭제
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="note sm-note">단가 입력 화면의 컬러에서 「＋ 컬러 추가」로 새 컬러를 만들 수 있습니다. 만든 컬러는 JSON 백업에도 함께 저장됩니다.</p>
          )}

          <h3 className="sec">내가 추가한 마감</h3>
          {finishes.length ? (
            <ul className="color-manage">
              {finishes.map((f) => (
                <li key={f}>
                  <span className="grow">{f}</span>
                  <button
                    type="button"
                    className="link sm danger"
                    onClick={async () => {
                      const n = records.filter((r) => r.finish.split('/').map((x) => x.trim()).includes(f)).length;
                      if (!(await confirmDialog(`「${f}」 마감을 선택지에서 뺄까요?` + (n ? `\n이 마감으로 저장된 기록 ${n}건은 그대로 남습니다.` : ''), { okText: '빼기', danger: true }))) return;
                      removeCustomFinish(f);
                      setFinishes(customFinishes());
                    }}
                  >
                    삭제
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="note sm-note">단가 입력 화면의 마감에서 「＋ 마감 추가」로 새 마감을 만들 수 있습니다. JSON 백업에도 함께 저장됩니다.</p>
          )}

          <h3 className="sec">기타</h3>
          <button
            type="button"
            className="btn-outline block"
            onClick={async () => {
              if (!(await confirmDialog('기본 데이터(2026-12-04 기준 46건) 중 지금 목록에 없는 것만 다시 추가합니다.\n수정해 둔 기록은 그대로 둡니다. 계속할까요?', { okText: '추가' }))) return;
              const n = await restoreSeed();
              toast(n ? `기본 데이터 ${n}건을 다시 넣었습니다` : '기본 데이터가 이미 모두 있습니다');
            }}
          >
            기본 데이터 다시 넣기
          </button>
          {records.some((r) => r.memo.startsWith('[샘플]')) && (
          <button
            type="button"
            className="btn-outline block"
            onClick={async () => {
              const ids = records.filter((r) => r.memo.startsWith('[샘플]')).map((r) => r.id);
              if (!(await confirmDialog(`샘플 기록 ${ids.length}건을 삭제할까요?`, { okText: '삭제', danger: true }))) return;
              await db.records.bulkDelete(ids);
              toast('샘플 데이터를 지웠습니다');
            }}
          >
            샘플 데이터만 지우기
          </button>
          )}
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
