-- @verifies-requirement HALL-FR-CEM-010
-- @verifies-requirement HALL-FR-CEM-020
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
-- @verifies-requirement HALL-FR-CEM-150
-- @verifies-requirement HALL-FR-CEM-160
-- @verifies-requirement HALL-FR-CEM-170
-- @verifies-requirement HALL-FR-CEM-180
-- @verifies-requirement HALL-FR-CEM-190
-- @verifies-requirement HALL-FR-CEM-200
BEGIN;
SET LOCAL search_path = hall, hall_api, public, pg_catalog;
SET LOCAL hall.request_id = 'cemetery-test';
SET LOCAL hall.actor_id = 'test-clerk';
SET LOCAL hall.action = 'cemetery.create-plot';
SET LOCAL hall.roles = '["clerk"]';
SELECT no_plan();

INSERT INTO hall.contact (id, first_name, last_name) VALUES
  ('11111111-1111-4111-8111-111111111111', 'Jeanne', 'Exemple'),
  ('22222222-2222-4222-8222-222222222222', 'Paul', 'Archivé');
UPDATE hall.contact SET archived_at = clock_timestamp() WHERE id = '22222222-2222-4222-8222-222222222222';

CREATE TEMP TABLE plot_ids (name TEXT PRIMARY KEY, id UUID);
CREATE TEMP TABLE concession_ids (name TEXT PRIMARY KEY, id UUID);
CREATE TEMP TABLE reclaim_ids (name TEXT PRIMARY KEY, id UUID);

-- Access
SET LOCAL hall.roles = '["councillor"]';
SELECT lives_ok($$SELECT hall_api.list_cemetery_plots()$$, 'a councillor reads the cemetery');
SELECT lives_ok($$SELECT hall_api.cemetery_plan()$$, 'a councillor reads the plan');
SELECT throws_ok($$SELECT hall_api.create_cemetery_plot('{"reference":"X-1"}')$$, 'HV870', NULL, 'a councillor cannot create a plot');
SELECT throws_ok($$SELECT hall_api.import_cemetery_survey('{"plots":[]}')$$, 'HV870', NULL, 'a councillor cannot import a survey');
SELECT throws_ok($$SELECT hall_api.calibrate_cemetery_plan(0, '[]')$$, 'HV870', NULL, 'a councillor cannot calibrate the plan');
SET LOCAL hall.roles = '["clerk"]';

-- Survey import
SELECT is(
  hall_api.import_cemetery_survey($${
    "plots": [
      {"reference":"1","handwrittenNumber":"","planName":"Famille Aubépine","mention":"","recordedState":"unidentified","places":null,"outline":{"type":"Polygon","coordinates":[[[100,400],[180,400],[180,520],[100,520],[100,400]]]}},
      {"reference":"2","handwrittenNumber":"","planName":"","mention":"LIBRE","recordedState":"free","places":null,"outline":{"type":"Polygon","coordinates":[[[190,400],[270,400],[270,520],[190,520],[190,400]]]}},
      {"reference":"3","handwrittenNumber":"","planName":"Famille Bouleau","mention":"2 places","recordedState":"unidentified","places":2,"outline":{"type":"Polygon","coordinates":[[[280,400],[360,400],[360,520],[280,520],[280,400]]]}},
      {"reference":"4","handwrittenNumber":"","planName":"","mention":"Reprise","recordedState":"reclaimed","places":null,"outline":{"type":"Polygon","coordinates":[[[370,400],[450,400],[450,520],[370,520],[370,400]]]}},
      {"reference":"60-E","handwrittenNumber":"","planName":"Famille Châtaignier","mention":"","recordedState":"unidentified","places":null,"outline":{"type":"Polygon","coordinates":[[[100,600],[180,600],[180,720],[100,720],[100,600]]]}},
      {"reference":"60-M","handwrittenNumber":"","planName":"","mention":"","recordedState":"unidentified","places":null,"outline":{"type":"Polygon","coordinates":[[[190,600],[270,600],[270,720],[190,720],[190,600]]]}},
      {"reference":"73","handwrittenNumber":"60","planName":"Famille Érable","mention":"","recordedState":"unidentified","places":null,"outline":{"type":"Polygon","coordinates":[[[280,600],[360,600],[360,720],[280,720],[280,600]]]}},
      {"reference":"600","handwrittenNumber":"","planName":"","mention":"LIBRE","recordedState":"free","places":null,"outline":{"type":"Polygon","coordinates":[[[370,600],[450,600],[450,720],[370,720],[370,600]]]}}
    ],
    "landmarks": [
      {"kind":"building","name":"Église","outline":{"type":"Polygon","coordinates":[[[600,300],[800,300],[800,500],[600,500],[600,300]]]}},
      {"kind":"wall","name":"","outline":{"type":"Polygon","coordinates":[[[50,350],[60,350],[60,800],[50,800],[50,350]]]}}
    ]
  }$$),
  '{"created": 8, "updated": 0, "unchanged": 0, "landmarks": 2}'::jsonb,
  'the survey creates every plot and its landmarks'
);
INSERT INTO plot_ids SELECT reference, id FROM hall.cemetery_plot;
SELECT is((SELECT count(*) FROM hall.cemetery_landmark)::integer, 2, 'the church and the wall are recorded');
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='1'))->>'status', 'unidentified', 'a surveyed plot without mention is to identify');
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='2'))->>'status', 'free', 'a plot marked LIBRE is free');
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='4'))->>'status', 'reclaimed', 'a plot marked Reprise is reclaimed');
SELECT is((hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='3'))->>'places')::integer, 2, 'the number of places is kept');
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='73'))->>'handwrittenNumber', '60', 'the handwritten number is kept beside the printed one');
SELECT ok(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='1'))->'kind' = 'null'::jsonb, 'a surveyed plot has no kind until known');

