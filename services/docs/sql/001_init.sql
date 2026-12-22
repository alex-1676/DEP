-- docs_db (notion 서비스) 테이블 구조
-- 2026-12-22 로컬 docs_db에서 pg_dump --schema-only로 뽑음 (publication·REPLICA IDENTITY·debezium GRANT 포함)
-- 실행: docs 계정으로 docs_db에 접속해 실행 (infra/postgres/init/01-databases.sql이 계정·DB·debezium 계정을 먼저 만듦)

--
-- PostgreSQL database dump
--


-- Dumped from database version 18.7 (Debian 18.7-1.pgdg13+5)
-- Dumped by pg_dump version 18.7 (Debian 18.7-1.pgdg13+5)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: pgcrypto; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;


--
-- Name: uuid-ossp; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA public;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: app_user; Type: TABLE; Schema: public; Owner: docs
--

CREATE TABLE public.app_user (
    id uuid NOT NULL,
    username text NOT NULL,
    name text,
    email text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.app_user OWNER TO docs;

--
-- Name: cdc_heartbeat; Type: TABLE; Schema: public; Owner: docs
--

CREATE TABLE public.cdc_heartbeat (
    id integer NOT NULL,
    beat_at timestamp with time zone NOT NULL
);


ALTER TABLE public.cdc_heartbeat OWNER TO docs;

--
-- Name: page; Type: TABLE; Schema: public; Owner: docs
--

CREATE TABLE public.page (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    teamspace_id uuid,
    parent_id uuid,
    title character varying DEFAULT ''::character varying NOT NULL,
    icon character varying,
    created_by uuid,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    trashed_at timestamp with time zone,
    version integer DEFAULT 1 NOT NULL,
    CONSTRAINT page_owner_check CHECK (((teamspace_id IS NOT NULL) OR (created_by IS NOT NULL)))
);

ALTER TABLE ONLY public.page REPLICA IDENTITY FULL;


ALTER TABLE public.page OWNER TO docs;

--
-- Name: page_body; Type: TABLE; Schema: public; Owner: docs
--

CREATE TABLE public.page_body (
    page_id uuid NOT NULL,
    ydoc bytea,
    content jsonb DEFAULT '[]'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.page_body OWNER TO docs;

--
-- Name: page_body_update; Type: TABLE; Schema: public; Owner: docs
--

CREATE TABLE public.page_body_update (
    id bigint NOT NULL,
    page_id uuid NOT NULL,
    diff bytea NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.page_body_update OWNER TO docs;

--
-- Name: page_body_update_id_seq; Type: SEQUENCE; Schema: public; Owner: docs
--

CREATE SEQUENCE public.page_body_update_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.page_body_update_id_seq OWNER TO docs;

--
-- Name: page_body_update_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: docs
--

ALTER SEQUENCE public.page_body_update_id_seq OWNED BY public.page_body_update.id;


--
-- Name: page_markdown; Type: TABLE; Schema: public; Owner: docs
--

CREATE TABLE public.page_markdown (
    page_id uuid NOT NULL,
    markdown text NOT NULL,
    content_hash character varying(64) NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.page_markdown OWNER TO docs;

--
-- Name: page_share; Type: TABLE; Schema: public; Owner: docs
--

CREATE TABLE public.page_share (
    page_id uuid NOT NULL,
    user_id uuid NOT NULL,
    level character varying(10) NOT NULL,
    shared_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT page_share_level_check CHECK (((level)::text = ANY ((ARRAY['editor'::character varying, 'viewer'::character varying])::text[])))
);

ALTER TABLE ONLY public.page_share REPLICA IDENTITY FULL;


ALTER TABLE public.page_share OWNER TO docs;

--
-- Name: page_version; Type: TABLE; Schema: public; Owner: docs
--

CREATE TABLE public.page_version (
    id bigint NOT NULL,
    page_id uuid NOT NULL,
    version integer NOT NULL,
    title character varying NOT NULL,
    ydoc bytea NOT NULL,
    reason character varying(20) NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT page_version_reason_check CHECK (((reason)::text = ANY ((ARRAY['ai-update'::character varying, 'ai-insert'::character varying, 'ai-replace'::character varying])::text[])))
);


ALTER TABLE public.page_version OWNER TO docs;

--
-- Name: page_version_id_seq; Type: SEQUENCE; Schema: public; Owner: docs
--

ALTER TABLE public.page_version ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.page_version_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: teamspace; Type: TABLE; Schema: public; Owner: docs
--

CREATE TABLE public.teamspace (
    id uuid DEFAULT gen_random_uuid() CONSTRAINT workspace_id_not_null NOT NULL,
    name character varying CONSTRAINT workspace_name_not_null NOT NULL,
    created_at timestamp with time zone DEFAULT now() CONSTRAINT workspace_created_at_not_null NOT NULL,
    visibility character varying DEFAULT 'REQUEST'::character varying NOT NULL,
    CONSTRAINT teamspace_visibility_check CHECK (((visibility)::text = ANY ((ARRAY['OPEN'::character varying, 'REQUEST'::character varying, 'PRIVATE'::character varying])::text[])))
);


ALTER TABLE public.teamspace OWNER TO docs;

--
-- Name: teamspace_member; Type: TABLE; Schema: public; Owner: docs
--

CREATE TABLE public.teamspace_member (
    teamspace_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role character varying(10) NOT NULL,
    added_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT teamspace_member_role_check CHECK (((role)::text = ANY ((ARRAY['owner'::character varying, 'member'::character varying])::text[])))
);

ALTER TABLE ONLY public.teamspace_member REPLICA IDENTITY FULL;


ALTER TABLE public.teamspace_member OWNER TO docs;

--
-- Name: page_body_update id; Type: DEFAULT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page_body_update ALTER COLUMN id SET DEFAULT nextval('public.page_body_update_id_seq'::regclass);


--
-- Name: app_user app_user_pkey; Type: CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.app_user
    ADD CONSTRAINT app_user_pkey PRIMARY KEY (id);


--
-- Name: cdc_heartbeat cdc_heartbeat_pkey; Type: CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.cdc_heartbeat
    ADD CONSTRAINT cdc_heartbeat_pkey PRIMARY KEY (id);


--
-- Name: page_body page_body_pkey; Type: CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page_body
    ADD CONSTRAINT page_body_pkey PRIMARY KEY (page_id);


--
-- Name: page_body_update page_body_update_pkey; Type: CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page_body_update
    ADD CONSTRAINT page_body_update_pkey PRIMARY KEY (id);


--
-- Name: page_markdown page_markdown_pkey; Type: CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page_markdown
    ADD CONSTRAINT page_markdown_pkey PRIMARY KEY (page_id);


--
-- Name: page page_pkey; Type: CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page
    ADD CONSTRAINT page_pkey PRIMARY KEY (id);


--
-- Name: page_share page_share_pkey; Type: CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page_share
    ADD CONSTRAINT page_share_pkey PRIMARY KEY (page_id, user_id);


--
-- Name: page_version page_version_pkey; Type: CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page_version
    ADD CONSTRAINT page_version_pkey PRIMARY KEY (id);


--
-- Name: teamspace_member teamspace_member_pkey; Type: CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.teamspace_member
    ADD CONSTRAINT teamspace_member_pkey PRIMARY KEY (teamspace_id, user_id);


--
-- Name: teamspace teamspace_pkey; Type: CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.teamspace
    ADD CONSTRAINT teamspace_pkey PRIMARY KEY (id);


--
-- Name: idx_page_body_update_page; Type: INDEX; Schema: public; Owner: docs
--

CREATE INDEX idx_page_body_update_page ON public.page_body_update USING btree (page_id, id);


--
-- Name: idx_page_parent; Type: INDEX; Schema: public; Owner: docs
--

CREATE INDEX idx_page_parent ON public.page USING btree (parent_id) WHERE (trashed_at IS NULL);


--
-- Name: idx_page_recent; Type: INDEX; Schema: public; Owner: docs
--

CREATE INDEX idx_page_recent ON public.page USING btree (updated_at DESC) WHERE (trashed_at IS NULL);


--
-- Name: idx_page_share_user; Type: INDEX; Schema: public; Owner: docs
--

CREATE INDEX idx_page_share_user ON public.page_share USING btree (user_id);


--
-- Name: idx_page_teamspace; Type: INDEX; Schema: public; Owner: docs
--

CREATE INDEX idx_page_teamspace ON public.page USING btree (teamspace_id) WHERE (trashed_at IS NULL);


--
-- Name: idx_page_version_created; Type: INDEX; Schema: public; Owner: docs
--

CREATE INDEX idx_page_version_created ON public.page_version USING btree (created_at);


--
-- Name: idx_page_version_page; Type: INDEX; Schema: public; Owner: docs
--

CREATE INDEX idx_page_version_page ON public.page_version USING btree (page_id, created_at DESC);


--
-- Name: idx_teamspace_member_user; Type: INDEX; Schema: public; Owner: docs
--

CREATE INDEX idx_teamspace_member_user ON public.teamspace_member USING btree (user_id);


--
-- Name: page_body page_body_page_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page_body
    ADD CONSTRAINT page_body_page_id_fkey FOREIGN KEY (page_id) REFERENCES public.page(id) ON DELETE CASCADE;


--
-- Name: page_body_update page_body_update_page_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page_body_update
    ADD CONSTRAINT page_body_update_page_id_fkey FOREIGN KEY (page_id) REFERENCES public.page_body(page_id) ON DELETE CASCADE;


--
-- Name: page page_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page
    ADD CONSTRAINT page_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.app_user(id);


--
-- Name: page_markdown page_markdown_page_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page_markdown
    ADD CONSTRAINT page_markdown_page_id_fkey FOREIGN KEY (page_id) REFERENCES public.page(id) ON DELETE CASCADE;


--
-- Name: page page_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page
    ADD CONSTRAINT page_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.page(id);


--
-- Name: page_share page_share_page_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page_share
    ADD CONSTRAINT page_share_page_id_fkey FOREIGN KEY (page_id) REFERENCES public.page(id) ON DELETE CASCADE;


--
-- Name: page_share page_share_shared_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page_share
    ADD CONSTRAINT page_share_shared_by_fkey FOREIGN KEY (shared_by) REFERENCES public.app_user(id);


--
-- Name: page_share page_share_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page_share
    ADD CONSTRAINT page_share_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: page page_teamspace_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page
    ADD CONSTRAINT page_teamspace_id_fkey FOREIGN KEY (teamspace_id) REFERENCES public.teamspace(id);


--
-- Name: page page_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page
    ADD CONSTRAINT page_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.app_user(id);


--
-- Name: page_version page_version_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page_version
    ADD CONSTRAINT page_version_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.app_user(id);


--
-- Name: page_version page_version_page_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.page_version
    ADD CONSTRAINT page_version_page_id_fkey FOREIGN KEY (page_id) REFERENCES public.page(id) ON DELETE CASCADE;


--
-- Name: teamspace_member teamspace_member_added_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.teamspace_member
    ADD CONSTRAINT teamspace_member_added_by_fkey FOREIGN KEY (added_by) REFERENCES public.app_user(id);


--
-- Name: teamspace_member teamspace_member_teamspace_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.teamspace_member
    ADD CONSTRAINT teamspace_member_teamspace_id_fkey FOREIGN KEY (teamspace_id) REFERENCES public.teamspace(id) ON DELETE CASCADE;


--
-- Name: teamspace_member teamspace_member_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: docs
--

ALTER TABLE ONLY public.teamspace_member
    ADD CONSTRAINT teamspace_member_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id);


--
-- Name: dep_cdc; Type: PUBLICATION; Schema: -; Owner: docs
--

CREATE PUBLICATION dep_cdc WITH (publish = 'insert, update, delete, truncate');


ALTER PUBLICATION dep_cdc OWNER TO docs;

--
-- Name: dep_cdc cdc_heartbeat; Type: PUBLICATION TABLE; Schema: public; Owner: docs
--

ALTER PUBLICATION dep_cdc ADD TABLE ONLY public.cdc_heartbeat;


--
-- Name: dep_cdc page; Type: PUBLICATION TABLE; Schema: public; Owner: docs
--

ALTER PUBLICATION dep_cdc ADD TABLE ONLY public.page;


--
-- Name: dep_cdc page_markdown; Type: PUBLICATION TABLE; Schema: public; Owner: docs
--

ALTER PUBLICATION dep_cdc ADD TABLE ONLY public.page_markdown;


--
-- Name: dep_cdc page_share; Type: PUBLICATION TABLE; Schema: public; Owner: docs
--

ALTER PUBLICATION dep_cdc ADD TABLE ONLY public.page_share;


--
-- Name: dep_cdc teamspace_member; Type: PUBLICATION TABLE; Schema: public; Owner: docs
--

ALTER PUBLICATION dep_cdc ADD TABLE ONLY public.teamspace_member;


--
-- Name: TABLE cdc_heartbeat; Type: ACL; Schema: public; Owner: docs
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.cdc_heartbeat TO debezium;


--
-- Name: TABLE page; Type: ACL; Schema: public; Owner: docs
--

GRANT SELECT ON TABLE public.page TO debezium;


--
-- Name: TABLE page_markdown; Type: ACL; Schema: public; Owner: docs
--

GRANT SELECT ON TABLE public.page_markdown TO debezium;


--
-- Name: TABLE page_share; Type: ACL; Schema: public; Owner: docs
--

GRANT SELECT ON TABLE public.page_share TO debezium;


--
-- Name: TABLE teamspace_member; Type: ACL; Schema: public; Owner: docs
--

GRANT SELECT ON TABLE public.teamspace_member TO debezium;


--
-- PostgreSQL database dump complete
--



--
-- 기본 데이터: 팀스페이스 "전체" (dep-web/src/api.ts TEAMSPACE_ID와 같은 id)
--
INSERT INTO public.teamspace (id, name, visibility)
VALUES ('1d931116-de65-445b-a256-7bc7473bd3b9', '전체', 'OPEN')
ON CONFLICT (id) DO NOTHING;
