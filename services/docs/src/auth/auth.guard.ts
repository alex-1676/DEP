import { Injectable, ServiceUnavailableException, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC, type AuthRequest } from './auth.decorators.js';
import { TokenError, TokenVerifier } from './token-verifier.js';
import { AppUserService } from '../user/app-user.service.js';

// 모든 HTTP API 앞에서 로그인 토큰 검사 (app 전체에 등록: auth.module.ts의 APP_GUARD)
//   @Public()이 붙은 API만 건너뜀
//   통과하면 request.user = 로그인 사용자 → 컨트롤러에서 @CurrentUser()로 꺼냄
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly verifier: TokenVerifier,
    private readonly reflector: Reflector,
    private readonly appUsers: AppUserService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // 메서드에 붙은 @Public()을 먼저 보고, 없으면 컨트롤러 클래스에 붙은 것을 봄
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthRequest>();
    const token = bearerToken(request);
    if (!token) throw new UnauthorizedException({ code: 'TOKEN_MISSING', message: '로그인이 필요합니다.' });

    try {
      request.user = (await this.verifier.verify(token)).user;
      await this.appUsers.remember(request.user);
      return true;
    } catch (e) {
      if (!(e instanceof TokenError)) throw e;
      // Keycloak 장애는 401이 아니라 503 (401이면 화면이 전원을 로그인 화면으로 보냄)
      if (e.code === 'AUTH_UNAVAILABLE') throw new ServiceUnavailableException({ code: e.code, message: e.message });
      throw new UnauthorizedException({ code: e.code, message: e.message });
    }
  }
}

// "Authorization: Bearer eyJ..." → "eyJ..." (없거나 다른 방식이면 null)
function bearerToken(request: AuthRequest): string | null {
  const [scheme, token] = (request.headers.authorization ?? '').split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}