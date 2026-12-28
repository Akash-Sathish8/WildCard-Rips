/**
 * What a stranger asks before paying, answered where they pay: the pack page (signed out) and Add
 * funds. Every line is something the Terms, the Help page or the code already says; the sources, and what
 * a lawyer should read, are in docs/trust-copy.md. Change one, change the other.
 */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight } from '../../design/icons';
import { GlassButton, Sheet, SheetBar } from '../../design/components';
import { MIN_WITHDRAWAL, formatMoney, formatMoneyCompact } from '../../lib/money';
import { SHIPPING_FEE_CENTS } from '../../lib/rules';
import { LINKS } from '../auth/links';
import './trust.css';

const EMAIL = 'support@ripwildcard.com';

const ANSWERS: readonly [string, string][] = [
  ['The odds', 'Every item and its odds are on the pack’s page. Many pulls are worth less than the pack. Your draw is locked before you pay, and you can check it afterwards.'],
  ['Refunds', 'An opened pack is final. You can sell the item back instead.'],
  ['Selling back', 'Full value for 2 minutes after the pull, 90% until 24 hours, then 80%. It goes to your balance.'],
  ['Shipping', `${formatMoney(SHIPPING_FEE_CENTS)} an item, US only, usually 5–10 business days.`],
  ['If it’s sold out', 'We buy your item from another store and ship it.'],
  ['Withdrawals', `From ${formatMoneyCompact(MIN_WITHDRAWAL)}, to a US bank account in your name, after an ID check. Money you add has to be used on packs first.`],
];

export function BeforeYouPaySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} label="Before you pay" detent="large" grabber>
      <SheetBar title="Before you pay" trailing={<GlassButton onClick={onClose}>Done</GlassButton>} />
      <div className="trust-body">
        <dl className="trust-list">
          {ANSWERS.map(([title, body]) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{body}</dd>
            </div>
          ))}
          <div>
            <dt>Who we are</dt>
            <dd>
              Wildcard Inc., Wilmington, Delaware. Email <a href={`mailto:${EMAIL}`}>{EMAIL}</a>. We usually reply within two business days.
            </dd>
          </div>
        </dl>
        <p className="trust-links">
          <a href={LINKS.support} target="_blank" rel="noreferrer">
            Help
          </a>
          <a href={LINKS.terms} target="_blank" rel="noreferrer">
            Terms
          </a>
        </p>
      </div>
    </Sheet>
  );
}

/** The row that opens it. On the page itself, so inside another sheet it isn't cut to that one's box. */
export function BeforeYouPay({ className = 'pk-odds-link' }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <span>Refunds, withdrawals and who we are</span>
        <ChevronRight size={14} />
      </button>
      {createPortal(<BeforeYouPaySheet open={open} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}
