# Vault access console

From the repo root run `node vault/dashboard/server.mjs` and open the printed loopback address on the same machine. Use a trusted single-user machine. Stop with Ctrl+C. Do not forward the port or attach this server to a public route.

The lab uses its own temporary SQLite database, generated wrapping key, two public samples and fictional agents. No Railway configuration is read. A clean shutdown deletes the lab. Grants expire in one hour. Restart to reset the lab and operator. The browser receives fixture choices and redacted receipts, never bearer tokens or their digests.

Try a DEMO_NOTE read as atlas. Expect a denial. Edit atlas, enable DEMO_NOTE, then repeat. Filter receipts by outcome. Revoke atlas and check that it leaves the active list. Only the operator can set samples here. The write checkbox controls the underlying grant.

## Private operator check

The probe must be reviewed and present in the service image first. From an already authorized Railway SSH session in vault-pilot, run `node vault/hosted/probe.mjs` at the repository root. Use a quiet period with no other fixture writers. This checks the running server via loopback and creates a temporary DEMO_NOTE grant. It rewrites the existing public sample or initializes a missing note. It checks a second SQLite connection, not a container restart. The grant is revoked in cleanup. If the process is interrupted, review the local receipts for a probe agent and revoke it using the owner CLI. Share only the status line. Never share an SSH key, token or wrapping key.

## MCP onboarding rehearsal

1. Rehearse name and write restrictions in the lab. Confirm the intended agent, allowed names, duration and client handling of transcripts with the owner.
2. Keep external onboarding disabled until the owner authorizes a verified private client path. Never add a public domain for this step.
3. After approval, the owner can run `node vault/hosted/start.mjs issue sample-reader DEMO_NOTE` inside the private TTY. Omit --write for readers. Transfer the one-hour credential only through an authorized secure channel.
4. In an approved client on the private network, choose Streamable HTTP, the private service URL ending in /mcp and a bearer header supplied by the client's protected credential store. Never put tokens in URLs, checked-in files or chat.
5. Check tools/list, list_secrets, a permitted get_secret and an out-of-scope denial. Revoke via `node vault/hosted/start.mjs revoke sample-reader` and verify the next request returns 401. Keep tests synthetic.
