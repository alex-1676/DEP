-- work_db (owner: work)
-- assignee_id, created_by: people 서비스의 person.id (다른 DB라 외래키 없음)
CREATE TABLE issue (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title       varchar(200) NOT NULL,
  description text,
  status      varchar(20)  NOT NULL DEFAULT 'TODO' CHECK (status IN ('TODO','IN_PROGRESS','DONE')),
  assignee_id uuid,
  created_by  uuid,
  created_at  timestamptz  NOT NULL DEFAULT now(),
  updated_at  timestamptz  NOT NULL DEFAULT now()
);
