import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Issue, IssueStatus } from './issue.entity.js';
import { CreateIssueDto, UpdateIssueDto } from './issue.dto.js';

@Injectable()
export class IssueService {
  constructor(@InjectRepository(Issue) private readonly repo: Repository<Issue>) {}

  create(dto: CreateIssueDto) {
    return this.repo.save(this.repo.create({ ...dto, status: IssueStatus.TODO }));
  }

  list() {
    return this.repo.find({ order: { createdAt: 'DESC' } });
  }

  async get(id: string) {
    const issue = await this.repo.findOneBy({ id });
    if (!issue) throw new NotFoundException();
    return issue;
  }

  async update(id: string, dto: UpdateIssueDto) {
    const issue = await this.get(id);
    return this.repo.save(this.repo.merge(issue, dto));
  }

  async remove(id: string) {
    const issue = await this.get(id);
    await this.repo.remove(issue);
  }
}
