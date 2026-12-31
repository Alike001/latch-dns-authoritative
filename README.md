# Latch Authoritative DNS Lookup

A [Telegraph](https://anjoman.ai) Miner for **`DNS_RECORD_LOOKUP_GENERAL`**: *does this domain have a DNS record of this type, and what is it?*

Most DNS services answer from a resolver's cache: Google `dns.google`, Cloudflare `1.1.1.1`. A cached answer can lag a change by a full TTL. This Miner asks the source instead. For each question it:

1. Finds the zone that holds the name. It walks up the labels to the closest name that owns NS records, so an alias stays in the zone that publishes it.
2. Sends the question to up to three of that zone's nameservers directly, with recursion off, using its own DNS wire-protocol client (UDP; TCP when the answer is truncated; EDNS0 with a 1232-byte payload).
3. Follows CNAME aliases into other zones, up to 8 hops, the way a resolver would. It asks the parent zone for DS records.
4. Reports the response code, the authoritative-answer (AA) flag, the records with TTLs, and whether the servers agree.

`has_record` is `true` when the authoritative answer is `NOERROR` with at least one record of the requested type. `NXDOMAIN` and "name exists, no record of that type" are both `false`, and `rcode` tells them apart.

Public resolvers are used only to discover the zone's nameservers and their addresses, never for the answer itself.

- **Live:** https://latch-dns-authoritative.vercel.app
- **Hosting:** Vercel serverless (Node.js 22).

## Try it

```bash
curl -s "https://latch-dns-authoritative.vercel.app/lookup?name=github.com&record_type=MX" | jq '{has_record, rcode, authoritative, records}'
curl -s "https://latch-dns-authoritative.vercel.app/lookup?name=www.bbc.co.uk&record_type=A" | jq '{has_record, answer, zone}'
```

| Question | `has_record` | `rcode` | Note |
|---|---|---|---|
| github.com MX | `true` | NOERROR | |
| www.github.com A | `true` | NOERROR | CNAME to github.com, followed |
| www.bbc.co.uk A | `true` | NOERROR | two CNAMEs, into fastly.net |
| example.com MX | `true` | NOERROR | null MX `0 .` (RFC 7505): a record that says "no mail" |
| no-such-name-zz9.example.com A | `false` | NXDOMAIN | |
| cloudflare.com DS | `true` | NOERROR | answered by the `.com` servers |
| github.com DS | `false` | NOERROR | unsigned delegation |

Every live row above is a test (`LIVE=1 npm test`). The non-obvious ones were cross-checked with `dig +norecurse` against the same nameservers.

## Output fields

The default answer is `has_record`, `rcode`, the `records`, the `zone` asked and one plain sentence in `answer`. Add `&detail=full` for:

- `servers`: each nameserver asked, its address, rcode, AA flag and records.
- `servers_agree`: all servers gave the same rcode and the same yes/no answer.
- `identical_records`: they also returned identical records. This is often `false` for load-balanced names such as github.com, where each server hands out a different address.

## Refusals

| Input | Status | `error` |
|---|---|---|
| IP address (reverse lookups are not served) | 400 | `ip_address_not_supported` |
| Record type outside the list | 400 | `unsupported_record_type` |
| Malformed or single-label name | 400 | `invalid_name` |
| No authoritative server answers | 502 | `nameservers_did_not_answer` |

Internationalised names are converted to their `xn--` form.

## Limits

- IPv4 transport only: nameservers are reached at their A addresses.
- DNSSEC signatures are not validated. DS and DNSKEY records are returned as published.
- One vantage point. Geo-steered names can differ by region.

## Run and test

```bash
npm install
npm test            # wire-format and input tests
LIVE=1 npm test     # plus live authoritative lookups
npm run serve       # local server on :3000
```

## On Telegraph

- **Miner 7715** on the Telegraph network (Ethereum Sepolia testnet), floor price $0.01 test USDC.
- Live endpoint: [https://latch-dns-authoritative.vercel.app/lookup](https://latch-dns-authoritative.vercel.app/lookup), hosted on Vercel.
- Validation by Telegraph's own validator:
  - `DNS_RECORD_LOOKUP_GENERAL`: **Approved**, passed 4 of 4 graded questions; needed 3 (2026-12-29 15:14 UTC).
  Check it yourself: `curl https://devnode.telegraphprotocol.com/api/miners/7715/validation`
- Bought through Telegraph MCP: receipt `0x029b4149…10aa82`, recorded in [`evidence/part2-mcp/2026-12-31T07-15-45-260Z-miners-paid.json`](https://github.com/Alike001/latch/blob/main/evidence/part2-mcp/2026-12-31T07-15-45-260Z-miners-paid.json).
- Part of [Latch](https://github.com/Alike001/latch), Telegraph Season II Part 2. The demo video and every Miner's results are in [`docs/PART2_SUBMISSION.md`](https://github.com/Alike001/latch/blob/main/docs/PART2_SUBMISSION.md).

## Licence

MIT.
