import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Hocuspocus, Document, LocalTransactionOrigin, shouldSkipStoreHooks } from '@hocuspocus/server';
import { BodyStore } from '../body/body-store.js';
import { RedisRelayExtension } from './collab.redis-relay.extension.js';
import { CollabAuthExtension } from './collab.auth.extension.js';
import { TokenVerifier } from '../auth/token-verifier.js';
import { AppUserService } from '../user/app-user.service.js';
import type { CollabContext } from './collab.auth.extension.js';
import { parseRoom, treeRoomName } from './collab.room.js';
import { TeamspaceRepository } from '../teamspace/teamspace.repository.js';
import { CollabRejectError, PAGE_DELETED_MESSAGE, PAGE_NOT_FOUND, TREE_CHANGED_MESSAGE } from './collab.messages.js';
import { PageVersionReason } from '../body/page-version.entity.js';
import * as Y from 'yjs';

// AI 수정을 살아 있는 문서에 반영할 때 붙이는 꼬리표: 이미 DB에 저장했으니 저장 훅·변경 모으기 건너뜀
// (브라우저 전송·Redis 중계는 그대로 일어남)
const AI_EDIT_ORIGIN: LocalTransactionOrigin = { source: 'local', skipStoreHooks: true };

/**
 * 동시편집 서버(Hocuspocus)를 만들고, 저장 시점마다 BodyStore를 부르는 곳.
 *   - 문서는 Hocuspocus가 프로세스 메모리에 들고 있음 (documentName = 페이지 id)
 *   - 소켓 관리·변경 중계·저장 시점 결정은 Hocuspocus가, "어디에 어떻게 저장할지"는 BodyStore가
 *   - pod 사이 중계(Redis)와 끊김 알림은 RedisRelayExtension이 담당 (REDIS_URL 있을 때만)
 * WebSocket 연결은 collab.websocket.ts가 3000번 포트 /collab으로 받아서 this.hocuspocus에 넘김
 */
@Injectable()
export class CollabService implements OnModuleDestroy {
  private readonly logger = new Logger(CollabService.name);

  // 조각이 몇 개 쌓이면 합치기를 할지 기억해 두는 값 (.env COLLAB_MERGE_AT, 기본 100)
  private readonly mergeAt: number;

  // 서버 종료 중인지 기억해 두는 값 (종료 때는 onModuleDestroy에서 한꺼번에 저장하므로 hook에서 또 저장하지 않게)
  private shuttingDown = false;

  // Hocuspocus 본체. collab.websocket.ts가 들어온 WebSocket 연결을 여기에 넘김
  readonly hocuspocus: Hocuspocus;

  // pod 사이 중계 확장을 기억해 두는 값 (Redis_URL 없으면 null), 삭제 알림을 Redis로만 보낼 때 씀
  private readonly redisRelay: RedisRelayExtension | null;

