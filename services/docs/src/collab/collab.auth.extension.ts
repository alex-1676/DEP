import { Logger } from '@nestjs/common';
import type { Connection, connectedPayload, Extension, onAuthenticatePayload, onTokenSyncPayload } from '@hocuspocus/server';
import { TokenError, TokenVerifier, type AuthUser, type VerifiedToken } from '../auth/token-verifier.js';
import { AUTH_REJECT, CollabRejectError } from './collab.messages.js';
import { AppUserService } from '../user/app-user.service.js';

// 방 연결마다 Hocuspocus가 들고 다니는 값 (onAuthenticate가 넣음, 다른 hook에서 context로 꺼냄)
export type CollabContext = {
  user: AuthUser; //          이 연결의 사용자 (저장 시 updated_by 등에 씀)
  tokenExpiresAt: number; //  접속할 때 받은 토큰의 만료 시각 (밀리초)
};

const REQUEST_BEFORE_MS = 60_000; // 토큰 만료 60초 전에 브라우저에 새 토큰을 요청
const GRACE_MS = 10_000; //         만료 후 10초까지 새 토큰이 안 오면 그 방 연결을 끊음

// 동시편집 로그인 검사
//   접속할 때 토큰 검사 → 연결 중에는 만료 직전마다 새 토큰을 받아 다시 검사 (연결은 안 끊음)
//   새 토큰이 안 오거나(퇴사·비활성화로 갱신 실패) 검사에 실패하면 그 방 연결만 끊음
export class CollabAuthExtension implements Extension {
  private readonly logger = new Logger(CollabAuthExtension.name);

  // 방 연결마다 걸어 둔 타이머 (새 토큰 요청 → 끊기). 연결이 닫히면 지움
  private readonly timers = new Map<Connection, { timer: NodeJS.Timeout; expiresAt: number }>();

  constructor(
    private readonly verifier: TokenVerifier,
    private readonly appUsers: AppUserService,
  ) {}

  // 방에 들어올 때 (처음 접속·재접속). 실패하면 브라우저에 거부 이유를 보내고 방에 안 들여보냄
  async onAuthenticate({ token }: onAuthenticatePayload): Promise<CollabContext> {
    const verified = await this.check(token);
    await this.appUsers.remember(verified.user);
    return { user: verified.user, tokenExpiresAt: verified.expiresAt };
  }

  // 방 접속이 끝난 직후: 만료에 맞춰 타이머를 걸고, 연결이 닫히면 타이머 정리
  async connected({ connection, context }: connectedPayload<CollabContext>): Promise<void> {
    connection.onClose(() => this.clearTimer(connection));
    this.schedule(connection, context.tokenExpiresAt);
  }

  // 서버가 requestToken()으로 요청해서 브라우저가 새 토큰을 보냈을 때
  //   여기서 에러를 던지면 Hocuspocus가 그 방 연결을 끊음 (거부 이유 = 에러의 reason)
  async onTokenSync({ token, connection, context }: onTokenSyncPayload<CollabContext>): Promise<void> {
    const verified = await this.check(token);
    if (verified.user.id !== context.user.id) {
      throw new CollabRejectError(AUTH_REJECT.TOKEN_INVALID, `접속 중 다른 사용자 토큰: ${context.user.id} → ${verified.user.id}`);
    }
    if (verified.expiresAt <= (this.timers.get(connection)?.expiresAt ?? 0)) return;
    this.schedule(connection, verified.expiresAt);
  }

  // 토큰 검사. 실패 이유를 브라우저와 약속한 거부 이유로 바꿈
  private async check(token: string): Promise<VerifiedToken> {
    if (!token) throw new CollabRejectError(AUTH_REJECT.TOKEN_MISSING, '토큰 없이 접속');
    try {
      return await this.verifier.verify(token);
    } catch (e) {
      if (e instanceof TokenError) throw new CollabRejectError(AUTH_REJECT[e.code], e.message);
      throw e;
    }
  }

  // 만료 60초 전: 새 토큰 요청 → 만료 + 10초: 그때까지 onTokenSync가 타이머를 새로 걸지 않았으면 끊음
  private schedule(connection: Connection, expiresAt: number): void {
    this.clearTimer(connection);
    const requestAt = expiresAt - REQUEST_BEFORE_MS;
    this.timers.set(connection, {
      expiresAt,
      timer: setTimeout(() => {
        connection.requestToken();
        this.timers.set(connection, {
          expiresAt,
          timer: setTimeout(() => {
            this.logger.log(`토큰 갱신이 없어 연결 종료: ${connection.document.name}`);
            connection.close({ code: 4401, reason: AUTH_REJECT.TOKEN_EXPIRED });
          }, Math.max(0, expiresAt + GRACE_MS - Date.now())),
        });
      }, Math.max(0, requestAt - Date.now())),
    });
  }

  private clearTimer(connection: Connection): void {
    clearTimeout(this.timers.get(connection)?.timer);
    this.timers.delete(connection);
  }
}