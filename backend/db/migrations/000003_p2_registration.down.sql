-- Reverse of 000003_p2_registration. Drops the registration domain only; the
-- P1 identity, audit and session objects are left in place.
--
-- DESTRUCTIVE: this drops legal entities, branches, groups, members,
-- memberships, consent records and authority records with every row in them.
-- There is no export step. Never run it on staging or production once real
-- member data exists; it is for throwaway development and test databases only.
-- The deploy pipeline applies *.up.sql files exclusively and has no down path.

BEGIN;

-- Tables first: dropping a table removes its policies and triggers, which
-- depend on the scope helper functions. Dropping the functions first fails with
-- "cannot drop function ... because other objects depend on it".
DROP TABLE IF EXISTS pamoja.authority_record;
DROP TABLE IF EXISTS pamoja.consent_record;
DROP TABLE IF EXISTS pamoja.membership;
DROP TABLE IF EXISTS pamoja.member;
DROP TABLE IF EXISTS pamoja.group_branch_history;
DROP TABLE IF EXISTS pamoja.groups;
DROP TABLE IF EXISTS pamoja.group_type;
DROP TABLE IF EXISTS pamoja.branch;
DROP TABLE IF EXISTS pamoja.legal_entity;

DROP FUNCTION IF EXISTS pamoja.groups_guard_transition();
DROP FUNCTION IF EXISTS pamoja.member_by_phone_hash(text);
DROP FUNCTION IF EXISTS pamoja.member_in_actor_scope(uuid);
DROP FUNCTION IF EXISTS pamoja.group_in_actor_scope(uuid);

DELETE FROM public.schema_migrations WHERE version = 3;

COMMIT;
