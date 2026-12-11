-- @verifies-requirement HALL-FR-CEM-010
-- @verifies-requirement HALL-FR-CEM-030
-- @verifies-requirement HALL-FR-CEM-040
-- @verifies-requirement HALL-FR-CEM-050
-- @verifies-requirement HALL-FR-CEM-060
-- @verifies-requirement HALL-FR-CEM-070
-- @verifies-requirement HALL-FR-CEM-080
-- @verifies-requirement HALL-FR-CEM-090
-- @verifies-requirement HALL-FR-CEM-100
-- @verifies-requirement HALL-FR-CEM-110
-- @verifies-requirement HALL-FR-CEM-120
-- @verifies-requirement HALL-FR-CEM-130
BEGIN;
SET LOCAL search_path = hall, hall_api, public, pg_catalog;
SET LOCAL hall.request_id = 'cemetery-test';
SET LOCAL hall.actor_id = 'test-clerk';
SET LOCAL hall.action = 'cemetery.create-plot';
SET LOCAL hall.roles = '["clerk"]';
SELECT no_plan();

INSERT INTO hall.contact (id, first_name, last_name) VALUES
  ('11111111-1111-4111-8111-111111111111', 'Jeanne', 'Martin'),
  ('22222222-2222-4222-8222-222222222222', 'Paul', 'Archivé');
UPDATE hall.contact SET archived_at = clock_timestamp() WHERE id = '22222222-2222-4222-8222-222222222222';

-- Access
SET LOCAL hall.roles = '["councillor"]';
SELECT lives_ok($$SELECT hall_api.list_cemetery_plots()$$, 'a councillor reads the cemetery');
SELECT throws_ok($$SELECT hall_api.create_cemetery_plot('{"reference":"X-1","kind":"inGround"}')$$, 'HV870', NULL, 'a councillor cannot create a plot');
SET LOCAL hall.roles = '["clerk"]';

-- Plots
CREATE TEMP TABLE plot_ids (name TEXT PRIMARY KEY, id UUID);
INSERT INTO plot_ids SELECT 'a1', (hall_api.create_cemetery_plot('{"reference":"A-1","section":"A","kind":"inGround","outline":{"type":"Polygon","coordinates":[[[5.9,46.6],[5.91,46.6],[5.91,46.61],[5.9,46.6]]]}}')->>'id')::uuid;
INSERT INTO plot_ids SELECT 'a2', (hall_api.create_cemetery_plot('{"reference":"A-2","section":"A","kind":"vault"}')->>'id')::uuid;
INSERT INTO plot_ids SELECT 'b1', (hall_api.create_cemetery_plot('{"reference":"B-1","section":"B","kind":"vault"}')->>'id')::uuid;
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='a1'))->>'status', 'free', 'a new plot is free');
SELECT throws_ok($$SELECT hall_api.create_cemetery_plot('{"reference":"a-1","kind":"inGround"}')$$, '23505', NULL, 'two active plots cannot share a reference');
SELECT throws_ok($$SELECT hall_api.create_cemetery_plot('{"reference":"C-1","kind":"columbarium"}')$$, '23514', NULL, 'only in-ground and vault plots exist');

-- Concessions
SELECT throws_ok(format($$SELECT hall_api.grant_cemetery_concession(%L, '{"holderContactId":"22222222-2222-4222-8222-222222222222","kind":"family","durationYears":30,"grantedOn":"2020-01-01"}')$$, (SELECT id FROM plot_ids WHERE name='a1')), 'HV888', NULL, 'an archived contact cannot hold a concession');
SELECT throws_ok(format($$SELECT hall_api.grant_cemetery_concession(%L, '{"holderContactId":"11111111-1111-4111-8111-111111111111","kind":"family","durationYears":20,"grantedOn":"2020-01-01"}')$$, (SELECT id FROM plot_ids WHERE name='a1')), '23514', NULL, 'a 20-year duration is refused');
SELECT is(
  hall_api.grant_cemetery_concession((SELECT id FROM plot_ids WHERE name='a1'), '{"holderContactId":"11111111-1111-4111-8111-111111111111","kind":"family","beneficiaries":"Les enfants","durationYears":15,"grantedOn":"2012-03-01","amountPaid":"350.00","deedNumber":"2012-07"}')#>>'{currentConcession,expiresOn}',
  '2027-03-01', 'the expiry is computed from the grant date and the duration');
