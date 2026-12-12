# Agent discovery deployment

The application publishes the HTTP discovery surfaces automatically. DNS-AID is intentionally documented separately because SVCB/HTTPS records and DNSSEC belong to the authoritative DNS provider, not the Next.js bundle.

For `lowblock.ir`, publish these records in the public DNS zone:

```dns
_index._agents.lowblock.ir. 3600 IN HTTPS 1 lowblock.ir. alpn="h2,http/1.1" port=443 mandatory=alpn,port
_a2a._agents.lowblock.ir. 3600 IN SVCB 1 lowblock.ir. alpn="h2,http/1.1" port=443 mandatory=alpn,port
_catalog._agents.lowblock.ir. 3600 IN TXT "url=https://lowblock.ir/.well-known/ai-catalog.json"
```

Enable DNSSEC signing for the zone at the DNS provider and verify with a validating resolver. Do not publish these records unless the deployed HTTPS origin serves the advertised endpoints; the app currently serves the MCP endpoint at `/mcp` and the catalog at `/.well-known/ai-catalog.json`.

After DNS propagation, validate with DNS-over-HTTPS and the agent-readiness scanner. The scanner should see authenticated DNS data and HTTP 200 responses for all `.well-known` resources.
