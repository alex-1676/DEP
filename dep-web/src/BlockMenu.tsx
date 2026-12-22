import { useState, type ReactNode } from 'react'
import { SideMenuExtension } from '@blocknote/core/extensions'
import {
  useBlockNoteEditor,
  useComponentsContext,
  useExtensionState,
  usePortalElement,
} from '@blocknote/react'
import { depSchema } from './blocks/schema'

// 블록 왼쪽 ⋮⋮ 손잡이를 눌렀을 때 나오는 메뉴 (Notion 모양)
//   [작업을 검색하세요]
//   텍스트            ← 지금 블록 종류
//   전환 ▸            ← 다른 블록 종류로 바꾸기
//   색 ▸              ← 글자색·배경색
//   ─────
//   복제
//   삭제
// BlockNote의 메뉴 틀(Mantine Menu)은 그대로 쓰고 내용과 크기만 Notion처럼 바꿈.

type DepEditor = typeof depSchema.BlockNoteEditor
type DepBlock = typeof depSchema.Block

// 블록 종류 (전환 메뉴와 메뉴 머리글에 씀)
const BLOCK_TYPES: { label: string; icon: string; type: string; props?: Record<string, unknown> }[] = [
  { label: '텍스트', icon: 'T', type: 'paragraph' },
  { label: '제목 1', icon: 'H1', type: 'heading', props: { level: 1 } },
  { label: '제목 2', icon: 'H2', type: 'heading', props: { level: 2 } },
  { label: '제목 3', icon: 'H3', type: 'heading', props: { level: 3 } },
  { label: '글머리 기호 목록', icon: '•', type: 'bulletListItem' },
  { label: '번호 매기기 목록', icon: '1.', type: 'numberedListItem' },
  { label: '할 일 목록', icon: '☑', type: 'checkListItem' },
  { label: '토글 목록', icon: '▸', type: 'toggleListItem' },
  { label: '인용', icon: '❝', type: 'quote' },
  { label: '콜아웃', icon: '💡', type: 'callout', props: { icon: '💡', backgroundColor: 'gray' } },
  { label: '코드', icon: '</>', type: 'codeBlock' },
]

const COLORS: { name: string; label: string }[] = [
  { name: 'default', label: '기본' },
  { name: 'gray', label: '회색' },
  { name: 'brown', label: '갈색' },
  { name: 'orange', label: '주황색' },
  { name: 'yellow', label: '노란색' },
  { name: 'green', label: '초록색' },
  { name: 'blue', label: '파란색' },
  { name: 'purple', label: '보라색' },
  { name: 'pink', label: '분홍색' },
  { name: 'red', label: '빨간색' },
]

function typeLabel(block: DepBlock): string {
  if (block.type === 'heading') return `제목 ${(block.props as { level: number }).level}`
  return BLOCK_TYPES.find((t) => t.type === block.type)?.label ?? block.type
}

function hasProp(block: DepBlock, prop: string) {
  return prop in (block.props as object)
}

// 메뉴 한 줄: [아이콘] 글자 ........ [오른쪽]
function Row({ icon, children, right }: { icon?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <span className="dep-row">
      <span className="dep-row-icon">{icon}</span>
      <span className="dep-row-label">{children}</span>
      {right && <span className="dep-row-right">{right}</span>}
    </span>
  )
}

// 색 견본: 글자색은 "A", 배경색은 칠한 네모
function Swatch({ name, kind }: { name: string; kind: 'text' | 'background' }) {
  return kind === 'text' ? (
    <span className="dep-swatch" data-text-color={name}>
      A
    </span>
  ) : (
    <span className="dep-swatch dep-swatch-bg" data-background-color={name} />
  )
}

