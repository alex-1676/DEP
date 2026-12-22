import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from "typeorm";


export enum TeamspaceVisibility {
    OPEN = 'OPEN',  //공개 , 누구나 열람
    REQUEST = 'REQUEST',    // 승인 요청 , 보이긴함
    PRIVATE = 'PRIVATE',    // 비공개: 안보임 , 작성자가 초대로만 가능
}

@Entity('teamspace')
export class Teamspace {
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ type: 'varchar' })
    name!: string;

    @Column({ type: 'varchar'})
    visibility!: TeamspaceVisibility; //공개여부

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz'})
    createdAt!: Date;

}

