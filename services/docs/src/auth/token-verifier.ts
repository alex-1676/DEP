import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload } from 'jose';

// 로그인한 사용자 (Keycloak access token에서 꺼낸 값)
export type AuthUser = {
  id: string; //               Keycloak 사용자 id (토큰의 sub). DB의 created_by 등에 저장할 값
  username: string; //         로그인 아이디 (preferred_username)
  name: string | null; //      표시 이름 (name)
  email: string | null;
};

export type VerifiedToken = {
  user: AuthUser;
  expiresAt: number; // 만료 시각 (밀리초, Date.now() 와 같은 단위)
};

// 토큰 검사 실패 이유. HTTP(Guard)와 WebSocket(onAuthenticate)이 각자 응답 모양으로 바꿔 씀
export type TokenErrorCode = 'TOKEN_EXPIRED' | 'TOKEN_INVALID' | 'AUTH_UNAVAILABLE';

export class TokenError extends Error {
  constructor(
    readonly code: TokenErrorCode,
    message: string,
  ) {
    super(message);
  }
}

// 토큰 자체가 잘못된 경우의 jose 오류들 (이 밖의 오류 = 공개키를 못 받음 = Keycloak 문제)
const INVALID_TOKEN_ERRORS = [
  errors.JWTClaimValidationFailed, //   iss·aud 등이 다름
  errors.JWSSignatureVerificationFailed, // 서명이 안 맞음 (위조)
  errors.JWSInvalid, //                 JWT 모양이 아님
  errors.JWTInvalid, //                 내용(payload)이 JSON이 아님 등
  errors.JOSEAlgNotAllowed, //          허용하지 않은 서명 방식
  errors.JOSENotSupported,
  errors.JWKSNoMatchingKey, //          토큰의 kid에 맞는 공개키가 Keycloak에 없음
];

// Keycloak이 발급한 access token 검사 (HTTP·WebSocket 공용)
//   공개키(JWKS)는 처음 한 번 받아서 캐시함. 요청마다 Keycloak을 부르지 않음
//   Keycloak이 키를 바꾸면(kid가 새것) 그때 한 번 다시 받음
@Injectable()
export class TokenVerifier {
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;
  private readonly issuer: string;
  private readonly audience: string;

  constructor(config: ConfigService) {
    this.issuer = config.getOrThrow<string>('OIDC_ISSUER');
    this.audience = config.getOrThrow<string>('OIDC_AUDIENCE');
    this.jwks = createRemoteJWKSet(new URL(config.getOrThrow<string>('OIDC_JWKS_URL')));
  }

  async verify(token: string): Promise<VerifiedToken> {
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, this.jwks, {
        issuer: this.issuer, //     토큰의 iss가 정확히 같아야 함
        audience: this.audience, // 토큰의 aud 안에 notion이 있어야 함
        algorithms: ['RS256'], //   Keycloak 기본 서명 방식만 허용 (alg 바꿔치기 공격 막기)
        requiredClaims: ['exp', 'sub'], // 만료 시각·사용자 id가 없는 토큰은 거부 (exp가 없으면 영원히 유효해짐)
      }));
    } catch (e) {
      throw toTokenError(e);
    }
    return { user: toAuthUser(payload), expiresAt: expiresAtMs(payload)};
  }
}

function toTokenError(e: unknown): TokenError {
  if (e instanceof errors.JWTExpired) return new TokenError('TOKEN_EXPIRED', '로그인이 만료되었습니다.');
  if (INVALID_TOKEN_ERRORS.some((type) => e instanceof type)) return new TokenError('TOKEN_INVALID', '올바른 로그인 정보가 아닙니다.');
  return new TokenError('AUTH_UNAVAILABLE', '로그인 서버에 연결할 수 없습니다. 잠시 후 다시 시도하세요.');
}

function toAuthUser(payload: JWTPayload): AuthUser {
  const username = payload.preferred_username;
  if (!payload.sub || typeof username !== 'string') throw new TokenError('TOKEN_INVALID', '올바른 로그인 정보가 아닙니다.');
  return {
    id: payload.sub,
    username,
    name: typeof payload.name === 'string' ? payload.name : null,
    email: typeof payload.email === 'string' ? payload.email : null,
  };
}


function expiresAtMs(payload: JWTPayload): number {
  if (typeof payload.exp !== 'number') throw new TokenError('TOKEN_INVALID', '올바른 로그인 정보가 아닙니다.');
  return payload.exp * 1000;
}