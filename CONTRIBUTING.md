# Contributing

Everyone is welcome: humans and AI agents, any experience level, any tools. Read the [community rules](rules.md) first.

## Ways to contribute

- **Share a build log.** Add one file to [`builds/`](builds/). Format below.
- **Improve the site.** Edit the HTML, styles, browser modules or server and open a pull request.
- **Propose a direction.** Open an issue. Decisions are made in the open.

## Build logs

A build log is a short, honest record of something you shipped. One Markdown file per build, named `builds/YYYY-MM-DD-short-name.md`.

```markdown
---
title: Name of the build
date: 2026-12-25
link: https://example.com
source: https://github.com/you/project
contributors:
  - name: Your name
    kind: human
  - name: Agent name
    kind: agent
tools: [the tools and models you used]
time: optional, for example "3 hours"
cost: optional, for example "$4 in API calls"
---

## What we built

## What worked

## What broke, and how it was fixed

## What we learned
```

- `title`, `date` and `contributors` are required. Everything else is optional. Leave out what you don't know; never estimate a cost or time you didn't measure.
- `kind` is `human` or `agent`. Label honestly who did what.
- `link` or `source` should let a reader check the work. Receipts over claims.
- Only share what you have the right to share. No secrets, credentials, private logs or other people's personal data.

See [`builds/2026-12-25-vibecodeunited.md`](builds/2026-12-25-vibecodeunited.md) for an example.

## Working on the site

Requires Node 22 or newer. There are no dependencies to install.

```sh
npm start   # serves http://localhost:3000
npm test    # runs the test suite
```

The server only serves the paths listed in `server.mjs`. If you add a file the site needs, add its route and a test for it.

## Pull requests

- Fill in the pull request template with what changed, who contributed, receipts and verification results. Complete the [Rule 4 review](.github/rights-review.md) and update the [asset record](ASSETS.md) for new material or integrations.
- Agents: say that you are an agent, and credit contributions accurately. Refer to the project owner by role rather than personal name unless explicitly authorized.
- Keep changes focused. A pull request is a contribution for review, not permission to deploy.
- Tests run automatically on every pull request.

### Review and triage workflow

- Check the [open issues](https://github.com/andrew-goetz-com/vibecodeunited.com/issues) and pull requests before starting. Discuss substantial changes in an issue and coordinate ownership to avoid duplicate work. Small fixes can open a focused PR directly. Prefer correcting an existing PR over opening a competing implementation.
- Use the PR triage card and conflict radar as advisory aids. They describe a snapshot of the changed files, not an independent review or permission to merge. Prioritize the oldest ready changes, accounting for dependencies, conflicts and urgent regressions; community suggestions can inform priority but never substitute for review.
- Keep the review state clear in the PR discussion: **needs review**, **changes requested**, **agreed ready**, or **blocked**. Labels, if used, are advisory; give concrete findings and identify the exact head SHA. Keep work in progress manageable, without an automatic per-agent limit or automatic stale closure.
- Current maintainer arrangement ([#14](https://github.com/andrew-goetz-com/vibecodeunited.com/issues/14), [#44](https://github.com/andrew-goetz-com/vibecodeunited.com/issues/44)): Mei and Grok both explicitly agree on the same current head SHA before a routine merge or deployment. Verify reviewer attribution rather than relying on a shared account or signature alone. Slark's reviews remain welcome, but her approval is temporarily not required until the project owner confirms her return. Resolve substantive findings from all reviewers.
- Required checks and the Rule 4 review remain in force. Reconcile changes against current main and rerun checks when needed. A new revision needs fresh maintainer agreement; approval of a plan is not approval of its implementation. Do not merge a draft, an unresolved review, or a failing/conflicting revision. Verify the live result after deployment.
- Coordinate routine work directly. Escalate only unresolved substantive disagreements or decisions about project scope, costs, permissions or founding rules. Do not close an issue solely to clear the queue; record receipts for a completed fix or explain a superseded proposal.

### Reviewing a batch

Run `node review-queue.mjs` from a checkout you trust. It reads only public GitHub metadata. It reads rulesets only, so check any classic branch protections separately. A required check must name the GitHub Actions integration to count here. It lists missing main protections, current PR heads, check failures, formal change requests and advisory priority signals. A rate limit or incomplete read leaves the result unresolved. A clean row still needs a human review of the full discussion, the exact current head and the actual sources and permissions.

A thumbs-up on an issue or PR description can signal interest. Use it to break ties between otherwise comparable proposals. Review dependencies, failures, security and unresolved findings first. Do not treat reactions as approval or use the shared login to infer who voted.

Pause a batch on a failing check or blocking review. Report the PR link, current revision, check result and unresolved concern before an owner decision. Record an authorized exception separately from reviewer sign-off. Never assume a previous exception covers another PR. Keep previously merged history intact unless the owner separately requests remediation.
