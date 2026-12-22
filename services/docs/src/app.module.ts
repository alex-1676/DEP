import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PageModule } from './page/page.module.js';
import { CollabModule } from './collab/collab.module.js';
import { AuthModule } from './auth/auth.module.js';


@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),

    // DB 연결. .env 값을 써야 해서 forRoot가 아니라 forRootAsync
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        url: config.getOrThrow<string>('DATABASE_URL'),
        autoLoadEntities: true, // 각 모듈에 등록한 엔티티를 자동으로 모음
        synchronize: false, // 엔티티를 보고 표를 자동으로 고치지 않음 (표 변경은 마이그레이션으로만)
      }),
    }),
    PageModule,
    CollabModule, //동시 편집 (Hocuspocus)
    AuthModule, // 로그인 토큰 검사 (모든 API) 
  ],
  
})
export class AppModule {}
