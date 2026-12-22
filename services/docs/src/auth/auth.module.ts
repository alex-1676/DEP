import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './auth.guard.js';
import { TokenVerifier } from './token-verifier.js';
import { UserModule } from '../user/user.module.js';

// 로그인(토큰 검사)
//   APP_GUARD: AuthGuard를 앱 전체 HTTP API에 적용 (컨트롤러마다 @UseGuards를 안 붙여도 됨)
//   exports TokenVerifier: 동시편집(CollabModule)의 WebSocket 접속 검사에서 같은 검사 함수를 쓰게
@Module({
  imports: [UserModule],
  providers: [TokenVerifier, { provide: APP_GUARD, useClass: AuthGuard }],
  exports: [TokenVerifier],
})
export class AuthModule {}