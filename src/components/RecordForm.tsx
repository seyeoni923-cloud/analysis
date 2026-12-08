import { useEffect, useMemo, useRef, useState } from 'react';
import type { Currency, PriceUnit, StonePriceRecord } from '../types';
import { REPAIRS, CURRENCIES, DEFAULT_WIDTH, DOMESTIC_VENDORS, addCustomFinish, allFinishes, IMPORT_VENDORS, PRICE_UNITS, ROUTES, STONE_TYPES, THICKNESSES, VENDORS, WIDTHS, WORK_LOCATIONS, isImportVendor } from '../options';
import { NS, formatRecordPrice, isDuplicate, normalizeThickness, normalizeWidth, parsePriceList, parseQuantity, routeOf, todayISO, uuid } from '../utils';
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
  workLocation: string;
  route: string;
  currency: Currency;
  priceUnit: PriceUnit;
  price: string;
  quotationCompany: string;
  quantity: string;
  memo: string;
}

function toDraft(r: StonePriceRecord | null, mode: Props['mode']): Draft {
  if (!r)
    return {
      date: todayISO(), vendor: '', stoneNumber: '', stoneName: '', finish: '', thickness: '', stoneType: '', color: '', width: DEFAULT_WIDTH, repair: '',
      workLocation: '', route: '', currency: 'USD', priceUnit: 'M2', price: '', quotationCompany: '', quantity: '', memo: '',
    };
  return {
    date: mode === 'copy' || mode === 'update' ? todayISO() : r.date,
    vendor: r.vendor, stoneNumber: r.stoneNumber, stoneName: r.stoneName, finish: r.finish, thickness: r.thickness,
    stoneType: r.stoneType, color: r.color, width: r.width, repair: r.repair ?? '', workLocation: r.workLocation, route: r.route ?? '', currency: r.currency, priceUnit: r.priceUnit,
    price: mode === 'update' ? '' : [r.price, ...(r.extraPrices ?? [])].join(' / '), quotationCompany: r.quotationCompany,
    quantity: r.quantity == null ? '' : r.quantityUnit && r.quantityUnit !== 'M2' ? `${r.quantity}${r.quantityUnit === 'M' ? 'm' : r.quantityUnit}` : String(r.quantity),
    memo: r.memo,
  };
}

type Errors = Partial<Record<'date' | 'vendor' | 'stone' | 'price', string>>;

export default function RecordForm({ initial, mode, allRecords, onClose, onSaved }: Props) {
  const [d, setD] = useState<Draft>(() => toDraft(initial, mode));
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
  const setStone = (k: 'stoneNumber' | 'stoneName', v: string) => {
    set(k, v);
    if (colorTouched.current) return;
    const next = { ...d, [k]: v };
    const known = sameStone(next.stoneNumber, next.stoneName)
      .filter((r) => r.color)
      .sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    setD((p) => ({ ...p, [k]: v, color: known?.color ?? '' }));
  };

  // 기존 데이터에 쓰인 사용자 값도 칩으로 노출
  const vendorGroups = useMemo(() => {
    const extra = [...new Set(allRecords.map((r) => r.vendor.trim()).filter(Boolean))].filter((v) => !VENDORS.includes(v));
    return [
      { label: '수입', options: [...IMPORT_VENDORS, ...extra.filter(isImportVendor)] },
      { label: '국내', options: [...DOMESTIC_VENDORS, ...extra.filter((v) => !isImportVendor(v))] },
    ];
  }, [allRecords]);
  // 보수 칩: 해남고흥석이거나, 이미 보수 값이 있거나, 같은 석종이름 기록에 보수가 있을 때만
  const showRepair = !!d.repair || NS(d.stoneName).includes('해남고흥') || (!!NS(d.stoneName) && allRecords.some((r) => NS(r.stoneName) === NS(d.stoneName) && r.repair));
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

  const pricePreview = (() => {
    const list = parsePriceList(d.price);
    if (list === null) return '';
    const [price, ...extraPrices] = list;
    return formatRecordPrice({ price, extraPrices, currency: d.currency, priceUnit: d.priceUnit });
  })();

  async function save() {
    const errs: Errors = {};
    if (!d.stoneNumber.trim() && !d.stoneName.trim()) errs.stone = '석번 또는 석종이름 중 하나는 입력하세요.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) errs.date = '견적받은 날짜를 입력하세요.';
    if (!d.vendor.trim()) errs.vendor = '거래처를 선택하거나 입력하세요.';
    const prices = parsePriceList(d.price);
    if (prices === null) errs.price = d.price.trim() ? '가격은 숫자로 입력하세요. (예: 27, 45,000, 여러 개는 53 / 64)' : '단가를 입력하세요.';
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
      workLocation: d.workLocation.trim(),
      // 작업지 하문 + 경로 빈칸 → 하문-인천
      route: routeOf({ workLocation: d.workLocation, route: d.route.trim().replace(/\s*[-~→>]\s*/g, '-') }),
      currency: d.currency,
      price: prices![0],
      extraPrices: prices!.slice(1),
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
                <input id="in-no" className="input" value={d.stoneNumber} placeholder="예: 602, 636" inputMode="text" onChange={(e) => setStone('stoneNumber', e.target.value)} />
              </div>
              <div>
                <label className="field-label" htmlFor="in-name">석종이름</label>
                <input id="in-name" className="input" value={d.stoneName} placeholder="예: 포천석, 스틸그레이" onChange={(e) => setStone('stoneName', e.target.value)} />
              </div>
            </div>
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

          <ChipField fieldId="f-vendor" label="거래처" options={[]} groups={vendorGroups} value={d.vendor} onChange={(v) => set('vendor', v)} custom error={errors.vendor} />

          <ChipField label="마감" options={allFinishes()} value={d.finish} onChange={(v) => set('finish', v)} multi onAdd={addCustomFinish} />
          <ChipField label="두께" options={THICKNESSES} value={d.thickness} onChange={(v) => set('thickness', v)} custom />
          <ChipField label="구분" options={STONE_TYPES} value={d.stoneType} onChange={(v) => set('stoneType', v)} />
          <ChipField label="규격 (W)" options={WIDTHS} value={d.width} onChange={(v) => set('width', v)} custom />
          {showRepair && <ChipField label="보수" options={REPAIRS} value={d.repair} onChange={(v) => set('repair', v)} />}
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
            <input
              className="input"
              aria-label="단가"
              autoFocus={mode === 'update'}
              inputMode="decimal"
              value={d.price}
              placeholder="예: 27, 45,000 · 여러 단가는 53 / 64 / 74.5"
              onChange={(e) => set('price', e.target.value)}
            />
            {pricePreview && <div className="price-preview">저장값: {pricePreview}</div>}
            <div className="field-hint-line">길이 구간별·보수 여부처럼 단가가 여러 개면 「/」로 나눠 입력하고, 구분은 메모에 적어 주세요. 최저가 비교는 첫 번째 단가로 합니다.</div>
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
