-- @verifies-requirement HALL-FR-CAL-250
-- @verifies-requirement HALL-FR-CAL-260
-- @verifies-requirement HALL-FR-CAL-270
BEGIN;
SET LOCAL search_path = hall, public;
SELECT no_plan();

SELECT set_config('hall.request_id', gen_random_uuid()::text, true);
SELECT set_config('hall.action', 'todo.create', true);
SELECT set_config('hall.roles', '["administrator"]', true);
SELECT set_config('hall.contact_id', '', true);
SELECT set_config('hall.actor_id', hall_api.create_app_user('todo-admin@example.test', 'Admin Mairie', 'unused', NULL, ARRAY['administrator']) ->> 'id', true);

CREATE TEMP TABLE todo_fixture (
  admin_actor TEXT,
  alice_contact UUID,
  bob_contact UUID,
  alice_actor TEXT,
  bob_actor TEXT,
  business_id UUID,
  meeting_id UUID,
  todo_one JSONB,
  todo_two JSONB
);

WITH
  alice AS (
    INSERT INTO hall.contact (first_name, last_name, email)
    VALUES ('Alice', 'Durand', 'alice@example.test')
    RETURNING id
  ),
  bob AS (
    INSERT INTO hall.contact (first_name, last_name, email)
    VALUES ('Bob', 'Martin', 'bob@example.test')
    RETURNING id
  ),
  term AS (
    INSERT INTO hall.council_term (expected_member_count, started_on)
    VALUES (5, DATE '2026-03-01')
    RETURNING id
  ),
  members AS (
    INSERT INTO hall.council_member (contact, council_term, role, term_started_on)
    SELECT alice.id, term.id, 'councillor'::hall.council_role, DATE '2026-03-01' FROM alice, term
    UNION ALL
    SELECT bob.id, term.id, 'councillor'::hall.council_role, DATE '2026-03-01' FROM bob, term
    RETURNING id
  ),
  biz AS (
    SELECT (hall_api.create_council_business('conseil', 'Voirie Nord', 'Rapport', '') ->> 'id')::uuid AS id
  ),
  mtg AS (
    SELECT (hall_api.provision_initial_council_meeting() ->> 'id')::uuid AS id
  )
INSERT INTO todo_fixture (admin_actor, alice_contact, bob_contact, alice_actor, bob_actor, business_id, meeting_id)
SELECT
  current_setting('hall.actor_id'),
  alice.id,
  bob.id,
  hall_api.create_app_user('alice-todo@example.test', 'Alice Durand', 'unused', alice.id, ARRAY['councillor']) ->> 'id',
  hall_api.create_app_user('bob-todo@example.test', 'Bob Martin', 'unused', bob.id, ARRAY['councillor']) ->> 'id',
  biz.id,
  mtg.id
FROM alice, bob, biz, mtg;

SELECT throws_ok(
  $$SELECT hall_api.create_agenda_todo('{"title":"   "}'::jsonb)$$,
  '23514',
  NULL,
  'blank title is rejected by constraint'
);

UPDATE todo_fixture
SET todo_one = hall_api.create_agenda_todo(
  jsonb_build_object(
    'title', 'Transmettre le dossier en préfecture',
    'dueDate', '2026-12-15',
    'assigneeContactId', alice_contact,
    'councilBusinessId', business_id,
    'councilMeetingId', meeting_id,
    'notesMarkdown', 'Joindre la délibération signée'
  )
);

