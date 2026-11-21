/**
 * First-run hero (BrandHero.swift): the Wildcard card on black, glowing in the brand green, as on
 * ripwildcard.com's hero. It floats a few points up and down, and on a mouse it tilts toward the
 * pointer. Two ghost cards (K, A) stand behind it. Reduced motion holds it still.
 */
import { useEffect, useRef } from 'react';

export function BrandHero({ className }: { className?: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLImageElement>(null);

  // Lean toward the pointer (fine pointers only), as the site's hero does.
  useEffect(() => {
    const el = stage.current;
    const img = card.current;
    if (!el || !img) return;
    if (!matchMedia('(hover: hover) and (pointer: fine)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const zone = el.closest('.acct') ?? el;
    const move = (e: Event) => {
      const p = e as PointerEvent;
      const r = el.getBoundingClientRect();
      const x = Math.max(-1, Math.min(1, (p.clientX - (r.left + r.width / 2)) / (r.width / 2)));
      const y = Math.max(-1, Math.min(1, (p.clientY - (r.top + r.height / 2)) / (r.height / 2)));
      img.style.setProperty('--tilt-y', `${x * 11}deg`);
      img.style.setProperty('--tilt-x', `${-y * 8}deg`);
    };
    const leave = () => {
      img.style.setProperty('--tilt-y', '0deg');
      img.style.setProperty('--tilt-x', '0deg');
    };
    zone.addEventListener('pointermove', move);
    zone.addEventListener('pointerleave', leave);
    return () => {
      zone.removeEventListener('pointermove', move);
      zone.removeEventListener('pointerleave', leave);
    };
  }, []);

  return (
    <div ref={stage} className={`brand-hero${className ? ` ${className}` : ''}`} aria-hidden="true">
      <div className="brand-hero-glow" />
      <div className="brand-hero-ghost l">K</div>
      <div className="brand-hero-ghost r">A</div>
      <img ref={card} className="brand-hero-card" src="/img/card.webp" alt="" width={345} height={431} draggable={false} />
    </div>
  );
}
