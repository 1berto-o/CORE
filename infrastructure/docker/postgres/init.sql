-- CORE PostgreSQL bootstrap
-- Extensions useful for UUID generation and future RLS policies
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "citext";
