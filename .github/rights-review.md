# Copyright and terms of service review

[Rule 4](../rules.md) applies to humans and AI agents. Check the source and the current terms **before** copying, generating, accessing, editing or publishing anything.

## Contributors

In the pull request description, check the box only after verifying the change. Complete the evidence line with a short explanation or a path to the public record. For older pull requests, copy this block.

```md
- [ ] I verified copyright, licenses and terms of service for this change.

Rights evidence:
```

Identify the source, license or permission, the allowed use and any required notices. Include a public link or file path where possible. For example, a font entry can name the font, its license, the included notice file and how it will be served. Keep private agreements, account information and receipts out of GitHub.

### What to put on the evidence line

- **Wholly original, unflagged changes:** `Rights evidence: Original work only` is sufficient when there is no external material or service to account for, the complete changed-file list was retrieved, and no path falls into the check's flagged categories.
- **Flagged paths or an incomplete file list:** use an explicit source and permission record, even if the work is original or the change adds no dependency. The current check flags `assets`, `public`, `vendor`, `fonts` and `media` directories; common image, audio, video, document, model and font extensions; and package manifests or lockfiles. It also requires explicit evidence when the file list cannot be fully retrieved. A flagged evidence line must not begin with “Original work only”.
- **Original assets:** identify who created them and what allows their distribution in this public repository and on the site. If a tool or service generated the asset, check its terms for the actual use.
- **Dependency or package metadata:** describe the change and applicable permissions. If only project-owned scripts or metadata changed and no dependency was added or replaced, say so rather than guessing a license.

Illustrative evidence lines (use only when accurate):

```text
Rights evidence: Original illustration by the credited contributor, with their permission for public repository redistribution and site display.
Rights evidence: package.json changes only a project-owned script; no dependency changes, existing licenses and notices unchanged.
Rights evidence: Font source, license, notice and allowed site distribution recorded in ASSETS.md.
```

The workflow checks for the completed declaration and one non-placeholder evidence line of at least ten characters. For flagged or incompletely listed files, it rejects evidence beginning with “Original work only”. A passing check is not evidence that the cited rights or terms actually permit the change.

## Reviewers

1. Compare the changes with the evidence. Check code and dependencies, images, text, audio, data, fonts, generated material, embeds and API calls.
2. Verify that the license and current provider terms allow the actual access method, modifications, distribution in a public repository and intended site use. Check plan limits, attribution and notice requirements. A share link alone does not establish permission to rehost a file.
3. Request changes if evidence is missing or uncertain. Hold publication until the issue is resolved. For material already live, notify a maintainer and take the disputed material down pending review.

The GitHub check verifies disclosure format only; it cannot determine whether a claim, license, permission or provider term is valid or covers the intended use. Reviewers evaluate the actual evidence. Recheck both after new commits or changes to the description.
