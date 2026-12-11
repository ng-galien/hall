-- @verifies-requirement HALL-TR-CEM-010
BEGIN;
SET LOCAL search_path = hall, public;
SELECT no_plan();

SELECT ok(
  EXISTS (SELECT FROM hall_meta.data_migration WHERE name = 'cemetery-authorization-defaults'),
  'fresh installation records cemetery-authorization-defaults marker'
);
DELETE FROM hall.authorization_grant WHERE role = 'clerk' AND access = 'cemetery.manage';
\ir ../../migrations/014-cemetery-authorization-defaults.sql
SELECT ok(
  NOT EXISTS (SELECT FROM hall.authorization_grant WHERE role = 'clerk' AND access = 'cemetery.manage'),
  'migration preserves administrator revocation when already recorded'
);
DELETE FROM hall.authorization_grant WHERE access = 'cemetery.manage';
DELETE FROM hall_meta.data_migration WHERE name = 'cemetery-authorization-defaults';
\ir ../../migrations/014-cemetery-authorization-defaults.sql
SELECT set_eq(
  $$SELECT role, condition FROM hall.authorization_grant WHERE access = 'cemetery.manage'$$,
  $$VALUES ('administrator', 'always'), ('clerk', 'always')$$,
  'migration installs cemetery.manage for administrator and clerk on an older database'
);
SELECT ok(
  EXISTS (SELECT FROM hall_meta.data_migration WHERE name = 'cemetery-authorization-defaults'),
  'migration records cemetery-authorization-defaults marker'
);

SELECT * FROM finish();
ROLLBACK;
