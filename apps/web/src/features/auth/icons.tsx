/** Icons for sign-in, drawn to match what the iOS account step shows. */
import { useId, type SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

/** exclamationmark.circle.fill: a filled disc with the mark knocked out. */
export function ExclamationCircleFill({ size = 14, ...rest }: IconProps) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" focusable="false" {...rest}>
      <mask id={id}>
        <rect width="20" height="20" fill="#fff" />
        <rect x="8.9" y="4.6" width="2.2" height="7.4" rx="1.1" fill="#000" />
        <circle cx="10" cy="14.6" r="1.3" fill="#000" />
      </mask>
      <circle cx="10" cy="10" r="9.6" fill="currentColor" mask={`url(#${id})`} />
    </svg>
  );
}
