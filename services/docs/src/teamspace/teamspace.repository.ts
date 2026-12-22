import { Injectable } from "@nestjs/common";
import { Repository , DataSource } from "typeorm";
import { Teamspace } from "./teamspace.entity.js";


@Injectable()
export class TeamspaceRepository extends Repository<Teamspace> {
    constructor(dataSource: DataSource) {
        super(Teamspace, dataSource.createEntityManager());
    }
}