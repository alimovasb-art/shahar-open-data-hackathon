"use client";

import { useId, useMemo, useRef, useState } from "react";
import type { Lang } from "@/lib/types";
import { translate } from "@/lib/i18n";

export type SearchItem = {
  key: string;
  type: "region" | "district" | "poi";
  title: string;
  sub: string;
  terms: string; // every name variant, normalised
  regionId: string;
  districtId?: string;
  poiId?: string;
};

export const norm = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[ʻʼ'‘’`]/g, "").replace(/ё/g, "е").replace(/\s+/g, " ").trim();

export default function SearchBox({ lang, items, onPick, onFocus, demo = null }: {
  lang: Lang; items: SearchItem[]; onPick: (i: SearchItem) => void; onFocus?: () => void;
  /** a query typed in for the reader (the guided tour); null clears it */
  demo?: string | null;
}) {
  const [q, setQ] = useState(demo ?? "");
  const [open, setOpen] = useState(!!demo);
  const [active, setActive] = useState(0);
  // follow the demo query, adjusted while rendering rather than in an effect
  const [demoSeen, setDemoSeen] = useState(demo);
  if (demo !== demoSeen) { setDemoSeen(demo); setQ(demo ?? ""); setOpen(!!demo); setActive(0); }
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const n = norm(q);
    if (n.length < 2) return [];
    const rank = (i: SearchItem) => (i.terms.startsWith(n) || i.terms.includes(" " + n) ? 0 : 1) + (i.type === "poi" ? 2 : i.type === "district" ? 1 : 0);
    return items.filter(i => i.terms.includes(n)).sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title)).slice(0, 8);
  }, [q, items]);

  const pick = (i: SearchItem) => { onPick(i); setQ(""); setOpen(false); input.current?.blur(); };

  return (
    <div className="search" role="search">
      <svg className="search-ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg>
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-expanded={open && q.length >= 2}
        aria-controls={listId}
        aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
        aria-autocomplete="list"
        placeholder={translate(lang, "search")}
        aria-label={translate(lang, "search")}
        value={q}
        onFocus={() => { setOpen(true); onFocus?.(); }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={e => { setQ(e.target.value); setActive(0); setOpen(true); }}
        onKeyDown={e => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive(a => Math.min(a + 1, results.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && results[active]) { e.preventDefault(); pick(results[active]); }
          else if (e.key === "Escape") { setQ(""); setOpen(false); }
        }}
      />
      {open && q.length >= 2 && (
        <ul id={listId} role="listbox" className="search-list">
          {results.length === 0 && <li className="search-empty" role="option" aria-selected={false}>{translate(lang, "searchEmpty")}</li>}
          {results.map((r, i) => (
            <li key={r.key} id={`${listId}-${i}`} role="option" aria-selected={i === active}
              className={i === active ? "is-active" : undefined}
              onMouseDown={e => { e.preventDefault(); pick(r); }} onMouseEnter={() => setActive(i)}>
              <span className={`search-dot t-${r.type}`} aria-hidden="true" />
              <span><span className="search-title">{r.title}</span><span className="search-sub">{r.sub}</span></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
