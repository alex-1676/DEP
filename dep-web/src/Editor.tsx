import { useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from 'react-oidc-context'
import { HocuspocusProvider } from '@hocuspocus/provider'
import { CollaborationExtension } from '@blocknote/core/yjs'
import { ko } from '@blocknote/core/locales'
import { filterSuggestionItems, insertOrUpdateBlockForSlashMenu } from '@blocknote/core/extensions'
import {
  FormattingToolbarController,
  getDefaultReactSlashMenuItems,
  SideMenu,
  SideMenuController,
  SuggestionMenuController,
  useCreateBlockNote,
  type DefaultReactSuggestionItem,
} from '@blocknote/react'
import { BlockNoteView } from '@blocknote/mantine'
import * as Y from 'yjs'
import { DEP_THEME } from './theme'
import { displayName, getAccessToken } from './auth'
import { COLLAB, collabSocket, keepAuthenticated, messageType } from './collab'
import { depSchema } from './blocks/schema'
import { SlashMenu } from './SlashMenu'
import { BlockMenu } from './BlockMenu'
import { Toolbar } from './Toolbar'

type DepEditor = typeof depSchema.BlockNoteEditor

// "/" 메뉴 = 기본 항목 + 콜아웃
export function slashMenuItems(editor: DepEditor): DefaultReactSuggestionItem[] {
  const callout = {
    key: 'callout',
    title: '콜아웃',
    subtext: '눈에 띄는 상자에 글 쓰기',
    aliases: ['callout', 'cl', '콜아웃', '상자', '강조'],
    group: ko.slash_menu.quote.group, // 인용과 같은 묶음
    icon: <span style={{ fontSize: 18 }}>💡</span>,
    // 빈 줄을 콜아웃으로 바꿀 때 그 줄의 색 설정이 남지 않게 기본값을 직접 넣음
    onItemClick: () =>
      insertOrUpdateBlockForSlashMenu(editor, {
        type: 'callout',
        props: { icon: '💡', backgroundColor: 'gray', textColor: 'default' },
      }),
  } as unknown as DefaultReactSuggestionItem
  const items = getDefaultReactSlashMenuItems(editor)
  // 인용 바로 뒤에 넣기 (Notion 메뉴 순서와 비슷하게)
  const at = items.findIndex((item) => item.title === ko.slash_menu.quote.title)
  items.splice(at >= 0 ? at + 1 : items.length, 0, callout)
  return items
}

// 서버와 반드시 같아야 하는 칸 이름 (services/docs/src/body/body-converter.ts의 FRAGMENT)
const FRAGMENT = 'document-store'

// 내 표시 (커서 옆 이름·색). 이름은 Keycloak 로그인 이름, 색은 사용자 id(sub)로 정해서 어느 창에서든 같은 색
const COLORS = ['#e03131', '#2f9e44', '#1971c2', '#f08c00', '#9c36b5', '#0c8599']
type Me = { name: string; color: string }
function useMe(): Me {
  const { user } = useAuth()
  const name = displayName(user)
  const sub = user?.profile.sub ?? ''
  return useMemo(() => {
    let hash = 0
    for (const ch of sub) hash = (hash * 31 + ch.charCodeAt(0)) | 0
    return { name, color: COLORS[Math.abs(hash) % COLORS.length] }
  }, [name, sub])
}

// 페이지 하나의 편집기
// 화면에 뜨는 순간 Nest(/collab)에 WebSocket으로 접속하고, 사라지면 접속을 끊는다.
// (App에서 key={pageId}로 써서, 페이지를 바꾸면 이 컴포넌트가 새로 만들어진다)
//
// ⚠ 편집기(BlockNote)는 서버에서 문서를 "다 받은 뒤(synced)"에 만든다.
//   먼저 만들면 편집기가 빈 문서 뼈대(blockGroup·빈 줄)를 Yjs에 써 버리고,
//   서버 문서와 합쳐질 때 뼈대가 2개가 되어 y-prosemirror가 한쪽(= 기존 본문)을 지워 버린다.
//
// 서버 알림(stateless) {"type":"deleted"}: 누가 이 페이지를 휴지통으로 보냄
//   → 접속을 끊고(다시 접속하지 않게) onDeleted로 App에 알림 → App이 "삭제된 페이지" 화면을 보여 줌
export function Editor({ pageId, onDeleted }: { pageId: string; onDeleted: () => void }) {
  // Yjs 문서와 서버 접속은 이 컴포넌트가 살아 있는 동안 하나씩만 만든다
  const [{ doc, provider }] = useState(() => {
    const doc = new Y.Doc()
    const provider = new HocuspocusProvider({
      websocketProvider: collabSocket, // 앱 전체가 같이 쓰는 WebSocket (collab.ts)
      name: pageId,                    // 문서 이름 = 페이지 id
      document: doc,
      token: getAccessToken,
    })
    provider.attach() // 같이 쓰는 연결에 이 페이지 방을 붙임 (url로 만들 때는 자동이었음)
    return { doc, provider }
  })

  // 최신 onDeleted를 기억해 두는 값. 아래 useEffect의 의존성에 onDeleted를 넣으면
  // App이 다시 그려질 때마다 접속을 끊었다 다시 맺게 되므로, 값만 ref로 따라가게 함
  const onDeletedRef = useRef(onDeleted)
  useEffect(() => {
    onDeletedRef.current = onDeleted
  }, [onDeleted])

  // 접속 상태 표시용 + 서버 문서를 처음 다 받았는지
  const me = useMe()
  const [status, setStatus] = useState('연결 중...')
  const [synced, setSynced] = useState(provider.synced)
  useEffect(() => {
    const onStatus = ({ status }: { status: string }) =>
      setStatus(status === 'connected' ? '연결됨' : status === 'connecting' ? '연결 중...' : '연결 끊김')
    const onSynced = () => setSynced(true)
    const onStateless = ({ payload }: { payload: string }) => {
      if (messageType(payload) === COLLAB.deleted) {
        provider.destroy() // 이 페이지 방에서 나감 (그냥 두면 서버가 끊은 뒤 자동 재접속을 시도함). WebSocket은 다른 방이 계속 씀
        onDeletedRef.current()
      }
    }
    // 서버가 이 페이지 방 접속을 거부함. 없거나 휴지통에 있는 페이지면 삭제 화면으로
    //   (예: 사이드바가 아직 안 바뀐 사이에 방금 지워진 페이지를 누름)
    //   그 밖의 이유(로그인 후 권한 없음 등)는 아직 화면이 없음
    // TODO(로그인): 권한 없음 거부 이유가 생기면 → "접근 권한이 없는 페이지" 화면 추가
    const onRejected = ({ reason }: { reason: string }) => {
      if (reason === COLLAB.pageNotFound) {
        provider.destroy()
        onDeletedRef.current()
      }
    }
    provider.on('status', onStatus)
    provider.on('synced', onSynced)
    provider.on('stateless', onStateless)
    provider.on('authenticationFailed', onRejected)
    const stopAuth = keepAuthenticated(provider)
    return () => {
      stopAuth()
      provider.off('status', onStatus)
      provider.off('synced', onSynced)
      provider.off('stateless', onStateless)
      provider.off('authenticationFailed', onRejected)
      provider.destroy() // 화면에서 사라질 때 이 페이지 방에서 나감 → 마지막 사람이면 서버가 저장·합치기
      doc.destroy()
    }
  }, [provider, doc])

  return (
    <div>
      <div className="status">
        {synced ? status : '불러오는 중...'} · 나: <span style={{ color: me.color }}>{me.name}</span>
      </div>
      {synced && <CollabEditor doc={doc} provider={provider} me={me} />}
    </div>
  )
}

// 서버 문서를 다 받은 뒤에만 그려지는 BlockNote 편집기 + 동시편집 연결
function CollabEditor({ doc, provider, me }: { doc: Y.Doc; provider: HocuspocusProvider; me: Me }) {
  const editor = useCreateBlockNote({
    schema: depSchema, // 기본 블록 + 콜아웃 (서버와 같은 목록)
    dictionary: ko, // 메뉴·안내 문구 한국어
    extensions: [
      CollaborationExtension({
        fragment: doc.getXmlFragment(FRAGMENT),
        provider: { awareness: provider.awareness ?? undefined }, // 다른 사람 커서 표시용
        user: me,
      }),
    ],
  })

  return (
    // theme: Notion 색표 (컴퓨터 설정에 따라 밝은/어두운 화면)
    // 기본 메뉴 3개(/ 메뉴, ⋮⋮ 블록 메뉴, 서식 툴바)를 끄고 Notion 모양으로 직접 넣음
    <BlockNoteView editor={editor} theme={DEP_THEME} slashMenu={false} sideMenu={false} formattingToolbar={false}>
      {/* 기본 "/" 메뉴 대신 콜아웃이 들어간 메뉴 */}
      <SuggestionMenuController
        triggerCharacter="/"
        suggestionMenuComponent={SlashMenu}
        getItems={async (query) => filterSuggestionItems(slashMenuItems(editor), query)}
      />
      <SideMenuController sideMenu={(props) => <SideMenu {...props} dragHandleMenu={BlockMenu} />} />
      <FormattingToolbarController formattingToolbar={Toolbar} />
    </BlockNoteView>
  )
}