export function BlockMenu() {
  const Components = useComponentsContext()!
  const editor = useBlockNoteEditor() as unknown as DepEditor
  const portal = usePortalElement()
  const block = useExtensionState(SideMenuExtension, { selector: (state) => state?.block }) as DepBlock | undefined
  const [query, setQuery] = useState('')

  if (!block) return null
  const Menu = Components.Generic.Menu

  // 손잡이를 누른 블록 (여러 블록을 선택한 상태면 선택한 블록 전부)
  const targets = (): DepBlock[] => {
    const selected = editor.getSelection()?.blocks as DepBlock[] | undefined
    return selected?.some((b) => b.id === block.id) ? selected : [block]
  }

  const turnInto = (type: string, props?: Record<string, unknown>) => {
    for (const b of targets()) editor.updateBlock(b, { type, props } as never)
  }
  const setColor = (kind: 'text' | 'background', color: string) => {
    for (const b of targets()) {
      const key = kind === 'text' ? 'textColor' : 'backgroundColor'
      if (hasProp(b, key)) editor.updateBlock(b, { props: { [key]: color } } as never)
    }
  }
  const duplicate = () => {
    const list = targets()
    const copy = (b: DepBlock): unknown => ({ type: b.type, props: b.props, content: b.content, children: b.children.map(copy) })
    editor.insertBlocks(list.map(copy) as never, list[list.length - 1], 'after')
  }
  const remove = () => editor.removeBlocks(targets())

  // 검색어가 있으면 하위 메뉴를 펼친 평평한 목록으로 (Notion처럼)
  const q = query.trim()
  const actions = [
    ...BLOCK_TYPES.map((t) => ({ key: `turn-${t.label}`, label: `${t.label}(으)로 전환`, icon: t.icon, run: () => turnInto(t.type, t.props) })),
    ...(hasProp(block, 'textColor')
      ? COLORS.map((c) => ({ key: `text-${c.name}`, label: `${c.label} 글자`, icon: <Swatch name={c.name} kind="text" />, run: () => setColor('text', c.name) }))
      : []),
    ...(hasProp(block, 'backgroundColor')
      ? COLORS.map((c) => ({ key: `bg-${c.name}`, label: `${c.label} 배경`, icon: <Swatch name={c.name} kind="background" />, run: () => setColor('background', c.name) }))
      : []),
    { key: 'duplicate', label: '복제', icon: '⧉', run: duplicate },
    { key: 'delete', label: '삭제', icon: '🗑', run: remove },
  ]

  return (
    <Menu.Dropdown className="bn-menu-dropdown bn-drag-handle-menu dep-block-menu">
      <div className="dep-menu-search">
        <input
          autoFocus
          placeholder="작업을 검색하세요"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => event.stopPropagation()} // 글자 입력이 메뉴 단축키로 먹히지 않게
        />
      </div>

      {q ? (
        <>
          {actions
            .filter((a) => a.label.includes(q))
            .map((a) => (
              <Menu.Item key={a.key} className="bn-menu-item dep-menu-row" onClick={a.run}>
                <Row icon={a.icon}>{a.label}</Row>
              </Menu.Item>
            ))}
          {!actions.some((a) => a.label.includes(q)) && <div className="dep-menu-empty">결과 없음</div>}
        </>
      ) : (
        <>
          <Menu.Label className="dep-menu-label">{typeLabel(block)}</Menu.Label>

          {/* 전환 ▸ */}
          <Menu.Root sub position="right" portalElement={portal}>
            <Menu.Trigger sub>
              <Menu.Item className="bn-menu-item dep-menu-row" subTrigger>
                <Row icon="⇄">전환</Row>
              </Menu.Item>
            </Menu.Trigger>
            <Menu.Dropdown sub className="bn-menu-dropdown dep-block-menu">
              {BLOCK_TYPES.map((t) => {
                const current =
                  t.type === block.type &&
                  (t.type !== 'heading' || (block.props as { level: number }).level === t.props?.level)
                return (
                  <Menu.Item key={t.label} className="bn-menu-item dep-menu-row" onClick={() => turnInto(t.type, t.props)}>
                    <Row icon={<span className="dep-type-icon">{t.icon}</span>} right={current ? '✓' : undefined}>
                      {t.label}
                    </Row>
                  </Menu.Item>
                )
              })}
            </Menu.Dropdown>
          </Menu.Root>

          {/* 색 ▸ */}
          {(hasProp(block, 'textColor') || hasProp(block, 'backgroundColor')) && (
            <Menu.Root sub position="right" portalElement={portal}>
              <Menu.Trigger sub>
                <Menu.Item className="bn-menu-item dep-menu-row" subTrigger>
                  <Row icon="🎨">색</Row>
                </Menu.Item>
              </Menu.Trigger>
              <Menu.Dropdown sub className="bn-menu-dropdown dep-block-menu dep-color-menu">
                {hasProp(block, 'textColor') && (
                  <>
                    <Menu.Label className="dep-menu-label">텍스트 색</Menu.Label>
                    {COLORS.map((c) => (
                      <Menu.Item key={c.name} className="bn-menu-item dep-menu-row" onClick={() => setColor('text', c.name)}>
                        <Row
                          icon={<Swatch name={c.name} kind="text" />}
                          right={(block.props as { textColor?: string }).textColor === c.name ? '✓' : undefined}
                        >
                          {c.label} 텍스트
                        </Row>
                      </Menu.Item>
                    ))}
                  </>
                )}
                {hasProp(block, 'backgroundColor') && (
                  <>
                    <Menu.Label className="dep-menu-label">배경 색</Menu.Label>
                    {COLORS.map((c) => (
                      <Menu.Item key={c.name} className="bn-menu-item dep-menu-row" onClick={() => setColor('background', c.name)}>
                        <Row
                          icon={<Swatch name={c.name} kind="background" />}
                          right={(block.props as { backgroundColor?: string }).backgroundColor === c.name ? '✓' : undefined}
                        >
                          {c.label} 배경
                        </Row>
                      </Menu.Item>
                    ))}
                  </>
                )}
              </Menu.Dropdown>
            </Menu.Root>
          )}

          <Menu.Divider className="dep-menu-divider" />

          <Menu.Item className="bn-menu-item dep-menu-row" onClick={duplicate}>
            <Row icon="⧉">복제</Row>
          </Menu.Item>
          <Menu.Item className="bn-menu-item dep-menu-row dep-danger" onClick={remove}>
            <Row icon="🗑">삭제</Row>
          </Menu.Item>
        </>
      )}
    </Menu.Dropdown>
  )
}
