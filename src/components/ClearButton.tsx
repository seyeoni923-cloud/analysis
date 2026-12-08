// 입력칸 × 지우기 버튼 (2026-12-08). 글자를 넣고 있는 입력칸 오른쪽 끝에 × 하나를 띄움.
// - 버튼은 화면에 하나만 두고 position: fixed로 포커스된 칸을 따라감
// - React 제어 입력이라 native setter로 값을 바꾸고 input 이벤트를 보냄 → onChange가 그대로 동작
// - 누를 때 포커스가 빠지지 않게 pointerdown/mousedown 기본 동작 막음
// - 칸이 하단 바 등에 가려지면 숨김 (elementFromPoint)
// - 날짜 칸을 누르면 데스크톱에서도 달력이 바로 뜨게 showPicker 시도
import { useEffect, useRef } from 'react';

const SKIP = new Set(['date', 'checkbox', 'radio', 'file', 'hidden', 'range', 'color', 'button', 'submit']);
type Field = HTMLInputElement | HTMLTextAreaElement;

function clearable(el: EventTarget | null): el is Field {
  if (el instanceof HTMLInputElement) return !SKIP.has((el.type || 'text').toLowerCase()) && !el.readOnly && !el.disabled;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  return false;
}

export default function ClearButton() {
  const btn = useRef<HTMLButtonElement>(null);
  const cur = useRef<Field | null>(null);

  useEffect(() => {
    const b = btn.current!;
    const place = () => {
      const el = cur.current;
      b.style.display = 'none';
      if (!el || !document.body.contains(el) || !el.value) return;
      const r = el.getBoundingClientRect();
      if (r.width === 0) return;
      const hit = document.elementFromPoint(r.right - 20, r.top + Math.min(r.height / 2, 20));
      if (!hit || !(hit === el || el.contains(hit))) return;
      const top = el instanceof HTMLTextAreaElement ? r.top + 6 : r.top + (r.height - 30) / 2;
      b.style.left = r.right - 34 + 'px';
      b.style.top = top + 'px';
      b.style.display = 'block';
    };
    const onFocusIn = (e: FocusEvent) => {
      cur.current = clearable(e.target) ? e.target : null;
      place();
    };
    const onFocusOut = () =>
      window.setTimeout(() => {
        if (document.activeElement !== cur.current) {
          cur.current = null;
          place();
        }
      }, 150);
    const onInput = (e: Event) => e.target === cur.current && place();
    const onClickDate = (e: MouseEvent) => {
      const t = e.target as HTMLInputElement & { showPicker?: () => void };
      if (t?.tagName === 'INPUT' && t.type === 'date' && t.showPicker) {
        try {
          t.showPicker();
        } catch {
          /* 미리보기 등에서 막히면 기본 동작 */
        }
      }
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('input', onInput, true);
    document.addEventListener('scroll', place, true);
    document.addEventListener('click', onClickDate, true);
    window.addEventListener('resize', place);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', place);
    vv?.addEventListener('scroll', place);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('scroll', place, true);
      document.removeEventListener('click', onClickDate, true);
      window.removeEventListener('resize', place);
      vv?.removeEventListener('resize', place);
      vv?.removeEventListener('scroll', place);
    };
  }, []);

  const keep = (e: React.SyntheticEvent) => e.preventDefault();
  return (
    <button
      ref={btn}
      id="clr-x"
      type="button"
      aria-label="지우기"
      onPointerDown={keep}
      onMouseDown={keep}
      onClick={(e) => {
        e.preventDefault();
        const el = cur.current;
        if (!el) return;
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, '');
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.focus();
        btn.current!.style.display = 'none';
      }}
    >
      ×
    </button>
  );
}
