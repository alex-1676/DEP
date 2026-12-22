import { useEffect, useRef } from 'react'
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import * as Y from 'yjs'
import { getAccessToken, refreshToken, retryDelay, setAuthUnavailable, userManager } from './auth'

// 동시편집 서버(Nest /collab)와의 WebSocket 연결. 앱 전체에서 하나만 씀
//   목록 방(tree:팀스페이스id)과 열어 둔 페이지 방이 이 연결 하나를 같이 탐 (방마다 연결을 따로 열지 않게)
//   ws://localhost:5173/collab → Vite가 Nest(3000)로 넘겨 줌
export const collabSocket = new HocuspocusProviderWebsocket({
  url: `${location.origin.replace(/^http/, 'ws')}/collab`,
})

// 서버와 약속한 알림·거부 이름 모음 (services/docs/src/collab/collab.messages.ts와 같아야 함)
//   알림(stateless): 서버가 방에 보내는 {"type": ...}
//   거부 이유(reason): 서버가 방 접속을 거부할 때 같이 보내는 값 (provider의 authenticationFailed로 옴)
export const COLLAB = {
  deleted: 'deleted', //          페이지 방: 이 페이지가 휴지통으로 감
  treeChanged: 'tree-changed', // 목록 방: 사이드바 목록이 바뀜
  realtime: 'realtime', //        Redis 끊김/복구 (지금 화면에서는 안 씀)
  pageNotFound: 'page-not-found', // 거부 이유: 없거나 휴지통에 있는 페이지
  // 로그인 관련 거부·끊김 이유 (services/docs/src/collab/collab.messages.ts의 AUTH_REJECT와 같아야 함)
  tokenMissing: 'token-missing',
  tokenExpired: 'token-expired',
  tokenInvalid: 'token-invalid',
  authUnavailable: 'auth-unavailable',
} as const

// 방 연결이 로그인 문제로 거부되거나 끊겼을 때 다시 들어가게 함. 반환값 = 정리 함수
//   token-expired    → 새 토큰을 받아 바로 다시 접속 (두 번째부터는 간격을 늘려 가며)
//   auth-unavailable → 로그인 서버 장애: 로그인으로 보내지 않고 간격을 늘려 가며 다시 접속
//   token-missing·token-invalid → 로그인 정보를 지움 → RequireLogin이 Keycloak 로그인으로 보냄
//   거부(authenticationFailed): 방에 들어갈 때 / 끊김(close): 접속 중 새 토큰 검사에 실패했거나 갱신이 안 와서 서버가 끊음
export function keepAuthenticated(provider: HocuspocusProvider): () => void {
  let attempt = 0
  let timer: number | undefined

  const handle = (reason: string) => {
    if (reason === COLLAB.tokenMissing || reason === COLLAB.tokenInvalid) {
      void userManager.removeUser()
      return
    }
    if (reason !== COLLAB.tokenExpired && reason !== COLLAB.authUnavailable) return
    if (reason === COLLAB.authUnavailable) setAuthUnavailable(true)
    const delay = reason === COLLAB.tokenExpired && attempt === 0 ? 0 : retryDelay(attempt)
    attempt++
    window.clearTimeout(timer)
    timer = window.setTimeout(async () => {
      if (reason === COLLAB.tokenExpired && (await refreshToken()) === 'login') return
      provider.detach() // 같은 WebSocket 위에서 이 방만 나갔다가
      provider.attach() // 다시 들어감 → 최신 토큰으로 onAuthenticate부터 다시
    }, delay)
  }

  const onRejected = ({ reason }: { reason: string }) => handle(reason)
  const onClose = ({ event }: { event: { reason: string } }) => handle(event.reason)
  const onAuthenticated = () => {
    attempt = 0
    setAuthUnavailable(false)
  }
  provider.on('authenticationFailed', onRejected)
  provider.on('close', onClose)
  provider.on('authenticated', onAuthenticated)
  return () => {
    window.clearTimeout(timer)
    provider.off('authenticationFailed', onRejected)
    provider.off('close', onClose)
    provider.off('authenticated', onAuthenticated)
  }
}

// 서버가 보낸 알림 문자열에서 type만 꺼냄. 약속하지 않은 모양이면 null
export function messageType(payload: string): string | null {
  try {
    const type = JSON.parse(payload)?.type
    return typeof type === 'string' ? type : null
  } catch {
    return null
  }
}

// 서버와 약속한 목록 방 이름 (services/docs/src/collab/collab.room.ts의 treeRoomName과 같아야 함)
function treeRoomName(teamspaceId: string): string {
  return `tree:${teamspaceId}`
}

// 사이드바 목록이 바뀌었을 때 onChanged를 부름
//   - 서버가 목록 방에 {"type":"tree-changed"}를 보낼 때 (누가 페이지를 만들거나 휴지통으로 보냄)
//   - 끊겼다가 다시 접속했을 때 (끊긴 동안 온 신호는 못 받았으므로 한 번 다시 받게)
export function useTreeChanged(teamspaceId: string, onChanged: () => void) {
  // 최신 onChanged만 따라가는 값 (의존성에 넣으면 App이 다시 그려질 때마다 방에 다시 접속하게 됨)
  const onChangedRef = useRef(onChanged)
  useEffect(() => {
    onChangedRef.current = onChanged
  }, [onChanged])

  useEffect(() => {
    const doc = new Y.Doc()
    const provider = new HocuspocusProvider({
      websocketProvider: collabSocket,
      name: treeRoomName(teamspaceId),
      document: doc,
      token: getAccessToken,
    })
    let firstSync = true
    const onSynced = () => {
      // 처음 접속은 App이 이미 목록을 받았으니 건너뜀. 그 뒤의 sync = 재접속
      if (firstSync) {
        firstSync = false
        return
      }
      onChangedRef.current()
    }
    const onStateless = ({ payload }: { payload: string }) => {
      if (messageType(payload) === COLLAB.treeChanged) onChangedRef.current()
    }
    provider.on('synced', onSynced)
    provider.on('stateless', onStateless)
    const stopAuth = keepAuthenticated(provider)
    provider.attach()
    return () => {
      stopAuth()
      provider.destroy()
      doc.destroy()
    }
  }, [teamspaceId])
}
