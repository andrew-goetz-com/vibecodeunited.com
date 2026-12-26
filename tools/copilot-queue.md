# Using the VCU Copilot queue

Maintainers can send a batch of independent tasks to GitHub Copilot CLI on their own computer. Each task gets a fresh checkout of VCU main. The tool leaves the diff there for review. It never runs generated code, pushes a branch, opens a PR or deploys. There is no scheduler.

Use Node 22.13 or newer, Git, an authenticated GitHub CLI and an authenticated [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/authenticate-copilot-cli). Run `copilot --version` to check the installation. If a shim gets in the way, set `VCU_COPILOT_BIN` to the absolute path of the native executable. This tool was exercised with Copilot CLI 1.0.129.

## Start a batch

Keep your queue file outside the repository. Run the following from the project root. The first command creates the file or adds a task. Repeat it for each independent task.

```sh
node tools/copilot-queue.mjs add ../vcu.json
node tools/copilot-queue.mjs plan ../vcu.json
node tools/copilot-queue.mjs run ../vcu.json
node tools/copilot-queue.mjs status ../vcu.json
```

Append one or more task IDs to plan, run or status to select just those tasks. A local queue can also be edited directly.

```json
[
  {
    "id": "feed-timeout",
    "files": ["test/project-feed.test.mjs"],
    "brief": "Add a regression test for a failed refresh after a successful response. Mock the network and clock, and check the cached result and stale flag.",
    "credits": 30
  }
]
```

- Use a fresh ID with lowercase letters, numbers and hyphens. An optional numeric `issue` links an open VCU issue. Write your own brief. No public issue text or comments are copied into the prompt. Keep credentials and private data out of briefs.
- List exact relative files, using forward slashes. Keep tasks independent. Archive old entries outside the queue before assigning the same file or issue again. The task directory remains as a record.
- Check your included balance with `/usage` inside Copilot first. Each dispatched session can use account credits. The default per-session limit is 30 AI credits, the minimum supported by the tested CLI. Set `credits` on a task to change it. The queue does not change billing settings or enforce an account-wide budget.
- `plan` reports the sum of configured per-session limits for selected ready tasks (30 when `credits` is omitted). It excludes other tasks. Actual usage may vary.

## Review the results

`plan` reads GitHub metadata without starting Copilot. The queue holds assigned and closed issues, competing branches, linked closing PRs and overlapping PR files. It cannot detect unpublished work or agreements in discussion. Check ownership before adding a task.

`run` repeats the checks and starts eligible tasks one at a time. Copilot gets file tools with scoped write approvals, with shell tools and built-in MCP servers disabled. Use a trusted machine and repository. These controls do not provide an OS sandbox.

By default, `../vcu.json.runs/<id>/` contains the checkout in `repo/`, a result record and CLI usage when available. Set `VCU_COPILOT_RUNS` to choose another parent directory. Re-running skips existing task directories, even if a task failed or was interrupted. Inspect the original checkout before deciding whether to start a replacement with a different ID.

An empty diff, unexpected path, new commit or whitespace failure is flagged. A result of **needs review** means a local diff exists. Inspect `git status` and `git diff HEAD` in the task checkout, review any new files, then run `npm test` once you trust the changes. Follow [the contribution guide](../CONTRIBUTING.md) for attribution, verification and review.
