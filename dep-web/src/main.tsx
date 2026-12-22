import { createRoot } from 'react-dom/client'
import { AuthProvider } from 'react-oidc-context'
import '@blocknote/mantine/style.css'
import './index.css'
import App from './App.tsx'
import { userManager, type LoginState } from './auth'
import { RequireLogin } from './RequireLogin'

// Keycloak에서 돌아온 직후(/auth/callback?code=...): 토큰으로 바꾼 뒤 주소창에서 code를 지우고 로그인 전 주소로
function onSigninCallback(user: { state?: unknown } | void) {
  const returnTo = (user?.state as LoginState | undefined)?.returnTo ?? '/'
  window.history.replaceState(null, '', returnTo)
}

// StrictMode는 일부러 뺐다.
// StrictMode는 개발 중에 컴포넌트를 두 번 만들었다 지우는데,
// 그러면 동시편집 연결(WebSocket)이 열렸다 바로 닫히는 일이 생겨 헷갈린다.
createRoot(document.getElementById('root')!).render(
  <AuthProvider userManager={userManager} onSigninCallback={onSigninCallback}>
    <RequireLogin>
      <App />
    </RequireLogin>
  </AuthProvider>,
)
