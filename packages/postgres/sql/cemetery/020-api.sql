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

-- @implements-requirement HALL-FR-CEM-030
CREATE FUNCTION hall.cemetery_concession_expiry(granted_on DATE, duration_years INTEGER)
RETURNS DATE
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog
AS $function$
  SELECT CASE WHEN duration_years IS NULL THEN NULL ELSE (granted_on + make_interval(years => duration_years))::date END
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
    WHEN concession.duration_years IS NULL THEN 'current'
    WHEN hall.cemetery_concession_expiry(concession.granted_on, concession.duration_years) > (today + '1 year'::interval)::date THEN 'current'
    WHEN hall.cemetery_concession_expiry(concession.granted_on, concession.duration_years) > today THEN 'expiringSoon'
    WHEN today <= (hall.cemetery_concession_expiry(concession.granted_on, concession.duration_years) + '2 years'::interval)::date THEN 'expiredRenewable'
    ELSE 'reclaimable'
  END
$function$;

ALTER FUNCTION hall.cemetery_expiry_status(hall.cemetery_concession, DATE) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_expiry_status(hall.cemetery_concession, DATE) FROM PUBLIC;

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
    'holder', (
      SELECT jsonb_build_object('id', c.id, 'name', btrim(c.first_name || ' ' || c.last_name))
      FROM hall.contact c WHERE c.id = concession.holder_contact
    ),
    'kind', concession.kind,
    'beneficiaries', concession.beneficiaries,
    'durationYears', concession.duration_years,
    'grantedOn', to_char(concession.granted_on, 'YYYY-MM-DD'),
    'expiresOn', to_char(hall.cemetery_concession_expiry(concession.granted_on, concession.duration_years), 'YYYY-MM-DD'),
    'amountPaid', CASE WHEN concession.amount_paid IS NULL THEN NULL ELSE to_char(concession.amount_paid, 'FM9999999990.00') END,
    'deedNumber', concession.deed_number,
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
    'notes', burial.notes,
    'version', burial.version
  )
$function$;

ALTER FUNCTION hall.cemetery_burial_json(hall.cemetery_burial) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_burial_json(hall.cemetery_burial) FROM PUBLIC;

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
    ELSE 'secondReportPending'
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
    'plot', (
      SELECT jsonb_build_object('id', p.id, 'reference', p.reference)
      FROM hall.cemetery_concession c JOIN hall.cemetery_plot p ON p.id = c.plot
      WHERE c.id = reclaim.concession
    ),
    'kind', reclaim.kind,
    'step', hall.cemetery_reclaim_step(reclaim),
    'firstReportOn', to_char(reclaim.first_report_on, 'YYYY-MM-DD'),
    'secondReportOn', to_char(reclaim.second_report_on, 'YYYY-MM-DD'),
    'earliestSecondReportOn', to_char((reclaim.first_report_on + '3 years'::interval)::date, 'YYYY-MM-DD'),
    'councilDecisionId', reclaim.council_decision,
    'orderOn', to_char(reclaim.order_on, 'YYYY-MM-DD'),
    'cancelledOn', to_char(reclaim.cancelled_on, 'YYYY-MM-DD'),
    'cancellationReason', reclaim.cancellation_reason,
    'version', reclaim.version
  )
$function$;

