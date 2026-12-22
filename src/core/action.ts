/**
 * Core action orchestrator.
 *
 * Ties together all modules to execute the Release Pilot workflow.
 */

import type { DraftRefresh } from '../release/summary.js'
import type { ActionConfig, BumpType, ReleaseInfo, TagInfo } from './types.js'

import * as path from 'node:path'
import * as core from '@actions/core'
import * as semver from 'semver'

import { createAnnotatedTag, createLightweightTag, forceUpdateTag, getBranchFromRef, getCommitsBetween, isPullRequest, isShallowClone, listTags, setupGit } from '../git/git.js'
import { createRelease, findRelease, isDraftRelease, listReleases, publishRelease, updateRelease, uploadReleaseAssets } from '../git/github.js'
import { generateChangelog } from '../release/changelog.js'
import { isSkipCi, listNonConventionalCommits, parseCommits } from '../release/commits.js'
import { buildDraftBody, findBaselineTag, findRollingDrafts, findStableTag } from '../release/draft.js'
import { parseReleaseFiles, resolveReleaseFiles } from '../release/files.js'
import { withCommandsStopped } from '../release/log.js'
import { determineBump, mergeRules, parseCustomRules } from '../release/rules.js'
import { writeDraftSummary, writeSummary } from '../release/summary.js'
import { findLatestStableTag, findLatestTag, findPreviousTag, findTagOnCommit } from '../release/tags.js'
import { formatReleaseTitle } from '../release/title.js'
import { calculateVersion, isNewMajor, stripLeadingV, versionComponents } from '../release/version.js'

/**
 * Parse action inputs into a typed configuration.
 */
function getConfig(): ActionConfig {
  const customRulesInput = core.getInput('custom-rules')

  return {
    token: core.getInput('token', { required: true }),
    prefix: core.getInput('prefix'),
    defaultBump: core.getInput('default-bump') as BumpType | 'false',
    initialVersion: core.getInput('initial-version'),
    prerelease: core.getBooleanInput('prerelease'),
    prereleaseSuffix: core.getInput('prerelease-suffix'),
    branches: core
      .getInput('branches')
      .split(',')
      .map(b => b.trim())
      .filter(Boolean),
    createRelease: core.getBooleanInput('create-release'),
    releaseDraft: core.getBooleanInput('release-draft'),
    releaseTitle: core.getInput('release-title'),
    annotated: core.getBooleanInput('annotated'),
    commitSha: core.getInput('commit-sha'),
    dryRun: core.getBooleanInput('dry-run'),
    customRules: parseCustomRules(customRulesInput),
    includeBodyInChangelog: core.getBooleanInput('include-body-in-changelog'),
    changelogOtherSection: core.getInput('changelog-other-section'),
    // getBooleanInput throws on an empty string, and unset means on for a rolling draft
    groupDependencyUpdates: core.getInput('group-dependency-updates') ? core.getBooleanInput('group-dependency-updates') : undefined,
    rollingDraft: core.getBooleanInput('rolling-draft'),
    bumpMinorPreMajor: core.getBooleanInput('bump-minor-pre-major'),
    allowMajor: core.getBooleanInput('allow-major'),
    majorTag: core.getBooleanInput('major-tag'),
    minorTag: core.getBooleanInput('minor-tag'),
    releaseFiles: core.getInput('release-files'),
  }
}

/**
 * Run the Release Pilot action.
 */
