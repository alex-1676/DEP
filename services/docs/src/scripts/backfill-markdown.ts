import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BodyModule } from '../body/body.module.js';
import { BodyStore } from '../body/body-store.js';
import { BodyConverter } from '../body/body-converter.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        url: config.getOrThrow<string>('DATABASE_URL'),
        autoLoadEntities: true,
        synchronize: false,
      }),
    }),
    BodyModule,
  ],
})
class BackfillModule {}

const BATCH = 100;

async function main() {
  const logger = new Logger('backfill-markdown');
  const app = await NestFactory.createApplicationContext(BackfillModule, { logger: ['log', 'error', 'warn'] });
  const dataSource = app.get(DataSource);
  const bodyStore = app.get(BodyStore);
  const converter = app.get(BodyConverter);

  let lastId = '00000000-0000-0000-0000-000000000000';
  let done = 0;
  let failed = 0;
  for (;;) {
    const rows: { id: string }[] = await dataSource.query(
      `SELECT p.id
         FROM page p
         LEFT JOIN page_markdown m ON m.page_id = p.id
        WHERE p.trashed_at IS NULL AND m.page_id IS NULL AND p.id > CAST($1 AS uuid)
        ORDER BY p.id
        LIMIT $2`,
      [lastId, BATCH],
    );
    if (rows.length === 0) break;

    for (const { id } of rows) {
      try {
        const doc = await bodyStore.load(id);
        if (doc) {
          await dataSource.transaction((manager) => bodyStore.saveMarkdown(manager, id, converter.yDocToBlocks(doc)));
          done++;
        }
      } catch (e) {
        failed++;
        logger.error(`실패: ${id}`, e as Error);
      }
      lastId = id;
    }
  }

  logger.log(`완료: 저장 ${done}, 실패 ${failed}`);
  await app.close();
  process.exit(failed > 0 ? 1 : 0);
}

void main();
