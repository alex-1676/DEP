import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DataSource, IsNull, QueryFailedError  } from 'typeorm';
import * as Y from 'yjs';
import { CreatePageDto, InsertBodyDto, PageEditResult, PageListItem, ReplaceBodyDto, UpdateBodyDto, type PageDetail } from './page.dto.js';
import { Page } from './page.entity.js';
import { PageRepository } from './page.repository.js';
import { TeamspaceRepository } from '../teamspace/teamspace.repository.js';
import { PageBody } from '../body/page-body.entity.js';
import { BodyConverter } from '../body/body-converter.js';
import { BodyStore } from '../body/body-store.js';
import { CollabService } from '../collab/collab.service.js';
import { BodyEditError, BodyEditor, markdownHash } from '../body/body-editor.js';
import { PageVersionReason } from '../body/page-version.entity.js';
import { AppUserService } from '../user/app-user.service.js';

@Injectable()
export class PageService {
  constructor(
    private readonly dataSource: DataSource, // 트랜잭션 시작용
    private readonly pageRepository: PageRepository,
    private readonly teamspaceRepository: TeamspaceRepository,
    private readonly bodyConverter: BodyConverter, // 마크다운 → 본문(ydoc + 블록) 변환
    private readonly collabService: CollabService, //삭제 시 보고 있던 사람들을 동시 편집에서 내보내기
    private readonly bodyEditor: BodyEditor, // AI 본문 수정 (찾아 바꾸기·추가·전체 교체)
    private readonly appUsers: AppUserService,
    private readonly bodyStore: BodyStore,
  ) {}

  // 최근 수정순 목록
  recent(limit: number): Promise<PageListItem[]> {
    return this.pageRepository.findRecent(limit);
  }

  /**
   * [읽기] page 하나: 제목 + 아크다운
   * 호출: pageController.findOne() - GET /pages/:id
   * 순서: page행(version)을 본문보다 먼저 읽는다
   *   -> 본문은 항상 그 version이산의 내용을 담게 됨.
   *       반대로 하면 version만 최신이고 본문은 옛건인 채로 insight가 "색인완료"로 기록해 대조로도 못잡음
   */
  async findOne(id: string): Promise<PageDetail> {
    //TODO(로그인): 지금은 누구나 읽음, 로그인 OpenFGA 추가 후 -> 이 사용자가 이 페이지를 볼 수 있는지 확인
    const page = await this.pageRepository.findOneBy({
      id,
      trashedAt: IsNull(),
    });
    if (!page) throw new NotFoundException('페이지가 없습니다.');

    // 편집 중이면 메모리 문서 , 아니면 DB에서 불러온 문서
    const markdown = await this.collabService.readPage(id, (doc) =>
      this.bodyConverter.blocksToMarkdown(this.bodyConverter.yDocToBlocks(doc)),
    );

    if(markdown === null) throw new NotFoundException('페이지가 없습니다.');
    const users = await this.appUsers.summaries([page.createdBy, page.updatedBy]);

    return {
      id: page.id,
      teamspaceId: page.teamspaceId,
      parentId: page.parentId,
      title: page.title,
      icon: page.icon,
      markdown,
      version: page.version,
      createdBy: page.createdBy ? (users.get(page.createdBy) ?? null) : null,
      updatedBy: page.updatedBy ? (users.get(page.updatedBy) ?? null) : null,
      createdAt: page.createdAt,
      updatedAt: page.updatedAt,
      hash: markdownHash(markdown),
    };
  }
  
    /** [AI 수정] 찾아 바꾸기. POST /pages/:id/body/update */
  updateBody(id: string, dto: UpdateBodyDto, userId: string): Promise<PageEditResult> {
    return this.editBody(id, 'ai-update', userId, (doc) =>
      this.bodyEditor.updateText(doc, dto.updates, dto.allowDeletingPages ?? false).warnings,
    );
  }

  /** [AI 수정] 앞뒤 추가. POST /pages/:id/body/insert */
  insertBody(id: string, dto: InsertBodyDto, userId: string): Promise<PageEditResult> {
    return this.editBody(id, 'ai-insert', userId, (doc) => {
      this.bodyEditor.insert(doc, dto.markdown, dto.position, dto.anchor);
      return [];
    });
  }

  /** [AI 수정] 전체 교체 (baseHash가 지금 본문과 같을 때만). PUT /pages/:id/body */
  replaceBody(id: string, dto: ReplaceBodyDto, userId: string): Promise<PageEditResult> {
    return this.editBody(id, 'ai-replace', userId, (doc) => {
      this.bodyEditor.replaceContent(doc, dto.markdown, dto.baseHash, dto.allowDeletingPages ?? false);
      return [];
    });
  }

  /**
   * [AI 수정 공통] change로 본문을 고치고(잠금·저장·화면 반영은 CollabService/BodyStore), 최신 페이지 + warnings 반환
   * change가 돌려주는 값 = warnings (못 찾은 항목 안내)
   */
  private async editBody(id: string, reason: PageVersionReason, userId: string, change: (doc: Y.Doc) => string[]): Promise<PageEditResult> {
    // TODO(로그인): 지금은 누구나 수정 / 추후 OpenFGA로 이 사용자가 이 페이지를 편집할 수 있는지 확인, userId를 스냅샷 created_by로
    let out: { result: string[]; changed: boolean } | null;
    try {
      out = await this.collabService.editPage(id, reason, userId, change);
    } catch (e) {
      throw await this.toHttpError(id, e);
    }
    if (!out) throw new NotFoundException('페이지가 없습니다.');
    return { ...(await this.findOne(id)), warnings: out.result };
  }

