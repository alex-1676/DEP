import { useEffect, useRef } from 'react'
import type { DefaultReactSuggestionItem, SuggestionMenuProps } from '@blocknote/react'

// "/" 메뉴: Notion 모양으로 직접 그림
// BlockNote 기본 메뉴(Mantine)는 글자가 작고(12px) 항목마다 설명 줄이 있어 Notion과 달라서 바꿈.
// Notion 치수: 폭 324px, 항목 높이 28px, 글자 14px, 아이콘 20px, 모서리 10px

// 오른쪽에 보여 줄 마크다운 단축 입력 (Notion처럼 "#", "-" 같은 기호)
const HINTS: Record<string, string> = {
  heading: '#',
  heading_2: '##',
  heading_3: '###',
  heading_4: '####',
  heading_5: '#####',
  heading_6: '######',
  quote: '>',
  bullet_list: '-',
  numbered_list: '1.',
  check_list: '[]',
  code_block: '```',
  divider: '---',
}

export function SlashMenu({ items, selectedIndex, onItemClick }: SuggestionMenuProps<DefaultReactSuggestionItem>) {
  const listRef = useRef<HTMLDivElement>(null)

  // 방향키로 고른 항목이 안 보이면 그 위치로 스크롤
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selectedIndex])

  if (items.length === 0) {
    return (
      <div className="dep-menu" role="listbox">
        <div className="dep-menu-empty">결과 없음</div>
      </div>
    )
  }

  return (
    <div className="dep-menu" role="listbox" ref={listRef}>
      {items.map((item, index) => {
        const showGroup = item.group && item.group !== items[index - 1]?.group
        const key = (item as { key?: string }).key ?? item.title
        return (
          <div key={key}>
            {showGroup && <div className="dep-menu-group">{item.group}</div>}
            <div
              className="dep-menu-item"
              role="option"
              aria-selected={index === selectedIndex}
              // mousedown 기본 동작을 막아야 편집기 커서가 안 사라짐
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onItemClick?.(item)}
            >
              <span className="dep-menu-icon">{item.icon}</span>
              <span className="dep-menu-title">{item.title}</span>
              {HINTS[key] && <span className="dep-menu-hint">{HINTS[key]}</span>}
            </div>
          </div>
        )
      })}
    </div>
  )
}