UPDATE hall.cemetery_plot SET recorded_state = 'commonGround' WHERE id = (SELECT id FROM plot_ids WHERE name='1');
SELECT is(
  hall_api.import_cemetery_survey($${
    "plots": [
      {"reference":"1","handwrittenNumber":"","planName":"Famille Aubépine","mention":"","recordedState":"unidentified","outline":{"type":"Polygon","coordinates":[[[100,400],[180,400],[180,520],[100,520],[100,400]]]}},
      {"reference":"2","handwrittenNumber":"12","planName":"","mention":"LIBRE","recordedState":"free","outline":{"type":"Polygon","coordinates":[[[190,400],[270,400],[270,520],[190,520],[190,400]]]}},
      {"reference":"5","handwrittenNumber":"","planName":"","mention":"","recordedState":"unidentified","outline":{"type":"Polygon","coordinates":[[[460,400],[540,400],[540,520],[460,520],[460,400]]]}}
    ]
  }$$),
  '{"created": 1, "updated": 1, "unchanged": 1, "landmarks": null}'::jsonb,
  'a second import creates the new plots, updates the changed ones and keeps the others'
);
INSERT INTO plot_ids SELECT reference, id FROM hall.cemetery_plot WHERE reference = '5';
SELECT is((SELECT count(*) FROM hall.cemetery_plot WHERE reference = '1')::integer, 1, 'a second import creates no duplicate');
SELECT is((SELECT recorded_state FROM hall.cemetery_plot WHERE reference = '1'), 'commonGround', 'a second import keeps the recorded state');
SELECT is((SELECT count(*) FROM hall.cemetery_landmark)::integer, 2, 'a survey without landmarks keeps them');

