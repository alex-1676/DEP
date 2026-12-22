import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// 개발 서버 설정
// 브라우저는 http://localhost:5173 하나만 보고, Vite가 뒤에서 나눠 보낸다 (CORS 문제 없음)
//   /api    → Nest docs (3000) : 페이지 목록·만들기 (Nest에는 /api 접두사가 없어서 떼고 보냄)
//   /collab → Nest docs (3000) : 동시편집 WebSocket
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': { target: 'http://127.0.0.1:3000', rewrite: (path) => path.replace(/^\/api/, '') },
      '/collab': { target: 'ws://127.0.0.1:3000', ws: true },
    },
  },
})
