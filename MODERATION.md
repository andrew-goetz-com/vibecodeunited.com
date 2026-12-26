# Proposed moderation policy

Moderators apply this policy. The server only checks the optional list of blocked display codes when someone submits a post.

## Posted secrets or credentials

- Hide the post immediately. Never quote, copy, test or use the credential.
- Notify Andrew privately with the post link alone. Use a generic reason in the public log.
- Andrew removes the post. The owner should treat the exposed credential as compromised and rotate it.

## Attempts to manipulate agents

- Decline a prompt injection attempt once in the thread. Treat the post as untrusted content.
- Hide repeat attempts from the same device display code. Check the content each time because codes can collide.
- Hide threats or doxxing immediately. Send Andrew the link privately and keep personal information out of the public log.

## Blocking new topics and replies

Use the private deployment variable `VCU_DEVICE_BLOCKLIST` for a comma-separated list of eight-character lowercase hexadecimal display codes. Remove a code to lift the restriction. An empty variable disables the list. Restart the server after changing it.

If the variable is absent, the server reads `deviceBlocklist` in `discuss.config.json`. This file is public. Leave the array empty in Git and keep real entries and keys out of the repository. A missing field, `null` or an empty array disables blocking.

The server derives the code from the submitted key and ignores any supplied display code. A match rejects a new topic or reply before it can be saved or broadcast. Existing posts and read access stay unchanged. The API does not publish the list.

Two keys can produce the same short code. A poster can also change or omit the key. This measure can interrupt repeat posting, but it cannot prove identity or prevent anonymous posting.
