import {
  isTransactionOrigin,
  Extension,
  Hocuspocus,
  onAwarenessUpdatePayload,
  onConfigurePayload,
  connectedPayload,
  afterUnloadDocumentPayload,
  beforeBroadcastStatelessPayload,
} from '@hocuspocus/server';
import { Logger } from '@nestjs/common';

import { Redis } from '@hocuspocus/extension-redis';
import { realtimeMessage } from './collab.messages.js';

const PEER_RECENT_MS = 60_000;

export class RedisRelayExtension implements Extension {
  private readonly logger = new Logger(RedisRelayExtension.name);

  // 공식 Redis 확장 (pod 사이 변경 , 커서 중계). collab.service가 extension에 같이 넣음
  readonly redis: SafeRedis;

  //Hocuspocus 본체 (collab.service가 만든 그 하나)를 가리키는 값
  private instance!: Hocuspocus;

  //Redis가 연결돼 있는지 기억해 두는 값
  private realtimeConnected = true;

  //페이지별로 "다른 pod에서 소식이 마지막으로 온 시각"을 모아두는 곳.
  private readonly lastPeerSeen = new Map<string, number>();

  //Redis가 끊긴 동안 "끊김" 메세지를 보낸 페이지들을 모아두는 곳.
  private readonly cutOffPages = new Set<string>();

  constructor(redisUrl: string) {
    const url = new URL(redisUrl);

    this.redis = new SafeRedis({
      host: url.hostname,
      port: Number(url.port || 6379),
      options: {
        username: url.username || undefined,
        password: url.password ? decodeURIComponent(url.password) : undefined,
        db: Number(url.pathname.slice(1) || 0),
      },
      lockTimeout: 0,
    });

    this.redis.sub.on('close', () => this.setRealtimeConnected(false)); // 끊김 ->
    this.redis.sub.on('ready', () => this.setRealtimeConnected(true)); // 다시 붙음
  }

  /**
   * collab.service가 `new Hocuspocus...` 할 때 한번
   * Hocuspocus가 instance: 자기 자신을 넘겨줌-> hocuspocus는 생성될때 extension안에 객체들중 onConfigure 메서드가 있으면 실행
   */
  async onConfigure({ instance }: onConfigurePayload): Promise<void> {
    this.instance = instance;
  }

  async onAwarenessUpdate({
    documentName: pageId,
    transactionOrigin,
  }: onAwarenessUpdatePayload): Promise<void> {
    if (isFromOtherPod(transactionOrigin))
      this.lastPeerSeen.set(pageId, Date.now());
  }

  /**
   * Redis가 끝기거나 다시 붙을 대
   * - 끊김: 메모리에 열린 페이지 중 최근 PEER_RECENT_MS 안에 다른 pod소식이 있었던 페이지만 접속자에게 "끊김"
   * - 다시 붙음 : "끊김" 을 보냈던 페이지에만 "복구"
   */
  private setRealtimeConnected(connected: boolean): void {
    if (this.realtimeConnected === connected) return; // 같은 상태면 무시
    this.realtimeConnected = connected;

    if (!connected) {
      this.logger.warn('Redis 연결 끊김: 다른 pod의 편집이 잠시 안 보임');
      const now = Date.now();
      for (const [pageId, document] of this.instance.documents) {
        const seen = this.lastPeerSeen.get(pageId) ?? 0;
        if (now - seen < PEER_RECENT_MS) {
          this.cutOffPages.add(pageId);
          document.broadcastStateless(realtimeMessage(false));
        }
      }
    } else {
      this.logger.log('Redis 다시 연결됨: pod 간 실시간 중계 재개');
      for (const pageId of this.cutOffPages) {
        this.instance.documents
          .get(pageId)
          ?.broadcastStateless(realtimeMessage(true));
      }
      this.cutOffPages.clear();
    }
  }

  //누가 접속을 마쳤을 때
  //Redis가 끊긴 동안 "끊김" 을 보낸 페이지에 들어온 사람에게도 "끊김"을 보냄
  async connected({
    documentName: pageId,
    connection,
  }: connectedPayload): Promise<void> {
    if (this.cutOffPages.has(pageId))
      connection.sendStateless(realtimeMessage(false));
  }