-- Plan and calibration
SELECT is(jsonb_array_length(hall_api.cemetery_plan()->'landmarks'), 2, 'the plan carries its landmarks');
SELECT is((hall_api.cemetery_plan()#>>'{calibration,version}')::integer, 0, 'an uncalibrated plan has no control points');
SELECT is(
  (hall_api.calibrate_cemetery_plan(0, '[{"plan":[100,400],"map":[6.001,46.701]},{"plan":[800,500],"map":[6.003,46.700]}]')#>>'{calibration,version}')::integer,
  1, 'the clerk records control points');
SELECT throws_ok($$SELECT hall_api.calibrate_cemetery_plan(0, '[]')$$, 'HV894', NULL, 'a stale calibration is refused');

-- Plots by hand
SELECT throws_ok($$SELECT hall_api.create_cemetery_plot('{"reference":"1"}')$$, '23505', NULL, 'two active plots cannot share a printed number');
SELECT throws_ok($$SELECT hall_api.create_cemetery_plot('{"reference":"C-1","kind":"columbarium"}')$$, '23514', NULL, 'only in-ground and vault plots exist');
INSERT INTO plot_ids SELECT 'a2', (hall_api.create_cemetery_plot('{"reference":"A-2","kind":"vault","recordedState":"free"}')->>'id')::uuid;
INSERT INTO plot_ids SELECT 'b1', (hall_api.create_cemetery_plot('{"reference":"B-1","kind":"vault"}')->>'id')::uuid;

-- Search
SELECT is(
  (SELECT jsonb_agg(value->>'reference' ORDER BY ordinality) FROM jsonb_array_elements(hall_api.search_cemetery_plots('60')) WITH ORDINALITY),
  '["73", "60-E", "60-M", "600"]'::jsonb,
  'the number 60 finds the handwritten 60 and both printed 60 first'
);
SELECT is(hall_api.search_cemetery_plots('chataignier')->0->>'reference', '60-E', 'the name on the plan is found without accents');
SELECT is(hall_api.search_cemetery_plots('libre')->0->>'reference', '2', 'the mention is found without case');

-- Partially known grave
SELECT is(
  hall_api.grant_cemetery_concession((SELECT id FROM plot_ids WHERE name='1'), '{"holderName":"Famille Aubépine","term":"unknown"}')#>>'{currentConcession,expiryStatus}',
  'undetermined', 'a concession without known date has an undetermined expiry');
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='1'))#>>'{currentConcession,holder,name}', 'Famille Aubépine', 'a holder known by name only');
SELECT ok(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='1'))#>'{currentConcession,holderContactId}' = 'null'::jsonb, 'the holder has no contact');
SELECT ok(
  hall_api.grant_cemetery_concession((SELECT id FROM plot_ids WHERE name='3'), '{"term":"fixed","durationYears":30}')#>'{currentConcession,holder}' = 'null'::jsonb,
  'an unknown holder is accepted');
SELECT is(
  jsonb_array_length(hall_api.record_cemetery_burial((SELECT id FROM plot_ids WHERE name='1'), '{"lastName":"Aubépine"}')->'burials'),
  1, 'a deceased person known by name only');
SELECT ok(
  (SELECT bool_or(value->>'expiryStatus' = 'undetermined') FROM jsonb_array_elements(hall_api.list_cemetery_expiries())),
  'the expiry list shows the undetermined concessions');
SELECT is(hall_api.search_cemetery_plots('aubepine')->0->>'reference', '1', 'a deceased person or a holder is found by name');
SELECT throws_ok(format($$SELECT hall_api.grant_cemetery_concession(%L, '{"holderContactId":"22222222-2222-4222-8222-222222222222","durationYears":30,"grantedOn":"2020-01-01"}')$$, (SELECT id FROM plot_ids WHERE name='5')), 'HV888', NULL, 'an archived contact cannot hold a concession');
SELECT throws_ok(format($$SELECT hall_api.grant_cemetery_concession(%L, '{"durationYears":20,"grantedOn":"2020-01-01"}')$$, (SELECT id FROM plot_ids WHERE name='5')), '23514', NULL, 'a 20-year duration is refused');
SELECT throws_ok(format($$SELECT hall_api.grant_cemetery_concession(%L, '{"term":"perpetual","durationYears":30}')$$, (SELECT id FROM plot_ids WHERE name='5')), '23514', NULL, 'a perpetual concession has no duration');

-- Expiry statuses
SELECT is(
  hall_api.grant_cemetery_concession((SELECT id FROM plot_ids WHERE name='5'), '{"holderContactId":"11111111-1111-4111-8111-111111111111","kind":"family","durationYears":15,"grantedOn":"2012-03-01","amountPaid":"350.00"}')#>>'{currentConcession,expiresOn}',
  '2027-03-01', 'the expiry is computed from the grant date and the duration');
SELECT throws_ok(format($$SELECT hall_api.grant_cemetery_concession(%L, '{"durationYears":30,"grantedOn":"2020-01-01"}')$$, (SELECT id FROM plot_ids WHERE name='5')), 'HV878', NULL, 'a plot has at most one current concession');
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='5'), '{"today":"2026-12-11"}')#>>'{currentConcession,expiryStatus}', 'expiringSoon', 'expiring within twelve months');
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='5'), '{"today":"2025-01-01"}')#>>'{currentConcession,expiryStatus}', 'current', 'current before the last twelve months');
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='5'), '{"today":"2028-06-01"}')#>>'{currentConcession,expiryStatus}', 'expiredRenewable', 'renewable up to two years after expiry');
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='5'), '{"today":"2029-03-02"}')#>>'{currentConcession,expiryStatus}', 'reclaimable', 'reclaimable more than two years after expiry');
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='5'), '{"today":"2029-03-02"}')->>'status', 'expired', 'the plot shows the expired concession');
SELECT throws_ok(format($$SELECT hall_api.archive_cemetery_plot(%L, 1)$$, (SELECT id FROM plot_ids WHERE name='5')), 'HV874', NULL, 'a plot with a current concession cannot be archived');

