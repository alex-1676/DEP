
/**
 * 본문 저장소의 조립 담당
 * repository는 db에서 바이트를 꺼내고 넣기만 하고, 여기서 Yjs로 조힙,합치기를 한다.
 */

import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PageBodyRepository } from "./page-body.repository.js";
import * as Y from 'yjs';
import { DataSource, type EntityManager } from "typeorm";

import { BodyConverter, type Block } from "./body-converter.js";
import { markdownHash } from "./body-editor.js";
import { PageVersionRepository } from "./page-version.repository.js";
import { PageVersionReason } from "./page-version.entity.js";

@Injectable()
export class BodyStore {

    /**
     * 아직 db에 안보낸 변경들을 페이지별로 모아두는 곳.
     * - 넣기 : collectChange (사용자가 글자를 칠 때마다)    
     * - 꺼내서 DB로 보내지: storeDiff (2~10초 마다, 모아둔 걸 조각 1개로 묶어서 insert)
     * 이 pod 사용자가 한 변경만 모음(다른 pod변경을 그 pod 가 저장).
     */ 

    private readonly pending = new Map<string, Uint8Array[]>();
    private readonly lastEditors = new Map<string, string>();
    private readonly lastMarkdownAt = new Map<string, number>();
    private readonly markdownIntervalMs: number;

    constructor(
        private readonly dataSource: DataSource, //합치기 트랜잭션 시작용
        private readonly pageBodyRepository: PageBodyRepository,
        private readonly bodyConverter: BodyConverter, //합친 문서 -> 블론 JSON(content)변환 용
        private readonly pageVersionRepository: PageVersionRepository, //AI 수정 전 되돌리기용 스냅샷 저장
        config: ConfigService,
    ){
        this.markdownIntervalMs = Number(config.get('COLLAB_MARKDOWN_INTERVAL_MS', 60000));
    }

    /**
     * 목적: DB에 저장된 본문으로 "최신 문서"를 만든다.
     * 최신문서 = 마지막 합친 전체본(udoc) + 그 뒤 남은 조각들(diffs)을 차례로 적용한 것
     * 
     */
    async load(pageId: string): Promise<Y.Doc | null> {

        //DB에서 쟈료 꺼내기: { ydoc: 477B, diffs: [38B , 12B] }
        const row = await this.pageBodyRepository.findWithDiffs(pageId);
        if(!row) return null;


        //빈 문서를 만들고 재료를 차례로 적용
        const doc = new Y.Doc();
        if (row.ydoc) Y.applyUpdate(doc, row.ydoc); // 마지막 합친 전체본

        for(const diff of row.diffs) {
            Y.applyUpdate(doc, diff); //남은 조각 ( 순서가 달라도 결과는 같음, 같은 조각을 두 번 적용해도 같음)
        }
        return doc;
    }

    //이 pod의 사용자가 한 변경을 모아 둔다 -> 아직 DB INSERT 전
    collectChange(pageId: string, update: Uint8Array, userId: string | null): void {
        if (userId) this.lastEditors.set(pageId, userId);
        const list = this.pending.get(pageId);
        if (list) list.push(update);
        else this.pending.set(pageId, [update]);
    }

    // 모아 둔 변경을 조각 1개로 합쳐 DB에 저장한다.
    async storeDiff(pageId: string, memoryDoc?: Y.Doc): Promise<number | null> {
        const updates = this.pending.get(pageId);
        if (!updates || updates.length === 0) return null;

        //꺼내고 바로비움 : DB에 저장하는 동안(await) 새로 들어노는 변경은 다음 조각으로 감
        this.pending.delete(pageId);
        const editor = this.lastEditors.get(pageId) ?? null;
        
        // 변경 여러 개 -> 조각 1개로 합침
        const diff = Y.mergeUpdates(updates);
        
        try {
            const markdownDue = memoryDoc !== undefined && Date.now() - (this.lastMarkdownAt.get(pageId) ?? 0) >= this.markdownIntervalMs;
            const count = await this.dataSource.transaction(async (manager) => {
                const n = await this.pageBodyRepository.addDiff(manager, pageId, Buffer.from(diff), editor);
                if (markdownDue) await this.saveMarkdown(manager, pageId, this.bodyConverter.yDocToBlocks(memoryDoc));
                return n;
            });
            if (markdownDue) this.lastMarkdownAt.set(pageId, Date.now());
            if (!this.pending.has(pageId)) this.lastEditors.delete(pageId);
            return count;
        }catch(e) {
            // 저장 실채(DB에러 등): 꺼낸 변경을 다시 돌려놓아 다아ㅡㅁ 저장때 같이 넣는다.
            this.pending.set(pageId, [...updates, ...(this.pending.get(pageId) ?? [])]);
            throw e;
        }
    }

