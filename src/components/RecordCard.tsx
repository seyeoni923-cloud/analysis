import type { StonePriceRecord } from '../types';
import { qtyUnitLabel, vendorColor } from '../options';
import { useState } from 'react';
import { W6, gradeOf, routeKey, routeName, formatPrice, formatRecordAmount, priceTiers, splitFinish, unitCaption, widthGroups, widthText } from '../utils';

interface Props {
  /** 카드 대표 기록 (600W 최신, 없으면 최신) */
  r: StonePriceRecord;
  /** 이 카드(같은 돌)의 기록 전체 — 규격(W) 탭 계산용 */
  card: StonePriceRecord[];
  /** 기록의 단가 흐름(같은 카드 조건 + 같은 W, 최신순). 2건 이상이면 「단가 흐름」 표시 */
  flowOf: (rec: StonePriceRecord) => StonePriceRecord[];
  /** 최저가 기록 id (같은 두께·규격·마감·항로끼리) */
  lowest: Set<string>;
  open: boolean;
  onToggle: () => void;
  /** 아래 버튼들은 지금 고른 규격의 기록 기준 */
  onUpdate: (rec: StonePriceRecord) => void;
  onEdit: (rec: StonePriceRecord) => void;
  onCopy: (rec: StonePriceRecord) => void;
  onDelete: (rec: StonePriceRecord) => void;
  onBuy: (rec: StonePriceRecord) => void;
  /** 규격 필터로 고른 규격: 그 탭을 먼저 보여 줌 */
  prefW?: string;
  /** 검색에 맞은 종류 탭을 먼저 */
  prefG?: string;
}

/** 단가 변화: 오르면 ▲(빨강), 내리면 ▼(초록) */
function DeltaNum({ now, prev, currency }: { now: number; prev: number; currency: StonePriceRecord['currency'] }) {
  const d = Math.round((now - prev) * 1000) / 1000;
  if (d === 0) return <span className="delta same">변동 없음</span>;
  const up = d > 0;
  return (
    <span className={'delta ' + (up ? 'up' : 'down')}>
      {up ? '▲' : '▼'} {formatPrice(Math.abs(d), currency)}
    </span>
  );
}

/** 그래프 점: 기록 + 그 구간 단가 (최신순) */
interface Pt {
  rec: StonePriceRecord;
  price: number;
}

