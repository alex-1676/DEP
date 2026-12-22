import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthUser } from './token-verifier.js';

// Guard가 검사를 통과시킨 요청 (request.user에 로그인 사용자가 들어 있음)
export type AuthRequest = Request & { user?: AuthUser };

// @Public(): 로그인 없이 열어 둘 API에만 붙임 (예: k8s 상태 확인 /health)
//   기본은 전부 로그인 필요 → 새 API에 깜빡 안 붙여도 막혀 있음
export const IS_PUBLIC = 'auth:public';
export const Public = () => SetMetadata(IS_PUBLIC, true);

// @CurrentUser() user: AuthUser → Guard가 넣어 둔 로그인 사용자
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  const request = ctx.switchToHttp().getRequest<AuthRequest>();
  // @Public() API에서 쓰면 user가 없음 = 코드 실수 → 500으로 바로 드러나게
  if (!request.user) throw new Error('@CurrentUser()는 로그인이 필요한 API에서만 쓸 수 있습니다.');
  return request.user;
});