ALTER FUNCTION hall.cemetery_reclaim_json(hall.cemetery_reclaim) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.cemetery_reclaim_json(hall.cemetery_reclaim) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-020
CREATE FUNCTION hall.cemetery_plot_status(plot hall.cemetery_plot, today DATE)
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = pg_catalog, hall
AS $function$
  SELECT CASE
    WHEN c.id IS NULL THEN 'free'
    WHEN EXISTS (
      SELECT FROM hall.cemetery_reclaim r
      WHERE r.concession = c.id AND r.order_on IS NULL AND r.cancelled_on IS NULL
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
    'section', plot.section,
    'kind', plot.kind,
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

-- @implements-requirement HALL-FR-CEM-140
CREATE FUNCTION hall.cemetery_plot_json(plot hall.cemetery_plot, today DATE)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = pg_catalog, hall
AS $function$
  SELECT hall.cemetery_plot_summary_json(plot, today) || jsonb_build_object(
    'concessions', coalesce((
      SELECT jsonb_agg(hall.cemetery_concession_json(c, today) ORDER BY c.granted_on DESC, c.created_at DESC)
      FROM hall.cemetery_concession c WHERE c.plot = plot.id
    ), '[]'::jsonb),
    'burials', coalesce((
      SELECT jsonb_agg(hall.cemetery_burial_json(b) ORDER BY b.buried_on DESC, b.created_at DESC)
      FROM hall.cemetery_burial b WHERE b.plot = plot.id
    ), '[]'::jsonb),
    'reclaims', coalesce((
      SELECT jsonb_agg(hall.cemetery_reclaim_json(r) ORDER BY r.created_at DESC)
      FROM hall.cemetery_reclaim r JOIN hall.cemetery_concession c ON c.id = r.concession
      WHERE c.plot = plot.id
    ), '[]'::jsonb),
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
CREATE FUNCTION hall.require_cemetery_holder(contact_id UUID)
RETURNS UUID
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, hall
AS $function$
BEGIN
  IF contact_id IS NULL OR NOT EXISTS (SELECT FROM hall.contact c WHERE c.id = contact_id AND c.archived_at IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE = 'HV888', MESSAGE = 'Concession holder is not an active contact';
  END IF;
  RETURN contact_id;
END
$function$;

ALTER FUNCTION hall.require_cemetery_holder(UUID) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.require_cemetery_holder(UUID) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-120
CREATE FUNCTION hall.require_no_open_cemetery_reclaim(concession_id UUID)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, hall
AS $function$
BEGIN
  IF EXISTS (
    SELECT FROM hall.cemetery_reclaim r
    WHERE r.concession = concession_id AND r.order_on IS NULL AND r.cancelled_on IS NULL
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'HV887', MESSAGE = 'Cemetery concession already has an open reclaim';
  END IF;
END
$function$;

ALTER FUNCTION hall.require_no_open_cemetery_reclaim(UUID) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.require_no_open_cemetery_reclaim(UUID) FROM PUBLIC;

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
      SELECT jsonb_agg(hall.cemetery_plot_summary_json(p, today_date) ORDER BY lower(p.section), lower(p.reference), p.id)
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
        ORDER BY hall.cemetery_concession_expiry(c.granted_on, c.duration_years), lower(p.reference)
      )
      FROM hall.cemetery_concession c
      JOIN hall.cemetery_plot p ON p.id = c.plot
      WHERE hall.cemetery_expiry_status(c, today_date) IN ('expiringSoon', 'expiredRenewable', 'reclaimable')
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

-- @implements-requirement HALL-FR-CEM-010
-- @implements-requirement HALL-FR-CEM-020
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
  INSERT INTO hall.cemetery_plot (reference, section, kind, notes, outline)
  VALUES (
    btrim(coalesce(input ->> 'reference', '')),
    btrim(coalesce(input ->> 'section', '')),
    coalesce(input ->> 'kind', ''),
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
    section = btrim(coalesce(input ->> 'section', '')),
    kind = coalesce(input ->> 'kind', ''),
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
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.grant-concession');
  PERFORM hall.lock_active_cemetery_plot(target_plot, NULL);
  IF EXISTS (SELECT FROM hall.cemetery_concession c WHERE c.plot = target_plot AND c.ended_on IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE = 'HV878', MESSAGE = 'Cemetery plot already has a current concession';
  END IF;
  INSERT INTO hall.cemetery_concession (plot, holder_contact, kind, beneficiaries, duration_years, granted_on, amount_paid, deed_number)
  VALUES (
    target_plot,
    hall.require_cemetery_holder(nullif(input ->> 'holderContactId', '')::uuid),
    coalesce(input ->> 'kind', ''),
    coalesce(input ->> 'beneficiaries', ''),
    nullif(input ->> 'durationYears', '')::integer,
    (input ->> 'grantedOn')::date,
    nullif(input ->> 'amountPaid', '')::numeric,
    btrim(coalesce(input ->> 'deedNumber', ''))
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
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.update-concession');
  concession := hall.lock_current_cemetery_concession(target, expected_version);
  UPDATE hall.cemetery_concession
  SET
    holder_contact = CASE
      WHEN nullif(input ->> 'holderContactId', '')::uuid = holder_contact THEN holder_contact
      ELSE hall.require_cemetery_holder(nullif(input ->> 'holderContactId', '')::uuid)
    END,
    kind = coalesce(input ->> 'kind', ''),
    beneficiaries = coalesce(input ->> 'beneficiaries', ''),
    duration_years = nullif(input ->> 'durationYears', '')::integer,
    granted_on = (input ->> 'grantedOn')::date,
    amount_paid = nullif(input ->> 'amountPaid', '')::numeric,
    deed_number = btrim(coalesce(input ->> 'deedNumber', '')),
    updated_at = clock_timestamp(),
    version = version + 1
  WHERE id = target;
  RETURN hall.cemetery_plot_result(concession.plot);
END
$function$;

ALTER FUNCTION hall_api.update_cemetery_concession(UUID, INTEGER, JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.update_cemetery_concession(UUID, INTEGER, JSONB) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-060
CREATE FUNCTION hall_api.renew_cemetery_concession(target UUID, expected_version INTEGER, input JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  concession hall.cemetery_concession;
  expiry DATE;
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.renew-concession');
  concession := hall.lock_current_cemetery_concession(target, expected_version);
  expiry := hall.cemetery_concession_expiry(concession.granted_on, concession.duration_years);
  IF expiry IS NULL OR CURRENT_DATE > (expiry + '2 years'::interval)::date THEN
    RAISE EXCEPTION USING ERRCODE = 'HV879', MESSAGE = 'Cemetery concession is not renewable';
  END IF;
  PERFORM hall.require_no_open_cemetery_reclaim(target);
  UPDATE hall.cemetery_concession
  SET ended_on = expiry, end_reason = 'renewed', updated_at = clock_timestamp(), version = version + 1
  WHERE id = target;
  INSERT INTO hall.cemetery_concession (plot, holder_contact, kind, beneficiaries, duration_years, granted_on, amount_paid, deed_number, renews)
  VALUES (
    concession.plot,
    hall.require_cemetery_holder(nullif(input ->> 'holderContactId', '')::uuid),
    coalesce(input ->> 'kind', ''),
    coalesce(input ->> 'beneficiaries', ''),
    nullif(input ->> 'durationYears', '')::integer,
    expiry,
    nullif(input ->> 'amountPaid', '')::numeric,
    btrim(coalesce(input ->> 'deedNumber', '')),
    target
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
  PERFORM hall.require_no_open_cemetery_reclaim(target);
  UPDATE hall.cemetery_concession
  SET ended_on = relinquished_on, end_reason = 'relinquished', updated_at = clock_timestamp(), version = version + 1
  WHERE id = target;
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
  INSERT INTO hall.cemetery_burial (plot, last_name, first_name, birth_name, born_on, died_on, buried_on, exhumed_on, notes)
  VALUES (
    target_plot,
    btrim(coalesce(input ->> 'lastName', '')),
    btrim(coalesce(input ->> 'firstName', '')),
    btrim(coalesce(input ->> 'birthName', '')),
    nullif(input ->> 'bornOn', '')::date,
    (input ->> 'diedOn')::date,
    (input ->> 'buriedOn')::date,
    nullif(input ->> 'exhumedOn', '')::date,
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
    died_on = (input ->> 'diedOn')::date,
    buried_on = (input ->> 'buriedOn')::date,
    exhumed_on = nullif(input ->> 'exhumedOn', '')::date,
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
  IF expiry IS NULL OR hall.cemetery_expiry_status(concession, CURRENT_DATE) <> 'reclaimable'
    OR order_date IS NULL OR order_date <= (expiry + '2 years'::interval)::date THEN
    RAISE EXCEPTION USING ERRCODE = 'HV886', MESSAGE = 'Cemetery concession is not reclaimable after expiry';
  END IF;
  PERFORM hall.require_no_open_cemetery_reclaim(target);
  INSERT INTO hall.cemetery_reclaim (concession, kind, order_on) VALUES (target, 'afterExpiry', order_date);
  UPDATE hall.cemetery_concession
  SET ended_on = order_date, end_reason = 'reclaimedAfterExpiry', updated_at = clock_timestamp(), version = version + 1
  WHERE id = target;
  RETURN hall.cemetery_plot_result(concession.plot);
END
$function$;

ALTER FUNCTION hall_api.reclaim_cemetery_concession_after_expiry(UUID, INTEGER, DATE) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.reclaim_cemetery_concession_after_expiry(UUID, INTEGER, DATE) FROM PUBLIC;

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
CREATE FUNCTION hall_api.open_cemetery_abandonment_reclaim(target UUID, expected_version INTEGER, first_report_date DATE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  concession hall.cemetery_concession;
  last_burial DATE;
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.open-abandonment-reclaim');
  concession := hall.lock_current_cemetery_concession(target, expected_version);
  SELECT max(b.buried_on) INTO last_burial FROM hall.cemetery_burial b WHERE b.plot = concession.plot;
  IF first_report_date IS NULL
    OR first_report_date <= (hall.cemetery_concession_origin(target) + '30 years'::interval)::date
    OR (last_burial IS NOT NULL AND first_report_date <= (last_burial + '10 years'::interval)::date) THEN
    RAISE EXCEPTION USING ERRCODE = 'HV886', MESSAGE = 'Abandonment reclaim conditions are not met';
  END IF;
  PERFORM hall.require_no_open_cemetery_reclaim(target);
  INSERT INTO hall.cemetery_reclaim (concession, kind, first_report_on) VALUES (target, 'abandonment', first_report_date);
  RETURN hall.cemetery_plot_result(concession.plot);
END
$function$;

ALTER FUNCTION hall_api.open_cemetery_abandonment_reclaim(UUID, INTEGER, DATE) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.open_cemetery_abandonment_reclaim(UUID, INTEGER, DATE) FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-110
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
  decision_id UUID := nullif(input ->> 'councilDecisionId', '')::uuid;
  decision_date DATE;
BEGIN
  PERFORM hall.require_cemetery_action('cemetery.record-reclaim-step');
  reclaim := hall.lock_open_cemetery_reclaim(target, expected_version);
  SELECT * INTO concession FROM hall.cemetery_concession WHERE id = reclaim.concession FOR UPDATE;
  IF step = 'secondReport' AND hall.cemetery_reclaim_step(reclaim) = 'secondReportPending' THEN
    IF step_date IS NULL OR step_date < (reclaim.first_report_on + '3 years'::interval)::date THEN
      RAISE EXCEPTION USING ERRCODE = 'HV885', MESSAGE = 'The second report comes at least three years after the first';
    END IF;
    UPDATE hall.cemetery_reclaim SET second_report_on = step_date, updated_at = clock_timestamp(), version = version + 1 WHERE id = target;
  ELSIF step = 'councilDecision' AND hall.cemetery_reclaim_step(reclaim) = 'councilDecisionPending' THEN
    SELECT d.created_at::date INTO decision_date FROM hall.council_decision d WHERE d.id = decision_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = 'HV889', MESSAGE = 'Council decision not found';
    END IF;
    IF decision_date < reclaim.second_report_on THEN
      RAISE EXCEPTION USING ERRCODE = 'HV885', MESSAGE = 'The council decision follows the second report';
    END IF;
    UPDATE hall.cemetery_reclaim SET council_decision = decision_id, updated_at = clock_timestamp(), version = version + 1 WHERE id = target;
  ELSIF step = 'order' AND hall.cemetery_reclaim_step(reclaim) = 'orderPending' THEN
    SELECT d.created_at::date INTO decision_date FROM hall.council_decision d WHERE d.id = reclaim.council_decision;
    IF step_date IS NULL OR step_date < decision_date OR step_date < concession.granted_on THEN
      RAISE EXCEPTION USING ERRCODE = 'HV885', MESSAGE = 'The order follows the council decision';
    END IF;
    UPDATE hall.cemetery_reclaim SET order_on = step_date, updated_at = clock_timestamp(), version = version + 1 WHERE id = target;
    UPDATE hall.cemetery_concession
    SET ended_on = step_date, end_reason = 'reclaimedForAbandonment', updated_at = clock_timestamp(), version = version + 1
    WHERE id = concession.id;
  ELSE
    RAISE EXCEPTION USING ERRCODE = 'HV885', MESSAGE = 'Reclaim step is out of order';
  END IF;
  RETURN hall.cemetery_plot_result(concession.plot);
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
  RETURN (
    SELECT hall.cemetery_plot_result(c.plot) FROM hall.cemetery_concession c WHERE c.id = reclaim.concession
  );
END
$function$;

ALTER FUNCTION hall_api.cancel_cemetery_reclaim(UUID, INTEGER, DATE, TEXT) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.cancel_cemetery_reclaim(UUID, INTEGER, DATE, TEXT) FROM PUBLIC;