export async function run(): Promise<void> {
  const config = getConfig()

  core.setSecret(config.token)

  if (!semver.valid(config.initialVersion)) {
    core.setFailed(`Invalid initial-version value: "${config.initialVersion}". Must be a valid semver string (e.g. "0.1.0").`)
    return
  }

  const validDefaultBumps = ['patch', 'minor', 'major', 'none', 'false'] as const
  if (!(validDefaultBumps as readonly string[]).includes(config.defaultBump)) {
    core.setFailed(`Invalid default-bump value: "${config.defaultBump}". Must be one of: ${validDefaultBumps.join(', ')}`)
    return
  }

  const { GITHUB_REF, GITHUB_SHA } = process.env
  if (!GITHUB_REF) {
    core.setFailed('Missing GITHUB_REF environment variable.')
    return
  }

  const commitRef = config.commitSha || GITHUB_SHA
  if (!commitRef) {
    core.setFailed('Missing commit SHA. Set commit-sha input or ensure GITHUB_SHA is available.')
    return
  }

  if (config.commitSha && !/^[0-9a-f]{40}$/i.test(config.commitSha)) {
    core.setFailed(`Invalid commit-sha value: "${config.commitSha}". Must be a full 40-character hex SHA.`)
    return
  }

  const releaseFilePatterns = parseReleaseFiles(config.releaseFiles)
  if (releaseFilePatterns.include.length > 0 && !config.createRelease) {
    core.setFailed('release-files requires create-release: true.')
    return
  }
  if (config.rollingDraft && !config.createRelease) {
    core.setFailed('rolling-draft requires create-release: true.')
    return
  }
  if (config.rollingDraft && releaseFilePatterns.include.length > 0) {
    core.setFailed('rolling-draft cannot be combined with release-files.')
    return
  }
  // Prereleases keep one release per tag
  const rolling = config.rollingDraft && !config.prerelease
  core.setOutput('release-assets', '[]')

  // Check if this is a release branch
  const currentBranch = getBranchFromRef(GITHUB_REF)

  if (isPullRequest(GITHUB_REF)) {
    core.info('Pull request detected — skipping release.')
    core.setOutput('released', 'false')
    core.setOutput('bump', 'none')
    return
  }

  const isReleaseBranch = config.branches.some(pattern => {
    try {
      return new RegExp(`^${pattern}$`).test(currentBranch)
    } catch {
      core.warning(`Invalid branch pattern "${pattern}" — treating as literal string match.`)
      return currentBranch === pattern
    }
  })

  if (!isReleaseBranch && !config.prerelease) {
    core.info(`Branch "${currentBranch}" does not match release branches [${config.branches.join(', ')}]. Skipping.`)
    core.setOutput('released', 'false')
    core.setOutput('bump', 'none')
    return
  }

  if (await isShallowClone()) {
    core.setFailed('Shallow clone detected. Release Pilot requires full git history to find tags. Add `fetch-depth: 0` to your actions/checkout step.')
    return
  }

  // Resolved before anything is tagged, so a missing file fails the run with nothing pushed
  const releaseFiles = await resolveReleaseFiles(releaseFilePatterns)

  // Get existing tags
  core.info('📡 Reading local tags...')
  const tags = await listTags(config.prefix)
  core.info(`Found ${tags.length} existing tag(s).`)

  // Find the latest tag
  const latestTag = findLatestTag(tags)

  if (latestTag) {
    core.info(`📌 Latest tag: ${latestTag.name} (${latestTag.version})`)
  } else {
    core.info('📌 No previous tags found — this will be the initial release.')
  }

  const existingTag = findTagOnCommit(tags, commitRef)
  if (existingTag) {
    core.info(`📌 Commit ${commitRef} is already released as ${existingTag.name}.`)
    core.setOutput('existing-tag', existingTag.name)
    core.setOutput('existing-version', stripLeadingV(existingTag.version))
  }

  // Get commits since last tag
  core.info('📝 Analyzing commits...')
  const allCommits = await getCommitsBetween(latestTag?.sha ?? null, commitRef)
  const rawCommits = allCommits.filter(c => !isSkipCi(c.message))
  const skippedCount = allCommits.length - rawCommits.length
  core.info(`Found ${rawCommits.length} commit(s) since last tag${skippedCount > 0 ? ` (${skippedCount} [skip ci] commit(s) excluded)` : ''}.`)

  if (rawCommits.length === 0 && latestTag) {
    core.info('No new commits. Nothing to release.')
    core.setOutput('released', 'false')
    core.setOutput('bump', 'none')
    core.setOutput('previous-tag', latestTag.name)
    core.setOutput('previous-version', stripLeadingV(latestTag.version))
    if (rolling) {
      await refreshDraftWithoutNewTag(tags, config)
    } else if (config.createRelease && !config.dryRun) {
      await createMissingRelease(latestTag, tags, config, releaseFiles, commitRef)
    }
    return
  }

  // Parse conventional commits
  const commits = parseCommits(rawCommits)
  core.info(`Parsed ${commits.length} conventional commit(s) out of ${rawCommits.length} total.`)

  if (commits.length === 0 && rawCommits.length > 0) {
    core.info('No conventional commits found. Non-conventional commits are ignored for bump detection.')
  }

  // Determine bump type
  const rules = mergeRules(config.customRules)
  const bump = determineBump(commits, rules)
  core.info(`🎯 Detected bump: ${bump}`)

  // Determine prerelease suffix
  let prereleaseSuffix = config.prereleaseSuffix
  if (config.prerelease && !prereleaseSuffix) {
    prereleaseSuffix = currentBranch
  }

  // Calculate next version
  const result = calculateVersion({
    previousTag: latestTag?.name ?? null,
    prefix: config.prefix,
    bump,
    defaultBump: config.defaultBump,
    initialVersion: config.initialVersion,
    prerelease: config.prerelease,
    prereleaseSuffix,
    bumpMinorPreMajor: config.bumpMinorPreMajor,
  })

  // Set outputs
  core.setOutput('bump', result.bump)

  if (!result.version) {
    core.info('No version bump required. Skipping tag creation.')
    core.setOutput('released', 'false')
    if (result.previousTag) {
      core.setOutput('previous-tag', result.previousTag)
      core.setOutput('previous-version', result.previousVersion ?? '')
    }
    if (rolling) {
      await refreshDraftWithoutNewTag(tags, config)
    }
    return
  }

  // Before the version outputs and any write, so nothing can use or publish a blocked version
  if (!config.allowMajor && isNewMajor(result.previousVersion ?? '', result.version, findLatestStableTag(tags)?.version ?? null)) {
    core.setOutput('released', 'false')
    core.setOutput('previous-tag', result.previousTag)
    core.setOutput('previous-version', result.previousVersion)
    const breaking = commits.filter(c => c.breaking).map(c => c.hash.slice(0, 7))
    const example = `${config.prefix}X.Y.Z`
    core.setFailed(
      [
        `Blocked a new major version: ${result.previousVersion} -> ${result.version} (allow-major is false). Nothing was tagged or released.`,
        ...(breaking.length > 0 ? [`Breaking commits: ${breaking.join(', ')}`] : []),
        'Later runs fail the same way until one of these is done:',
        '1. If the major version is intended, run again with allow-major: true.',
        `2. If it is a mistake, tag the commit with the intended version by hand: git tag -a ${example} -m "${example}" ${commitRef} && git push origin ${example}`,
        '   The tag only counts if it is higher than every existing version tag, so delete the prerelease tags of an abandoned major first.',
      ].join('\n')
    )
    return
  }

  core.info(`🚀 New version: ${result.version}`)
  core.info(`🏷️  New tag: ${result.tag}`)

  core.setOutput('version', result.version)
  core.setOutput('tag', result.tag)

  const components = versionComponents(result.version)
  core.setOutput('major', components.major)
  core.setOutput('minor', components.minor)
  core.setOutput('patch', components.patch)
  core.setOutput('prerelease', components.prerelease)

  if (result.previousTag) {
    core.setOutput('previous-tag', result.previousTag)
    core.setOutput('previous-version', result.previousVersion ?? '')
  }

  // Generate changelog
  const repositoryUrl = `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}`
  const changelog = generateChangelog(commits, rules, {
    repositoryUrl,
    includeBody: config.includeBodyInChangelog,
    compareUrl: result.previousTag ? `${repositoryUrl}/compare/${result.previousTag}...${result.tag}` : undefined,
    // With a rolling draft, these two inputs only shape the draft
    otherSectionTitle: rolling ? undefined : config.changelogOtherSection,
    nonConventionalCommits: listNonConventionalCommits(rawCommits),
    dependencyCommits: config.groupDependencyUpdates && !rolling ? rawCommits : undefined,
  })

  core.setOutput('changelog', changelog)

  if (changelog) {
    core.info('📋 Changelog generated.')
    core.debug(changelog)
  }

  // What a rolling draft points at once this run has tagged the commit
  const newTag: TagInfo = { name: result.tag, version: result.version, sha: commitRef }

  // Dry run check
  if (config.dryRun) {
    core.info('🏜️ Dry run mode — no tags or releases will be created.')
    core.setOutput('released', 'false')
    if (rolling) {
      await refreshRollingDraft(newTag, tags, config)
    }
    await writeSummary({
      result,
      commits,
      changelog,
      releaseUrl: null,
      releaseFiles: releaseFiles.map(file => path.basename(file)),
      dryRun: true,
    })
    return
  }

  // Configure git identity required for annotated tag creation on GitHub Actions runners
  await setupGit()

  // Create the tag
  core.info(`🏷️ Creating tag ${result.tag}...`)
  if (config.annotated) {
    const tagMessage = changelog || `Release ${result.tag}`
    await createAnnotatedTag(result.tag, commitRef, tagMessage)
  } else {
    await createLightweightTag(result.tag, commitRef)
  }
  core.info(`✅ Tag ${result.tag} created successfully.`)

  // Create floating major/minor tags (e.g., v2, v2.3)
  await createFloatingTags(result.version, config.prefix, commitRef, config)

  // Create GitHub Release (if enabled)
  let releaseUrl: string | null = null
  if (rolling) {
    releaseUrl = (await refreshRollingDraft(newTag, tags, config))?.releaseUrl ?? null
  } else if (config.createRelease) {
    core.info('📦 Creating GitHub Release...')
    const title = formatReleaseTitle(config.releaseTitle, { version: result.version, tag: result.tag })

    const release = await createRelease({
      token: config.token,
      tag: result.tag,
      title,
      body: changelog,
      draft: config.releaseDraft || releaseFiles.length > 0,
      prerelease: config.prerelease,
    })

    releaseUrl = await finishRelease(release, releaseFiles, config, false)
  }

  core.setOutput('released', 'true')

  // Write job summary
  await writeSummary({
    result,
    commits,
    changelog,
    releaseUrl,
    releaseFiles: config.createRelease ? releaseFiles.map(file => path.basename(file)) : [],
    dryRun: false,
  })

  core.info('✈️ Release Pilot complete!')
}