SELECT throws_ok(format($$SELECT hall_api.grant_cemetery_concession(%L, '{"holderContactId":"11111111-1111-4111-8111-111111111111","kind":"individual","durationYears":30,"grantedOn":"2020-01-01"}')$$, (SELECT id FROM plot_ids WHERE name='a1')), 'HV878', NULL, 'a plot has at most one current concession');
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='a1'), '{"today":"2026-12-11"}')#>>'{currentConcession,expiryStatus}', 'expiringSoon', 'expiring within twelve months');
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='a1'), '{"today":"2025-01-01"}')#>>'{currentConcession,expiryStatus}', 'current', 'current before the last twelve months');
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='a1'), '{"today":"2028-06-01"}')#>>'{currentConcession,expiryStatus}', 'expiredRenewable', 'renewable up to two years after expiry');
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='a1'), '{"today":"2029-03-02"}')#>>'{currentConcession,expiryStatus}', 'reclaimable', 'reclaimable more than two years after expiry');
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='a1'), '{"today":"2029-03-02"}')->>'status', 'expired', 'the plot shows the expired concession');
SELECT ok(jsonb_array_length(hall_api.list_cemetery_expiries('{"today":"2026-12-11"}')) = 1, 'the expiry list holds the expiring concession');
SELECT throws_ok(format($$SELECT hall_api.archive_cemetery_plot(%L, 1)$$, (SELECT id FROM plot_ids WHERE name='a1')), 'HV874', NULL, 'a plot with a current concession cannot be archived');

-- Renewal
CREATE TEMP TABLE concession_ids (name TEXT PRIMARY KEY, id UUID);
INSERT INTO concession_ids SELECT 'first', (hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='a1'))#>>'{currentConcession,id}')::uuid;
SELECT is(
  hall_api.renew_cemetery_concession((SELECT id FROM concession_ids WHERE name='first'), 1, '{"holderContactId":"11111111-1111-4111-8111-111111111111","kind":"family","durationYears":30,"amountPaid":"900.00"}')#>>'{currentConcession,grantedOn}',
  '2027-03-01', 'the renewal takes effect at the previous expiry');
SELECT is((SELECT end_reason FROM hall.cemetery_concession WHERE id=(SELECT id FROM concession_ids WHERE name='first')), 'renewed', 'the previous concession ends as renewed');
SELECT is((SELECT ended_on FROM hall.cemetery_concession WHERE id=(SELECT id FROM concession_ids WHERE name='first')), '2027-03-01'::date, 'the previous concession ends at its expiry');
SELECT throws_ok(format($$SELECT hall_api.update_cemetery_concession(%L, 2, '{"holderContactId":"11111111-1111-4111-8111-111111111111","kind":"family","durationYears":15,"grantedOn":"2012-03-01"}')$$, (SELECT id FROM concession_ids WHERE name='first')), 'HV877', NULL, 'an ended concession cannot change');

-- Reclaim after expiry
SELECT hall_api.grant_cemetery_concession((SELECT id FROM plot_ids WHERE name='a2'), '{"holderContactId":"11111111-1111-4111-8111-111111111111","kind":"individual","durationYears":10,"grantedOn":"2000-01-01"}');
INSERT INTO concession_ids SELECT 'expired', (hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='a2'))#>>'{currentConcession,id}')::uuid;
SELECT throws_ok(format($$SELECT hall_api.renew_cemetery_concession(%L, 1, '{"holderContactId":"11111111-1111-4111-8111-111111111111","kind":"individual","durationYears":10}')$$, (SELECT id FROM concession_ids WHERE name='expired')), 'HV879', NULL, 'renewal is closed two years after expiry');
SELECT throws_ok(format($$SELECT hall_api.reclaim_cemetery_concession_after_expiry(%L, 1, '2011-06-01')$$, (SELECT id FROM concession_ids WHERE name='expired')), 'HV886', NULL, 'the order comes more than two years after expiry');
SELECT is(hall_api.reclaim_cemetery_concession_after_expiry((SELECT id FROM concession_ids WHERE name='expired'), 1, '2026-11-02')->>'status', 'free', 'the reclaimed plot is free again');
SELECT is((SELECT end_reason FROM hall.cemetery_concession WHERE id=(SELECT id FROM concession_ids WHERE name='expired')), 'reclaimedAfterExpiry', 'the concession ends as reclaimed after expiry');

