/**
 * OWNER: wallet. NMI's card fields (Collect.js, inline) inside the Add funds sheet. The card number,
 * expiry and CVV are typed into NMI's frames, never into this page; `tokenize()` turns them into a
 * single-use token that the API charges (POST /wallet/deposits/:id/pay).
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { CardForm } from '../../api/types';

interface CollectJsResponse {
  token?: string;
  card?: { number?: string; type?: string };
}

interface CollectJs {
  configure(options: Record<string, unknown>): void;
  startPaymentRequest(): void;
}

declare global {
  interface Window {
    CollectJS?: CollectJs;
  }
}

export interface CardFieldsHandle {
  /** Resolves with a single-use token, or rejects with a message for the user. */
  tokenize(): Promise<string>;
}

let loaded: { key: string; promise: Promise<CollectJs> } | null = null;

/** Collect.js reads its tokenization key from its own script tag, so it is loaded once per key. */
function loadCollectJs(form: CardForm): Promise<CollectJs> {
  if (loaded?.key === form.tokenizationKey) return loaded.promise;
  const promise = new Promise<CollectJs>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = form.scriptUrl;
    script.dataset.tokenizationKey = form.tokenizationKey;
    script.async = true;
    script.onload = () => (window.CollectJS ? resolve(window.CollectJS) : reject(new Error('The card form did not load')));
    script.onerror = () => {
      loaded = null;
      script.remove();
      reject(new Error('The card form did not load. Check your connection and try again.'));
    };
    document.head.appendChild(script);
  });
  loaded = { key: form.tokenizationKey, promise };
  return promise;
}

const css = (dark: boolean) => ({
  color: dark ? '#f5f5f5' : '#111111',
  'background-color': 'transparent',
  'font-size': '17px',
  'font-family': '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  border: 'none',
  outline: 'none',
  padding: '0',
});

export const CardFields = forwardRef<CardFieldsHandle, { form: CardForm; disabled?: boolean }>(function CardFields({ form, disabled }, ref) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<{ resolve: (t: string) => void; reject: (e: Error) => void } | null>(null);
  const valid = useRef<Record<string, boolean>>({});

  useEffect(() => {
    let alive = true;
    const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    loadCollectJs(form)
      .then((collect) => {
        if (!alive) return;
        collect.configure({
          variant: 'inline',
          // Our own button calls startPaymentRequest(); no element of Collect's own is wired up.
          paymentSelector: '#collectjs-unused-pay-button',
          customCss: css(dark),
          invalidCss: { color: '#e5484d' },
          placeholderCss: { color: dark ? '#8a8a8a' : '#8a8a8a' },
          fields: {
            ccnumber: { selector: '#card-number', title: 'Card number', placeholder: 'Card number' },
            ccexp: { selector: '#card-exp', title: 'Expiry', placeholder: 'MM / YY' },
            cvv: { display: 'show', selector: '#card-cvv', title: 'CVV', placeholder: 'CVV' },
          },
          fieldsAvailableCallback: () => alive && setReady(true),
          validationCallback: (field: string, ok: boolean) => {
            valid.current[field] = ok;
          },
          timeoutDuration: 15000,
          timeoutCallback: () => {
            pending.current?.reject(new Error('The card check timed out. Try again.'));
            pending.current = null;
          },
          callback: (res: CollectJsResponse) => {
            if (res.token) pending.current?.resolve(res.token);
            else pending.current?.reject(new Error('Check your card details.'));
            pending.current = null;
          },
        });
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [form]);

  useImperativeHandle(ref, () => ({
    tokenize: () =>
      new Promise<string>((resolve, reject) => {
        const collect = window.CollectJS;
        if (!collect || !ready) return reject(new Error('The card form is still loading.'));
        if (Object.values(valid.current).some((ok) => !ok)) return reject(new Error('Check your card details.'));
        pending.current = { resolve, reject };
        collect.startPaymentRequest();
      }),
  }));

  return (
    <div className={`card-fields${disabled ? ' disabled' : ''}`} aria-busy={!ready}>
      <div className="card-field" id="card-number" />
      <div className="card-fields-row">
        <div className="card-field" id="card-exp" />
        <div className="card-field" id="card-cvv" />
      </div>
      {!ready && !error && <span className="spinner card-fields-spinner" aria-label="Loading card form" />}
      {error && (
        <p className="ios-sheet-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
});