/**
 * Create the GitHub Release for an existing tag that has none — the state left
 * behind when an earlier run pushed the tag but failed before creating the release.
 */
async function createMissingRelease(latestTag: TagInfo, tags: TagInfo[], config: ActionConfig, releaseFiles: string[], commitRef: string): Promise<void> {
  const tagOnCommit = latestTag.sha.toLowerCase() === commitRef.toLowerCase()
  if (releaseFiles.length > 0 && !tagOnCommit) {
    core.warning(`Not uploading release-files: ${latestTag.name} points at ${latestTag.sha}, not at ${commitRef}, so the files were not built from the tagged commit.`)
  }
  const files = tagOnCommit ? releaseFiles : []

  const existing = await findRelease({ token: config.token, tag: latestTag.name })
  if (existing) {
    if (files.length === 0) return
    if (!existing.draft) {
      throw new Error(`The release for ${latestTag.name} is already published; release-files never replaces the assets of a published release.`)
    }
    core.info(`🩹 Found the draft release for ${latestTag.name} from an earlier run — completing it.`)
    await finishRelease(existing, files, config, true)
    return
  }

  core.info(`🩹 Tag ${latestTag.name} has no GitHub Release (an earlier run likely failed after tagging) — creating it now.`)

  const previousTag = findPreviousTag(tags, latestTag)
  const rawCommits = (await getCommitsBetween(previousTag?.sha ?? null, latestTag.sha)).filter(c => !isSkipCi(c.message))
  const repositoryUrl = `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}`
  const changelog = generateChangelog(parseCommits(rawCommits), mergeRules(config.customRules), {
    repositoryUrl,
    includeBody: config.includeBodyInChangelog,
    compareUrl: previousTag ? `${repositoryUrl}/compare/${previousTag.name}...${latestTag.name}` : undefined,
    otherSectionTitle: config.changelogOtherSection,
    nonConventionalCommits: listNonConventionalCommits(rawCommits),
    dependencyCommits: config.groupDependencyUpdates ? rawCommits : undefined,
  })

  const release = await createRelease({
    token: config.token,
    tag: latestTag.name,
    title: formatReleaseTitle(config.releaseTitle, { version: stripLeadingV(latestTag.version), tag: latestTag.name }),
    body: changelog,
    draft: config.releaseDraft || files.length > 0,
    prerelease: semver.prerelease(latestTag.version) !== null,
  })

  await finishRelease(release, files, config, false)
}

