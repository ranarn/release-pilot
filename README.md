<p align="center">
  <h1 align="center">✈️ Release Pilot</h1>
  <p align="center">
    <strong>The definitive GitHub Action for semantic versioning, tagging, changelog generation, and releases.</strong>
  </p>
  <p align="center">
    Powered by <a href="https://www.conventionalcommits.org/">Conventional Commits</a> · Zero config · One action does it all
  </p>
</p>

---

## Why Release Pilot?

Most release workflows require chaining 3+ actions together, configuring complex tools, or relying on deprecated projects. **Release Pilot** replaces all of that with a single, modern action:

| Feature | Release Pilot | Typical alternatives |
|---------|:---:|:---:|
| Conventional Commits parsing | ✅ Native | 🔗 Often an external dep |
| Version calculation | ✅ Built-in | ✅ |
| Changelog generation | ✅ Built-in | ⚠️ Often a separate action |
| GitHub Release creation | ✅ Built-in | ⚠️ Often a separate action |
| Job Summary | ✅ Built-in | ⚠️ Rare |
| Breaking change detection (`!` + footer) | ✅ Both | ⚠️ Varies |
| Pre-release support | ✅ | ⚠️ Varies |
| Floating major/minor tags (`v2`, `v2.3`) | ✅ Built-in | ⚠️ Often manual scripts |
| Node.js 24 + ESM | ✅ | ⚠️ Varies |
| Minimal dependencies* | ✅ | ⚠️ Varies |

<sub>* Only uses official `@actions/*` packages and `semver`.</sub>

## Quick Start

```yaml
name: Release
on:
  push:
    branches: [main]

permissions:
  contents: write

# Serialize releases so two pushes never race to create the same tag
concurrency:
  group: release
  cancel-in-progress: false

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0

      - name: ✈️ Release Pilot
        uses: ranarn/release-pilot@v1
        with:
          token: ${{ secrets.GITHUB_TOKEN }}
```

That's it. **Zero config.** Release Pilot will:

1. Parse all commits since the last tag using Conventional Commits
2. Determine the next SemVer version
3. Create an annotated git tag
4. Output the version, tag, and changelog

## Examples

### Tag + GitHub Release

```yaml
- name: ✈️ Release Pilot
  uses: ranarn/release-pilot@v1
  with:
    token: ${{ secrets.GITHUB_TOKEN }}
    create-release: true
    release-title: 'Release {{tag}}'
```

### Draft Release (Review Before Publishing)

Create releases as drafts so you can review, edit, or batch multiple releases before they go public:

```yaml
- name: ✈️ Release Pilot
  uses: ranarn/release-pilot@v1
  with:
    token: ${{ secrets.GITHUB_TOKEN }}
    create-release: true
    release-draft: true
    release-title: 'Release {{tag}}'
```

> Drafts are invisible to users until you publish them. Go to **Releases → Edit draft → Publish release** when you're ready. The Conventional Commits changelog is already written for you.

### Rolling Draft Release

Keep tagging every push, but publish only when you choose to. One draft release collects every change since the last published release:

```yaml
name: Release
on:
  push:
    branches: [main]

permissions:
  contents: write

# Two runs at once could each create a draft
concurrency:
  group: release
  cancel-in-progress: false

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0

      - name: ✈️ Release Pilot
        uses: ranarn/release-pilot@v1
        with:
          create-release: true
          rolling-draft: true
          release-title: 'Release {{tag}}'
```

Versions, tags and the `changelog` output work as without it. After tagging, and also on runs that create no tag, the action:

1. Points the draft at the tag it created, or else at the highest stable tag.
2. Starts the changelog at the highest stable tag with a published, non-prerelease release, or at the first commit when there is none. When that tag is the one the draft would point at, drafts are left alone.
3. Updates the draft that carries the `<!-- release-pilot:rolling-draft -->` comment and a tag of the same prefix, or creates one.

The draft is read again right before the update. If it was published or deleted during the run, it is left alone and steps 2 and 3 run once more. If the draft found then is also published or deleted, the run logs a warning, writes no release and leaves `release-changelog` empty; the next run refreshes the draft. A publish between that read and the update can still be overwritten.

> **Manual edits are overwritten:** each run rewrites the draft's tag name, title and body. Edit the notes after publishing, or right before publishing while no run is in progress. Drafts without the comment and published releases are not selected.

