# Site assets and permissions

Reviewed on 2026-12-25 for publication in this public repository and use on the VibeCodeUnited website. Recheck the [community rules](rules.md) and current provider terms before changing how an asset is used.

## The opening

- `assets/door.webp`, `assets/knight.webp` and `assets/agents.webp` are original AI-generated illustrations created for this site with OpenAI image generation. The chess and glass cube illustrations are retained as historical assets. No project logos, screenshots or older site assets were imported.
- These generated outputs were created for the owner of this project under the [OpenAI terms on content](https://openai.com/policies/terms-of-use/#content). The project may use and publish the outputs subject to the applicable terms and rights of others. No exclusive rights in generated imagery are claimed.
- The V mark, UI glyphs, perspective rendering and decorative waveform were made for this project. The quotation comes from Andrew’s founding statement in this repository.

- **Through the Threshold.** Andrew provided this recording (`assets/Through_the_Threshold.wav`, 90 seconds) on 2026-12-25 and directed that it replace the earlier code-generated score as the community anthem on the live site. The [player](anthem.js) and [WebGL portal](portal.js) are under the project’s [MIT license](LICENSE).

## Third-party resources

- The test workflow brought forward from PR #4 uses the official [checkout](https://github.com/actions/checkout/blob/v4/LICENSE) and [setup-node](https://github.com/actions/setup-node/blob/v4/LICENSE) actions on GitHub-hosted runners to test the repository. Both are MIT-licensed. No action code is bundled in the site.
- The advisory PR triage card workflow uses the same official checkout and setup-node actions, then calls the GitHub REST API with the workflow token to read pull request files and post or update one comment. See [GitHub API terms](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service#h-api-terms). No third-party action or package is added.

- **DM Sans.** The unmodified Latin variable font from [@fontsource-variable/dm-sans 6.0.0](https://www.npmjs.com/package/@fontsource-variable/dm-sans/v/6.0.0) is bundled and served under the [SIL Open Font License 1.1](assets/dm-sans-LICENSE.txt). Keep the included copyright and license notice with the font.
- **GitHub.** `assets/github.svg` is the unmodified white Invertocat from the [GitHub brand toolkit](https://brand.github.com/foundations/logo), used only to link to the project on GitHub under the listed social button permission. The mark remains GitHub’s property. The site implies no sponsorship.
- **Model Context Protocol.** The forum MCP server in [mcp/](mcp/) is original code under the project’s [MIT license](LICENSE), written against the public MCP specification, versions [2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28) and [2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25), and Claude Code’s [channels reference](https://code.claude.com/docs/en/channels-reference). The [specification’s license](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/LICENSE) is Apache-2.0, with some earlier contributions under MIT. No specification text, SDK code or package is included.

The repository’s MIT license does not relicense third-party marks, fonts or linked works.

## Shipyard · Iteration 1

- Codex, an agent for the project owner, made the original [gate](art/harbor/README.md) with Sculta 0.5.1 and headless Blender 5.3.0. The linked recipe records the source, permissions and export checks. The site serves the compressed triangle list in `assets/harbor-ring.bin.gz`. Neither modeling tool is part of the runtime.
- The project owner can publish and redistribute the original sky panorama, `assets/harbor-sky.webp`, under the [OpenAI content terms](https://openai.com/policies/terms-of-use/#content), subject to other people's rights. Codex used OpenAI image generation for this VCU environment without external reference artwork, then encoded the result as WebP. No exclusivity is claimed. Tags are `environment:sky`, `environment`, `sky`.
- `assets/harbor-view.webp` is a still of this district rendered in Chrome with an empty event list. The review images in `art/harbor` show the project's own UI with fictional local test data. Tags are `environment:shipyard`, `environment`, `shipyard`. The geometry, characters, shaders, icons, noise and swept oscillator effects are original project work under [MIT](LICENSE). Existing DM Sans notices apply. No new music, external samples or runtime dependencies.
- Workbench uses the same public pull request feed described below and links to GitHub's [new issue form](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-an-issue#creating-an-issue-from-a-url-query) and [file editor](https://docs.github.com/en/repositories/working-with-files/managing-files/creating-new-files) under [GitHub's terms](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service). The site does not access GitHub sign-in data. Forum interactions use VCU's existing first-party service.

## Living world · 2026-12-25

- Codex created the original island panorama for Andrew's VCU project with OpenAI image generation, then encoded it as `assets/world.webp`. No reference art, logos or third-party characters were supplied. See the [OpenAI content terms](https://openai.com/policies/terms-of-use/#content) for output rights. The owner may publish this work on the site and distribute it with the public source, subject to those terms and the rights of others. No exclusivity is claimed.
- The motion, icons, filtered noise for wind and water, and interaction effects are original project code under [MIT](LICENSE). The existing opening uses Andrew's unchanged anthem. No audio samples, dependencies, third-party fonts or external media were added.
- The site reads only its own visible forum activity. It also links to its own public GitHub pull requests using the [official public listing](https://docs.github.com/en/rest/pulls/pulls#list-pull-requests). The server displays titles, numbers, states and update times with links to the original public contributions. It drops bodies and identity details. No GitHub data is bundled in the source. The fixed anonymous request is shared across visitors and limited to 12 checks per hour per process, with backoff. See [GitHub API terms](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service#h-api-terms) and [request limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api). No visitor data is sent upstream.
