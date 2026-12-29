import type { IncomingMessage, ServerResponse } from "node:http";

import { lookup, LookupError } from "./resolve.js";

export const ABOUT = {
  name: "Latch Authoritative DNS Lookup",
  intent: "DNS_RECORD_LOOKUP_GENERAL",
  description:
    "Answers a DNS question from the zone's own authoritative nameservers, with recursion off, using a built-in DNS " +
    "wire-protocol client (UDP, TCP on truncation). Asks up to three of the zone's nameservers, follows CNAME aliases " +
    "across zones, and reports the response code, the authoritative-answer flag and whether the servers agree.",
  endpoint: "GET /lookup?name=<domain>&record_type=<A|AAAA|CNAME|MX|TXT|NS|SOA|SRV|CAA|DS|DNSKEY>",
  answers: "has_record is true when the authoritative answer is NOERROR with at least one record of the requested type",
  refuses: ["IP addresses (no reverse lookups)", "unsupported record types", "malformed names"],
  examples: ["/lookup?name=github.com&record_type=MX", "/lookup?name=www.github.com&record_type=A", "/lookup?name=no-such-name.example.com&record_type=A"],
  source_code: "https://github.com/Alike001/latch-dns-authoritative",
};

/** The answer a buyer reads: the intent's fields, the records and one sentence. ?detail=full adds every server's reply. */
export function compact(report: Awaited<ReturnType<typeof lookup>>) {
  const values = report.records.map((r) => r.data);
  const via = report.cname_chain.length ? ` (via CNAME ${report.cname_chain.join(" → ")})` : "";
  const answer = report.has_record
    ? `Yes: ${report.name} has ${values.length} ${report.record_type} record${values.length === 1 ? "" : "s"}${via}: ${values.slice(0, 5).join(", ")}${values.length > 5 ? ", …" : ""}.`
    : report.rcode === "NXDOMAIN"
      ? `No: ${report.name} does not exist (NXDOMAIN), so it has no ${report.record_type} record.`
      : `No: ${report.name} exists but has no ${report.record_type} record (${report.rcode}, empty answer).`;
  return {
    name: report.name,
    record_type: report.record_type,
    has_record: report.has_record,
    rcode: report.rcode,
    records: values,
    ttl: report.records[0]?.ttl ?? null,
    answer,
    authoritative: report.authoritative,
    zone: report.zone || ".",
    source: `authoritative nameservers of ${report.zone || "the root zone"}, queried directly`,
    checked_at: report.checked_at,
  };
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

export async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "method_not_allowed" });
  if (url.pathname === "/" || url.pathname === "/api" || url.pathname === "/api/index") {
    if (!url.searchParams.has("name")) return send(res, 200, ABOUT);
  } else if (url.pathname === "/health") {
    return send(res, 200, { ok: true, node: process.version });
  } else if (url.pathname !== "/lookup" && url.pathname !== "/api/lookup") {
    return send(res, 404, { error: "not_found", see: "/" });
  }

  const name = (url.searchParams.get("name") ?? url.searchParams.get("domain") ?? "").trim();
  const type = (url.searchParams.get("record_type") ?? url.searchParams.get("type") ?? "A").trim();
  if (!name || name.length > 260 || type.length > 10) {
    return send(res, 400, { error: "name_required", message: "Pass name and record_type, e.g. /lookup?name=example.com&record_type=MX" });
  }
  try {
    const report = await lookup(name, type);
    console.log(JSON.stringify({ name: report.name, type: report.record_type, rcode: report.rcode, has: report.has_record }));
    send(res, 200, url.searchParams.get("detail") === "full" ? report : compact(report));
  } catch (error) {
    if (error instanceof LookupError) return send(res, error.status, { error: error.code, message: error.message, name, record_type: type });
    console.error(error);
    send(res, 500, { error: "internal_error" });
  }
}