-- Burials
SELECT throws_ok(format($$SELECT hall_api.record_cemetery_burial(%L, '{"lastName":"Dupont","diedOn":"2010-05-02","buriedOn":"2010-05-01"}')$$, (SELECT id FROM plot_ids WHERE name='b1')), '23514', NULL, 'a burial cannot precede the death');
SELECT is(jsonb_array_length(hall_api.record_cemetery_burial((SELECT id FROM plot_ids WHERE name='b1'), '{"lastName":"Dupont","firstName":"Louis","bornOn":"1930-02-01","diedOn":"2010-05-02","buriedOn":"2010-05-06"}')->'burials'), 1, 'a deceased person is recorded in the plot');

-- Abandonment reclaim
SELECT hall_api.grant_cemetery_concession((SELECT id FROM plot_ids WHERE name='b1'), '{"holderContactId":"11111111-1111-4111-8111-111111111111","kind":"family","grantedOn":"1980-04-01"}');
INSERT INTO concession_ids SELECT 'perpetual', (hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='b1'))#>>'{currentConcession,id}')::uuid;
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='b1'), '{"today":"2090-01-01"}')#>>'{currentConcession,expiryStatus}', 'current', 'a perpetual concession never expires');
SELECT throws_ok(format($$SELECT hall_api.renew_cemetery_concession(%L, 1, '{"holderContactId":"11111111-1111-4111-8111-111111111111","kind":"family"}')$$, (SELECT id FROM concession_ids WHERE name='perpetual')), 'HV879', NULL, 'a perpetual concession is not renewed');
SELECT throws_ok(format($$SELECT hall_api.open_cemetery_abandonment_reclaim(%L, 1, '2019-01-01')$$, (SELECT id FROM concession_ids WHERE name='perpetual')), 'HV886', NULL, 'the last burial must be more than ten years old');
SELECT throws_ok(format($$SELECT hall_api.open_cemetery_abandonment_reclaim(%L, 1, '2008-01-01')$$, (SELECT id FROM concession_ids WHERE name='perpetual')), 'HV886', NULL, 'the concession must be more than thirty years old');
SELECT is(hall_api.open_cemetery_abandonment_reclaim((SELECT id FROM concession_ids WHERE name='perpetual'), 1, '2026-01-15')->>'status', 'reclaiming', 'the first report opens the reclaim');
SELECT throws_ok(format($$SELECT hall_api.open_cemetery_abandonment_reclaim(%L, 1, '2026-02-15')$$, (SELECT id FROM concession_ids WHERE name='perpetual')), 'HV887', NULL, 'a concession has at most one open reclaim');
CREATE TEMP TABLE reclaim_ids (name TEXT PRIMARY KEY, id UUID);
INSERT INTO reclaim_ids SELECT 'abandonment', id FROM hall.cemetery_reclaim WHERE concession=(SELECT id FROM concession_ids WHERE name='perpetual');
SELECT throws_ok(format($$SELECT hall_api.record_cemetery_reclaim_step(%L, 1, '{"step":"order","date":"2030-01-01"}')$$, (SELECT id FROM reclaim_ids)), 'HV885', NULL, 'the order cannot precede the second report');
SELECT throws_ok(format($$SELECT hall_api.record_cemetery_reclaim_step(%L, 1, '{"step":"secondReport","date":"2028-12-31"}')$$, (SELECT id FROM reclaim_ids)), 'HV885', NULL, 'the second report comes three years after the first');
SELECT lives_ok(format($$SELECT hall_api.record_cemetery_reclaim_step(%L, 1, '{"step":"secondReport","date":"2029-01-15"}')$$, (SELECT id FROM reclaim_ids)), 'the second report is recorded');
SELECT throws_ok(format($$SELECT hall_api.record_cemetery_reclaim_step(%L, 2, '{"step":"councilDecision","councilDecisionId":"33333333-3333-4333-8333-333333333333"}')$$, (SELECT id FROM reclaim_ids)), 'HV889', NULL, 'the deliberation is a council decision recorded in Hall');
SET LOCAL session_replication_role = replica;
INSERT INTO hall.council_decision (id, ballot, content, version, created_at, updated_at)
VALUES ('44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555', 'Reprise des concessions abandonnées', 1, '2029-06-10T18:00:00Z', '2029-06-10T18:00:00Z');
SET LOCAL session_replication_role = origin;
SELECT lives_ok(format($$SELECT hall_api.record_cemetery_reclaim_step(%L, 2, '{"step":"councilDecision","councilDecisionId":"44444444-4444-4444-8444-444444444444"}')$$, (SELECT id FROM reclaim_ids)), 'the deliberation is recorded');
SELECT throws_ok(format($$SELECT hall_api.record_cemetery_reclaim_step(%L, 3, '{"step":"order","date":"2029-06-01"}')$$, (SELECT id FROM reclaim_ids)), 'HV885', NULL, 'the order follows the deliberation');
SELECT is(hall_api.record_cemetery_reclaim_step((SELECT id FROM reclaim_ids), 3, '{"step":"order","date":"2029-07-01"}')->>'status', 'free', 'the order frees the plot');
SELECT is((SELECT end_reason FROM hall.cemetery_concession WHERE id=(SELECT id FROM concession_ids WHERE name='perpetual')), 'reclaimedForAbandonment', 'the concession ends as reclaimed for abandonment');
SELECT throws_ok(format($$SELECT hall_api.cancel_cemetery_reclaim(%L, 4, '2029-08-01', 'Tombe remise en état')$$, (SELECT id FROM reclaim_ids)), 'HV884', NULL, 'a completed reclaim no longer changes');

