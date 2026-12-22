import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/token-verifier.js';
import { AppUserRepository } from './app-user.repository.js';

export type UserSummary = { id: string; username: string; name: string | null };

@Injectable()
export class AppUserService {
  private readonly saved = new Map<string, string>();

  constructor(private readonly appUserRepository: AppUserRepository) {}

  async remember(user: AuthUser): Promise<void> {
    const signature = JSON.stringify([user.username, user.name, user.email]);
    if (this.saved.get(user.id) === signature) return;
    await this.appUserRepository.saveFromLogin(user);
    this.saved.set(user.id, signature);
  }

  async summaries(ids: (string | null)[]): Promise<Map<string, UserSummary>> {
    const unique = [...new Set(ids.filter((id): id is string => id !== null))];
    const users = await this.appUserRepository.findByIds(unique);
    return new Map(users.map((u) => [u.id, { id: u.id, username: u.username, name: u.name }]));
  }
}
