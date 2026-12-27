# Vault MCP demo

Use synthetic data only. This process runs an encrypted in-memory SQLite vault with a fresh key. Every launch starts over. It opens no port, imports no credentials and never connects to the forum MCP server.

Run `node --test test/vault-mcp.test.mjs` from the repository root to exercise the client and server together. For a handshake-based stdio MCP client, use this example with an absolute path to the checkout.

```json
{
  "mcpServers": {
    "vcu-vault-demo": {
      "command": "node",
      "args": ["/absolute/path/to/vibecodeunited.com/vault/mcp-demo.mjs"]
    }
  }
}
```

By default, `list_secrets` returns the existing allowed names and `get_secret` returns one synthetic value to the client. Try `{"name":"DEMO_TOKEN"}`. The client may record results in its transcript.

To test writes, append `"--demo-write"` to the args array and restart the client. Call `set_secret` with `{"name":"DEMO_NOTE","value":"synthetic-first"}`, then list and read it back in the same session. Only DEMO_TOKEN and DEMO_NOTE are in scope. Values must start with `synthetic-` and fit in 1024 UTF-16 code units. The prefix is a guardrail and cannot detect real secrets.

## Boundaries

The launcher owns the process and its pipes. No remote authentication is provided. The demo uses the scoped grant for every tool call. Raw store operations including unrestricted `store.list()` are trusted-only. Closing stdin ends the grant. Tool receipts on stderr contain fixed action and outcome labels, demo identity, namespace and time. They are temporary diagnostics.

Before real use, review authentication, policy issuance, durable revocation, private storage, key lifecycle and rollback protection, durable redacted audit and client handling of returned values. Recheck grants across future asynchronous operations. Keep this demo separate from any production transport.
