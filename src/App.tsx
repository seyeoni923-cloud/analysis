import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type TouchEvent as RTouchEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { EMPTY_FILTERS, type Filters, type StonePriceRecord } from './types';
import { allColors, allFinishes, colorHex, vendorColor, DOMESTIC_VENDORS, FILTER_THICKNESSES, IMPORT_VENDORS, STONE_TYPES, UNASSIGNED, VENDORS, WORK_LOCATIONS, isImportVendor, WIDTHS } from './options';
import { GROUP_SORTS, ITEM_SORTS, buildFlows, buildSeries, flowKey, cardKey, daysSince, getLastBackup, groupRecords, lowestIds, latestPerFlow, matchesFilters, matchesSearch, needsBackup, splitFinish, type GroupSort, type ItemSort, W6, groupKey, gradeOf } from './utils';
import RecordCard from './components/RecordCard';
import RecordForm from './components/RecordForm';
import Settings from './components/Settings';
import PhotoSheet from './components/PhotoSheet';
import PricePickSheet, { buyUrl, canBuy } from './components/BuySheet';
import { DialogHost, alertDialog, confirmDialog } from './components/Dialog';
import PasteAssistant from './components/PasteAssistant';
import ClearButton from './components/ClearButton';

type FormState = { mode: 'new' | 'edit' | 'copy' | 'update'; record: StonePriceRecord | null } | null;

const SORT_KEY = 'stone-price-table:sort';
// 원가계산 화면을 다녀와도 검색·필터·스크롤이 유지되도록 (이번 실행 동안만)
const VIEW_KEY = 'stone-price-table:view';
interface ViewState { query: string; filters: Filters; panelOpen: boolean; openId: string | null; scrollY: number }
function loadView(): ViewState | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(VIEW_KEY) ?? 'null');
    return v && typeof v.query === 'string' && v.filters ? { ...v, filters: { ...EMPTY_FILTERS, ...v.filters } } : null;
  } catch {
    return null;
  }
}
/** 계산기(calc.html)에 담아 둔 항목 수 */
function calcItemCount(): number {
  try {
    const st = JSON.parse(localStorage.getItem('stone-calc:state') ?? 'null');
    return Array.isArray(st?.items) ? st.items.length : 0;
  } catch {
    return 0;
  }
}
function loadSort(): { group: GroupSort; item: ItemSort } {
  try {
    const v = JSON.parse(localStorage.getItem(SORT_KEY) ?? 'null');
    if (v && GROUP_SORTS.some((s) => s.value === v.group) && ITEM_SORTS.some((s) => s.value === v.item)) return v;
  } catch {
    /* 무시 */
  }
  return { group: 'count', item: 'date' };
}

function uniq(base: string[], extra: string[]): string[] {
  const out = [...base];
  for (const e of extra) if (e && !out.includes(e)) out.push(e);
  return out;
}

