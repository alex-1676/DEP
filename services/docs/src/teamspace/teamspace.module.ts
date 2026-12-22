import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Teamspace } from './teamspace.entity.js';
import { TeamspaceRepository } from './teamspace.repository.js';

/**
 * 팀스페이스 담당 모듈.
 * 지금은 page가 "팀스페이스가 있는지" 확인할 때 TeamspaceRepository를 씀 → exports로 공개
 */
@Module({
  imports: [TypeOrmModule.forFeature([Teamspace])],
  // TODO(팀스페이스 목록): 지금은 page가 쓰는 repository만 있음.
  //   팀스페이스 목록 기능 추가 후 → TeamspaceController·TeamspaceService 추가,
  //   page에 공개하는 것도 repository 대신 service(예: teamspaceService.exists())로 변경
  providers: [TeamspaceRepository],
  exports: [TeamspaceRepository],
})
export class TeamspaceModule {}
