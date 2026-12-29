import { useEffect } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { supabase } from "../supabase";

/** Kundens navn som link til kundekortet. Klik går ikke videre til rækken (som åbner aftalen). */
export function KundeLink({ id, navn, className }: { id: string | null | undefined; navn: string | null | undefined; className?: string }) {
  if (!id || !navn) return <>{navn ?? ""}</>;
  return <Link className={`kundelink ${className ?? ""}`} to={`/backbone/kunder/${id}`} onClick={(e) => e.stopPropagation()}
    title="Åbn kundekortet" data-testid="kundelink">{navn}</Link>;
}

/** /backbone/kunde-for-aftale/:id → kundekortet for aftalens kunde */
export function KundeForAftale() {
  const { id } = useParams();
  const navigate = useNavigate();
  useEffect(() => {
    supabase.from("aftaler").select("kunde_id").eq("id", id!).maybeSingle().then(({ data }) =>
      navigate(data ? `/backbone/kunder/${(data as { kunde_id: string }).kunde_id}` : "/backbone/kunder", { replace: true }));
  }, [id, navigate]);
  return <p className="muted">Åbner kunden …</p>;
}
