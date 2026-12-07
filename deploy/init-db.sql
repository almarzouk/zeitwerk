-- Creates the application role and database. The role is deliberately not a
-- superuser and has no BYPASSRLS, so PostgreSQL row-level security separates
-- the companies. Replace the password outside local development.
CREATE ROLE zeitwerk LOGIN PASSWORD 'zeitwerk' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE DATABASE zeitwerk OWNER zeitwerk;
\connect zeitwerk
CREATE EXTENSION IF NOT EXISTS btree_gist;
