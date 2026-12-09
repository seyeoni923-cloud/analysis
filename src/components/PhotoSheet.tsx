// 석재 사진첩 시트 (2026-12-09): 석재 묶음별 사진. 골라서 카톡·위챗으로 보내기
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type TouchEvent as RTouchEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { StonePhoto } from '../types';
import { addPhotos, loadBig, sharePhotos, thumbOf, upgradePhotos } from '../photos';
import { alertDialog, confirmDialog } from './Dialog';

interface Props {
  stoneKey: string;
  title: string;
  onClose: () => void;
  toast: (msg: string) => void;
  /** 이 돌의 종류(A·B·J 등): 사진 이름으로 바로 고르기 */
  grades?: string[];
}

/** Blob → 화면용 주소. 시트를 닫으면 정리 */
function useUrls(list: StonePhoto[] | undefined, pick: (p: StonePhoto) => Blob) {
  const urls = useMemo(() => new Map((list ?? []).map((p) => [p.id, URL.createObjectURL(pick(p))])), [list]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return urls;
}

export default function PhotoSheet({ stoneKey, title, onClose, toast, grades = [] }: Props) {
  const photos = useLiveQuery(() => db.photos.where('stoneKey').equals(stoneKey).toArray(), [stoneKey]);
  const list = useMemo(() => [...(photos ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [photos]);
  const thumbs = useUrls(list, thumbOf);
  // 예전 방식으로 저장된 사진은 열 때 한 번 새 방식으로 바꿔 둠 (아이폰에서 깨지는 문제)
  const upgraded = useRef(false);
  useEffect(() => {
    if (!photos || upgraded.current) return;
    upgraded.current = true;
    void upgradePhotos(photos);
  }, [photos]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [labelFilter, setLabelFilter] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [viewId, setViewId] = useState<string | null>(null);
  // 사진 아래 이름을 누르면 크게 보기 + 이름 칸에 바로 입력
  const [editName, setEditName] = useState(false);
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
          {grades.length > 0 && (
            <div className="chips ph-grades">
              <span className="ph-grades-label">종류</span>
              {grades.map((g) => (
                <button key={g} type="button" className={'chip sm' + (newLabel === g ? ' on solid' : '')} onClick={() => setNewLabel(newLabel === g ? '' : g)}>
                  {g}
                </button>
              ))}
            </div>
          )}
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
              <div className="ph-hint">사진을 누르면 크게 봅니다. 왼쪽 위 ○를 눌러 고른 뒤 아래 「보내기」로 카톡·위챗에 보내세요.</div>
              <div className="ph-grid">
                {shown.map((p) => (
                  <div key={p.id} className={'ph-item' + (sel.has(p.id) ? ' on' : '')}>
                    <button type="button" className="ph-thumb" aria-label={`${p.label || '사진'} 크게 보기`} onClick={() => setViewId(p.id)}>
                      <img src={thumbs.get(p.id)} alt={p.label || title} loading="lazy" />
                    </button>
                    <button type="button" className="ph-pick" aria-pressed={sel.has(p.id)} aria-label={`${p.label || '사진'} 고르기`} onClick={() => toggle(p.id)}>
                      <span className="ph-check" aria-hidden="true">
                        {sel.has(p.id) ? '✓' : ''}
                      </span>
                    </button>
                    <button type="button" className="ph-label" aria-label="사진 이름 바꾸기" onClick={() => (setViewId(p.id), setEditName(true))}>
                      {p.label || '이름 없음'} <span aria-hidden="true">✎</span>
                    </button>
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
          key={view.id}
          p={view}
          labels={[...new Set([...grades, ...labels])]}
          editName={editName}
          toast={toast}
          onClose={() => (setViewId(null), setEditName(false))}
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
            setEditName(false);
            toast('사진을 지웠습니다');
          }}
        />
      )}
    </div>
  );
}

function PhotoViewer({ p, labels, editName, toast, onClose, onSend, onDelete }: { p: StonePhoto; labels: string[]; editName: boolean; toast: (m: string) => void; onClose: () => void; onSend: () => void; onDelete: () => void }) {
  // 큰 사진을 읽어 화면 주소로. 못 읽으면 작은 사진으로 대신
  const [url, setUrl] = useState<string | null>(null);
  const [fallback, setFallback] = useState(false);
  useEffect(() => {
    let u = '';
    let alive = true;
    void loadBig(p).then((b) => {
      if (!alive) return;
      setFallback(!b);
      u = URL.createObjectURL(b ?? thumbOf(p));
      setUrl(u);
    });
    return () => {
      alive = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [p.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [label, setLabel] = useState(p.label);
  const dirty = label.trim() !== p.label;
  const save = async (v: string) => {
    if (v.trim() === p.label) return;
    await db.photos.update(p.id, { label: v.trim() });
    toast('사진 이름을 바꿨습니다');
  };
  const close = async () => {
    await save(label); // 저장 안 누르고 닫아도 저장
    onClose();
  };
  return (
    <div className="ph-viewer" role="dialog" aria-modal="true" aria-label="사진 크게 보기">
      <div className="ph-viewer-top">
        <button type="button" className="btn-ghost sm light" onClick={close}>
          × 닫기
        </button>
        <span>두 손가락으로 벌리거나 두 번 톡 → 확대</span>
      </div>
      {url ? <ZoomImg src={url} alt={label || p.stoneTitle} /> : <div className="ph-viewer-img" />}
      {fallback && <div className="ph-fallback">원본 사진을 불러오지 못해 작은 사진으로 보여요. 이 사진은 지우고 다시 넣어 주세요.</div>}
      <div className="ph-viewer-bottom">
        <div className="ph-name-row">
          <input
            className="input"
            value={label}
            autoFocus={editName}
            placeholder="사진 이름 (예: 진한 블랙)"
            enterKeyHint="done"
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.blur(), save(label))}
          />
          <button type="button" className="btn-primary" disabled={!dirty} onClick={() => save(label)}>
            {dirty ? '이름 저장' : '저장됨'}
          </button>
        </div>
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

/** 확대 보기: 두 손가락 벌리기·두 번 톡·끌어서 이동. 저장된 사진(긴 변 1600px) 그대로 써서 용량 추가 없음 */
function ZoomImg({ src, alt }: { src: string; alt: string }) {
  const box = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const st = useRef({ s: 1, x: 0, y: 0 });
  const g = useRef<{ mode: 'pan' | 'pinch' | null; d: number; s: number; x: number; y: number; mx: number; my: number; lastTap: number }>({ mode: null, d: 0, s: 1, x: 0, y: 0, mx: 0, my: 0, lastTap: 0 });
  const [zoomed, setZoomed] = useState(false);
  // 손가락으로 두 번 톡 하면 브라우저가 dblclick도 보내서 확대가 바로 풀림 → 터치 직후 dblclick은 무시
  const lastTouch = useRef(0);
  const apply = () => {
    const { s, x, y } = st.current;
    if (img.current) img.current.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
    setZoomed(s > 1.01);
  };
  // 사진이 화면 밖으로 너무 나가지 않게
  const clamp = () => {
    const b = box.current?.getBoundingClientRect();
    const i = img.current;
    if (!b || !i) return;
    const { s } = st.current;
    const mx = Math.max(0, (i.offsetWidth * s - b.width) / 2);
    const my = Math.max(0, (i.offsetHeight * s - b.height) / 2);
    st.current.x = Math.min(mx, Math.max(-mx, st.current.x));
    st.current.y = Math.min(my, Math.max(-my, st.current.y));
  };
  // 손가락 위치를 화면 가운데 기준 좌표로
  const rel = (cx: number, cy: number) => {
    const b = box.current!.getBoundingClientRect();
    return { x: cx - (b.left + b.width / 2), y: cy - (b.top + b.height / 2) };
  };
  const zoomAt = (to: number, cx: number, cy: number) => {
    const { s, x, y } = st.current;
    const p = rel(cx, cy);
    const k = to / s;
    st.current = { s: to, x: p.x - (p.x - x) * k, y: p.y - (p.y - y) * k };
    if (to <= 1) st.current = { s: 1, x: 0, y: 0 };
    clamp();
    apply();
  };
  const onStart = (e: RTouchEvent) => {
    const t = e.touches;
    lastTouch.current = Date.now();
    if (t.length === 2) {
      const d = Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
      g.current = { ...g.current, mode: 'pinch', d, s: st.current.s, x: st.current.x, y: st.current.y, mx: (t[0].clientX + t[1].clientX) / 2, my: (t[0].clientY + t[1].clientY) / 2 };
    } else if (t.length === 1) {
      const now = Date.now();
      if (now - g.current.lastTap < 300) {
        g.current.lastTap = 0;
        g.current.mode = null;
        zoomAt(st.current.s > 1.01 ? 1 : 2.5, t[0].clientX, t[0].clientY);
        return;
      }
      g.current = { ...g.current, lastTap: now, mode: 'pan', x: st.current.x, y: st.current.y, mx: t[0].clientX, my: t[0].clientY };
    }
  };
  const onMove = (e: RTouchEvent) => {
    const t = e.touches;
    const c = g.current;
    if (c.mode === 'pinch' && t.length === 2) {
      const d = Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
      const to = Math.min(5, Math.max(1, (c.s * d) / c.d));
      const p = rel(c.mx, c.my);
      const k = to / c.s;
      const mx = (t[0].clientX + t[1].clientX) / 2 - c.mx;
      const my = (t[0].clientY + t[1].clientY) / 2 - c.my;
      st.current = { s: to, x: p.x - (p.x - c.x) * k + mx, y: p.y - (p.y - c.y) * k + my };
      clamp();
      apply();
    } else if (c.mode === 'pan' && t.length === 1 && st.current.s > 1.01) {
      st.current.x = c.x + t[0].clientX - c.mx;
      st.current.y = c.y + t[0].clientY - c.my;
      clamp();
      apply();
    }
  };
  const onEnd = (e: RTouchEvent) => {
    if (e.touches.length === 0) {
      g.current.mode = null;
      if (st.current.s < 1.05) {
        st.current = { s: 1, x: 0, y: 0 };
        apply();
      }
    }
  };
  return (
    <div
      ref={box}
      className={'ph-viewer-img' + (zoomed ? ' zoomed' : '')}
      onTouchStart={onStart}
      onTouchMove={onMove}
      onTouchEnd={onEnd}
      onDoubleClick={(e) => Date.now() - lastTouch.current > 1000 && zoomAt(st.current.s > 1.01 ? 1 : 2.5, e.clientX, e.clientY)}
      onWheel={(e) => zoomAt(Math.min(5, Math.max(1, st.current.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2))), e.clientX, e.clientY)}
    >
      <img ref={img} src={src} alt={alt} draggable={false} />
      {zoomed && (
        <button type="button" className="ph-unzoom" onClick={() => ((st.current = { s: 1, x: 0, y: 0 }), apply())}>
          원래 크기
        </button>
      )}
    </div>
  );
}
