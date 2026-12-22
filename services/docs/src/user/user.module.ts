import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppUser } from './app-user.entity.js';
import { AppUserRepository } from './app-user.repository.js';
import { AppUserService } from './app-user.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([AppUser])],
  providers: [AppUserRepository, AppUserService],
  exports: [AppUserService],
})
export class UserModule {}
