import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

// 동시편집 조각: 2~10초마다 "지난 저장 뒤 바뀐 부분"을 1줄씩 쌓음.
// 합치기(조각 100개 또는 마지막 사람 퇴장) 때 page_body에 합쳐지고 지워짐.
@Entity('page_body_update')
export class PageBodyUpdate {
  // 쌓인 순번. 합치기 때 "여기까지 합쳤다"는 경계로 씀 (DELETE ... WHERE id <= 읽은 최대 id)
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'page_id', type: 'uuid' })
  pageId!: string;

  // Yjs 조각 바이트 (Y.encodeStateAsUpdate(문서, 지난 저장 시점)의 결과)
  @Column({ type: 'bytea' })
  diff!: Buffer;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}