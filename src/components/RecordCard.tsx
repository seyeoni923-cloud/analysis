import type { StonePriceRecord } from '../types';
import { qtyUnitLabel, vendorColor } from '../options';
import { formatPrice, formatRecordAmount, splitFinish, unitCaption, widthSubs } from '../utils';

interface Props {
  r: StonePriceRecord; // 이 흐름의 최신 기록
  /** 같은 흐름(석종이름+두께+마감)의 단가 기록 전체(최신순, r 포함). 2건 이상이면 「단가 흐름」 표시 */
  history: StonePriceRecord[];
  /** 이 카드(같은 돌)의 기록 전체 — 규격(W) 하위 줄 계산용 */
  card: StonePriceRecord[];
  /** 하위 줄의 「업데이트」: 그 규격 기록 기준으로 업데이트 */
  onUpdateSub: (rec: StonePriceRecord) => void;
  lowest: boolean;
  open: boolean;
  onToggle: () => void;
  onUpdate: () => void;
  onEdit: (rec: StonePriceRecord) => void;
  onCopy: () => void;
  onDelete: (rec: StonePriceRecord) => void;
  onBuy: () => void;
}

/** 단가 변화: 오르면 ▲(빨강), 내리면 ▼(초록). 금액은 대표 단가 기준 */
function Delta({ now, prev }: { now: StonePriceRecord; prev: StonePriceRecord }) {
  const d = Math.round((now.price - prev.price) * 1000) / 1000;
  if (d === 0) return <span className="delta same">변동 없음</span>;
  const up = d > 0;
  return (
    <span className={'delta ' + (up ? 'up' : 'down')}>
      {up ? '▲' : '▼'} {formatPrice(Math.abs(d), now.currency)}
    </span>
  );
}

/** 오래된 → 최신 순으로 점을 잇는 작은 그래프 */
function Spark({ list }: { list: StonePriceRecord[] }) {
  const pts = [...list].reverse();
  const W = 260;
  const H = 54;
  const pad = 8;
  const vals = pts.map((p) => p.price);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const x = (i: number) => pad + (pts.length === 1 ? (W - pad * 2) / 2 : (i * (W - pad * 2)) / (pts.length - 1));
  const y = (v: number) => (max === min ? H / 2 : pad + ((max - v) * (H - pad * 2)) / (max - min));
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.price).toFixed(1)}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="단가 흐름 그래프">
      <path d={d} fill="none" stroke="var(--blue)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      {pts.map((p, i) => (
        <circle key={p.id} cx={x(i)} cy={y(p.price)} r={i === pts.length - 1 ? 4 : 3} fill={i === pts.length - 1 ? 'var(--blue)' : '#fff'} stroke="var(--blue)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

