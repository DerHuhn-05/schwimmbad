import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BATH_TYPES, type Bath } from '../api';
import { countryName, fmtDist, nf } from '../lib/format';
import { Icon } from './Icon';
import type { IconName } from '../lib/icons';

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function TopBar({ title, onBack, right }: { title?: string; onBack?: () => void; right?: ReactNode }) {
  return (
    <header className="topbar">
      {onBack && (
        <button className="btn btn-plain pr" onClick={onBack} style={{ paddingLeft: 0 }}>
          <Icon name="back" />
          Zurück
        </button>
      )}
      <div className="topbar-title">{title}</div>
      {right}
    </header>
  );
}

/** Seite, die sich über den Tab legt (Bad, Suche, Profil …). */
export function Page({ title, onBack, right, children }: { title?: string; onBack: () => void; right?: ReactNode; children: ReactNode }) {
  return (
    <div className="page" role="dialog" aria-modal="true" aria-label={title}>
      <TopBar onBack={onBack} right={right} />
      <div className="screen">
        <div className="wrap">{children}</div>
      </div>
    </div>
  );
}

/** Großer Titel wie iOS, rechts optional Knöpfe. */
export function LargeTitle({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <div className="h-top">
      <h1 className="title-1">{title}</h1>
      <div className="row">{right}</div>
    </div>
  );
}

/**
 * Sheet von unten. Folgt beim Ziehen am Griff dem Finger, schließt nach unten.
 * Fängt den Fokus, bis es geschlossen ist; Escape schließt.
 */