  constructor(
    config: ConfigService, // .env 값 읽기용 (생성자에서만 쓰므로 필드로 안 둠)
    private readonly bodyStore: BodyStore,
    private readonly teamspaceRepository: TeamspaceRepository,
    tokenVerifier: TokenVerifier,
    appUsers: AppUserService,
  ) {
    // .env 값은 항상 문자열("100")로 들어오므로 Number()로 숫자로 바꿈. 없으면 두 번째 인자(기본값)
    this.mergeAt = Number(config.get('COLLAB_MERGE_AT', 100));

    // REDIS_URL이 있을 때만 pod 사이 중계를 켬 (k8s: 넣어 둠 / 로컬: 비워 두면 꺼짐)
    const redisUrl = config.get<string>('REDIS_URL');
    this.redisRelay = redisUrl ? new RedisRelayExtension(redisUrl) : null;

    this.hocuspocus = new Hocuspocus({
      quiet: true, // Hocuspocus 자체 시작 화면 로그 끔 (로그는 Nest Logger로)
      debounce: Number(config.get('COLLAB_DEBOUNCE_MS', 2000)), // 타이핑을 멈추고 2초 뒤 저장
      maxDebounce: Number(config.get('COLLAB_MAX_DEBOUNCE_MS', 10000)), // 계속 타이핑해도 최대 10초마다는 저장
      // 확장 목록: 공식 Redis 확장(중계) + 우리 확장(끊김 알림). Redis를 안 쓰면 빈 목록
      extensions: [new CollabAuthExtension(tokenVerifier, appUsers), ...(this.redisRelay ? [this.redisRelay.redis, this.redisRelay] : [])],

      // TODO(로그인): 지금은 로그인이 없어 누구나 아무 페이지에 접속해 편집 가능.
      //   로그인+OpenFGA 추가 후 → onAuthenticate hook 추가: 토큰 확인 → 이 페이지 편집 권한 검사(없으면 거부, 읽기만 되면 readOnly)
      //   → 사용자 id를 context에 넣어 두고, 저장 시 page.updated_by에 사용

      /**
       * 메모리에 없는 페이지를 누가 처음 열 때.
       * DB(전체본 + 남은 조각)로 최신 문서를 조립해 돌려주면 Hocuspocus가 메모리에 올리고 접속자에게 보냄.
       * 본문 행이 없거나 휴지통 페이지면 에러 → Hocuspocus가 접속을 끊음
       */
      onLoadDocument: async ({ documentName }) => {
        const room = parseRoom(documentName);
        switch (room.kind) {
          case 'page': {
            const doc = await this.bodyStore.load(room.pageId);
            if (!doc) throw new CollabRejectError(PAGE_NOT_FOUND, `없거나 휴지통에 있는 페이지: ${room.pageId}`);
            return doc;
          }
          case 'tree': {
            const exists = await this.teamspaceRepository.existsBy({ id: room.teamspaceId });
            if (!exists) throw new Error(`없는 팀스페이스: ${room.teamspaceId}`);
            return;
          }
          default: {
            const unknown: never = room;
            throw new Error(`모르는 방: ${JSON.stringify(unknown)}`);
          }
        }
      },

      /**
       * 문서가 바뀔 때마다 (글자 하나 칠 때도).
       * 이 pod 사용자가 한 변경만 모아 둠. 다른 pod에서 Redis로 받은 변경은 그 pod가 저장하므로 건너뜀
       */
      onChange: async ({ documentName: pageId, update, transactionOrigin, context }) => {
        if (parseRoom(pageId).kind !== 'page') return;
        if (shouldSkipStoreHooks(transactionOrigin)) return;
        this.bodyStore.collectChange(pageId, update, (context as Partial<CollabContext> | undefined)?.user?.id ?? null);
      },

      /**
       * 편집 후 2~10초마다.
       * 모아 둔 변경을 조각 1개로 저장하고, 조각이 mergeAt(기본 100)개 이상 쌓였으면 합치기
       */
      onStoreDocument: async ({ documentName: pageId, document }) => {
        if (parseRoom(pageId).kind !== 'page') return;
        const count = await this.bodyStore.storeDiff(pageId, document);
        if (count !== null && count >= this.mergeAt) {
          await this.bodyStore.merge(pageId, document);
        }
      },

      /**
       * 마지막 사람이 나가서 메모리에서 문서를 내리기 직전 (항상 불림).
       * 남은 변경 저장 + 합치기 → page_body가 최신 전체본이 됨.
       * 여기서 에러가 나면 Hocuspocus가 문서를 내리지 않고 메모리에 둠 (데이터 유실 방지)
       */
      beforeUnloadDocument: async ({ documentName: pageId, document }) => {
        if (this.shuttingDown) return;
        if (parseRoom(pageId).kind !== 'page') return;
        await this.bodyStore.storeDiff(pageId);
        await this.bodyStore.merge(pageId, document);
      },
    });
  }

  /**
   * [삭제3] 휴지통으로 간 페이지들을 보고 있는 사람들을 동시편집에서 내보냄
   * 호출: PageService.trash() - DB에서 휴지통 처리가 끝난 직후
   * 반환: 없음
   * 페이지마다:
   *    - 이 pod 메모리에 열려 있으면 -> 접속자 전원에게 "삭제됨" 알림 + 이 pod에서 그 페이지와의 연결을 끊음
   *        (WebSocket 선은 남고 그 페이지 변경만 더 이상 주고받지 않음. 선은 알림을 받은 브라우저가 닫음)
   *        (알림은 Redis 확장이 다른 pod에도 전달해 줌)
   *    - 이 pod 메모리에 없으면 -> 다른 pod에서 보고 있을 수 있으니 Redis로만 알림 (Redis 안 쓰면 할 일 없음)
   * 다른 pod의 브라우저는 알림을 받고 스스로 접속을 끊음(프론트). 다시 접속해도 불러오기에서 거부됨
   */
  async closePages (pageIds: string[]): Promise<void> {
    for (const pageId of pageIds) {
        const document = this.hocuspocus.documents.get(pageId);
        if (document) {
            document.broadcastStateless(PAGE_DELETED_MESSAGE); // 끊기 전에 보내야 브라우저가 받음
            this.hocuspocus.closeConnections(pageId);
        } else {
            await this.redisRelay?.publishStateless(pageId, PAGE_DELETED_MESSAGE);
        }
    }
  }

