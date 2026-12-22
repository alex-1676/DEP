import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Issue } from './issue.entity.js';
import { IssueService } from './issue.service.js';
import { IssueController } from './issue.controller.js';

@Module({
  imports: [TypeOrmModule.forFeature([Issue])],
  controllers: [IssueController],
  providers: [IssueService],
})
export class IssueModule {}