export default function App() {
  const records = useLiveQuery(() => db.records.toArray(), []);
  const all = useMemo(() => records ?? [], [records]);

  const [view0] = useState(loadView);
  const [query, setQuery] = useState(view0?.query ?? '');
  const deferredQuery = useDeferredValue(query);
  const [filters, setFilters] = useState<Filters>(view0?.filters ?? EMPTY_FILTERS);
  const [panelOpen, setPanelOpen] = useState(view0?.panelOpen ?? false);
  const [openId, setOpenId] = useState<string | null>(view0?.openId ?? null);
  const [calcCount, setCalcCount] = useState(calcItemCount);

  // 화면 상태 저장 (계산기로 갔다 와도 그대로)
  const viewRef = useRef({ query, filters, panelOpen, openId });
  viewRef.current = { query, filters, panelOpen, openId };
  useEffect(() => {
    const saveView = () => {
      try {
        sessionStorage.setItem(VIEW_KEY, JSON.stringify({ ...viewRef.current, scrollY: window.scrollY }));
      } catch {
        /* 무시 */
      }
    };
    const onShow = () => setCalcCount(calcItemCount());
    window.addEventListener('pagehide', saveView);
    window.addEventListener('pageshow', onShow);
    document.addEventListener('visibilitychange', onShow);
    return () => {
      window.removeEventListener('pagehide', saveView);
      window.removeEventListener('pageshow', onShow);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, []);
  const [form, setForm] = useState<FormState>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // 석재 사진첩: 석재 묶음별 사진 장수 (사진 자체는 안 읽고 색인만)
  const [photoFor, setPhotoFor] = useState<{ key: string; title: string } | null>(null);
  const photoKeys = useLiveQuery(() => db.photos.orderBy('stoneKey').keys(), []);
  const photoCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const k of (photoKeys ?? []) as string[]) m.set(k, (m.get(k) ?? 0) + 1);
    return m;
  }, [photoKeys]);
  const [buying, setBuying] = useState<StonePriceRecord | null>(null);
  const [toastMsg, setToastMsg] = useState('');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [sort, setSort] = useState(loadSort);
  const [lastBackup, setLastBackupState] = useState(getLastBackup);
  const [backupDismissed, setBackupDismissed] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(SORT_KEY, JSON.stringify(sort));
    } catch {
      /* 무시 */
    }
  }, [sort]);
  useEffect(() => {
    const on = () => setLastBackupState(getLastBackup());
    window.addEventListener('stone-backup', on);
    return () => window.removeEventListener('stone-backup', on);
  }, []);
  const toastTimer = useRef<number>();

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(''), 2200);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const setF = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters((p) => ({ ...p, [k]: p[k] === v ? '' : v }));

  // 필터 선택지: 기본값 + 실제 데이터에 있는 사용자 입력값
  // 범위 두께(40-50T 등)는 드롭다운에 넣지 않음
  const thicknessOpts = useMemo(() => uniq(FILTER_THICKNESSES, all.map((r) => r.thickness).filter((t) => !t.includes('-'))), [all]);
  const finishOpts = useMemo(() => uniq(allFinishes(), all.flatMap((r) => splitFinish(r.finish))), [all]);
  const workOpts = useMemo(() => [...uniq(WORK_LOCATIONS, all.map((r) => r.workLocation.trim())), UNASSIGNED], [all]);
  const widthOpts = useMemo(() => uniq(WIDTHS, all.flatMap((r) => W6(r).split('/'))), [all]);
  const typeOpts = useMemo(() => uniq(STONE_TYPES, all.map((r) => r.stoneType.trim())), [all]);
  // 거래처: 수입 / 국내 두 줄. 기본 목록 + 데이터에만 있는 거래처(국내 줄 끝)
  const vendorRows = useMemo(() => {
    const extra = [...new Set(all.map((r) => r.vendor.trim()).filter(Boolean))].filter((v) => !VENDORS.includes(v));
    return {
      imp: [...IMPORT_VENDORS, ...extra.filter(isImportVendor)],
      dom: [...DOMESTIC_VENDORS, ...extra.filter((v) => !isImportVendor(v))],
    };
  }, [all]);

  // 단가 흐름: 같은 조건 기록을 묶고, 목록에는 최신 기록만
  const series = useMemo(() => buildSeries(all), [all]);
  const latestAll = useMemo(() => [...series.values()].map((h) => h[0]), [series]);
  // 그래프용 흐름: 카드 조건 + 규격(W). 그래프는 카드 대표 규격만
  const flows = useMemo(() => buildFlows(all), [all]);

  // 규격 필터는 카드 안 규격 탭 중 하나라도 맞으면 (대표가 600W여도 500각 탭이 있으면 보여 줌)
  // 수입/국내 탭을 뺀 나머지 조건으로 거른 카드 (탭 건수 표시용)
  const filteredAllSides = useMemo(
    () =>
      latestAll.filter(
        (r) =>
          matchesFilters(r, { ...filters, width: '', side: '' }) &&
          (!filters.width || (series.get(r.id) ?? [r]).some((x) => matchesFilters(x, { ...EMPTY_FILTERS, width: filters.width }))) &&
          (series.get(r.id) ?? [r]).some((x) => matchesSearch(x, deferredQuery)), // 카드 안 종류·규격 탭 중 하나라도 맞으면
      ),
    [latestAll, series, filters, deferredQuery],
  );
  const sideCount = useMemo(() => {
    const imp = filteredAllSides.filter((r) => isImportVendor(r.vendor)).length;
    return { '': filteredAllSides.length, 수입: imp, 국내: filteredAllSides.length - imp } as Record<string, number>;
  }, [filteredAllSides]);
  // 수입 | 국내 두 탭 (전체 없음, 기본 수입). 목록을 오른쪽으로 밀면 수입, 왼쪽으로 밀면 국내
  const side = filters.side === '국내' ? '국내' : '수입';
  const otherSide = side === '수입' ? '국내' : '수입';
  const filtered = useMemo(() => filteredAllSides.filter((r) => (isImportVendor(r.vendor) ? '수입' : '국내') === side), [filteredAllSides, side]);
  const SIDES = ['수입', '국내'];
  const setSide = (v: string) => {
    setFilters((p) => ({ ...p, side: v }));
    setOpenId(null);
  };
  const swipe = useRef<{ x: number; y: number; ok: boolean } | null>(null);
  const onTouchStart = (e: RTouchEvent) => {
    const t = e.touches[0];
    const el = e.target as HTMLElement;
    // 화면 끝(뒤로가기 제스처), 카드 탭·입력칸 위에서는 밀기 안 함
    const ok = t.clientX > 28 && t.clientX < window.innerWidth - 28 && !el.closest('.wtabs, input, textarea, select, .spark');
    swipe.current = { x: t.clientX, y: t.clientY, ok };
  };
  const onTouchEnd = (e: RTouchEvent) => {
    const s0 = swipe.current;
    swipe.current = null;
    if (!s0?.ok) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - s0.x, dy = t.clientY - s0.y;
    if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.5) return;
    const i = SIDES.indexOf(side);
    const next = dx > 0 ? Math.max(0, i - 1) : Math.min(SIDES.length - 1, i + 1);
    if (next !== i) {
      setSide(SIDES[next]);
      window.scrollTo({ top: Math.min(window.scrollY, (document.querySelector('.side-tabs') as HTMLElement | null)?.offsetTop ?? 0) });
    }
  };
  const groups = useMemo(() => groupRecords(filtered, sort.item === 'price' ? 'price' : 'count', sort.item), [filtered, sort]);
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current || records === undefined) return;
    scrolled.current = true;
    if (view0?.scrollY) requestAnimationFrame(() => window.scrollTo(0, view0.scrollY));
  }, [records, view0]);
  const showBackupNag = !backupDismissed && needsBackup(all, lastBackup);

  const panelCount = [filters.workLocation, filters.vendor, filters.stoneType, filters.width, filters.product].filter(Boolean).length;
  // 수입/국내 탭은 필터 개수에 넣지 않고, 초기화해도 그대로
  const activeCount = Object.values({ ...filters, side: '' }).filter(Boolean).length + (query.trim() ? 1 : 0);
  const resetAll = () => {
    setFilters({ ...EMPTY_FILTERS, side: filters.side });
    setQuery('');
  };

  async function del(r: StonePriceRecord) {
    const name = [r.stoneNumber, r.stoneName].filter(Boolean).join(' ');
    const others = all.filter((x) => x.id !== r.id && cardKey(x) === cardKey(r)).length;
    const msg = `${name} · ${r.vendor}\n${r.date} 단가 기록을 삭제할까요?` + (others ? `\n(같은 조건의 다른 단가 ${others}건은 남습니다)` : '');
    if (!(await confirmDialog(msg, { okText: '삭제', danger: true }))) return;
    await db.records.delete(r.id);
    setOpenId(null);
    toast('삭제했습니다');
  }

  return (
    <div className="app">
      <nav className="mode-toggle" aria-label="화면 전환">
        <div className="seg" role="tablist">
          <a href="./index.html" role="tab" aria-selected="true" className="on" onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
            단가표
          </a>
          <a href="./calc.html" role="tab" aria-selected="false">
            원가계산{calcCount > 0 && <span className="cnt">{calcCount}</span>}
          </a>
        </div>
      </nav>
      <header className="top">
        <h1>
          <span className="logo" aria-hidden="true">🪨</span>석재 단가표
        </h1>
        <div className="top-actions">
          <button type="button" className="icon-btn" aria-label="데이터 관리 (백업·내보내기)" onClick={() => setSettingsOpen(true)}>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path fill="currentColor" d="M12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Zm7.43-2.53a7.8 7.8 0 0 0 0-1.94l2.11-1.65a.5.5 0 0 0 .12-.64l-2-3.46a.5.5 0 0 0-.61-.22l-2.49 1a7.3 7.3 0 0 0-1.68-.98l-.38-2.65A.5.5 0 0 0 14 2h-4a.5.5 0 0 0-.49.42l-.38 2.65c-.6.25-1.17.58-1.68.98l-2.49-1a.5.5 0 0 0-.61.22l-2 3.46a.5.5 0 0 0 .12.64l2.11 1.65a7.8 7.8 0 0 0 0 1.94l-2.11 1.65a.5.5 0 0 0-.12.64l2 3.46c.13.22.39.31.61.22l2.49-1c.51.4 1.08.73 1.68.98l.38 2.65c.04.24.25.42.49.42h4c.24 0 .45-.18.49-.42l.38-2.65c.6-.25 1.17-.58 1.68-.98l2.49 1c.22.09.48 0 .61-.22l2-3.46a.5.5 0 0 0-.12-.64l-2.11-1.65Z" />
            </svg>
          </button>
          <button type="button" className="btn-primary sm" onClick={() => setForm({ mode: 'new', record: null })}>
            + 단가 추가
          </button>
        </div>
      </header>

      <section className="controls">
        <div className="color-row">
          <span className="mini-label">컬러</span>
          <button type="button" className={'chip sm' + (!filters.color ? ' on solid' : '')} onClick={() => setFilters((p) => ({ ...p, color: '' }))}>
            전체
          </button>
          {allColors().map((c) => (
            <button
              key={c.value}
              type="button"
              className={'swatch' + (filters.color === c.value ? ' on' : '')}
              style={{ background: c.hex }}
              aria-label={c.label}
              title={c.label}
              aria-pressed={filters.color === c.value}
              onClick={() => {
                // 컬러를 고르면 단가 낮은 순으로 보여 줌
                if (filters.color !== c.value) setSort((s) => ({ ...s, item: 'price' }));
                setF('color', c.value);
              }}
            />
          ))}
        </div>

        <button type="button" className="paste-entry" onClick={() => setPasteOpen(true)}>
          💬 카톡·위챗 대화 붙여넣어 단가 추가
        </button>

        <div className="search-row">
          <label className="search">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="석번(602), 석종이름(포천석)" aria-label="검색" enterKeyHint="search" />
            {query && (
              <button type="button" className="clear" aria-label="검색어 지우기" onClick={() => setQuery('')}>
                ×
              </button>
            )}
          </label>
          <button type="button" className={'filter-btn' + (panelOpen ? ' on' : '')} aria-expanded={panelOpen} onClick={() => setPanelOpen((v) => !v)}>
            필터{panelCount > 0 && <span className="badge">{panelCount}</span>} <span aria-hidden="true">▾</span>
          </button>
        </div>

        <div className="three selects">
          <div>
            <label className="mini-label" htmlFor="sel-th">두께</label>
            <select id="sel-th" className={'select' + (filters.thickness ? ' active' : '')} value={filters.thickness} onChange={(e) => setFilters((p) => ({ ...p, thickness: e.target.value }))}>
              <option value="">전체 두께</option>
              {thicknessOpts.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mini-label" htmlFor="sel-fi">마감</label>
            <select id="sel-fi" className={'select' + (filters.finish ? ' active' : '')} value={filters.finish} onChange={(e) => setFilters((p) => ({ ...p, finish: e.target.value }))}>
              <option value="">전체 마감</option>
              {finishOpts.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mini-label" htmlFor="sel-sort">정렬</label>
            <select id="sel-sort" className={'select' + (sort.item !== 'date' ? ' active' : '')} value={sort.item} onChange={(e) => setSort((s) => ({ ...s, item: e.target.value as ItemSort }))}>
              {ITEM_SORTS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
        </div>

        {all.length > 0 && (
          <div className="side-tabs" role="tablist" aria-label="수입 / 국내 거래처">
            {SIDES.map((v) => (
              <button key={v} type="button" role="tab" aria-selected={side === v} className={'side-tab' + (side === v ? ' on' : '')} onClick={() => setSide(v)}>
                {v} <span>{sideCount[v]}</span>
              </button>
            ))}
          </div>
        )}

        {panelOpen && (
          <div className="panel">
            <FilterRow label="제품" options={['완제', '반제']} value={filters.product} onPick={(v) => setF('product', v)} onAll={() => setFilters((p) => ({ ...p, product: '' }))} />
            <FilterRow label="규격" options={widthOpts} value={filters.width} onPick={(v) => setF('width', v)} onAll={() => setFilters((p) => ({ ...p, width: '' }))} />
            <FilterRow label="작업지" options={workOpts} value={filters.workLocation} onPick={(v) => setF('workLocation', v)} onAll={() => setFilters((p) => ({ ...p, workLocation: '' }))} />
            <FilterRow label="수입" options={vendorRows.imp} value={filters.vendor} onPick={(v) => { setF('vendor', v); setFilters((p) => ({ ...p, side: '수입' })); }} dot={vendorColor} onAll={() => setFilters((p) => ({ ...p, vendor: '' }))} />
            <FilterRow label="국내" options={vendorRows.dom} value={filters.vendor} onPick={(v) => { setF('vendor', v); setFilters((p) => ({ ...p, side: '국내' })); }} dot={vendorColor} />
            <FilterRow label="구분" options={typeOpts} value={filters.stoneType} onPick={(v) => setF('stoneType', v)} onAll={() => setFilters((p) => ({ ...p, stoneType: '' }))} />
          </div>
        )}

        {activeCount > 0 && all.length > 0 && (
          <div className="result-bar">
            <span>
              {side} 결과 <b>{filtered.length}</b>건 / {side} 전체 {latestAll.filter((r) => (isImportVendor(r.vendor) ? '수입' : '국내') === side).length}건
            </span>
            <button type="button" className="link" onClick={resetAll}>
              필터 초기화
            </button>
          </div>
        )}
        {showBackupNag && (
          <div className="nag" role="status">
            <div className="nag-text">
              {lastBackup ? (
                <>마지막 백업 <b>{daysSince(lastBackup.at)}일 전</b>. 그 뒤로 바뀐 기록이 있어요.</>
              ) : (
                <>아직 <b>백업하지 않았습니다</b>. 폰을 바꾸거나 사파리 데이터를 지우면 기록이 사라질 수 있어요.</>
              )}
            </div>
            <div className="nag-actions">
              <button type="button" className="btn-primary sm" onClick={() => setSettingsOpen(true)}>
                백업하기
              </button>
              <button type="button" className="btn-ghost sm" onClick={() => setBackupDismissed(true)}>
                나중에
              </button>
            </div>
          </div>
        )}

      </section>

      <main className="list" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {records === undefined ? (
          <div className="empty">불러오는 중…</div>
        ) : all.length === 0 ? (
          <div className="empty">
            <div className="empty-icon" aria-hidden="true">🪨</div>
            <div className="empty-title">아직 등록된 단가가 없습니다</div>
            <div className="empty-text">「+ 단가 추가」로 첫 단가를 기록하거나, 백업 파일을 가져오세요.</div>
            <div className="empty-actions">
              <button type="button" className="btn-primary" onClick={() => setForm({ mode: 'new', record: null })}>
                + 단가 추가
              </button>
              <button type="button" className="btn-outline" onClick={() => setSettingsOpen(true)}>
                백업 가져오기 · 기본 데이터
              </button>
            </div>
          </div>
        ) : groups.length === 0 ? (
          <div className="empty">
            <div className="empty-icon" aria-hidden="true">🔍</div>
            <div className="empty-title">{side} 거래처에는 조건에 맞는 단가가 없습니다</div>
            <div className="empty-text">{sideCount[otherSide] > 0 ? `${otherSide} 거래처에 ${sideCount[otherSide]}건 있어요.` : '검색어나 필터를 바꿔 보세요.'}</div>
            <div className="empty-actions">
              {sideCount[otherSide] > 0 && (
                <button type="button" className="btn-primary" onClick={() => setSide(otherSide)}>
                  {otherSide} 단가 보기
                </button>
              )}
              <button type="button" className={sideCount[otherSide] > 0 ? 'btn-outline' : 'btn-primary'} onClick={resetAll}>
                필터 초기화
              </button>
            </div>
          </div>
        ) : (
          groups.map((g) => {
            // 대표 단가뿐 아니라 카드 안 규격·항로 탭의 최신 단가끼리도 비교
            const low = lowestIds(g.records.flatMap((r) => latestPerFlow(series.get(r.id) ?? [r])));
            return (
              <section key={g.key} className="group">
                <div className="group-head">
                  <h2 className={g.title.length > 14 ? 'long' : undefined}>
                    {(() => {
                      const hex = colorHex(g.records.find((x) => x.color)?.color ?? '');
                      return hex ? <span className="stone-dot" style={{ background: hex }} title="석재 컬러" /> : null;
                    })()}
                    {(() => {
                      // 괄호 안 별칭은 작게: 「앙골라블랙 (G블랙 익스트림)」 → 한 줄
                      const m = g.title.match(/^(.*?)\s*(\(.*\))$/);
                      return m ? (
                        <>
                          {m[1]} <small className="alias">{m[2]}</small>
                        </>
                      ) : (
                        g.title
                      );
                    })()}
                  </h2>
                  <button type="button" className={'ph-btn' + (photoCount.get(g.key) ? ' has' : '')} aria-label={`${g.title} 사진`} onClick={() => setPhotoFor({ key: g.key, title: g.title })}>
                    📷{photoCount.get(g.key) ? ` ${photoCount.get(g.key)}` : ''}
                  </button>
                </div>
                {g.records.map((r) => (
                  <RecordCard
                    key={r.id + '|' + filters.width + '|' + deferredQuery}
                    r={r}
                    prefW={filters.width}
                    prefG={deferredQuery.trim() ? gradeOf((series.get(r.id) ?? [r]).find((x) => matchesSearch(x, deferredQuery)) ?? r) : undefined}
                    card={series.get(r.id) ?? [r]}
                    flowOf={(rec) => flows.get(flowKey(rec)) ?? [rec]}
                    lowest={low}
                    // 규격 탭으로 다른 W 기록을 업데이트한 뒤에도 이 카드가 펼쳐진 채로
                    open={!!openId && (series.get(r.id) ?? [r]).some((x) => x.id === openId)}
                    onToggle={() => setOpenId((cur) => (cur && (series.get(r.id) ?? [r]).some((x) => x.id === cur) ? null : r.id))}
                    onUpdate={(rec) => setForm({ mode: 'update', record: rec })}
                    onEdit={(rec) => setForm({ mode: 'edit', record: rec })}
                    onCopy={(rec) => setForm({ mode: 'copy', record: rec })}
                    onDelete={(rec) => del(rec)}
                    onBuy={(rec) => {
                      if (!canBuy(rec)) {
                        alertDialog('구매원가 계산기는 달러(USD) 헤베당·미터당·개당 단가만 계산합니다.\n원화·파렛트 단가는 넘길 수 없어요.', { title: '계산기로 넘길 수 없는 단가' });
                      } else if (rec.extraPrices?.length) setBuying(rec);
                      else window.location.href = buyUrl(rec, rec.price);
                    }}
                  />
                ))}
              </section>
            );
          })
        )}
      </main>

      {form && (
        <RecordForm
          key={(form.record?.id ?? 'new') + form.mode}
          initial={form.record}
          mode={form.mode}
          allRecords={all}
          onClose={() => setForm(null)}
          onSaved={(msg, id) => {
            // 단가 업데이트·수정 후에도 그 카드를 펼친 채로 (최신 기록 id로)
            if (form.mode === 'update') setOpenId(id);
            setForm(null);
            toast(msg);
          }}
        />
      )}
      {pasteOpen && (
        <PasteAssistant
          records={all}
          onClose={() => setPasteOpen(false)}
          onSaved={(msg) => {
            setPasteOpen(false);
            toast(msg);
          }}
        />
      )}
      {photoFor && <PhotoSheet stoneKey={photoFor.key} title={photoFor.title} grades={[...new Set(all.filter((r) => groupKey(r) === photoFor.key).map(gradeOf).filter(Boolean))].sort()} onClose={() => setPhotoFor(null)} toast={toast} />}
      {settingsOpen && <Settings records={all} onClose={() => setSettingsOpen(false)} toast={toast} />}
      {buying && <PricePickSheet key={buying.id} r={buying} onClose={() => setBuying(null)} />}
      <DialogHost />
      <ClearButton />
      <div className={'toast' + (toastMsg ? ' show' : '')} role="status" aria-live="polite">
        {toastMsg}
      </div>
    </div>
  );
}

function FilterRow({ label, options, value, onPick, onAll, emptyText, dot }: { label: string; options: string[]; value: string; onPick: (v: string) => void; onAll?: () => void; emptyText?: string; dot?: (o: string) => string }) {
  return (
    <div className="frow">
      <span className="mini-label">{label}</span>
      <div className="chips scroll">
        {onAll && (
          <button type="button" className={'chip sm' + (!value ? ' on solid' : '')} onClick={onAll}>
            전체
          </button>
        )}
        {options.length === 0 && emptyText && <span className="muted sm">{emptyText}</span>}
        {options.map((o) => (
          <button key={o} type="button" className={'chip sm' + (value === o ? ' on solid' : '')} aria-pressed={value === o} onClick={() => onPick(o)}>
            {dot && <span className="vdot" style={{ background: dot(o) }} />}
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}
