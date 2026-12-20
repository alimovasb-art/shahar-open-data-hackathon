"use client";

// The guided tour: one card, one step at a time. Each step puts the app in its state (run; it may return
// a function that cancels what is still pending when the step is left) and outlines the controls it talks
// about (target, a CSS selector list; the elements may appear a moment later).
import { useEffect, useRef, useState } from "react";
import type { Lang } from "@/lib/types";
import { tourText, type TourId } from "@/lib/i18nTour";
import "./tour.css";

export type TourStep = { id: TourId; target?: string; run?: () => void | (() => void) };

const HL = "tour-hl";

export default function Tour({ lang, steps, onClose }: { lang: Lang; steps: TourStep[]; onClose: () => void }) {
  const [i, setI] = useState(0);
  const tx = tourText(lang), step = steps[i], last = i === steps.length - 1;
  const stepsRef = useRef(steps);
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => { stepsRef.current = steps; });

  // put the app in the step's state once, when the step is entered
  useEffect(() => {
    const undo = stepsRef.current[i]?.run?.();
    return typeof undo === "function" ? undo : undefined;
  }, [i]);

  // outline the target as soon as it is on the page
  const target = step?.target;
  useEffect(() => {
    const sel = target;
    if (!sel) return;
    let lit: HTMLElement[] = [], tries = 0;
    const look = () => {
      const found = [...document.querySelectorAll<HTMLElement>(sel)];
      if (found.length && found.some(f => !lit.includes(f))) {
        for (const e of lit) e.classList.remove(HL);
        lit = found;
        for (const e of lit) e.classList.add(HL);
        lit[0].scrollIntoView({ block: "nearest", behavior: "smooth" });
      }
      if (++tries > 40) window.clearInterval(id);
    };
    const id = window.setInterval(look, 150);
    return () => { window.clearInterval(id); for (const e of lit) e.classList.remove(HL); };
  }, [i, target]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") setI(v => Math.min(v + 1, stepsRef.current.length - 1));
      else if (e.key === "ArrowLeft") setI(v => Math.max(v - 1, 0));
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  useEffect(() => { cardRef.current?.querySelector<HTMLElement>(".tour-next")?.focus({ preventScroll: true }); }, []);

  if (!step) return null;
  const s = tx.steps[step.id];
  return (
    <div ref={cardRef} className="tour" role="dialog" aria-modal="false" aria-labelledby="tour-t" aria-describedby="tour-d">
      <div className="tour-top">
        <span className="tour-n">{tx.ui.of.replace("{i}", String(i + 1)).replace("{n}", String(steps.length))}</span>
        <button className="tour-x" onClick={onClose} aria-label={tx.ui.close} title={tx.ui.close}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <div className="tour-bar" aria-hidden="true"><i style={{ width: `${((i + 1) / steps.length) * 100}%` }} /></div>
      <h2 id="tour-t">{s.t}</h2>
      <p id="tour-d" aria-live="polite">{s.d}</p>
      <div className="tour-btns">
        <button className="tour-back" onClick={() => setI(v => Math.max(v - 1, 0))} disabled={i === 0}>{tx.ui.back}</button>
        <button className="tour-next" onClick={() => (last ? onClose() : setI(v => v + 1))}>{last ? tx.ui.done : tx.ui.next}</button>
      </div>
    </div>
  );
}