-- Renewal from an old register
SELECT hall_api.grant_cemetery_concession((SELECT id FROM plot_ids WHERE name='60-E'), '{"holderName":"Famille Châtaignier","kind":"family","durationYears":30,"grantedOn":"1966-05-10","deedNumber":"66-04"}');
INSERT INTO concession_ids SELECT 'c1966', (hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='60-E'))#>>'{currentConcession,id}')::uuid;
SELECT throws_ok(format($$SELECT hall_api.renew_cemetery_concession(%L, 1, '{"renewedOn":"1999-01-01","durationYears":30}')$$, (SELECT id FROM concession_ids WHERE name='c1966')), 'HV879', NULL, 'a renewal dated more than two years after the expiry is refused');
SELECT is(
  hall_api.renew_cemetery_concession((SELECT id FROM concession_ids WHERE name='c1966'), 1, '{"renewedOn":"1996-06-02","holderName":"Famille Châtaignier","durationYears":30}')#>>'{currentConcession,grantedOn}',
  '1996-05-10', 'a renewal of 1996 is entered and starts at the previous expiry');
INSERT INTO concession_ids SELECT 'c1996', (hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='60-E'))#>>'{currentConcession,id}')::uuid;
SELECT is(
  hall_api.renew_cemetery_concession((SELECT id FROM concession_ids WHERE name='c1996'), 1, '{"renewedOn":"2026-04-20","holderName":"Famille Châtaignier","durationYears":30}')#>>'{currentConcession,expiresOn}',
  '2056-05-10', 'the chain 1966, 1996, 2026 is entered as in the papers');
SELECT is((SELECT renews FROM hall.cemetery_concession WHERE plot=(SELECT id FROM plot_ids WHERE name='60-E') AND ended_on IS NULL), (SELECT id FROM concession_ids WHERE name='c1996'), 'each grant links to the concession it renews');
SELECT is((SELECT end_reason FROM hall.cemetery_concession WHERE id=(SELECT id FROM concession_ids WHERE name='c1966')), 'renewed', 'the previous concession ends as renewed');
SELECT throws_ok(format($$SELECT hall_api.update_cemetery_concession(%L, 2, '{"durationYears":15,"grantedOn":"1966-05-10"}')$$, (SELECT id FROM concession_ids WHERE name='c1966')), 'HV877', NULL, 'an ended concession cannot change');
SELECT throws_ok(format($$SELECT hall_api.renew_cemetery_concession(%L, 1, %L)$$, (SELECT id FROM hall.cemetery_concession WHERE plot=(SELECT id FROM plot_ids WHERE name='60-E') AND ended_on IS NULL), jsonb_build_object('renewedOn', CURRENT_DATE + 1, 'durationYears', 30)), 'HV879', NULL, 'a renewal is never dated in the future');
SELECT throws_ok(format($$SELECT hall_api.renew_cemetery_concession(%L, 1, '{"renewedOn":"2020-01-01","durationYears":30}')$$, (SELECT id FROM hall.cemetery_concession WHERE plot=(SELECT id FROM plot_ids WHERE name='1') AND ended_on IS NULL)), 'HV879', NULL, 'an unknown expiry requires the start date of the renewal');
SELECT is(
  hall_api.renew_cemetery_concession((SELECT id FROM hall.cemetery_concession WHERE plot=(SELECT id FROM plot_ids WHERE name='1') AND ended_on IS NULL), 1, '{"renewedOn":"2020-01-01","grantedOn":"2020-01-01","holderName":"Famille Aubépine","durationYears":30}')#>>'{currentConcession,expiresOn}',
  '2050-01-01', 'an unknown expiry renews from the given date');

