-- people_db (owner: people)
CREATE TABLE person (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       varchar(50)  NOT NULL,
  email      varchar(200) NOT NULL UNIQUE,
  team       varchar(50),
  created_at timestamptz  NOT NULL DEFAULT now(),
  updated_at timestamptz  NOT NULL DEFAULT now()
);
