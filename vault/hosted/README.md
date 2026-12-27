# VCU Vault serverless pilot

This is a synthetic MCP service. Only DEMO_NOTE and DEMO_TOKEN can be assigned the public fixtures synthetic-blue and synthetic-green. Never send a real credential as an argument. There is no web UI or real-secret mode.

## Deploy after review and budget approval

1. Use the separate private VCU Vault project on the existing Pro workspace. Pin the reviewed commit. Disable automatic deploys and previews. Use the repository root with the custom configuration path /vault/hosted/railway.json. Verify the start command runs vault/hosted/start.mjs, never the forum. Use Node 22.13+ or 24.
2. Enable serverless, one replica and a dedicated volume mounted at /data. Check the Railway mount variable and restrict volume and console access to the owner. Keep the database off any shared filesystem. SQLite requires single-instance maintenance downtime.
3. Supply PILOT_ORIGIN as the exact external HTTPS origin without a trailing slash. Set PILOT_KEY through an owner-controlled sealed secret, 32 random bytes encoded as unpadded base64url. Keep a separately protected recovery copy outside Railway. Never include the key in Git, logs, support transcripts or the database backup. The pilot wraps a fresh data key per write using AES-256-GCM. The process can access the wrapping key, so this is not KMS isolation.
4. Verify privately before routing traffic. GET /healthz returns only readiness. POST /mcp requires a Bearer token, JSON body and a matching Origin when present. Use a client with configured authorization headers, no query tokens. Disable request body and authorization logging. Verify rejection without credentials, scope denial, revocation and no-store responses. No browser cookie auth or cross-origin requests. Keep the public forum and its MCP unchanged.

## Owner operations

Run from a private interactive service terminal. Issue prints a token once to a TTY. Deliver via an approved secret channel only. One active token per agent, valid one hour. Reissuing invalidates the prior token. Append --write only for an approved writer.

    node vault/hosted/start.mjs issue agent-one DEMO_NOTE
    node vault/hosted/start.mjs revoke agent-one
    node vault/hosted/start.mjs invalidate-all

Only a token digest is stored. Each call checks the current grant inside the same SQLite write transaction as the tool operation and receipt. Revocation applies to the next transaction. Receipts have timestamp, agent, operation, permitted name and outcome. No raw inputs, token or value. Unknown, expired and revoked credentials return 401 without persistent writes. The service admits 30 authenticated requests per agent and 120 overall in a rolling 60 seconds, counting protocol calls, denials and operation failures. Excess calls return 429 without new receipts. The latest 1,024 receipts persist across restarts, including owner operations. Older history is discarded and SQLite can reuse its pages. This limits rows, not the database file size in bytes. Transport rejections before dispatch are not recorded.

These controls cannot stop unauthenticated traffic from waking the app. Keep ingress private pending separate verification of upstream access controls and request limits. Monitor disk usage. No background poller is required.

## Recovery drill

Run node --test test/vault-hosted.test.mjs. It exercises a consistent SQLite VACUUM INTO snapshot, rejecting a wrong key, clearing restored grants and reading the original fixture with a new grant.

For the pilot, take a restricted encrypted volume backup before changes. Confirm backup costs and retention separately. For restore, disconnect ingress and stop the app first. Restore into an isolated volume with the same recovery key, keep private permissions, run invalidate-all offline and verify old tokens fail before reconnecting. Reissue grants individually and check a known fixture. Never resume directly from an old snapshot with live grants. If key access is lost, keep service offline and recover the original key or reset an empty pilot. To rotate this disposable pilot, retire the old volume and grants, create a fresh key and empty volume, then recreate the test fixtures.

Before any real use require a separate review of external KMS integration, key rotation, off-service immutable audit, ingress throttling, recovery and rollback protection, authentication lifecycle and private Postgres. A volume backup can roll back local audit history. The pilot provides no automatic failover.