SELECT is((SELECT (todo_one ->> 'version')::int FROM todo_fixture), 1, 'new task starts at version 1');
SELECT is((SELECT todo_one ->> 'status' FROM todo_fixture), 'open', 'new task starts open');
SELECT is((SELECT todo_one #>> '{assignee,name}' FROM todo_fixture), 'Alice Durand', 'assignee contact is projected');
SELECT is((SELECT todo_one #>> '{councilBusiness,title}' FROM todo_fixture), 'Voirie Nord', 'linked business is projected');
SELECT is((SELECT (todo_one #>> '{councilMeeting,number}')::int FROM todo_fixture), 1, 'linked meeting is projected');
SELECT is((SELECT todo_one #>> '{createdBy,displayName}' FROM todo_fixture), 'Admin Mairie', 'creator display name is resolved from app_user');

SELECT throws_ok(
  format(
    'SELECT hall_api.update_agenda_todo(%L::uuid, 99, %L::jsonb)',
    (SELECT todo_one ->> 'id' FROM todo_fixture),
    '{"title":"Concurrent"}'
  ),
  'HV860',
  'Agenda todo has changed',
  'stale optimistic-lock version is rejected'
);

UPDATE todo_fixture
SET todo_one = hall_api.complete_agenda_todo((todo_one ->> 'id')::uuid, 1);

SELECT is((SELECT todo_one ->> 'status' FROM todo_fixture), 'completed', 'complete sets status to completed');
SELECT ok((SELECT todo_one ->> 'completedAt' IS NOT NULL FROM todo_fixture), 'complete stamps completedAt on server');
SELECT is((SELECT todo_one #>> '{completedBy,displayName}' FROM todo_fixture), 'Admin Mairie', 'complete records actor display name');
SELECT is((SELECT (todo_one ->> 'version')::int FROM todo_fixture), 2, 'complete increments version');

SELECT throws_ok(
  format('SELECT hall_api.complete_agenda_todo(%L::uuid, 2)', (SELECT todo_one ->> 'id' FROM todo_fixture)),
  'HV862',
  'Agenda todo is already completed',
  'completing an already completed task fails with HV862'
);

UPDATE todo_fixture
SET todo_one = hall_api.reopen_agenda_todo((todo_one ->> 'id')::uuid, 2);

SELECT is((SELECT todo_one ->> 'status' FROM todo_fixture), 'open', 'reopen returns task to open');
SELECT ok((SELECT todo_one -> 'completedAt' = 'null'::jsonb FROM todo_fixture), 'reopen clears completedAt');
SELECT ok((SELECT todo_one -> 'completedBy' = 'null'::jsonb FROM todo_fixture), 'reopen clears completedBy');
SELECT is((SELECT (todo_one ->> 'version')::int FROM todo_fixture), 3, 'reopen increments version');

UPDATE todo_fixture
SET todo_two = hall_api.create_agenda_todo('{"title":"Tâche sans date"}'::jsonb);

SELECT is(
  (SELECT jsonb_agg(item ->> 'title') FROM jsonb_array_elements(hall_api.list_agenda_todos('{}'::jsonb)) item),
  '["Transmettre le dossier en préfecture","Tâche sans date"]'::jsonb,
  'dated open tasks sort before undated tasks'
);

SELECT is(
  jsonb_array_length(hall_api.list_agenda_todos(jsonb_build_object('businessId', (SELECT business_id FROM todo_fixture)))),
  1,
  'filtering by businessId returns only attached tasks'
);

SELECT is(
  jsonb_array_length(hall_api.list_agenda_todos('{"status":"overdue","today":"2026-12-20"}'::jsonb)),
  1,
  'overdue filter matches open tasks with dueDate before today'
);

-- RBAC: Bob (other councillor) cannot manage Alice-assigned task created by admin
SELECT set_config('hall.roles', '["councillor"]', true);
SELECT set_config('hall.actor_id', (SELECT bob_actor FROM todo_fixture), true);
SELECT set_config('hall.contact_id', (SELECT bob_contact::text FROM todo_fixture), true);

SELECT ok(hall.allows('todo.create', NULL), 'councillor can create shared tasks');
SELECT ok(NOT hall.allows('todo.update', jsonb_build_object('todoId', (SELECT todo_one ->> 'id' FROM todo_fixture))), 'other councillor cannot update task');
SELECT throws_ok(
  format('SELECT hall_api.complete_agenda_todo(%L::uuid, 3)', (SELECT todo_one ->> 'id' FROM todo_fixture)),
  'HV614',
  'Todo action is not authorized',
  'other councillor is refused when completing task'
);

-- RBAC: Alice (assigned councillor) CAN manage the task via todoAuthorOrAssignee
SELECT set_config('hall.actor_id', (SELECT alice_actor FROM todo_fixture), true);
SELECT set_config('hall.contact_id', (SELECT alice_contact::text FROM todo_fixture), true);

SELECT ok(hall.allows('todo.update', jsonb_build_object('todoId', (SELECT todo_one ->> 'id' FROM todo_fixture))), 'assigned councillor can update task');
UPDATE todo_fixture
SET todo_one = hall_api.complete_agenda_todo((todo_one ->> 'id')::uuid, 3);
SELECT is((SELECT todo_one #>> '{completedBy,displayName}' FROM todo_fixture), 'Alice Durand', 'assigned councillor completes task');

-- Deleting linked council_business sets council_business_id to NULL without deleting the task
SELECT set_config('hall.roles', '["administrator"]', true);
SELECT set_config('hall.actor_id', (SELECT admin_actor FROM todo_fixture), true);
SELECT set_config('hall.contact_id', '', true);
SELECT hall_api.delete_council_business((SELECT business_id FROM todo_fixture));
SELECT is(
  (SELECT hall_api.open_agenda_todo((SELECT (todo_one ->> 'id')::uuid FROM todo_fixture)) -> 'councilBusinessId'),
  'null'::jsonb,
  'deleting council business clears councilBusinessId without deleting task'
);

-- Permanent deletion
SELECT ok(
  hall_api.delete_agenda_todo((SELECT (todo_one ->> 'id')::uuid FROM todo_fixture), 4),
  'delete_agenda_todo permanently removes task'
);
SELECT ok(
  hall_api.open_agenda_todo((SELECT (todo_one ->> 'id')::uuid FROM todo_fixture)) IS NULL,
  'deleted task is no longer returned'
);

-- Migration marker idempotency
SELECT ok(
  EXISTS (SELECT FROM hall_meta.data_migration WHERE name = 'todo-authorization-defaults'),
  'fresh installation records todo-authorization-defaults marker'
);
DELETE FROM hall.authorization_grant WHERE role = 'councillor' AND access = 'todo.manage';
\ir ../../migrations/013-todo-authorization-defaults.sql
SELECT ok(
  NOT EXISTS (SELECT FROM hall.authorization_grant WHERE role = 'councillor' AND access = 'todo.manage'),
  'migration preserves administrator revocation when already recorded'
);
DELETE FROM hall_meta.data_migration WHERE name = 'todo-authorization-defaults';
\ir ../../migrations/013-todo-authorization-defaults.sql
SELECT ok(
  EXISTS (SELECT FROM hall.authorization_grant WHERE role = 'councillor' AND access = 'todo.manage' AND condition = 'todoAuthorOrAssignee'),
  'migration installs defaults once on an older database'
);

SELECT * FROM finish();
ROLLBACK;
