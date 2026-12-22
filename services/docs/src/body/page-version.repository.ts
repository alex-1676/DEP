import { Injectable } from '@nestjs/common';
import { PageVersion, PageVersionReason } from './page-version.entity.js';
import { Repository, DataSource, EntityManager } from 'typeorm';

@Injectable()
export class PageVersionRepository extends Repository<PageVersion> {
  constructor(dataSource: DataSource) {
    super(PageVersion, dataSource.createEntityManager());
  }

  /**
   * version , title은 page행에서 같은 문장 안에서 릭음 (따로 읽으면 그 사이 2초 저장이 version을 올릴 수 있다.)
   */
  async addSnapshot(
    manager: EntityManager,
    pageId: string,
    ydoc: Buffer,
    reason: PageVersionReason,
    createBy: string | null,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO page_version (page_id, version, title, ydoc, reason, created_by)
        SELECT id, version, title, $2, $3, $4 FROM page WHERE id = $1`,
      [pageId, ydoc, reason, createBy],
    );
  }
}
