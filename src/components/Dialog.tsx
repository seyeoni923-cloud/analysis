import { useEffect, useRef, useState } from 'react';

/**
 * 앱 내 확인/알림 다이얼로그.
 * window.confirm/alert 대신 사용 → claude.ai 미리보기(샌드박스 iframe)에서도 동작하고 iOS에서 디자인이 일관됨.
 * 사용: `if (!(await confirmDialog('삭제할까요?', { danger: true }))) return;`
 */

interface DialogOptions {
  title?: string;
  okText?: string;
  cancelText?: string;
  danger?: boolean;
}

interface DialogRequest extends DialogOptions {
  kind: 'confirm' | 'alert';
  message: string;
  resolve: (ok: boolean) => void;
}

let push: ((req: DialogRequest) => void) | null = null;

function open(req: Omit<DialogRequest, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => {
    if (!push) {
      // 호스트가 아직 없으면 브라우저 기본창으로 대체
      resolve(req.kind === 'confirm' ? window.confirm(req.message) : (window.alert(req.message), true));
      return;
    }
    push({ ...req, resolve });
  });
}

export function confirmDialog(message: string, opts: DialogOptions = {}): Promise<boolean> {
  return open({ kind: 'confirm', message, ...opts });
}

export function alertDialog(message: string, opts: DialogOptions = {}): Promise<void> {
  return open({ kind: 'alert', message, ...opts }).then(() => undefined);
}

export function DialogHost() {
  const [queue, setQueue] = useState<DialogRequest[]>([]);
  const okRef = useRef<HTMLButtonElement>(null);
  const cur = queue[0];

  useEffect(() => {
    push = (req) => setQueue((q) => [...q, req]);
    return () => {
      push = null;
    };
  }, []);

  useEffect(() => {
    if (cur) okRef.current?.focus();
  }, [cur]);

  if (!cur) return null;

  const close = (ok: boolean) => {
    cur.resolve(ok);
    setQueue((q) => q.slice(1));
  };

  return (
    <div
      className="overlay dlg-overlay"
      onClick={(e) => e.target === e.currentTarget && close(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') close(false);
      }}
    >
      <div className="dlg" role="alertdialog" aria-modal="true" aria-labelledby="dlg-msg">
        {cur.title && <h2 className="dlg-title">{cur.title}</h2>}
        <p id="dlg-msg" className="dlg-msg">{cur.message}</p>
        <div className="dlg-actions">
          {cur.kind === 'confirm' && (
            <button type="button" className="btn-outline" onClick={() => close(false)}>
              {cur.cancelText ?? '취소'}
            </button>
          )}
          <button
            ref={okRef}
            type="button"
            className={cur.danger ? 'btn-danger solid' : 'btn-primary'}
            onClick={() => close(true)}
          >
            {cur.okText ?? '확인'}
          </button>
        </div>
      </div>
    </div>
  );
}
