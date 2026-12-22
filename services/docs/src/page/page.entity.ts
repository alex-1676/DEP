import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('page')
export class Page {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'teamspace_id', type: 'uuid', nullable: true })
  teamspaceId!: string | null; // null이면 개인페이지

  @Column({ name: 'parent_id', type: 'uuid', nullable: true })
  parentId!: string | null;

  @Column({ type: 'varchar', default: '' })
  title!: string;

  @Column({ type: 'varchar', nullable: true })
  icon!: string | null;

  @Column({ type: 'int', default: 1 })
  version!: number;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy!: string | null;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  // 휴지통에 넣은 시각. NULL = 정상 페이지, 값 있음 = 휴지통 (같이 지운 하위 페이지는 같은 값 → 복원 때 묶음 구분)
  @Column({ name: 'trashed_at', type: 'timestamptz', nullable: true })
  trashedAt!: Date | null;
}
