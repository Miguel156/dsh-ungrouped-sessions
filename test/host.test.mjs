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
  const effectiveCwdBySession = new Map(headerCwdBySession)
  effectiveCwdBySession.set('sExplicit', 'C:\\custom')
  const remoteHosts = new Map()
  const workingDirectoryCalls = []
  const resolveCalls = []
  const originalCalls = []
  const membership = { writes: 0 }
  const headers = new Map([...headerCwdBySession].map(([id, cwd]) => [id, { id, cwd }]))
  const agents = new Map()
  for (const [id, cwd] of headerCwdBySession) {
    agents.set(id, { id, session: { id, header: { id, cwd } } })
  }
  const createdAt = '2026-01-01T00:00:00.000Z'
  const environmentRecords = new Map([
    ['envA', { resources: [{ kind: 'dir', path: 'C:\\projA' }], createdAt, updatedAt: createdAt }],
    ['envB', { resources: [{ kind: 'dir', path: 'C:\\projB' }], createdAt, updatedAt: createdAt }],
    ['envC', { resources: [{ kind: 'dir', path: 'C:\\projC' }], createdAt, updatedAt: createdAt }],
    ['envCustom', { resources: [{ kind: 'dir', path: 'C:\\custom' }], createdAt, updatedAt: createdAt }],
  ])
  const records = new Map([
    ['w1', { defaultEnvironmentId: 'envA', title: 'Alpha', sessionIds: ['sNativeA'], createdAt, updatedAt: createdAt }],
    ['w2', { defaultEnvironmentId: 'envB', title: 'Beta', sessionIds: ['sNativeB'], createdAt, updatedAt: createdAt }],
    ['w3', { defaultEnvironmentId: 'envC', title: 'Gamma', sessionIds: ['sNativeC'], createdAt, updatedAt: createdAt }],
    ['w4', { defaultEnvironmentId: 'envCustom', title: 'Custom', sessionIds: [], createdAt, updatedAt: createdAt }],
  ])
  class FakeWorkspace {
    constructor(id, record) { this.id = id; this.record = record }
    get defaultEnvironmentId() { return this.record.defaultEnvironmentId }
    get title() { return this.record.title }
    get createdAt() { return this.record.createdAt }
    get updatedAt() { return this.record.updatedAt }
    get sessionIds() { return this.record.sessionIds.filter(id => headers.has(id)) }
    async mutate(fn) {
      const current = this.record
      const changed = fn(current)
      if (changed === current) return
      this.record = { ...changed, updatedAt: new Date().toISOString() }
      records.set(this.id, this.record)
      membership.writes += 1
    }
    async attachSession(id) {
      if (!headers.has(id)) throw new Error(`cannot attach session '${id}': no such session`)
      await this.mutate((record) => {
        if (record.sessionIds.includes(id)) return record
        for (const [ownerId, other] of records) {
          if (ownerId !== this.id && other.sessionIds.includes(id)) {
            const error = new Error(`cannot attach session '${id}': workspace '${ownerId}' already accounts it`)
            error.code = 'WORKSPACE_SESSION_OWNED'
            throw error
          }
        }
        return { ...record, sessionIds: [id, ...record.sessionIds] }
      })
    }
    async detachSession(id) {
      await this.mutate(record => record.sessionIds.includes(id)
        ? { ...record, sessionIds: record.sessionIds.filter(candidate => candidate !== id) }
        : record)
    }
    async insertSessionBefore(id, beforeId) {
      await this.mutate((record) => {
        if (!record.sessionIds.includes(id)) {
          throw new Error(`cannot move session '${id}' in workspace '${this.id}': the session is not accounted`)
        }
        if (beforeId !== undefined && !record.sessionIds.includes(beforeId)) {
          throw new Error(`cannot move session '${id}' before '${beforeId}' in workspace '${this.id}': anchor not accounted`)
        }
        if (beforeId === id) return record
        const without = record.sessionIds.filter(candidate => candidate !== id)
        const at = beforeId === undefined ? without.length : without.indexOf(beforeId)
        const sessionIds = [...without.slice(0, at), id, ...without.slice(at)]
        return sessionIds.every((candidate, index) => candidate === record.sessionIds[index])
          ? record
          : { ...record, sessionIds }
      })
    }
  }
  const entities = new Map()
  for (const [id, record] of records) entities.set(id, new FakeWorkspace(id, record))
  const environments = {
    get(id) {
      const record = environmentRecords.get(id)
      return record === undefined ? undefined : { id, ...record }
    },
    require(id) {
      const environment = this.get(id)
      if (environment === undefined) throw new Error(`no environment has the id '${id}'`)
      return environment
    },
    mainDirectory(id) { return this.require(id).resources[0].path },
  }
  const registry = {
    environments,
    get(id) { return entities.get(id) },
    list() { return [...records.keys()].map(id => entities.get(id)) },
  }
  const snapshot = (workspace) => {
    const environment = environments.get(workspace.defaultEnvironmentId)
    const updatedAt = environment !== undefined && Date.parse(environment.updatedAt) > Date.parse(workspace.updatedAt)
      ? environment.updatedAt
      : workspace.updatedAt
    return {
      workspaceId: workspace.id, defaultEnvironmentId: workspace.defaultEnvironmentId,
      path: environments.mainDirectory(workspace.defaultEnvironmentId), title: workspace.title,
      sessionIds: [...workspace.sessionIds], createdAt: workspace.createdAt, updatedAt,
    }
  }
  const controller = {
    async insertSessionBefore(request) {
      originalCalls.push({ ...request })
      const workspace = registry.get(request.workspaceId)
      if (!workspace) throw new Error(`workspace "${request.workspaceId}" not found`)
      await workspace.insertSessionBefore(request.sessionId, request.beforeSessionId)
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
    registry, controller, records, environmentRecords, headers, effectiveCwdBySession, remoteHosts,
    originalCalls, workingDirectory, workingDirectoryCalls, resolveCalls, sessionController,
    membership, makeContext,
  }
}

