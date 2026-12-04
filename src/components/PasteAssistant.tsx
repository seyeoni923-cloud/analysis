// 카톡·위챗 대화 붙여넣기 → 품목별 단가 초안 → 빠진 정보는 대화로 채움 → 체크한 품목만 저장
// 인터넷·AI 없이 휴대폰 안에서 규칙으로만 처리 (src/paste.ts)
import { useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../db';
import type { Currency, PriceUnit, StonePriceRecord } from '../types';
import { PRICE_UNITS, VENDORS, allFinishes } from '../options';
import { formatPrice, isDuplicate, normalizeThickness, normalizeWidth, todayISO, unitCaption, uuid } from '../utils';
import { PASTE_EXAMPLE, applyReply, newDraft, nextQuestion, parsePaste, rowProblem, type Draft, type PasteRow } from '../paste';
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
  const [editKey, setEditKey] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [saving, setSaving] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const vendorNames = useMemo(() => [...new Set([...VENDORS, ...records.map((r) => r.vendor.trim()).filter(Boolean)])], [records]);
  const finishes = useMemo(() => allFinishes(), []);
  const q = draft ? nextQuestion(draft, vendorNames, finishes) : null;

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
    setEditKey(null);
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
    setDraft((d) => (d ? { ...d, rows: d.rows.map((r) => (r.key === key ? { ...r, ...p, changed: Object.keys(p) } : r)) } : d));
  }

  async function restart() {
    if (draft && !(await confirmDialog('정리한 내용을 지우고 처음부터 붙여넣을까요?', { title: '처음부터', okText: '지우기' }))) return;
    setDraft(null);
    setLog([]);
    setLast('');
    setRaw('');
    setEditKey(null);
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

    const now = new Date().toISOString();
    const recs: StonePriceRecord[] = good.map((r) => {
      const same = r.prev ?? records.find((x) => x.stoneNumber.trim() === r.stoneNumber && x.stoneName.trim() === r.stoneName && (x.color || x.stoneType));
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
        workLocation: r.workLocation.trim(),
        route: r.route.trim(),
        currency: r.currency,
        price: r.prices[0],
        extraPrices: r.prices.slice(1),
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
                <label className="pa-hfield">
                  <span>거래처</span>
                  <input className={'input' + (draft.vendor ? '' : ' pa-miss')} list="pa-vendors" value={draft.vendor} placeholder="거래처 ?" onChange={(e) => setDraft({ ...draft, vendor: e.target.value })} />
                </label>
                <datalist id="pa-vendors">
                  {vendorNames.map((v) => (
                    <option key={v} value={v} />
                  ))}
                </datalist>
                <label className="pa-hfield">
                  <span>견적 날짜{draft.dateGuessed && <em> (추정)</em>}</span>
                  <input className="input" type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value, dateGuessed: false })} />
                </label>
              </div>
              <p className="pa-hint">체크한 품목만 저장돼요. 노란 칸은 아직 모르는 정보예요.</p>

              {draft.rows.map((r, i) => (
                <RowCard
                  key={r.key}
                  no={i + 1}
                  r={r}
                  problem={rowProblem(draft, r)}
                  editing={editKey === r.key}
                  onToggle={() => patch(r.key, { on: !r.on })}
                  onEdit={() => setEditKey(editKey === r.key ? null : r.key)}
                  onPatch={(p) => patch(r.key, p)}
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
            <div className="pa-bubble">
              {last && <div className="pa-last">{last}</div>}
              {q ? <div className="pa-q">{q.text}</div> : <div className="pa-q done">더 물어볼 건 없어요. 품목을 확인하고 저장하세요. 고칠 게 있으면 「2번은 연마」처럼 말해 주세요.</div>}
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

function RowCard({ no, r, problem, editing, onToggle, onEdit, onPatch }: { no: number; r: PasteRow; problem: string; editing: boolean; onToggle: () => void; onEdit: () => void; onPatch: (p: Partial<PasteRow>) => void }) {
  const ch = (f: string) => (r.changed.includes(f) ? ' new' : '');
  const tag = (f: 'thickness' | 'finish' | 'width' | 'workLocation' | 'route', label: string) =>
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
  const price = r.prices.map((p) => formatPrice(p, r.currency)).join(' / ');
  const prevPrice = r.prev ? [r.prev.price, ...(r.prev.extraPrices ?? [])].map((p) => formatPrice(p, r.prev!.currency)).join(' / ') : '';

  return (
    <div id={'pa-' + r.key} className={'pa-row' + (r.on ? '' : ' off') + (r.changed.length ? ' changed' : '')}>
      <div className="pa-top">
        <label className="pa-check">
          <input type="checkbox" checked={r.on} onChange={onToggle} aria-label={`${no}번 저장`} />
          <span className="pa-no">{no}</span>
        </label>
        <div className="pa-main">
          <div className={'pa-stone' + ch('stone') + (stone ? '' : ' miss')}>{stone || '석재 ?'}</div>
          <div className="pa-tags">
            {tag('thickness', '두께')}
            {tag('finish', '마감')}
            {r.width && tag('width', 'W')}
            {tag('workLocation', '작업지')}
            {(r.currency === 'USD' || r.route) && tag('route', '경로')}
          </div>
        </div>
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
        <button type="button" className="pa-editbtn" onClick={onEdit}>
          {editing ? '닫기' : '고치기'}
        </button>
      </div>
      {editing && (
        <div className="pa-edit">
          <label>
            석번
            <input className="input" value={r.stoneNumber} onChange={(e) => onPatch({ stoneNumber: e.target.value })} />
          </label>
          <label>
            석종
            <input className="input" value={r.stoneName} onChange={(e) => onPatch({ stoneName: e.target.value })} />
          </label>
          <label>
            두께
            <input className="input" value={r.thickness} placeholder="30T" onChange={(e) => onPatch({ thickness: e.target.value })} />
          </label>
          <label>
            마감
            <input className="input" value={r.finish} onChange={(e) => onPatch({ finish: e.target.value })} />
          </label>
          <label>
            W
            <input className="input" value={r.width} placeholder="W600" onChange={(e) => onPatch({ width: e.target.value })} />
          </label>
          <label>
            작업지
            <input className="input" value={r.workLocation} onChange={(e) => onPatch({ workLocation: e.target.value })} />
          </label>
          <label>
            경로
            <input className="input" value={r.route} placeholder="하문-인천" onChange={(e) => onPatch({ route: e.target.value })} />
          </label>
          <label>
            단가
            <PriceInput r={r} onPatch={onPatch} />
          </label>
          <label>
            통화
            <select className="input" value={r.currency} onChange={(e) => onPatch({ currency: e.target.value as Currency })}>
              <option value="USD">달러 ($)</option>
              <option value="KRW">원 (₩)</option>
            </select>
          </label>
          <label>
            단위
            <select className="input" value={r.priceUnit} onChange={(e) => onPatch({ priceUnit: e.target.value as PriceUnit })}>
              {PRICE_UNITS.map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label}
                </option>
              ))}
            </select>
          </label>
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