export function Sheet({ children, onClose, label, full = false, foot, closable = true }: {
  children: ReactNode; onClose?: () => void; label: string; full?: boolean; foot?: ReactNode; closable?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [drag, setDrag] = useState<{ y0: number; dy: number } | null>(null);
  const close = () => {
    if (!closable || !onClose) return;
    setShown(false);
    setTimeout(onClose, reducedMotion() ? 0 : 180);
  };
  useEffect(() => {
    const r = requestAnimationFrame(() => setShown(true));
    const el = ref.current!;
    const prev = document.activeElement as HTMLElement | null;
    (el.querySelector<HTMLElement>('[data-autofocus]') ?? el).focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key !== 'Tab') return;
      const items = [...el.querySelectorAll<HTMLElement>('button,input,textarea,select,a[href],summary,[tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled'));
      if (!items.length) return;
      const a = items[0], z = items[items.length - 1];
      if (e.shiftKey && document.activeElement === a) (e.preventDefault(), z.focus());
      else if (!e.shiftKey && document.activeElement === z) (e.preventDefault(), a.focus());
    };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(r);
      document.removeEventListener('keydown', onKey);
      prev?.focus?.({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Am ganzen Sheet nach unten wischen schließt es – solange der Inhalt ganz oben steht (sonst scrollt er).
  useEffect(() => {
    const el = ref.current!;
    const body = el.querySelector<HTMLElement>('.sheet-body');
    let y0 = 0, t0 = 0, dy = 0, can = false, on = false;
    const set = (v: number | null) => {
      el.style.transition = v == null ? '' : 'none';
      el.style.transform = v == null ? '' : `translateY(${v < 0 ? v / 4 : v}px)`;
    };
    const start = (e: TouchEvent) => {
      const t = e.target as HTMLElement;
      if (e.touches.length !== 1 || t.closest('input,textarea,select,.no-drag,.scroll')) { can = false; return; }
      y0 = e.touches[0].clientY; t0 = e.timeStamp; dy = 0; on = false;
      can = !body || body.scrollTop <= 0 || !body.contains(t);
    };
    const move = (e: TouchEvent) => {
      if (!can) return;
      dy = e.touches[0].clientY - y0;
      if (!on) {
        if (dy > 6 && (!body || body.scrollTop <= 0 || !body.contains(e.target as Node))) on = true;
        else if (dy < -6) { can = false; return; }
        else return;
      }
      e.preventDefault();
      set(dy);
    };
    const end = (e: TouchEvent) => {
      if (!on) return;
      on = false;
      const fast = dy / Math.max(1, e.timeStamp - t0) > 0.6;
      if (closable && onClose && (dy > Math.min(140, el.offsetHeight * 0.3) || (fast && dy > 40))) {
        el.style.transition = '';
        el.style.transform = 'translateY(105%)';
        close();
      } else set(null);
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closable, onClose]);
  const dy = drag ? (drag.dy < 0 ? drag.dy / 4 : drag.dy) : 0;
  return createPortal(
    <>
      <div className={`scrim${shown ? ' show' : ''}`} onClick={close} />
      <div
        ref={ref}
        className={`sheet${full ? ' full' : ''}${shown ? ' show' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        style={drag ? { transform: `translateY(${dy}px)`, transition: 'none' } : undefined}
      >
        <div
          className="grab-zone"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag({ y0: e.clientY, dy: 0 });
          }}
          onPointerMove={(e) => drag && setDrag({ ...drag, dy: e.clientY - drag.y0 })}
          onPointerUp={() => {
            if (drag && drag.dy > 110) close();
            setDrag(null);
          }}
          onPointerCancel={() => setDrag(null)}
        >
          <div className="grabber" />
        </div>
        <div className="sheet-body">{children}</div>
        {foot && <div className="sheet-foot">{foot}</div>}
      </div>
    </>,
    document.querySelector('.app') ?? document.body,
  );
}

export function Toast({ text, kind, onDone }: { text: string; kind: 'info' | 'success' | 'error'; onDone: () => void }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const a = requestAnimationFrame(() => setShown(true));
    const b = setTimeout(() => setShown(false), kind === 'error' ? 5000 : 2800);
    const c = setTimeout(onDone, kind === 'error' ? 5300 : 3100);
    return () => (cancelAnimationFrame(a), clearTimeout(b), clearTimeout(c));
  }, [kind, onDone]);
  return (
    <div className={`toast${shown ? ' show' : ''}${kind === 'error' ? ' error' : ''}`} role={kind === 'error' ? 'alert' : 'status'}>
      {text}
    </div>
  );
}

/** Die rot-weiße Leine: als Trenner (rope), als Fortschritt (on), als Ladeanzeige (loading). */
export function Lane({ n = 10, on = 0, rope = false, grow = false, loading = false, height, label }: {
  n?: number; on?: number; rope?: boolean; grow?: boolean; loading?: boolean; height?: number; label?: string;
}) {
  const animate = grow && !reducedMotion();
  return (
    <div className={`lane${rope ? ' rope' : ''}${animate ? ' grow' : ''}${loading ? ' loading' : ''}`} aria-hidden={label ? undefined : true} role={label ? 'img' : undefined} aria-label={label}>
      {Array.from({ length: n }, (_, i) => (
        <i key={i} className={i < on ? 'on' : undefined} style={{ animationDelay: `${i * (loading ? 120 : 30)}ms`, height }} />
      ))}
    </div>
  );
}

export const Spinner = ({ label = 'Lädt' }: { label?: string }) => (
  <div className="spinner-wrap" role="status" aria-label={label}>
    <Lane n={6} loading />
  </div>
);

export function Empty({ icon, title, children }: { icon: Parameters<typeof Icon>[0]['name']; title?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} />
      {title && <p className="headline" style={{ color: 'var(--ink)', margin: 0 }}>{title}</p>}
      {children && <p style={{ margin: 0 }}>{children}</p>}
    </div>
  );
}

/** Sterne zum Bewerten: Tippen, Wischen und Pfeiltasten. */
export function Stars({ label, value, onChange, small = false }: { label: string; value?: number; onChange: (v: number) => void; small?: boolean }) {
  const [pop, setPop] = useState<number | null>(null);
  const set = (v: number) => {
    if (v === value) return;
    onChange(v);
    setPop(v);
  };
  return (
    <div
      className={`stars${small ? ' small' : ''}`}
      role="radiogroup"
      aria-label={label}
      onPointerMove={(e) => {
        if (e.buttons !== 1) return;
        const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('.star');
        if (el && e.currentTarget.contains(el)) set(Number(el.dataset.v));
      }}
      onKeyDown={(e) => {
        const cur = value ?? 0;
        const v = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? Math.min(5, cur + 1) : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? Math.max(1, cur - 1) : null;
        if (v) (e.preventDefault(), set(v));
      }}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <button
          key={i}
          type="button"
          data-v={i}
          className={`star${(value ?? 0) >= i ? ' on' : ''}${pop === i ? ' pop' : ''}`}
          role="radio"
          aria-checked={value === i}
          aria-label={`${i} ${i === 1 ? 'Stern' : 'Sterne'}`}
          tabIndex={value ? (value === i ? 0 : -1) : i === 1 ? 0 : -1}
          onClick={() => set(i)}
          onAnimationEnd={() => setPop(null)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" /></svg>
        </button>
      ))}
    </div>
  );
}

export function MiniStars({ value }: { value: number }) {
  return (
    <span className="mini-stars" role="img" aria-label={`${nf(value, 1)} von 5 Sternen`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <svg key={i} viewBox="0 0 24 24" className={value >= i - 0.25 ? undefined : 'off'} aria-hidden="true">
          <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" />
        </svg>
      ))}
    </span>
  );
}

/** Auswahl-Chips: eine Antwort (value) oder mehrere (values). */
export function Chips<T extends string>({ options, value, values, onChange, onToggle, label }: {
  options: readonly T[]; value?: T | null; values?: readonly string[]; onChange?: (v: T) => void; onToggle?: (v: T) => void; label: string;
}) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          className="chip"
          aria-pressed={values ? values.includes(o) : value === o}
          onClick={() => (values ? onToggle?.(o) : onChange?.(o))}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

export function Avatar({ name, size }: { name?: string; size?: number }) {
  return (
    <span className="avatar" style={size ? { width: size, height: size, fontSize: Math.round(size / 2.5) } : undefined} aria-hidden="true">
      {(name || '?').slice(0, 1).toUpperCase()}
    </span>
  );
}

export function TypeIcon({ bath }: { bath: Pick<Bath, 'type'> }) {
  return (
    <span className="type-ic">
      <Icon name={BATH_TYPES[bath.type]?.icon ?? 'pool'} />
    </span>
  );
}

/** „Hallenbad · Köln · 40 m entfernt“ */
export function BathMeta({ bath, distance }: { bath: Bath; distance?: number | null }) {
  return (
    <div className="row sub">
      <Icon name={BATH_TYPES[bath.type]?.icon ?? 'pool'} className="sm" />
      <span>
        {BATH_TYPES[bath.type]?.name ?? 'Bad'}
        {bath.city && ` · ${bath.city}`}
        {distance != null && ` · ${distance === 0 ? 'du bist drin' : `${fmtDist(distance)} entfernt`}`}
      </span>
    </div>
  );
}

export const place = (b: Bath) => [...new Set([b.city, countryName(b.countryCode)].filter(Boolean))].join(', ');

/** Becken von oben: Illustration für die Bad-Seite (keine Personen, keine Verläufe). */
export function PoolArt({ bath }: { bath: Bath }) {
  return (
    <div className="card flat" style={{ marginTop: 'var(--space-4)', padding: 0, overflow: 'hidden', background: 'var(--surface-sunken)' }} aria-hidden="true">
      <svg viewBox="0 0 360 140" style={{ display: 'block', width: '100%' }}>
        <defs>
          <pattern id="tile" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M24 0H0V24" fill="none" stroke="var(--line)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="360" height="140" fill="url(#tile)" />
        <rect x="40" y="22" width="280" height="96" rx="20" fill={bath.type === 'natur' ? 'var(--pool-bright)' : 'var(--pool)'} />
        {[46, 70, 94].map((y, r) =>
          Array.from({ length: 10 }, (_, i) => <rect key={`${r}-${i}`} x={58 + i * 26} y={y - 3} width="20" height="6" rx="3" fill={r === 1 && i % 2 ? 'var(--lane)' : '#ffffff'} />),
        )}
        <path d="M300 24v18M310 24v18M300 30h10M300 36h10" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </div>
  );
}

/** Eigene Bestätigung statt confirm(): zeigt den Text und zwei Knöpfe. */
export function Confirm({ text, action, onConfirm, onCancel, icon = 'trash' }: { text: string; action: string; onConfirm: () => void; onCancel: () => void; icon?: IconName }) {
  return (
    <div className="card flat col" style={{ background: 'var(--surface-sunken)' }}>
      <p style={{ margin: 0 }}>{text}</p>
      <button className="btn btn-primary btn-block pr" onClick={onConfirm}>
        <Icon name={icon} />
        {action}
      </button>
      <button className="btn btn-plain btn-block pr" onClick={onCancel}>Abbrechen</button>
    </div>
  );
}
