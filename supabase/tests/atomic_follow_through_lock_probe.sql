-- DISPOSABLE POSTGRESQL ONLY. Do not run against production or staging.
-- The shell harness starts the holder, then invokes this file with `psql -1`.
-- This includes the REAL migration, so its first conflicting DDL statement is
-- what must emit SQLSTATE 55P03. The shell harness treats success, any other
-- SQLSTATE, or a holder that exits before the probe as failure.
\set ON_ERROR_STOP on
\set VERBOSITY verbose
\ir ../migrations/20261130000200_atomic_follow_through.sql
