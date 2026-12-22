import { TypeOrmModule } from "@nestjs/typeorm";
import { BodyConverter } from "./body-converter.js";
import { BodyStore } from "./body-store.js";
import { PageBodyRepository } from "./page-body.repository.js";
import { PageBody } from "./page-body.entity.js";
import { PageBodyUpdate } from "./page-body-update.entity.js";
import { Module } from "@nestjs/common";
import { PageVersion } from "./page-version.entity.js";
import { PageVersionRepository } from "./page-version.repository.js";
import { BodyEditor } from "./body-editor.js";

@Module({
    // 이 모듈에서 다루는 표의 엔티티 등록
    imports: [TypeOrmModule.forFeature([PageBody, PageBodyUpdate, PageVersion])],
    //이 모듈 안에서 Nest가 만들 객체들
    providers: [PageBodyRepository, PageVersionRepository, BodyConverter, BodyStore, BodyEditor],
    //다른 모듈에 공개할 것 (여기 없는 PageBodyRepository는 body 안에서만 씀)
    exports: [BodyConverter, BodyStore, BodyEditor],
})

export class BodyModule {}