  /**
   * [목록2] 기능: 이 팀스페이스 사이드바를 보고 있는 모든 사람에게 "목록 바뀜" 신호를 보냄 
   * 호출: PageService.create() , trash() -DB 저장이 긑난 직후
   * 이 pod 메모리에 목록 방이 있으면 -> broadcastStateless: 이 pod접속자에게 보냄 + Redis 확장이 다른 pod에도 자동 전달
   * - 없으면 -> 이 pod엔 보는 사람이 없음. 다른 pod에서 보고 있을 수 있으니 Redis로만 보냄
   */
  async notifyTree(teamspaceId: string): Promise<void> {
    const roomName = treeRoomName(teamspaceId);
    const document = this.hocuspocus.documents.get(roomName);
    if(document) {
        document.broadcastStateless(TREE_CHANGED_MESSAGE);
    } else {
        await this.redisRelay?.publishStateless(roomName, TREE_CHANGED_MESSAGE);
    }
  } 

  /**
   * [읽기] 페이지 문서를 잠깐 열어 read로 읽고 닫음
   * 호출 : PageService.findOne()
   *  - 이 pod메모리에 열려 있으면 -> 그 문서를 그대로 읽음 ( 편집 중인 최신, 아직 db에 안들어 간 글자 포함)
   *  - 없으면 -> onLoadDocument로 db에서 불러옴, 다른 pod가 열고 있으면 Redis확장이 그 pod의 최신 상태를 받을 때까지 최대 1초 기다림
   */
  async readPage<T>(pageId: string, read: (doc: Document) => T): Promise<T | null> {
    let connection: Awaited<ReturnType<Hocuspocus['openDirectConnection']>>;
    try {
      connection = await this.hocuspocus.openDirectConnection(pageId);
    } catch (e) {
       if (e instanceof CollabRejectError) return null;
       throw e;
    }

    try {
      return read(connection.document!);
    } finally {
      await connection.disconnect();
    }
  }

  async editPage<T> (
    pageId: string,
    reason: PageVersionReason,
    userId: string | null,
    change: (doc: Y.Doc) => T,
  ): Promise<{ result: T; changed: boolean } | null> {
    let connection: Awaited<ReturnType<Hocuspocus['openDirectConnection']>>;
    try {
      connection = await this.hocuspocus.openDirectConnection(pageId);
    } catch (e) {
      if (e instanceof CollabRejectError) return null;
      throw e;
    }

    try {
      const live = connection.document!;
      const out = await this.bodyStore.edit(pageId, live, reason, userId, change);
      if (!out) return null;
      if(out.changed) {
        // 살아 있는 문서에 없고 사본에만 있는 것 = AI 수정 (+ 다른 pod가 DB에 저장한 따라잡기분)
        const missing = Y.encodeStateAsUpdate(out.doc, Y.encodeStateVector(live));
        Y.applyUpdate(live , missing, AI_EDIT_ORIGIN);
        if (out.diffCount >= this.mergeAt) {
          await this.bodyStore.merge(pageId, live).catch((e) => this.logger.error(`AI 수정 후 합치기 실패: ${pageId}`, e as Error));
        }
      }
      return { result: out.result, changed: out.changed };
    } finally {
      await connection.disconnect();
    }
  }

  /**
   * 서버가 꺼질 때 (배포 재시작, k8s pod 종료 등). Nest가 DB 연결을 닫기 전에 불러 줌.
   * 메모리에 열려 있는 모든 문서를 저장·합치고 나서 접속을 끊고, 확장 정리(Redis 연결 닫기)
   * → 정상 종료라면 2~10초 분량도 잃지 않음
   */
  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;
    for (const [pageId, document] of this.hocuspocus.documents) {
      if (parseRoom(pageId).kind !== 'page') continue;
      try {
        await this.bodyStore.storeDiff(pageId);
        await this.bodyStore.merge(pageId, document);
      } catch (e) {
        this.logger.error(`종료 중 저장 실패: ${pageId}`, e as Error);
      }
    }
    this.hocuspocus.closeConnections();
    // 확장들의 정리 hook 실행 (Redis 확장은 여기서 Redis 연결을 닫음)
    await this.hocuspocus.hooks('onDestroy', { instance: this.hocuspocus });
  }
}
