// Deskflow API på serveren: forbindelsen til e-conomic. Kører som en lille Node-tjeneste bag Caddy (/api/*).
// Nøglerne til e-conomic ligger kun i miljøfilen på serveren (/etc/deskflow/<miljø>-api.env), aldrig i browseren.
// Adgang: brugerens eget login (JWT) sendes videre til databasen, som afgør, hvad brugeren må (fx kun administrator sender).
//
// Miljøvariabler:
//   PORT                     fx 8787
//   SUPABASE_URL             fx https://xxxx.supabase.co   (eller SUPABASE_REST direkte til PostgREST)
//   SUPABASE_PUBLISHABLE_KEY offentlig nøgle (sendes som apikey)
//   ECONOMIC_APP_SECRET      X-AppSecretToken  (demo-aftalen: "demo")
//   ECONOMIC_GRANT           X-AgreementGrantToken (demo-aftalen: "demo")
//   ECONOMIC_URL             standard https://restapi.e-conomic.com
import http from "node:http";

const PORT = Number(process.env.PORT || 8787);
const REST = process.env.SUPABASE_REST || `${process.env.SUPABASE_URL}/rest/v1`;
const APIKEY = process.env.SUPABASE_PUBLISHABLE_KEY || "";
const ECO = (process.env.ECONOMIC_URL || "https://restapi.e-conomic.com").replace(/\/$/, "");
const SECRET = process.env.ECONOMIC_APP_SECRET || "";
const GRANT = process.env.ECONOMIC_GRANT || "";

class Fejl extends Error { constructor(status, tekst) { super(tekst); this.status = status; } }

// ── Databasen med brugerens login
async function rpc(jwt, navn, args = {}) {
  const r = await fetch(`${REST}/rpc/${navn}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}`, ...(APIKEY ? { apikey: APIKEY } : {}) },
    body: JSON.stringify(args),
  });
  const tekst = await r.text();
  if (!r.ok) {
    let besked = tekst; try { besked = JSON.parse(tekst).message || tekst; } catch { /* rå tekst */ }
    throw new Fejl(r.status === 401 ? 401 : 403, besked);
  }
  return tekst ? JSON.parse(tekst) : null;
}

