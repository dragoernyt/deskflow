// Plads til tekst pr. side i en avis: sidens flade minus annoncer, redaktionelle egenannoncer og luft
// (og avishovedet på side 1). Samme regnestykke som "Ugens avis" i arket.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../supabase";
import { medUdgaveSider, type Placering, type UdgaveSide } from "../aftaler/typer";
import { fraSideplan, layoutSide, sideNrFor, type SideplanRaekke } from "../sider/Sideoversigt";
import { STANDARD_INDSTILLINGER, type BylineIndstillinger } from "./typer";

export type Pub = { id: string; navn: string; spalter: number; sidehoejde_mm: number; standard_antal_sider: number };
export type Udgave = { id: string; udgivelsesdato: string; antal_sider: number | null; byline_afsluttet: string | null };
export type SidePlads = { nr: number; flade: number; annoncer: number; plads: number };   // alt i spalte-cm

export async function hentPub(): Promise<Pub | null> {
  const { data } = await supabase.from("publikationer").select("id, navn, spalter, sidehoejde_mm, standard_antal_sider").eq("har_print", true).limit(1);
  return ((data ?? []) as Pub[])[0] ?? null;
}
export async function hentIndstillinger(): Promise<BylineIndstillinger> {
  const { data } = await supabase.from("indstillinger").select("vaerdi").eq("noegle", "byline").maybeSingle();
  return { ...STANDARD_INDSTILLINGER, ...((data as { vaerdi: Partial<BylineIndstillinger> } | null)?.vaerdi ?? {}) };
}

/** Beregn pladsen pr. side (spalte-cm) for en avis */
export function pladsPrSide(pub: Pub, udgave: Udgave, plan: SideplanRaekke[], placeringer: Placering[], avishovedCm: number): SidePlads[] {
  const antal = udgave.antal_sider ?? pub.standard_antal_sider;
  const ann = plan.filter((r) => r.udgave_id === udgave.id).map(fraSideplan);
  const pr = new Map<number, typeof ann>();
  for (const a of ann) { const nr = sideNrFor(a, placeringer, antal); if (nr && nr <= antal) pr.set(nr, [...(pr.get(nr) ?? []), a]); }
  const flade = (pub.spalter * pub.sidehoejde_mm) / 10;   // spalte-cm
  return Array.from({ length: antal }, (_, i) => {
    const nr = i + 1;
    const l = layoutSide(nr, pr.get(nr) ?? [], pub.spalter, pub.sidehoejde_mm);
    const optaget = l.blokke.reduce((t, b) => t + Math.min(b.spalter, pub.spalter) * (b.hoejde_mm + b.luft), 0) / 10;
    const hoved = nr === 1 ? avishovedCm : 0;
    return { nr, flade, annoncer: optaget, plads: Math.max(0, flade - optaget - hoved) };
  });
}

/** Henter alt til pladsberegningen for én avis */
export function useAvisPlads(udgave: Udgave | null | undefined, genindlaes = 0) {
  const [sider, setSider] = useState<SidePlads[] | null>(null);
  const hent = useCallback(async () => {
    if (!udgave) { setSider(null); return; }
    const [pub, ind, { data: plan, error }, { data: pl }, { data: us }] = await Promise.all([
      hentPub(), hentIndstillinger(),
      supabase.rpc("sideplan", { p_fra: udgave.udgivelsesdato, p_til: udgave.udgivelsesdato }),
      supabase.from("placeringer").select("id, navn, type, foelger_id, raekkefoelge, aktiv, position_type, position"),
      supabase.from("udgave_sider").select("udgave_id, placering_id, sidenummer").eq("udgave_id", udgave.id),
    ]);
    if (!pub || error) { setSider(null); return; }   // fx korrekturlæser, der ikke kan se annoncerne
    setSider(pladsPrSide(pub, udgave, (plan ?? []) as SideplanRaekke[], medUdgaveSider((pl ?? []) as Placering[], (us ?? []) as UdgaveSide[], udgave.id), ind.avishoved_cm));
  }, [udgave]);
  useEffect(() => { hent(); }, [hent, genindlaes]);
  return sider;
}
