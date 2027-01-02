import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const temporaryDirectories = new Set<string>()
const editorDeploymentOrigin = 'https://findmydoc-ui-copy-editor-a1b2c3d4e-findmydoc.vercel.app'

const runDeployHelper = (
  target: 'preview' | 'production',
  metadataOverrides: Record<string, string | undefined> = {},
  pulledPreviewEnvironment = '',
) => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'vercel-deploy-test-'))
  temporaryDirectories.add(temporaryDirectory)

  const vercelDirectory = path.join(temporaryDirectory, '.vercel')
  fs.mkdirSync(vercelDirectory)
  fs.writeFileSync(path.join(vercelDirectory, '.env.preview.local'), pulledPreviewEnvironment)

  const rootEnvironmentFiles = ['.env', '.env.example', '.env.test', '.env.preview.local']
  for (const file of rootEnvironmentFiles) {
    fs.writeFileSync(path.join(temporaryDirectory, file), 'LOCAL_ONLY=fixture\n')
  }
  const buildEnvironmentLog = path.join(temporaryDirectory, 'build-environment.log')
  fs.writeFileSync(buildEnvironmentLog, '')

  const commandLog = path.join(temporaryDirectory, 'commands.log')
  const tokenLog = path.join(temporaryDirectory, 'token-presence.log')
  const githubOutput = path.join(temporaryDirectory, 'github-output.txt')
  const pnpmPath = path.join(temporaryDirectory, 'pnpm')

  fs.writeFileSync(
    pnpmPath,
    `#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "\${COMMAND_LOG}"
printf '%s\n' "\${NODE_AUTH_TOKEN:+present}" >> "\${TOKEN_LOG}"
if [[ "$*" == *" build "* ]]; then
  for file in .env .env.*; do
    if [[ -f "$file" || -L "$file" ]]; then
      printf '%s\\n' "$file" >> "\${BUILD_ENVIRONMENT_LOG}"
    fi
  done
  [[ -f .vercel/.env.preview.local ]]
  exit "\${STUB_BUILD_EXIT_CODE:-0}"
fi
if [[ "$*" == *" deploy "* ]]; then
  echo "https://findmydoc-preview-test.vercel.app"
fi
`,
    { mode: 0o755 },
  )

  const { RELEASE_VERSION: _releaseVersion, ...environmentWithoutReleaseVersion } = process.env
  const result = spawnSync('bash', [path.join(repositoryRoot, '.github/scripts/deploy/vercel-deploy.sh'), target], {
    cwd: temporaryDirectory,
    encoding: 'utf8',
    env: {
      ...environmentWithoutReleaseVersion,
      COPY_EDITOR_SERVICE_ORIGIN_OVERRIDE: undefined,
      COPY_RELEASE_TEST_ENABLED: undefined,
      GITHUB_ACTOR_ID: undefined,
      GITHUB_EVENT_NAME: undefined,
      WORKSPACE_PREVIEW_PUBLISH: undefined,
      PREVIEW_ALIAS_RESERVED: undefined,
      BUILD_ENVIRONMENT_LOG: buildEnvironmentLog,
      COMMAND_LOG: commandLog,
      TOKEN_LOG: tokenLog,
      DATABASE_DIRECT_URI: 'postgresql://direct.example.test:5432/postgres',
      DATABASE_URI: 'postgresql://runtime.example.test:6543/postgres',
      DEPLOYMENT_COMMIT_SHA: 'a'.repeat(40),
      DEPLOYMENT_ENVIRONMENT: target,
      EXPECTED_VERCEL_PROJECT_ID: 'project_test',
      GITHUB_OUTPUT: githubOutput,
      PATH: `${temporaryDirectory}:${process.env.PATH ?? ''}`,
      PAYLOAD_SECRET: 'payload-test-secret',
      ...(target === 'production' ? { RELEASE_VERSION: 'v1.2.3' } : {}),
      ...metadataOverrides,
      VERCEL_DEPLOY_MAX_ATTEMPTS: '1',
      VERCEL_ORG_ID: 'team_test',
      VERCEL_PROJECT_ID: 'project_test',
      VERCEL_TOKEN: 'token-test',
    },
  })

  return {
    outputs: fs.existsSync(githubOutput) ? fs.readFileSync(githubOutput, 'utf8').trim().split('\n') : [],
    buildEnvironmentFiles: fs.readFileSync(buildEnvironmentLog, 'utf8').trim().split('\n').filter(Boolean),
    restoredEnvironmentContents: rootEnvironmentFiles.map((file) =>
      fs.existsSync(path.join(temporaryDirectory, file))
        ? fs.readFileSync(path.join(temporaryDirectory, file), 'utf8')
        : null,
    ),
    commands: fs.existsSync(commandLog) ? fs.readFileSync(commandLog, 'utf8').trim().split('\n').filter(Boolean) : [],
    tokenPresence: fs.existsSync(tokenLog) ? fs.readFileSync(tokenLog, 'utf8').split('\n').slice(0, -1) : [],
    result,
  }
}