const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-ungrouped-test-'))
try {
  const stateFile = path.join(temp, 'assignments.json')
  const system = fakeSystem()
  const {
    registry, controller, records, environmentRecords, effectiveCwdBySession, remoteHosts, originalCalls,
    workingDirectory, workingDirectoryCalls, resolveCalls, membership, makeContext,
  } = system
  const originalInsert = controller.insertSessionBefore
  const registryGet = registry.get
  const registryList = registry.list
  const first = makeContext()
  apply(first.ctx, { stateFile })
  assert.equal(registry.get, registryGet, 'the plugin must not wrap registry.get')
  assert.equal(registry.list, registryList, 'the plugin must not wrap registry.list')
  assert.notEqual(controller.insertSessionBefore, originalInsert)
  const ws = id => registry.get(id)
  const readState = async () => JSON.parse(await fs.readFile(stateFile, 'utf8'))
  const assignment = async id => (await readState()).assignments[id]
  assert.equal(ws('w1').sessionIds.length, 1)

  // 1. Ungrouped -> workspace: native membership and effective cwd both move.
  // The fixture Workspace has no `.path`; the directory must come from its environment.
  let result = await controller.insertSessionBefore({ workspaceId: 'w1', sessionId: 's1' })
  assert.deepEqual(ws('w1').sessionIds, ['s1', 'sNativeA'])
  assert.equal(effectiveCwdBySession.get('s1'), 'C:\\projA')
  assert.deepEqual(await assignment('s1'), { workspaceId: 'w1', managedCwd: 'C:\\projA' })
  assert.equal((await readState()).version, 2)
  assert.equal(originalCalls.length, 0, 'cross-workspace move must not delegate to original')
  assert.ok(workingDirectoryCalls.some(call => call.sessionId === 's1' && call.path === 'C:\\projA'))
  assert.equal(result.workspace.path, 'C:\\projA')
  assert.equal(result.workspace.defaultEnvironmentId, 'envA')
  assert.deepEqual([...result.workspace.sessionIds], ['s1', 'sNativeA'])

  // 2. Between workspaces: cwd follows the destination main directory and old record is pruned.
  result = await controller.insertSessionBefore({ workspaceId: 'w2', sessionId: 's1' })
  assert.deepEqual(ws('w1').sessionIds, ['sNativeA'])
  assert.deepEqual(ws('w2').sessionIds, ['s1', 'sNativeB'])
  assert.equal(effectiveCwdBySession.get('s1'), 'C:\\projB')
  assert.deepEqual(await assignment('s1'), { workspaceId: 'w2', managedCwd: 'C:\\projB' })
  assert.equal(records.get('w1').sessionIds.includes('s1'), false, 'old durable account must drop s1')
  assert.equal(result.workspace.path, 'C:\\projB')
  assert.equal(result.workspace.defaultEnvironmentId, 'envB')

  // 3. Existing natively attached session -> another workspace updates cwd.
  await controller.insertSessionBefore({ workspaceId: 'w3', sessionId: 'sNativeA' })
  assert.deepEqual(ws('w1').sessionIds, [])
  assert.deepEqual(ws('w3').sessionIds, ['sNativeA', 'sNativeC'])
  assert.equal(effectiveCwdBySession.get('sNativeA'), 'C:\\projC')
  assert.deepEqual(await assignment('sNativeA'), { workspaceId: 'w3', managedCwd: 'C:\\projC' })

  // 3b. Native attach in DSH 0.4.0 no longer compares the header cwd; the
  // plugin leaves that flow untouched and does not create a custom assignment.
  await ws('w2').attachSession('sChild')
  assert.equal(ws('w2').sessionIds.includes('sChild'), true)
  assert.equal(await assignment('sChild'), undefined)

  // 3c. Moving into a workspace before an explicit Session anchor honors it.
  await controller.insertSessionBefore({ workspaceId: 'w3', sessionId: 'sNativeD', beforeSessionId: 'sNativeA' })
  assert.deepEqual(ws('w3').sessionIds, ['sNativeD', 'sNativeA', 'sNativeC'])
  assert.equal(effectiveCwdBySession.get('sNativeD'), 'C:\\projC')
  assert.deepEqual(await assignment('sNativeD'), { workspaceId: 'w3', managedCwd: 'C:\\projC' })

  // 4. Native reorder inside the owning workspace still uses the original RPC.
  await controller.insertSessionBefore({ workspaceId: 'w2', sessionId: 'sChild', beforeSessionId: 'sNativeB' })
  assert.equal(originalCalls.length, 1)
  assert.deepEqual(originalCalls[0], { workspaceId: 'w2', sessionId: 'sChild', beforeSessionId: 'sNativeB' })
  assert.deepEqual(ws('w2').sessionIds, ['s1', 'sChild', 'sNativeB'])

  // 5. Remove from workspace -> Ungrouped; cwd stays at the last working folder.
  result = await controller.insertSessionBefore({ workspaceId: SENTINEL, sessionId: 's1' })
  assert.equal(ws('w1').sessionIds.includes('s1'), false)
  assert.equal(ws('w2').sessionIds.includes('s1'), false)
  assert.equal(ws('w3').sessionIds.includes('s1'), false)
  assert.equal(effectiveCwdBySession.get('s1'), 'C:\\projB')
  assert.deepEqual(await assignment('s1'), { workspaceId: null, managedCwd: 'C:\\projB' })
  assert.equal(result.workspace.workspaceId, 'w2')
  assert.deepEqual([...result.workspace.sessionIds], ['sChild', 'sNativeB'])

  // 6. Reattach to w1 so restart reconciliation can be tested.
  await controller.insertSessionBefore({ workspaceId: 'w1', sessionId: 's1' })
  assert.deepEqual(ws('w1').sessionIds, ['s1'])
  assert.equal(effectiveCwdBySession.get('s1'), 'C:\\projA')
  assert.deepEqual(await assignment('s1'), { workspaceId: 'w1', managedCwd: 'C:\\projA' })

  // 7. Explicit override before the first workspace link is preserved, and is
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

  // 7b. A directory explicitly changed after an inherited move is preserved too.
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

  // 7c. A non-local execution host selection counts as an explicit override.
  remoteHosts.set('sRemote', { id: 'remote-1', cwd: '/remote' })
  await controller.insertSessionBefore({ workspaceId: 'w1', sessionId: 'sRemote' })
  assert.equal(effectiveCwdBySession.get('sRemote'), 'C:\\default')
  assert.deepEqual(await assignment('sRemote'), { workspaceId: 'w1', explicitCwd: true })

  // 8. Unknown destination delegates to the original RPC (and its error).
  await assert.rejects(() => controller.insertSessionBefore({ workspaceId: 'missing', sessionId: 's2' }), /workspace "missing" not found/)

  // 8b. A failure after the old account was detached restores the host account,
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

  // 8c. A failure of workingDirectory.set after membership writes rolls the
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

  // 9. Simulated plugin reload: DSH 0.4.0 keeps membership natively, so the
  // plugin neither wraps registry indexes nor reorders already-settled accounts.
  for (const cleanup of first.cleanups) cleanup()
  assert.equal(controller.insertSessionBefore, originalInsert)
  assert.equal(ws('w1').sessionIds.includes('s1'), true, 'native membership survives without the plugin')
  assert.equal(ws('w3').sessionIds.includes('sNativeA'), true)
  assert.equal(ws('w4').sessionIds.includes('sExplicit'), true)
  const writesBeforeReload = membership.writes
  const w2OrderBeforeReload = [...ws('w2').sessionIds]
  const resolveBeforeRestart = resolveCalls.length
  const second = makeContext()
  apply(second.ctx, { stateFile })
  await controller.insertSessionBefore({ workspaceId: 'w2', sessionId: 'sChild', beforeSessionId: 'sChild' })
  assert.equal(resolveCalls.length, resolveBeforeRestart, 'settled assignments should not resume cold Agents')
  assert.equal(membership.writes, writesBeforeReload, 'reload must not reorder or reattach settled memberships')
  assert.deepEqual(ws('w2').sessionIds, w2OrderBeforeReload)
  assert.equal(ws('w1').sessionIds.includes('s1'), true)
  assert.equal(ws('w3').sessionIds.includes('sNativeA'), true)
  assert.equal(ws('w4').sessionIds.includes('sExplicit'), true)
  assert.equal(records.get('w1').sessionIds.filter(id => id === 's1').length, 1)
  assert.equal([...records.values()].filter(record => record.sessionIds.includes('s1')).length, 1)
  assert.equal(effectiveCwdBySession.get('s1'), 'C:\\projA')
  assert.equal(effectiveCwdBySession.get('sExplicit'), 'C:\\custom')
  assert.equal(effectiveCwdBySession.get('sExplicitMoved'), 'C:\\override')

  // 10. Cleanup restores the original method; a changed environment main folder
  // is picked up on the next reconciliation unless the Session has an override.
  for (const cleanup of second.cleanups) cleanup()
  assert.equal(controller.insertSessionBefore, originalInsert)
  const envC = environmentRecords.get('envC')
  envC.resources = [{ kind: 'dir', path: 'C:\\projC2' }]
  envC.updatedAt = new Date().toISOString()
  const writesBeforeDirectoryChange = membership.writes
  const resolveBeforeDirectoryChange = resolveCalls.length
  const third = makeContext()
  apply(third.ctx, { stateFile })
  await controller.insertSessionBefore({ workspaceId: 'w2', sessionId: 'sChild', beforeSessionId: 'sChild' })
  assert.equal(effectiveCwdBySession.get('sNativeA'), 'C:\\projC2')
  assert.deepEqual(await assignment('sNativeA'), { workspaceId: 'w3', managedCwd: 'C:\\projC2' })
  assert.equal(effectiveCwdBySession.get('sNativeD'), 'C:\\projC2')
  assert.deepEqual(await assignment('sNativeD'), { workspaceId: 'w3', managedCwd: 'C:\\projC2' })
  assert.equal(effectiveCwdBySession.get('sExplicitMoved'), 'C:\\override')
  assert.equal(membership.writes, writesBeforeDirectoryChange, 'reconcile moves only the effective directory')
  assert.equal(resolveCalls.length, resolveBeforeDirectoryChange + 2)
  for (const cleanup of third.cleanups) cleanup()

  // 11. Version-1 state migration: old membership-only entries acquire the
  // destination workspace's main directory on first reconciliation; an
  // explicit cwd stays.
  const legacyFile = path.join(temp, 'legacy-v1.json')
  await fs.writeFile(legacyFile, JSON.stringify({
    version: 1,
    assignments: { s1: 'w1', sExplicit: 'w2', sChild: null },
  }), 'utf8')
  const legacy = fakeSystem()
  const legacyContext = legacy.makeContext()
  apply(legacyContext.ctx, { stateFile: legacyFile })
  await legacy.controller.insertSessionBefore({ workspaceId: 'w2', sessionId: 'sNativeB', beforeSessionId: 'sNativeB' })
  const migrated = JSON.parse(await fs.readFile(legacyFile, 'utf8'))
  assert.equal(migrated.version, 2)
  assert.equal(legacy.registry.get('w1').sessionIds.includes('s1'), true)
  assert.equal(legacy.effectiveCwdBySession.get('s1'), 'C:\\projA')
  assert.deepEqual(migrated.assignments.s1, { workspaceId: 'w1', managedCwd: 'C:\\projA' })
  assert.equal(legacy.effectiveCwdBySession.get('sExplicit'), 'C:\\custom')
  assert.deepEqual(migrated.assignments.sExplicit, { workspaceId: 'w2', explicitCwd: true })
  assert.deepEqual(migrated.assignments.sChild, { workspaceId: null })
  for (const cleanup of legacyContext.cleanups) cleanup()

  console.log('HOST TESTS OK: environment directories, native membership, cross-workspace moves, anchors, detach, explicit override, rollback, restart, cleanup, v1 migration')
} finally {
  await fs.rm(temp, { recursive: true, force: true })
}
