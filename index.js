/**
 * Host half: keeps DSH's durable Workspace membership independent from a
 * Session header's immutable cwd, and keeps the effective working directory
 * in sync with the destination Workspace unless the user explicitly moved it.
 *
 * DSH 0.3.0-rc.2 resolves membership from WorkspaceRegistry.sessionPaths.
 * This plugin owns a small durable overlay and reapplies it after every
 * registry header reindex. The only public RPC reused is
 * workspaceController.insertSessionBefore; it is extended to accept an
 * ungrouped target and to attach a Session that is not yet accounted.
 */
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const inject = ['workspaceRegistry', 'workspaceController', 'workingDirectory', 'sessionController']

const UNGROUPED_TARGET = '__dsh_ungrouped_sessions__:detach'
const STATE_VERSION = 2
const PREFIX = '[ungrouped-sessions]'

function normalizePathForCompare(value) {
  if (typeof value !== 'string' || value === '') return ''
  const normalized = value.replaceAll('\\', '/').replace(/\/+$/, '')
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

function samePath(left, right) {
  return normalizePathForCompare(left) !== ''
    && normalizePathForCompare(left) === normalizePathForCompare(right)
}

function resolveStateFile(config) {
  if (typeof config?.stateFile === 'string' && config.stateFile.trim() !== '') {
    return path.resolve(config.stateFile)
  }
  const profileDir = process.env.DSH_PROFILE_DIR
    || path.join(
      process.env.DSH_HOME || path.join(os.homedir(), '.dsh'),
      'profiles',
      process.env.DSH_PROFILE || 'desktop',
    )
  return path.join(profileDir, 'plugin-data', 'dsh-ungrouped-sessions', 'assignments.json')
}

export function apply(ctx, config = {}) {
  const registry = ctx.workspaceRegistry
  const controller = ctx.workspaceController
  const workingDirectory = ctx.workingDirectory
  const sessionController = ctx.sessionController
  const warn = (message, error) => {
    const text = error === undefined ? message : `${message}: ${String(error)}`
    if (ctx.logger?.warn !== undefined) ctx.logger.warn(`${PREFIX} %s`, text)
    else console.warn(PREFIX, text)
  }

  if (registry === undefined || controller === undefined
    || workingDirectory === undefined || sessionController === undefined
    || !(registry.sessionPaths instanceof Map)
    || typeof registry.get !== 'function'
    || typeof registry.list !== 'function'
    || typeof registry.indexHeaders !== 'function'
    || typeof controller.insertSessionBefore !== 'function'
    || typeof workingDirectory.get !== 'function'
    || typeof workingDirectory.set !== 'function'
    || typeof sessionController.resolveAgent !== 'function') {
    throw new Error(
      `${PREFIX} requires the DSH 0.3.0-rc.2 workspace registry/controller and working-directory internals`,
    )
  }

  const stateFile = resolveStateFile(config)
  const assignments = new Map()
  let operationTail = Promise.resolve()
  let ready = Promise.resolve()
  let disposed = false

  const runOperation = (operation) => {
    const result = operationTail.then(operation)
    operationTail = result.then(() => undefined, () => undefined)
    return result
  }

  const recordHas = (workspace, sessionId) =>
    Array.isArray(workspace.record?.sessionIds) && workspace.record.sessionIds.includes(sessionId)

  const hasSession = (workspace, sessionId) =>
    recordHas(workspace, sessionId) || workspace.sessionIds.includes(sessionId)

  function applyIndexOverrides() {
    if (disposed) return
    for (const [sessionId, entry] of assignments) {
      const target = entry.workspaceId
      if (target === null) {
        registry.sessionPaths.delete(sessionId)
        registry.missingSessionPaths?.delete(sessionId)
        continue
      }
      const workspace = registry.get(target)
      if (workspace === undefined) continue
      registry.sessionPaths.set(sessionId, workspace.path)
      registry.missingSessionPaths?.delete(sessionId)
      registry.invalidSessionPaths?.delete(sessionId)
    }
  }

  async function loadAssignments() {
    assignments.clear()
    let raw
    try {
      raw = await fs.readFile(stateFile, 'utf8')
    } catch (error) {
      if (error?.code === 'ENOENT') return
      warn(`could not read ${stateFile}`, error)
      return
    }
    try {
      const parsed = JSON.parse(raw)
      if ((parsed?.version !== 1 && parsed?.version !== STATE_VERSION) || typeof parsed.assignments !== 'object'
        || parsed.assignments === null || Array.isArray(parsed.assignments)) {
        warn(`ignored unsupported state file ${stateFile}`)
        return
      }
      for (const [sessionId, value] of Object.entries(parsed.assignments)) {
        if (parsed.version === 1) {
          // Version 1 stored only the target workspace id (or null). A missing
          // managedCwd marks it for one-time cwd migration on reconciliation.
          if (typeof value === 'string' && value !== '') assignments.set(sessionId, { workspaceId: value })
          else if (value === null) assignments.set(sessionId, { workspaceId: null })
          continue
        }
        if (value === null || typeof value !== 'object' || Array.isArray(value)) continue
        if (typeof value.workspaceId !== 'string' && value.workspaceId !== null) continue
        if (typeof value.workspaceId === 'string' && value.workspaceId === '') continue
        const entry = { workspaceId: value.workspaceId }
        if (typeof value.managedCwd === 'string' && value.managedCwd !== '') entry.managedCwd = value.managedCwd
        if (value.explicitCwd === true) entry.explicitCwd = true
        assignments.set(sessionId, entry)
      }
    } catch (error) {
      warn(`ignored malformed state file ${stateFile}`, error)
    }
  }

  async function saveAssignments() {
    await fs.mkdir(path.dirname(stateFile), { recursive: true })
    const payload = `${JSON.stringify({
      version: STATE_VERSION,
      assignments: Object.fromEntries(assignments),
    }, null, 2)}\n`
    const temp = `${stateFile}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(temp, payload, 'utf8')
    try {
      await fs.rename(temp, stateFile)
    } catch (error) {
      await fs.rm(temp, { force: true }).catch(() => {})
      throw error
    }
  }

  async function ensureHeader(sessionId) {
    if (registry.headers instanceof Map && registry.headers.has(sessionId)) return
    if (typeof registry.readSessionHeader === 'function') {
      await registry.readSessionHeader(sessionId)
    }
  }

  async function resolveSessionAgent(sessionId) {
    const found = await sessionController.resolveAgent(sessionId)
    if (found !== null && typeof found === 'object' && 'error' in found) {
      throw new Error(
        `${PREFIX} could not resolve Session "${sessionId}" to apply its workspace directory: ${found.error.message}`,
      )
    }
    if (found === null || typeof found !== 'object' || found.agent === undefined) {
      throw new Error(`${PREFIX} could not resolve Session "${sessionId}" to apply its workspace directory`)
    }
    return found.agent
  }

  async function rawDetach(workspace, sessionId) {
    if (typeof workspace.detachSession === 'function') {
      await workspace.detachSession(sessionId)
      return
    }
    if (typeof workspace.mutate === 'function') {
      await workspace.mutate(record => record.sessionIds.includes(sessionId)
        ? { ...record, sessionIds: record.sessionIds.filter(id => id !== sessionId) }
        : record)
      return
    }
    throw new Error(`${PREFIX} workspace ${workspace.id} exposes no detach operation`)
  }

  async function rawAttach(workspace, sessionId, beforeSessionId) {
    if (typeof workspace.mutate !== 'function') {
      throw new Error(`${PREFIX} workspace ${workspace.id} exposes no attach operation`)
    }
    await workspace.mutate((record) => {
      const without = record.sessionIds.filter(id => id !== sessionId)
      let next
      if (beforeSessionId !== undefined && without.includes(beforeSessionId)) {
        const at = without.indexOf(beforeSessionId)
        next = [...without.slice(0, at), sessionId, ...without.slice(at)]
      } else {
        next = [sessionId, ...without]
      }
      if (next.length === record.sessionIds.length && next.every((id, index) => id === record.sessionIds[index])) {
        return record
      }
      return { ...record, sessionIds: next }
    })
  }

  /**
   * Apply one durable assignment. `targetWorkspaceId === null` means Ungrouped.
   * All record mutations are serialized by runOperation in its callers.
   * A linked Workspace becomes the effective working directory unless the
   * Session already has an explicit directory override.
   */
  async function performAssignment(sessionId, targetWorkspaceId, {
    persist,
    beforeSessionId,
    enforceCwd = true,
  } = { persist: true }) {
    const target = targetWorkspaceId === null ? undefined : registry.get(targetWorkspaceId)
    if (targetWorkspaceId !== null && target === undefined) {
      throw new Error(`Workspace "${targetWorkspaceId}" was not found`)
    }
    if (target !== undefined) await ensureHeader(sessionId)

    const hadPrevious = assignments.has(sessionId)
    const previous = assignments.get(sessionId)
    const previousOwners = registry.list().filter(workspace => hasSession(workspace, sessionId))

    // Determine whether the effective directory is still inherited from this
    // plugin's last assignment (or still the immutable original project), or
    // whether someone explicitly selected another directory (including a
    // non-local execution host). An explicit override is never overwritten.
    let cwdPlan
    let explicitCwdDetected = false
    if (target !== undefined && enforceCwd) {
      const agent = await resolveSessionAgent(sessionId)
      const currentCwd = workingDirectory.get(agent.session)
      const headerCwd = agent.session.header.cwd
      const remoteHost = typeof workingDirectory.host === 'function'
        ? workingDirectory.host(agent.session)
        : undefined
      const managedCwd = previous?.managedCwd
      // If the Session already points at the destination workspace folder,
      // there is no override to preserve; this also lets the user return to
      // inheritance by choosing a workspace whose folder is the current one.
      let explicitOverride = remoteHost !== undefined
      if (!explicitOverride && !samePath(currentCwd, target.path)) {
        explicitOverride = previous?.explicitCwd === true
          || (typeof managedCwd === 'string' && managedCwd !== ''
            ? !samePath(currentCwd, managedCwd)
            : !samePath(currentCwd, headerCwd))
      }
      if (explicitOverride) {
        explicitCwdDetected = true
      } else {
        cwdPlan = {
          agent,
          currentCwd,
          willChange: !samePath(currentCwd, target.path),
        }
      }
    }

    const provisionalEntry = { workspaceId: targetWorkspaceId }
    if (typeof previous?.managedCwd === 'string' && previous.managedCwd !== '') {
      provisionalEntry.managedCwd = previous.managedCwd
    }
    if (previous?.explicitCwd === true || explicitCwdDetected) provisionalEntry.explicitCwd = true
    assignments.set(sessionId, provisionalEntry)
    let persisted = false
    let changedCwd = false
    try {
      if (persist) {
        await saveAssignments()
        persisted = true
      }
      // Remove the Session from every durable account, including a stale or
      // filtered slot in the destination, so exactly one account remains.
      for (const workspace of registry.list()) {
        if (hasSession(workspace, sessionId)) await rawDetach(workspace, sessionId)
      }
      if (target === undefined) {
        registry.sessionPaths.delete(sessionId)
        registry.missingSessionPaths?.delete(sessionId)
      } else {
        registry.sessionPaths.set(sessionId, target.path)
        registry.missingSessionPaths?.delete(sessionId)
        registry.invalidSessionPaths?.delete(sessionId)
        await rawAttach(target, sessionId, beforeSessionId)

        if (cwdPlan !== undefined) {
          let effectiveCwd = cwdPlan.currentCwd
          if (cwdPlan.willChange) {
            effectiveCwd = await workingDirectory.set(cwdPlan.agent, target.path)
            changedCwd = true
          }
          const canonical = typeof effectiveCwd === 'string' && effectiveCwd !== ''
            ? effectiveCwd
            : target.path
          assignments.set(sessionId, { workspaceId: targetWorkspaceId, managedCwd: canonical })
          if (persist) await saveAssignments()
        }
      }
    } catch (error) {
      if (changedCwd && cwdPlan !== undefined) {
        try {
          await workingDirectory.set(cwdPlan.agent, cwdPlan.currentCwd)
        } catch (rollbackError) {
          warn(`could not roll back working directory for ${sessionId}`, rollbackError)
        }
      }
      if (hadPrevious) assignments.set(sessionId, previous)
      else assignments.delete(sessionId)
      if (persist && persisted) {
        await saveAssignments().catch(rollbackError => warn('rollback save failed', rollbackError))
      }
      // Restore the prior Workspace account(s) if a detach already committed
      // before a later write failed, so the Session never disappears from
      // every group. This is best-effort and never hides the original error.
      try {
        for (const workspace of registry.list()) {
          if (hasSession(workspace, sessionId)) await rawDetach(workspace, sessionId)
        }
        let previousOwner
        if (previous !== undefined && previous.workspaceId !== null) {
          previousOwner = registry.get(previous.workspaceId)
        } else if (previous === undefined && previousOwners[0] !== undefined) {
          previousOwner = registry.get(previousOwners[0].id)
        }
        if (previousOwner !== undefined) {
          registry.sessionPaths.set(sessionId, previousOwner.path)
          registry.missingSessionPaths?.delete(sessionId)
          registry.invalidSessionPaths?.delete(sessionId)
          await rawAttach(previousOwner, sessionId)
        } else {
          registry.sessionPaths.delete(sessionId)
          registry.missingSessionPaths?.delete(sessionId)
        }
      } catch (rollbackError) {
        warn(`could not roll back host membership for ${sessionId}`, rollbackError)
      }
      throw error
    }
  }

  async function reconcileFromDisk() {
    await loadAssignments()
    for (const [sessionId, savedEntry] of [...assignments]) {
      let entry = savedEntry
      if (entry.workspaceId !== null && registry.get(entry.workspaceId) === undefined) {
        warn(`workspace ${entry.workspaceId} for ${sessionId} no longer exists; leaving the Session ungrouped`)
        entry = { ...entry, workspaceId: null }
        assignments.set(sessionId, entry)
      }
      const target = entry.workspaceId === null ? undefined : registry.get(entry.workspaceId)
      // Version-1 entries and interrupted writes lack a matching managedCwd;
      // reconcile them once. Settled entries skip resuming a cold Agent.
      const needsCwd = target !== undefined
        && entry.explicitCwd !== true
        && !(typeof entry.managedCwd === 'string' && samePath(entry.managedCwd, target.path))
      try {
        await performAssignment(sessionId, entry.workspaceId, { persist: false, enforceCwd: needsCwd })
      } catch (error) {
        if (needsCwd) {
          warn(`could not apply workspace directory for ${sessionId}; keeping membership until next reconciliation`, error)
          try {
            await performAssignment(sessionId, entry.workspaceId, { persist: false, enforceCwd: false })
          } catch (fallbackError) {
            warn(`could not restore assignment for ${sessionId}`, fallbackError)
            assignments.delete(sessionId)
          }
        } else {
          warn(`could not restore assignment for ${sessionId}`, error)
          assignments.delete(sessionId)
        }
      }
    }
    try {
      await saveAssignments()
    } catch (error) {
      warn('could not save normalized assignments', error)
    }
  }

  // Keep native attachment flows (notably Session forks) coherent with the
  // overlay: a fork of a Session we moved inherits the original header cwd,
  // which native attachSession would reject against the destination path.
  // On that specific validation failure, apply the same durable assignment
  // used by the context-menu move instead.
  const wrappedEntityAttach = new Map()
  function wrapWorkspaceForAttach(workspace) {
    if (workspace === undefined || typeof workspace.attachSession !== 'function'
      || wrappedEntityAttach.has(workspace)) return workspace
    const originalAttach = workspace.attachSession
    const wrappedAttach = async function wrappedAttach(sessionId) {
      try {
        return await originalAttach.call(workspace, sessionId)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (!message.includes('cannot attach session')
          || !/cwd|directory|does not resolve/.test(message)) {
          throw error
        }
        await ready
        try {
          await ensureHeader(sessionId)
        } catch {
          throw error
        }
        await runOperation(async () => {
          if (registry.get(workspace.id) === undefined) throw error
          await performAssignment(sessionId, workspace.id, { persist: true })
        })
      }
    }
    workspace.attachSession = wrappedAttach
    wrappedEntityAttach.set(workspace, { originalAttach, wrappedAttach })
    return workspace
  }

  const hadOwnGet = Object.prototype.hasOwnProperty.call(registry, 'get')
  const originalGet = registry.get
  const hadOwnList = Object.prototype.hasOwnProperty.call(registry, 'list')
  const originalList = registry.list
  const wrappedGet = function wrappedGet(id) {
    return wrapWorkspaceForAttach(originalGet.call(registry, id))
  }
  const wrappedList = function wrappedList() {
    return originalList.call(registry).map(wrapWorkspaceForAttach)
  }
  registry.get = wrappedGet
  registry.list = wrappedList

  const hadOwnInsert = Object.prototype.hasOwnProperty.call(controller, 'insertSessionBefore')
  const originalInsert = controller.insertSessionBefore
  const hadOwnIndex = Object.prototype.hasOwnProperty.call(registry, 'indexHeaders')
  const originalIndexHeaders = registry.indexHeaders

  const wrappedIndexHeaders = async function wrappedIndexHeaders(headers) {
    await originalIndexHeaders.call(registry, headers)
    applyIndexOverrides()
  }
  registry.indexHeaders = wrappedIndexHeaders

  const wrappedInsert = async function wrappedInsert(request) {
    await ready
    const workspaceId = request?.workspaceId
    const sessionId = request?.sessionId
    if (typeof workspaceId !== 'string' || typeof sessionId !== 'string') {
      return originalInsert.call(controller, request)
    }

    if (workspaceId === UNGROUPED_TARGET) {
      return runOperation(async () => {
        const current = registry.list().find(workspace => hasSession(workspace, sessionId))
        if (current !== undefined) {
          await performAssignment(sessionId, null, { persist: true })
        }
        const sample = registry.list()[0]
        if (sample === undefined) {
          throw new Error(`${PREFIX} no Workspace exists to return for an ungrouped move`)
        }
        return { workspace: workspaceSnapshot(sample) }
      })
    }

    const initialTarget = registry.get(workspaceId)
    if (initialTarget === undefined) return originalInsert.call(controller, request)
    if (hasSession(initialTarget, sessionId)) return originalInsert.call(controller, request)

    return runOperation(async () => {
      const target = registry.get(workspaceId)
      if (target === undefined) return originalInsert.call(controller, request)
      if (request.beforeSessionId !== undefined && !hasSession(target, request.beforeSessionId)) {
        throw new Error(`${PREFIX} beforeSessionId "${request.beforeSessionId}" is not in the destination Workspace`)
      }
      if (hasSession(target, sessionId)) return originalInsert.call(controller, request)
      await performAssignment(sessionId, workspaceId, { persist: true, beforeSessionId: request.beforeSessionId })
      return { workspace: workspaceSnapshot(target) }
    })
  }
  controller.insertSessionBefore = wrappedInsert

  ctx.effect(() => () => {
    disposed = true
    if (registry.get === wrappedGet) {
      if (hadOwnGet) registry.get = originalGet
      else delete registry.get
    }
    if (registry.list === wrappedList) {
      if (hadOwnList) registry.list = originalList
      else delete registry.list
    }
    for (const [workspace, { originalAttach, wrappedAttach }] of wrappedEntityAttach) {
      if (workspace.attachSession === wrappedAttach) workspace.attachSession = originalAttach
    }
    wrappedEntityAttach.clear()
    if (registry.indexHeaders === wrappedIndexHeaders) {
      if (hadOwnIndex) registry.indexHeaders = originalIndexHeaders
      else delete registry.indexHeaders
    }
    if (controller.insertSessionBefore === wrappedInsert) {
      if (hadOwnInsert) controller.insertSessionBefore = originalInsert
      else delete controller.insertSessionBefore
    }
  }, 'ungrouped-sessions: workspace host hooks')

  ready = runOperation(async () => {
    try {
      await reconcileFromDisk()
    } catch (error) {
      warn('initial reconciliation failed', error)
    }
  })
}

function workspaceSnapshot(workspace) {
  return {
    workspaceId: workspace.id,
    path: workspace.path,
    title: workspace.title,
    sessionIds: [...workspace.sessionIds],
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
  }
}
