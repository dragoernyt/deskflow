// Lille efterligning af e-conomics REST API til de automatiske test (ingen rigtige data).
import http from "node:http";
import fs from "node:fs";
const LOG = "/tmp/mock_economic.log";
fs.writeFileSync(LOG, "");
const kunder = new Map([[10001, { customerNumber: 10001, name: "Dragør Blomster" }]]);
const kladder = [];
let naesteKunde = 50000, naesteKladde = 1;
const svar = (res, s, d) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
http.createServer(async (req, res) => {
  const dele = []; for await (const d of req) dele.push(d);
  const body = dele.length ? JSON.parse(Buffer.concat(dele).toString()) : null;
  fs.appendFileSync(LOG, JSON.stringify({ m: req.method, u: req.url, body }) + "\n");
  if (req.headers["x-appsecrettoken"] !== "test" || req.headers["x-agreementgranttoken"] !== "test") return svar(res, 401, { message: "Unauthorized" });
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/self") return svar(res, 200, { agreementNumber: 1, company: { name: "Testfirma (mock)" } });
  if (u.pathname === "/layouts") return svar(res, 200, { collection: [{ layoutNumber: 19, name: "Standard" }] });
  if (u.pathname === "/payment-terms") return svar(res, 200, { collection: [{ paymentTermsNumber: 1, name: "Netto 8 dage" }] });
  if (u.pathname === "/products") return svar(res, 200, { collection: [{ productNumber: "1", name: "Annonce" }, { productNumber: "2", name: "Online" }] });
  if (u.pathname === "/customer-groups") return svar(res, 200, { collection: [{ customerGroupNumber: 1, name: "Erhverv" }, { customerGroupNumber: 2, name: "Privat" }] });
  let m = u.pathname.match(/^\/customers\/(\d+)$/);
  if (m && req.method === "GET") return kunder.has(Number(m[1])) ? svar(res, 200, kunder.get(Number(m[1]))) : svar(res, 404, { message: "Customer not found" });
  if (u.pathname === "/customers" && req.method === "POST") {
    if (!body.name || !body.customerGroup || !body.paymentTerms || !body.vatZone) return svar(res, 400, { message: "Validation error" });
    const nr = body.customerNumber ?? naesteKunde++; const k = { ...body, customerNumber: nr }; kunder.set(nr, k); return svar(res, 201, k);
  }
  if (u.pathname === "/invoices/drafts" && req.method === "GET") {
    const f = (u.searchParams.get("filter") || "").replace("references.other$eq:", "");
    return svar(res, 200, { collection: kladder.filter((k) => k.references?.other === f) });
  }
  if (u.pathname === "/invoices/drafts" && req.method === "POST") {
    if (!kunder.has(body.customer?.customerNumber)) return svar(res, 400, { message: "Customer does not exist" });
    if (!body.lines?.length || body.lines.some((l) => !l.product?.productNumber || typeof l.unitNetPrice !== "number")) return svar(res, 400, { message: "Validation error", errors: { lines: "invalid" } });
    const k = { ...body, draftInvoiceNumber: naesteKladde++ }; kladder.push(k); return svar(res, 201, k);
  }
  if (u.pathname === "/invoices/unpaid") {
    const nr = Number((u.searchParams.get("filter") || "").split(":")[1]);
    return svar(res, 200, { collection: nr === 10001 ? [{ bookedInvoiceNumber: 2041, date: "2026-11-30", dueDate: "2026-12-08", grossAmount: 2250, remainder: 2250, currency: "DKK" }] : [] });
  }
  svar(res, 404, { message: "Not found" });
}).listen(8799, "127.0.0.1");
