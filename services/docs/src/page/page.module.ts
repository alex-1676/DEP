import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Page } from './page.entity.js';
import { PageController } from './page.controller.js';
import { PageService } from './page.service.js';
import { PageRepository } from './page.repository.js';
import { BodyModule } from '../body/body.module.js';
import { TeamspaceModule } from '../teamspace/teamspace.module.js';
import { CollabModule } from '../collab/collab.module.js';
import { UserModule } from '../user/user.module.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Page]),
    BodyModule, // 본문 변환(BodyConverter)·저장(BodyStore)은 body 모듈 것을 가져다 씀
    TeamspaceModule, // 팀스페이스 존재 확인(TeamspaceRepository)은 teamspace 모듈 것을 가져다 씀
    CollabModule, //삭제 시 CollabService.closePages() 사용
    UserModule,
  ],
  controllers: [PageController],
  providers: [PageService, PageRepository],
})
export class PageModule {}