-- Cancellation
SELECT hall_api.grant_cemetery_concession((SELECT id FROM plot_ids WHERE name='a2'), '{"holderContactId":"11111111-1111-4111-8111-111111111111","kind":"family","grantedOn":"1970-01-01"}');
INSERT INTO concession_ids SELECT 'cancelled', (hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='a2'))#>>'{currentConcession,id}')::uuid;
SELECT hall_api.open_cemetery_abandonment_reclaim((SELECT id FROM concession_ids WHERE name='cancelled'), 1, '2026-01-15');
SELECT is(
  hall_api.cancel_cemetery_reclaim((SELECT id FROM hall.cemetery_reclaim WHERE concession=(SELECT id FROM concession_ids WHERE name='cancelled')), 1, '2026-06-01', 'Tombe remise en état')->>'status',
  'conceded', 'a cancelled reclaim leaves the concession current');

-- Relinquishment and archive
SELECT is(hall_api.relinquish_cemetery_concession((SELECT id FROM concession_ids WHERE name='cancelled'), 1, '2026-12-01')->>'status', 'free', 'a relinquished concession frees the plot');
SELECT ok((hall_api.archive_cemetery_plot((SELECT id FROM plot_ids WHERE name='a2'), (SELECT version FROM hall.cemetery_plot WHERE id=(SELECT id FROM plot_ids WHERE name='a2')))->>'archived')::boolean, 'a free plot is archived');
SELECT throws_ok(format($$SELECT hall_api.record_cemetery_burial(%L, '{"lastName":"Durand","diedOn":"2026-01-01","buriedOn":"2026-01-05"}')$$, (SELECT id FROM plot_ids WHERE name='a2')), 'HV873', NULL, 'an archived plot receives no new deceased person');
SELECT lives_ok($$SELECT hall_api.create_cemetery_plot('{"reference":"A-2","kind":"inGround"}')$$, 'an archived reference can be reused');

SELECT * FROM finish();
ROLLBACK;
