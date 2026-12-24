// Lys/mørk. Standard følger computerens indstilling ("auto"). Valget huskes i denne browser.
import { useEffect, useState } from "react";

export type TemaValg = "auto" | "lys" | "moerk";
const NOEGLE = "deskflow-tema";
const lyttere = new Set<(v: TemaValg) => void>();

export function hentTemaValg(): TemaValg {
  try {
    const v = localStorage.getItem(NOEGLE);
    if (v === "lys" || v === "moerk") return v;
  } catch { /* ingen lagring */ }
  return "auto";
}

const mq = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;

export function aktivtTema(valg = hentTemaValg()): "lys" | "moerk" {
  if (valg === "auto") return mq?.matches ? "lys" : "moerk";
  return valg;
}

export function anvendTema() {
  const t = aktivtTema();
  document.documentElement.dataset.tema = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "lys" ? "#ffffff" : "#141416");
}

export function saetTemaValg(v: TemaValg) {
  try { v === "auto" ? localStorage.removeItem(NOEGLE) : localStorage.setItem(NOEGLE, v); } catch { /* ignorer */ }
  anvendTema();
  lyttere.forEach((f) => f(v));
}

mq?.addEventListener?.("change", () => { if (hentTemaValg() === "auto") anvendTema(); lyttere.forEach((f) => f(hentTemaValg())); });

export function useTema() {
  const [tilstand, setTilstand] = useState(() => ({ valg: hentTemaValg(), aktivt: aktivtTema() }));
  useEffect(() => {
    const f = (v: TemaValg) => setTilstand({ valg: v, aktivt: aktivtTema(v) });
    lyttere.add(f); return () => { lyttere.delete(f); };
  }, []);
  return { ...tilstand, saet: saetTemaValg };
}
