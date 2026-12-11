import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

test('packages a checksum manifest for the backup and detects artifact changes', async (t) => {
  const sandbox = await mkdtemp(join(tmpdir(), 'pos-package-test-'))
  t.after(() => rm(sandbox, { recursive: true, force: true }))
  const source = join(sandbox, 'source')
  const release = join(sandbox, 'release')
  for (const directory of ['scripts', '.next/standalone', '.next/static', 'public']) {
    await mkdir(join(source, directory), { recursive: true })
  }
  const script = 'scripts/package-pos-release.mjs'
  await copyFile(fileURLToPath(new URL('./package-pos-release.mjs', import.meta.url)), join(source, script))
  await writeFile(join(source, '.next/BUILD_ID'), 'test-build\n')
  await writeFile(join(source, '.next/standalone/server.js'), 'console.log("fixture");\n')
  await symlink('server.js', join(source, '.next/standalone/server-link.js'))
  await writeFile(join(source, '.next/static', 'asset.js'), '// fixture\n')
  await writeFile(join(source, 'public', 'example with spaces.txt'), 'fixture\n')
  const git = (...args) => execFileSync('git', args, { cwd: source, stdio: 'pipe' })
  git('init', '-q', '--template=')
  git('add', '-f', '.')
  git('-c', 'user.name=POS Packaging Test', '-c', 'user.email=pos@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Fixture')
  execFileSync(process.execPath, [join(source, script), release], { stdio: 'pipe' })

  const sumFile = join(release, 'SHA256SUMS')
  const listed = (await readFile(sumFile, 'utf8')).trimEnd().split('\n').map((line) => line.slice(66))
  assert.deepEqual(listed, [
    './.next/static/asset.js',
    './public/example with spaces.txt',
    './release.json',
    './server.js',
  ])
  const check = () => spawnSync('sha256sum', ['--strict', '--check', 'SHA256SUMS'], { cwd: release, encoding: 'utf8' })
  const good = check()
  assert.equal(good.status, 0, good.stderr || good.error?.message)
  await writeFile(join(release, 'server.js'), '// changed artifact\n')
  assert.equal(check().status, 1)
})
