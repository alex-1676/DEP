import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react'
import { useAuth } from 'react-oidc-context'
import { authUnavailableStore, displayName } from './auth'
import { createPage, fetchPages, trashPage, TEAMSPACE_ID, TEAMSPACE_NAME, type PageListItem } from './api'
import { useTreeChanged } from './collab'
import { Editor } from './Editor'
import { buildChildrenMap, ChevronIcon, ComposeIcon, PageIcon, PageTree, PlusIcon } from './PageTree'

// 브라우저에 기억해 두는 화면 설정 (사이드바 폭, 전체 너비, 펼친 페이지). 못 읽으면 기본값.
function loadSetting<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}
function saveSetting(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* 저장 못 해도 화면은 그대로 동작 */
  }
}

// 화면: 왼쪽 사이드바(페이지 트리), 오른쪽 위 경로 표시줄 + 편집기
export default function App() {
  const auth = useAuth()
  const authUnavailable = useSyncExternalStore(authUnavailableStore.subscribe, authUnavailableStore.get)
  // Notion처럼: 사이드바 경계를 끌어서 폭 조절(160~480px), 페이지 "전체 너비" 켜고 끄기
  const [sidebarWidth, setSidebarWidth] = useState(() => loadSetting('dep.sidebarWidth', 240))
  const [fullWidth, setFullWidth] = useState(() => loadSetting('dep.fullWidth', false))
  // 사이드바 팀스페이스 줄을 펼쳐 두었는지 (처음엔 펼침)
  const [teamspaceOpen, setTeamspaceOpen] = useState(() => loadSetting('dep.teamspaceOpen', true))
  useEffect(() => saveSetting('dep.teamspaceOpen', teamspaceOpen), [teamspaceOpen])
  // 트리에서 펼쳐 둔 페이지들 (새로고침해도 그대로)
  const [expanded, setExpanded] = useState(() => new Set(loadSetting<string[]>('dep.expanded', [])))
  useEffect(() => saveSetting('dep.sidebarWidth', sidebarWidth), [sidebarWidth])
  useEffect(() => saveSetting('dep.fullWidth', fullWidth), [fullWidth])
  useEffect(() => saveSetting('dep.expanded', [...expanded]), [expanded])

  const startResize = (event: ReactPointerEvent) => {
    event.preventDefault()
    const move = (e: PointerEvent) => setSidebarWidth(Math.min(480, Math.max(160, e.clientX)))
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.classList.remove('resizing')
    }
    document.body.classList.add('resizing')
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const [pages, setPages] = useState<PageListItem[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // 보고 있다가 (나 또는 다른 사람이) 휴지통으로 보낸 페이지. 편집기 대신 "삭제된 페이지" 화면을 보여 줌
  const [deletedId, setDeletedId] = useState<string | null>(null)

  const childrenMap = useMemo(() => buildChildrenMap(pages), [pages])
  const byId = useMemo(() => new Map(pages.map((page) => [page.id, page])), [pages])

  // 맨 위부터 고른 페이지까지의 경로 (위쪽 경로 표시줄용): [상위의 상위, 상위, 나]
  const path = useMemo(() => {
    const result: PageListItem[] = []
    let current = selectedId ? byId.get(selectedId) : undefined
    while (current && result.length < 50) {
      result.unshift(current)
      current = current.parentId ? byId.get(current.parentId) : undefined
    }
    return result
  }, [selectedId, byId])

  // 목록 새로 불러오기
  const reload = useCallback(async () => {
    try {
      setPages(await fetchPages())
      setError(null)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  // 다른 사람(또는 다른 창)이 페이지를 만들거나 휴지통으로 보내면 서버가 목록 방으로 알려 줌 → 목록 다시 받기
  useTreeChanged(TEAMSPACE_ID, reload)

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  // 새 페이지 만들기 → 목록 새로고침 → 상위 페이지 펼치기 → 그 페이지 열기
  // parentId: 하위 페이지로 만들 때 상위 페이지 id, 맨 위면 null
  const onCreate = async (parentId: string | null) => {
    // TODO(제목 바꾸기 API): 지금은 제목을 바꾸는 API가 없어 만들기 전에 입력창으로 받음.
    //   PATCH /pages/:id/title 추가 후 → Notion처럼 바로 "제목 없음"으로 만들고, 페이지 위 제목을 눌러 바로 고치게 변경
    const title = prompt('새 페이지 제목', '제목 없음')
    if (title === null) return
    try {
      const id = await createPage(title, parentId)
      await reload()
      if (parentId) setExpanded((prev) => new Set(prev).add(parentId))
      setSelectedId(id)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  // 페이지를 휴지통으로 (하위 포함) → 목록 새로고침
  // 그 페이지를 열어 둔 화면(나 포함)은 서버의 "삭제됨" 알림을 받아 Editor → onDeleted로 처리됨
  const onTrash = async (id: string) => {
    try {
      await trashPage(id)
      await reload()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  // 열려 있던 페이지에 "삭제됨" 알림이 옴 → 삭제 화면 + 사이드바에서도 사라지게 새로고침
  const onDeleted = useCallback(() => {
    setDeletedId(selectedId)
    reload()
  }, [selectedId, reload])

  const selected = selectedId ? byId.get(selectedId) : undefined

  return (
    <div className="layout">
      <aside className="sidebar" style={{ width: sidebarWidth }}>
        {/* 맨 위: 워크스페이스 이름 + 새 페이지 (Notion 사이드바 머리) */}
        <div className="sidebar-header">
          <span className="workspace">
            <span className="workspace-icon">D</span>
            <span className="workspace-name">DEP</span>
          </span>
          <button className="sidebar-icon-button" title="새 페이지" onClick={() => onCreate(null)}>
            <ComposeIcon />
          </button>
        </div>

        <div className="sidebar-scroll">
          {error && <div className="error">{error}</div>}

          {/* 팀스페이스 구역: 팀스페이스 줄 아래에 맨 위 페이지들, 하위는 펼칠 때만 */}
          <div className="sidebar-section">
            <span>팀스페이스</span>
          </div>
          <div className="tree-row" style={{ paddingLeft: 8 }} onClick={() => setTeamspaceOpen(!teamspaceOpen)}>
            <span className="tree-icon">
              <span className="tree-emoji">
                <span className="teamspace-icon">{TEAMSPACE_NAME.slice(0, 1)}</span>
              </span>
              <span className={teamspaceOpen ? 'tree-toggle open' : 'tree-toggle'}>
                <ChevronIcon />
              </span>
            </span>
            <span className="tree-label">{TEAMSPACE_NAME}</span>
            <span className="tree-actions">
              <button
                title="페이지 추가"
                onClick={(event) => {
                  event.stopPropagation()
                  setTeamspaceOpen(true)
                  onCreate(null)
                }}
              >
                <PlusIcon />
              </button>
            </span>
          </div>
          <div className={teamspaceOpen ? 'tree-children open' : 'tree-children'}>
            <div className="tree-children-inner">
              <PageTree
                childrenMap={childrenMap}
                parentId=""
                depth={1}
                selectedId={selectedId}
                expanded={expanded}
                onSelect={setSelectedId}
                onToggle={toggle}
                onAddChild={(parentId) => onCreate(parentId)}
                onTrash={onTrash}
              />
            </div>
          </div>
        </div>

        {/* 맨 아래: 로그인한 사람 + 로그아웃 (Keycloak 세션까지 끝내고 첫 화면으로) */}
        <div className="sidebar-footer">
          <span className="avatar">{displayName(auth.user).slice(0, 1)}</span>
          <span className="sidebar-user">
            <span className="sidebar-user-name">{displayName(auth.user)}</span>
            <span className="sidebar-user-id">{auth.user?.profile.preferred_username}</span>
          </span>
          <button className="sidebar-user-logout" onClick={() => auth.signoutRedirect()}>
            로그아웃
          </button>
        </div>
      </aside>
      {/* 사이드바 오른쪽 경계: 끌면 폭 조절, 두 번 누르면 기본 폭 */}
      <div className="sidebar-resizer" onPointerDown={startResize} onDoubleClick={() => setSidebarWidth(240)} />

      <main className="content">
        {/* 로그인 서버(Keycloak) 장애: 로그아웃시키지 않고 안내만, 복구되면 저절로 사라짐 */}
        {authUnavailable && (
          <div className="auth-banner">로그인 서버에 연결할 수 없습니다. 다시 연결하는 중입니다… (편집한 내용은 연결되면 저장됩니다)</div>
        )}
        {/* 위쪽 표시줄: 왼쪽 경로(상위 / 하위 / 나), 오른쪽 버튼 */}
        <header className="topbar">
          <nav className="breadcrumb">
            {path.map((page, i) => (
              <span key={page.id} className="crumb-wrap">
                {i > 0 && <span className="crumb-sep">/</span>}
                <button className="crumb" onClick={() => setSelectedId(page.id)}>
                  <span className="crumb-icon">{page.icon ?? <PageIcon />}</span>
                  <span className="crumb-label">{page.title || '제목 없음'}</span>
                </button>
              </span>
            ))}
          </nav>
          {selectedId && (
            <button className="topbar-button" onClick={() => setFullWidth(!fullWidth)}>
              {fullWidth ? '기본 너비' : '전체 너비'}
            </button>
          )}
        </header>

        {selectedId && selectedId === deletedId ? (
          <div key={`deleted-${selectedId}`} className="page">
            <div className="deleted-notice">
              <span className="deleted-notice-icon">🗑️</span>
              <div>
                <div className="deleted-notice-title">이 페이지는 휴지통으로 이동되었습니다</div>
                <div className="deleted-notice-sub">하위 페이지도 함께 이동되었습니다. 왼쪽에서 다른 페이지를 고르세요.</div>
              </div>
            </div>
          </div>
        ) : selectedId ? (
          // key: 페이지가 바뀌면 통째로 새로 그림 → 편집기도 새 페이지에 새로 접속, 나타날 때 살짝 페이드
          <div key={selectedId} className={fullWidth ? 'page full' : 'page'}>
            <h1 className="title">{selected?.title || '제목 없음'}</h1>
            <Editor pageId={selectedId} onDeleted={onDeleted} />
          </div>
        ) : (
          <p className="empty">왼쪽에서 페이지를 고르거나 새로 만드세요.</p>
        )}
      </main>
    </div>
  )
}
