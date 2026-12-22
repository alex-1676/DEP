import { Injectable } from '@nestjs/common';
import { DataSource, IsNull, Repository } from 'typeorm';
import { Page } from './page.entity.js';
import { PageListItem } from './page.dto.js';

@Injectable()
export class PageRepository extends Repository<Page> {
  constructor(dataSource: DataSource) {
    super(Page, dataSource.createEntityManager()); // "page 표용"으로 지정
  }

  // 최근 수정순 (휴지통 제외), 목록에 필요한 4칸만 조회
  findRecent(limit: number): Promise<PageListItem[]> {
    return this.find({
      select: {
        id: true,
        parentId: true,
        title: true,
        icon: true,
        updatedAt: true,
      },
      where: { trashedAt: IsNull() },
      order: { updatedAt: 'DESC' },
      take: limit,
    });
  }

  /**
   * [ 삭제1 ] 페이지와 그 아래 하위 페이지 전부를 휴지통으로 보냄.
   *   행을 지우지 않고 trashed_at에 지금 시각만 채움 → 나중에 복원 가능, 본문(page_body)도 그대로 남음
   * 호출 : PageService.trash() - DELETE /pages/:id 요청때
   * 반환: 휴지통으로 간 페이지 id 목록 (자기자신 + 하위 전부)
   * -> 서비스가 이id들을 보고 있는 사람들을 동시 편집에서 내보낼때 씀
   * ->빈 배열이면 "없는 페이지거나 이미 휴지통"
   */
  async trashTree(pageId: string, userId: string): Promise<{ trashedIds: string[]; teamspaceId: string | null }> {
    // tree    : 휴지통에 넣을 페이지 목록 (지운 페이지 자신 + 하위 전부, 이미 휴지통인 건 제외 → 시각이 달라야 복원 때 구분됨)
    // trashed : tree에 있는 페이지들의 trashed_at을 지금 시각으로 채우고, 바꾼 id를 돌려줌
    // 마지막 SELECT: 바꾼 id 목록을 결과로 → TypeORM이 행 목록 그대로 돌려줌
    //TODO(로그인): 지금은 누가 지웠는지 저장 안함. 로그인 추가 후 -> updated_by(또는 trashed_by) = 지운 사람

    const rows: { id: string; teamspaceId: string | null }[] = await this.query(
      `WITH RECURSIVE tree AS (
        SELECT id FROM page WHERE id = $1 AND trashed_at IS NULL
        UNION ALL
        SELECT p.id FROM page p JOIN tree t ON p.parent_id = t.id WHERE p.trashed_at IS NULL
      ),
      trashed AS (
        UPDATE page SET trashed_at = now(), updated_by = $2 WHERE id IN (SELECT id FROM tree) RETURNING id, teamspace_id
      )
      SELECT id, teamspace_id AS "teamspaceId" FROM trashed`,
      [pageId, userId],
    );
    return { trashedIds: rows.map((row) => row.id), teamspaceId: rows[0]?.teamspaceId ?? null };
  }
}
