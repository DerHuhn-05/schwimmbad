/**
 * Fühlbare Taps für die ganze App: Buttons füllen sich vom Finger aus mit Farbe,
 * Icons darin hüpfen kurz. Ein Listener am Dokument, daher für jeden Button ohne Umbau.
 */
const SELECTOR = 'button, .btn, [role="button"], a.li';
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function pop(icon: Element | null) {
  if (!icon) return;
  icon.classList.remove('pop');
  void (icon as SVGElement).getBoundingClientRect(); // Animation neu starten
  icon.classList.add('pop');
}

export function installPress() {
  document.addEventListener('animationend', (e) => {
    const t = e.target as Element;
    if (t.classList?.contains('pop')) t.classList.remove('pop');
  });

  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || reduce()) return;
    const el = (e.target as Element).closest?.(SELECTOR) as HTMLElement | null;
    if (!el || (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') return;
    pop(el.querySelector('svg.i'));
    // Tabs, Umschalter und Schieber: nur das Icon animieren, keine Füllung
    if (el.matches('.tab, .toggle, .no-fill') || el.closest('.medals, .heat, .bars, .donut')) return;

    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    const r = el.getBoundingClientRect();
    const d = Math.hypot(Math.max(e.clientX - r.left, r.right - e.clientX), Math.max(e.clientY - r.top, r.bottom - e.clientY)) * 2;
    const host = document.createElement('span');
    host.className = 'tap-host';
    const fill = document.createElement('span');
    fill.className = 'tap-fill';
    fill.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
    host.appendChild(fill);
    el.appendChild(host);

    const release = () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      // Füllung zu Ende laufen lassen, dann ausblenden
      const left = Math.max(0, 260 - (performance.now() - start));
      setTimeout(() => {
        fill.classList.add('out');
        setTimeout(() => host.remove(), 360);
      }, left);
    };
    const start = performance.now();
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
  }, { passive: true });
}
