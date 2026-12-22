import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { PageListItem } from './api'

// 사이드바 페이지 트리 (Notion 사이드바 모양)
//   - 한 줄: [아이콘 ↔ 펼치기 화살표] 제목 ......... [⋯][+]
//     마우스를 올리면 아이콘 자리가 화살표로 바뀌고, 오른쪽에 "메뉴(⋯)"와 "하위 페이지 추가(+)"가 나타남
//   - ⋯ 메뉴: 삭제(휴지통으로, 하위 페이지 포함)
//   - 펼치면 하위 페이지가 한 단계 들여쓰기로 부드럽게 열림 (화살표는 90도 회전)
//   - 하위가 없는 페이지를 펼치면 "하위 페이지 없음"

// parentId → 그 아래 페이지들. 맨 위 페이지는 '' 키에 모음
export type ChildrenMap = Map<string, PageListItem[]>

export function buildChildrenMap(pages: PageListItem[]): ChildrenMap {
  const ids = new Set(pages.map((page) => page.id))
  const map: ChildrenMap = new Map()
  for (const page of pages) {
    // 상위 페이지가 목록에 없으면(최근 100개 밖) 맨 위에 보여 줌 — api.ts TODO(페이지 트리 API) 참고
    const key = page.parentId && ids.has(page.parentId) ? page.parentId : ''
    const list = map.get(key) ?? []
    list.push(page)
    map.set(key, list)
  }
  return map
}

type TreeProps = {
  childrenMap: ChildrenMap
  parentId: string // '' = 맨 위
  depth: number
  selectedId: string | null
  expanded: Set<string>
  onSelect: (id: string) => void
  onToggle: (id: string) => void
  onAddChild: (parentId: string) => void
  onTrash: (id: string) => void
}

export function PageTree(props: TreeProps) {
  const pages = props.childrenMap.get(props.parentId) ?? []
  return (
    <ul className="tree">
      {pages.map((page) => (
        <PageRow key={page.id} page={page} {...props} />
      ))}
    </ul>
  )
}

function PageRow({ page, ...props }: TreeProps & { page: PageListItem }) {
  const { childrenMap, depth, selectedId, expanded, onSelect, onToggle, onAddChild, onTrash } = props
  const isOpen = expanded.has(page.id)
  // 열린 메뉴의 기준 위치(⋯ 버튼의 화면 좌표). null이면 닫힘
  const [menuAnchor, setMenuAnchor] = useState<DOMRect | null>(null)
  const menuOpen = menuAnchor !== null
  const hasChildren = (childrenMap.get(page.id)?.length ?? 0) > 0

  // 줄 안의 버튼을 눌러도 줄 클릭(페이지 열기)이 같이 일어나지 않게
  const stop = (action: () => void) => (event: MouseEvent) => {
    event.stopPropagation()
    action()
  }

  return (
    <li>
      <div
        className={page.id === selectedId ? 'tree-row active' : 'tree-row'}
        style={{ paddingLeft: 8 + depth * 12 }}
        onClick={() => onSelect(page.id)}
      >
        <span className="tree-icon">
          <span className="tree-emoji">{page.icon ?? <PageIcon />}</span>
          <button
            className={isOpen ? 'tree-toggle open' : 'tree-toggle'}
            title={isOpen ? '접기' : '펼치기'}
            onClick={stop(() => onToggle(page.id))}
          >
            <ChevronIcon />
          </button>
        </span>
        <span className="tree-label">{page.title || '제목 없음'}</span>
        <span className={menuOpen ? 'tree-actions menu-open' : 'tree-actions'}>
          <button
            title="삭제 등"
            onClick={(event) => {
              event.stopPropagation()
              setMenuAnchor(menuOpen ? null : event.currentTarget.getBoundingClientRect())
            }}
          >
            <MoreIcon />
          </button>
          <button title="안에 하위 페이지 추가" onClick={stop(() => onAddChild(page.id))}>
            <PlusIcon />
          </button>
          {menuOpen && (
            <RowMenu anchor={menuAnchor} onClose={() => setMenuAnchor(null)}>
              <button
                className="row-menu-item danger"
                onClick={stop(() => {
                  setMenuAnchor(null)
                  onTrash(page.id)
                })}
              >
                <TrashIcon />
                삭제
              </button>
            </RowMenu>
          )}
        </span>
      </div>

      {/* 펼침/접힘: 높이를 0 ↔ 내용 높이로 부드럽게 (grid 0fr ↔ 1fr)
          접을 때도 줄어드는 모습이 보이도록 하위 줄은 접혀 있어도 그려 둠 (안 보이게만) */}
      <div className={isOpen ? 'tree-children open' : 'tree-children'} inert={!isOpen}>
        <div className="tree-children-inner">
          {(hasChildren ? (
              <PageTree {...props} parentId={page.id} depth={depth + 1} />
            ) : (
              <div className="tree-empty" style={{ paddingLeft: 8 + (depth + 1) * 12 + 22 }}>
                하위 페이지 없음
              </div>
            ))}
        </div>
      </div>
    </li>
  )
}

// 줄 옆에 뜨는 작은 메뉴. 메뉴 밖을 누르거나 Esc를 누르면 닫힘
function RowMenu({ anchor, onClose, children }: { anchor: DOMRect; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onDown = (event: globalThis.MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    // 스크롤·창 크기 변경 시 버튼 위치가 바뀌므로 그냥 닫음 (Notion도 같음)
    const onMove = () => onClose()
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', onMove)
    document.addEventListener('scroll', onMove, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onMove)
      document.removeEventListener('scroll', onMove, true)
    }
  }, [onClose])
  // body에 직접 그림(portal): 사이드바·접힘 영역의 overflow에 잘리지 않게. 버튼 바로 아래, 왼쪽 끝은 버튼 왼쪽에 맞춤
  return createPortal(
    <div
      ref={ref}
      className="row-menu"
      style={{ top: anchor.bottom + 4, left: Math.max(8, anchor.left) }}
      onClick={(event) => event.stopPropagation()}
    >
      {children}
    </div>,
    document.body,
  )
}

// ----- 아이콘 (Notion 사이드바와 같은 크기·선 굵기) -----
export function PageIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.2">
      <path d="M4 1.75h5.2L12.25 4.8v9.45H4z" strokeLinejoin="round" />
      <path d="M9 1.75V5h3.25M6 8h4.25M6 10.5h4.25" strokeLinecap="round" />
    </svg>
  )
}

export function ChevronIcon() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor">
      <path d="M6 3.5l5 4.5-5 4.5z" />
    </svg>
  )
}

export function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
      <path d="M8 3v10M3 8h10" />
    </svg>
  )
}

function MoreIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor">
      <circle cx="3.5" cy="8" r="1.25" />
      <circle cx="8" cy="8" r="1.25" />
      <circle cx="12.5" cy="8" r="1.25" />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round">
      <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M6.75 7v4M9.25 7v4" />
    </svg>
  )
}

// 새 페이지 (Notion 사이드바 맨 위 연필 모양)
export function ComposeIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 3.5H5.5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V11" />
      <path d="M14.2 3.3a1.4 1.4 0 0 1 2 2L10 11.5l-2.6.6.6-2.6z" />
    </svg>
  )
}
