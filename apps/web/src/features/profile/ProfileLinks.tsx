import { LINKS } from '../auth/links';
import { preloadHowItWorks } from '../onboarding/HowItWorksSheet';
import { DocTextIcon, HandIcon, HelpIcon, SparklesStackIcon } from './icons';
import { Disclosure, RowLabel } from './ui';

export function HowItWorksRow({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="ls-row tinted" onPointerDown={preloadHowItWorks} onClick={onClick}>
      <RowLabel icon={<SparklesStackIcon />}>How it works</RowLabel>
      <Disclosure />
    </button>
  );
}

export function SupportLinks() {
  return (
    <>
      <a href={LINKS.support} className="ls-row tinted">
        <RowLabel icon={<HelpIcon />}>Help</RowLabel>
        <Disclosure />
      </a>
      <a href={LINKS.privacy} className="ls-row tinted">
        <RowLabel icon={<HandIcon />}>Privacy Policy</RowLabel>
        <Disclosure />
      </a>
      <a href={LINKS.terms} className="ls-row tinted">
        <RowLabel icon={<DocTextIcon />}>Terms</RowLabel>
        <Disclosure />
      </a>
    </>
  );
}
