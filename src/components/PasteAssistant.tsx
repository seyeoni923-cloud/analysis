// 카톡·위챗 대화 붙여넣기 → 품목별 단가 초안 → 빠진 정보는 대화로 채움 → 체크한 품목만 저장
// 인터넷·AI 없이 휴대폰 안에서 규칙으로만 처리 (src/paste.ts)
import { useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../db';
import type { StonePriceRecord } from '../types';
import { CURRENCIES, DOMESTIC_VENDORS, IMPORT_VENDORS, PRICE_UNITS, ROUTES, THICKNESSES, VENDORS, WIDTHS, WORK_LOCATIONS, addCustomFinish, allFinishes, isImportVendor } from '../options';
import ChipField from './ChipField';
import { NS, formatPrice, isDuplicate, normalizeThickness, normalizeWidth, routeOf, todayISO, unitCaption, uuid, priceTiers , sameKindWidths } from '../utils';
import { confirmSameStone } from '../sameStone';
import { PASTE_EXAMPLE, applyReply, fillFromExisting, newDraft, nextQuestion, parsePaste, rowProblem, type Draft, type PasteRow } from '../paste';
import { alertDialog, confirmDialog } from './Dialog';

const KEY = 'stone-price-table:pasteDraft';

interface Msg {
  who: 'app' | 'me';
  text: string;
}
interface Saved {
  raw: string;
  draft: Draft | null;
  log: Msg[];
  last: string;
}

function load(): Saved | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

const shortDate = (iso: string) => iso.slice(5).replace('-', '/');

export default function PasteAssistant({ records, onClose, onSaved }: { records: StonePriceRecord[]; onClose: () => void; onSaved: (msg: string) => void }) {
  const init = useMemo(load, []);
  const [raw, setRaw] = useState(init?.raw ?? '');
  const [draft, setDraft] = useState<Draft | null>(init?.draft ?? null);
  const [log, setLog] = useState<Msg[]>(init?.log ?? []);
  const [last, setLast] = useState(init?.last ?? '');
  const [input, setInput] = useState('');
  const [openKeys, setOpenKeys] = useState<string[]>(() => (init?.draft ? init.draft.rows.filter((r) => r.on && hasGap(r)).map((r) => r.key) : []));
  const [vendorOpen, setVendorOpen] = useState(false);
  /** 고른 값을 같은 칸이 빈 다른 품목에도 넣을지 */
  const [suggest, setSuggest] = useState<{ from: string; field: Fillable; value: string; keys: string[] } | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [saving, setSaving] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const vendorNames = useMemo(() => [...new Set([...VENDORS, ...records.map((r) => r.vendor.trim()).filter(Boolean)])], [records]);
  const finishes = useMemo(() => allFinishes(), []);
  const q = draft ? nextQuestion(draft, vendorNames, finishes) : null;
  const vendorGroups = useMemo(() => {
    const extra = vendorNames.filter((v) => !VENDORS.includes(v));
    return [
      { label: '수입', options: [...IMPORT_VENDORS, ...extra.filter(isImportVendor)] },
      { label: '국내', options: [...DOMESTIC_VENDORS, ...extra.filter((v) => !isImportVendor(v))] },
    ];
  }, [vendorNames]);
  const routeOptions = useMemo(() => [...new Set([...ROUTES, ...records.map((r) => (r.route ?? '').trim()).filter(Boolean)])], [records]);
  // 석재 고르기 칩: 이 거래처 기록의 석재 먼저, 최근 순
  const stones = useMemo(() => {
    const vendor = draft?.vendor ?? '';
    const sorted = [...records].sort((a, b) => Number(b.vendor === vendor) - Number(a.vendor === vendor) || b.date.localeCompare(a.date));
    const seen = new Set<string>();
    const out: { stoneNumber: string; stoneName: string }[] = [];
    for (const r of sorted) {
      const k = r.stoneNumber.trim() + '|' + NS(r.stoneName);
      if (k === '|' || seen.has(k)) continue;
      seen.add(k);
      out.push({ stoneNumber: r.stoneNumber.trim(), stoneName: r.stoneName.trim() });
      if (out.length >= 16) break;
    }
    return out;
  }, [records, draft?.vendor]);

  function pick(key: string, field: Fillable, value: string) {
    if (!draft) return;
    patch(key, { [field]: value } as Partial<PasteRow>);
    const others = draft.rows.filter((r) => r.key !== key && r.on && !r[field]).map((r) => r.key);
    setSuggest(value && others.length ? { from: key, field, value, keys: others } : null);
  }
  function applySuggest() {
    if (!suggest || !draft) return;
    setDraft({ ...draft, rows: draft.rows.map((r) => (suggest.keys.includes(r.key) ? { ...r, [suggest.field]: suggest.value, changed: [suggest.field] } : r)) });
    setSuggest(null);
  }
  const toggleOpen = (key: string) => setOpenKeys((ks) => (ks.includes(key) ? ks.filter((k) => k !== key) : [...ks, key]));

  useEffect(() => {
    if (!draft && !raw) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify({ raw, draft, log, last } satisfies Saved));
  }, [raw, draft, log, last]);

  function organize() {
    const res = parsePaste(raw, records);
    if (!res.rows.length) {
      void alertDialog('단가(예: $13.5, 13.5불, 45,000원)를 찾지 못했어요.\n거래처가 보낸 단가 문장이 들어 있는지 확인해 주세요.', { title: '단가를 못 찾았어요' });
      return;
    }
    const d = newDraft(res);
    const lines = [`단가 ${d.rows.length}건을 찾았어요.${d.vendor ? ` 거래처는 ${d.vendor}로 봤어요.` : ''}`];
    lines.push(d.dateGuessed ? `날짜가 없어 오늘(${shortDate(d.date)})로 뒀어요. 다르면 「어제」 「12월 3일」처럼 말해 주세요.` : `견적 날짜 ${shortDate(d.date)}`);
    d.rows.forEach((r, i) => {
      if (r.filled.length) lines.push(`· ${i + 1}번 ${r.filled.join('·')}은 지난 기록에서 가져왔어요`);
      for (const n of r.note) lines.push(`· ${i + 1}번 ${n}`);
    });
    setDraft(d);
    setLast(lines.join('\n'));
    setLog([{ who: 'app', text: lines.join('\n') }]);
    // 빈 칸이 있는 품목은 고르는 칸을 펼쳐 둠
    setOpenKeys(d.rows.filter((r) => hasGap(r)).map((r) => r.key));
    setSuggest(null);
    bodyRef.current?.scrollTo({ top: 0 });
  }

  function send(text: string) {
    const t = text.trim();
    if (!t || !draft) return;
    const out = applyReply(t, draft, q, records, vendorNames);
    const qText = q ? q.text : '';
    setDraft(out.draft);
    setLast(out.reply);
    setLog((l) => [...l, ...(qText ? [{ who: 'app' as const, text: qText }] : []), { who: 'me', text: t }, { who: 'app', text: out.reply }]);
    setInput('');
    // 바뀐 첫 품목이 보이게
    const first = out.draft.rows.find((r) => r.changed.length);
    if (first) window.setTimeout(() => document.getElementById('pa-' + first.key)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  }

  function patch(key: string, p: Partial<PasteRow>) {
    // 작업지를 하문으로 바꾸면 경로도 하문-인천
    const q = p.workLocation === '하문' ? { ...p, route: '하문-인천' } : p;
    setDraft((d) => (d ? { ...d, rows: d.rows.map((r) => (r.key === key ? { ...r, ...q, changed: Object.keys(q) } : r)) } : d));
  }

  async function restart() {
    if (draft && !(await confirmDialog('정리한 내용을 지우고 처음부터 붙여넣을까요?', { title: '처음부터', okText: '지우기' }))) return;
    setDraft(null);
    setLog([]);
    setLast('');
    setRaw('');
    setOpenKeys([]);
    setSuggest(null);
  }

  async function save() {
    if (!draft) return;
    const sel = draft.rows.filter((r) => r.on);
    if (!sel.length) {
      await alertDialog('저장할 품목을 체크해 주세요.', { title: '선택한 품목 없음' });
      return;
    }
    const bad = sel.filter((r) => rowProblem(draft, r));
    const good = sel.filter((r) => !rowProblem(draft, r));
    if (!good.length) {
      await alertDialog(`선택한 품목에 ${rowProblem(draft, bad[0])}이에요. 대화로 알려주거나 「고치기」로 채워 주세요.`, { title: '저장할 수 없어요' });
      return;
    }
    if (bad.length && !(await confirmDialog(`${bad.map((r) => `${draft.rows.indexOf(r) + 1}번(${rowProblem(draft, r)})`).join(', ')}은 저장할 수 없어요.\n나머지 ${good.length}건만 저장할까요?`, { title: '일부만 저장', okText: '저장' }))) return;

    // 같은 돌 확인 (같은 이름은 한 번만 물어봄)
    const names = good.map((r) => ({ stoneName: r.stoneName.trim(), stoneNumber: r.stoneNumber.trim() }));
    await confirmSameStone(names, records);

    const now = new Date().toISOString();
    const recs: StonePriceRecord[] = good.map((r0, gi) => {
      const r = { ...r0, ...names[gi] };
      const same = r.prev ?? records.find((x) => x.stoneNumber.trim() === r.stoneNumber && NS(x.stoneName) === NS(r.stoneName) && (x.color || x.stoneType));
      const memo = [...r.note, '대화 붙여넣기로 추가'].join(' / ');
      return {
        id: uuid(),
        date: draft.date || todayISO(),
        vendor: draft.vendor.trim(),
        stoneNumber: r.stoneNumber.trim(),
        stoneName: r.stoneName.trim(),
        finish: r.finish.split('/').map((x) => x.trim()).filter(Boolean).join('/'),
        thickness: normalizeThickness(r.thickness),
        stoneType: same?.stoneType ?? '',
        color: same?.color ?? '',
        width: normalizeWidth(r.width),
        repair: r.repair ?? '',
        product: r.product === '반제' ? '반제' : '',
        workLocation: r.workLocation.trim(),
        route: routeOf({ workLocation: r.workLocation, route: r.route.trim() }),
        currency: r.currency,
        price: r.prices[0],
        extraPrices: r.prices.slice(1),
        priceLabels: (() => {
          if (r.labels && r.labels.length === r.prices.length) return r.labels;
          const t = r.prev ? priceTiers(r.prev) : [];
          return r.prices.length > 1 && t.length === r.prices.length && !t[0].key.startsWith('#') ? t.map((x) => x.label) : [];
        })(),
        priceUnit: r.priceUnit,
        quotationCompany: '',
        quantity: null,
        quantityUnit: 'M2',
        memo,
        createdAt: now,
        updatedAt: now,
      };
    });
    const dups = recs.filter((rec) => records.some((x) => isDuplicate(rec, x)));
    if (dups.length && !(await confirmDialog(`${dups.length}건은 같은 날짜·거래처·석재·두께·마감·W 기록이 이미 있어요.\n그래도 저장할까요?`, { title: '중복 기록', okText: '저장' }))) return;
    setSaving(true);
    try {
      await db.records.bulkAdd(recs);
      localStorage.removeItem(KEY);
      onSaved(`${recs.length}건 저장했습니다`);
    } catch (e) {
      setSaving(false);
      await alertDialog((e as Error).message, { title: '저장 실패' });
    }
  }

  const onCount = draft?.rows.filter((r) => r.on).length ?? 0;

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="대화로 단가 추가">
        <div className="sheet-head">
          <h2>💬 대화로 단가 추가</h2>
          <button type="button" className="btn-ghost sm" onClick={onClose}>
            × 닫기
          </button>
        </div>

        <div className="sheet-body" ref={bodyRef}>
          {!draft ? (
            <>
              <p className="note">
                카톡·위챗에서 거래처와 나눈 단가 대화를 <b>길게 눌러 복사</b>한 뒤 아래에 붙여넣으세요. 석재·두께·마감·단가를 품목별로 나눠 드리고, 빠진 건 물어볼게요.
                <br />
                <span className="pa-sub">인터넷·AI 없이 이 휴대폰 안에서만 정리해요.</span>
              </p>
              <textarea
                className="input pa-raw"
                placeholder={'예) 602 포천석 30T 버너 $13.2/m2\n636 20T $11.5 하문-인천'}
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
              />
              <div className="row pa-actions">
                <button type="button" className="btn-ghost" onClick={() => setRaw(PASTE_EXAMPLE)}>
                  예시 넣기
                </button>
                <button type="button" className="btn-primary grow" disabled={!raw.trim()} onClick={organize}>
                  정리하기
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="pa-head">
                <div className="pa-hfield">
                  <span>거래처</span>
                  <button type="button" className={'input pa-vbtn' + (draft.vendor ? '' : ' pa-miss')} onClick={() => setVendorOpen((v) => !v)}>
                    {draft.vendor || '거래처 ?'} <small>{vendorOpen || !draft.vendor ? '▲' : '▼'}</small>
                  </button>
                </div>
                <label className="pa-hfield">
                  <span>견적 날짜{draft.dateGuessed && <em> (추정)</em>}</span>
                  <input className="input" type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value, dateGuessed: false })} />
                </label>
              </div>
              {(vendorOpen || !draft.vendor) && (
                <div className="pa-vpick">
                  <ChipField
                    label="거래처 선택"
                    options={[]}
                    groups={vendorGroups}
                    value={draft.vendor}
                    custom
                    onChange={(v) => {
                      const d = { ...draft, vendor: v, rows: draft.rows.map((r) => (v && !r.prev ? fillFromExisting(r, v, records) : r)) };
                      setDraft(d);
                      if (v) setVendorOpen(false);
                    }}
                  />
                </div>
              )}
              <p className="pa-hint">체크한 품목만 저장돼요. 노란 칸은 아직 모르는 정보예요. 아래 칩을 눌러 고르세요.</p>

              {draft.rows.map((r, i) => (
                <RowCard
                  key={r.key}
                  no={i + 1}
                  r={r}
                  problem={rowProblem(draft, r)}
                  open={openKeys.includes(r.key)}
                  stones={stones}
                  finishes={finishes}
                  routes={routeOptions}
                  onToggle={() => patch(r.key, { on: !r.on })}
                  onOpen={() => toggleOpen(r.key)}
                  onPatch={(p) => patch(r.key, p)}
                  onPick={(f, v) => pick(r.key, f, v)}
                />
              ))}

              <button type="button" className="pa-logbtn" onClick={() => setShowLog((v) => !v)}>
                {showLog ? '대화 기록 접기 ▲' : `대화 기록 보기 (${log.length}) ▼`}
              </button>
              {showLog && (
                <div className="pa-log">
                  {log.map((m, i) => (
                    <div key={i} className={'pa-msg ' + m.who}>
                      {m.text}
                    </div>
                  ))}
                  <details className="pa-orig">
                    <summary>붙여넣은 원문</summary>
                    <pre>{raw}</pre>
                  </details>
                </div>
              )}
            </>
          )}
        </div>

        {draft && (
          <div className="pa-ask">
            {suggest && (
              <div className="pa-suggest">
                <button type="button" className="btn-primary sm grow" onClick={applySuggest}>
                  빈 {suggest.keys.map((k) => draft.rows.findIndex((x) => x.key === k) + 1).join('·')}번에도 「{suggest.value}」 넣기
                </button>
                <button type="button" className="btn-ghost sm" onClick={() => setSuggest(null)}>
                  아니요
                </button>
              </div>
            )}
            <div className="pa-bubble">
              {q ? <div className="pa-q">{q.text}</div> : <div className="pa-q done">더 물어볼 건 없어요. 품목을 확인하고 저장하세요. 고칠 게 있으면 「2번은 연마」처럼 말해 주세요.</div>}
              {last && <div className="pa-last">{last}</div>}
            </div>
            {q && q.chips.length > 0 && (
              <div className="pa-chips">
                {q.chips.map((c) => (
                  <button key={c} type="button" className="chip sm" onClick={() => send(c)}>
                    {c}
                  </button>
                ))}
              </div>
            )}
            <form
              className="row pa-input"
              onSubmit={(e) => {
                e.preventDefault();
                send(input);
              }}
            >
              <input ref={inputRef} className="input grow" value={input} enterKeyHint="send" placeholder="예) 둘 다 30T고 두 번째만 연마야" onChange={(e) => setInput(e.target.value)} />
              <button type="submit" className="btn-primary" disabled={!input.trim()}>
                보내기
              </button>
            </form>
          </div>
        )}

        <div className="sheet-foot">
          {draft ? (
            <>
              <button type="button" className="btn-ghost" onClick={restart}>
                처음부터
              </button>
              <button type="button" className="btn-primary grow" disabled={saving || !onCount} onClick={save}>
                선택한 {onCount}건 저장
              </button>
            </>
          ) : (
            <button type="button" className="btn-ghost" onClick={onClose}>
              닫기
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

type Fillable = 'thickness' | 'finish' | 'width' | 'workLocation' | 'route';
const hasGap = (r: PasteRow) => (!r.stoneNumber && !r.stoneName) || !r.thickness || !r.finish || !r.workLocation || (r.currency === 'USD' && !r.route);

function RowCard({
  no, r, problem, open, stones, finishes, routes, onToggle, onOpen, onPatch, onPick,
}: {
  no: number;
  r: PasteRow;
  problem: string;
  open: boolean;
  stones: { stoneNumber: string; stoneName: string }[];
  finishes: string[];
  routes: string[];
  onToggle: () => void;
  onOpen: () => void;
  onPatch: (p: Partial<PasteRow>) => void;
  onPick: (f: Fillable, v: string) => void;
}) {
  const ch = (f: string) => (r.changed.includes(f) ? ' new' : '');
  const [stonePick, setStonePick] = useState(false);
  const tag = (f: Fillable, label: string) =>
    r[f] ? (
      <span key={f} className={'pa-tag' + ch(f)}>
        {r[f]}
      </span>
    ) : (
      <span key={f} className="pa-tag miss">
        {label} ?
      </span>
    );
  const stone = [r.stoneNumber, r.stoneName].filter(Boolean).join(' ');
  const price = r.prices.map((p, i) => (r.labels?.[i] ? r.labels[i] + ' ' : '') + formatPrice(p, r.currency)).join(' / ');
  const prevPrice = r.prev ? [r.prev.price, ...(r.prev.extraPrices ?? [])].map((p) => formatPrice(p, r.prev!.currency)).join(' / ') : '';

  return (
    <div id={'pa-' + r.key} className={'pa-row' + (r.on ? '' : ' off') + (r.changed.length ? ' changed' : '')}>
      <div className="pa-top">
        <label className="pa-check">
          <input type="checkbox" checked={r.on} onChange={onToggle} aria-label={`${no}번 저장`} />
          <span className="pa-no">{no}</span>
        </label>
        <button type="button" className="pa-main" onClick={onOpen}>
          <div className={'pa-stone' + ch('stone') + (stone ? '' : ' miss')}>{stone || '석재 ?'}</div>
          <div className="pa-tags">
            {tag('thickness', '두께')}
            {r.finish
              ? r.finish.split('/').filter(Boolean).map((f) => (
                  <span key={'f-' + f} className={'pa-tag' + ch('finish')}>
                    {f}
                  </span>
                ))
              : tag('finish', '마감')}
            {r.width && tag('width', 'W')}
            {r.repair && <span className={'pa-tag' + ch('repair')}>{r.repair}</span>}
            {r.product === '반제' && <span className="pa-tag">반제</span>}
            {tag('workLocation', '작업지')}
            {(r.currency === 'USD' || r.route) && tag('route', '경로')}
          </div>
        </button>
        <div className={'pa-price' + ch('price')}>
          <b>{price}</b>
          <span>{unitCaption(r.priceUnit)}</span>
          {prevPrice && <span className="pa-prev">지난 {prevPrice}</span>}
        </div>
      </div>
      {(r.note.length > 0 || (problem && r.on)) && (
        <div className="pa-notes">
          {problem && r.on && <span className="pa-warn">⚠ {problem}</span>}
          {r.note.map((n) => (
            <span key={n}>{n}</span>
          ))}
        </div>
      )}
      <div className="pa-line">
        <span>원문: {r.line}</span>
        <button type="button" className={'pa-editbtn' + (open ? '' : ' strong')} onClick={onOpen}>
          {open ? '접기 ▲' : '고르기 ▼'}
        </button>
      </div>
      {open && (
        <div className="pa-edit">
          <div className="field">
            <div className="field-label">
              석재 {!stone && <span className="field-hint">최근 석재에서 고르거나 입력</span>}
              {stone && stones.length > 0 && (
                <button type="button" className="pa-linkbtn" onClick={() => setStonePick((v) => !v)}>
                  {stonePick ? '목록 접기 ▲' : '다른 석재 고르기 ▼'}
                </button>
              )}
            </div>
            {(!stone || stonePick) && stones.length > 0 && (
              <div className="chips">
                {stones.map((st) => {
                  const on = st.stoneNumber === r.stoneNumber && st.stoneName === r.stoneName;
                  return (
                    <button key={st.stoneNumber + st.stoneName} type="button" className={'chip' + (on ? ' on' : '')} onClick={() => onPatch(on ? { stoneNumber: '', stoneName: '' } : { stoneNumber: st.stoneNumber, stoneName: st.stoneName })}>
                      {[st.stoneNumber, st.stoneName].filter(Boolean).join(' ')}
                    </button>
                  );
                })}
              </div>
            )}
            <div className="two">
              <input className="input" value={r.stoneNumber} placeholder="석번" onChange={(e) => onPatch({ stoneNumber: e.target.value })} />
              <input className="input" value={r.stoneName} placeholder="석종이름" onChange={(e) => onPatch({ stoneName: e.target.value })} />
            </div>
          </div>
          <ChipField label="두께" options={THICKNESSES} value={r.thickness} onChange={(v) => onPick('thickness', v)} custom />
          <ChipField label="마감" options={finishes} value={r.finish} onChange={(v) => onPick('finish', v)} multi onAdd={addCustomFinish} />
          <ChipField label="제품" options={['완제', '반제']} value={r.product === '반제' ? '반제' : '완제'} onChange={(v) => onPatch({ product: v === '반제' ? '반제' : '' })} required />
          <ChipField label="규격 (폭·각)" options={WIDTHS} value={r.width} onChange={(v) => onPick('width', sameKindWidths(v, r.width))} custom multi />
          <ChipField label="작업지" options={WORK_LOCATIONS} value={r.workLocation} onChange={(v) => onPick('workLocation', v)} custom />
          <ChipField label="운송 경로" options={routes} value={r.route} onChange={(v) => onPick('route', v)} custom placeholder="예: 하문-인천" />
          <div className="field">
            <div className="field-label">단가</div>
            <PriceInput r={r} onPatch={onPatch} />
            <div className="chips">
              {CURRENCIES.map((c) => (
                <button key={c.value} type="button" className={'chip' + (r.currency === c.value ? ' on solid' : '')} onClick={() => onPatch({ currency: c.value })}>
                  {c.label}
                </button>
              ))}
            </div>
            <div className="chips">
              {PRICE_UNITS.map((u) => (
                <button key={u.value} type="button" className={'chip' + (r.priceUnit === u.value ? ' on solid' : '')} onClick={() => onPatch({ priceUnit: u.value })}>
                  {u.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PriceInput({ r, onPatch }: { r: PasteRow; onPatch: (p: Partial<PasteRow>) => void }) {
  const [v, setV] = useState(r.prices.join(' / '));
  return (
    <input
      className="input"
      inputMode="decimal"
      value={v}
      onChange={(e) => {
        setV(e.target.value);
        const nums = (e.target.value.replace(/(\d),(\d{3})/g, '$1$2').match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
        if (nums.length) onPatch({ prices: nums });
      }}
    />
  );
}
