// Navngivne sider, der er flyttet i en bestemt udgave (sættes i Avisen). Lille tabel, så den hentes samlet.
import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import type { UdgaveSide } from "./aftaler/typer";

export async function hentUdgaveSider(): Promise<UdgaveSide[]> {
  const { data } = await supabase.from("udgave_sider").select("udgave_id, placering_id, sidenummer");
  return (data ?? []) as UdgaveSide[];
}
export function useUdgaveSider(genindlaes = 0) {
  const [s, setS] = useState<UdgaveSide[]>([]);
  useEffect(() => { hentUdgaveSider().then(setS); }, [genindlaes]);
  return s;
}
