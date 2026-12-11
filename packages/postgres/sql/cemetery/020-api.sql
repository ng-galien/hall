-- @implements-requirement HALL-FR-CEM-130
CREATE FUNCTION hall.require_cemetery_action(action_name TEXT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  actor TEXT := nullif(current_setting('hall.actor_id', true), '');
BEGIN
  IF actor IS NULL OR NOT hall.allows(action_name, NULL) THEN
    RAISE EXCEPTION USING ERRCODE = 'HV870', MESSAGE = 'Cemetery action is not authorized';
  END IF;
  RETURN actor;
END
$function$;

ALTER FUNCTION hall.require_cemetery_action(TEXT) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.require_cemetery_action(TEXT) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-170
-- Search key: lower case without diacritics.
CREATE FUNCTION hall.cemetery_search_key(value TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $function$
  SELECT lower(translate(
    replace(replace(replace(replace(coalesce(value, ''), 'Œ', 'OE'), 'œ', 'oe'), 'Æ', 'AE'), 'æ', 'ae'),
    'ÀÁÂÃÄÅàáâãäåÇçÈÉÊËèéêëÌÍÎÏìíîïÑñÒÓÔÕÖòóôõöÙÚÛÜùúûüÝýÿ',
    'AAAAAAaaaaaaCcEEEEeeeeIIIIiiiiNnOOOOOoooooUUUUuuuuYyy'
  ))
$function$;

ALTER FUNCTION hall.cemetery_search_key(TEXT) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_search_key(TEXT) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-030
CREATE FUNCTION hall.cemetery_concession_expiry(granted_on DATE, duration_years INTEGER)
RETURNS DATE
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $function$
  SELECT CASE
    WHEN duration_years IS NULL OR granted_on IS NULL THEN NULL
    ELSE (granted_on + make_interval(years => duration_years))::date
  END
$function$;

ALTER FUNCTION hall.cemetery_concession_expiry(DATE, INTEGER) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_concession_expiry(DATE, INTEGER) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-090
CREATE FUNCTION hall.cemetery_expiry_status(concession hall.cemetery_concession, today DATE)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, hall
AS $function$
  SELECT CASE
    WHEN concession.ended_on IS NOT NULL THEN 'ended'
    WHEN concession.term = 'perpetual' THEN 'current'
    WHEN hall.cemetery_concession_expiry(concession.granted_on, concession.duration_years) IS NULL THEN 'undetermined'
    WHEN hall.cemetery_concession_expiry(concession.granted_on, concession.duration_years) > (today + '1 year'::interval)::date THEN 'current'
    WHEN hall.cemetery_concession_expiry(concession.granted_on, concession.duration_years) > today THEN 'expiringSoon'
    WHEN today <= (hall.cemetery_concession_expiry(concession.granted_on, concession.duration_years) + '2 years'::interval)::date THEN 'expiredRenewable'
    ELSE 'reclaimable'
  END
$function$;

ALTER FUNCTION hall.cemetery_expiry_status(hall.cemetery_concession, DATE) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_expiry_status(hall.cemetery_concession, DATE) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-030
CREATE FUNCTION hall.cemetery_holder_name(concession hall.cemetery_concession)
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = pg_catalog, hall
AS $function$
  SELECT coalesce(
    (SELECT btrim(c.first_name || ' ' || c.last_name) FROM hall.contact c WHERE c.id = concession.holder_contact),
    nullif(concession.holder_name, '')
  )
$function$;

ALTER FUNCTION hall.cemetery_holder_name(hall.cemetery_concession) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_holder_name(hall.cemetery_concession) FROM PUBLIC;

CREATE FUNCTION hall.cemetery_concession_json(concession hall.cemetery_concession, today DATE)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = pg_catalog, hall
AS $function$
  SELECT jsonb_build_object(
    'id', concession.id,
    'plotId', concession.plot,
    'holderContactId', concession.holder_contact,
    'holderName', concession.holder_name,
    'holder', CASE
      WHEN hall.cemetery_holder_name(concession) IS NULL THEN NULL
      ELSE jsonb_build_object('contactId', concession.holder_contact, 'name', hall.cemetery_holder_name(concession))
    END,
    'kind', concession.kind,
    'beneficiaries', concession.beneficiaries,
    'term', concession.term,
    'durationYears', concession.duration_years,
    'grantedOn', to_char(concession.granted_on, 'YYYY-MM-DD'),
    'expiresOn', to_char(hall.cemetery_concession_expiry(concession.granted_on, concession.duration_years), 'YYYY-MM-DD'),
    'amountPaid', CASE WHEN concession.amount_paid IS NULL THEN NULL ELSE to_char(concession.amount_paid, 'FM9999999990.00') END,
    'deedNumber', concession.deed_number,
    'maintainedByBequest', concession.maintained_by_bequest,
    'renewsConcessionId', concession.renews,
    'endedOn', to_char(concession.ended_on, 'YYYY-MM-DD'),
    'endReason', concession.end_reason,
    'expiryStatus', hall.cemetery_expiry_status(concession, today),
    'version', concession.version
  )
$function$;

ALTER FUNCTION hall.cemetery_concession_json(hall.cemetery_concession, DATE) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_concession_json(hall.cemetery_concession, DATE) FROM PUBLIC;

CREATE FUNCTION hall.cemetery_burial_json(burial hall.cemetery_burial)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = pg_catalog, hall
AS $function$
  SELECT jsonb_build_object(
    'id', burial.id,
    'plotId', burial.plot,
    'lastName', burial.last_name,
    'firstName', burial.first_name,
    'birthName', burial.birth_name,
    'bornOn', to_char(burial.born_on, 'YYYY-MM-DD'),
    'diedOn', to_char(burial.died_on, 'YYYY-MM-DD'),
    'buriedOn', to_char(burial.buried_on, 'YYYY-MM-DD'),
    'exhumedOn', to_char(burial.exhumed_on, 'YYYY-MM-DD'),
    'diedForFrance', burial.died_for_france,
    'notes', burial.notes,
    'version', burial.version
  )
$function$;

ALTER FUNCTION hall.cemetery_burial_json(hall.cemetery_burial) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_burial_json(hall.cemetery_burial) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-110
-- The date of the council meeting that voted the decision, in the commune's time zone.
CREATE FUNCTION hall.cemetery_council_meeting_date(decision UUID)
RETURNS DATE
LANGUAGE sql
STABLE
SET search_path = pg_catalog, hall
AS $function$
  SELECT (
    (coalesce(f.facts #>> '{meeting,startedAt}', f.facts #>> '{meeting,scheduledAt}'))::timestamptz
    AT TIME ZONE coalesce((SELECT s.time_zone FROM hall.settings s LIMIT 1), 'Europe/Paris')
  )::date
  FROM hall.council_decision d
  JOIN hall.council_decision_facts f ON f.ballot = d.ballot
  WHERE d.id = decision
$function$;

ALTER FUNCTION hall.cemetery_council_meeting_date(UUID) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_council_meeting_date(UUID) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-110
CREATE FUNCTION hall.cemetery_reclaim_step(reclaim hall.cemetery_reclaim)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, hall
AS $function$
  SELECT CASE
    WHEN reclaim.cancelled_on IS NOT NULL THEN 'cancelled'
    WHEN reclaim.order_on IS NOT NULL THEN 'completed'
    WHEN reclaim.council_decision IS NOT NULL THEN 'orderPending'
    WHEN reclaim.second_report_on IS NOT NULL THEN 'councilDecisionPending'
    WHEN reclaim.posting_certified_on IS NOT NULL THEN 'secondReportPending'
    ELSE 'postingPending'
  END
$function$;

ALTER FUNCTION hall.cemetery_reclaim_step(hall.cemetery_reclaim) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_reclaim_step(hall.cemetery_reclaim) FROM PUBLIC;

CREATE FUNCTION hall.cemetery_reclaim_json(reclaim hall.cemetery_reclaim)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = pg_catalog, hall
AS $function$
  SELECT jsonb_build_object(
    'id', reclaim.id,
    'concessionId', reclaim.concession,
    'plot', (SELECT jsonb_build_object('id', p.id, 'reference', p.reference) FROM hall.cemetery_plot p WHERE p.id = reclaim.plot),
    'kind', reclaim.kind,
    'step', hall.cemetery_reclaim_step(reclaim),
    'firstReportOn', to_char(reclaim.first_report_on, 'YYYY-MM-DD'),
    'notorietyActOn', to_char(reclaim.notoriety_act_on, 'YYYY-MM-DD'),
    'burialDelayAttested', reclaim.burial_delay_attested,
    'postingStartedOn', to_char(reclaim.posting_started_on, 'YYYY-MM-DD'),
    'latestPostingStartOn', to_char(reclaim.first_report_on + 8, 'YYYY-MM-DD'),
    'postingCertifiedOn', to_char(reclaim.posting_certified_on, 'YYYY-MM-DD'),
    'secondReportOn', to_char(reclaim.second_report_on, 'YYYY-MM-DD'),
    'earliestSecondReportOn', to_char((reclaim.posting_certified_on + '1 year'::interval)::date, 'YYYY-MM-DD'),
    'councilDecisionId', reclaim.council_decision,
    'councilMeetingOn', to_char(hall.cemetery_council_meeting_date(reclaim.council_decision), 'YYYY-MM-DD'),
    'earliestCouncilMeetingOn', to_char((reclaim.second_report_on + '1 mon'::interval)::date, 'YYYY-MM-DD'),
    'orderOn', to_char(reclaim.order_on, 'YYYY-MM-DD'),
    'cancelledOn', to_char(reclaim.cancelled_on, 'YYYY-MM-DD'),
    'cancellationReason', reclaim.cancellation_reason,
    'version', reclaim.version
  )
$function$;

ALTER FUNCTION hall.cemetery_reclaim_json(hall.cemetery_reclaim) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_reclaim_json(hall.cemetery_reclaim) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-020
-- @implements-requirement HALL-FR-CEM-200
CREATE FUNCTION hall.cemetery_plot_status(plot hall.cemetery_plot, today DATE)
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = pg_catalog, hall
AS $function$
  SELECT CASE
    WHEN c.id IS NULL THEN plot.recorded_state
    WHEN EXISTS (
      SELECT FROM hall.cemetery_reclaim r
      WHERE r.plot = plot.id AND r.order_on IS NULL AND r.cancelled_on IS NULL
    ) THEN 'reclaiming'
    WHEN hall.cemetery_expiry_status(c, today) IN ('expiredRenewable', 'reclaimable') THEN 'expired'
    ELSE 'conceded'
  END
  FROM (SELECT 1) AS anchor
  LEFT JOIN hall.cemetery_concession c ON c.plot = plot.id AND c.ended_on IS NULL
$function$;

ALTER FUNCTION hall.cemetery_plot_status(hall.cemetery_plot, DATE) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_plot_status(hall.cemetery_plot, DATE) FROM PUBLIC;

CREATE FUNCTION hall.cemetery_plot_summary_json(plot hall.cemetery_plot, today DATE)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = pg_catalog, hall
AS $function$
  SELECT jsonb_build_object(
    'id', plot.id,
    'reference', plot.reference,
    'handwrittenNumber', plot.handwritten_number,
    'planName', plot.plan_name,
    'mention', plot.mention,
    'section', plot.section,
    'kind', plot.kind,
    'places', plot.places,
    'recordedState', plot.recorded_state,
    'notes', plot.notes,
    'outline', plot.outline,
    'archived', plot.archived_at IS NOT NULL,
    'status', hall.cemetery_plot_status(plot, today),
    'currentConcession', (
      SELECT hall.cemetery_concession_json(c, today)
      FROM hall.cemetery_concession c WHERE c.plot = plot.id AND c.ended_on IS NULL
    ),
    'burialCount', (SELECT count(*) FROM hall.cemetery_burial b WHERE b.plot = plot.id AND b.exhumed_on IS NULL),
    'version', plot.version
  )
$function$;

ALTER FUNCTION hall.cemetery_plot_summary_json(hall.cemetery_plot, DATE) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_plot_summary_json(hall.cemetery_plot, DATE) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-180
CREATE FUNCTION hall.cemetery_plot_documents_json(plot_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = pg_catalog, hall
AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'resourceId', r.id,
    'name', r.name,
    'fullPath', r.full_path,
    'mediaType', b.media_type,
    'attachedAt', to_char(d.attached_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  ) ORDER BY d.attached_at, r.name), '[]'::jsonb)
  FROM hall.cemetery_plot_document d
  JOIN hall.resource r ON r.id = d.resource
  LEFT JOIN hall.document_resource dr ON dr.id = r.document_resource_id
  LEFT JOIN hall.binary_object b ON b.id = dr.binary_object_id
  WHERE d.plot = plot_id
$function$;

ALTER FUNCTION hall.cemetery_plot_documents_json(UUID) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_plot_documents_json(UUID) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-140
CREATE FUNCTION hall.cemetery_plot_json(plot hall.cemetery_plot, today DATE)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = pg_catalog, hall
AS $function$
  SELECT hall.cemetery_plot_summary_json(plot, today) || jsonb_build_object(
    'concessions', coalesce((
      SELECT jsonb_agg(hall.cemetery_concession_json(c, today) ORDER BY c.ended_on DESC NULLS FIRST, c.granted_on DESC NULLS LAST, c.created_at DESC)
      FROM hall.cemetery_concession c WHERE c.plot = plot.id
    ), '[]'::jsonb),
    'burials', coalesce((
      SELECT jsonb_agg(hall.cemetery_burial_json(b) ORDER BY b.buried_on DESC NULLS LAST, b.created_at DESC)
      FROM hall.cemetery_burial b WHERE b.plot = plot.id
    ), '[]'::jsonb),
    'reclaims', coalesce((
      SELECT jsonb_agg(hall.cemetery_reclaim_json(r) ORDER BY r.created_at DESC)
      FROM hall.cemetery_reclaim r WHERE r.plot = plot.id
    ), '[]'::jsonb),
    'documents', hall.cemetery_plot_documents_json(plot.id),
    'canManage', hall.allows('cemetery.update-plot', NULL)
  )
$function$;

ALTER FUNCTION hall.cemetery_plot_json(hall.cemetery_plot, DATE) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_plot_json(hall.cemetery_plot, DATE) FROM PUBLIC;

CREATE FUNCTION hall.lock_cemetery_plot(target UUID, expected_version INTEGER)
RETURNS hall.cemetery_plot
LANGUAGE plpgsql
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  plot hall.cemetery_plot;
BEGIN
  SELECT * INTO plot FROM hall.cemetery_plot WHERE id = target FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'HV871', MESSAGE = 'Cemetery plot not found';
  END IF;
  IF expected_version IS NOT NULL AND plot.version <> expected_version THEN
    RAISE EXCEPTION USING ERRCODE = 'HV872', MESSAGE = 'Cemetery plot has changed';
  END IF;
  RETURN plot;
END
$function$;

ALTER FUNCTION hall.lock_cemetery_plot(UUID, INTEGER) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.lock_cemetery_plot(UUID, INTEGER) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-010
CREATE FUNCTION hall.lock_active_cemetery_plot(target UUID, expected_version INTEGER)
RETURNS hall.cemetery_plot
LANGUAGE plpgsql
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  plot hall.cemetery_plot := hall.lock_cemetery_plot(target, expected_version);
BEGIN
  IF plot.archived_at IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'HV873', MESSAGE = 'Cemetery plot is archived';
  END IF;
  RETURN plot;
END
$function$;

ALTER FUNCTION hall.lock_active_cemetery_plot(UUID, INTEGER) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.lock_active_cemetery_plot(UUID, INTEGER) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-070
CREATE FUNCTION hall.lock_current_cemetery_concession(target UUID, expected_version INTEGER)
RETURNS hall.cemetery_concession
LANGUAGE plpgsql
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  concession hall.cemetery_concession;
BEGIN
  SELECT * INTO concession FROM hall.cemetery_concession WHERE id = target FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'HV875', MESSAGE = 'Cemetery concession not found';
  END IF;
  IF concession.version <> expected_version THEN
    RAISE EXCEPTION USING ERRCODE = 'HV876', MESSAGE = 'Cemetery concession has changed';
  END IF;
  IF concession.ended_on IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'HV877', MESSAGE = 'Cemetery concession has ended';
  END IF;
  RETURN concession;
END
$function$;

ALTER FUNCTION hall.lock_current_cemetery_concession(UUID, INTEGER) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.lock_current_cemetery_concession(UUID, INTEGER) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-120
CREATE FUNCTION hall.lock_open_cemetery_reclaim(target UUID, expected_version INTEGER)
RETURNS hall.cemetery_reclaim
LANGUAGE plpgsql
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  reclaim hall.cemetery_reclaim;
BEGIN
  SELECT * INTO reclaim FROM hall.cemetery_reclaim WHERE id = target FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'HV882', MESSAGE = 'Cemetery reclaim not found';
  END IF;
  IF reclaim.version <> expected_version THEN
    RAISE EXCEPTION USING ERRCODE = 'HV883', MESSAGE = 'Cemetery reclaim has changed';
  END IF;
  IF reclaim.order_on IS NOT NULL OR reclaim.cancelled_on IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'HV884', MESSAGE = 'Cemetery reclaim is closed';
  END IF;
  RETURN reclaim;
END
$function$;

ALTER FUNCTION hall.lock_open_cemetery_reclaim(UUID, INTEGER) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.lock_open_cemetery_reclaim(UUID, INTEGER) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-030
-- A holder is an active contact, a name written without a contact, or unknown.
CREATE FUNCTION hall.require_cemetery_holder(contact_id UUID, previous UUID DEFAULT NULL)
RETURNS UUID
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, hall
AS $function$
BEGIN
  IF contact_id IS NULL OR contact_id = previous THEN
    RETURN contact_id;
  END IF;
  IF NOT EXISTS (SELECT FROM hall.contact c WHERE c.id = contact_id AND c.archived_at IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE = 'HV888', MESSAGE = 'Concession holder is not an active contact';
  END IF;
  RETURN contact_id;
END
$function$;

ALTER FUNCTION hall.require_cemetery_holder(UUID, UUID) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.require_cemetery_holder(UUID, UUID) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-120
CREATE FUNCTION hall.require_no_open_cemetery_reclaim(plot_id UUID)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, hall
AS $function$
BEGIN
  IF EXISTS (
    SELECT FROM hall.cemetery_reclaim r
    WHERE r.plot = plot_id AND r.order_on IS NULL AND r.cancelled_on IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'HV887', MESSAGE = 'Cemetery plot already has an open reclaim';
  END IF;
END
$function$;

ALTER FUNCTION hall.require_no_open_cemetery_reclaim(UUID) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.require_no_open_cemetery_reclaim(UUID) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-110
-- @implements-requirement HALL-FR-CEM-190
-- The delay since the last burial: a known burial inside the delay refuses; a burial without
-- date requires the attestation that no burial took place inside the delay.
CREATE FUNCTION hall.require_cemetery_burial_delay(plot_id UUID, reference_date DATE, delay INTERVAL, attested BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  last_burial DATE;
BEGIN
  SELECT max(b.buried_on) INTO last_burial FROM hall.cemetery_burial b WHERE b.plot = plot_id;
  IF last_burial IS NOT NULL AND reference_date <= (last_burial + delay)::date THEN
    RAISE EXCEPTION USING ERRCODE = 'HV886', MESSAGE = 'The last burial is too recent';
  END IF;
  IF NOT coalesce(attested, false) AND EXISTS (SELECT FROM hall.cemetery_burial b WHERE b.plot = plot_id AND b.buried_on IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE = 'HV892', MESSAGE = 'A burial without date requires the attestation of the delay';
  END IF;
END
$function$;

ALTER FUNCTION hall.require_cemetery_burial_delay(UUID, DATE, INTERVAL, BOOLEAN) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.require_cemetery_burial_delay(UUID, DATE, INTERVAL, BOOLEAN) FROM PUBLIC;

CREATE FUNCTION hall.cemetery_plot_result(target UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = pg_catalog, hall
AS $function$
  SELECT hall.cemetery_plot_json(p, CURRENT_DATE) FROM hall.cemetery_plot p WHERE p.id = target
$function$;

ALTER FUNCTION hall.cemetery_plot_result(UUID) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_plot_result(UUID) FROM PUBLIC;

-- Plots in the order of their printed number: numeric part first, then the text.
CREATE FUNCTION hall.cemetery_reference_order(reference TEXT)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $function$
  SELECT CASE WHEN reference ~ '^[0-9]{1,9}' THEN substring(reference FROM '^[0-9]{1,9}')::integer ELSE NULL END
$function$;

ALTER FUNCTION hall.cemetery_reference_order(TEXT) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_reference_order(TEXT) FROM PUBLIC;

CREATE FUNCTION hall_api.list_cemetery_plots(filters JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  today_date DATE := coalesce(nullif(filters ->> 'today', '')::date, CURRENT_DATE);
  include_archived BOOLEAN := coalesce((filters ->> 'includeArchived')::boolean, false);
BEGIN
  PERFORM hall.require_cemetery_action('application.read');
  RETURN coalesce(
    (
      SELECT jsonb_agg(
        hall.cemetery_plot_summary_json(p, today_date)
        ORDER BY lower(p.section), hall.cemetery_reference_order(p.reference) NULLS LAST, lower(p.reference), p.id
      )
      FROM hall.cemetery_plot p
      WHERE include_archived OR p.archived_at IS NULL
    ),
    '[]'::jsonb
  );
END
$function$;

ALTER FUNCTION hall_api.list_cemetery_plots(JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.list_cemetery_plots(JSONB) FROM PUBLIC;

CREATE FUNCTION hall_api.open_cemetery_plot(target UUID, filters JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  today_date DATE := coalesce(nullif(filters ->> 'today', '')::date, CURRENT_DATE);
BEGIN
  PERFORM hall.require_cemetery_action('application.read');
  RETURN (SELECT hall.cemetery_plot_json(p, today_date) FROM hall.cemetery_plot p WHERE p.id = target);
END
$function$;

ALTER FUNCTION hall_api.open_cemetery_plot(UUID, JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.open_cemetery_plot(UUID, JSONB) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-170
-- Every word of the query appears, accents and case ignored, in one searchable text of the plot:
-- printed number, handwritten number, name on the plan, mention, a deceased person or a holder.
CREATE FUNCTION hall_api.search_cemetery_plots(query TEXT, filters JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  today_date DATE := coalesce(nullif(filters ->> 'today', '')::date, CURRENT_DATE);
  words TEXT[] := array_remove(regexp_split_to_array(btrim(hall.cemetery_search_key(query)), '\s+'), '');
  whole TEXT := btrim(hall.cemetery_search_key(query));
BEGIN
  PERFORM hall.require_cemetery_action('application.read');
  IF coalesce(array_length(words, 1), 0) = 0 THEN
    RETURN '[]'::jsonb;
  END IF;
  RETURN coalesce((
    WITH candidates AS (
      SELECT p.id AS plot_id, 'reference'::text AS field, p.reference AS text FROM hall.cemetery_plot p WHERE p.archived_at IS NULL
      UNION ALL
      SELECT p.id, 'handwrittenNumber', p.handwritten_number FROM hall.cemetery_plot p WHERE p.archived_at IS NULL AND p.handwritten_number <> ''
      UNION ALL
      SELECT p.id, 'planName', p.plan_name FROM hall.cemetery_plot p WHERE p.archived_at IS NULL AND p.plan_name <> ''
      UNION ALL
      SELECT p.id, 'mention', p.mention FROM hall.cemetery_plot p WHERE p.archived_at IS NULL AND p.mention <> ''
      UNION ALL
      SELECT b.plot, 'burial', btrim(concat_ws(' ', nullif(b.first_name, ''), b.last_name, CASE WHEN b.birth_name <> '' THEN '(' || b.birth_name || ')' END))
      FROM hall.cemetery_burial b JOIN hall.cemetery_plot p ON p.id = b.plot WHERE p.archived_at IS NULL
      UNION ALL
      SELECT c.plot, 'holder', hall.cemetery_holder_name(c)
      FROM hall.cemetery_concession c JOIN hall.cemetery_plot p ON p.id = c.plot
      WHERE p.archived_at IS NULL AND hall.cemetery_holder_name(c) IS NOT NULL
    ),
    matched AS (
      SELECT candidate.plot_id, candidate.field, candidate.text,
        CASE
          WHEN candidate.field IN ('reference', 'handwrittenNumber') AND hall.cemetery_search_key(candidate.text) = whole THEN 0
          WHEN candidate.field IN ('reference', 'handwrittenNumber') AND hall.cemetery_search_key(candidate.text) LIKE whole || '-%' THEN 1
          WHEN candidate.field IN ('reference', 'handwrittenNumber') THEN 3
          ELSE 2
        END AS rank
      FROM candidates candidate
      WHERE NOT EXISTS (
        SELECT FROM unnest(words) AS word WHERE strpos(hall.cemetery_search_key(candidate.text), word) = 0
      )
    ),
    grouped AS (
      SELECT plot_id, min(rank) AS rank,
        jsonb_agg(DISTINCT jsonb_build_object('field', field, 'text', text)) AS matches
      FROM matched GROUP BY plot_id
    )
    SELECT jsonb_agg(
      hall.cemetery_plot_summary_json(p, today_date) || jsonb_build_object('matches', g.matches)
      ORDER BY g.rank, hall.cemetery_reference_order(p.reference) NULLS LAST, lower(p.reference)
    )
    FROM (SELECT * FROM grouped ORDER BY rank LIMIT 100) g
    JOIN hall.cemetery_plot p ON p.id = g.plot_id
  ), '[]'::jsonb);
END
$function$;

ALTER FUNCTION hall_api.search_cemetery_plots(TEXT, JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.search_cemetery_plots(TEXT, JSONB) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-090
CREATE FUNCTION hall_api.list_cemetery_expiries(filters JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  today_date DATE := coalesce(nullif(filters ->> 'today', '')::date, CURRENT_DATE);
BEGIN
  PERFORM hall.require_cemetery_action('application.read');
  RETURN coalesce(
    (
      SELECT jsonb_agg(
        hall.cemetery_concession_json(c, today_date) || jsonb_build_object('plot', jsonb_build_object('id', p.id, 'reference', p.reference, 'section', p.section))
        ORDER BY hall.cemetery_concession_expiry(c.granted_on, c.duration_years) NULLS LAST,
          hall.cemetery_reference_order(p.reference) NULLS LAST, lower(p.reference)
      )
      FROM hall.cemetery_concession c
      JOIN hall.cemetery_plot p ON p.id = c.plot
      WHERE p.archived_at IS NULL
        AND hall.cemetery_expiry_status(c, today_date) IN ('expiringSoon', 'expiredRenewable', 'reclaimable', 'undetermined')
    ),
    '[]'::jsonb
  );
END
$function$;

ALTER FUNCTION hall_api.list_cemetery_expiries(JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.list_cemetery_expiries(JSONB) FROM PUBLIC;

CREATE FUNCTION hall_api.list_cemetery_reclaims()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
BEGIN
  PERFORM hall.require_cemetery_action('application.read');
  RETURN coalesce(
    (
      SELECT jsonb_agg(
        hall.cemetery_reclaim_json(r)
        ORDER BY (r.order_on IS NOT NULL OR r.cancelled_on IS NOT NULL), r.created_at DESC
      )
      FROM hall.cemetery_reclaim r
    ),
    '[]'::jsonb
  );
END
$function$;

ALTER FUNCTION hall_api.list_cemetery_reclaims() OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.list_cemetery_reclaims() FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-150
-- @implements-requirement HALL-FR-CEM-160
CREATE FUNCTION hall_api.cemetery_plan()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
BEGIN
  PERFORM hall.require_cemetery_action('application.read');
  RETURN jsonb_build_object(
    'landmarks', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'name', l.name, 'outline', l.outline) ORDER BY l.position)
      FROM hall.cemetery_landmark l
    ), '[]'::jsonb),
    'calibration', coalesce((
      SELECT jsonb_build_object('controlPoints', c.control_points, 'version', c.version)
      FROM hall.cemetery_plan_calibration c
    ), jsonb_build_object('controlPoints', '[]'::jsonb, 'version', 0)),
    'canManage', hall.allows('cemetery.calibrate-plan', NULL)
  );
END
$function$;

ALTER FUNCTION hall_api.cemetery_plan() OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.cemetery_plan() FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-160
CREATE FUNCTION hall_api.calibrate_cemetery_plan(expected_version INTEGER, control_points JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  current_version INTEGER;
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.calibrate-plan');
  SELECT c.version INTO current_version FROM hall.cemetery_plan_calibration c FOR UPDATE;
  IF coalesce(current_version, 0) <> expected_version THEN
    RAISE EXCEPTION USING ERRCODE = 'HV894', MESSAGE = 'Cemetery plan calibration has changed';
  END IF;
  INSERT INTO hall.cemetery_plan_calibration (singleton, control_points)
  VALUES (true, control_points)
  ON CONFLICT (singleton) DO UPDATE
  SET control_points = EXCLUDED.control_points,
    updated_at = clock_timestamp(),
    version = hall.cemetery_plan_calibration.version + 1;
  RETURN hall_api.cemetery_plan();
END
$function$;

ALTER FUNCTION hall_api.calibrate_cemetery_plan(INTEGER, JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.calibrate_cemetery_plan(INTEGER, JSONB) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-150
-- Creates the plots absent from Hall and updates the survey fields of the others, matched by
-- printed number; state and places are set at creation only. Landmarks, when the survey carries
-- them, replace the existing ones.
CREATE FUNCTION hall_api.import_cemetery_survey(survey JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  item JSONB;
  existing hall.cemetery_plot;
  created_count INTEGER := 0;
  updated_count INTEGER := 0;
  unchanged_count INTEGER := 0;
  landmark_count INTEGER := NULL;
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.import-survey');
  FOR item IN SELECT value FROM jsonb_array_elements(survey -> 'plots') LOOP
    SELECT * INTO existing FROM hall.cemetery_plot p
    WHERE lower(p.reference) = lower(btrim(item ->> 'reference')) AND p.archived_at IS NULL
    FOR UPDATE;
    IF NOT FOUND THEN
      INSERT INTO hall.cemetery_plot (reference, handwritten_number, plan_name, mention, recorded_state, places, outline)
      VALUES (
        btrim(item ->> 'reference'),
        btrim(coalesce(item ->> 'handwrittenNumber', '')),
        btrim(coalesce(item ->> 'planName', '')),
        btrim(coalesce(item ->> 'mention', '')),
        coalesce(item ->> 'recordedState', 'unidentified'),
        nullif(item ->> 'places', '')::integer,
        item -> 'outline'
      );
      created_count := created_count + 1;
    ELSIF existing.handwritten_number IS DISTINCT FROM btrim(coalesce(item ->> 'handwrittenNumber', ''))
      OR existing.plan_name IS DISTINCT FROM btrim(coalesce(item ->> 'planName', ''))
      OR existing.mention IS DISTINCT FROM btrim(coalesce(item ->> 'mention', ''))
      OR existing.outline IS DISTINCT FROM item -> 'outline' THEN
      UPDATE hall.cemetery_plot
      SET handwritten_number = btrim(coalesce(item ->> 'handwrittenNumber', '')),
        plan_name = btrim(coalesce(item ->> 'planName', '')),
        mention = btrim(coalesce(item ->> 'mention', '')),
        outline = item -> 'outline',
        updated_at = clock_timestamp(),
        version = version + 1
      WHERE id = existing.id;
      updated_count := updated_count + 1;
    ELSE
      unchanged_count := unchanged_count + 1;
    END IF;
  END LOOP;
  IF jsonb_typeof(survey -> 'landmarks') = 'array' THEN
    DELETE FROM hall.cemetery_landmark;
    INSERT INTO hall.cemetery_landmark (kind, name, outline, position)
    SELECT value ->> 'kind', btrim(coalesce(value ->> 'name', '')), value -> 'outline', ordinality::integer
    FROM jsonb_array_elements(survey -> 'landmarks') WITH ORDINALITY;
    GET DIAGNOSTICS landmark_count = ROW_COUNT;
  END IF;
  RETURN jsonb_build_object(
    'created', created_count,
    'updated', updated_count,
    'unchanged', unchanged_count,
    'landmarks', landmark_count
  );
END
$function$;

ALTER FUNCTION hall_api.import_cemetery_survey(JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.import_cemetery_survey(JSONB) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-010
-- @implements-requirement HALL-FR-CEM-020
-- @implements-requirement HALL-FR-CEM-200
CREATE FUNCTION hall_api.create_cemetery_plot(input JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  plot hall.cemetery_plot;
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.create-plot');
  INSERT INTO hall.cemetery_plot (reference, handwritten_number, plan_name, mention, section, kind, places, recorded_state, notes, outline)
  VALUES (
    btrim(coalesce(input ->> 'reference', '')),
    btrim(coalesce(input ->> 'handwrittenNumber', '')),
    btrim(coalesce(input ->> 'planName', '')),
    btrim(coalesce(input ->> 'mention', '')),
    btrim(coalesce(input ->> 'section', '')),
    nullif(input ->> 'kind', ''),
    nullif(input ->> 'places', '')::integer,
    coalesce(nullif(input ->> 'recordedState', ''), 'unidentified'),
    coalesce(input ->> 'notes', ''),
    CASE WHEN jsonb_typeof(input -> 'outline') = 'object' THEN input -> 'outline' ELSE NULL END
  )
  RETURNING * INTO plot;
  RETURN hall.cemetery_plot_result(plot.id);
END
$function$;

ALTER FUNCTION hall_api.create_cemetery_plot(JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.create_cemetery_plot(JSONB) FROM PUBLIC;

CREATE FUNCTION hall_api.update_cemetery_plot(target UUID, expected_version INTEGER, input JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.update-plot');
  PERFORM hall.lock_active_cemetery_plot(target, expected_version);
  UPDATE hall.cemetery_plot
  SET
    reference = btrim(coalesce(input ->> 'reference', '')),
    handwritten_number = btrim(coalesce(input ->> 'handwrittenNumber', '')),
    plan_name = btrim(coalesce(input ->> 'planName', '')),
    mention = btrim(coalesce(input ->> 'mention', '')),
    section = btrim(coalesce(input ->> 'section', '')),
    kind = nullif(input ->> 'kind', ''),
    places = nullif(input ->> 'places', '')::integer,
    recorded_state = coalesce(nullif(input ->> 'recordedState', ''), 'unidentified'),
    notes = coalesce(input ->> 'notes', ''),
    outline = CASE WHEN jsonb_typeof(input -> 'outline') = 'object' THEN input -> 'outline' ELSE NULL END,
    updated_at = clock_timestamp(),
    version = version + 1
  WHERE id = target;
  RETURN hall.cemetery_plot_result(target);
END
$function$;

ALTER FUNCTION hall_api.update_cemetery_plot(UUID, INTEGER, JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.update_cemetery_plot(UUID, INTEGER, JSONB) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-010
CREATE FUNCTION hall_api.archive_cemetery_plot(target UUID, expected_version INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.archive-plot');
  PERFORM hall.lock_active_cemetery_plot(target, expected_version);
  IF EXISTS (SELECT FROM hall.cemetery_concession c WHERE c.plot = target AND c.ended_on IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE = 'HV874', MESSAGE = 'Cemetery plot has a current concession';
  END IF;
  UPDATE hall.cemetery_plot
  SET archived_at = clock_timestamp(), updated_at = clock_timestamp(), version = version + 1
  WHERE id = target;
  RETURN hall.cemetery_plot_result(target);
END
$function$;

ALTER FUNCTION hall_api.archive_cemetery_plot(UUID, INTEGER) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.archive_cemetery_plot(UUID, INTEGER) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-030
-- @implements-requirement HALL-FR-CEM-050
CREATE FUNCTION hall_api.grant_cemetery_concession(target_plot UUID, input JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  holder UUID := hall.require_cemetery_holder(nullif(input ->> 'holderContactId', '')::uuid);
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.grant-concession');
  PERFORM hall.lock_active_cemetery_plot(target_plot, NULL);
  IF EXISTS (SELECT FROM hall.cemetery_concession c WHERE c.plot = target_plot AND c.ended_on IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE = 'HV878', MESSAGE = 'Cemetery plot already has a current concession';
  END IF;
  INSERT INTO hall.cemetery_concession (plot, holder_contact, holder_name, kind, beneficiaries, term, duration_years, granted_on, amount_paid, deed_number, maintained_by_bequest)
  VALUES (
    target_plot,
    holder,
    CASE WHEN holder IS NULL THEN btrim(coalesce(input ->> 'holderName', '')) ELSE '' END,
    nullif(input ->> 'kind', ''),
    coalesce(input ->> 'beneficiaries', ''),
    coalesce(nullif(input ->> 'term', ''), 'fixed'),
    nullif(input ->> 'durationYears', '')::integer,
    nullif(input ->> 'grantedOn', '')::date,
    nullif(input ->> 'amountPaid', '')::numeric,
    btrim(coalesce(input ->> 'deedNumber', '')),
    coalesce((input ->> 'maintainedByBequest')::boolean, false)
  );
  RETURN hall.cemetery_plot_result(target_plot);
END
$function$;

ALTER FUNCTION hall_api.grant_cemetery_concession(UUID, JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.grant_cemetery_concession(UUID, JSONB) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-030
-- @implements-requirement HALL-FR-CEM-070
CREATE FUNCTION hall_api.update_cemetery_concession(target UUID, expected_version INTEGER, input JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  concession hall.cemetery_concession;
  holder UUID;
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.update-concession');
  concession := hall.lock_current_cemetery_concession(target, expected_version);
  holder := hall.require_cemetery_holder(nullif(input ->> 'holderContactId', '')::uuid, concession.holder_contact);
  UPDATE hall.cemetery_concession
  SET
    holder_contact = holder,
    holder_name = CASE WHEN holder IS NULL THEN btrim(coalesce(input ->> 'holderName', '')) ELSE '' END,
    kind = nullif(input ->> 'kind', ''),
    beneficiaries = coalesce(input ->> 'beneficiaries', ''),
    term = coalesce(nullif(input ->> 'term', ''), 'fixed'),
    duration_years = nullif(input ->> 'durationYears', '')::integer,
    granted_on = nullif(input ->> 'grantedOn', '')::date,
    amount_paid = nullif(input ->> 'amountPaid', '')::numeric,
    deed_number = btrim(coalesce(input ->> 'deedNumber', '')),
    maintained_by_bequest = coalesce((input ->> 'maintainedByBequest')::boolean, false),
    updated_at = clock_timestamp(),
    version = version + 1
  WHERE id = target;
  RETURN hall.cemetery_plot_result(concession.plot);
END
$function$;

ALTER FUNCTION hall_api.update_cemetery_concession(UUID, INTEGER, JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.update_cemetery_concession(UUID, INTEGER, JSONB) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-060
-- The renewal is dated by its act, today or long ago: at most two years after the expiry, never
-- in the future. The new concession starts at the expiry, or at the given date when the expiry
-- of the renewed concession is unknown.
CREATE FUNCTION hall_api.renew_cemetery_concession(target UUID, expected_version INTEGER, input JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  concession hall.cemetery_concession;
  expiry DATE;
  renewed_on DATE := nullif(input ->> 'renewedOn', '')::date;
  starts_on DATE;
  holder UUID;
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.renew-concession');
  concession := hall.lock_current_cemetery_concession(target, expected_version);
  expiry := hall.cemetery_concession_expiry(concession.granted_on, concession.duration_years);
  starts_on := coalesce(expiry, nullif(input ->> 'grantedOn', '')::date);
  IF concession.term = 'perpetual' OR renewed_on IS NULL OR renewed_on > CURRENT_DATE OR starts_on IS NULL
    OR (expiry IS NOT NULL AND renewed_on > (expiry + '2 years'::interval)::date)
    OR (concession.granted_on IS NOT NULL AND starts_on < concession.granted_on) THEN
    RAISE EXCEPTION USING ERRCODE = 'HV879', MESSAGE = 'Cemetery concession is not renewable';
  END IF;
  PERFORM hall.require_no_open_cemetery_reclaim(concession.plot);
  holder := hall.require_cemetery_holder(nullif(input ->> 'holderContactId', '')::uuid, concession.holder_contact);
  UPDATE hall.cemetery_concession
  SET ended_on = starts_on, end_reason = 'renewed', updated_at = clock_timestamp(), version = version + 1
  WHERE id = target;
  INSERT INTO hall.cemetery_concession (plot, holder_contact, holder_name, kind, beneficiaries, term, duration_years, granted_on, amount_paid, deed_number, renews, maintained_by_bequest)
  VALUES (
    concession.plot,
    holder,
    CASE WHEN holder IS NULL THEN btrim(coalesce(input ->> 'holderName', '')) ELSE '' END,
    nullif(input ->> 'kind', ''),
    coalesce(input ->> 'beneficiaries', ''),
    coalesce(nullif(input ->> 'term', ''), 'fixed'),
    nullif(input ->> 'durationYears', '')::integer,
    starts_on,
    nullif(input ->> 'amountPaid', '')::numeric,
    btrim(coalesce(input ->> 'deedNumber', '')),
    target,
    coalesce((input ->> 'maintainedByBequest')::boolean, false)
  );
  RETURN hall.cemetery_plot_result(concession.plot);
END
$function$;

ALTER FUNCTION hall_api.renew_cemetery_concession(UUID, INTEGER, JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.renew_cemetery_concession(UUID, INTEGER, JSONB) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-070
CREATE FUNCTION hall_api.relinquish_cemetery_concession(target UUID, expected_version INTEGER, relinquished_on DATE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  concession hall.cemetery_concession;
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.relinquish-concession');
  concession := hall.lock_current_cemetery_concession(target, expected_version);
  PERFORM hall.require_no_open_cemetery_reclaim(concession.plot);
  UPDATE hall.cemetery_concession
  SET ended_on = relinquished_on, end_reason = 'relinquished', updated_at = clock_timestamp(), version = version + 1
  WHERE id = target;
  UPDATE hall.cemetery_plot SET recorded_state = 'free', updated_at = clock_timestamp(), version = version + 1
  WHERE id = concession.plot;
  RETURN hall.cemetery_plot_result(concession.plot);
END
$function$;

ALTER FUNCTION hall_api.relinquish_cemetery_concession(UUID, INTEGER, DATE) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.relinquish_cemetery_concession(UUID, INTEGER, DATE) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-080
CREATE FUNCTION hall_api.record_cemetery_burial(target_plot UUID, input JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.record-burial');
  PERFORM hall.lock_active_cemetery_plot(target_plot, NULL);
  INSERT INTO hall.cemetery_burial (plot, last_name, first_name, birth_name, born_on, died_on, buried_on, exhumed_on, died_for_france, notes)
  VALUES (
    target_plot,
    btrim(coalesce(input ->> 'lastName', '')),
    btrim(coalesce(input ->> 'firstName', '')),
    btrim(coalesce(input ->> 'birthName', '')),
    nullif(input ->> 'bornOn', '')::date,
    nullif(input ->> 'diedOn', '')::date,
    nullif(input ->> 'buriedOn', '')::date,
    nullif(input ->> 'exhumedOn', '')::date,
    coalesce((input ->> 'diedForFrance')::boolean, false),
    coalesce(input ->> 'notes', '')
  );
  RETURN hall.cemetery_plot_result(target_plot);
END
$function$;

ALTER FUNCTION hall_api.record_cemetery_burial(UUID, JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.record_cemetery_burial(UUID, JSONB) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-080
CREATE FUNCTION hall_api.update_cemetery_burial(target UUID, expected_version INTEGER, input JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  burial hall.cemetery_burial;
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.update-burial');
  SELECT * INTO burial FROM hall.cemetery_burial WHERE id = target FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'HV880', MESSAGE = 'Cemetery burial not found';
  END IF;
  IF burial.version <> expected_version THEN
    RAISE EXCEPTION USING ERRCODE = 'HV881', MESSAGE = 'Cemetery burial has changed';
  END IF;
  UPDATE hall.cemetery_burial
  SET
    last_name = btrim(coalesce(input ->> 'lastName', '')),
    first_name = btrim(coalesce(input ->> 'firstName', '')),
    birth_name = btrim(coalesce(input ->> 'birthName', '')),
    born_on = nullif(input ->> 'bornOn', '')::date,
    died_on = nullif(input ->> 'diedOn', '')::date,
    buried_on = nullif(input ->> 'buriedOn', '')::date,
    exhumed_on = nullif(input ->> 'exhumedOn', '')::date,
    died_for_france = coalesce((input ->> 'diedForFrance')::boolean, false),
    notes = coalesce(input ->> 'notes', ''),
    updated_at = clock_timestamp(),
    version = version + 1
  WHERE id = target;
  RETURN hall.cemetery_plot_result(burial.plot);
END
$function$;

ALTER FUNCTION hall_api.update_cemetery_burial(UUID, INTEGER, JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.update_cemetery_burial(UUID, INTEGER, JSONB) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-100
-- The order of the mayor comes more than two years after the expiry (CGCT L2223-15).
CREATE FUNCTION hall_api.reclaim_cemetery_concession_after_expiry(target UUID, expected_version INTEGER, order_date DATE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  concession hall.cemetery_concession;
  expiry DATE;
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.reclaim-after-expiry');
  concession := hall.lock_current_cemetery_concession(target, expected_version);
  expiry := hall.cemetery_concession_expiry(concession.granted_on, concession.duration_years);
  IF expiry IS NULL OR order_date IS NULL OR order_date > CURRENT_DATE
    OR order_date <= (expiry + '2 years'::interval)::date THEN
    RAISE EXCEPTION USING ERRCODE = 'HV886', MESSAGE = 'Cemetery concession is not reclaimable after expiry';
  END IF;
  PERFORM hall.require_no_open_cemetery_reclaim(concession.plot);
  INSERT INTO hall.cemetery_reclaim (plot, concession, kind, order_on) VALUES (concession.plot, target, 'afterExpiry', order_date);
  UPDATE hall.cemetery_concession
  SET ended_on = order_date, end_reason = 'reclaimedAfterExpiry', updated_at = clock_timestamp(), version = version + 1
  WHERE id = target;
  UPDATE hall.cemetery_plot SET recorded_state = 'reclaimed', updated_at = clock_timestamp(), version = version + 1
  WHERE id = concession.plot;
  RETURN hall.cemetery_plot_result(concession.plot);
END
$function$;

ALTER FUNCTION hall_api.reclaim_cemetery_concession_after_expiry(UUID, INTEGER, DATE) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.reclaim_cemetery_concession_after_expiry(UUID, INTEGER, DATE) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-190
-- A grave in common ground is taken back by a decision of the mayor, five years at least after
-- the last burial (CGCT R2223-5); only a plot recorded as common ground; the abandonment procedure
-- applies to concessions, those with no known title included.
CREATE FUNCTION hall_api.reclaim_cemetery_common_ground(target_plot UUID, expected_version INTEGER, input JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  order_date DATE := nullif(input ->> 'orderOn', '')::date;
  attested BOOLEAN := coalesce((input ->> 'burialDelayAttested')::boolean, false);
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.reclaim-common-ground');
  PERFORM hall.lock_active_cemetery_plot(target_plot, expected_version);
  IF EXISTS (SELECT FROM hall.cemetery_concession c WHERE c.plot = target_plot AND c.ended_on IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE = 'HV878', MESSAGE = 'Cemetery plot has a current concession';
  END IF;
  IF NOT EXISTS (SELECT FROM hall.cemetery_plot p WHERE p.id = target_plot AND p.recorded_state = 'commonGround') THEN
    RAISE EXCEPTION USING ERRCODE = 'HV897', MESSAGE = 'Cemetery plot is not recorded as common ground';
  END IF;
  IF order_date IS NULL OR order_date > CURRENT_DATE THEN
    RAISE EXCEPTION USING ERRCODE = 'HV886', MESSAGE = 'The order of the mayor is dated';
  END IF;
  PERFORM hall.require_no_open_cemetery_reclaim(target_plot);
  PERFORM hall.require_cemetery_burial_delay(target_plot, order_date, '5 years'::interval, attested);
  INSERT INTO hall.cemetery_reclaim (plot, kind, order_on, burial_delay_attested)
  VALUES (target_plot, 'commonGround', order_date, attested);
  UPDATE hall.cemetery_plot SET recorded_state = 'reclaimed', updated_at = clock_timestamp(), version = version + 1
  WHERE id = target_plot;
  RETURN hall.cemetery_plot_result(target_plot);
END
$function$;

ALTER FUNCTION hall_api.reclaim_cemetery_common_ground(UUID, INTEGER, JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.reclaim_cemetery_common_ground(UUID, INTEGER, JSONB) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-110
CREATE FUNCTION hall.cemetery_concession_origin(target UUID)
RETURNS DATE
LANGUAGE sql
STABLE
SET search_path = pg_catalog, hall
AS $function$
  WITH RECURSIVE chain AS (
    SELECT c.id, c.renews, c.granted_on FROM hall.cemetery_concession c WHERE c.id = target
    UNION ALL
    SELECT previous.id, previous.renews, previous.granted_on
    FROM hall.cemetery_concession previous JOIN chain ON chain.renews = previous.id
  )
  SELECT min(granted_on) FROM chain
$function$;

ALTER FUNCTION hall.cemetery_concession_origin(UUID) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_concession_origin(UUID) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-110
-- Opening conditions (CGCT R2223-12, R2223-14, R2223-22, R2223-23): thirty years since the act,
-- or the act of notoriety when the act is missing; ten years since the last burial; no reclaim of a
-- perpetual concession within fifty years of the burial of a person who died for France; no
-- reclaim of a concession that the commune maintains under a gift or a legacy.
CREATE FUNCTION hall_api.open_cemetery_abandonment_reclaim(target UUID, expected_version INTEGER, input JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  concession hall.cemetery_concession;
  first_report_date DATE := nullif(input ->> 'firstReportOn', '')::date;
  notoriety_date DATE := nullif(input ->> 'notorietyActOn', '')::date;
  attested BOOLEAN := coalesce((input ->> 'burialDelayAttested')::boolean, false);
  origin DATE;
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.open-abandonment-reclaim');
  concession := hall.lock_current_cemetery_concession(target, expected_version);
  IF first_report_date IS NULL OR first_report_date > CURRENT_DATE THEN
    RAISE EXCEPTION USING ERRCODE = 'HV886', MESSAGE = 'The first report is dated';
  END IF;
  IF concession.maintained_by_bequest THEN
    RAISE EXCEPTION USING ERRCODE = 'HV890', MESSAGE = 'The commune maintains this concession under a gift or a legacy';
  END IF;
  origin := hall.cemetery_concession_origin(target);
  IF origin IS NULL THEN
    IF notoriety_date IS NULL OR notoriety_date > first_report_date THEN
      RAISE EXCEPTION USING ERRCODE = 'HV891', MESSAGE = 'A concession without known act requires the act of notoriety';
    END IF;
  ELSIF first_report_date <= (origin + '30 years'::interval)::date THEN
    RAISE EXCEPTION USING ERRCODE = 'HV886', MESSAGE = 'The concession is less than thirty years old';
  ELSE
    notoriety_date := NULL;
  END IF;
  IF concession.term = 'perpetual' AND EXISTS (
    SELECT FROM hall.cemetery_burial b
    WHERE b.plot = concession.plot AND b.died_for_france
      AND (b.buried_on IS NULL OR first_report_date < (b.buried_on + '50 years'::interval)::date)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'HV893', MESSAGE = 'A person who died for France rests in this perpetual concession for less than fifty years';
  END IF;
  PERFORM hall.require_no_open_cemetery_reclaim(concession.plot);
  PERFORM hall.require_cemetery_burial_delay(concession.plot, first_report_date, '10 years'::interval, attested);
  INSERT INTO hall.cemetery_reclaim (plot, concession, kind, first_report_on, notoriety_act_on, burial_delay_attested)
  VALUES (concession.plot, target, 'abandonment', first_report_date, notoriety_date, attested);
  RETURN hall.cemetery_plot_result(concession.plot);
END
$function$;

ALTER FUNCTION hall_api.open_cemetery_abandonment_reclaim(UUID, INTEGER, JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.open_cemetery_abandonment_reclaim(UUID, INTEGER, JSONB) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-110
-- Steps (CGCT L2223-17, R2223-16, R2223-18): posting started within eight days of the report and
-- certified one month at least after its start; second report one year at least after the
-- certificate; deliberation of a meeting held one month at least after the second report; order
-- of the mayor on or after the meeting.
CREATE FUNCTION hall_api.record_cemetery_reclaim_step(target UUID, expected_version INTEGER, input JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  reclaim hall.cemetery_reclaim;
  concession hall.cemetery_concession;
  step TEXT := input ->> 'step';
  step_date DATE := nullif(input ->> 'date', '')::date;
  started_on DATE := nullif(input ->> 'startedOn', '')::date;
  certified_on DATE := nullif(input ->> 'certifiedOn', '')::date;
  decision_id UUID := nullif(input ->> 'councilDecisionId', '')::uuid;
  meeting_date DATE;
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.record-reclaim-step');
  reclaim := hall.lock_open_cemetery_reclaim(target, expected_version);
  SELECT * INTO concession FROM hall.cemetery_concession WHERE id = reclaim.concession FOR UPDATE;
  IF step = 'posting' AND hall.cemetery_reclaim_step(reclaim) = 'postingPending' THEN
    IF started_on IS NULL OR certified_on IS NULL
      OR started_on < reclaim.first_report_on OR started_on > reclaim.first_report_on + 8
      OR certified_on < (started_on + '1 mon'::interval)::date OR certified_on > CURRENT_DATE THEN
      RAISE EXCEPTION USING ERRCODE = 'HV885', MESSAGE = 'The posting starts within eight days of the report and lasts one month';
    END IF;
    UPDATE hall.cemetery_reclaim
    SET posting_started_on = started_on, posting_certified_on = certified_on, updated_at = clock_timestamp(), version = version + 1
    WHERE id = target;
  ELSIF step = 'secondReport' AND hall.cemetery_reclaim_step(reclaim) = 'secondReportPending' THEN
    IF step_date IS NULL OR step_date > CURRENT_DATE OR step_date < (reclaim.posting_certified_on + '1 year'::interval)::date THEN
      RAISE EXCEPTION USING ERRCODE = 'HV885', MESSAGE = 'The second report comes one year at least after the posting';
    END IF;
    UPDATE hall.cemetery_reclaim SET second_report_on = step_date, updated_at = clock_timestamp(), version = version + 1 WHERE id = target;
  ELSIF step = 'councilDecision' AND hall.cemetery_reclaim_step(reclaim) = 'councilDecisionPending' THEN
    IF decision_id IS NULL OR NOT EXISTS (SELECT FROM hall.council_decision d WHERE d.id = decision_id) THEN
      RAISE EXCEPTION USING ERRCODE = 'HV889', MESSAGE = 'Council decision not found';
    END IF;
    meeting_date := hall.cemetery_council_meeting_date(decision_id);
    IF meeting_date IS NULL OR meeting_date < (reclaim.second_report_on + '1 mon'::interval)::date THEN
      RAISE EXCEPTION USING ERRCODE = 'HV885', MESSAGE = 'The council meets one month at least after the second report';
    END IF;
    UPDATE hall.cemetery_reclaim SET council_decision = decision_id, updated_at = clock_timestamp(), version = version + 1 WHERE id = target;
  ELSIF step = 'order' AND hall.cemetery_reclaim_step(reclaim) = 'orderPending' THEN
    meeting_date := hall.cemetery_council_meeting_date(reclaim.council_decision);
    IF step_date IS NULL OR step_date > CURRENT_DATE OR step_date < meeting_date
      OR (concession.granted_on IS NOT NULL AND step_date < concession.granted_on) THEN
      RAISE EXCEPTION USING ERRCODE = 'HV885', MESSAGE = 'The order follows the council meeting';
    END IF;
    UPDATE hall.cemetery_reclaim SET order_on = step_date, updated_at = clock_timestamp(), version = version + 1 WHERE id = target;
    UPDATE hall.cemetery_concession
    SET ended_on = step_date, end_reason = 'reclaimedForAbandonment', updated_at = clock_timestamp(), version = version + 1
    WHERE id = concession.id;
    UPDATE hall.cemetery_plot SET recorded_state = 'reclaimed', updated_at = clock_timestamp(), version = version + 1
    WHERE id = reclaim.plot;
  ELSE
    RAISE EXCEPTION USING ERRCODE = 'HV885', MESSAGE = 'Reclaim step is out of order';
  END IF;
  RETURN hall.cemetery_plot_result(reclaim.plot);
END
$function$;

ALTER FUNCTION hall_api.record_cemetery_reclaim_step(UUID, INTEGER, JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.record_cemetery_reclaim_step(UUID, INTEGER, JSONB) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-120
CREATE FUNCTION hall_api.cancel_cemetery_reclaim(target UUID, expected_version INTEGER, cancellation_date DATE, reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  reclaim hall.cemetery_reclaim;
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.cancel-reclaim');
  reclaim := hall.lock_open_cemetery_reclaim(target, expected_version);
  IF cancellation_date IS NULL OR cancellation_date < reclaim.first_report_on THEN
    RAISE EXCEPTION USING ERRCODE = 'HV885', MESSAGE = 'The cancellation follows the first report';
  END IF;
  UPDATE hall.cemetery_reclaim
  SET cancelled_on = cancellation_date, cancellation_reason = btrim(coalesce(reason, '')), updated_at = clock_timestamp(), version = version + 1
  WHERE id = target;
  RETURN hall.cemetery_plot_result(reclaim.plot);
END
$function$;

ALTER FUNCTION hall_api.cancel_cemetery_reclaim(UUID, INTEGER, DATE, TEXT) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.cancel_cemetery_reclaim(UUID, INTEGER, DATE, TEXT) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-180
-- A file attached to a plot becomes a document resource in the folder « Cimetière/Emplacement <n> ».
CREATE FUNCTION hall_api.attach_cemetery_document(target_plot UUID, document_name TEXT, document_media_type TEXT, document_content BYTEA)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  plot hall.cemetery_plot;
  folder TEXT;
  base_name TEXT := btrim(replace(coalesce(document_name, ''), '/', '-'));
  free_name TEXT;
  stem TEXT;
  extension TEXT;
  attempt INTEGER := 1;
  resource_id UUID;
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.attach-document');
  plot := hall.lock_active_cemetery_plot(target_plot, NULL);
  IF NOT hall.is_valid_resource_name(base_name) THEN
    RAISE EXCEPTION USING ERRCODE = 'HV896', MESSAGE = 'Document name is not valid';
  END IF;
  PERFORM hall.lock_resource_namespace();
  folder := 'Cimetière/Emplacement ' || replace(plot.reference, '/', '-');
  stem := CASE WHEN base_name ~ '\.[A-Za-z0-9]{1,8}$' THEN regexp_replace(base_name, '\.[A-Za-z0-9]{1,8}$', '') ELSE base_name END;
  extension := substring(base_name FROM '\.[A-Za-z0-9]{1,8}$');
  free_name := base_name;
  WHILE EXISTS (SELECT FROM hall.resource r WHERE r.full_path = folder || '/' || free_name) LOOP
    attempt := attempt + 1;
    free_name := stem || ' (' || attempt || ')' || coalesce(extension, '');
  END LOOP;
  resource_id := hall.insert_document_resource(folder, free_name, document_media_type, document_content);
  INSERT INTO hall.cemetery_plot_document (plot, resource) VALUES (target_plot, resource_id);
  RETURN hall.cemetery_plot_result(target_plot);
END
$function$;

ALTER FUNCTION hall_api.attach_cemetery_document(UUID, TEXT, TEXT, BYTEA) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.attach_cemetery_document(UUID, TEXT, TEXT, BYTEA) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-180
CREATE FUNCTION hall_api.link_cemetery_document(target_plot UUID, target_resource UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.link-document');
  PERFORM hall.lock_active_cemetery_plot(target_plot, NULL);
  IF NOT EXISTS (SELECT FROM hall.resource r WHERE r.id = target_resource AND NOT r.is_folder) THEN
    RAISE EXCEPTION USING ERRCODE = 'HV895', MESSAGE = 'Cemetery document not found';
  END IF;
  INSERT INTO hall.cemetery_plot_document (plot, resource) VALUES (target_plot, target_resource)
  ON CONFLICT DO NOTHING;
  RETURN hall.cemetery_plot_result(target_plot);
END
$function$;

ALTER FUNCTION hall_api.link_cemetery_document(UUID, UUID) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.link_cemetery_document(UUID, UUID) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-180
CREATE FUNCTION hall_api.detach_cemetery_document(target_plot UUID, target_resource UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.detach-document');
  DELETE FROM hall.cemetery_plot_document WHERE plot = target_plot AND resource = target_resource;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'HV895', MESSAGE = 'Cemetery document not found';
  END IF;
  RETURN hall.cemetery_plot_result(target_plot);
END
$function$;

ALTER FUNCTION hall_api.detach_cemetery_document(UUID, UUID) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.detach_cemetery_document(UUID, UUID) FROM PUBLIC;
