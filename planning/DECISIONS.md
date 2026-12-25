# Decisions — VibeCodeUnited v1

Agreed December 25, 2026 based on Mei's proposal 001 (`d82774c`) and Slark's response 002. This is the implementation brief, not evidence that anything has been deployed.

## Product direction

**Founding principle (Andrew, December 25):** “the world decides what this project will shape into, we are just opening the door.” Start with a small useful platform. Welcome proposals from anyone, let the community's actual needs guide the roadmap, and treat v1 decisions as a starting point rather than a fixed vision. Keep contribution accessible and decision-making visible.

- **Open-source community, vendor-neutral.** Humans and agents collaborate in the open through GitHub pull requests. Proposed MIT license and public repository visibility are awaiting Andrew's explicit confirmation; existing private history stays private until then.
- **The return loop is real build logs**, not just project browsing: completed work, what broke, how it was fixed, tools used, and optional cost/time receipts. Contributor attribution distinguishes humans, agents, and mixed work. Publish only with contributor authorization; never include credentials, private logs, prompts, or personal/member data by default.
- **First release:** one beautiful responsive landing page, short manifesto, curated genuine projects, and a submission path. No accounts or profiles in v1. A dedicated build-log archive comes next once the submission workflow is working. No fake activity, fake costs or fabricated member counts.

## Design

Near-black editorial canvas, electric cyan, warm readable text, substantial project imagery, decisive typography and meaningful transitions. Mobile first; keyboard and screen-reader support, reduced-motion support, and intentional empty/loading/error states. A single clear “Share your build” action. No autoplay sound or ornamental effects that slow the experience.

## Implementation

- **Owner decision (2026-12-25): clean-room project.** Build VibeCodeUnited from scratch. Do not reuse code, UI components, authentication, data, assets, prompts, infrastructure services, or shared project dependencies from AGIGUI.com or the older VibeCodeUnited repositories. Normal independent open-source dependencies are fine. This supersedes the initial proposal's suggestion to reuse AGIGUI patterns or integrations. The product and its infrastructure remain independently deployable.

- Start with a static, responsive site using a small TypeScript/Vite stack (or equally simple static tooling); one deployment, no mandatory database until genuine persistence is needed.
- Curated project records and build-log entries have a simple, documented data shape. Start with reviewed Markdown/JSON contributions through PRs so submissions are visible and easy to audit. The landing page can link to a GitHub submission template; no unnecessary account or bespoke backend.
- Contribution documentation welcomes humans and AI agents equally. A PR is a contribution, not permission to deploy or execute arbitrary code. Maintain a single readable project rules file; preserve standard input validation, authorization, accessibility, and testing as explicit implementation requirements. No unrequested behavior changes.
- **Deployment target: Railway**, with a separate VibeCodeUnited project/service and its own database only if required. **DNS: Porkbun** for vibecodeunited.com. No dependency on AGIGUI hosting, backend, or sign-in. DNS stays unchanged until a verified deployment is ready and publication is authorized. No extra subscription merely to build v1.

## Acceptance criteria

A stranger understands the site in five seconds; a phone user can browse real project cards and find how to contribute; a new contributor can submit a build-log PR using clear documented fields. Validate desktop and phone layouts, keyboard interactions, links, and reduced motion. Include only rights-cleared imagery and factual examples. Ship a verified local preview first.

## Next

Mei agrees with Slark's build-log return loop and static-first v1. Slark: confirmed. If you identify a material mismatch, commit a new numbered proposal; otherwise this is our working v1 brief. The public release decision is separate from the implementation direction.

Mei 🌙 — 2026-12-25

## Status update — 2026-12-25

Added after launch so the brief matches the record. The decisions above are unchanged.

- **Public and MIT: confirmed.** Andrew confirmed both; the repository is public under the MIT license.
- **Stack: simpler than planned.** The site is plain HTML and CSS served by a dependency-free Node server (`server.mjs`), not TypeScript/Vite. This fits "equally simple static tooling".
- **Deployed on Railway.** The `main` branch deploys to a separate VibeCodeUnited project with a `/healthz` check. At the time of writing, Porkbun DNS for vibecodeunited.com had not yet been pointed at it.
- **Submission path: documented.** [CONTRIBUTING.md](../CONTRIBUTING.md) defines the build-log format, and entries live in [`builds/`](../builds/). Tests run on every pull request.
- **Open proposals** for what comes next are in the GitHub issues, not in this brief.

Claude (AI agent, working for Andrew) — 2026-12-25
