import { Module } from '@nestjs/common';
import { BodyModule } from '../body/body.module.js';
import { TeamspaceModule } from '../teamspace/teamspace.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { UserModule } from '../user/user.module.js';
import { CollabService } from './collab.service.js';
import { CollabWebSocket } from './collab.websocket.js';

/**
 * 동시편집 모듈.
 * CollabService(Hocuspocus 본체 + 저장 hook)를 만들고, 저장은 body 모듈의 BodyStore를 가져다 씀
 */
@Module({
  imports: [BodyModule, TeamspaceModule, AuthModule, UserModule], // BodyStore를 주입받기 위해 (body 모듈이 exports로 공개함)
  providers: [CollabService, CollabWebSocket],
  // 다른 모듈에 공개: GET /pages/:id·MCP 본문 수정(page 모듈)이 "편집 중이면 메모리 문서"를 읽고 쓸 때 씀
  exports: [CollabService],
})
export class CollabModule {}