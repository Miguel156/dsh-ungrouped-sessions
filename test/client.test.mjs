import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
let definition
vm.runInNewContext(source, {
  window: { __ModuleLoader__: { load(def) { definition = def } } },
  console,
})
assert.equal(definition.id, 'dsh-ungrouped-sessions')

const fakeReact = { createElement(type, props, ...children) { return { type, props, children } } }
const client = definition.factory(() => fakeReact)
assert.ok(client.inject.includes('contextMenus'))
assert.ok(client.inject.includes('uiWorkspace'))

const flags = { originalStart: 0, originalConnect: 0, originalOpenWorkspace: 0, originalStartArgs: null }
const originalOpenSession = function originalOpenSession(id) {
  flags.opened.push(id)
  setSessionList({
    ...sessionList,
    byId: Object.fromEntries(Object.entries(sessionList.byId).map(([sid, summary]) => [
      sid,
      { ...summary, retainedBy: sid === id ? { mainView: 1 } : {} },
    ])),
  })
}
const originalStartSession = function originalStartSession(...args) { flags.originalStart++; flags.originalStartArgs = args }
const originalConnectWorkspace = async function originalConnectWorkspace() { flags.originalConnect++ }
const originalOpenWorkspace = async function originalOpenWorkspace() { flags.originalOpenWorkspace++ }
flags.opened = []
const uiWorkspace = {
  startSession: originalStartSession,
  connectWorkspace: originalConnectWorkspace,
  openWorkspace: originalOpenWorkspace,
  openSession: originalOpenSession,
}

let snapshot = {
  items: [
    { workspaceId: 'w1', defaultEnvironmentId: 'envA', title: 'Alpha', path: 'C:\\A', sessionIds: ['s1'], createdAt: '', updatedAt: '' },
    { workspaceId: 'w2', defaultEnvironmentId: 'envB', title: 'Beta', path: 'C:\\B', sessionIds: [], createdAt: '', updatedAt: '' },
  ],
  archivedSessionIds: [],
  pinnedSessionIds: [],
  phase: 'ready',
  state: 'idle',
  error: null,
}
const OLD_CWD = 'C:\\Users\\migue\\.dsh\\unfiled'
const DEFAULT_HOST_CWD = 'C:\\Users\\migue\\.dsh\\profiles\\desktop'
let sessionList = {
  ids: ['s-old'],
  byId: { 's-old': { id: 's-old', blank: true, cwd: OLD_CWD, retainedBy: { mainView: 1 }, updatedAt: Date.now() } },
  phase: 'ready',
  projectionsBySession: {},
}
const sessionListListeners = new Set()
const setSessionList = (next) => {
  sessionList = next
  for (const listener of sessionListListeners) listener()
}
let abortNextNavigation = false
let forceConflictOnce = false
let newSessionSeq = 0
const sessionCreateCalls = []
const moveCalls = []
const notifications = []
const registeredDicts = []
let menuContribution
const cleanups = []
const notificationsSeen = []
const effects = []
const workspaceListListeners = new Set()

const ctx = {
  workspaces: {
    list: {
      getSnapshot: () => snapshot,
      subscribe(listener) {
        workspaceListListeners.add(listener)
        return () => workspaceListListeners.delete(listener)
      },
    },
    async insertSessionBefore(workspaceId, sessionId) { moveCalls.push([workspaceId, sessionId]) },
  },
  sessions: {
    list: {
      getSnapshot: () => sessionList,
      subscribe(listener) {
        sessionListListeners.add(listener)
        return () => sessionListListeners.delete(listener)
      },
    },
    async create(request) {
      sessionCreateCalls.push({ ...request })
      const requestedCwd = request.cwd ?? DEFAULT_HOST_CWD
      if (request.sessionId !== undefined) {
        if (forceConflictOnce) {
          forceConflictOnce = false
          const error = new Error(`session create failed: session/conflict: session "${request.sessionId}" belongs to another cwd`)
          error.name = 'SessionCreateError'
          error.rpcError = { code: 'session/conflict' }
          throw error
        }
        const existing = sessionList.byId[request.sessionId]
        if (existing !== undefined) {
          if (existing.cwd !== requestedCwd) {
            const error = new Error(`session create failed: session/conflict: session "${request.sessionId}" belongs to "${existing.cwd}", not "${requestedCwd}"`)
            error.name = 'SessionCreateError'
            error.rpcError = { code: 'session/conflict' }
            throw error
          }
          return request.sessionId
        }
      }
      const id = request.sessionId ?? `s-new-${++newSessionSeq}`
      const summary = { id, blank: true, cwd: requestedCwd, retainedBy: {}, updatedAt: Date.now() }
      setSessionList({ ...sessionList, ids: [...new Set([...sessionList.ids, id])], byId: { ...sessionList.byId, [id]: summary } })
      return id
    },
    binding() { return undefined },
  },
  uiWorkspace,
  layout: {
    beginNavigation() {
      return abortNextNavigation ? AbortSignal.abort() : new AbortController().signal
    },
  },
  locale: {
    register(ns, dicts) { registeredDicts.push({ ns, dicts }); return () => {} },
    bind(ns) {
      return (key, params = {}) => {
        const dict = registeredDicts.find(item => item.ns === ns)?.dicts.en ?? {}
        const value = dict[key] ?? key
        return value.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
      }
    },
    subscribe(listener) {
      return () => {}
    },
  },
  slots: {
    inject(key, callback) {
      const iterator = callback()
      for (const disposer of iterator) effects.push(disposer)
      return () => {}
    },
    register(registration, component) {
      assert.equal(registration.name, 'contextMenu.icon')
      assert.equal(typeof component, 'function')
      const element = component()
      assert.equal(element.type, 'svg')
      return () => {}
    },
  },
  contextMenus: {
    register(contribution) { menuContribution = contribution; return () => {} },
    notify(text, success) { notifications.push({ text, success }) },
  },
  effect(fn, label) {
    const cleanup = fn()
    cleanups.push({ cleanup, label })
  },
  get(name) { return name === 'conversation' ? undefined : undefined },
}

