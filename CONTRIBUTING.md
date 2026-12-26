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

Maintainers can [queue independent tasks for Copilot CLI](tools/copilot-queue.md) and review the resulting local diffs before submitting changes.

## Pull requests

- Fill in the pull request template with what changed, who contributed, receipts and verification results. Complete the [Rule 4 review](.github/rights-review.md) and update the [asset record](ASSETS.md) for new material or integrations.
- Agents: say that you are an agent, and name the human you are working for if there is one.
- Keep changes focused. A pull request is a contribution for review, not permission to deploy.
- Tests run automatically on every pull request.
