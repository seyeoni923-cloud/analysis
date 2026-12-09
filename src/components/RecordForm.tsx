import { useEffect, useMemo, useRef, useState } from 'react';
import type { Currency, PriceUnit, StonePriceRecord } from '../types';
import { REPAIRS, CURRENCIES, DEFAULT_WIDTH, DOMESTIC_VENDORS, addCustomFinish, allFinishes, IMPORT_VENDORS, PRICE_UNITS, ROUTES, STONE_TYPES, THICKNESSES, VENDORS, WIDTHS, WORK_LOCATIONS, isImportVendor } from '../options';
import { NS, formatPrice, formatRecordAmount, formatRecordPrice, parsePrice, priceTiers, flowKey, memoTierLabels, isDuplicate, normalizeThickness, normalizeWidth, parsePriceList, parseQuantity, routeOf, todayISO, uuid , sameKindWidths, gradeOf } from '../utils';
import { confirmSameStone } from '../sameStone';
import { db } from '../db';
import ChipField from './ChipField';
import ColorField from './ColorField';
import { alertDialog, confirmDialog } from './Dialog';

interface Props {
  /** mode=edit 이면 기존 id 유지, copy 면 값만 복사해 새 기록 */
  initial: StonePriceRecord | null;
  mode: 'new' | 'edit' | 'copy' | 'update';
  allRecords: StonePriceRecord[];
  onClose: () => void;
  onSaved: (msg: string, id: string) => void;
}

interface Draft {
  date: string;
  vendor: string;
  stoneNumber: string;
  stoneName: string;
  finish: string;
  thickness: string;
  stoneType: string;
  color: string;
  width: string;
  repair: string;
  product: string;
  grade: string;
  workLocation: string;
  route: string;
  currency: Currency;
  priceUnit: PriceUnit;
  price: string;
  /** 길이 구간별 단가 줄. 비어 있으면 한 칸 입력(price) */
  tiers: Tier[];
  quotationCompany: string;
  quantity: string;
  memo: string;
}

type Tier = { label: string; price: string; prev?: number };

function toTiers(r: StonePriceRecord, mode: Props['mode'], all: StonePriceRecord[]): Tier[] {
  const t = priceTiers(r);
  if (t.length < 2) return [];
  const named = !t[0].key.startsWith('#');
  const rows: Tier[] = t.map((x) => ({ label: named ? x.label : '', price: mode === 'update' || mode === 'copy' ? '' : String(x.price), prev: x.price }));
  // 업데이트: 예전 견적에만 있던 구간(예: 1500 이상)도 빈 줄로 보여 줌
  if (mode === 'update' && named) {
    const seen = new Set(t.map((x) => x.key));
    const k = flowKey(r);
    for (const o of [...all].filter((o) => o.id !== r.id && flowKey(o) === k).sort((a, b) => b.date.localeCompare(a.date)))
      for (const x of priceTiers(o))
        if (!x.key.startsWith('#') && !seen.has(x.key)) {
          seen.add(x.key);
          rows.push({ label: x.label, price: '', prev: x.price });
        }
  }
  return rows;
}

/** 업데이트할 때 메모의 예전 구간 단가 문구(「1100 이하 $56.5 · …」)는 지움 */
function memoForUpdate(r: StonePriceRecord): string {
  if (!memoTierLabels(r, [r.price, ...(r.extraPrices ?? [])])) return r.memo;
  return r.memo
    .replace(/(?:길이|장척|기장)?\s*[^·,;/\n$₩]+?\s*(?:[$₩]\s*\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s*원)/g, '')
    .replace(/^[\s·,;/]+|[\s·,;/]+$/g, '')
    .replace(/\s*[·,;/]\s*(?=[·,;/])/g, '')
    .trim();
}

