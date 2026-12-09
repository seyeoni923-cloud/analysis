// 석재 사진첩 시트 (2026-12-09): 석재 묶음별 사진. 골라서 카톡·위챗으로 보내기
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { StonePhoto } from '../types';
import { addPhotos, sharePhotos } from '../photos';
import { alertDialog, confirmDialog } from './Dialog';

interface Props {
  stoneKey: string;
  title: string;
  onClose: () => void;
  toast: (msg: string) => void;
}

/** Blob → 화면용 주소. 시트를 닫으면 정리 */
function useUrls(list: StonePhoto[] | undefined, pick: (p: StonePhoto) => Blob) {
  const urls = useMemo(() => new Map((list ?? []).map((p) => [p.id, URL.createObjectURL(pick(p))])), [list]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return urls;
}

export default function PhotoSheet({ stoneKey, title, onClose, toast }: Props) {
  const photos = useLiveQuery(() => db.photos.where('stoneKey').equals(stoneKey).toArray(), [stoneKey]);
  const list = useMemo(() => [...(photos ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [photos]);
  const thumbs = useUrls(list, (p) => p.thumb);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [labelFilter, setLabelFilter] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [viewId, setViewId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const labels = useMemo(() => [...new Set(list.map((p) => p.label).filter(Boolean))], [list]);
  const shown = labelFilter ? list.filter((p) => p.label === labelFilter) : list;
  const chosen = list.filter((p) => sel.has(p.id));
  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  async function onFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    if (!files.length) return;
    setBusy(true);
    try {
      const n = await addPhotos(files, stoneKey, title, newLabel);
      toast(`사진 ${n}장을 넣었습니다`);
    } catch (err) {
      alertDialog('사진을 넣지 못했습니다.\n' + (err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function send(ps: StonePhoto[]) {
    if (!ps.length) return;
    const r = await sharePhotos(ps);
    if (r === 'unsupported') alertDialog('이 기기에서는 바로 보내기가 안 됩니다.\n아이폰 홈 화면 앱(또는 사파리)에서 해 주세요.', { title: '보내기' });
    else if (r === 'ok') setSel(new Set());
  }

  const view = viewId ? list.find((p) => p.id === viewId) : null;

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={`${title} 사진`}>
        <div className="sheet-head">
          <h2>📷 {title}</h2>
          <button type="button" className="btn-ghost sm" onClick={onClose}>
            × 닫기
          </button>
        </div>
        <div className="sheet-body">
          <div className="ph-add">
            <input className="input" value={newLabel} placeholder="사진 이름 (예: 진한 블랙, 12월 입고분)" onChange={(e) => setNewLabel(e.target.value)} />
            <button type="button" className="btn-primary" disabled={busy} onClick={() => fileRef.current?.click()}>
              {busy ? '넣는 중…' : '＋ 사진 넣기'}
            </button>
            <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={onFiles} />
          </div>
          {labels.length > 0 && (
            <div className="chips ph-labels">
              <button type="button" className={'chip sm' + (!labelFilter ? ' on solid' : '')} onClick={() => setLabelFilter('')}>
                전체 {list.length}
              </button>
              {labels.map((l) => (
                <button key={l} type="button" className={'chip sm' + (labelFilter === l ? ' on solid' : '')} onClick={() => setLabelFilter(labelFilter === l ? '' : l)}>
                  {l} {list.filter((p) => p.label === l).length}
                </button>
              ))}
            </div>
          )}

          {photos === undefined ? (
            <div className="empty">불러오는 중…</div>
          ) : list.length === 0 ? (
            <div className="ph-empty">
              아직 사진이 없습니다.
              <br />
              위에 이름을 적고 「＋ 사진 넣기」를 누르면 사진 앱이나 카메라에서 넣을 수 있어요.
            </div>
          ) : (
            <>
              <div className="ph-hint">사진을 눌러 고르고, 아래 「보내기」로 카톡·위챗에 보내세요. 🔍로 크게 봅니다.</div>
              <div className="ph-grid">
                {shown.map((p) => (
                  <div key={p.id} className={'ph-item' + (sel.has(p.id) ? ' on' : '')}>
                    <button type="button" className="ph-thumb" aria-pressed={sel.has(p.id)} aria-label={`${p.label || '사진'} 고르기`} onClick={() => toggle(p.id)}>
                      <img src={thumbs.get(p.id)} alt={p.label || title} loading="lazy" />
                      <span className="ph-check" aria-hidden="true">
                        {sel.has(p.id) ? '✓' : ''}
                      </span>
                    </button>
                    <button type="button" className="ph-zoom" aria-label="크게 보기" onClick={() => setViewId(p.id)}>
                      🔍
                    </button>
                    <div className="ph-label">{p.label || ' '}</div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
        {list.length > 0 && (
          <div className="sheet-foot ph-foot">
            <button type="button" className="btn-ghost" onClick={() => setSel(sel.size === shown.length ? new Set() : new Set(shown.map((p) => p.id)))}>
              {sel.size && sel.size === shown.length ? '선택 해제' : '모두 고르기'}
            </button>
            <button type="button" className="btn-primary" disabled={!chosen.length} onClick={() => send(chosen)}>
              {chosen.length ? `${chosen.length}장 보내기` : '사진을 고르세요'}
            </button>
          </div>
        )}
      </div>

      {view && (
        <PhotoViewer
          p={view}
          labels={labels}
          onClose={() => setViewId(null)}
          onSend={() => send([view])}
          onDelete={async () => {
            if (!(await confirmDialog('이 사진을 지울까요?', { okText: '삭제', danger: true }))) return;
            await db.photos.delete(view.id);
            setSel((s) => {
              const n = new Set(s);
              n.delete(view.id);
              return n;
            });
            setViewId(null);
            toast('사진을 지웠습니다');
          }}
        />
      )}
    </div>
  );
}

function PhotoViewer({ p, labels, onClose, onSend, onDelete }: { p: StonePhoto; labels: string[]; onClose: () => void; onSend: () => void; onDelete: () => void }) {
  const url = useMemo(() => URL.createObjectURL(p.blob), [p.blob]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const [label, setLabel] = useState(p.label);
  const save = (v: string) => db.photos.update(p.id, { label: v.trim() });
  return (
    <div className="ph-viewer" role="dialog" aria-modal="true" aria-label="사진 크게 보기">
      <div className="ph-viewer-top">
        <button type="button" className="btn-ghost sm light" onClick={onClose}>
          × 닫기
        </button>
        <span>{p.createdAt.slice(0, 10)}</span>
      </div>
      <div className="ph-viewer-img" onClick={onClose}>
        <img src={url} alt={label || p.stoneTitle} />
      </div>
      <div className="ph-viewer-bottom">
        <input className="input" value={label} placeholder="사진 이름 (예: 진한 블랙)" onChange={(e) => setLabel(e.target.value)} onBlur={() => save(label)} />
        {labels.filter((l) => l !== label).length > 0 && (
          <div className="chips">
            {labels
              .filter((l) => l !== label)
              .map((l) => (
                <button key={l} type="button" className="chip sm" onClick={() => (setLabel(l), save(l))}>
                  {l}
                </button>
              ))}
          </div>
        )}
        <div className="ph-viewer-actions">
          <button type="button" className="btn-danger" onClick={onDelete}>
            삭제
          </button>
          <button type="button" className="btn-primary" onClick={onSend}>
            이 사진 보내기
          </button>
        </div>
      </div>
    </div>
  );
}
