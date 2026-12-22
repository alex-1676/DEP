import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { IssueService } from './issue.service.js';
import { CreateIssueDto, UpdateIssueDto } from './issue.dto.js';

// TODO(로그인): 지금 토큰 검사 없음 / 추후 docs와 같은 Keycloak 토큰 Guard
@Controller('issues')
export class IssueController {
  constructor(private readonly service: IssueService) {}

  @Post()
  create(@Body() dto: CreateIssueDto) {
    return this.service.create(dto);
  }

  @Get()
  list() {
    return this.service.list();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.get(id);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateIssueDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}
