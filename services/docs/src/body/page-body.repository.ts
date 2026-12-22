import { Injectable } from "@nestjs/common";
import { Repository, DataSource, type EntityManager } from "typeorm";
import { PageBody } from "./page-body.entity.js";
import type { Block } from "./body-converter.js";

@Injectable()
export class PageBodyRepository extends Repository<PageBody> {
    constructor(dataSource: DataSource) {
        super(PageBody, dataSource.createEntityManager());
    }

    // _____불러오기______

    //마지막 합친 본(ydoc) + 아직 안 합친 조각들(순번순)을 한 번에 , 본문 행이 없거나 휴지통 페이지면 null
    //조각들은 ARRAY(서브쿼리)로 배열 1칸에 묶는다 -> 1행으로 받고, 이렇게 해야 ydoc가 조각 수만큼 반복되서 select되지않는다
    //page와 JOIN: 휴지통(trashed_at 있음) 페이지는 못 열게 -> 삭제 알림으로 끊긴 브라우저가 다시 접속해도 거부됨
    async findWithDiffs(pageId: string, manager: EntityManager = this.manager): Promise<{ ydoc: Buffer | null; diffs: Buffer[] } | null> {
        const rows: { ydoc: Buffer | null; diffs: Buffer[] }[] = await manager.query(
            `SELECT b.ydoc,
                ARRAY(SELECT u.diff
                    FROM page_body_update u
                    WHERE u.page_id = b.page_id
                    ORDER BY u.id) AS diffs
            FROM page_body b
            JOIN page p ON p.id = b.page_id
            WHERE b.page_id = $1 AND p.trashed_at IS NULL`,
            [pageId],
        );
        return rows[0] ?? null;

    }

    // __ AI 수정 잠금 __
    async lockForEdit(manager: EntityManager, pageId: string): Promise<void> {
        await manager.query(`SET LOCAL lock_timeout = '4s'`);
        await manager.query(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`, [pageId]);
    }

    // _____조각 저장 (2~10초마다)______

    // 조각 1줄 저장 + 페이지 수정 시각 갱신. 이 페이지에 쌓인 조각 수를 돌려준다 (100개이상이면 합친다)
    async addDiff(manager: EntityManager ,pageId: string , diff: Buffer, editorId: string | null): Promise<number> {
        await manager.query(`INSERT INTO page_body_update (page_id, diff) VALUES ($1, $2)`, [pageId, diff]);
        // TODO(로그인): 지금은 updated_at만 갱신. 로그인 추가 후 -> updated_by = 마지막으로 편집한 사용자id도 같이 갱신
        await manager.query(`UPDATE page SET version = version + 1 , updated_at = now(), updated_by = COALESCE($2, updated_by) WHERE id = $1`, [pageId, editorId]);
        
        //쌓인 조각 수 게시 
        //count는 bigint라 pg드라이버가 문자열 "3"으로 줌 ->  int로 바꿔 숫자 3으로 받음
        const rows: { n: number }[] = await manager.query(
            `SELECT CAST(count(*) AS int) AS n FROM page_body_update WHERE page_id = $1` ,
            [pageId],
        );
        return rows[0].n
    }

    
    // ________ 합치기_______
    //목적: 조각들을 전체본에 합쳐 page_body를 최신으로 만들고, 합친 조각은 지워서 page_body_update 표가 계속 커지지않게 함
    //아래 3개는 body-store가 한 트랜잯션 안에서 순서대로 부름:
    // lockForMetge(잠그고 읽기) -> finDiffsForMerge(조각 읽기) -> [body-store가 Yjs로 합침] -> saveMerged(쓰지, 지우기)
    async lockForMerge(manager: EntityManager, pageId: string): Promise<{ ydoc: Buffer | null } | null> {
        const rows: { ydoc: Buffer | null}[] = await manager.query(
            `SELECT ydoc FROM page_body WHERE page_id = $1 FOR UPDATE`,
            [pageId],
        );
        return rows[0] ?? null;
    }

    /**
     * 목적: 합친 조각을 전부 가져옴
     * 메모리 문서에 이미 있는 내용이어도  Redis가 끊겼던 동안 다른 pod가 저장한 조각은 이 pod 메모리에는 없을 수 있다.
     */
    findDiffsForMerge(manager: EntityManager, pageId: string): Promise<{ id:string; diff: Buffer }[]> {
        return manager.query(
            `SELECT id, diff FROM page_body_update WHERE page_id = $1 ORDER BY id`,
            [pageId],
        );
    }

    /**
     * 목적: 합친 결과를 page_body에 저장하고 합쳐진 page_body_update들은 지운다.
     */

    async saveMerged(
        manager: EntityManager,
        pageId: string,
        ydoc: Buffer,
        content: Block[],
        maxId: string | null,
    ): Promise<void> {
        //전체본 교체 , content는 JSON 문자열로 넘기고 SQL에 jsonb로 변환 
        await manager.query(
            `UPDATE page_body SET ydoc = $2 , content = CAST($3 AS jsonb), updated_at = now() WHERE page_id = $1`,
            [pageId, ydoc, JSON.stringify(content)],
        );

        //maxId까지만 삭제 -> 합치는 도중 다른 pod가 넣은 새 조각은 이번에 안합쳤으니 남겨서 다음에 삭제
        if (maxId) {
            await manager.query(
                `DELETE FROM page_body_update WHERE page_id = $1 AND id <= $2`,
                [pageId, maxId],
            );
        }
    }

        // ________ 마크다운 저장 (insight용)_______
    // 목적: insight가 읽을 글(마크다운)을 page_markdown에 저장. CDC가 이 테이블을 읽어 Kafka로 보낸다
    // 글이 바뀌었을 때만 UPDATE -> 같은 글이면 행이 안 바뀌어서 Kafka 메시지도 안 나감
    // 돌려주는 값: 저장했으면 true, 글이 같아서 건너뛰었으면 false
    async saveMarkdown(manager: EntityManager, pageId: string, markdown: string, contentHash: string): Promise<boolean> {
        const rows: { page_id: string }[] = await manager.query(
            `INSERT INTO page_markdown (page_id, markdown, content_hash)
             VALUES ($1, $2, $3)
             ON CONFLICT (page_id) DO UPDATE
                SET markdown = EXCLUDED.markdown,
                    content_hash = EXCLUDED.content_hash,
                    updated_at = now()
                WHERE page_markdown.content_hash <> EXCLUDED.content_hash
             RETURNING page_id`,
            [pageId, markdown, contentHash],
        );
        return rows.length > 0;
    }


}
