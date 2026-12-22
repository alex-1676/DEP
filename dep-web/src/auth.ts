import { ErrorResponse, InMemoryWebStorage, UserManager, WebStorageStateStore, type User } from 'oidc-client-ts'

// Keycloak 로그인 (OIDC Authorization Code + PKCE, dep-web = public client)
//   토큰은 브라우저 메모리에만 둔다 (localStorage·sessionStorage에 두지 않음 → 새로고침하면 Keycloak에 다시 다녀옴)
//   주소는 infra/keycloak/realm/dep.yaml의 dep-web client 설정과 같아야 함
const AUTHORITY = import.meta.env.VITE_OIDC_AUTHORITY ?? 'http://localhost:8180/realms/dep'

export const userManager = new UserManager({
  authority: AUTHORITY,
  client_id: 'dep-web',
  redirect_uri: `${location.origin}/auth/callback`,
  post_logout_redirect_uri: location.origin,
  response_type: 'code',
  scope: 'openid profile email',
  userStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }),
  // 라이브러리 자동 갱신은 끄고 아래 renew()로 직접 함:
  //   refresh token은 한 번 쓰면 바뀌므로(rotation) 자동 갱신과 API·WebSocket의 갱신이 동시에 쓰면 하나가 거절됨
  //   → 갱신은 refreshToken() 한 곳으로만, 동시에 불려도 Keycloak에는 한 번만 요청
  automaticSilentRenew: false,
  monitorSession: false, // Keycloak iframe으로 세션 감시 안 함 (서드파티 쿠키 차단에 걸림)
})

// 로그인 뒤 돌아갈 주소 (로그인 전에 보던 곳)
export type LoginState = { returnTo: string }

// ----- 로그인 서버 장애 상태 (화면 위 안내 띄우기용) -----
let authUnavailable = false
const listeners = new Set<() => void>()
export function setAuthUnavailable(value: boolean) {
  if (authUnavailable === value) return
  authUnavailable = value
  listeners.forEach((listener) => listener())
}
export const authUnavailableStore = {
  subscribe: (listener: () => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  get: () => authUnavailable,
}

// ----- 새 토큰 받기 -----
// ok: 받음 / login: Keycloak이 거절(퇴사·비활성화·로그인 세션 끝남) → 로그인 정보를 지움 → RequireLogin이 로그인으로 보냄
// unavailable: Keycloak에 연결 안 됨 → 로그인으로 보내지 않음 (보내도 로그인 화면이 안 열림), 나중에 재시도
export type RefreshResult = 'ok' | 'login' | 'unavailable'

let refreshing: Promise<RefreshResult> | null = null

export function refreshToken(): Promise<RefreshResult> {
  refreshing ??= (async (): Promise<RefreshResult> => {
    try {
      await userManager.signinSilent() // refresh token이 있으면 Keycloak /token에 refresh_token으로 요청
      setAuthUnavailable(false)
      return 'ok'
    } catch (e) {
      if (e instanceof ErrorResponse) {
        await userManager.removeUser()
        return 'login'
      }
      setAuthUnavailable(true)
      return 'unavailable'
    } finally {
      refreshing = null
    }
  })()
  return refreshing
}

// 재시도 간격: 2초 → 4초 → 8초 … 최대 60초, 각 간격의 50~100% 사이 무작위
//   (80명이 같은 순간에 몰려 재시도하지 않게)
export function retryDelay(attempt: number): number {
  const max = Math.min(60_000, 2_000 * 2 ** attempt)
  return max / 2 + Math.random() * (max / 2)
}

// 만료 60초 전(expiring)·만료(expired) 때 새 토큰 받기. Keycloak 장애면 간격을 늘려 가며 재시도
let renewAttempt = 0
let renewTimer: number | undefined
async function renew() {
  window.clearTimeout(renewTimer)
  const result = await refreshToken()
  if (result === 'unavailable') {
    renewTimer = window.setTimeout(renew, retryDelay(renewAttempt++))
    return
  }
  renewAttempt = 0
}
userManager.events.addAccessTokenExpiring(renew)
userManager.events.addAccessTokenExpired(renew)

// API·WebSocket에 붙일 access token
//   만료됐으면 먼저 새로 받아 봄 (잠자기에서 깨어난 직후 등). 못 받으면 만료된 토큰을 그대로 줌
//   → 서버가 TOKEN_EXPIRED로 거절 → 부른 쪽이 재시도 규칙대로 처리. 로그인 전이면 빈 문자열
export async function getAccessToken(): Promise<string> {
  let user = await userManager.getUser()
  if (user?.expired) {
    await refreshToken()
    user = await userManager.getUser()
  }
  return user?.access_token ?? ''
}

// 화면에 보일 이름 (Keycloak의 이름 → 없으면 아이디)
export function displayName(user: User | null | undefined): string {
  const profile = user?.profile
  return profile?.name ?? profile?.preferred_username ?? '알 수 없음'
}