  /**
   * 페이지를 메모리에서 내린 뒤 (마지막 사람이 나감).
   * 이 페이지에 대해 기억해 둔 값도 지움 → Map이 계속 커지지 않게
   */
  async afterUnloadDocument({
    documentName: pageId,
  }: afterUnloadDocumentPayload): Promise<void> {
    this.lastPeerSeen.delete(pageId);
    this.cutOffPages.delete(pageId);
  }

  /**
   * [삭제 4] 기능: 다른 pod에서 이 페이지를 보고 있는 사람들에게 "삭제됨" 알림을 Redis로만 보냄
   *   (실제 발행은 SafeRedis.publishStateless. CollabService가 Redis 내부(redis 객체)를 몰라도 되게 여기서 감쌈)
   * 언제: CollabService.closePages()에서, 지운 페이지가 이 pod 메모리에 없을 때 (자동 호출 아님)
   * 반환: 알림을 받은 pod 수 (Redis 실패면 0). 지금은 쓰는 곳 없음
   */
  publishStateless(pageId: string, payload: string): Promise<number> {
    return this.redis.publishStateless(pageId, payload);
  }
}

// 이 변경 정보가 다른 pod에서 Redis로 중계돼 온 것인지
export function isFromOtherPod(origin: unknown): boolean {
  return isTransactionOrigin(origin) && origin.source === 'redis';
}

/**
 * 공식 Redis 확장을 상속해서 2가지를 보강한 것.
 *   ① 전체 알림(broadcastStateless)의 Redis 발행이 실패해도 서버가 죽지 않게
 *      (Hocuspocus가 이 발행을 await 없이 불러서, 실패하면 Node 프로세스 전체가 종료됨 — 재현 확인)
 *      끊김 배너·삭제 알림이 이 길을 씀. 특히 끊김 배너는 Redis가 죽은 순간에 보냄
 *   ② 이 pod 메모리에 없는 페이지에도 Redis로 알림을 보낼 수 있게 (publishStateless)
 *
 * TODO(Redis 장애 시 새 페이지 열기): 지금은 Redis가 죽어 있으면 이 pod에 처음 여는 페이지가
 *   공식 확장의 구독 대기(afterLoadDocument) 때문에 약 40초 "불러오는 중" 후 열기 실패함 (이미 열린 페이지 편집은 계속 됨).
 *   Redis 2대 테스트 때 실제 동작 확인 후 → 구독을 건너뛰고 먼저 열기 / 그대로 두기 중 결정
 */
class SafeRedis extends Redis {
    //SafeRedis 로그를 남기는 곳 (부모 클래스 내부 이름과 겹치지 않게 safeLogger)
    private readonly safeLogger = new Logger(SafeRedis.name);

    /**
     * [라이브러리가 부름] 기능: 이 pod에서 보낸 알림(broadcastStateless)을 Redis로 다른 pod에도 퍼뜨림
     * 언제: 우리 코드가 document.broadcastStateless()를 부를 때마다 Hocuspocus가 자동으로 부름
     *   (Hocuspocus는 확장 객체에 이 이름의 메서드가 있으면 그때 부름 → 부모(공식 확장)의 같은 이름 메서드를 덮어씀)
     * 
     */
    async beforeBroadcastStateless(data: beforeBroadcastStatelessPayload): Promise<number> {
        try {
            return await super.beforeBroadcastStateless(data);
        }catch (e) {
            this.safeLogger.warn(`Redis 알림 발행 실패 (다른 pod엔 안 감): ${data.documentName} - ${(e as Error).message}`);
            return 0;
        }
    }

    /**
     * 기능: 다른 pod에서 이 페이지를 보고 있는 사람들에게 "삭제됨" 알림({"type":"deleted"})을 Redis로만 보냄
     */
    publishStateless(documentName: string, payload: string): Promise<number> {
        return this.beforeBroadcastStateless({ documentName, payload } as beforeBroadcastStatelessPayload);
    }
}
