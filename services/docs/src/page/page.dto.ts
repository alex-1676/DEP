import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, 
  IsOptional, IsString, IsUUID, Length, MaxLength, MinLength, 
  ValidateIf, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import type { InsertPosition } from '../body/body-editor.js';
import type { UserSummary } from '../user/app-user.service.js';

// ───────── 요청 ─────────

// POST /pages  페이지 만들기
export class CreatePageDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string; // 없으면 "제목 없음"

  @IsOptional()
  @IsString()
  @MaxLength(20)
  icon?: string; // 이모지

  @IsOptional()
  @IsUUID()
  parentId?: string; // 상위 페이지. 없으면 공간의 맨 위

  @IsOptional()
  @IsUUID()
  teamspaceId?: string; //  팀스페이스 맨 위에 만들 때, parentId가 있으면 무시 

  @IsOptional()
  @IsString()
  markdown?: string; // 처음 본문 (DEP 마크다운). 없으면 빈 페이지
}

// PATCH /pages/:id/title  제목 바꾸기
export class RenamePageDto {
  @IsString()
  @MaxLength(200)
  title!: string;
}

// 찾아 바꾸기 한 항목
export class TextUpdateDto {
  @IsString()
  @MinLength(1)
  oldText!: string; // 바꿀 원래 글자 (GET 마크다운 기준, 정확히 일치)

  @IsString()
  newText!: string; // 새 글자 (지우려면 빈 문자열)

  @IsOptional()
  @IsBoolean()
  replaceAll?: boolean; // true면 일치하는 곳 전부. 없으면 한 곳만 (여러 곳이면 실패)
}

// POST /pages/:id/body/update  본문 일부 찾아 바꾸기 (여러 항목을 한 번에, 한 트랜잭션)
export class UpdateBodyDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => TextUpdateDto)
  updates!: TextUpdateDto[];

  @IsOptional()
  @IsBoolean()
  allowDeletingPages?: boolean; // 하위 페이지 블록이 지워지는 수정 허용. 없으면 false
}

// POST /pages/:id/body/insert  본문 맨 앞·맨 뒤, 또는 anchor 글자가 있는 블록의 앞·뒤에 추가
export class InsertBodyDto {
  @IsString()
  @MinLength(1)
  markdown!: string;

  @IsIn(['start', 'end', 'before', 'after'])
  position!: InsertPosition;

  @ValidateIf((o: InsertBodyDto) => o.position === 'before' || o.position === 'after')
  @IsString()
  @MinLength(1)
  anchor?: string; // before/after일 때만 필수
}

// PUT /pages/:id/body  본문 전체 교체
// GET 때 받은 hash와 지금 본문의 hash가 같을 때만 교체 (다르면 409 + 최신 본문: Claude가 못 본 편집을 덮어쓰지 않게)
export class ReplaceBodyDto {
  @IsString()
  markdown!: string; // 새 본문 전체 (빈 문자열이면 본문 비우기)

  @IsString()
  @Length(64, 64)
  baseHash!: string; // GET /pages/:id 응답의 hash (sha256, 16진수 64자)

  @IsOptional()
  @IsBoolean()
  allowDeletingPages?: boolean; // 하위 페이지 블록이 지워지는 교체 허용. 없으면 false
}

// ───────── 응답 ─────────

// 목록 한 줄
export type PageListItem = {
  id: string;
  parentId: string | null;
  title: string;
  icon: string | null;
  updatedAt: Date;
};

// 페이지 하나 (제목 + 본문 마크다운). GET /pages/:id
// 쓰는 곳: MCP(Claude가 읽기), 본문 수정 전 확인, insight 색인(본문 가져오기)
export type PageDetail = {
  id: string;
  teamspaceId: string | null; // null이면 개인 페이지
  parentId: string | null;
  title: string;
  icon: string | null;
  markdown: string; // DEP 마크다운. 편집 중이면 메모리 문서 기준(아직 DB에 안 들어간 글자 포함)
  version: number; // 읽은 시점의 DB version
  createdBy: UserSummary | null; // TODO(로그인): 지금은 항상 null / 추후 사용자 id
  updatedBy: UserSummary | null; // TODO(로그인): 지금은 항상 null / 추후 마지막 편집자 id
  createdAt: Date;
  updatedAt: Date;
  hash: string; // markdown의 sha256. PUT 본문 교체 때 baseHash로 그대로 보냄
};


// 본문 수정 응답: 수정 후 최신 페이지 + 못 찾은 항목 안내
export type PageEditResult = PageDetail & { warnings: string[] };