/** 오래된 → 최신 순으로 점을 잇는 작은 그래프 */
function Spark({ list }: { list: Pt[] }) {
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
        <circle key={p.rec.id} cx={x(i)} cy={y(p.price)} r={i === pts.length - 1 ? 4 : 3} fill={i === pts.length - 1 ? 'var(--blue)' : '#fff'} stroke="var(--blue)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

export default function RecordCard({ r: rep0, card: cardAll, flowOf, lowest, open, onToggle, onUpdate, onEdit, onCopy, onDelete, onBuy, prefW, prefG }: Props) {
  // 규격(W) 탭: 고른 규격으로 카드 전체(단가·이전 대비·그래프·계산·업데이트)가 바뀜
  // 항로 탭: 고른 규격 안에서 작업지·경로별. 항로가 다르면 단가·그래프·변동도 따로
  // 종류 탭(탄블랙 A·B·J 등): 가장 바깥. 고른 종류의 기록만으로 아래 탭·단가가 바뀜
  const grades = [...new Set(cardAll.map(gradeOf))].sort((a, b) => Number(a === '') - Number(b === '') || a.localeCompare(b));
  const [selG, setSelG] = useState(prefG ?? gradeOf(rep0));
  const card = cardAll.filter((x) => gradeOf(x) === selG).length ? cardAll.filter((x) => gradeOf(x) === selG) : cardAll;
  const newestOf = (list: StonePriceRecord[]) => [...list].sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt))[0];
  const rep = card.includes(rep0) ? rep0 : newestOf(card);
  const [selR, setSelR] = useState(routeKey(rep));
  const inRoute = card.filter((x) => routeKey(x) === selR);
  const groupsAll = widthGroups(card);
  // 규격 탭 단가는 고른 항로 기준 (그 항로에 없으면 그 규격의 최신)
  const groups = groupsAll.map((x) => ({ ...x, now: widthGroups(inRoute).find((y) => y.w === x.w)?.now ?? x.now }));
  const [selW, setSelW] = useState(() => (prefW && card.find((x) => W6(x).split('/').includes(prefW)) ? W6(card.find((x) => W6(x).split('/').includes(prefW))!) : W6(rep)));
  const g = groups.find((x) => x.w === selW) ?? groups.find((x) => x.w === W6(rep)) ?? groups[0];
  const routes = (() => {
    const m = new Map<string, StonePriceRecord>();
    for (const x of [...card].sort((a, b) => b.date.localeCompare(a.date)))
      if (W6(x) === g.w && !m.has(routeKey(x))) m.set(routeKey(x), x);
    return [...m.entries()].map(([k, now]) => ({ k, now }));
  })();
  const rt = routes.find((x) => x.k === selR) ?? routes.find((x) => x.now.id === g.now.id) ?? routes[0];
  const r = rt?.now ?? g?.now ?? rep;
  const history = flowOf(r);
  const strip = vendorColor(r.vendor); // 왼쪽 색 띠 = 거래처 색
  // 항로 탭이 모두 같은 작업지면 작업지는 위에 한 번만, 탭에는 경로만
  const sameWork = routes.length > 1 && routes.every((x) => x.now.workLocation.trim() === routes[0].now.workLocation.trim()) ? routes[0].now.workLocation.trim() : '';
  const sub = routes.length > 1 ? sameWork : [r.workLocation, r.route].filter(Boolean).join(' · ');
  const tabName = (x: StonePriceRecord) => (sameWork ? x.route.trim() || sameWork : routeName(x));
  // 마감은 하나씩 작은 태그로, 두께·W는 글자로
  const finishes = splitFinish(r.finish);
  const specRest = [grades.length === 1 && gradeOf(r) ? '종류 ' + gradeOf(r) : '', r.thickness, widthText(groups.length > 1 ? W6(r) : r.width), r.repair, r.product === '반제' ? '반제' : ''].filter(Boolean).join(' · ');
  // 길이 구간 탭: 이 흐름(같은 규격)의 기록들에 나온 구간 전체. 최근 견적에 없는 구간은 마지막 받은 단가
  const upto = history.slice(Math.max(0, history.findIndex((h) => h.id === r.id))); // r과 그 이전 기록
  const tierMap = new Map<string, { key: string; label: string; pts: Pt[] }>();
  for (const h of upto)
    for (const t of priceTiers(h)) {
      if (!tierMap.has(t.key)) tierMap.set(t.key, { key: t.key, label: t.label, pts: [] });
      tierMap.get(t.key)!.pts.push({ rec: h, price: t.price });
    }
  const tiers = [...tierMap.values()];
  const [selT, setSelT] = useState('');
  const tier = tiers.length > 1 ? tiers.find((t) => t.key === selT) ?? tiers[0] : null;
  // 그래프·변동에 쓰는 점: 구간이 있으면 그 구간, 없으면 대표 단가
  const pts: Pt[] = tier ? tier.pts : upto.map((h) => ({ rec: h, price: h.price }));
  const nowPt = pts[0];
  // 3개월(90일) 넘은 견적은 날짜 옆에 「N개월 전」
  const age = nowPt ? Math.floor((Date.now() - new Date(nowPt.rec.date + 'T00:00:00').getTime()) / 86400000) : 0;
  const stale = age >= 90;
  const prevPt = pts[1];

  return (
    <div className={'pcard' + (open ? ' open' : '')} style={{ ['--strip' as string]: strip }}>
      <div className="pcard-top">
        <div className="pcard-sub">
          <b className="pcard-vendor" style={{ color: strip }}>{r.vendor}</b>
          {sub && ' · ' + sub}
          {lowest.has(r.id) && <span className="lowest"> · ★ 최저가</span>}
        </div>
        <button type="button" className="caret" aria-expanded={open} aria-label={open ? '상세 닫기' : '상세 보기'} onClick={onToggle}>
          <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
            <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      {grades.length > 1 && (
        <div className="wtabs" role="tablist" aria-label="종류별 단가">
          {grades.map((k) => {
            const list = cardAll.filter((x) => gradeOf(x) === k);
            const now = newestOf(list);
            return (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={k === selG}
                className={'wtab grade' + (k === selG ? ' on' : '')}
                onClick={() => {
                  setSelG(k);
                  setSelR(routeKey(now));
                  setSelW(W6(now));
                  setSelT('');
                }}
              >
                <b>{k || '기본'}</b> {formatPrice(now.price, now.currency)}
                {list.some((y) => lowest.has(y.id) && flowOf(y)[0]?.id === y.id) && <i className="tab-star">★</i>}
              </button>
            );
          })}
        </div>
      )}
      {groups.length > 1 && (
        <div className="wtabs" role="tablist" aria-label="규격(W)별 단가">
          {groups.map((x) => (
            <button
              key={x.w}
              type="button"
              role="tab"
              aria-selected={x.w === g.w}
              className={'wtab' + (x.w === g.w ? ' on' : '')}
              onClick={() => {
                setSelW(x.w);
                if (!card.some((y) => W6(y) === x.w && routeKey(y) === selR)) setSelR(routeKey(x.now));
              }}
            >
              <b>{widthText(x.w)}</b> {formatPrice(x.now.price, x.now.currency)}{card.some((y) => W6(y) === x.w && lowest.has(y.id) && flowOf(y)[0]?.id === y.id) && <i className="tab-star">★</i>}
            </button>
          ))}
        </div>
      )}
      {routes.length > 1 && (
        <div className="wtabs" role="tablist" aria-label="항로별 단가">
          {routes.map((x) => (
            <button key={x.k} type="button" role="tab" aria-selected={x === rt} className={'wtab' + (x === rt ? ' on' : '')} onClick={() => setSelR(x.k)}>
              <b>{tabName(x.now)}</b> {formatPrice(x.now.price, x.now.currency)}{lowest.has(x.now.id) && <i className="tab-star">★</i>}
            </button>
          ))}
        </div>
      )}
      {tier && (
        <div className="wtabs" role="tablist" aria-label="길이 구간별 단가">
          {tiers.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={t === tier} className={'wtab' + (t === tier ? ' on' : '')} onClick={() => setSelT(t.key)}>
              <b>{t.label}</b> {formatPrice(t.pts[0].price, t.pts[0].rec.currency)}
              {t.pts[0].rec.id !== r.id && <small> · {t.pts[0].rec.date.slice(5).replace('-', '.')}</small>}
            </button>
          ))}
        </div>
      )}
      {/* 두 줄 맞춤: 윗줄 두께·폭 ↔ 단가 / 아랫줄 마감 태그 ↔ 단위 */}
      <div className="pcard-main" onClick={onToggle}>
        <div className="pcard-spec">{specRest || (finishes.length ? <span className="fin-tags">{finishes.map((f) => (
            <span key={f} className="fin-tag">
              {f}
            </span>
          ))}</span> : '규격 미입력')}</div>
        <div className="pcard-price">{tier ? formatPrice(nowPt.price, r.currency) : formatRecordAmount(r)}</div>
        <div className="fin-tags">{specRest && finishes.map((f) => (
            <span key={f} className="fin-tag">
              {f}
            </span>
          ))}</div>
        <div className="pcard-unit">{unitCaption(r.priceUnit)}</div>
      </div>
      {nowPt && (
        <div className="pcard-trend" onClick={onToggle}>
          <span>
            {nowPt.rec.date.slice(2).replace(/-/g, '.')} 견적
            {stale && <em className="stale"> · {Math.floor(age / 30)}개월 전</em>}
            {prevPt && <> · 이전 {formatPrice(prevPt.price, prevPt.rec.currency)}</>}
            {tier && nowPt.rec.id !== r.id && ' · 최근 견적엔 없음'}
          </span>
          {prevPt && <DeltaNum now={nowPt.price} prev={prevPt.price} currency={r.currency} />}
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

          {pts.length > 1 && (
            <div className="flow">
              <div className="flow-head">
                단가 흐름{tier && <em className="flow-tier"> · {tier.label}</em>} <span>{unitCaption(r.priceUnit)} · {pts.length}회 견적</span>
              </div>
              <Spark list={pts} />
              <ul className="flow-list">
                {pts.map((p, i) => (
                  <li key={p.rec.id} className={p.rec.id === r.id ? 'now' : ''}>
                    <span className="flow-date">{p.rec.date}</span>
                    <span className="flow-price">{tier ? formatPrice(p.price, p.rec.currency) : formatRecordAmount(p.rec)}</span>
                    <span className="flow-delta">{pts[i + 1] ? <DeltaNum now={p.price} prev={pts[i + 1].price} currency={p.rec.currency} /> : <span className="delta same">처음</span>}</span>
                    {p.rec.id !== r.id && (
                      <span className="flow-act">
                        <button type="button" className="link sm" onClick={() => onEdit(p.rec)}>수정</button>
                        <button type="button" className="link sm danger" onClick={() => onDelete(p.rec)}>삭제</button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <button type="button" className="btn-primary block buy-btn" onClick={() => onBuy(r)}>구매원가 계산하기</button>
          <div className="pcard-actions">
            <button type="button" className="btn-outline sm strong" onClick={() => onUpdate(r)}>단가 업데이트</button>
            <button type="button" className="btn-outline sm" onClick={() => onEdit(r)}>수정</button>
            <button type="button" className="btn-outline sm" onClick={() => onCopy(r)}>복사해서 추가</button>
            <button type="button" className="btn-danger sm" onClick={() => onDelete(r)}>삭제</button>
          </div>
        </div>
      )}
    </div>
  );
}
