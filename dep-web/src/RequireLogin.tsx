import { useEffect, type ReactNode } from 'react'
import { hasAuthParams, useAuth } from 'react-oidc-context'
import type { LoginState } from './auth'

// 로그인한 사람에게만 children(App)을 보여 줌
//   로그인 안 됨 → Keycloak 로그인 화면으로 보냄 (Keycloak 세션이 살아 있으면 비밀번호 없이 바로 돌아옴)
//   Keycloak에서 돌아오는 중(주소에 code) → AuthProvider가 토큰으로 바꿀 때까지 기다림
export function RequireLogin({ children }: { children: ReactNode }) {
  const auth = useAuth()
  const needLogin = !auth.isLoading && !auth.isAuthenticated && !auth.activeNavigator && !auth.error && !hasAuthParams()

  useEffect(() => {
    if (!needLogin) return
    const state: LoginState = { returnTo: location.pathname + location.search }
    auth.signinRedirect({ state })
  }, [needLogin, auth])

  if (auth.error) {
    return (
      <div className="login-screen">
        <p>로그인하지 못했습니다: {auth.error.message}</p>
        <button onClick={() => auth.signinRedirect({ state: { returnTo: '/' } satisfies LoginState })}>다시 로그인</button>
      </div>
    )
  }
  if (!auth.isAuthenticated) return <div className="login-screen">로그인 확인 중...</div>
  return children
}