    /**
     * 목적: 조각들을 전체본에 합쳐 page_body를 최신으로 만들고ㅡ 합친 조각은 지운다.
     * 합친 결과 = DB 전체본 +  DB 조각들 + 이 pod의 메모리 문서(hocuspocus메모리)
     * 
     * - storeDiff가 돌려준 조각 수가 100이상일떄(이건 조정)
     * - 마지막 사람이 나갈 때 
     */
    async merge(pageId: string, memoryDoc: Y.Doc): Promise<void> {

        await this.dataSource.transaction(async (manager) => {
            
            // 1. 본문 행을 잠그고 마지막 전체본 읽기
            const base = await this.pageBodyRepository.lockForMerge(manager, pageId);
            if(!base) return; //그 사이 페이지가 삭제됨 -> 합칠 대상 없음
            
            // 2. 쌓인 조각 전부 읽기
            const diffs = await this.pageBodyRepository.findDiffsForMerge(manager, pageId);

            // 합칠 조각이 없으면 return
            if (diffs.length === 0) return;

            // 3. 세 가지를 한 문서에 다 적용 (겹치는 내용은 Yjs 가 알아서 한 번만 반영)
            const merged = new Y.Doc();
            if(base.ydoc) Y.applyUpdate(merged , base.ydoc); //Db 전체본
            for(const d of diffs) Y.applyUpdate(merged, d.diff); // DB 조각 
            Y.applyUpdate(merged, Y.encodeStateAsUpdate(memoryDoc)); // 메모리 문서 (아직 조각으로 안 간 최산 메모리도 포함)
            
            // 4. 저장 : 전체본(바이트) + 블록 JSON, 그리고 읽은 조각중 가장 큰 id까지만 삭제 
            const ydoc = Buffer.from(Y.encodeStateAsUpdate(merged));
            const content = this.bodyConverter.yDocToBlocks(merged); 
            const maxId = diffs.length > 0 ? diffs[diffs.length - 1].id : null;

            await this.pageBodyRepository.saveMerged(manager, pageId, ydoc, content, maxId);
            await this.saveMarkdown(manager, pageId, content);

        });
        this.lastMarkdownAt.delete(pageId);
    }

    /**
     * 목적: AI 수정 , 잠금 -> 최신 본문 따라잡기 -> 고치기 -> 스냅샷 + 조각 저장을 한 트랜잭션으로.
     * liveDoc: 이 pod 메모리의 살아 있는 문서, 읽기만 하고 고치지 않음
     * change: 작업용 사본을 고치는 함수 (찾아서 바꾸지) , 오류를 던지면 전체 ROLLBACK 
     */
    async edit<T>(
        pageId: string,
        liveDoc: Y.Doc,
        reason: PageVersionReason,
        userId: string | null,
        change: (doc: Y.Doc) => T,
    ): Promise<{ result: T; doc: Y.Doc; changed: boolean; diffCount: number } | null> {
        return this.dataSource.transaction(async (manager) => {

            //1. 같은 페이지 ai 수정끼리 줄 세우기
            await this.pageBodyRepository.lockForEdit(manager, pageId);

            //2. 작업용 사본 = 살아 있는 문서(아직 DB에 안 간 사람 변경) + DB 최신(다른 pod가 저장한 변경)
            const row = await this.pageBodyRepository.findWithDiffs(pageId, manager);
            if (!row) return null;
            const doc = new Y.Doc();
            Y.applyUpdate(doc, Y.encodeStateAsUpdate(liveDoc));
            if (row.ydoc) Y.applyUpdate(doc, row.ydoc);
            for (const diff of row.diffs) Y.applyUpdate(doc, diff);

            // 3. 고치기 전 상태 = 되돌리기용 스냅샷
            const before = Y.encodeStateAsUpdate(doc);

            // 4. 고치면서 바뀐 부분만 모으기 (리스너를 따라잡기 뒤에 달아서 AI 변경만 들어옴)
            const updates: Uint8Array[] = [];
            doc.on('update', (update: Uint8Array) => updates.push(update));
            const result = change(doc);

            // 5. 바뀐 게 없으면 저장 안 함 (version 그대로)
            if (updates.length === 0) return { result, doc, changed: false, diffCount: 0 };

            // 6. 스냅샷 먼저(지금 version으로 기록) -> 조각 저장(version + 1)
            await this.pageVersionRepository.addSnapshot(manager, pageId, Buffer.from(before), reason, userId);
            const diffCount = await this.pageBodyRepository.addDiff(manager, pageId, Buffer.from(Y.mergeUpdates(updates)), userId);
            await this.saveMarkdown(manager, pageId, this.bodyConverter.yDocToBlocks(doc));

            return { result, doc, changed: true, diffCount };
        });
    }

    async saveMarkdown(manager: EntityManager, pageId: string, blocks: Block[]): Promise<void> {
        const markdown = this.bodyConverter.blocksToMarkdown(blocks);
        await this.pageBodyRepository.saveMarkdown(manager, pageId, markdown, markdownHash(markdown));
    }
}
