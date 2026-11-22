/**
 * OWNER: wallet. NMI's card fields (Collect.js, inline) inside the Add funds sheet. The card number,
 * expiry and CVV are typed into NMI's frames, never into this page; `tokenize()` turns them into a
 * single-use token that the API charges (POST /wallet/deposits/:id/pay). The cardholder's name and
 * billing ZIP sit beside them as plain inputs, for the processor's address check.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { CardForm } from '../../api/types';
import { isValidPostalCode } from '../../lib/rules';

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
  /** Resolves with a single-use token (and the typed name and ZIP), or rejects with a message for the user. */
  tokenize(): Promise<CardTokenResult>;
}

export interface CardTokenResult {
  token: string;
  cardholderName: string;
  billingZip: string;
}

/** Collect.js's three fields; each must have reported valid before a token is asked for. */
export const CARD_FIELDS = ['ccnumber', 'ccexp', 'cvv'] as const;
const CHECK_CARD = 'Check your card number, expiry and CVV.';

/** True once every card field has said it is valid (an untouched field hasn't said anything). */
export const cardFieldsValid = (valid: Record<string, boolean>): boolean => CARD_FIELDS.every((f) => valid[f] === true);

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

/** Inside NMI's frames, which are transparent on our dark .card-field (see wallet.css). */
const css = {
  color: '#f2f5f3',
  'background-color': 'transparent',
  'font-size': '17px',
  'font-family': '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  border: 'none',
  outline: 'none',
  padding: '0',
};

export interface CardFieldsProps {
  form: CardForm;
  disabled?: boolean;
  /** Prefills: the legal name and the saved address's ZIP, when there are any. */
  defaultName?: string;
  defaultZip?: string;
}

export const CardFields = forwardRef<CardFieldsHandle, CardFieldsProps>(function CardFields({ form, disabled, defaultName = '', defaultZip = '' }, ref) {
  const [ready, setReady] = useState(false);
  const [name, setName] = useState(defaultName);
  const [zip, setZip] = useState(defaultZip);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<{ resolve: (t: string) => void; reject: (e: Error) => void } | null>(null);
  const valid = useRef<Record<string, boolean>>({});

  useEffect(() => {
    let alive = true;
    loadCollectJs(form)
      .then((collect) => {
        if (!alive) return;
        collect.configure({
          variant: 'inline',
          // Our own button calls startPaymentRequest(); no element of Collect's own is wired up.
          paymentSelector: '#collectjs-unused-pay-button',
          customCss: css,
          invalidCss: { color: '#ff6b6b' },
          placeholderCss: { color: '#8a948e' },
          fields: {
            ccnumber: { selector: '#card-number', title: 'Card number', placeholder: 'Card number' },
            ccexp: { selector: '#card-exp', title: 'Expiry', placeholder: 'MM / YY' },
            cvv: { display: 'show', selector: '#card-cvv', title: 'CVV', placeholder: 'CVV' },
          },
          fieldsAvailableCallback: () => alive && setReady(true),
          validationCallback: (field: string, ok: boolean) => {
            valid.current[field] = ok;
            // Collect.js found a bad field mid-request and won't call back: stop the spinner now.
            if (!ok && pending.current) {
              pending.current.reject(new Error(CHECK_CARD));
              pending.current = null;
            }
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
    tokenize: async () => {
      const collect = window.CollectJS;
      if (!collect || !ready) throw new Error('The card form is still loading.');
      const cardholderName = name.trim().replace(/\s+/g, ' ');
      if (cardholderName.length < 2) throw new Error('Enter the name on the card.');
      if (!isValidPostalCode(zip)) throw new Error('Enter the billing ZIP.');
      // The field typed in last reports on blur, a moment after the tap: give it that moment.
      for (let i = 0; i < 4 && !cardFieldsValid(valid.current); i++) await new Promise((r) => setTimeout(r, 100));
      if (!cardFieldsValid(valid.current)) throw new Error(CHECK_CARD);
      const token = await new Promise<string>((resolve, reject) => {
        pending.current = { resolve, reject };
        collect.startPaymentRequest();
      });
      return { token, cardholderName, billingZip: zip };
    },
  }));

  return (
    <div className={`card-fields${disabled ? ' disabled' : ''}`} aria-busy={!ready}>
      <input
        className="card-field card-input"
        placeholder="Name on card"
        aria-label="Name on card"
        autoComplete="cc-name"
        autoCapitalize="words"
        autoCorrect="off"
        spellCheck={false}
        value={name}
        disabled={disabled}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="card-field" id="card-number" />
      <div className="card-fields-row three">
        <div className="card-field" id="card-exp" />
        <div className="card-field" id="card-cvv" />
        <input
          className="card-field card-input"
          placeholder="ZIP"
          aria-label="Billing ZIP"
          autoComplete="postal-code"
          inputMode="numeric"
          value={zip}
          disabled={disabled}
          onChange={(e) => setZip(e.target.value.replace(/\D/g, '').slice(0, 5))}
        />
      </div>
      {!ready && !error && <span className="spinner card-fields-spinner" role="status" aria-label="Loading card form" />}
      {error && (
        <p className="ios-sheet-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
});