/**
 * Refresh the rolling draft in a run that creates no tag, pointing it at the highest stable tag.
 */
async function refreshDraftWithoutNewTag(tags: TagInfo[], config: ActionConfig): Promise<void> {
  const draft = await refreshRollingDraft(findStableTag(tags), tags, config)
  if (draft) {
    await writeDraftSummary(draft)
  }
}

/**
 * Create or update the one draft release covering every change from the last published release
 * up to the target tag. A dry run only reads. A draft published or deleted since it was listed
 * is left alone and the refresh is redone once. Returns null when no draft was written or previewed.
 */
async function refreshRollingDraft(target: TagInfo | null, tags: TagInfo[], config: ActionConfig, isRetry = false): Promise<DraftRefresh | null> {
  if (!target) {
    core.info('No stable tag to draft a release for.')
    return null
  }

  const releases = await listReleases({ token: config.token })
  const baseline = findBaselineTag(tags, releases)
  core.setOutput('release-baseline-tag', baseline?.name ?? '')

  if (baseline?.name === target.name) {
    core.info(`📌 ${target.name} is already published — nothing to release; leaving draft releases untouched.`)
    return null
  }

  // target.sha rather than target.name: in a dry run the tag does not exist
  const commits = (await getCommitsBetween(baseline?.sha ?? null, target.sha)).filter(c => !isSkipCi(c.message))
  const repositoryUrl = `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}`
  const { changelog, body } = buildDraftBody(commits, mergeRules(config.customRules), {
    repositoryUrl,
    includeBody: config.includeBodyInChangelog,
    compareUrl: baseline ? `${repositoryUrl}/compare/${baseline.name}...${target.name}` : undefined,
    otherSectionTitle: config.changelogOtherSection || '📝 Other Changes',
    groupDependencies: config.groupDependencyUpdates !== false,
  })
  const draft = { tag: target.name, baselineTag: baseline?.name ?? null, changelog }
  if (config.dryRun) {
    core.setOutput('release-changelog', changelog)
    core.info(`🏜️ The draft release would point at ${target.name} and cover the changes since ${baseline?.name ?? 'the first commit'}:`)
    core.info(withCommandsStopped(changelog))
    return { ...draft, releaseUrl: null }
  }

  const drafts = findRollingDrafts(releases, config.prefix)
  if (drafts.length > 1) {
    core.warning(`Found ${drafts.length} rolling draft releases for prefix "${config.prefix}" — updating the newest (${drafts[0]?.tag}).`)
  }

  const title = formatReleaseTitle(config.releaseTitle, { version: target.version, tag: target.name })
  const existing = drafts[0]
  // Read again right before writing: someone may have published it since it was listed
  if (existing && !(await isDraftRelease({ token: config.token, id: existing.id }))) {
    if (isRetry) {
      core.warning(`The draft release for ${existing.tag} was also published or deleted during this run — leaving releases untouched; the next run refreshes the draft.`)
      return null
    }
    core.info(`The draft release for ${existing.tag} was published or deleted during this run — listing releases again.`)
    return refreshRollingDraft(target, tags, config, true)
  }

  core.setOutput('release-changelog', changelog)
  const releaseUrl = existing
    ? await updateRelease({ token: config.token, id: existing.id, tag: target.name, title, body })
    : (await createRelease({ token: config.token, tag: target.name, title, body, draft: true, prerelease: false })).htmlUrl

  core.info(`✅ Draft release ${existing ? 'updated' : 'created'}: ${releaseUrl}`)
  core.setOutput('release-url', releaseUrl)
  return { ...draft, releaseUrl }
}

