import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const moduleUrl = new URL('../index.js', import.meta.url).href
const { apply } = await import(moduleUrl)
const SENTINEL = '__dsh_ungrouped_sessions__:detach'

function fakeSystem() {
  const headerCwdBySession = new Map([
    ['s1', 'C:\\default'], ['s2', 'C:\\default'],
    ['sNativeA', 'C:\\projA'], ['sNativeB', 'C:\\projB'], ['sNativeC', 'C:\\projC'],
    ['sNativeD', 'C:\\projB'], ['sChild', 'C:\\default'],
    ['sExplicit', 'C:\\orig'], ['sExplicitMoved', 'C:\\default'], ['sRemote', 'C:\\default'],
    ['sRollback', 'C:\\default'], ['sCwdFail', 'C:\\default'],
  ])
  const realCwdBySession = new Map(headerCwdBySession)
  const effectiveCwdBySession = new Map(headerCwdBySession)
  effectiveCwdBySession.set('sExplicit', 'C:\\custom')
  const remoteHosts = new Map()
  const workingDirectoryCalls = []
  const resolveCalls = []
  const originalCalls = []
  const records = new Map([
    ['w1', { path: 'C:\\projA', title: 'Alpha', sessionIds: ['sNativeA'], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
    ['w2', { path: 'C:\\projB', title: 'Beta', sessionIds: ['sNativeB'], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
    ['w3', { path: 'C:\\projC', title: 'Gamma', sessionIds: ['sNativeC'], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
    ['w4', { path: 'C:\\custom', title: 'Custom', sessionIds: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
  ])
  const allHeaders = [...headerCwdBySession].map(([id, cwd]) => ({ id, cwd }))
  const agents = new Map()
  for (const [id, cwd] of headerCwdBySession) {
    agents.set(id, { id, session: { id, header: { id, cwd } } })
  }
  const registry = {
    headers: new Map(allHeaders.map(header => [header.id, header])),
    sessionPaths: new Map(realCwdBySession),
    missingSessionPaths: new Set(),
    invalidSessionPaths: new Map(),
    entities: new Map(),
    candidateMatches(id, targetPath) { return this.sessionPaths.get(id) === targetPath || this.missingSessionPaths.has(id) },
    get(id) { return this.entities.get(id) },
    list() { return [...records.keys()].map(id => this.entities.get(id)) },
    async indexHeaders(headers) {
      this.headers.clear()
      this.sessionPaths.clear()
      for (const header of headers) {
        this.headers.set(header.id, header)
        this.sessionPaths.set(header.id, realCwdBySession.get(header.id))
      }
    },
    async readSessionHeader(id) {
      if (!headerCwdBySession.has(id)) throw new Error(`unknown session ${id}`)
      await this.indexHeaders(allHeaders)
      return { id, cwd: headerCwdBySession.get(id) }
    },
    async resetIndexPathsToReal() { await this.indexHeaders(allHeaders) },
  }
  class FakeWorkspace {
    constructor(id, record) { this.id = id; this.record = record }
    get path() { return this.record.path }
    get title() { return this.record.title }
    get createdAt() { return this.record.createdAt }
    get updatedAt() { return this.record.updatedAt }
    get sessionIds() { return this.record.sessionIds.filter(id => registry.candidateMatches(id, this.record.path)) }
    async mutate(fn) {
      const current = this.record
      const changed = fn(current)
      const filtered = {
        ...changed,
        sessionIds: changed.sessionIds.filter(id => registry.candidateMatches(id, changed.path)),
      }
      if (changed === current && filtered.sessionIds.length === current.sessionIds.length) return
      filtered.updatedAt = new Date().toISOString()
      this.record = filtered
      records.set(this.id, filtered)
    }
    async detachSession(id) {
      await this.mutate(record => record.sessionIds.includes(id)
        ? { ...record, sessionIds: record.sessionIds.filter(candidate => candidate !== id) }
        : record)
    }
    async attachSession(id) {
      const realCwd = realCwdBySession.get(id)
      if (realCwd === undefined) throw new Error(`cannot attach session '${id}': unknown`)
      if (realCwd !== this.record.path) {
        throw new Error(`cannot attach session '${id}' to workspace '${this.record.path}': its cwd resolves to '${realCwd}'`)
      }
      await this.mutate(record => record.sessionIds.includes(id)
        ? record
        : { ...record, sessionIds: [id, ...record.sessionIds] })
    }
  }
  for (const [id, record] of records) registry.entities.set(id, new FakeWorkspace(id, record))
  const snapshot = workspace => ({
    workspaceId: workspace.id, path: workspace.path, title: workspace.title,
    sessionIds: [...workspace.sessionIds], createdAt: workspace.createdAt, updatedAt: workspace.updatedAt,
  })
  const controller = {
    async insertSessionBefore(request) {
      originalCalls.push({ ...request })
      const workspace = registry.get(request.workspaceId)
      if (!workspace) throw new Error('workspace not found')
      if (!workspace.sessionIds.includes(request.sessionId)) throw new Error('session not accounted')
      return { workspace: snapshot(workspace) }
    },
  }
  const workingDirectory = {
    get(session) { return effectiveCwdBySession.get(session.id) },
    async set(agent, targetPath) {
      workingDirectoryCalls.push({ sessionId: agent.session.id, path: targetPath })
      effectiveCwdBySession.set(agent.session.id, targetPath)
      return targetPath
    },
    host(session) { return remoteHosts.get(session.id) },
  }
  const sessionController = {
    async resolveAgent(id) {
      resolveCalls.push(id)
      const agent = agents.get(id)
      return agent === undefined ? { error: { message: `unknown session ${id}` } } : { agent }
    },
  }
  const makeContext = () => {
    const cleanups = []
    return {
      cleanups,
      ctx: {
        workspaceRegistry: registry,
        workspaceController: controller,
        workingDirectory,
        sessionController,
        logger: { warn() {} },
        effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup) },
      },
    }
  }
  return {
    registry, controller, records, headerCwdBySession, effectiveCwdBySession, remoteHosts,
    originalCalls, workingDirectory, workingDirectoryCalls, resolveCalls, sessionController,
    makeContext,
  }
}

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-ungrouped-test-'))
try {
  const stateFile = path.join(temp, 'assignments.json')
  const system = fakeSystem()
  const {
    registry, controller, records, effectiveCwdBySession, remoteHosts, originalCalls,
    workingDirectory, workingDirectoryCalls, resolveCalls, makeContext,
  } = system
  const first = makeContext()
  apply(first.ctx, { stateFile })
  const ws = id => registry.get(id)
  const readState = async () => JSON.parse(await fs.readFile(stateFile, 'utf8'))
  const assignment = async id => (await readState()).assignments[id]
  assert.equal(registry.get('w1').sessionIds.length, 1)

  // 1. Ungrouped -> workspace: membership and real effective cwd both move.
  await controller.insertSessionBefore({ workspaceId: 'w1', sessionId: 's1' })
  assert.deepEqual(ws('w1').sessionIds, ['s1', 'sNativeA'])
  assert.equal(effectiveCwdBySession.get('s1'), 'C:\\projA')
  assert.deepEqual(await assignment('s1'), { workspaceId: 'w1', managedCwd: 'C:\\projA' })
  assert.equal((await readState()).version, 2)
  assert.equal(originalCalls.length, 0, 'custom attach must not delegate to original')
  assert.ok(workingDirectoryCalls.some(call => call.sessionId === 's1' && call.path === 'C:\\projA'))

  // 2. Between workspaces: cwd follows the new workspace and old record is pruned.
  await controller.insertSessionBefore({ workspaceId: 'w2', sessionId: 's1' })
  assert.deepEqual(ws('w1').sessionIds, ['sNativeA'])
  assert.deepEqual(ws('w2').sessionIds, ['s1', 'sNativeB'])
  assert.equal(effectiveCwdBySession.get('s1'), 'C:\\projB')
  assert.deepEqual(await assignment('s1'), { workspaceId: 'w2', managedCwd: 'C:\\projB' })
  assert.equal(records.get('w1').sessionIds.includes('s1'), false, 'old durable record must drop s1')

  // 3. Existing natively attached session -> another workspace updates cwd.
  await controller.insertSessionBefore({ workspaceId: 'w3', sessionId: 'sNativeA' })
  assert.deepEqual(ws('w1').sessionIds, [])
  assert.deepEqual(ws('w3').sessionIds, ['sNativeA', 'sNativeC'])
  assert.equal(effectiveCwdBySession.get('sNativeA'), 'C:\\projC')
  assert.deepEqual(await assignment('sNativeA'), { workspaceId: 'w3', managedCwd: 'C:\\projC' })

  // 3b. Native attach with matching cwd stays native; a mismatched attach
  // (as produced by forking a moved Session) installs membership + target cwd.
  await ws('w2').attachSession('sNativeD')
  assert.equal(ws('w2').sessionIds.includes('sNativeD'), true)
  assert.equal(await assignment('sNativeD'), undefined)
  assert.equal(effectiveCwdBySession.get('sNativeD'), 'C:\\projB')
  await ws('w2').attachSession('sChild')
  assert.equal(ws('w2').sessionIds.includes('sChild'), true)
  assert.deepEqual(await assignment('sChild'), { workspaceId: 'w2', managedCwd: 'C:\\projB' })
  assert.equal(effectiveCwdBySession.get('sChild'), 'C:\\projB')

  // 4. A full header reindex must not lose overridden memberships.
  await registry.resetIndexPathsToReal()
  assert.equal(ws('w2').sessionIds.includes('s1'), true)
  assert.equal(ws('w3').sessionIds.includes('sNativeA'), true)

  // 5. Native reorder in the owning workspace still uses the original RPC.
  await controller.insertSessionBefore({ workspaceId: 'w2', sessionId: 'sNativeB' })
  assert.equal(originalCalls.length, 1)
  assert.deepEqual(originalCalls[0], { workspaceId: 'w2', sessionId: 'sNativeB' })

  // 6. Remove from workspace -> Ungrouped; cwd stays at the last working folder.
  await controller.insertSessionBefore({ workspaceId: SENTINEL, sessionId: 's1' })
  assert.equal(ws('w1').sessionIds.includes('s1'), false)
  assert.equal(ws('w2').sessionIds.includes('s1'), false)
  assert.equal(ws('w3').sessionIds.includes('s1'), false)
  assert.equal(effectiveCwdBySession.get('s1'), 'C:\\projB')
  assert.deepEqual(await assignment('s1'), { workspaceId: null, managedCwd: 'C:\\projB' })

  // 7. Reattach so restart restoration can be tested; inherited cwd updates.
  await controller.insertSessionBefore({ workspaceId: 'w1', sessionId: 's1' })
  assert.equal(ws('w1').sessionIds.includes('s1'), true)
  assert.equal(effectiveCwdBySession.get('s1'), 'C:\\projA')
  assert.deepEqual(await assignment('s1'), { workspaceId: 'w1', managedCwd: 'C:\\projA' })

  // 8. Explicit override before the first workspace link is preserved, and is
  // remembered as explicit on later moves.
  await controller.insertSessionBefore({ workspaceId: 'w1', sessionId: 'sExplicit' })
  assert.equal(effectiveCwdBySession.get('sExplicit'), 'C:\\custom')
  assert.deepEqual(await assignment('sExplicit'), { workspaceId: 'w1', explicitCwd: true })
  await controller.insertSessionBefore({ workspaceId: 'w2', sessionId: 'sExplicit' })
  assert.equal(effectiveCwdBySession.get('sExplicit'), 'C:\\custom')
  assert.deepEqual(await assignment('sExplicit'), { workspaceId: 'w2', explicitCwd: true })
  // Pointing the Session at a workspace whose folder is already its chosen
  // directory returns it to normal inheritance.
  await controller.insertSessionBefore({ workspaceId: 'w4', sessionId: 'sExplicit' })
  assert.equal(effectiveCwdBySession.get('sExplicit'), 'C:\\custom')
  assert.deepEqual(await assignment('sExplicit'), { workspaceId: 'w4', managedCwd: 'C:\\custom' })

  // 8b. A directory explicitly changed after our inherited move is preserved
  // too (current cwd differs from the managedCwd we last installed).
  await controller.insertSessionBefore({ workspaceId: 'w1', sessionId: 'sExplicitMoved' })
  assert.equal(effectiveCwdBySession.get('sExplicitMoved'), 'C:\\projA')
  assert.deepEqual(await assignment('sExplicitMoved'), { workspaceId: 'w1', managedCwd: 'C:\\projA' })
  effectiveCwdBySession.set('sExplicitMoved', 'C:\\override')
  await controller.insertSessionBefore({ workspaceId: 'w2', sessionId: 'sExplicitMoved' })
  assert.equal(effectiveCwdBySession.get('sExplicitMoved'), 'C:\\override')
  assert.deepEqual(await assignment('sExplicitMoved'), {
    workspaceId: 'w2', managedCwd: 'C:\\projA', explicitCwd: true,
  })
  await controller.insertSessionBefore({ workspaceId: 'w3', sessionId: 'sExplicitMoved' })
  assert.equal(effectiveCwdBySession.get('sExplicitMoved'), 'C:\\override')
  assert.deepEqual(await assignment('sExplicitMoved'), {
    workspaceId: 'w3', managedCwd: 'C:\\projA', explicitCwd: true,
  })

  // 8c. A non-local execution host selection counts as an explicit override.
  remoteHosts.set('sRemote', { id: 'remote-1', cwd: '/remote' })
  await controller.insertSessionBefore({ workspaceId: 'w1', sessionId: 'sRemote' })
  assert.equal(effectiveCwdBySession.get('sRemote'), 'C:\\default')
  assert.deepEqual(await assignment('sRemote'), { workspaceId: 'w1', explicitCwd: true })

  // 9. Unknown destination delegates to the original RPC (and its error).
  await assert.rejects(() => controller.insertSessionBefore({ workspaceId: 'missing', sessionId: 's2' }), /workspace not found/)

  // 9b. A failure after the old account was detached restores the host account,
  // cwd, and durable assignment (no orphaned Session).
  await controller.insertSessionBefore({ workspaceId: 'w1', sessionId: 's2' })
  assert.equal(ws('w1').sessionIds.includes('s2'), true)
  assert.equal(effectiveCwdBySession.get('s2'), 'C:\\projA')
  const w2Entity = registry.get('w2')
  const originalMutate = w2Entity.mutate
  w2Entity.mutate = async () => { throw new Error('simulated attach failure') }
  await assert.rejects(
    () => controller.insertSessionBefore({ workspaceId: 'w2', sessionId: 's2' }),
    /simulated attach failure/,
  )
  w2Entity.mutate = originalMutate
  assert.equal(ws('w2').sessionIds.includes('s2'), false)
  assert.equal(ws('w1').sessionIds.includes('s2'), true, 's2 must return to its previous workspace')
  assert.equal(effectiveCwdBySession.get('s2'), 'C:\\projA')
  assert.deepEqual(await assignment('s2'), { workspaceId: 'w1', managedCwd: 'C:\\projA' })

  // 9c. A failure of workingDirectory.set after membership writes rolls the
  // membership, cwd, and state file back to the previous workspace.
  await controller.insertSessionBefore({ workspaceId: 'w1', sessionId: 'sCwdFail' })
  assert.equal(effectiveCwdBySession.get('sCwdFail'), 'C:\\projA')
  const originalSet = workingDirectory.set
  workingDirectory.set = async function simulateFailure(agent, targetPath) {
    if (agent.session.id === 'sCwdFail' && targetPath === 'C:\\projB') {
      throw new Error('simulated cwd failure')
    }
    return await originalSet.call(workingDirectory, agent, targetPath)
  }
  await assert.rejects(
    () => controller.insertSessionBefore({ workspaceId: 'w2', sessionId: 'sCwdFail' }),
    /simulated cwd failure/,
  )
  workingDirectory.set = originalSet
  assert.equal(ws('w2').sessionIds.includes('sCwdFail'), false)
  assert.equal(ws('w1').sessionIds.includes('sCwdFail'), true)
  assert.equal(effectiveCwdBySession.get('sCwdFail'), 'C:\\projA')
  assert.deepEqual(await assignment('sCwdFail'), { workspaceId: 'w1', managedCwd: 'C:\\projA' })

  // 10. Simulated Host restart: registry drops non-matching members; plugin
  // reload restores them from the durable file without resuming settled cold
  // Sessions or touching explicit overrides.
  for (const cleanup of first.cleanups) cleanup()
  await registry.resetIndexPathsToReal()
  assert.equal(ws('w1').sessionIds.includes('s1'), false, 'without the plugin the native cwd filter wins')
  const resolveBeforeRestart = resolveCalls.length
  const second = makeContext()
  apply(second.ctx, { stateFile })
  await controller.insertSessionBefore({ workspaceId: 'w2', sessionId: 'sNativeB' })
  assert.equal(ws('w1').sessionIds.includes('s1'), true, 'restored after plugin reload')
  assert.equal(ws('w3').sessionIds.includes('sNativeA'), true, 'restored existing-session move')
  assert.equal(ws('w4').sessionIds.includes('sExplicit'), true, 'restored explicit-to-inherited reset')
  assert.equal(records.get('w1').sessionIds.filter(id => id === 's1').length, 1)
  assert.equal([...records.values()].filter(record => record.sessionIds.includes('s1')).length, 1)
  assert.equal(effectiveCwdBySession.get('s1'), 'C:\\projA')
  assert.equal(effectiveCwdBySession.get('sExplicit'), 'C:\\custom')
  assert.equal(effectiveCwdBySession.get('sExplicitMoved'), 'C:\\override')
  assert.equal(resolveCalls.length, resolveBeforeRestart, 'settled assignments should not resume cold Agents')

  // 11. Cleanup restores the original methods.
  for (const cleanup of second.cleanups) cleanup()
  assert.equal(Object.hasOwn(controller, 'insertSessionBefore'), true)
  assert.equal(typeof registry.indexHeaders, 'function')

  // 12. Version-1 state migration: old membership-only entries acquire the
  // destination workspace folder on first reconciliation; explicit cwd stays.
  const legacyFile = path.join(temp, 'legacy-v1.json')
  await fs.writeFile(legacyFile, JSON.stringify({
    version: 1,
    assignments: { s1: 'w1', sExplicit: 'w2', sChild: null },
  }), 'utf8')
  const legacy = fakeSystem()
  const legacyContext = legacy.makeContext()
  apply(legacyContext.ctx, { stateFile: legacyFile })
  await legacy.controller.insertSessionBefore({ workspaceId: 'w2', sessionId: 'sNativeB' })
  const migrated = JSON.parse(await fs.readFile(legacyFile, 'utf8'))
  assert.equal(migrated.version, 2)
  assert.equal(legacy.registry.get('w1').sessionIds.includes('s1'), true)
  assert.equal(legacy.effectiveCwdBySession.get('s1'), 'C:\\projA')
  assert.deepEqual(migrated.assignments.s1, { workspaceId: 'w1', managedCwd: 'C:\\projA' })
  assert.equal(legacy.effectiveCwdBySession.get('sExplicit'), 'C:\\custom')
  assert.deepEqual(migrated.assignments.sExplicit, { workspaceId: 'w2', explicitCwd: true })
  assert.deepEqual(migrated.assignments.sChild, { workspaceId: null })
  for (const cleanup of legacyContext.cleanups) cleanup()

  console.log('HOST TESTS OK: cwd inheritance, override preservation, cross-workspace, detach, fork attach, reindex, restart, rollback, v1 migration, cleanup')
} finally {
  await fs.rm(temp, { recursive: true, force: true })
}
