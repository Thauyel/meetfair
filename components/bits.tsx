"use client";

import { useEffect, useId, useRef, useSyncExternalStore } from "react";

/** The number that stands for a person everywhere: list, map, board, plan. */
export function PersonNumber({ index, small }: { index: number; small?: boolean }) {
  return <span className={`mf-num mf-c${index + 1}${small ? " sm" : ""}`} aria-hidden="true">{index + 1}</span>;
}

/** A trip as a segmented bar that ends at the arrival. `share` is 0..1 of the longest trip. */
export function TripMeter({ index, share }: { index: number; share: number }) {
  return (
    <span className="mf-meter" aria-hidden="true">
      <i className={`mf-c${index + 1}`} style={{ width: `${Math.max(2, share * 100)}%` }} />
    </span>
  );
}

export function Notice({ kind = "", children }: { kind?: "" | "accent" | "ok" | "warn" | "bad"; children: React.ReactNode }) {
  return <p className={`tb-callout ${kind}`}>{children}</p>;
}

export function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  const id = useId();
  return (
    <section className="mf-sec" aria-labelledby={id}>
      <div className="tb-label rule">
        <h2 id={id} className="tb-label">{title}</h2>
        {action && <span style={{ order: 2 }}>{action}</span>}
      </div>
      {children}
    </section>
  );
}

/** Native modal dialog: focus trap, Escape and inert background come with the platform. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
    return () => el?.close();
  }, []);
  return (
    // The backdrop belongs to the dialog element itself: a click that lands on it, and not on the content, closes.
    // Keyboard users have Escape and the close button.
    <dialog ref={ref} className="tb-dialog" aria-labelledby={id} onClose={onClose} onClick={(e) => {
      if (e.target !== e.currentTarget) return;
      const r = e.currentTarget.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.currentTarget.close();
    }}>
      <div className="tb-stack">
        <h2 id={id}><span className="tb-title" style={{ fontSize: "var(--fs-md)" }}>{title}</span></h2>
        {children}
      </div>
    </dialog>
  );
}

type Toast = { id: number; text: string };
let toasts: Toast[] = [];
let nextToast = 0;
const listeners = new Set<() => void>();
const publish = (next: Toast[]) => {
  toasts = next;
  listeners.forEach((l) => l());
};
const NONE: Toast[] = [];

export function toast(text: string): void {
  const id = nextToast++;
  publish([...toasts.slice(-2), { id, text }]);
  setTimeout(() => publish(toasts.filter((t) => t.id !== id)), 3600);
}

export function Toaster() {
  const list = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => toasts, () => NONE);
  return (
    <div className="mf-toasts" role="status" aria-live="polite">
      {list.map((t) => <div key={t.id} className="tb-toast">{t.text}</div>)}
    </div>
  );
}