// ── e-conomic
function ecoKlar() { if (!SECRET || !GRANT) throw new Fejl(503, "Forbindelsen til e-conomic er ikke sat op på serveren."); }
async function eco(metode, sti, body) {
  ecoKlar();
  const r = await fetch(`${ECO}${sti}`, {
    method: metode,
    headers: { "X-AppSecretToken": SECRET, "X-AgreementGrantToken": GRANT, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const tekst = await r.text();
  let data = null; try { data = tekst ? JSON.parse(tekst) : null; } catch { data = { message: tekst }; }
  return { status: r.status, ok: r.ok, data };
}
const ecoFejl = (r) => {
  const d = r.data || {};
  const detaljer = d.errors ? JSON.stringify(d.errors).slice(0, 400) : "";
  return `e-conomic svarede ${r.status}: ${d.message || d.errorCode || "ukendt fejl"} ${detaljer}`.trim();
};

/** Find eller opret kunden i e-conomic. Returnerer kundenummeret. */
async function sikrKunde(jwt, k) {
  const ind = k.indstillinger;
  const m = k.modtager;
  if (m.kundenummer) {
    const f = await eco("GET", `/customers/${m.kundenummer}`);
    if (f.ok) return m.kundenummer;
    if (f.status !== 404) throw new Error(ecoFejl(f));
  }
  if (ind.opret_kunder === false) throw new Error(`Kunden ${m.navn}${m.kundenummer ? ` (${m.kundenummer})` : ""} findes ikke i e-conomic. Opret kunden i e-conomic, eller slå automatisk oprettelse til under Indstillinger → e-conomic.`);
  const gruppe = Number(m.kundegruppe) || (m.kategori === "erhverv" ? ind.kundegruppe_erhverv : ind.kundegruppe_privat);
  const ny = {
    ...(m.kundenummer ? { customerNumber: Number(m.kundenummer) } : {}),
    name: m.navn, currency: "DKK",
    customerGroup: { customerGroupNumber: Number(gruppe) },
    paymentTerms: { paymentTermsNumber: Number(ind.betalingsbetingelse) },
    vatZone: { vatZoneNumber: Number(ind.momszone || 1) },
    ...(m.adresse ? { address: m.adresse } : {}), ...(m.postnr ? { zip: m.postnr } : {}), ...(m.by ? { city: m.by } : {}),
    ...(m.email ? { email: m.email } : {}), ...(m.cvr ? { corporateIdentificationNumber: m.cvr } : {}), ...(m.ean ? { ean: m.ean } : {}),
  };
  const r = await eco("POST", "/customers", ny);
  if (!r.ok) throw new Error(ecoFejl(r));
  const nr = r.data.customerNumber;
  if (!m.kundenummer || m.type === "betaler") await rpc(jwt, "gem_economic_kundenummer", { p_type: m.type, p_id: m.id, p_nr: nr });
  return nr;
}

/** Send én kladde. Den faste nøgle står i "Andet" (references.other), så en genafsendelse finder den eksisterende kladde. */
async function sendKladde(jwt, id) {
  const k = await rpc(jwt, "kladde_data", { p_id: id });
  if (k.status === "sendt") return { id, status: "sendt", economic_nr: k.economic_nr, allerede: true };
  await rpc(jwt, "kladde_status", { p_id: id, p_status: "sender" });
  try {
    // Findes den allerede (fx hvis forbindelsen røg efter afsendelsen)?
    const s = await eco("GET", `/invoices/drafts?filter=${encodeURIComponent(`references.other$eq:${k.noegle}`)}`);
    if (s.ok && s.data?.collection?.length) {
      const nr = s.data.collection[0].draftInvoiceNumber;
      await rpc(jwt, "kladde_status", { p_id: id, p_status: "sendt", p_economic_nr: nr });
      return { id, status: "sendt", economic_nr: nr, allerede: true };
    }
    const kundenr = await sikrKunde(jwt, k);
    const ind = k.indstillinger;
    const varenr = (t) => String(ind.produkter?.[t] ?? "");
    const kladde = {
      date: k.fakturadato, currency: "DKK",
      customer: { customerNumber: Number(kundenr) },
      recipient: { name: k.modtager.navn, vatZone: { vatZoneNumber: Number(ind.momszone || 1) },
        ...(k.modtager.adresse ? { address: k.modtager.adresse } : {}), ...(k.modtager.postnr ? { zip: k.modtager.postnr } : {}),
        ...(k.modtager.by ? { city: k.modtager.by } : {}), ...(k.modtager.ean ? { ean: k.modtager.ean } : {}) },
      paymentTerms: { paymentTermsNumber: Number(ind.betalingsbetingelse) },
      layout: { layoutNumber: Number(ind.layout) },
      references: { other: k.noegle },
      notes: { heading: `Annoncer ${new Date(k.periode_fra).toLocaleDateString("da-DK")}–${new Date(k.periode_til).toLocaleDateString("da-DK")}`,
        ...(k.note ? { textLine1: k.note } : {}) },   // fx varsling af prisændring
      lines: k.linjer.map((l) => ({
        lineNumber: l.linjenr, sortKey: l.linjenr, description: l.tekst,
        product: { productNumber: varenr(l.produkttype) },
        quantity: Number(l.antal), unitNetPrice: Number(l.stykpris),
        ...(Number(l.rabat_pct) > 0 ? { discountPercentage: Number(l.rabat_pct) } : {}),
      })),
    };
    const r = await eco("POST", "/invoices/drafts", kladde);
    if (!r.ok) throw new Error(ecoFejl(r));
    const nr = r.data.draftInvoiceNumber;
    await rpc(jwt, "kladde_status", { p_id: id, p_status: "sendt", p_economic_nr: nr });
    return { id, status: "sendt", economic_nr: nr };
  } catch (e) {
    await rpc(jwt, "kladde_status", { p_id: id, p_status: "fejl", p_fejl: String(e.message || e).slice(0, 1000) });
    return { id, status: "fejl", fejl: String(e.message || e) };
  }
}

// ── HTTP
async function laesBody(req) {
  const dele = []; for await (const d of req) dele.push(d);
  const t = Buffer.concat(dele).toString("utf8");
  return t ? JSON.parse(t) : {};
}
const svar = (res, status, data) => { res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(data)); };

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/api/helbred") return svar(res, 200, { ok: true, economic: !!(SECRET && GRANT), demo: SECRET === "demo" });
    const jwt = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!jwt) throw new Fejl(401, "Du er ikke logget ind.");

    if (req.method === "POST" && url.pathname === "/api/economic/test") {
      if ((await rpc(jwt, "er_admin")) !== true) throw new Fejl(403, "Kun administrator.");
      const [self, layouts, terms, produkter, grupper] = await Promise.all([
        eco("GET", "/self"), eco("GET", "/layouts?pagesize=100"), eco("GET", "/payment-terms?pagesize=100"),
        eco("GET", "/products?pagesize=100"), eco("GET", "/customer-groups?pagesize=100"),
      ]);
      if (!self.ok) throw new Fejl(502, ecoFejl(self));
      return svar(res, 200, {
        aftale: self.data?.company?.name || self.data?.agreementNumber, demo: SECRET === "demo",
        layouts: (layouts.data?.collection || []).map((x) => ({ nr: x.layoutNumber, navn: x.name })),
        betalingsbetingelser: (terms.data?.collection || []).map((x) => ({ nr: x.paymentTermsNumber, navn: x.name })),
        produkter: (produkter.data?.collection || []).map((x) => ({ nr: x.productNumber, navn: x.name })),
        kundegrupper: (grupper.data?.collection || []).map((x) => ({ nr: x.customerGroupNumber, navn: x.name })),
      });
    }
    if (req.method === "POST" && url.pathname === "/api/economic/send") {
      const { ids } = await laesBody(req);
      if (!Array.isArray(ids) || !ids.length) throw new Fejl(400, "Ingen kladder valgt.");
      ecoKlar();
      const resultater = [];
      for (const id of ids) resultater.push(await sendKladde(jwt, id));   // én ad gangen
      return svar(res, 200, { resultater });
    }
    if (req.method === "GET" && url.pathname === "/api/economic/ubetalte") {
      const nr = Number(url.searchParams.get("kundenummer"));
      if (!nr) throw new Fejl(400, "Kundenummer mangler.");
      if ((await rpc(jwt, "kan_se_salg")) !== true) throw new Fejl(403, "Ingen adgang.");
      const r = await eco("GET", `/invoices/unpaid?pagesize=100&filter=${encodeURIComponent(`customer.customerNumber$eq:${nr}`)}`);
      if (!r.ok) throw new Fejl(502, ecoFejl(r));
      return svar(res, 200, { fakturaer: (r.data?.collection || []).map((f) => ({
        nr: f.bookedInvoiceNumber, dato: f.date, forfald: f.dueDate, beloeb: f.grossAmount, rest: f.remainder, valuta: f.currency,
      })) });
    }
    throw new Fejl(404, "Findes ikke.");
  } catch (e) {
    const status = e instanceof Fejl ? e.status : 500;
    svar(res, status, { fejl: String(e.message || e) });
  }
});
server.listen(PORT, "127.0.0.1", () => console.log(`Deskflow API lytter på 127.0.0.1:${PORT}`));