/**
 * Upload the release files to a release and publish it unless release-draft is set.
 * Releases with files are created as drafts so every asset is attached before publishing,
 * which immutable releases require. Returns the URL of the final release.
 */
async function finishRelease(release: ReleaseInfo, files: string[], config: ActionConfig, replace: boolean): Promise<string> {
  let releaseUrl = release.htmlUrl

  if (files.length > 0) {
    core.info(`📎 Uploading ${files.length} file(s) to the release...`)
    const assets = await uploadReleaseAssets({ token: config.token, release, files, replace })
    core.setOutput('release-assets', JSON.stringify(assets))

    if (release.draft && !config.releaseDraft) {
      releaseUrl = await publishRelease({ token: config.token, release })
    }
  }

  core.info(`✅ Release ready: ${releaseUrl}`)
  core.setOutput('release-url', releaseUrl)
  return releaseUrl
}

/**
 * Create floating major and/or minor version tags.
 *
 * For version "2.3.1" with prefix "v":
 *   - major-tag → "v2" (points to latest v2.x.x)
 *   - minor-tag → "v2.3" (points to latest v2.3.x)
 */
async function createFloatingTags(version: string, prefix: string, sha: string, config: ActionConfig): Promise<void> {
  const parsed = semver.parse(version)
  if (!parsed) return

  // Skip floating tags for prereleases (they shouldn't move the stable pointer)
  if (parsed.prerelease.length > 0) {
    core.debug('Skipping floating tags for prerelease version.')
    return
  }

  if (config.majorTag) {
    const majorTag = `${prefix}${parsed.major}`
    core.info(`🔗 Updating floating major tag: ${majorTag} → ${version}`)
    await forceUpdateTag(majorTag, sha)
  }

  if (config.minorTag) {
    const minorTag = `${prefix}${parsed.major}.${parsed.minor}`
    core.info(`🔗 Updating floating minor tag: ${minorTag} → ${version}`)
    await forceUpdateTag(minorTag, sha)
  }
}
