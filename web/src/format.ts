const TZ = "Europe/Copenhagen";

export const UGEDAGE = ["", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag", "søndag"];

export function datoKort(iso: string) {
  return new Date(iso + "T12:00:00").toLocaleDateString("da-DK", {
    weekday: "short", day: "numeric", month: "short", timeZone: TZ,
  });
}

export function tidspunkt(iso: string | null) {
  if (!iso) return "–";
  return new Date(iso).toLocaleString("da-DK", {
    weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TZ,
  });
}

/** timestamptz → værdi til <input type="datetime-local"> i dansk tid */
export function tilInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(d);
  return parts.replace(" ", "T");
}

/** <input type="datetime-local"> i dansk tid → ISO-tidspunkt */
export function fraInput(v: string) {
  if (!v) return null;
  // Find dansk forskydning for netop den dato (sommer-/vintertid)
  const guess = new Date(v + "Z");
  const dk = new Date(guess.toLocaleString("en-US", { timeZone: TZ }));
  const utc = new Date(guess.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(guess.getTime() - (dk.getTime() - utc.getTime())).toISOString();
}