  /**
   * 본문 수정 실패 → HTTP 오류. 응답마다 code를 넣어 MCP가 숫자 대신 code로 다음 행동을 정하게 함
   * 422: 요청이 지금 내용에 맞지 않음 (Claude가 고쳐서 다시) / 409: 지금 페이지 상태와 충돌
   */
  private async toHttpError(id: string, e: unknown): Promise<unknown> {
    if (e instanceof BodyEditError) {
      switch (e.code) {
        case 'AMBIGUOUS':
          return new UnprocessableEntityException({ code: e.code, message: e.message, matches: e.matches });
        case 'NOT_FOUND':
          return new UnprocessableEntityException({ code: e.code, message: e.message });
        case 'PAGES_WOULD_BE_DELETED':
          return new ConflictException({ code: e.code, message: e.message, pageIds: e.pageIds });
        case 'CONFLICT':
          return new ConflictException({ code: e.code, message: e.message, page: await this.findOne(id) });
      }
    }
    // lockForEdit의 lock_timeout 초과 (PostgreSQL 55P03 lock_not_available)
    if (e instanceof QueryFailedError && (e.driverError as { code?: string }).code === '55P03') {
      return new ConflictException({ code: 'EDIT_IN_PROGRESS', message: '다른 수정이 진행 중입니다. 잠시 후 다시 시도하세요' });
    }
    return e; // 그 외(DB 장애 등)는 그대로 → 500
  }
  
  async create(dto: CreatePageDto, userId: string): Promise<PageListItem> {
    // 1) 어느 팀스페이스에 만들지 정한다
    let teamspaceId: string | null;

    if (dto.parentId) {
      // 하위 페이지: 상위 페이지와 같은 팀스페이스 (teamspaceId가 같이 와도 무시) , 휴지통에 있는 상위 페이지는 없는것으로 본다
      const parent = await this.pageRepository.findOneBy({
        id: dto.parentId,
        trashedAt: IsNull(),
      });
      if (!parent) throw new NotFoundException('상위 페이지가 없습니다.');
      teamspaceId = parent.teamspaceId;
    } else if (dto.teamspaceId) {
      // 팀스페이스 맨 위 페이지
      const exists = await this.teamspaceRepository.existsBy({
        id: dto.teamspaceId,
      });
      if (!exists) throw new NotFoundException('팀스페이스가 없습니다.');
      teamspaceId = dto.teamspaceId;
    } else {
      // TODO(로그인): 둘 다 없으면 개인 페이지. 지금은 로그인이 없어 주인(created_by)을 몰라 400으로 막음.
      //   로그인 추가 후 → teamspaceId = null, 저장 시 createdBy = 로그인 사용자 id (모든 페이지 저장에 createdBy 추가)
      //   (DB의 page_owner_check: teamspace_id와 created_by가 둘 다 null이면 저장 불가)
      throw new BadRequestException('teamspaceId 또는 parentId가 필요합니다.');
    }

    // 2) 본문 변환은 DB 밖에서 먼저 (트랜잭션을 짧게 유지). 마크다운이 없으면 빈 본문
    const body = this.bodyConverter.markdownToBody(dto.markdown ?? '');

    // 3) page와 page_body는 둘 다 저장되거나 둘 다 취소
    const page = await this.dataSource.transaction(async (manager) => {
      // 트랜잭션 안에서는 반드시 manager로 저장 (this.pageRepository를 쓰면 트랜잭션 밖에서 저장됨)
      const saved = await manager.save(Page, {
        teamspaceId,
        parentId: dto.parentId ?? null,
        title: dto.title?.trim() || '제목 없음',
        icon: dto.icon ?? null,
        createdBy: userId,
        updatedBy: userId,
        // TODO(로그인): createdBy, updatedBy = 로그인 사용자 id 추가 (지금은 null로 저장됨)
      });
      await manager.save(PageBody, {
        pageId: saved.id, // 방금 만든 page의 id를 본문의 키로 사용 (1:1)
        ydoc: body.ydoc,
        content: body.content,
      });
      await this.bodyStore.saveMarkdown(manager, saved.id, body.content);
      return saved;
    });

    if (teamspaceId) await this.collabService.notifyTree(teamspaceId);

    // 4) 응답: 목록과 같은 모양
    return {
      id: page.id,
      parentId: page.parentId,
      title: page.title,
      icon: page.icon,
      updatedAt: page.updatedAt,
    };
  }

  /**
   * [삭제 2] 페이지(+하위 전부)를 휴지통으로 보내고, 보고 있던 사람들을 동시편집에서 내보냄.
   * 호출: PageController.trash() — DELETE /pages/:id 요청 때
   * 반환: 없음 (컨트롤러가 204 No Content로 응답)
   */
  async trash(id: string, userId: string): Promise<void> {
    // 1) DB: 휴지통으로 (자기 + 하위 전부). 빈 배열 =  없는 페이지거나 이미 휴지통
    const { trashedIds, teamspaceId } = await this.pageRepository.trashTree(id, userId);
    if (trashedIds.length === 0)
      throw new NotFoundException('페이지가 없습니다.');

    // 2) 동시 편집: 이 페이지들을 보고 있는 사람에서 "삭제됨" 을 알리고 접속을 끊는다
    //    DB를 먼저 바꾸는 이유: 끊긴 브라우저가 곧바로 다시 접속해도, 불러오기(onLoadDocument)에서 거부되게
    await this.collabService.closePages(trashedIds);

    if (teamspaceId) await this.collabService.notifyTree(teamspaceId);
  }
}