-- Reclaim after expiry
SELECT hall_api.grant_cemetery_concession((SELECT id FROM plot_ids WHERE name='a2'), '{"holderContactId":"11111111-1111-4111-8111-111111111111","kind":"individual","durationYears":10,"grantedOn":"2000-01-01"}');
INSERT INTO concession_ids SELECT 'expired', (hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='a2'))#>>'{currentConcession,id}')::uuid;
SELECT throws_ok(format($$SELECT hall_api.reclaim_cemetery_concession_after_expiry(%L, 1, '2011-06-01')$$, (SELECT id FROM concession_ids WHERE name='expired')), 'HV886', NULL, 'the order comes more than two years after expiry');
SELECT is(hall_api.reclaim_cemetery_concession_after_expiry((SELECT id FROM concession_ids WHERE name='expired'), 1, '2015-11-02')->>'status', 'reclaimed', 'a reclaim ordered long ago is entered and the plot is reclaimed');
SELECT is((SELECT end_reason FROM hall.cemetery_concession WHERE id=(SELECT id FROM concession_ids WHERE name='expired')), 'reclaimedAfterExpiry', 'the concession ends as reclaimed after expiry');

-- Burials
SELECT throws_ok(format($$SELECT hall_api.record_cemetery_burial(%L, '{"lastName":"Exemple","diedOn":"1980-05-02","buriedOn":"1980-05-01"}')$$, (SELECT id FROM plot_ids WHERE name='b1')), '23514', NULL, 'a burial cannot precede the death');
SELECT is(jsonb_array_length(hall_api.record_cemetery_burial((SELECT id FROM plot_ids WHERE name='b1'), '{"lastName":"Exemple","firstName":"Louis","bornOn":"1900-02-01","diedOn":"1980-05-02","buriedOn":"1980-05-06"}')->'burials'), 1, 'a deceased person is recorded with dates');