The draft always lists [commits outside the sections](#commits-outside-the-sections), under `📝 Other Changes` unless `changelog-other-section` is set, and [groups dependency updates](#grouped-dependency-updates) unless `group-dependency-updates` is `false`. The `changelog` output ignores both inputs; read `release-changelog` for the draft's changelog. A body over 125,000 characters is shortened: dependency lines go first, then the oldest entries, and a line says how many were left out.

`rolling-draft` requires `create-release: true` and a `concurrency` group with `cancel-in-progress: false`, shared by every run that can release (as `group: release` above), cannot be combined with `release-files`, and is ignored for prereleases. `release-draft` has no effect with it: the rolling release is always created as a draft.

Without the group, overlapping runs can each create a draft, leaving duplicates, or a draft can list already released changes until a later run rewrites it.

### Release with Build Artifacts

Upload files built earlier in the job as release assets:

```yaml
- name: ✈️ Release Pilot
  uses: ranarn/release-pilot@v1
  with:
    token: ${{ secrets.GITHUB_TOKEN }}
    create-release: true
    release-files: |
      dist/*.zip
      dist/*.exe
      !dist/*-debug.*
```

> The release is created as a draft, every file is uploaded, and only then is it published (unless `release-draft: true`). That order is what [immutable releases](https://docs.github.com/en/code-security/supply-chain-security/understanding-your-software-supply-chain/immutable-releases) require, since a published immutable release accepts no asset changes. A pattern that matches nothing fails the step before anything is tagged.

A pattern that matches a directory includes all files below it, at any depth, so `dist/*` also uploads files in subdirectories. Excluding a directory (`!dist/sub`) excludes everything below it. Use a pattern such as `dist/*.zip` to upload only files of one type directly in `dist/`.

### Tag + Use Version Downstream

```yaml
- name: ✈️ Release Pilot
  id: release
  uses: ranarn/release-pilot@v1
  with:
    token: ${{ secrets.GITHUB_TOKEN }}

- name: 🐳 Build Docker Image
  if: steps.release.outputs.released == 'true'
  run: |
    docker build -t myapp:${{ steps.release.outputs.version }} .
    docker push myapp:${{ steps.release.outputs.version }}
```

### Pre-release from Feature Branches

```yaml
- name: ✈️ Release Pilot
  uses: ranarn/release-pilot@v1
  with:
    token: ${{ secrets.GITHUB_TOKEN }}
    prerelease: true
    prerelease-suffix: beta   # omit to use the branch name as identifier
```

> When `prerelease-suffix` is omitted, the branch name is sanitised and used as the identifier. For example, a branch named `feature/my-api` produces `1.2.0-feature-my-api.0`, `1.2.0-feature-my-api.1`, etc.
>
> Prerelease mode runs on any branch, but pull request runs are always skipped.

### Dry Run (CI Validation)

```yaml
- name: ✈️ Preview Release
  uses: ranarn/release-pilot@v1
  with:
    token: ${{ secrets.GITHUB_TOKEN }}
    dry-run: true
```

### Custom Release Rules

```yaml
- name: ✈️ Release Pilot
  uses: ranarn/release-pilot@v1
  with:
    token: ${{ secrets.GITHUB_TOKEN }}
    custom-rules: 'hotfix:patch:🔥 Hotfixes,improvement:minor:💡 Improvements'
```

### Floating Major/Minor Tags (GitHub Action Style)

Automatically maintain `v2` → latest `v2.x.x` and `v2.3` → latest `v2.3.x` tags,
just like `actions/checkout@v7` does:

```yaml
- name: ✈️ Release Pilot
  uses: ranarn/release-pilot@v1
  with:
    token: ${{ secrets.GITHUB_TOKEN }}
    major-tag: true    # v2 always points to latest v2.x.x
    minor-tag: true    # v2.3 always points to latest v2.3.x
```

> When you release `v2.3.1`, Release Pilot creates three tags:
> - `v2.3.1` — the exact version (immutable)
> - `v2.3` — floats to latest `v2.3.x` (force-updated)
> - `v2` — floats to latest `v2.x.x` (force-updated)

## 📥 Inputs

| Input | Description | Default |
|-------|-------------|---------|
| `token` | GitHub token used to create the GitHub Release. Tags are pushed with the git credentials from `actions/checkout` (see [Requirements](#requirements)). | `${{ github.token }}` |
| `prefix` | Tag prefix. With an empty prefix, `v` tags count as versions only when there are no unprefixed version tags. | `v` |
| `default-bump` | Bump applied when no commit maps to a bump — including pushes with only `docs:`, `chore:`, `ci:` etc. or non-conventional commits. One of `patch`, `minor`, `major`, `none`, `false`. Both `none` and `false` skip the release in that case; `none` is recommended for libraries and actions. | `patch` |
| `initial-version` | Starting version when no tags exist. Must be valid semver. | `0.1.0` |
| `prerelease` | Enable prerelease mode. Runs on any branch (ignores `branches`); pull requests are still skipped. | `false` |
| `prerelease-suffix` | Prerelease identifier (e.g., `beta`) | Branch name |
| `branches` | Comma-separated release branch patterns (regex, anchored to full name). Ignored when `prerelease` is `true`. | `main,master` |
| `create-release` | Create a GitHub Release | `false` |
| `release-draft` | Create release as draft. No effect with `rolling-draft`, whose release is always a draft. | `false` |
| `rolling-draft` | Keep one draft release since the last published release; manual edits to it are overwritten. Requires `create-release: true` and a `concurrency` group. See [Rolling Draft Release](#rolling-draft-release). | `false` |
| `release-title` | Release title template (`{{version}}`, `{{tag}}`) | `{{tag}}` |
| `release-files` | Newline-separated glob patterns of files to upload as release assets (`!` excludes). Requires `create-release: true`. Each pattern must match a file and basenames must be unique. See [Release with Build Artifacts](#release-with-build-artifacts). | `''` |
| `annotated` | Create annotated tags | `true` |
| `commit-sha` | Override the commit SHA. Must be a full 40-character hex SHA. | `GITHUB_SHA` |
| `dry-run` | Calculate without creating anything | `false` |
| `custom-rules` | Custom commit type rules | `''` |
| `include-body-in-changelog` | Include commit body in changelog | `false` |
| `changelog-other-section` | Title of a changelog section for commits no other section covers. Empty omits them. See [Commits outside the sections](#commits-outside-the-sections). | `''` |
| `group-dependency-updates` | Collapse dependency updates into one changelog line per package. See [Grouped dependency updates](#grouped-dependency-updates). | `false` (`true` in a rolling draft) |
| `bump-minor-pre-major` | Below 1.0.0, turn major bumps (e.g. breaking changes) into minor bumps (`0.3.0` → `0.4.0`) | `false` |
| `allow-major` | When `false`, fail before tagging instead of releasing a new major version. See [Blocking accidental major versions](#blocking-accidental-major-versions). | `true` |
| `major-tag` | Create/update floating major tag (`v2` → latest `v2.x.x`) | `false` |
| `minor-tag` | Create/update floating minor tag (`v2.3` → latest `v2.3.x`) | `false` |

## 📤 Outputs

| Output | Description | Set when | Example |
|--------|-------------|----------|---------|
| `version` | New version without prefix | A version was calculated (also in dry run) | `1.2.3` |
| `tag` | New tag with prefix | A version was calculated (also in dry run) | `v1.2.3` |
| `major` / `minor` / `patch` | Components of the new version | A version was calculated (also in dry run) | `1` / `2` / `3` |
| `prerelease` | Prerelease identifiers of the new version, empty for stable | A version was calculated (also in dry run) | `beta.1` |
| `previous-version` | Previous version | A previous tag exists — not on pull request or non-release-branch skips | `1.2.2` |
| `previous-tag` | Previous tag | Same as `previous-version` | `v1.2.2` |
| `existing-tag` | Highest semver tag already on the commit being released (e.g. on a re-run). Informational: `version`, `tag` and `released` are unaffected | The commit carries such a tag — not on pull request or non-release-branch skips | `v1.2.2` |
| `existing-version` | Version of `existing-tag` without prefix | Same as `existing-tag` | `1.2.2` |
| `bump` | Bump type applied | Always | `minor` |
| `changelog` | Generated changelog (markdown), ending with a **Full Changelog** compare link when a previous tag exists | A version was calculated (also in dry run) | See below |
| `release-url` | URL to GitHub Release | A GitHub Release was created, or a rolling draft updated | `https://...` |
| `release-changelog` | Changelog of the rolling draft | `rolling-draft` with something to draft (also in dry run), unless the draft was published or deleted on both attempts | See below |
| `release-baseline-tag` | Published tag the rolling draft starts from | `rolling-draft` with a published release | `v1.0.0` |
| `release-assets` | JSON array of download URLs of the uploaded `release-files` | Always after input validation; `[]` when nothing was uploaded | `["https://.../app.zip"]` |
| `released` | Whether a new version tag was created. `true` regardless of whether a GitHub Release was made — check `release-url` for that. | Always | `true` |

Outputs that are not set read as an empty string, so guard downstream steps with `if: steps.<id>.outputs.released == 'true'`.

## Conventional Commits

Release Pilot follows the [Conventional Commits](https://www.conventionalcommits.org/) specification:

```
<type>[optional scope][!]: <description>

[optional body]

[optional footer(s)]
```

### Default Commit Types → Bumps

| Type | Bump | Changelog Section |
|------|------|-------------------|
| `feat` | **minor** | 🚀 Features |
| `fix` | **patch** | 🐛 Bug Fixes |
| `perf` | **patch** | ⚡ Performance |
| `revert` | **patch** | ⏪ Reverts |
| `docs` | none | 📚 Documentation |
| `style` | none | 💄 Styling |
| `refactor` | none | ♻️ Refactoring |
| `test` | none | ✅ Tests |
| `build` | none | 📦 Build |
| `ci` | none | 🔧 CI/CD |
| `chore` | none | 🧹 Chores |

### Commits outside the sections

Non-conventional commits and types without a section are left out of the changelog. Set `changelog-other-section` to list them in a last section, before the **Full Changelog** link:

```yaml
- name: ✈️ Release Pilot
  uses: ranarn/release-pilot@v1
  with:
    token: ${{ secrets.GITHUB_TOKEN }}
    changelog-other-section: 'Other Changes'
```

A non-conventional commit is listed by its subject line. Commits with `[skip ci]` are never listed, and neither are merge commits with a subject generated by git or GitHub (`Merge pull request #12 …`, `Merge branch '…'`, `Merge remote-tracking branch '…'` and the like). A merge commit with any other subject, such as the pull request title or your own `git merge -m` message, is listed like any other commit. A breaking change stays under Breaking Changes only, and bump detection is unaffected.

### Grouped dependency updates

With `group-dependency-updates: true`, dependency update commits leave their own sections and are listed per package in a collapsed **📦 Dependencies** section, after the type sections and before the `changelog-other-section` one:

```markdown
### 📦 Dependencies

<details>
<summary>6 updates across 2 packages</summary>

- @types/node 24.19.4 → 24.19.5
- vite 8.3.0 → 8.4.4 (5 updates)

</details>
```

Each line runs from the old version in the oldest commit to the new version in the newest commit (versions are not compared), and the totals count package updates, not commits.

A commit is grouped when its subject starts with `bump`, with no Conventional Commits prefix, the type `build`, `chore` or `deps`, or the scope `deps` or `deps-dev`. Its packages are read from the `Updates `<package>` from <old> to <new>` lines in the body, or without those from a `bump <package> from <old> to <new>` subject. A version may be wrapped in backticks, as Dependabot writes commit SHAs; they are not shown in the list. This matches Dependabot; other tools' formats are not recognized. Breaking changes, commits that name no package this way and commits with an `Updates` line that cannot be read stay where they are, and bump detection is unaffected.

### Breaking Changes → `major`

Breaking changes are detected via:

```
feat!: remove deprecated API
```

or:

```
feat: refactor authentication

BREAKING CHANGE: The auth token format has changed.
```

This also applies below 1.0.0: a breaking change during `0.x` releases `1.0.0`. To stay in `0.x` during initial development, set `bump-minor-pre-major: true` — breaking changes then bump minor (`0.3.0` → `0.4.0`) until you tag `v1.0.0` yourself (`git tag -a v1.0.0 -m "v1.0.0" && git push origin v1.0.0`) or turn the option off.

### Blocking accidental major versions

A `!` or a `BREAKING CHANGE:` footer is enough to release a new major version, for example when the footer ends up in a squash commit body by mistake. With `allow-major: false`, a run that would release one fails instead, before any tag, release or draft is created or changed.

A new major version is a higher major number (`1.4.4` → `2.0.0` or `2.0.0-beta.0`, `0.3.0` → `1.0.0`), or a prerelease becoming the first stable version of its major (`2.0.0-beta.1` → `2.0.0`, or `2.1.0-rc.0` → `2.1.0` while the highest stable version is `1.x`). Without any stable version, that means a major above 0 (`1.0.0-beta.0` → `1.0.0`, but not `0.1.0-beta.0` → `0.1.0`). The cause does not matter: breaking commits, custom rules and `default-bump: major` are treated the same. The initial release, the next prerelease of the same major and a breaking change that `bump-minor-pre-major` turns into a minor are not blocked.

A dry run fails too, so it can be used as a check. On failure `released` is `false`, `bump`, `previous-tag` and `previous-version` are set, and `version` and `tag` are empty. The error names both versions and the breaking commits.

A blocked run changes nothing: the breaking commit, or the prerelease that was about to become stable, is still there, so every later run also fails until you do one of these:

1. **The major version is intended:** run again with `allow-major: true`.
2. **It is a mistake:** tag the commit with the intended version by hand, e.g. `git tag -a v1.5.0 -m "v1.5.0" && git push origin v1.5.0`. The next run counts from that tag. It only does so if the tag is higher than every existing version tag, so to abandon a prerelease of the new major, delete its tags first (e.g. `git tag -d v2.0.0-beta.1 && git push origin --delete v2.0.0-beta.1`).

To allow a major version for one run only, turn the input on through `workflow_dispatch`:

```yaml
name: Release
on:
  push:
    branches: [main]
  workflow_dispatch:
    inputs:
      allow-major:
        description: 'Allow a new major version'
        type: boolean
        default: false

permissions:
  contents: write

concurrency:
  group: release
  cancel-in-progress: false

jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0

      - name: ✈️ Release Pilot
        uses: ranarn/release-pilot@v1
        with:
          # "false" on push, where there are no inputs
          allow-major: ${{ inputs.allow-major == true }}
```

Start that run from **Actions → Release → Run workflow**.

## How It Works

```mermaid
graph TD
    A[Push to release branch] --> B[Read local tags]
    B --> C[Get commits since last tag]
    C --> D[Parse conventional commits]
    D --> E[Determine bump type]
    E --> F{Bump detected?}
    F -->|Yes| G[Calculate next version]
    F -->|No + default=none/false| H[Skip — no release]
    F -->|No + default=patch/minor/major| G
    G --> Q{New major and allow-major: false?}
    Q -->|Yes| R[Fail the step]
    Q -->|No| I[Generate changelog]
    I --> J{Dry run?}
    J -->|Yes| K[Output results only]
    J -->|No| L[Create git tag]
    L --> M{Create release?}
    M -->|Yes| N[Create GitHub Release]
    M -->|No| O[Done]
    N --> O
    K --> O
    O --> P[Write Job Summary ✈️]
```

## Requirements

- **Checkout with full history:** Always use `fetch-depth: 0` in your checkout step. A shallow clone will cause the action to fail immediately with a clear error message.
- **Write permissions:** The job needs `contents: write`.
- **Checkout credentials push the tags:** Tags (including floating tags) are pushed with `git push`, using the credentials `actions/checkout` persists. Keep `persist-credentials` at its default (`true`). To push tags as a different identity (e.g. a PAT, so tag pushes trigger other workflows), pass that token to `actions/checkout` via its `token` input. The `token` input of Release Pilot is used for creating the GitHub Release.
- **Node.js 24:** This action runs on Node.js 24 (handled automatically by GitHub Actions).

## Notes

### `[skip ci]` commits are excluded

Commits containing `[skip ci]` (case-insensitive; also `[skip-ci]` and `[skip_ci]`) anywhere in the message — subject or body — are excluded from bump detection and the changelog.

> **Squash merges:** GitHub's default squash commit body lists every commit in the PR. If any of them carried `[skip ci]` (e.g. a bot commit), the squashed commit inherits it: GitHub skips the workflow, and Release Pilot ignores the commit. Edit the squash message, or keep the marker out of PR commits.

### Re-runs recover a missing release

If a run pushed the tag but failed before creating the GitHub Release, re-running it (or the next run with no new commits) creates the missing release for the latest tag, with the changelog since the tag before it. This only happens when `create-release` is `true`; existing releases, including drafts, are left untouched. With `rolling-draft`, such a run refreshes the draft instead.

With `release-files`, a re-run also completes an interrupted upload: when the latest tag points at the commit being released and its release is still a draft, the files replace same-name assets and the release is published (unless `release-draft: true`). A published release is never changed, so the step fails instead. When the latest tag points at an older commit (only `[skip ci]` commits since), no files are uploaded, because they were not built from the tagged commit.

On such a re-run `tag` and `version` stay empty and `released` is `false`, since no new version was created. Later steps that need the tag of the commit (to deploy or notify) read `existing-tag` instead:

```yaml
- name: ✈️ Release Pilot
  id: release
  uses: ranarn/release-pilot@v1
  with:
    create-release: true

- name: 🚀 Deploy
  if: steps.release.outputs.released == 'true' || steps.release.outputs.existing-tag != ''
  env:
    TAG: ${{ steps.release.outputs.tag || steps.release.outputs.existing-tag }}
  run: ./deploy.sh "$TAG"
```

### Branch patterns are fully anchored regex

Each pattern in `branches` is wrapped as `^pattern$` before matching. Use `release/.*` to match all branches starting with `release/`. Invalid regex patterns fall back to exact string comparison.

### Floating tags use force-push

`major-tag` and `minor-tag` are force-updated on each release. This is intentional — it is the standard GitHub Actions versioning pattern (`actions/checkout@v7` does the same thing).

## Changelog

See [Releases](https://github.com/ranarn/release-pilot/releases) for the full version history and changelogs.

## License

MIT © Jonas Ranerfors
