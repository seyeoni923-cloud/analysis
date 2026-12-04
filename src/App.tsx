import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { EMPTY_FILTERS, type Filters, type StonePriceRecord } from './types';
import { COLORS, FILTER_THICKNESSES, FINISHES, STONE_TYPES, UNASSIGNED, WORK_LOCATIONS } from './options';
import { GROUP_SORTS, ITEM_SORTS, daysSince, getLastBackup, groupRecords, lowestIds, matchesFilters, matchesSearch, needsBackup, splitFinish, type GroupSort, type ItemSort } from './utils';
import RecordCard from './components/RecordCard';
import RecordForm from './components/RecordForm';
import Settings from './components/Settings';
import PricePickSheet, { buyUrl, canBuy } from './components/BuySheet';
import { DialogHost, alertDialog, confirmDialog } from './components/Dialog';

type FormState = { mode: 'new' | 'edit' | 'copy'; record: StonePriceRecord | null } | null;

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
  const [buying, setBuying] = useState<StonePriceRecord | null>(null);
  const [toastMsg, setToastMsg] = useState('');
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
  const thicknessOpts = useMemo(() => uniq(FILTER_THICKNESSES, all.map((r) => r.thickness)), [all]);
  const finishOpts = useMemo(() => uniq(FINISHES, all.flatMap((r) => splitFinish(r.finish))), [all]);
  const workOpts = useMemo(() => [...uniq(WORK_LOCATIONS, all.map((r) => r.workLocation.trim())), UNASSIGNED], [all]);
  const typeOpts = useMemo(() => uniq(STONE_TYPES, all.map((r) => r.stoneType.trim())), [all]);
  const vendorOpts = useMemo(() => {
    const cnt = new Map<string, number>();
    all.forEach((r) => r.vendor.trim() && cnt.set(r.vendor.trim(), (cnt.get(r.vendor.trim()) ?? 0) + 1));
    return [...cnt.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v);
  }, [all]);

  const filtered = useMemo(() => all.filter((r) => matchesFilters(r, filters) && matchesSearch(r, deferredQuery)), [all, filters, deferredQuery]);
  const groups = useMemo(() => groupRecords(filtered, sort.group, sort.item), [filtered, sort]);
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current || records === undefined) return;
    scrolled.current = true;
    if (view0?.scrollY) requestAnimationFrame(() => window.scrollTo(0, view0.scrollY));
  }, [records, view0]);
  const showBackupNag = !backupDismissed && needsBackup(all, lastBackup);

  const panelCount = [filters.workLocation, filters.vendor, filters.stoneType].filter(Boolean).length;
  const activeCount = Object.values(filters).filter(Boolean).length + (query.trim() ? 1 : 0);
  const resetAll = () => {
    setFilters(EMPTY_FILTERS);
    setQuery('');
  };

  async function del(r: StonePriceRecord) {
    const name = [r.stoneNumber, r.stoneName].filter(Boolean).join(' ');
    if (!(await confirmDialog(`${name} · ${r.vendor} 기록을 삭제할까요?`, { okText: '삭제', danger: true }))) return;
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
          {COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              className={'swatch' + (filters.color === c.value ? ' on' : '')}
              style={{ background: c.hex }}
              aria-label={c.label}
              title={c.label}
              aria-pressed={filters.color === c.value}
              onClick={() => setF('color', c.value)}
            />
          ))}
        </div>

        <div className="search-row">
          <label className="search">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="석번(602), 석종이름(포천석), 거래처, 작업" aria-label="검색" enterKeyHint="search" />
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

        <div className="two selects">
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
        </div>

        {panelOpen && (
          <div className="panel">
            <FilterRow label="작업지" options={workOpts} value={filters.workLocation} onPick={(v) => setF('workLocation', v)} onAll={() => setFilters((p) => ({ ...p, workLocation: '' }))} />
            <FilterRow label="거래처" options={vendorOpts} value={filters.vendor} onPick={(v) => setF('vendor', v)} onAll={() => setFilters((p) => ({ ...p, vendor: '' }))} emptyText="등록된 거래처 없음" />
            <FilterRow label="구분" options={typeOpts} value={filters.stoneType} onPick={(v) => setF('stoneType', v)} onAll={() => setFilters((p) => ({ ...p, stoneType: '' }))} />
          </div>
        )}

        {activeCount > 0 && all.length > 0 && (
          <div className="result-bar">
            <span>
              결과 <b>{filtered.length}</b>건 / 전체 {all.length}건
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

        {groups.length > 0 && (
          <div className="sort-row">
            <span className="mini-label">정렬</span>
            <select className="select sm" aria-label="석재 묶음 정렬" value={sort.group} onChange={(e) => setSort((s) => ({ ...s, group: e.target.value as GroupSort }))}>
              {GROUP_SORTS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
            <select className="select sm" aria-label="묶음 안 정렬" value={sort.item} onChange={(e) => setSort((s) => ({ ...s, item: e.target.value as ItemSort }))}>
              {ITEM_SORTS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
        )}
      </section>

      <main className="list">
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
            <div className="empty-title">조건에 맞는 단가가 없습니다</div>
            <div className="empty-text">검색어나 필터를 바꿔 보세요.</div>
            <div className="empty-actions">
              <button type="button" className="btn-primary" onClick={resetAll}>
                필터 초기화
              </button>
            </div>
          </div>
        ) : (
          groups.map((g) => {
            const low = lowestIds(g.records);
            return (
              <section key={g.key} className="group">
                <div className="group-head">
                  <h2>{g.title}</h2>
                  <span>
                    {g.records.length}건 · 거래처 {g.vendorCount}곳
                  </span>
                </div>
                {g.records.map((r) => (
                  <RecordCard
                    key={r.id}
                    r={r}
                    lowest={low.has(r.id)}
                    open={openId === r.id}
                    onToggle={() => setOpenId((cur) => (cur === r.id ? null : r.id))}
                    onEdit={() => setForm({ mode: 'edit', record: r })}
                    onCopy={() => setForm({ mode: 'copy', record: r })}
                    onDelete={() => del(r)}
                    onBuy={() => {
                      if (!canBuy(r)) {
                        alertDialog('구매원가 계산기는 달러(USD) 헤베당·미터당·개당 단가만 계산합니다.\n원화·파렛트 단가는 넘길 수 없어요.', { title: '계산기로 넘길 수 없는 단가' });
                      } else if (r.extraPrices?.length) setBuying(r);
                      else window.location.href = buyUrl(r, r.price);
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
          onSaved={(msg) => {
            setForm(null);
            toast(msg);
          }}
        />
      )}
      {settingsOpen && <Settings records={all} onClose={() => setSettingsOpen(false)} toast={toast} />}
      {buying && <PricePickSheet key={buying.id} r={buying} onClose={() => setBuying(null)} />}
      <DialogHost />
      <div className={'toast' + (toastMsg ? ' show' : '')} role="status" aria-live="polite">
        {toastMsg}
      </div>
    </div>
  );
}

function FilterRow({ label, options, value, onPick, onAll, emptyText }: { label: string; options: string[]; value: string; onPick: (v: string) => void; onAll: () => void; emptyText?: string }) {
  return (
    <div className="frow">
      <span className="mini-label">{label}</span>
      <div className="chips scroll">
        <button type="button" className={'chip sm' + (!value ? ' on solid' : '')} onClick={onAll}>
          전체
        </button>
        {options.length === 0 && emptyText && <span className="muted sm">{emptyText}</span>}
        {options.map((o) => (
          <button key={o} type="button" className={'chip sm' + (value === o ? ' on solid' : '')} aria-pressed={value === o} onClick={() => onPick(o)}>
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}
