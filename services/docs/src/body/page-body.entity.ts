
import { Column, Entity, PrimaryColumn, UpdateDateColumn } from "typeorm";
import type { Block } from "./body-converter.js";


@Entity('page_body')
export class PageBody {


    @PrimaryColumn({ name: 'page_id', type: 'uuid' })
    pageId!: string;

    //편집기용 문서 파일 (ydoc을 바이트로 )
    @Column({ type: 'bytea' , nullable: true })
    ydoc!: Buffer | null;

    // 읽기 , 검색, ai용 블록 JSON
    @Column({ type: 'jsonb' })
    content!: Block[];

    @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz'})
    updatedAt!: Date
    
}