-- Abandonment reclaim
SELECT hall_api.grant_cemetery_concession((SELECT id FROM plot_ids WHERE name='b1'), '{"holderContactId":"11111111-1111-4111-8111-111111111111","kind":"family","term":"perpetual","grantedOn":"1950-04-01"}');
INSERT INTO concession_ids SELECT 'perpetual', (hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='b1'))#>>'{currentConcession,id}')::uuid;
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='b1'), '{"today":"2090-01-01"}')#>>'{currentConcession,expiryStatus}', 'current', 'a perpetual concession never expires');
SELECT throws_ok(format($$SELECT hall_api.renew_cemetery_concession(%L, 1, '{"renewedOn":"2000-01-01"}')$$, (SELECT id FROM concession_ids WHERE name='perpetual')), 'HV879', NULL, 'a perpetual concession is not renewed');
SELECT throws_ok(format($$SELECT hall_api.open_cemetery_abandonment_reclaim(%L, 1, '{"firstReportOn":"1975-01-01"}')$$, (SELECT id FROM concession_ids WHERE name='perpetual')), 'HV886', NULL, 'the concession must be more than thirty years old');
SELECT throws_ok(format($$SELECT hall_api.open_cemetery_abandonment_reclaim(%L, 1, '{"firstReportOn":"1990-01-01"}')$$, (SELECT id FROM concession_ids WHERE name='perpetual')), 'HV886', NULL, 'the last burial must be more than ten years old');
UPDATE hall.cemetery_burial SET died_for_france = true WHERE plot = (SELECT id FROM plot_ids WHERE name='b1');
SELECT throws_ok(format($$SELECT hall_api.open_cemetery_abandonment_reclaim(%L, 1, '{"firstReportOn":"2022-01-10"}')$$, (SELECT id FROM concession_ids WHERE name='perpetual')), 'HV893', NULL, 'a perpetual concession holding a person who died for France is protected fifty years');
UPDATE hall.cemetery_burial SET died_for_france = false WHERE plot = (SELECT id FROM plot_ids WHERE name='b1');
UPDATE hall.cemetery_concession SET maintained_by_bequest = true WHERE id = (SELECT id FROM concession_ids WHERE name='perpetual');
SELECT throws_ok(format($$SELECT hall_api.open_cemetery_abandonment_reclaim(%L, 1, '{"firstReportOn":"2022-01-10"}')$$, (SELECT id FROM concession_ids WHERE name='perpetual')), 'HV890', NULL, 'a concession maintained under a legacy is not reclaimed');
UPDATE hall.cemetery_concession SET maintained_by_bequest = false WHERE id = (SELECT id FROM concession_ids WHERE name='perpetual');
SELECT hall_api.record_cemetery_burial((SELECT id FROM plot_ids WHERE name='b1'), '{"lastName":"Exemple","firstName":"Rose"}');
SELECT throws_ok(format($$SELECT hall_api.open_cemetery_abandonment_reclaim(%L, 1, '{"firstReportOn":"2022-01-10"}')$$, (SELECT id FROM concession_ids WHERE name='perpetual')), 'HV892', NULL, 'a burial without date requires the attestation');
SELECT is(hall_api.open_cemetery_abandonment_reclaim((SELECT id FROM concession_ids WHERE name='perpetual'), 1, '{"firstReportOn":"2022-01-10","burialDelayAttested":true}')->>'status', 'reclaiming', 'the first report opens the reclaim');
SELECT throws_ok(format($$SELECT hall_api.open_cemetery_abandonment_reclaim(%L, 1, '{"firstReportOn":"2022-02-15","burialDelayAttested":true}')$$, (SELECT id FROM concession_ids WHERE name='perpetual')), 'HV887', NULL, 'a plot has at most one open reclaim');
INSERT INTO reclaim_ids SELECT 'abandonment', id FROM hall.cemetery_reclaim WHERE concession=(SELECT id FROM concession_ids WHERE name='perpetual');
SELECT is(hall.cemetery_reclaim_step((SELECT r FROM hall.cemetery_reclaim r WHERE id=(SELECT id FROM reclaim_ids))), 'postingPending', 'the posting follows the report');
SELECT throws_ok(format($$SELECT hall_api.record_cemetery_reclaim_step(%L, 1, '{"step":"secondReport","date":"2023-06-01"}')$$, (SELECT id FROM reclaim_ids)), 'HV885', NULL, 'the second report cannot precede the posting');
SELECT throws_ok(format($$SELECT hall_api.record_cemetery_reclaim_step(%L, 1, '{"step":"posting","startedOn":"2022-01-19","certifiedOn":"2022-02-20"}')$$, (SELECT id FROM reclaim_ids)), 'HV885', NULL, 'the posting starts within eight days of the report');
SELECT throws_ok(format($$SELECT hall_api.record_cemetery_reclaim_step(%L, 1, '{"step":"posting","startedOn":"2022-01-12","certifiedOn":"2022-02-11"}')$$, (SELECT id FROM reclaim_ids)), 'HV885', NULL, 'the posting lasts one month');
SELECT lives_ok(format($$SELECT hall_api.record_cemetery_reclaim_step(%L, 1, '{"step":"posting","startedOn":"2022-01-12","certifiedOn":"2022-02-14"}')$$, (SELECT id FROM reclaim_ids)), 'the posting and its certificate are recorded');
SELECT throws_ok(format($$SELECT hall_api.record_cemetery_reclaim_step(%L, 2, '{"step":"secondReport","date":"2023-02-13"}')$$, (SELECT id FROM reclaim_ids)), 'HV885', NULL, 'the second report the day before one year after the certificate is refused');
SELECT lives_ok(format($$SELECT hall_api.record_cemetery_reclaim_step(%L, 2, '{"step":"secondReport","date":"2023-02-14"}')$$, (SELECT id FROM reclaim_ids)), 'the second report exactly one year after the certificate is recorded');
SELECT throws_ok(format($$SELECT hall_api.record_cemetery_reclaim_step(%L, 3, '{"step":"councilDecision","councilDecisionId":"33333333-3333-4333-8333-333333333333"}')$$, (SELECT id FROM reclaim_ids)), 'HV889', NULL, 'the deliberation is a council decision recorded in Hall');
SET LOCAL session_replication_role = replica;
INSERT INTO hall.council_decision_facts (ballot, facts) VALUES
  ('55555555-5555-4555-8555-555555555555', '{"meeting":{"startedAt":"2023-03-10T18:00:00Z"}}'),
  ('66666666-6666-4666-8666-666666666666', '{"meeting":{"scheduledAt":"2023-03-20T18:00:00Z"}}');
INSERT INTO hall.council_decision (id, ballot, content, version, created_at, updated_at) VALUES
  ('44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555', 'Reprise des concessions abandonnées', 1, '2023-06-10T18:00:00Z', '2023-06-10T18:00:00Z'),
  ('77777777-7777-4777-8777-777777777777', '66666666-6666-4666-8666-666666666666', 'Reprise des concessions abandonnées', 1, '2023-01-02T18:00:00Z', '2023-01-02T18:00:00Z');
