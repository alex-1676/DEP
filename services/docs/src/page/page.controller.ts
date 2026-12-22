import { Body, Controller, DefaultValuePipe, Delete, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { CreatePageDto, InsertBodyDto, PageEditResult, PageListItem, ReplaceBodyDto, UpdateBodyDto, type PageDetail } from './page.dto.js';
import { PageService } from './page.service.js';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthUser } from '../auth/token-verifier.js';

@Controller('pages')
export class PageController {
  constructor(private readonly pageService: PageService) {}

  // GET /pages?limit=20
  @Get()
  recent(
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
  ): Promise<PageListItem[]> {
    return this.pageService.recent(Math.min(Math.max(limit, 1), 100)); // 1~100으로 제한
  }

  // POST /pages
  @Post()
  create(@Body() dto: CreatePageDto, @CurrentUser() user: AuthUser): Promise<PageListItem> {
    return this.pageService.create(dto, user.id);
  }

  // DELETE /pages/:id  페이지를 휴지통으로 (하위 페이지 포함)
  // ParseUUIDPipe: id가 uuid 모양이 아니면 DB까지 안 가고 400 (안 쓰면 Postgres 에러 → 500)
  // HttpCode(204): 성공 시 돌려줄 내용 없음
  @Delete(':id')
  @HttpCode(204)
  trash(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<void> {
    return this.pageService.trash(id, user.id);
  }

  // 페이지 하나 , 없거나 휴지통이면 404
  // 쓰는 곳: MCP , insight 색인 , 본문 수정 전 확인 (브라우저 편집기는 /collab WebSocket 사용)
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<PageDetail> {
    return this.pageService.findOne(id);
  }

  
  // ───── AI 본문 수정 (MCP용, 브라우저 편집기는 /collab WebSocket 사용) ─────
  // 성공: 수정 후 최신 페이지 + warnings / 실패: 422(요청이 내용과 안 맞음), 409(페이지 상태와 충돌), 404
  // HttpCode(200): POST 기본값은 201(새로 만듦)인데 이건 기존 페이지 수정이라 200

  // POST /pages/:id/body/update  찾아 바꾸기
  @Post(':id/body/update')
  @HttpCode(200)
  updateBody(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateBodyDto, @CurrentUser() user: AuthUser): Promise<PageEditResult> {
    return this.pageService.updateBody(id, dto, user.id);
  }

  // POST /pages/:id/body/insert  앞뒤 추가
  @Post(':id/body/insert')
  @HttpCode(200)
  insertBody(@Param('id', ParseUUIDPipe) id: string, @Body() dto: InsertBodyDto, @CurrentUser() user: AuthUser): Promise<PageEditResult> {
    return this.pageService.insertBody(id, dto, user.id);
  }

  // PUT /pages/:id/body  전체 교체 (baseHash = GET 응답의 hash)
  @Put(':id/body')
  replaceBody(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReplaceBodyDto, @CurrentUser() user: AuthUser): Promise<PageEditResult> {
    return this.pageService.replaceBody(id, dto, user.id);
  }
  
}