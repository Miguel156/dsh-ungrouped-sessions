window.__ModuleLoader__.load({
  id: 'dsh-ungrouped-sessions',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'ungroupedSessions'
    const UNGROUPED_TARGET = '__dsh_ungrouped_sessions__:detach'
    const UNGROUPED_DRAFT_WORKSPACE_ID = '__dsh_ungrouped_draft__'
    const UNGROUPED_DRAFT_ENVIRONMENT_ID = '__dsh_ungrouped_draft_environment__'

    const en = {
      'menu.moveToWorkspace': 'Move to workspace',
      'menu.moveToAnotherWorkspace': 'Move to another workspace',
      'menu.removeFromWorkspace': 'Remove from workspace',
      'group.ungrouped': 'Ungrouped',
      'toast.moved': 'Session linked to “{workspace}”',
      'toast.removed': 'Session unlinked from its workspace',
      'toast.moveFailed': 'Could not move the session. Try again.',
      'toast.newSessionFailed': 'Could not open a new ungrouped session: {message}',
    }
    const pt = {
      'menu.moveToWorkspace': 'Mover para espaço de trabalho',
      'menu.moveToAnotherWorkspace': 'Mover para outro espaço de trabalho',
      'menu.removeFromWorkspace': 'Remover do espaço de trabalho',
      'group.ungrouped': 'Desagrupado',
      'toast.moved': 'Sessão vinculada a “{workspace}”',
      'toast.removed': 'Sessão desvinculada do espaço de trabalho',
      'toast.moveFailed': 'Não foi possível mover a sessão. Tente novamente.',
      'toast.newSessionFailed': 'Não foi possível abrir uma nova sessão desagrupada: {message}',
    }

    function WorkspaceMoveIcon() {
      return h('svg', {
        viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true,
      }, h('path', {
        d: 'M2 4.2A1.7 1.7 0 0 1 3.7 2.5h2.7L8 4.1h4.3A1.7 1.7 0 0 1 14 5.8v5.7a1.7 1.7 0 0 1-1.7 1.7H3.7A1.7 1.7 0 0 1 2 11.5V4.2Z',
        stroke: 'currentColor', strokeWidth: 1.3, strokeLinejoin: 'round',
      }))
    }

    function UngroupIcon() {
      return h('svg', {
        viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', 'aria-hidden': true,
      },
      h('path', {
        d: 'M2 4.2A1.7 1.7 0 0 1 3.7 2.5h2.7L8 4.1h4.3A1.7 1.7 0 0 1 14 5.8v5.7a1.7 1.7 0 0 1-1.7 1.7H3.7A1.7 1.7 0 0 1 2 11.5V4.2Z',
        stroke: 'currentColor', strokeWidth: 1.3, strokeLinejoin: 'round',
      }),
      h('path', {
        d: 'M5.5 8.6h5', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round',
      }))
    }

    return {
      inject: ['contextMenus', 'workspaces', 'uiWorkspace', 'sessions', 'locale', 'slots', 'layout'],
      apply(ctx) {
        const workspaces = ctx.workspaces
        const sessions = ctx.sessions
        const uiWorkspace = ctx.uiWorkspace

        ctx.effect(() => ctx.locale.register(NS, { en, pt }),
          'ungrouped-sessions: dictionaries')

        ctx.slots.inject('contextMenu.icon', function* () {
          yield ctx.slots.register({
            name: 'contextMenu.icon', key: 'ungroupedSessions.workspace',
          }, WorkspaceMoveIcon)
          yield ctx.slots.register({
            name: 'contextMenu.icon', key: 'ungroupedSessions.ungroup',
          }, UngroupIcon)
        })

        // 0. A truly ungrouped blank has no host Workspace, but the native
        // Conversation UI disables the composer for a blank Session whose
        // workspace lookup is empty. Present those drafts to the browser as a
        // transient, synthetic "Ungrouped" group. Nothing is persisted and no
        // usable host Workspace id exists for it; once the first prompt lands
        // the summary is no longer blank and the native Ungrouped group takes
        // over. This keeps the composer usable without attaching the Session.
        ctx.effect(() => {
          const source = workspaces.list
          const originalGetSnapshot = source.getSnapshot
          const originalSubscribe = source.subscribe
          let cachedBase
          let cachedSessions
          let cachedTitle
          let cachedSnapshot

          const read = function readUngroupedWorkspaceSnapshot() {
            const base = originalGetSnapshot.call(source)
            const list = sessions.list.getSnapshot()
            const title = ctx.locale.bind(NS)('group.ungrouped')
            if (base === cachedBase && list === cachedSessions && title === cachedTitle) return cachedSnapshot
            cachedBase = base
            cachedSessions = list
            cachedTitle = title
            const accounted = new Set(base.items.flatMap(item => item.sessionIds))
            const draftIds = list.ids.filter((id) => {
              const summary = list.byId[id]
              return summary !== undefined && summary.blank
                && (summary.retainedBy?.mainView ?? 0) > 0
                && summary.origin !== 'subagent' && summary.origin !== 'side'
                && !accounted.has(id) && !base.archivedSessionIds.includes(id)
            })
            cachedSnapshot = draftIds.length === 0
              ? base
              : {
                ...base,
                items: [
                  ...base.items,
                  {
                    workspaceId: UNGROUPED_DRAFT_WORKSPACE_ID,
                    defaultEnvironmentId: UNGROUPED_DRAFT_ENVIRONMENT_ID,
                    path: '',
                    title,
                    sessionIds: draftIds,
                    createdAt: undefined,
                    updatedAt: undefined,
                  },
                ],
              }
            return cachedSnapshot
          }

          const subscribe = function subscribeUngroupedWorkspaceSnapshot(listener) {
            const stopBase = originalSubscribe.call(source, listener)
            const stopSessions = sessions.list.subscribe(listener)
            const stopLocale = ctx.locale.subscribe(listener)
            return () => {
              stopBase()
              stopSessions()
              stopLocale()
            }
          }

          source.getSnapshot = read
          source.subscribe = subscribe
          return () => {
            if (source.getSnapshot === read) source.getSnapshot = originalGetSnapshot
            if (source.subscribe === subscribe) source.subscribe = originalSubscribe
          }
        }, 'ungrouped-sessions: transient ungrouped draft group')

        // 1. New Session without an explicit workspace, and startup blank
        //    restoration, open an ungrouped blank. Explicit workspace choices
        //    ("New session in X", Hero picker, explicit startSession(w)) keep
        //    their native destination and behavior.
        ctx.effect(() => {
          const originalStartSession = uiWorkspace.startSession
          const originalConnectWorkspace = uiWorkspace.connectWorkspace
          const originalOpenWorkspace = uiWorkspace.openWorkspace
          const originalOpenSession = uiWorkspace.openSession
          const pendingBlanks = new Map()

          const notifyNewSessionFailure = (error) => {
            console.warn('[ungrouped-sessions] new session failed:', error)
            const message = error instanceof Error ? error.message : String(error)
            ctx.contextMenus.notify(ctx.locale.bind(NS)('toast.newSessionFailed', { message }), false)
          }

          const createUngroupedBlank = (agentPreset) => {
            const key = agentPreset ?? '__default__'
            const pending = pendingBlanks.get(key)
            if (pending !== undefined) return pending
            const attempt = (async () => {
              const workspaceSnapshot = workspaces.list.getSnapshot()
              const list = sessions.list.getSnapshot()
              const archived = new Set(workspaceSnapshot.archivedSessionIds)
              const accounted = new Set(workspaceSnapshot.items
                .filter(item => item.workspaceId !== UNGROUPED_DRAFT_WORKSPACE_ID)
                .flatMap(item => item.sessionIds))
              const blank = list.ids.map(id => list.byId[id]).find((summary) => {
                if (summary === undefined || !summary.blank) return false
                // Only reuse the draft the user is actually looking at. Old
                // hidden blanks may carry a cwd from a long-gone workspace;
                // creating a fresh Session avoids inheriting that random path.
                if ((summary.retainedBy?.mainView ?? 0) === 0) return false
                if (archived.has(summary.id) || accounted.has(summary.id)) return false
                if (typeof summary.cwd !== 'string' || summary.cwd === '') return false
                const listed = summary.projectionValues?.agentPreset
                return agentPreset === undefined || typeof listed !== 'string' || listed === agentPreset
              })
              const request = {}
              if (blank !== undefined) {
                // A blank can predate the current Host default directory (for
                // example an unfiled draft). Reuse it only with its own cwd so
                // the Host does not reject session.create with session/conflict.
                request.sessionId = blank.id
                request.cwd = blank.cwd
              }
              if (agentPreset !== undefined) request.agentPreset = agentPreset
              // Neither workspaceId nor cwd is sent for a new blank: the Host
              // uses its default directory and creates it outside every Workspace.
              try {
                return await sessions.create(request)
              } catch (error) {
                const code = error?.rpcError?.code
                if (request.sessionId !== undefined
                  && (code === 'session/conflict' || code === 'agent-preset/conflict')) {
                  // The cached blank metadata was stale. Create a fresh blank
                  // rather than failing the New Session action.
                  const fresh = {}
                  if (agentPreset !== undefined) fresh.agentPreset = agentPreset
                  return await sessions.create(fresh)
                }
                throw error
              }
            })()
            pendingBlanks.set(key, attempt)
            void attempt.finally(() => {
              if (pendingBlanks.get(key) === attempt) pendingBlanks.delete(key)
            }).catch(() => {})
            return attempt
          }

          const prepareDraft = (sessionId, draft) => {
            const binding = sessions.binding(sessionId)
            if (binding === undefined) throw new Error('Session binding is unavailable')
            const conversation = ctx.get('conversation')
            if (conversation === undefined) throw new Error('Conversation input is unavailable')
            if (conversation.input.requestDraftInitialization(binding, draft) === 'blocked') {
              throw new Error('Draft initialization is blocked')
            }
          }

          const startSession = function startSession(workspaceId, options) {
            if (workspaceId !== undefined && workspaceId !== UNGROUPED_DRAFT_WORKSPACE_ID) {
              return originalStartSession.call(uiWorkspace, workspaceId, options)
            }
            const navigation = ctx.layout.beginNavigation()
            const { agentPreset, ...draft } = options ?? {}
            const initializeDraft = options !== undefined
              && (draft.prompt !== undefined
                || (draft.whenDraftExists ?? (draft.clearPreviousDraft === true ? 'replace' : 'keep')) === 'replace')
            void (async () => {
              try {
                const sessionId = await createUngroupedBlank(agentPreset)
                if (navigation.aborted) return
                originalOpenSession.call(uiWorkspace, sessionId)
                if (initializeDraft) prepareDraft(sessionId, draft)
              } catch (error) {
                notifyNewSessionFailure(error)
              }
            })()
          }

          const connectWorkspace = async function connectWorkspace(_workspaceId, options) {
            return await createUngroupedBlank(options?.agentPreset)
          }

          const openWorkspace = async function openWorkspace(workspaceId, beforeOpen, options) {
            if (workspaceId !== UNGROUPED_DRAFT_WORKSPACE_ID) {
              return await originalOpenWorkspace.call(uiWorkspace, workspaceId, beforeOpen, options)
            }
            const navigation = ctx.layout.beginNavigation()
            const sessionId = await createUngroupedBlank(options?.agentPreset)
            if (navigation.aborted) return
            originalOpenSession.call(uiWorkspace, sessionId)
            beforeOpen?.(sessionId)
          }

          uiWorkspace.startSession = startSession
          uiWorkspace.connectWorkspace = connectWorkspace
          uiWorkspace.openWorkspace = openWorkspace

          return () => {
            if (uiWorkspace.startSession === startSession) uiWorkspace.startSession = originalStartSession
            if (uiWorkspace.connectWorkspace === connectWorkspace) uiWorkspace.connectWorkspace = originalConnectWorkspace
            if (uiWorkspace.openWorkspace === openWorkspace) uiWorkspace.openWorkspace = originalOpenWorkspace
          }
        }, 'ungrouped-sessions: ungrouped new-session flow')

        // 2. Right-click any non-archived Session row (or use its "..." menu).
        ctx.effect(() => ctx.contextMenus.register({
          id: 'ungroupedSessions.moveWorkspace',
          target: 'session',
          order: 350,
          observe: () => [workspaces.list, ctx.locale],
          resolve: (target) => {
            const t = ctx.locale.bind(NS)
            const snapshot = workspaces.list.getSnapshot()
            const sessionId = target.sessionId
            if (snapshot.archivedSessionIds.includes(sessionId)) return []

            const realItems = snapshot.items.filter(item => item.workspaceId !== UNGROUPED_DRAFT_WORKSPACE_ID)
            const current = realItems.find(item => item.sessionIds.includes(sessionId))
            const move = async (workspaceId, workspaceTitle) => {
              try {
                await workspaces.insertSessionBefore(workspaceId ?? UNGROUPED_TARGET, sessionId)
                ctx.contextMenus.notify(
                  workspaceId === null
                    ? t('toast.removed')
                    : t('toast.moved', { workspace: workspaceTitle }),
                  true,
                )
              } catch (error) {
                console.warn('[ungrouped-sessions] move failed:', error)
                ctx.contextMenus.notify(t('toast.moveFailed'), false)
              }
            }

            const actions = []
            if (current === undefined) {
              if (realItems.length === 0) return []
              actions.push({
                id: 'to-workspace',
                label: t('menu.moveToWorkspace'),
                icon: { key: 'ungroupedSessions.workspace' },
                separatorBefore: true,
                children: realItems.map(workspace => ({
                  id: `to-${workspace.workspaceId}`,
                  label: workspace.title,
                  icon: { key: 'ungroupedSessions.workspace' },
                  run: () => move(workspace.workspaceId, workspace.title),
                })),
              })
              return actions
            }

            const others = realItems.filter(item => item.workspaceId !== current.workspaceId)
            if (others.length > 0) {
              actions.push({
                id: 'to-another-workspace',
                label: t('menu.moveToAnotherWorkspace'),
                icon: { key: 'ungroupedSessions.workspace' },
                separatorBefore: true,
                children: others.map(workspace => ({
                  id: `to-${workspace.workspaceId}`,
                  label: workspace.title,
                  icon: { key: 'ungroupedSessions.workspace' },
                  run: () => move(workspace.workspaceId, workspace.title),
                })),
              })
            }
            actions.push({
              id: 'remove-from-workspace',
              label: t('menu.removeFromWorkspace'),
              icon: { key: 'ungroupedSessions.ungroup' },
              separatorBefore: others.length === 0,
              run: () => move(null),
            })
            return actions
          },
        }), 'ungrouped-sessions: session context menu')
      },
    }
  },
})