SET LOCAL session_replication_role = origin;
SELECT throws_ok(format($$SELECT hall_api.record_cemetery_reclaim_step(%L, 3, '{"step":"councilDecision","councilDecisionId":"44444444-4444-4444-8444-444444444444"}')$$, (SELECT id FROM reclaim_ids)), 'HV885', NULL, 'a meeting held less than one month after the second report is refused, whatever the recording date');
SELECT lives_ok(format($$SELECT hall_api.record_cemetery_reclaim_step(%L, 3, '{"step":"councilDecision","councilDecisionId":"77777777-7777-4777-8777-777777777777"}')$$, (SELECT id FROM reclaim_ids)), 'a meeting held one month after the second report is accepted, whatever the recording date');
SELECT is(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='b1'))#>>'{reclaims,0,councilMeetingOn}', '2023-03-20', 'the reclaim shows the meeting date');
SELECT throws_ok(format($$SELECT hall_api.record_cemetery_reclaim_step(%L, 4, '{"step":"order","date":"2023-03-19"}')$$, (SELECT id FROM reclaim_ids)), 'HV885', NULL, 'the order follows the meeting');
SELECT is(hall_api.record_cemetery_reclaim_step((SELECT id FROM reclaim_ids), 4, '{"step":"order","date":"2023-04-01"}')->>'status', 'reclaimed', 'the order reclaims the plot');
SELECT is((SELECT end_reason FROM hall.cemetery_concession WHERE id=(SELECT id FROM concession_ids WHERE name='perpetual')), 'reclaimedForAbandonment', 'the concession ends as reclaimed for abandonment');
SELECT throws_ok(format($$SELECT hall_api.cancel_cemetery_reclaim(%L, 5, '2023-08-01', 'Tombe remise en état')$$, (SELECT id FROM reclaim_ids)), 'HV884', NULL, 'a completed reclaim no longer changes');

-- Grave without known act
SELECT hall_api.grant_cemetery_concession((SELECT id FROM plot_ids WHERE name='60-M'), '{"term":"unknown"}');
INSERT INTO concession_ids SELECT 'untitled', (hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='60-M'))#>>'{currentConcession,id}')::uuid;
SELECT throws_ok(format($$SELECT hall_api.open_cemetery_abandonment_reclaim(%L, 1, '{"firstReportOn":"2025-03-01"}')$$, (SELECT id FROM concession_ids WHERE name='untitled')), 'HV891', NULL, 'a grave without known act requires the act of notoriety');
SELECT is(
  hall_api.open_cemetery_abandonment_reclaim((SELECT id FROM concession_ids WHERE name='untitled'), 1, '{"firstReportOn":"2025-03-01","notorietyActOn":"2025-02-10"}')#>>'{reclaims,0,notorietyActOn}',
  '2025-02-10', 'the act of notoriety opens the reclaim of a grave without known act');
SELECT is(
  hall_api.cancel_cemetery_reclaim((SELECT id FROM hall.cemetery_reclaim WHERE concession=(SELECT id FROM concession_ids WHERE name='untitled')), 1, '2025-06-01', 'Tombe remise en état')->>'status',
  'conceded', 'a cancelled reclaim leaves the concession current');

-- Common ground
SELECT hall_api.record_cemetery_burial((SELECT id FROM plot_ids WHERE name='4'), '{"lastName":"Bœuf","firstName":"Marc","buriedOn":"2019-06-01"}');
SELECT is(hall_api.search_cemetery_plots('boeuf')->0->>'reference', '4', 'a ligature is found written in two letters');
UPDATE hall.cemetery_plot SET recorded_state = 'unidentified' WHERE id = (SELECT id FROM plot_ids WHERE name='4');
SELECT throws_ok(format($$SELECT hall_api.reclaim_cemetery_common_ground(%L, %s, '{"orderOn":"2024-06-02"}')$$, (SELECT id FROM plot_ids WHERE name='4'), (SELECT version FROM hall.cemetery_plot WHERE id=(SELECT id FROM plot_ids WHERE name='4'))), 'HV897', NULL, 'a plot to identify is not taken back as common ground');
UPDATE hall.cemetery_plot SET recorded_state = 'commonGround' WHERE id = (SELECT id FROM plot_ids WHERE name='4');
SELECT throws_ok(format($$SELECT hall_api.reclaim_cemetery_common_ground(%L, %s, '{"orderOn":"2024-01-01"}')$$, (SELECT id FROM plot_ids WHERE name='4'), (SELECT version FROM hall.cemetery_plot WHERE id=(SELECT id FROM plot_ids WHERE name='4'))), 'HV886', NULL, 'a common grave is taken back five years after the burial');
SELECT is(
  hall_api.reclaim_cemetery_common_ground((SELECT id FROM plot_ids WHERE name='4'), (SELECT version FROM hall.cemetery_plot WHERE id=(SELECT id FROM plot_ids WHERE name='4')), '{"orderOn":"2024-06-02"}')->>'status',
  'reclaimed', 'the order of the mayor takes the common grave back');
