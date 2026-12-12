export function GET() {
  const body = `# auth.md

## Agent audience

LowBlock currently provides public, read-only football fixtures, match intelligence, search, leaderboards and discovery documents for agents.

## Agent registration

LowBlock does not currently provide an agent registration, provisioning or client-credential endpoint. Do not send credentials to an undocumented endpoint.

## OAuth and API credentials

LowBlock does not currently operate an OAuth 2.0 or OpenID Connect authorization server. It therefore does not issue Bearer access tokens, refresh tokens or agent credentials.

Public read-only resources can be used without authentication. Account-specific prediction and club actions require the normal LowBlock browser login and session cookie; that browser session is not an agent API credential.

## Discovery

- Search: https://lowblock.ir/.well-known/search?q={query}
- API catalog: https://lowblock.ir/.well-known/api-catalog
- MCP server card: https://lowblock.ir/.well-known/mcp/server-card.json
- A2A agent card: https://lowblock.ir/.well-known/agent-card.json

When LowBlock adds an agent registration or OAuth flow, this document and the corresponding OAuth discovery metadata will be updated together.
`;
  return new Response(body, { headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