afterEach(() => {
  for (const directory of temporaryDirectories) {
    fs.rmSync(directory, { force: true, recursive: true })
  }
  temporaryDirectories.clear()
})

describe('Vercel deployment boundary', () => {
  it('builds Preview and deploys production with their required environment boundaries', () => {
    const preview = runDeployHelper('preview', { NODE_AUTH_TOKEN: 'synthetic-read-token' })
    expect(preview.result.status).toBe(0)
    expect(preview.commands).toHaveLength(2)
    expect(preview.tokenPresence).toEqual(['present', ''])
    expect(preview.commands[0]).toBe('dlx vercel@canary build --target preview --yes')
    expect(preview.commands[1]).toContain('dlx vercel@canary deploy --prebuilt --target preview --yes')
    expect(preview.commands[1]).toContain('--build-env DEPLOYMENT_ENVIRONMENT=preview')
    expect(preview.commands[1]).toContain(`--build-env DEPLOYMENT_COMMIT_SHA=${'a'.repeat(40)}`)
    expect(preview.commands[1]).toContain('--env DEPLOYMENT_ENVIRONMENT=preview')
    expect(preview.commands[1]).not.toContain('DATABASE_DIRECT_URI')
    expect(preview.commands[1]).not.toContain('DATABASE_URI')
    expect(preview.commands[1]).not.toContain('PAYLOAD_SECRET')

    const production = runDeployHelper('production')
    expect(production.result.status).toBe(0)
    expect(production.commands).toHaveLength(1)
    expect(production.commands[0]).toContain('dlx vercel@canary deploy --prod')
    expect(production.commands[0]).toContain('--build-env DEPLOYMENT_ENVIRONMENT=production')
    expect(production.commands[0]).toContain('--env RELEASE_VERSION=v1.2.3')
    expect(production.commands[0]).toContain('--build-env PAYLOAD_SECRET=payload-test-secret')
    expect(production.commands[0]).toContain('--build-env DATABASE_URI=postgresql://runtime.example.test:6543/postgres')
  })

  const approvedMain = {
    WORKSPACE_PREVIEW_PUBLISH: 'true',
    GITHUB_EVENT_NAME: 'push',
    GITHUB_REF: 'refs/heads/main',
    GITHUB_SHA: 'a'.repeat(40),
    GITHUB_REPOSITORY: 'findmydoc-platform/website',
    GITHUB_RUN_ID: '12345',
    PREVIEW_ALIAS_RESERVED: 'false',
  }

  it('scopes the Workspace opt-in to a specific main Preview runtime and build run', () => {
    const { result, commands, outputs } = runDeployHelper('preview', approvedMain)
    expect(result.status).toBe(0)
    expect(outputs).toEqual(['deploymentUrl=https://findmydoc-preview-test.vercel.app', 'publishWorkspace=true'])
    expect(commands[0]).not.toContain('GOOGLE_WORKSPACE_PREVIEW_ENABLED')
    expect(commands[1]).toContain('--env GOOGLE_WORKSPACE_PREVIEW_ENABLED=true')
    expect(commands[1]).not.toContain('--build-env GOOGLE_WORKSPACE_PREVIEW_ENABLED')
    expect(commands[1]).toContain('--meta workspacePreviewRun=12345')
    expect(commands[1]).toContain('--meta githubCommitRef=main')
    expect(commands[1]).toContain(`--meta githubCommitSha=${approvedMain.GITHUB_SHA}`)
  })

  it('never activates Workspace through ordinary Preview, PR, dispatch or production deployment', () => {
    for (const { result, commands, outputs } of [
      runDeployHelper('preview', { GITHUB_EVENT_NAME: 'pull_request' }),
      runDeployHelper('preview', { GITHUB_EVENT_NAME: 'workflow_dispatch' }),
      runDeployHelper('preview', { ...approvedMain, WORKSPACE_PREVIEW_PUBLISH: 'false' }),
      runDeployHelper('production'),
    ]) {
      expect(result.status).toBe(0)
      expect(outputs).toEqual(['deploymentUrl=https://findmydoc-preview-test.vercel.app', 'publishWorkspace=false'])
      expect(commands.join(' ')).not.toContain('GOOGLE_WORKSPACE_PREVIEW_ENABLED')
      expect(commands.join(' ')).not.toContain('workspacePreviewRun')
    }
  })

  it('rejects unauthorized opt-ins and project-wide activation before building', () => {
    for (const { commands, result } of [
      runDeployHelper('production', approvedMain),
      runDeployHelper('preview', {}, 'GOOGLE_WORKSPACE_PREVIEW_ENABLED=true'),
      runDeployHelper('preview', approvedMain, ' export GOOGLE_WORKSPACE_PREVIEW_ENABLED = "true"'),
      ...[
        { GITHUB_EVENT_NAME: 'workflow_dispatch' },
        { GITHUB_EVENT_NAME: 'pull_request' },
        { GITHUB_REF: 'refs/tags/main' },
        { GITHUB_REPOSITORY: 'other/website' },
        { GITHUB_SHA: 'b'.repeat(40) },
        { GITHUB_RUN_ID: 'invalid' },
        { WORKSPACE_PREVIEW_PUBLISH: 'yes' },
        { PREVIEW_ALIAS_RESERVED: 'true' },
      ].map((change) => runDeployHelper('preview', { ...approvedMain, ...change })),
    ]) {
      expect(result.status).not.toBe(0)
      expect(commands).toHaveLength(0)
    }
  })

  it('uses the editor override only at runtime in the requested Preview deployment', () => {
    const preview = runDeployHelper('preview', {
      COPY_EDITOR_SERVICE_ORIGIN_OVERRIDE: editorDeploymentOrigin,
      GITHUB_ACTOR_ID: '1234567',
      GITHUB_EVENT_NAME: 'workflow_dispatch',
    })

    expect(preview.result.status).toBe(0)
    expect(preview.commands[0]).toBe('dlx vercel@canary build --target preview --yes')
    expect(preview.commands[1]).toContain(`--env UI_COPY_EDITOR_SERVICE_ORIGIN=${editorDeploymentOrigin}`)
    expect(preview.commands[1]).toContain('--env UI_COPY_RUNTIME_PREVIEW=true')
    expect(preview.commands[1]).not.toContain('--build-env UI_COPY_')
    expect(preview.commands[1]).not.toContain('UI_COPY_RELEASE_OPERATOR_IDS')

    const standardPreview = runDeployHelper('preview', { GITHUB_EVENT_NAME: 'workflow_dispatch' })
    expect(standardPreview.result.status).toBe(0)
    expect(standardPreview.commands[1]).not.toContain('UI_COPY_')
  })

  it.each([
    { target: 'preview' as const, event: 'pull_request' },
    { target: 'preview' as const, event: 'push' },
    { target: 'preview' as const, event: undefined },
    { target: 'production' as const, event: 'workflow_dispatch' },
  ])('refuses an editor override for $event on $target before calling Vercel', ({ target, event }) => {
    const deployment = runDeployHelper(target, {
      COPY_EDITOR_SERVICE_ORIGIN_OVERRIDE: editorDeploymentOrigin,
      GITHUB_EVENT_NAME: event,
    })

    expect(deployment.result.status).toBe(1)
    expect(deployment.commands).toEqual([])
  })

  it.each([
    'http://findmydoc-ui-copy-editor-a1b2c3d4e-findmydoc.vercel.app',
    'https://findmydoc-ui-copy-editor-a1b2c3d4e-other-team.vercel.app',
    `${editorDeploymentOrigin}/editor-config`,
    `${editorDeploymentOrigin}:443`,
    `${editorDeploymentOrigin}\n`,
  ])('refuses a noncanonical editor origin before calling Vercel', (origin) => {
    const preview = runDeployHelper('preview', {
      COPY_EDITOR_SERVICE_ORIGIN_OVERRIDE: origin,
      GITHUB_EVENT_NAME: 'workflow_dispatch',
    })

    expect(preview.result.status).toBe(1)
    expect(preview.commands).toEqual([])
  })

  it('grants the initiating GitHub account release access only at runtime in the opted-in Preview', () => {
    const preview = runDeployHelper('preview', {
      COPY_EDITOR_SERVICE_ORIGIN_OVERRIDE: editorDeploymentOrigin,
      COPY_RELEASE_TEST_ENABLED: 'true',
      GITHUB_ACTOR_ID: '1234567',
      GITHUB_EVENT_NAME: 'workflow_dispatch',
    })

    expect(preview.result.status).toBe(0)
    expect(preview.commands[0]).toBe('dlx vercel@canary build --target preview --yes')
    expect(preview.commands[1]).toMatch(/ --env UI_COPY_RELEASE_OPERATOR_IDS=1234567(?: |$)/)
    expect(preview.commands[1]).not.toContain('--build-env UI_COPY_RELEASE_OPERATOR_IDS')
  })

  it.each([
    { name: 'missing editor origin', overrides: { COPY_EDITOR_SERVICE_ORIGIN_OVERRIDE: undefined } },
    { name: 'invalid editor origin', overrides: { COPY_EDITOR_SERVICE_ORIGIN_OVERRIDE: 'https://other.example.test' } },
    { name: 'missing actor ID', overrides: { GITHUB_ACTOR_ID: undefined } },
    { name: 'zero actor ID', overrides: { GITHUB_ACTOR_ID: '0' } },
    { name: 'multiple actor IDs', overrides: { GITHUB_ACTOR_ID: '1234567,2345678' } },
    { name: 'nondecimal actor ID', overrides: { GITHUB_ACTOR_ID: '1e6' } },
    {
      name: 'nonmanual event',
      overrides: { COPY_EDITOR_SERVICE_ORIGIN_OVERRIDE: undefined, GITHUB_EVENT_NAME: 'push' },
    },
    { name: 'unknown opt-in value', overrides: { COPY_RELEASE_TEST_ENABLED: 'yes' } },
  ])('refuses release test setup with $name before calling Vercel', ({ overrides }) => {
    const preview = runDeployHelper('preview', {
      COPY_EDITOR_SERVICE_ORIGIN_OVERRIDE: editorDeploymentOrigin,
      COPY_RELEASE_TEST_ENABLED: 'true',
      GITHUB_ACTOR_ID: '1234567',
      GITHUB_EVENT_NAME: 'workflow_dispatch',
      ...overrides,
    })

    expect(preview.result.status).toBe(1)
    expect(preview.commands).toEqual([])
  })

  it('refuses release test setup in production before calling Vercel', () => {
    const production = runDeployHelper('production', {
      COPY_RELEASE_TEST_ENABLED: 'true',
      GITHUB_ACTOR_ID: '1234567',
      GITHUB_EVENT_NAME: 'workflow_dispatch',
    })

    expect(production.result.status).toBe(1)
    expect(production.commands).toEqual([])
  })

  it('packages Preview without root environment files and restores the checkout after success', () => {
    const preview = runDeployHelper('preview')

    expect(preview.result.status).toBe(0)
    expect(preview.buildEnvironmentFiles).toEqual([])
    expect(preview.restoredEnvironmentContents).toEqual(Array(4).fill('LOCAL_ONLY=fixture\n'))
  })

  it('restores root environment files and blocks upload when the Preview build fails', () => {
    const preview = runDeployHelper('preview', { STUB_BUILD_EXIT_CODE: '42' })

    expect(preview.result.status).toBe(42)
    expect(preview.buildEnvironmentFiles).toEqual([])
    expect(preview.restoredEnvironmentContents).toEqual(Array(4).fill('LOCAL_ONLY=fixture\n'))
    expect(preview.commands).toEqual(['dlx vercel@canary build --target preview --yes'])
  })

  it('stops a contradictory contract before invoking Vercel', () => {
    const preview = runDeployHelper('preview', { RELEASE_VERSION: 'v1.2.3' })

    expect(preview.result.status).toBe(1)
    expect(preview.commands).toEqual([])
    expect(preview.result.stderr).toContain('RELEASE_VERSION must be unset for Preview deployments.')
  })

  it('rejects a durable Preview release version pulled from Vercel before build or upload', () => {
    const preview = runDeployHelper('preview', {}, 'RELEASE_VERSION="v9.9.9"\n')

    expect(preview.result.status).toBe(1)
    expect(preview.commands).toEqual([])
    expect(preview.result.stderr).toContain('Pulled Preview environment must not define RELEASE_VERSION.')
    expect(preview.result.stderr).not.toContain('v9.9.9')
  })

  it.each([
    {
      name: 'missing production release version',
      overrides: { RELEASE_VERSION: undefined },
      target: 'production' as const,
    },
    {
      name: 'invalid production release version',
      overrides: { RELEASE_VERSION: '1.2.3' },
      target: 'production' as const,
    },
    {
      name: 'invalid commit SHA',
      overrides: { DEPLOYMENT_COMMIT_SHA: 'short-sha' },
      target: 'preview' as const,
    },
    {
      name: 'environment and target contradiction',
      overrides: { DEPLOYMENT_ENVIRONMENT: 'production' },
      target: 'preview' as const,
    },
  ])('rejects $name before invoking Vercel', ({ overrides, target }) => {
    const deployment = runDeployHelper(target, overrides)

    expect(deployment.result.status).toBe(1)
    expect(deployment.commands).toEqual([])
  })
})