client.apply(ctx)
assert.equal(registeredDicts.length, 1)
assert.deepEqual(Object.keys(registeredDicts[0].dicts.en), Object.keys(registeredDicts[0].dicts.pt))
assert.ok(menuContribution)
assert.equal(menuContribution.target, 'session')
assert.equal(uiWorkspace.startSession === originalStartSession, false)
assert.equal(uiWorkspace.connectWorkspace === originalConnectWorkspace, false)
assert.equal(uiWorkspace.openWorkspace === originalOpenWorkspace, false)

// The native conversation enables the composer only for a blank Session with
// a workspace lookup. A transient synthetic Ungrouped group supplies that
// lookup without attaching the Session to any Host workspace.
let decorated = ctx.workspaces.list.getSnapshot()
let synthetic = decorated.items.find(item => item.workspaceId === '__dsh_ungrouped_draft__')
assert.ok(synthetic)
assert.equal(synthetic.title, 'Ungrouped')
assert.equal(synthetic.defaultEnvironmentId, '__dsh_ungrouped_draft_environment__')
assert.deepEqual([...synthetic.sessionIds], ['s-old'])
assert.equal(synthetic.createdAt, undefined)
assert.equal(decorated.items.filter(item => item.workspaceId !== '__dsh_ungrouped_draft__').length, 2)
let workspaceNotifications = 0
ctx.workspaces.list.subscribe(() => { workspaceNotifications++ })

// Explicit workspace choices are delegated to the native flow (the + button
// promises "New session in X", and the Hero picker chooses a destination).
uiWorkspace.startSession('w1')
await new Promise(resolve => setTimeout(resolve, 0))
assert.equal(flags.originalStart, 1)
assert.deepEqual(flags.originalStartArgs, ['w1', undefined])
assert.equal(sessionCreateCalls.length, 0)
assert.equal(flags.opened.length, 0)
await uiWorkspace.openWorkspace('w1')
assert.equal(flags.originalOpenWorkspace, 1)

// New Session without an explicit workspace reuses an existing ungrouped blank
// using that blank's own cwd; omitting cwd caused the reported session/conflict.
uiWorkspace.startSession()
await new Promise(resolve => setTimeout(resolve, 0))
assert.deepEqual(sessionCreateCalls[0], { sessionId: 's-old', cwd: OLD_CWD })
assert.equal(flags.opened[0], 's-old')
assert.equal(flags.originalStart, 1)

// A second click reuses the selected ungrouped blank with the same cwd.
uiWorkspace.startSession()
await new Promise(resolve => setTimeout(resolve, 0))
assert.deepEqual(sessionCreateCalls[1], { sessionId: 's-old', cwd: OLD_CWD })
assert.equal(flags.opened[1], 's-old')
assert.equal(flags.opened.length, 2)

// When another view becomes current, a hidden blank must not leave an empty
// synthetic Desagrupado header behind, and New Session must NOT reuse that
// hidden draft (which may carry an old, unrelated cwd).
setSessionList({
  ...sessionList,
  byId: { ...sessionList.byId, 's-old': { ...sessionList.byId['s-old'], retainedBy: {} } },
})
assert.equal(ctx.workspaces.list.getSnapshot().items.some(item => item.workspaceId === '__dsh_ungrouped_draft__'), false)
uiWorkspace.startSession()
await new Promise(resolve => setTimeout(resolve, 0))
assert.deepEqual(sessionCreateCalls[2], {}, 'hidden old draft must not be reused')
assert.equal(flags.opened[2], 's-new-1')
assert.equal(flags.opened.length, 3)
decorated = ctx.workspaces.list.getSnapshot()
synthetic = decorated.items.find(item => item.workspaceId === '__dsh_ungrouped_draft__')
assert.ok(synthetic)
assert.deepEqual([...synthetic.sessionIds], ['s-new-1'])
assert.ok(workspaceNotifications > 0)

