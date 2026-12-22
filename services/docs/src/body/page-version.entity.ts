import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

// AI 수정 직전 스냅샷: AI(Claude·사내 LLM)가 본문을 고치기 직전의 문서 전체를 1줄 저장
// 쓰는 곳: 본문 수정 API(update·insert·PUT) / 30일 보관 후 정리
export type PageVersionReason = 'ai-update' | 'ai-insert' | 'ai-replace';

@Entity('page_version')
export class PageVersion {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'page_id', type: 'uuid' })
  pageId!: string;

  // 찍을 때의 page.version
  @Column({ type: 'int' })
  version!: number;

  // 찍을 때의 제목 (이력 목록에 표시)
  @Column({ type: 'varchar' })
  title!: string;

  // 고치기 직전 문서 전체 (Y.encodeStateAsUpdate 결과). 되돌리기는 이 바이트로
  @Column({ type: 'bytea' })
  ydoc!: Buffer;

  @Column({ type: 'varchar', length: 20 })
  reason!: PageVersionReason;

  // TODO(로그인): 지금은 항상 null / 추후 수정을 시킨 사용자 id
  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}