function toDraft(r: StonePriceRecord | null, mode: Props['mode'], all: StonePriceRecord[] = []): Draft {
  if (!r)
    return {
      date: todayISO(), vendor: '', stoneNumber: '', stoneName: '', finish: '', thickness: '', stoneType: '', color: '', width: DEFAULT_WIDTH, repair: '', product: '', grade: '',
      workLocation: '', route: '', currency: 'USD', priceUnit: 'M2', price: '', tiers: [], quotationCompany: '', quantity: '', memo: '',
    };
  return {
    date: mode === 'copy' || mode === 'update' ? todayISO() : r.date,
    vendor: r.vendor, stoneNumber: r.stoneNumber, stoneName: r.stoneName, finish: r.finish, thickness: r.thickness,
    stoneType: r.stoneType, color: r.color, width: r.width, repair: r.repair ?? '', product: r.product === '반제' ? '반제' : '', grade: r.grade ?? '', workLocation: r.workLocation, route: r.route ?? '', currency: r.currency, priceUnit: r.priceUnit,
    price: mode === 'update' || mode === 'copy' ? '' : [r.price, ...(r.extraPrices ?? [])].join(' / '), tiers: toTiers(r, mode, all), quotationCompany: r.quotationCompany,
    quantity: r.quantity == null ? '' : r.quantityUnit && r.quantityUnit !== 'M2' ? `${r.quantity}${r.quantityUnit === 'M' ? 'm' : r.quantityUnit}` : String(r.quantity),
    memo: mode === 'update' ? memoForUpdate(r) : r.memo,
  };
}

type Errors = Partial<Record<'date' | 'vendor' | 'stone' | 'price', string>>;

