import { describe, expect, it } from "vitest";

import { LookupError, lookup, normaliseName, normaliseType } from "../src/resolve.js";

describe("input checks", () => {
  it("normalises names, URLs and email addresses", () => {
    expect(normaliseName("GitHub.com.")).toBe("github.com");
    expect(normaliseName("https://www.example.com/a")).toBe("www.example.com");
    expect(normaliseName("someone@example.org")).toBe("example.org");
    expect(normaliseName("_dmarc.example.com")).toBe("_dmarc.example.com");
    expect(normaliseName("bücher.de")).toBe("xn--bcher-kva.de");
  });

  it("refuses IP addresses, single labels and junk", () => {
    for (const bad of ["8.8.8.8", "localhost", "a b.com", "..com", ""]) expect(() => normaliseName(bad), bad).toThrow(LookupError);
  });

  it("accepts known record types only", () => {
    expect(normaliseType("mx")).toEqual({ name: "MX", code: 15 });
    expect(() => normaliseType("PTR")).toThrow(LookupError);
    expect(() => normaliseType("ANY")).toThrow(LookupError);
  });
});

const live = process.env.LIVE === "1" ? describe : describe.skip;

live("live authoritative lookups", () => {
  const cases: [string, string, boolean, string][] = [
    ["github.com", "MX", true, "NOERROR"],
    ["www.github.com", "A", true, "NOERROR"], // CNAME to github.com, followed
    ["example.com", "MX", true, "NOERROR"], // null MX "0 ." is still a record
    ["no-such-name-zz9.example.com", "A", false, "NXDOMAIN"],
    ["www.bbc.co.uk", "CNAME", true, "NOERROR"],
    ["cloudflare.com", "DS", true, "NOERROR"], // answered by the .com servers
  ];
  for (const [name, type, has, rcode] of cases) {
    it(`${type} ${name}`, async () => {
      const report = await lookup(name, type);
      expect(report.has_record).toBe(has);
      expect(report.rcode).toBe(rcode);
      expect(report.authoritative).toBe(true);
    }, 30_000);
  }
});

describe("compact answer", () => {
  it("tells NXDOMAIN from an empty answer", async () => {
    const { compact } = await import("../src/handler.js");
    const base = { name: "github.com", record_type: "DS", authoritative: true, zone: "com", cname_chain: [], checked_at: "t" };
    const empty = compact({ ...base, has_record: false, rcode: "NOERROR", records: [] } as unknown as Parameters<typeof compact>[0]);
    expect(empty.answer).toBe("No: github.com exists but has no DS record (NOERROR, empty answer).");
    const yes = compact({ ...base, record_type: "MX", zone: "github.com", has_record: true, rcode: "NOERROR", records: [{ data: "1 aspmx.l.google.com", ttl: 3600 }] } as unknown as Parameters<typeof compact>[0]);
    expect(yes).toMatchObject({ has_record: true, records: ["1 aspmx.l.google.com"], ttl: 3600 });
    expect(yes.answer).toBe("Yes: github.com has 1 MX record: 1 aspmx.l.google.com.");
  });
});
