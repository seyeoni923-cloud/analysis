import { useEffect } from 'react';
import type { StonePriceRecord } from '../types';
import { formatPrice, formatRecordPrice } from '../utils';

/**
 * 단가표 → 석재 구매원가 계산기(calc.html) 연결.
 * 「이 석재로 구매원가 계산」을 누르면 석재 정보(두께·단가·단위·폭·도착 항구·항목명)를 채운 계산기가 열리고,
 * 수량 칸만 비워 둔다(사용자가 계산기에서 입력). 단가가 여러 개인 기록만 이 시트에서 단가를 먼저 고른다.
 * 넘기는 방식: calc.html#buy=<JSON>. 받는 코드는 public/calc.html 맨 아래.
 */

export interface BuyPayload {
  v: 2;
  name: string; // 항목명 "602 포천석 · 신영석재"
  spec: string; // "30T 버너 W800"
  route: string;
  thickness: number | null; // mm. 모르면 null → 계산기 기본값 유지
  priceUnit: 'hebe' | 'meter' | 'each';
  price: number; // USD
  width: number | null; // mm
  port: string; // 인천/평택/광주 또는 ''
}

const UNIT_MAP = { M2: 'hebe', M: 'meter', EA: 'each' } as const;

/** "30T" → 30, "40-50T" → 45, "" → null */
export function parseThicknessMm(t: string): number | null {
  const nums = (t.match(/\d+(\.\d+)?/g) ?? []).map(Number);
  if (!nums.length) return null;
  return nums.length > 1 ? (nums[0] + nums[1]) / 2 : nums[0];
}
/** "W800" → 800, "500각" → 500 */
function parseWidthMm(w: string): number | null {
  const m = w.match(/\d+/);
  return m ? Number(m[0]) : null;
}
/** 운송 경로 "하문-인천" → 계산기 도착 항구 */
function portFromRoute(route: string): string {
  const dest = route.split('-').pop() ?? '';
  return ['인천', '평택', '광주'].find((p) => dest.includes(p)) ?? '';
}

/** 계산기로 넘길 수 있는 단가인지 (달러 + 헤베/미터/개당) */
export function canBuy(r: StonePriceRecord): boolean {
  return r.currency === 'USD' && r.priceUnit in UNIT_MAP;
}

export function buyUrl(r: StonePriceRecord, price: number): string {
  const p: BuyPayload = {
    v: 2,
    name: [[r.stoneNumber, r.stoneName].filter(Boolean).join(' '), r.vendor].filter(Boolean).join(' · '),
    spec: [r.thickness, r.finish, r.width].filter(Boolean).join(' '),
    route: r.route ?? '',
    thickness: parseThicknessMm(r.thickness),
    priceUnit: UNIT_MAP[r.priceUnit as keyof typeof UNIT_MAP],
    price,
    width: parseWidthMm(r.width),
    port: portFromRoute(r.route ?? ''),
  };
  return './calc.html#buy=' + encodeURIComponent(JSON.stringify(p));
}

/** 단가가 여러 개인 기록에서 어느 단가로 살지 고르는 작은 시트 */
export default function PricePickSheet({ r, onClose }: { r: StonePriceRecord; onClose: () => void }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  const prices = [r.price, ...(r.extraPrices ?? [])];
  const title = [r.stoneNumber, r.stoneName].filter(Boolean).join(' ');

  return (
    <div className="overlay dlg-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dlg" role="dialog" aria-modal="true" aria-label="구매 단가 선택">
        <h2 className="dlg-title">어느 단가로 계산할까요?</h2>
        <p className="dlg-msg">
          {title} · {r.vendor} · {formatRecordPrice(r)}
          {r.memo && (
            <>
              <br />
              <span className="pick-memo">{r.memo}</span>
            </>
          )}
        </p>
        <div className="pick-list">
          {prices.map((p, i) => (
            <a key={i} className="btn-primary pick-btn" href={buyUrl(r, p)}>
              {formatPrice(p, 'USD', r.priceUnit)}
            </a>
          ))}
        </div>
        <div className="dlg-actions">
          <button type="button" className="btn-outline" onClick={onClose}>
            취소
          </button>
        </div>
      </div>
    </div>
  );
}
