import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Person } from './person.entity.js';
import { CreatePersonDto, UpdatePersonDto } from './person.dto.js';

@Injectable()
export class PersonService {
  constructor(@InjectRepository(Person) private readonly repo: Repository<Person>) {}

  create(dto: CreatePersonDto) {
    return this.repo.save(this.repo.create(dto));
  }

  list() {
    return this.repo.find({ order: { createdAt: 'ASC' } });
  }

  async get(id: string) {
    const person = await this.repo.findOneBy({ id });
    if (!person) throw new NotFoundException();
    return person;
  }

  async update(id: string, dto: UpdatePersonDto) {
    const person = await this.get(id);
    return this.repo.save(this.repo.merge(person, dto));
  }

  async remove(id: string) {
    const person = await this.get(id);
    await this.repo.remove(person);
  }
}
