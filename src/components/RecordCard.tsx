import type { StonePriceRecord } from '../types';
import { colorHex } from '../options';
import { formatRecordPrice } from '../utils';

interface Props {
  r: StonePriceRecord;
  lowest: boolean;
  open: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onBuy: () => void;
}

export default function RecordCard({ r, lowest, open, onToggle, onEdit, onCopy, onDelete, onBuy }: Props) {
  const strip = colorHex(r.color) ?? '#1d3b8a';
  const sub = [r.vendor, r.workLocation, r.route].filter(Boolean).join(' · ');
  const spec = [[r.finish.replace(/\//g, '/'), r.thickness].filter(Boolean).join(' '), r.width].filter(Boolean).join(' · ') || '규격 미입력';

  return (
    <div className={'pcard' + (open ? ' open' : '')} style={{ ['--strip' as string]: strip }}>
      <div className="pcard-top">
        <div className="pcard-sub">
          {sub}
          {lowest && <span className="lowest"> · ★ 최저가</span>}
        </div>
        <button type="button" className="caret" aria-expanded={open} aria-label={open ? '상세 닫기' : '상세 보기'} onClick={onToggle}>
          <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
            <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      <div className="pcard-main" onClick={onToggle}>
        <div className="pcard-spec">{spec}</div>
        <div className="pcard-price">{formatRecordPrice(r)}</div>
      </div>

      {open && (
        <div className="pcard-detail">
          <dl>
            <dt>날짜</dt>
            <dd>{r.date}</dd>
            {r.stoneType && (<><dt>구분</dt><dd>{r.stoneType}</dd></>)}
            {r.color && (<><dt>컬러</dt><dd>{r.color}</dd></>)}
            {r.quotationCompany && (<><dt>견적문의</dt><dd>{r.quotationCompany}</dd></>)}
            {r.quantity != null && (<><dt>물량</dt><dd>{r.quantity.toLocaleString('ko-KR')} {r.quantityUnit}</dd></>)}
            {r.memo && (<><dt>메모</dt><dd className="pre">{r.memo}</dd></>)}
          </dl>
          <button type="button" className="btn-primary block buy-btn" onClick={onBuy}>🧮 구매원가 계산하기</button>
          <div className="pcard-actions">
            <button type="button" className="btn-outline sm" onClick={onEdit}>수정</button>
            <button type="button" className="btn-outline sm" onClick={onCopy}>복사해서 추가</button>
            <button type="button" className="btn-danger sm" onClick={onDelete}>삭제</button>
          </div>
        </div>
      )}
    </div>
  );
}