export default function RecordCard({ r, history, card, onUpdateSub, lowest, open, onToggle, onUpdate, onEdit, onCopy, onDelete, onBuy }: Props) {
  const strip = vendorColor(r.vendor); // 왼쪽 색 띠 = 거래처 색
  const sub = [r.workLocation, r.route].filter(Boolean).join(' · ');
  // 마감은 하나씩 작은 태그로, 두께·W는 글자로
  const finishes = splitFinish(r.finish);
  const specRest = [r.thickness, r.width, r.repair].filter(Boolean).join(' · ');
  // 대표와 다른 규격(W)은 카드 안 한 줄씩: └ 800W  $58  ▼$2  26.12.05
  const subs = widthSubs(r, card);
  const prev = history[history.findIndex((h) => h.id === r.id) + 1];

  return (
    <div className={'pcard' + (open ? ' open' : '')} style={{ ['--strip' as string]: strip }}>
      <div className="pcard-top">
        <div className="pcard-sub">
          <b className="pcard-vendor" style={{ color: strip }}>{r.vendor}</b>
          {sub && ' · ' + sub}
          {lowest && <span className="lowest"> · ★ 최저가</span>}
        </div>
        <button type="button" className="caret" aria-expanded={open} aria-label={open ? '상세 닫기' : '상세 보기'} onClick={onToggle}>
          <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
            <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      {/* 두 줄 맞춤: 윗줄 두께·폭 ↔ 단가 / 아랫줄 마감 태그 ↔ 단위 */}
      <div className="pcard-main" onClick={onToggle}>
        <div className="pcard-spec">{specRest || (finishes.length ? <span className="fin-tags">{finishes.map((f) => (
            <span key={f} className="fin-tag">
              {f}
            </span>
          ))}</span> : '규격 미입력')}</div>
        <div className="pcard-price">{formatRecordAmount(r)}</div>
        <div className="fin-tags">{specRest && finishes.map((f) => (
            <span key={f} className="fin-tag">
              {f}
            </span>
          ))}</div>
        <div className="pcard-unit">{unitCaption(r.priceUnit)}</div>
      </div>
      {prev && (
        <div className="pcard-trend" onClick={onToggle}>
          <span>
            {r.date.slice(2).replace(/-/g, '.')} 견적 · 이전 {formatPrice(prev.price, prev.currency)}
          </span>
          <Delta now={r} prev={prev} />
        </div>
      )}

      {subs.length > 0 && (
        <div className="pcard-subs">
          {subs.map((x) => (
            <div key={x.w} className="psub">
              <span className="psub-w">{x.w}</span>
              <span className="psub-price">
                {formatRecordAmount(x.now)}
                {x.now.priceUnit !== r.priceUnit && <small> {unitCaption(x.now.priceUnit)}</small>}
              </span>
              <span className="psub-delta">{x.prev ? <Delta now={x.now} prev={x.prev} /> : null}</span>
              <span className="psub-date">{x.now.date.slice(2).replace(/-/g, '.')}</span>
              {open && (
                <span className="psub-act">
                  <button type="button" className="link sm" onClick={() => onUpdateSub(x.now)}>업데이트</button>
                  <button type="button" className="link sm" onClick={() => onEdit(x.now)}>수정</button>
                  <button type="button" className="link sm danger" onClick={() => onDelete(x.now)}>삭제</button>
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {open && (
        <div className="pcard-detail">
          <dl>
            <dt>견적일</dt>
            <dd>{r.date}</dd>
            {r.stoneType && (<><dt>구분</dt><dd>{r.stoneType}</dd></>)}
            {r.color && (<><dt>컬러</dt><dd>{r.color}</dd></>)}
            {r.quotationCompany && (<><dt>견적문의</dt><dd>{r.quotationCompany}</dd></>)}
            {r.quantity != null && (<><dt>물량</dt><dd>{r.quantity.toLocaleString('ko-KR')} {qtyUnitLabel(r.quantityUnit)}</dd></>)}
            {r.memo && (<><dt>메모</dt><dd className="pre">{r.memo}</dd></>)}
          </dl>

          {history.length > 1 && (
            <div className="flow">
              <div className="flow-head">단가 흐름 <span>{unitCaption(r.priceUnit)} · {history.length}회 견적</span></div>
              <Spark list={history} />
              <ul className="flow-list">
                {history.map((h, i) => (
                  <li key={h.id} className={h.id === r.id ? 'now' : ''}>
                    <span className="flow-date">
                      {h.date}
                    </span>
                    <span className="flow-price">{formatRecordAmount(h)}{h.priceUnit !== r.priceUnit && <small> {unitCaption(h.priceUnit)}</small>}</span>
                    <span className="flow-delta">{history[i + 1] ? <Delta now={h} prev={history[i + 1]} /> : <span className="delta same">처음</span>}</span>
                    {h.id !== r.id && (
                      <span className="flow-act">
                        <button type="button" className="link sm" onClick={() => onEdit(h)}>수정</button>
                        <button type="button" className="link sm danger" onClick={() => onDelete(h)}>삭제</button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <button type="button" className="btn-primary block buy-btn" onClick={onBuy}>구매원가 계산하기</button>
          <div className="pcard-actions">
            <button type="button" className="btn-outline sm strong" onClick={onUpdate}>단가 업데이트</button>
            <button type="button" className="btn-outline sm" onClick={() => onEdit(r)}>수정</button>
            <button type="button" className="btn-outline sm" onClick={onCopy}>복사해서 추가</button>
            <button type="button" className="btn-danger sm" onClick={() => onDelete(r)}>삭제</button>
          </div>
        </div>
      )}
    </div>
  );
}
