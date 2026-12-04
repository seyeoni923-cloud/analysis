import { useId } from 'react';
import { splitFinish } from '../utils';

interface Props {
  label: string;
  options: { value: string; label?: string }[] | string[];
  value: string;
  onChange: (v: string) => void;
  /** 직접 입력칸 표시 */
  custom?: boolean;
  /** 복수 선택 ("/"로 연결) */
  multi?: boolean;
  /** 선택 해제 불가 (통화/단위) */
  required?: boolean;
  error?: string;
  placeholder?: string;
  inputMode?: 'text' | 'decimal' | 'numeric';
  fieldId?: string;
  /** 칩을 이름 붙인 줄로 나눠 표시 (예: 수입 / 국내). 주면 options 대신 사용 */
  groups?: { label: string; options: string[] }[];
}

export default function ChipField({ label, options, value, onChange, custom, multi, required, error, placeholder, fieldId, groups }: Props) {
  const id = useId();
  const opts = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : { value: o.value, label: o.label ?? o.value }));
  const selected = multi ? splitFinish(value) : [value];

  const toggle = (v: string) => {
    if (multi) {
      const cur = splitFinish(value);
      const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
      onChange(next.join('/'));
    } else if (value === v) {
      if (!required) onChange('');
    } else onChange(v);
  };

  return (
    <div className={'field' + (error ? ' has-error' : '')} id={fieldId}>
      <div className="field-label" id={id}>
        {label}
        {multi && <span className="field-hint">복수 선택 가능</span>}
      </div>
      {groups ? (
        groups.map((g) => (
          <div key={g.label} className="chip-group">
            <span className="chip-group-label">{g.label}</span>
            <div className="chips" role="group" aria-label={`${label} ${g.label}`}>
              {g.options.map((o) => {
                const on = selected.includes(o);
                return (
                  <button key={o} type="button" className={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => toggle(o)}>
                    {o}
                  </button>
                );
              })}
            </div>
          </div>
        ))
      ) : (
        <div className="chips" role="group" aria-labelledby={id}>
          {opts.map((o) => {
            const on = selected.includes(o.value);
            return (
              <button key={o.value} type="button" className={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => toggle(o.value)}>
                {o.label}
              </button>
            );
          })}
        </div>
      )}
      {custom && (
        <input
          className="input"
          aria-labelledby={id}
          value={value}
          placeholder={placeholder ?? '직접 입력 또는 위에서 선택'}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="off"
        />
      )}
      {error && <div className="field-error">{error}</div>}
    </div>
  );
}
