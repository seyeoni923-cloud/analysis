import { useState } from 'react';
import { addCustomColor, allColors } from '../options';
import { alertDialog } from './Dialog';

/** 고를 수 있는 색 견본 (컬러 추가 시) */
const PALETTE = ['#1f2328', '#4b5563', '#9aa3ae', '#d1d5db', '#f5f0e6', '#e8dcc4', '#c8a97e', '#8b5e3c', '#5b3a29', '#f5c518', '#f47b20', '#d92d20', '#f4a3c0', '#7c3aed', '#2563eb', '#0e7490', '#15803d', '#84cc16'];

interface Props {
  value: string;
  onChange: (v: string) => void;
}

/** 컬러 선택 + 앱 안에서 새 컬러 추가 */
export default function ColorField({ value, onChange }: Props) {
  const [ver, setVer] = useState(0); // 컬러 추가 후 다시 그리기
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [hex, setHex] = useState(PALETTE[5]);
  const colors = allColors();
  const unknown = value && !colors.some((c) => c.value === value) ? value : '';

  async function add() {
    const n = name.trim();
    if (!n) return alertDialog('컬러 이름을 입력하세요. (예: 베이지, 브라운)');
    if (!addCustomColor(n, hex)) return alertDialog(`「${n}」은(는) 기본 컬러에 이미 있습니다.`);
    onChange(n);
    setAdding(false);
    setName('');
    setVer(ver + 1);
  }

  return (
    <div className="field">
      <div className="field-label">컬러</div>
      <div className="chips" role="group" aria-label="컬러">
        {colors.map((c) => {
          const on = value === c.value;
          return (
            <button key={c.value} type="button" className={'chip color-chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => onChange(on ? '' : c.value)}>
              <span className="dot" style={{ background: c.hex }} />
              {c.label}
            </button>
          );
        })}
        {unknown && (
          <button type="button" className="chip color-chip on" aria-pressed onClick={() => onChange('')}>
            <span className="dot" />
            {unknown}
          </button>
        )}
        {!adding && (
          <button type="button" className="chip add-chip" onClick={() => setAdding(true)}>
            ＋ 컬러 추가
          </button>
        )}
      </div>
      {adding && (
        <div className="color-add">
          <input className="input" value={name} placeholder="새 컬러 이름 (예: 베이지)" autoFocus onChange={(e) => setName(e.target.value)} />
          <div className="color-add-palette">
            {PALETTE.map((p) => (
              <button key={p} type="button" className={'swatch' + (hex === p ? ' on' : '')} style={{ background: p }} aria-label={p} aria-pressed={hex === p} onClick={() => setHex(p)} />
            ))}
            <label className={'swatch pick' + (PALETTE.includes(hex) ? '' : ' on')} style={PALETTE.includes(hex) ? undefined : { background: hex }} title="직접 고르기">
              {PALETTE.includes(hex) && '…'}
              <input type="color" value={hex} onChange={(e) => setHex(e.target.value)} />
            </label>
          </div>
          <div className="color-add-actions">
            <span className="color-add-preview">
              <span className="dot" style={{ background: hex }} />
              {name.trim() || '미리보기'}
            </span>
            <button type="button" className="btn-ghost sm" onClick={() => setAdding(false)}>취소</button>
            <button type="button" className="btn-primary sm" onClick={add}>추가</button>
          </div>
        </div>
      )}
    </div>
  );
}