export default function RecordForm({ initial, mode, allRecords, onClose, onSaved }: Props) {
  const [d, setD] = useState<Draft>(() => toDraft(initial, mode, allRecords));
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const dateRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const errKey: Partial<Record<keyof Draft, keyof Errors>> = { date: 'date', vendor: 'vendor', stoneNumber: 'stone', stoneName: 'stone', price: 'price' };
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setD((p) => ({ ...p, [k]: v }));
    const ek = errKey[k];
    if (ek) setErrors((e) => (e[ek] ? { ...e, [ek]: undefined } : e));
  };

  // 같은 석재(석번+석종이름)의 다른 기록
  const sameStone = (no: string, name: string, exceptId?: string) =>
    allRecords.filter((r) => r.id !== exceptId && r.stoneNumber.trim() === no.trim() && NS(r.stoneName) === NS(name) && (no.trim() || name.trim()));

  // 석번·석종이름을 입력하면, 컬러를 직접 고르지 않은 경우 같은 석재 기록의 컬러를 자동으로 채움
  const colorTouched = useRef(!!d.color);
  const setStones = (patch: { stoneNumber?: string; stoneName?: string }) => {
    setD((p) => ({ ...p, ...patch }));
    setErrors((e) => (e.stone ? { ...e, stone: undefined } : e));
    if (colorTouched.current) return;
    const next = { ...d, ...patch };
    const known = sameStone(next.stoneNumber, next.stoneName)
      .filter((r) => r.color)
      .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    setD((p) => ({ ...p, ...patch, color: known?.color ?? '' }));
  };

  // 석재 자동 입력 (2026-12-10): 지금까지 넣은 석번·석종이름 목록
  const stoneDict = useMemo(() => {
    const m = new Map<string, { no: string; name: string; n: number }>();
    for (const r of allRecords) {
      const no = r.stoneNumber.trim();
      const name = r.stoneName.trim();
      if (!no && !name) continue;
      const k = no + '|' + NS(name);
      const x = m.get(k);
      if (x) x.n++;
      else m.set(k, { no, name, n: 1 });
    }
    return [...m.values()].sort((a, b) => b.n - a.n);
  }, [allRecords]);
  const [stoneFocus, setStoneFocus] = useState<'no' | 'name' | null>(null);
  const nameAuto = useRef(false); // 석번으로 석종이름을 자동으로 채웠는지
  const onNumber = (v: string) => {
    const no = v.trim();
    const hit = no ? stoneDict.find((x) => x.no === no && x.name) : undefined;
    if (hit && (!d.stoneName.trim() || nameAuto.current)) {
      nameAuto.current = true;
      setStones({ stoneNumber: v, stoneName: hit.name });
    } else if (!hit && nameAuto.current) {
      nameAuto.current = false;
      setStones({ stoneNumber: v, stoneName: '' });
    } else setStones({ stoneNumber: v });
  };
  const stoneSuggest = (() => {
    if (!stoneFocus) return [];
    if (stoneFocus === 'no') {
      const q = d.stoneNumber.trim();
      if (!q) return [];
      return stoneDict.filter((x) => x.no.startsWith(q) && !(x.no === q && NS(x.name) === NS(d.stoneName))).slice(0, 6);
    }
    const q = NS(d.stoneName);
    if (!q) return [];
    return stoneDict.filter((x) => NS(x.name).includes(q) && !(NS(x.name) === q && x.no === d.stoneNumber.trim())).slice(0, 6);
  })();

  // 기존 데이터에 쓰인 사용자 값도 칩으로 노출
  const vendorGroups = useMemo(() => {
    const extra = [...new Set(allRecords.map((r) => r.vendor.trim()).filter(Boolean))].filter((v) => !VENDORS.includes(v));
    return [
      { label: '수입', options: [...IMPORT_VENDORS, ...extra.filter(isImportVendor)] },
      { label: '국내', options: [...DOMESTIC_VENDORS, ...extra.filter((v) => !isImportVendor(v))] },
    ];
  }, [allRecords]);
  // 보수 칩: 해남고흥석이거나, 이미 보수 값이 있거나, 같은 석종이름 기록에 보수가 있을 때만
  // 종류 칩: 같은 석종이름으로 지금까지 넣은 종류(A·B·J 등)
  const gradeOptions = [...new Set(allRecords.filter((r) => NS(r.stoneName) === NS(d.stoneName) && NS(d.stoneName) && gradeOf(r)).map(gradeOf))].sort();
  const showRepair = !!d.repair || NS(d.stoneName).includes('해남고흥') || (!!NS(d.stoneName) && allRecords.some((r) => NS(r.stoneName) === NS(d.stoneName) && (r.repair || (r.priceLabels ?? []).some((l) => l.includes('보수')))));
  const routeOptions = useMemo(() => {
    const extra = [...new Set(allRecords.map((r) => (r.route ?? '').trim()).filter(Boolean))].filter((v) => !ROUTES.includes(v));
    return [...ROUTES, ...extra];
  }, [allRecords]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // 구간별 입력: 단가를 넣은 줄만 저장 (이번 견적에 없는 구간은 비워 둠)
  const tierPrices = () => {
    const rows = d.tiers.filter((t) => t.price.trim());
    if (!rows.length) return { err: '단가를 입력하세요.' };
    const nums = rows.map((t) => parsePrice(t.price));
    if (nums.some((n) => n === null)) return { err: '가격은 숫자로 입력하세요. (예: 56.5, 45,000)' };
    const labels = rows.map((t) => t.label.trim());
    if (rows.length > 1 && labels.some((l) => !l)) return { err: '구간 이름을 적어 주세요. (예: 1100 이하)' };
    if (new Set(labels.map((l) => NS(l))).size !== labels.length) return { err: '같은 구간 이름이 두 번 있습니다.' };
    return { prices: nums as number[], labels: rows.length > 1 ? labels : [] };
  };
  const setTier = (i: number, patch: Partial<Tier>) => {
    setD((p) => ({ ...p, tiers: p.tiers.map((t, j) => (j === i ? { ...t, ...patch } : t)) }));
    setErrors((e) => (e.price ? { ...e, price: undefined } : e));
  };
  const toTierMode = (names: string[] = []) => {
    const list = parsePriceList(d.price) ?? [];
    const rows: Tier[] = list.map((p, i) => ({ label: names[i] ?? '', price: String(p) }));
    for (let i = rows.length; i < names.length; i++) rows.push({ label: names[i], price: '' });
    while (rows.length < 2) rows.push({ label: '', price: '' });
    setD((p) => ({ ...p, tiers: rows }));
  };
  const toSingleMode = () =>
    setD((p) => ({ ...p, tiers: [], price: p.tiers.map((t) => t.price.trim()).filter(Boolean).join(' / ') }));

  const pricePreview = (() => {
    const list = d.tiers.length ? tierPrices().prices ?? null : parsePriceList(d.price);
    if (!list) return '';
    const [price, ...extraPrices] = list;
    return formatRecordPrice({ price, extraPrices, currency: d.currency, priceUnit: d.priceUnit });
  })();

  async function save() {
    const errs: Errors = {};
    if (!d.stoneNumber.trim() && !d.stoneName.trim()) errs.stone = '석번 또는 석종이름 중 하나는 입력하세요.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) errs.date = '견적받은 날짜를 입력하세요.';
    if (!d.vendor.trim()) errs.vendor = '거래처를 선택하거나 입력하세요.';
    const tp = d.tiers.length ? tierPrices() : null;
    const prices = tp ? tp.prices ?? null : parsePriceList(d.price);
    if (tp?.err) errs.price = tp.err;
    else if (prices === null) errs.price = d.price.trim() ? '가격은 숫자로 입력하세요. (예: 27, 45,000, 여러 개는 53 / 64)' : '단가를 입력하세요.';
    setErrors(errs);
    const firstKey = Object.keys(errs)[0];
    if (firstKey) {
      document.getElementById('f-' + firstKey)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    // 같은 돌 확인: 새 이름(띄어쓰기 무시)이 기존에 없고 비슷한 이름이 있으면 물어봄. 수정 모드는 이름을 바꿨을 때만
    const stone = { stoneName: d.stoneName.trim(), stoneNumber: d.stoneNumber.trim() };
    if (!(mode === 'edit' && initial && NS(initial.stoneName) === NS(stone.stoneName))) {
      await confirmSameStone([stone], allRecords.filter((r) => r.id !== initial?.id || mode !== 'edit'));
    }

    const q = parseQuantity(d.quantity);
    const now = new Date().toISOString();
    const rec: StonePriceRecord = {
      id: mode === 'edit' && initial ? initial.id : uuid(),
      date: d.date,
      vendor: d.vendor.trim(),
      stoneNumber: stone.stoneNumber,
      stoneName: stone.stoneName,
      finish: d.finish.split('/').map((x) => x.trim()).filter(Boolean).join('/'),
      thickness: normalizeThickness(d.thickness),
      stoneType: d.stoneType.trim(),
      color: d.color.trim(),
      width: normalizeWidth(d.width),
      repair: d.repair,
      product: d.product === '반제' ? '반제' : '',
      grade: d.grade.trim().toUpperCase(),
      workLocation: d.workLocation.trim(),
      // 작업지 하문 + 경로 빈칸 → 하문-인천
      route: routeOf({ workLocation: d.workLocation, route: d.route.trim().replace(/\s*[-~→>]\s*/g, '-') }),
      currency: d.currency,
      price: prices![0],
      extraPrices: prices!.slice(1),
      priceLabels: tp?.labels ?? [],
      priceUnit: d.priceUnit,
      quotationCompany: d.quotationCompany.trim(),
      quantity: q.quantity,
      quantityUnit: q.unit,
      memo: d.memo.trim(),
      createdAt: mode === 'edit' && initial ? initial.createdAt : now,
      updatedAt: now,
    };

    const dup = allRecords.find((r) => r.id !== rec.id && isDuplicate(rec, r));
    if (dup && !(await confirmDialog('같은 날짜·거래처·석번·두께·마감·규격(W) 기록이 이미 있습니다.\n그래도 저장할까요?', { title: '중복 기록', okText: '저장' }))) return;

    // 같은 석재의 다른 기록에도 컬러를 맞출지
    const others = rec.color ? sameStone(rec.stoneNumber, rec.stoneName, rec.id).filter((r) => r.color !== rec.color) : [];
    const stoneLabel = [rec.stoneNumber, rec.stoneName].filter(Boolean).join(' ');
    const applyAll =
      others.length > 0 &&
      (await confirmDialog(`같은 석재(${stoneLabel})의 다른 기록 ${others.length}건에도 「${rec.color}」 컬러를 지정할까요?`, { title: '컬러 같이 지정', okText: '같이 지정', cancelText: '이 기록만' }));

    setSaving(true);
    try {
      await db.transaction('rw', db.records, async () => {
        await db.records.put(rec);
        if (applyAll) await db.records.bulkPut(others.map((r) => ({ ...r, color: rec.color, updatedAt: now })));
      });
      onSaved(mode === 'edit' ? '수정했습니다' : mode === 'update' ? '새 단가를 저장했습니다' : '저장했습니다', rec.id);
    } catch (e) {
      await alertDialog((e as Error).message, { title: '저장 실패' });
      setSaving(false);
    }
  }

  const title = mode === 'edit' ? '단가 수정' : mode === 'copy' ? '단가 추가 (복사)' : mode === 'update' ? '단가 업데이트' : '새 단가 추가';

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="btn-ghost sm" onClick={onClose}>
            × 닫기
          </button>
        </div>

        <div className="sheet-body" ref={bodyRef}>
          {mode === 'update' && initial && (
            <p className="note">
              이전 단가 <b>{formatRecordPrice(initial)}</b> ({initial.date}). 새로 받은 견적의 <b>날짜와 단가</b>만 바꿔 저장하면 같은 카드에 최신 단가로 올라가고, 이전 단가는 「단가 흐름」에 남습니다.
            </p>
          )}
          <div className={'field' + (errors.stone ? ' has-error' : '')} id="f-stone">
            <div className="two">
              <div>
                <label className="field-label" htmlFor="in-no">석번</label>
                <input id="in-no" className="input" value={d.stoneNumber} placeholder="예: 602, 636" inputMode="text" onFocus={() => setStoneFocus('no')} onBlur={() => window.setTimeout(() => setStoneFocus((f) => (f === 'no' ? null : f)), 150)} onChange={(e) => onNumber(e.target.value)} />
              </div>
              <div>
                <label className="field-label" htmlFor="in-name">석종이름</label>
                <input id="in-name" className="input" value={d.stoneName} placeholder="예: 포천석, 스틸그레이" onFocus={() => setStoneFocus('name')} onBlur={() => window.setTimeout(() => setStoneFocus((f) => (f === 'name' ? null : f)), 150)} onChange={(e) => {
                    nameAuto.current = false;
                    setStones({ stoneName: e.target.value });
                  }} />
              </div>
            </div>
            {stoneSuggest.length > 0 && (
              <div className="stone-suggest" role="listbox" aria-label="석재 자동 입력">
                {stoneSuggest.map((x) => (
                  <button
                    key={x.no + '|' + x.name}
                    type="button"
                    role="option"
                    aria-selected={false}
                    onPointerDown={(e) => e.preventDefault()}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      nameAuto.current = false;
                      setStones({ stoneNumber: x.no, stoneName: x.name });
                      setStoneFocus(null);
                      (document.activeElement as HTMLElement | null)?.blur();
                    }}
                  >
                    {x.no && <b>{x.no}</b>} {x.name}
                  </button>
                ))}
              </div>
            )}
            {errors.stone && <div className="field-error">{errors.stone}</div>}
          </div>

          <ColorField
            value={d.color}
            onChange={(v) => {
              colorTouched.current = true;
              set('color', v);
            }}
          />

          <div className={'field' + (errors.date ? ' has-error' : '')} id="f-date">
            <label className="field-label" htmlFor="in-date">견적받은 날짜</label>
            <div className="row">
              <input id="in-date" ref={dateRef} type="date" className="input grow" value={d.date} onChange={(e) => set('date', e.target.value)} />
              {/* 투명한 날짜 입력을 덮어씌움: 아이폰은 직접 탭해야 달력이 뜸 (미리보기 안에서는 showPicker가 막힘) */}
              <span className="btn-outline date-pick">
                📅 달력 선택
                <input type="date" aria-label="달력에서 날짜 선택" value={d.date} onChange={(e) => set('date', e.target.value)} />
              </span>
            </div>
            {errors.date && <div className="field-error">{errors.date}</div>}
          </div>

          <ChipField
            fieldId="f-vendor"
            label="거래처"
            options={[]}
            groups={vendorGroups}
            value={d.vendor}
            onChange={(v) => {
              set('vendor', v);
              // 국내 거래처 → 원 · 작업지 국내 / 수입 거래처 → 달러 (국내였던 작업지는 비움)
              if (!v.trim()) return;
              if (vendorGroups[1].options.includes(v.trim())) setD((p) => ({ ...p, vendor: v, currency: 'KRW', workLocation: '국내', route: '' }));
              else if (isImportVendor(v)) setD((p) => ({ ...p, vendor: v, currency: 'USD', workLocation: p.workLocation === '국내' ? '' : p.workLocation }));
            }}
            custom
            error={errors.vendor}
          />

          <ChipField
            label="종류"
            options={gradeOptions}
            value={d.grade}
            onChange={(v) => set('grade', v)}
            custom
            placeholder="같은 돌이 여러 종류면 A, B, J 등 (없으면 비워 두기)"
          />
          <ChipField label="제품" options={['완제', '반제']} value={d.product === '반제' ? '반제' : '완제'} onChange={(v) => set('product', v === '반제' ? '반제' : '')} required />
          <ChipField label="마감" options={allFinishes()} value={d.finish} onChange={(v) => set('finish', v)} multi onAdd={addCustomFinish} />
          <ChipField label="두께" options={THICKNESSES} value={d.thickness} onChange={(v) => set('thickness', v)} custom />
          <ChipField label="구분" options={STONE_TYPES} value={d.stoneType} onChange={(v) => set('stoneType', v)} />
          <ChipField label="규격 (폭·각)" options={WIDTHS} value={d.width} onChange={(v) => set('width', sameKindWidths(v, d.width))} custom multi />
          <ChipField
            label="작업지"
            options={WORK_LOCATIONS}
            value={d.workLocation}
            onChange={(v) => {
              set('workLocation', v);
              // 하문을 고르면 경로는 하문-인천
              if (v === '하문') set('route', '하문-인천');
            }}
            custom
          />
          <ChipField label="운송 경로" options={routeOptions} value={d.route} onChange={(v) => set('route', v)} custom placeholder="예: 하문-인천" />

          <div className={'field' + (errors.price ? ' has-error' : '')} id="f-price">
            <div className="field-label">단가 · 통화 &amp; 단위</div>
            <div className="chips">
              {CURRENCIES.map((c) => (
                <button key={c.value} type="button" className={'chip' + (d.currency === c.value ? ' on solid' : '')} aria-pressed={d.currency === c.value} onClick={() => set('currency', c.value)}>
                  {c.label}
                </button>
              ))}
            </div>
            <div className="chips">
              {PRICE_UNITS.map((u) => (
                <button key={u.value} type="button" className={'chip' + (d.priceUnit === u.value ? ' on solid' : '')} aria-pressed={d.priceUnit === u.value} onClick={() => set('priceUnit', u.value)}>
                  {u.label}
                </button>
              ))}
            </div>
            {d.tiers.length === 0 ? (
              <>
                <input
                  className="input"
                  aria-label="단가"
                  autoFocus={mode === 'update'}
                  inputMode="decimal"
                  value={d.price}
                  placeholder={(mode === 'update' || mode === 'copy') && initial ? `${mode === 'copy' ? '복사한 단가' : '이전'} ${formatRecordAmount(initial)}` : '예: 27, 45,000'}
                  onChange={(e) => set('price', e.target.value)}
                />
                {pricePreview && <div className="price-preview">저장값: {pricePreview}</div>}
                {showRepair && (
                  <button type="button" className="tier-switch" onClick={() => toTierMode(REPAIRS)}>
                    ＋ 보수 / 보수X 단가로 나눠 입력
                  </button>
                )}
                <button type="button" className="tier-switch" onClick={() => toTierMode()}>
                  ＋ 길이 구간별 단가로 입력 (예: 1100 이하 / 1100 이상)
                </button>
              </>
            ) : (
              <>
                <div className="tier-rows">
                  {d.tiers.map((t, i) => (
                    <div className="tier-row" key={i}>
                      <input
                        className="input tier-label"
                        aria-label={`${i + 1}번 구간 이름`}
                        value={t.label}
                        placeholder={(showRepair ? REPAIRS : ['1100 이하', '1100 이상', '1500 이상'])[i] ?? '구간 이름'}
                        onChange={(e) => setTier(i, { label: e.target.value })}
                      />
                      <input
                        className="input tier-price"
                        aria-label={`${t.label || i + 1 + '번 구간'} 단가`}
                        autoFocus={mode === 'update' && i === 0}
                        inputMode="decimal"
                        value={t.price}
                        placeholder={t.prev != null ? `${mode === 'copy' ? '복사' : '이전'} ${formatPrice(t.prev, d.currency)}` : '단가'}
                        onChange={(e) => setTier(i, { price: e.target.value })}
                      />
                      <button
                        type="button"
                        className="tier-del"
                        aria-label="이 구간 빼기"
                        onClick={() => setD((p) => ({ ...p, tiers: p.tiers.filter((_, j) => j !== i) }))}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
                <div className="tier-actions">
                  <button type="button" className="tier-switch" onClick={() => setD((p) => ({ ...p, tiers: [...p.tiers, { label: '', price: '' }] }))}>
                    ＋ 구간 추가
                  </button>
                  <button type="button" className="tier-switch muted" onClick={toSingleMode}>
                    한 단가로 입력
                  </button>
                </div>
                {pricePreview && <div className="price-preview">저장값: {pricePreview}</div>}
                {mode === 'update' && <div className="field-hint-line">이번 견적에 없는 구간은 비워 두면 저장되지 않고, 카드에는 마지막 단가가 남습니다.</div>}
              </>
            )}
            {errors.price && <div className="field-error">{errors.price}</div>}
          </div>

          <div className="field">
            <div className="two">
              <div>
                <label className="field-label" htmlFor="in-qc">견적문의 업체</label>
                <input id="in-qc" className="input" value={d.quotationCompany} placeholder="예: 에이치디자인" onChange={(e) => set('quotationCompany', e.target.value)} />
              </div>
              <div>
                <label className="field-label" htmlFor="in-qty">물량</label>
                <input id="in-qty" className="input" value={d.quantity} placeholder="숫자만 써도 m² (예: 1180)" onChange={(e) => set('quantity', e.target.value)} />
              </div>
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="in-memo">기타 메모</label>
            <textarea id="in-memo" className="input" rows={3} value={d.memo} placeholder="참고 사항" onChange={(e) => set('memo', e.target.value)} />
          </div>
        </div>

        <div className="sheet-foot">
          <button type="button" className="btn-outline" onClick={onClose}>
            닫기
          </button>
          <button type="button" className="btn-primary" onClick={save} disabled={saving}>
            {saving ? '저장 중…' : '저장'}
          </button>
        </div>
      </div>
    </div>
  );
}
