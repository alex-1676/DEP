// Nest docs 서버 API 호출 (Vite가 /api/... 를 Nest 3000번의 /... 로 넘겨 줌)

import { getAccessToken, refreshToken, setAuthUnavailable, userManager } from './auth'

// 모든 API 호출에 로그인 토큰을 붙임 (Authorization: Bearer ...)
//   401 TOKEN_EXPIRED → 새 토큰을 한 번만 받아 다시 요청 (Keycloak 장애로 못 받으면 그대로 실패)
//   401 그 밖(토큰 없음·위조) → 로그인 정보를 지움 → RequireLogin이 Keycloak 로그인으로 보냄
//   503 AUTH_UNAVAILABLE → 로그인 서버 장애 안내만 (로그인으로 보내지 않음)
async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const send = async () => {
    const headers = new Headers(init.headers)
    const token = await getAccessToken()
    if (token) headers.set('Authorization', `Bearer ${token}`)
    return fetch(input, { ...init, headers })
  }

  let response = await send()
  if (response.status === 401) {
    if ((await errorCode(response)) !== 'TOKEN_EXPIRED') await userManager.removeUser()
    else if ((await refreshToken()) === 'ok') response = await send()
  }
  if (response.status === 503 && (await errorCode(response)) === 'AUTH_UNAVAILABLE') setAuthUnavailable(true)
  else if (response.ok) setAuthUnavailable(false)
  return response
}

// 오류 응답 {"code": "...", "message": "..."}의 code (본문은 부른 쪽도 읽을 수 있게 복사본에서)
async function errorCode(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.clone().json()
    return typeof body === 'object' && body !== null && 'code' in body && typeof body.code === 'string' ? body.code : null
  } catch {
    return null
  }
}

export type PageListItem = {
  id: string
  parentId: string | null // 상위 페이지 id. 없으면 팀스페이스 맨 위
  title: string
  icon: string | null
  updatedAt: string
}

// TODO(팀스페이스 목록): 지금은 팀스페이스 목록 API가 없어 DB의 "전체" 팀스페이스 id·이름을 고정으로 씀.
//   팀스페이스 목록 기능 추가 후 → 사이드바 팀스페이스 구역을 목록으로 그리고, 고른 팀스페이스 id를 받아서 보냄
export const TEAMSPACE_ID = '1d931116-de65-445b-a256-7bc7473bd3b9'
export const TEAMSPACE_NAME = '전체'

// TODO(페이지 트리 API): 지금은 "최근 수정순 100개"를 받아 화면에서 parentId로 트리를 만듦
//   → 100개를 넘으면 일부 페이지가 안 보이고, 같은 상위 안의 순서도 수정순임.
//   트리 API(GET /pages/:id/children 등, 정렬 순서 포함) 추가 후 → 펼칠 때 그 페이지의 하위만 받아 오게 변경
export async function fetchPages(): Promise<PageListItem[]> {
  const response = await authFetch('/api/pages?limit=100')
  if (!response.ok) throw new Error(`목록을 못 불러왔습니다 (${response.status})`)
  return response.json()
}

// 새 페이지 만들기 → 만들어진 페이지 id
// parentId가 있으면 그 페이지의 하위 페이지, 없으면 팀스페이스 맨 위
export async function createPage(title: string, parentId: string | null): Promise<string> {
  const response = await authFetch('/api/pages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(parentId ? { title, markdown: '', parentId } : { title, markdown: '', teamspaceId: TEAMSPACE_ID }),
  })
  if (!response.ok) throw new Error(`페이지를 못 만들었습니다 (${response.status})`)
  const page: { id: string } = await response.json()
  return page.id
}

// 페이지를 휴지통으로 (하위 페이지 포함). 보고 있던 다른 사람들은 서버가 "삭제됨" 알림으로 내보냄
export async function trashPage(id: string): Promise<void> {
  const response = await authFetch(`/api/pages/${id}`, { method: 'DELETE' })
  if (!response.ok) throw new Error(`페이지를 삭제하지 못했습니다 (${response.status})`)
}
