import { Injectable } from '@nestjs/common';
import { DataSource, In, Repository } from 'typeorm';
import { AppUser } from './app-user.entity.js';
import type { AuthUser } from '../auth/token-verifier.js';

@Injectable()
export class AppUserRepository extends Repository<AppUser> {
  constructor(dataSource: DataSource) {
    super(AppUser, dataSource.createEntityManager());
  }

  async saveFromLogin(user: AuthUser): Promise<void> {
    await this.query(
      `INSERT INTO app_user (id, username, name, email) VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET username = EXCLUDED.username, name = EXCLUDED.name, email = EXCLUDED.email, updated_at = now()
       WHERE (app_user.username, app_user.name, app_user.email) IS DISTINCT FROM (EXCLUDED.username, EXCLUDED.name, EXCLUDED.email)`,
      [user.id, user.username, user.name, user.email],
    );
  }

  findByIds(ids: string[]): Promise<AppUser[]> {
    return ids.length === 0 ? Promise.resolve([]) : this.findBy({ id: In(ids) });
  }
}