SELECT throws_ok(format($$SELECT hall_api.reclaim_cemetery_common_ground(%L, %s, '{"orderOn":"2024-06-02"}')$$, (SELECT id FROM plot_ids WHERE name='5'), (SELECT version FROM hall.cemetery_plot WHERE id=(SELECT id FROM plot_ids WHERE name='5'))), 'HV878', NULL, 'a conceded plot is not common ground');

-- Documents
SELECT is(
  hall_api.attach_cemetery_document((SELECT id FROM plot_ids WHERE name='2'), 'photo.jpg', 'image/jpeg', '\xffd8ffe0'::bytea)#>>'{documents,0,fullPath}',
  'Cimetière/Emplacement 2/photo.jpg', 'an attached photo becomes a document of the plot folder');
SELECT is(
  hall_api.attach_cemetery_document((SELECT id FROM plot_ids WHERE name='2'), 'photo.jpg', 'image/jpeg', '\xffd8ffe1'::bytea)#>>'{documents,1,name}',
  'photo (2).jpg', 'a second file of the same name is kept beside the first');
SELECT is(
  jsonb_array_length(hall_api.link_cemetery_document((SELECT id FROM plot_ids WHERE name='3'), (SELECT id FROM hall.resource WHERE full_path='Cimetière/Emplacement 2/photo.jpg'))->'documents'),
  1, 'an existing document is linked to another plot');
SELECT is(
  jsonb_array_length(hall_api.detach_cemetery_document((SELECT id FROM plot_ids WHERE name='3'), (SELECT id FROM hall.resource WHERE full_path='Cimetière/Emplacement 2/photo.jpg'))->'documents'),
  0, 'a document is detached from a plot');
SELECT ok(EXISTS (SELECT FROM hall.resource WHERE full_path='Cimetière/Emplacement 2/photo.jpg'), 'a detached document stays in the workspace');
SELECT throws_ok(format($$SELECT hall_api.attach_cemetery_document(%L, ' ', 'image/jpeg', '\x00'::bytea)$$, (SELECT id FROM plot_ids WHERE name='2')), 'HV896', NULL, 'a document needs a name');
SET LOCAL hall.roles = '["councillor"]';
SELECT throws_ok(format($$SELECT hall_api.attach_cemetery_document(%L, 'lettre.pdf', 'application/pdf', '\x25'::bytea)$$, (SELECT id FROM plot_ids WHERE name='2')), 'HV870', NULL, 'a councillor cannot attach a document');
SELECT is(jsonb_array_length(hall_api.open_cemetery_plot((SELECT id FROM plot_ids WHERE name='2'))->'documents'), 2, 'a councillor reads the documents of a plot');
SET LOCAL hall.roles = '["clerk"]';

-- Relinquishment and archive
SELECT is(hall_api.relinquish_cemetery_concession((SELECT id FROM concession_ids WHERE name='untitled'), 1, '2026-12-01')->>'status', 'free', 'a relinquished concession frees the plot');
SELECT ok((hall_api.archive_cemetery_plot((SELECT id FROM plot_ids WHERE name='a2'), (SELECT version FROM hall.cemetery_plot WHERE id=(SELECT id FROM plot_ids WHERE name='a2')))->>'archived')::boolean, 'a plot without current concession is archived');
SELECT throws_ok(format($$SELECT hall_api.record_cemetery_burial(%L, '{"lastName":"Exemple"}')$$, (SELECT id FROM plot_ids WHERE name='a2')), 'HV873', NULL, 'an archived plot receives no new deceased person');
SELECT lives_ok($$SELECT hall_api.create_cemetery_plot('{"reference":"A-2","kind":"inGround"}')$$, 'an archived printed number can be reused');

SELECT * FROM finish();
ROLLBACK;
