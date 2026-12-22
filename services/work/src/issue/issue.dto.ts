import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { IssueStatus } from './issue.entity.js';

export class CreateIssueDto {
  @IsString()
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsUUID()
  assigneeId?: string;

  // TODO(로그인): 지금 요청 본문으로 받음 / 추후 토큰의 사용자 id
  @IsOptional()
  @IsUUID()
  createdBy?: string;
}

export class UpdateIssueDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(IssueStatus)
  status?: IssueStatus;

  @IsOptional()
  @IsUUID()
  assigneeId?: string;
}
