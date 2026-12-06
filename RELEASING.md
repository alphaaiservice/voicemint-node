# Releasing @voicemint/sdk

Releases are cut by pushing a tag. `.github/workflows/release.yml` then checks
the version, runs CI, publishes to [npm](https://www.npmjs.com/package/@voicemint/sdk)
with trusted publishing (OIDC, with provenance) and creates the GitHub Release.

## Cut a release

1. Bump the version in **both** places (the workflow fails if they differ):
   - `package.json` → `version` (`npm version X.Y.Z --no-git-tag-version`
     also updates `package-lock.json`)
   - `src/version.ts` → `VERSION`

   While the major version is 0, a breaking change bumps the minor version.
   A pre-release (`X.Y.Z-rc.1`) is published under the npm dist-tag `next`
   and marked as a pre-release on GitHub; `X.Y.Z` goes to `latest`.
2. Add a `## X.Y.Z` section at the top of `CHANGELOG.md`. It becomes the
   GitHub Release notes, and the release fails without it.
3. Check locally, then merge to `main` through a pull request:

   ```bash
   .github/scripts/release-verify.sh X.Y.Z   # prints the release notes
   npm ci && npm test && npm pack --dry-run
   ```
4. Tag the merged commit on `main` and push the tag:

   ```bash
   git switch main && git pull
   git tag -a vX.Y.Z -m "@voicemint/sdk X.Y.Z"
   git push origin vX.Y.Z
   ```
5. Approve the `npm` environment deployment in the Actions run if the
   environment has required reviewers.

### Dry run

Actions → **Release** → Run workflow, leave **dry_run** ticked: every check
plus `npm publish --dry-run`, nothing published. A manual run on a tag with
**dry_run** unticked publishes, which is how a failed release is retried.

## One-time setup

### GitHub (repository settings)

- **Environments → New environment → `npm`**. Recommended: required
  reviewers, and deployment tags limited to `v*`.
- Secret `NPM_TOKEN` (environment `npm`): **only for the first publish**, see
  below. Delete it once trusted publishing works.

### npm

1. The `@voicemint` scope must be an npm organization (`voicemint`) owned by
   the Alpha AI Service npm account.
2. **First publish.** npm can only attach a trusted publisher to a package
   that exists. Either publish 0.x once by hand from a clean checkout of the tag
   (`npm publish --access public`, 2FA prompt), or create a short-lived
   granular access token (packages: read and write, scope `@voicemint`), store
   it as the `NPM_TOKEN` environment secret, push the tag, then delete the
   secret and the token.
3. **Trusted publisher.** npmjs.com → `@voicemint/sdk` → Settings → Trusted
   publishing → GitHub Actions:

   | field | value |
   |---|---|
   | Organization or user | `alphaaiservice` |
   | Repository | `voicemint-node` |
   | Workflow filename | `release.yml` |
   | Environment name | `npm` |

4. Then, under Settings → Publishing access, choose **Require two-factor
   authentication and disallow tokens** so only the workflow can publish.

## What the workflow checks

- tag == `v` + `package.json` version == `src/version.ts` version;
- `CHANGELOG.md` has a non-empty section for the version;
- `ci.yml` (build, typecheck and tests on Node 18/20/22, `npm pack`);
- `npm publish --dry-run`.
