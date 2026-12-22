import { TokenErrorCode } from "../auth/token-verifier.js";

// 프론트와 약속한 "페이지 삭제됨" 알림 모양. 브라우저가 이걸 받으면 접속을 끊고 "삭제된 페이지" 화면을 보여 줌
export const PAGE_DELETED_MESSAGE = JSON.stringify({ type: 'deleted' });

// 프론트와 약속한 "사이드바 목록 바뀜" 알림 모양. 목록 방에 접속한 브라우저가 이걸 받으면 GET /pages로 목록을 다시 받아 옴
//   바뀐 내용(제목 등)은 싣지 않음: 로그인 후 사람마다 볼 수 있는 페이지가 달라서, 각자 자기 권한으로 다시 받게
export const TREE_CHANGED_MESSAGE = JSON.stringify({ type: 'tree-changed' });

// 프론트와 약속한 상태 메세지 모양: {"type":"realtime" , "connected":false}
export function realtimeMessage(connected: boolean): string {
  return JSON.stringify({ type: 'realtime', connected });
}

export const PAGE_NOT_FOUND = 'page-not-found';


// 프론트와 약속한 로그인 관련 거부 이유 (방 접속 때, 또는 접속 중 새 토큰 검사에 실패해 끊을 때)
//   키는 TokenError의 code와 같게 → collab.auth.extension에서 AUTH_REJECT[e.code]로 바로 꺼냄
export const AUTH_REJECT = {
  TOKEN_MISSING: 'token-missing',
  TOKEN_EXPIRED: 'token-expired',
  TOKEN_INVALID: 'token-invalid',
  AUTH_UNAVAILABLE: 'auth-unavailable',
} as const satisfies Record<TokenErrorCode | 'TOKEN_MISSING', string>;

export class CollabRejectError extends Error {
  constructor(
    readonly reason: string,
    message: string,
  ) {
    super(message);
  }
}