// Once the selected blank has content, a new blank is requested without
// workspace or cwd; the next click reuses it with the Host default cwd.
setSessionList({
  ...sessionList,
  byId: {
    ...sessionList.byId,
    's-new-1': { ...sessionList.byId['s-new-1'], blank: false, retainedBy: { mainView: 1 } },
  },
})
assert.equal(ctx.workspaces.list.getSnapshot().items.some(item => item.workspaceId === '__dsh_ungrouped_draft__'), false)
uiWorkspace.startSession()
await new Promise(resolve => setTimeout(resolve, 0))
assert.deepEqual(sessionCreateCalls[3], {})
assert.equal(flags.opened[3], 's-new-2')
uiWorkspace.startSession()
await new Promise(resolve => setTimeout(resolve, 0))
assert.deepEqual(sessionCreateCalls[4], { sessionId: 's-new-2', cwd: DEFAULT_HOST_CWD })
assert.equal(flags.opened[4], 's-new-2')
assert.equal(flags.opened.length, 5)

// A navigation superseded while the blank is being created does not open late.
abortNextNavigation = true
uiWorkspace.startSession()
await new Promise(resolve => setTimeout(resolve, 0))
assert.equal(flags.opened.length, 5)
abortNextNavigation = false

// connectWorkspace returns the same ungrouped blank and does not open it.
const connected = await uiWorkspace.connectWorkspace('w2', { agentPreset: undefined })
assert.equal(connected, 's-new-2')
assert.equal(flags.opened.length, 5)

// Stale cached metadata causing session/conflict retries as a fresh blank.
forceConflictOnce = true
uiWorkspace.startSession()
await new Promise(resolve => setTimeout(resolve, 0))
assert.equal(flags.opened[5], 's-new-3')
assert.equal(flags.opened.length, 6)
assert.equal(notifications.length, 0)

// Selecting the synthetic Ungrouped destination in the Hero picker keeps or
// reopens the ungrouped draft without touching native workspace routing.
let beforeSynthetic
await uiWorkspace.openWorkspace('__dsh_ungrouped_draft__', (id) => { beforeSynthetic = id })
assert.equal(beforeSynthetic, 's-new-3')
assert.equal(flags.opened[6], 's-new-3')
assert.equal(flags.originalOpenWorkspace, 1)

// Session in Alpha: menu offers move-to-another + remove.
let actions = menuContribution.resolve({ sessionId: 's1', displayTitle: 'One' })
assert.equal(actions.length, 2)
assert.equal(actions[0].id, 'to-another-workspace')
assert.deepEqual(Array.from(actions[0].children, child => child.label), ['Beta'])
assert.equal(actions[1].id, 'remove-from-workspace')
await actions[1].run()
assert.deepEqual(moveCalls.at(-1), ['__dsh_ungrouped_sessions__:detach', 's1'])
assert.equal(notifications.at(-1).success, true)

// Ungrouped session: menu offers workspaces.
actions = menuContribution.resolve({ sessionId: 's2', displayTitle: 'Two' })
assert.equal(actions.length, 1)
assert.equal(actions[0].id, 'to-workspace')
assert.deepEqual(Array.from(actions[0].children, child => child.label), ['Alpha', 'Beta'])
await actions[0].children[1].run()
assert.deepEqual(moveCalls.at(-1), ['w2', 's2'])
assert.match(notifications.at(-1).text, /Beta/)

// Archived sessions are not movable.
snapshot = { ...snapshot, archivedSessionIds: ['s1'] }
assert.equal(menuContribution.resolve({ sessionId: 's1', displayTitle: 'One' }).length, 0)

// Failed moves show a failure notice rather than rejecting into the UI.
ctx.workspaces.insertSessionBefore = async () => { throw new Error('transport down') }
notifications.length = 0
await actions[0].children[0].run()
assert.equal(notifications.at(-1).success, false)

// Unload restores the patched service methods and removes menu.
for (const { cleanup } of cleanups.reverse()) cleanup?.()
assert.equal(uiWorkspace.startSession, originalStartSession)
assert.equal(uiWorkspace.connectWorkspace, originalConnectWorkspace)
assert.equal(uiWorkspace.openWorkspace, originalOpenWorkspace)
assert.equal(uiWorkspace.openSession, originalOpenSession)
assert.equal(ctx.workspaces.list.getSnapshot(), snapshot)
console.log('CLIENT TESTS OK: locale, icons, ungrouped draft composer shim, no hidden-draft cwd reuse, menu states, moves, notifications, cleanup')
