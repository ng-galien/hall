-- @implements-requirement HALL-FR-CAL-250
-- @implements-requirement HALL-FR-CAL-260
-- @implements-requirement HALL-FR-CAL-270
CREATE FUNCTION hall.require_todo_action(action_name TEXT, target_id UUID DEFAULT NULL)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  actor TEXT := nullif(current_setting('hall.actor_id', true), '');
  scope JSONB := CASE WHEN target_id IS NULL THEN NULL ELSE jsonb_build_object('todoId', target_id::text) END;
BEGIN
  IF actor IS NULL OR NOT hall.allows(action_name, scope) THEN
    RAISE EXCEPTION USING ERRCODE = 'HV614', MESSAGE = 'Todo action is not authorized';
  END IF;
  RETURN actor;
END
$function$;

ALTER FUNCTION hall.require_todo_action(TEXT, UUID) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.require_todo_action(TEXT, UUID) FROM PUBLIC;

CREATE FUNCTION hall.resolve_todo_actor_name(actor TEXT, fallback_name TEXT DEFAULT NULL)
RETURNS TEXT
LANGUAGE sql
STABLE
SET search_path = pg_catalog, hall
AS $function$
  SELECT coalesce(
    (SELECT nullif(btrim(u.display_name), '') FROM hall.app_user u WHERE u.id::text = actor),
    nullif(btrim(coalesce(fallback_name, '')), ''),
    actor
  )
$function$;

ALTER FUNCTION hall.resolve_todo_actor_name(TEXT, TEXT) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.resolve_todo_actor_name(TEXT, TEXT) FROM PUBLIC;

CREATE FUNCTION hall.agenda_todo_json(todo hall.agenda_todo)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = pg_catalog, hall
AS $function$
  SELECT jsonb_build_object(
    'id', todo.id,
    'title', todo.title,
    'status', CASE WHEN todo.completed_at IS NULL THEN 'open' ELSE 'completed' END,
    'dueDate', to_char(todo.due_date, 'YYYY-MM-DD'),
    'assigneeContactId', todo.assignee_contact_id,
    'assignee', CASE
      WHEN todo.assignee_contact_id IS NULL THEN NULL
      ELSE (
        SELECT jsonb_build_object('id', c.id, 'name', btrim(c.first_name || ' ' || c.last_name))
        FROM hall.contact c
        WHERE c.id = todo.assignee_contact_id
      )
    END,
    'councilBusinessId', todo.council_business_id,
    'councilBusiness', CASE
      WHEN todo.council_business_id IS NULL THEN NULL
      ELSE (
        SELECT jsonb_build_object('id', w.council_business, 'title', r.name, 'path', r.full_path, 'slug', r.slug)
        FROM hall.council_business_workspace w
        JOIN hall.resource r ON r.folder_resource_id = w.folder_resource
        WHERE w.council_business = todo.council_business_id
      )
    END,
    'councilMeetingId', todo.council_meeting_id,
    'councilMeeting', CASE
      WHEN todo.council_meeting_id IS NULL THEN NULL
      ELSE (
        SELECT jsonb_build_object('id', m.id, 'number', m.number, 'scheduledAt', hall.iso_timestamp(m.scheduled_at))
        FROM hall.council_meetings m
        WHERE m.id = todo.council_meeting_id
      )
    END,
    'notesMarkdown', todo.notes_markdown,
    'completedAt', hall.iso_timestamp(todo.completed_at),
    'completedBy', CASE
      WHEN todo.completed_at IS NULL THEN NULL
      ELSE jsonb_build_object('id', todo.completed_by_actor_id, 'displayName', todo.completed_by_name)
    END,
    'createdBy', jsonb_build_object('id', todo.created_by_actor_id, 'displayName', todo.created_by_name),
    'createdAt', hall.iso_timestamp(todo.created_at),
    'updatedAt', hall.iso_timestamp(todo.updated_at),
    'version', todo.version,
    'canManage', hall.allows('todo.update', jsonb_build_object('todoId', todo.id::text))
  )
$function$;

ALTER FUNCTION hall.agenda_todo_json(hall.agenda_todo) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.agenda_todo_json(hall.agenda_todo) FROM PUBLIC;

CREATE FUNCTION hall.lock_agenda_todo(target UUID, expected_version INTEGER)
RETURNS hall.agenda_todo
LANGUAGE plpgsql
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  todo hall.agenda_todo;
BEGIN
  SELECT * INTO todo FROM hall.agenda_todo WHERE id = target FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'HV861', MESSAGE = 'Agenda todo not found';
  END IF;
  IF todo.version <> expected_version THEN
    RAISE EXCEPTION USING ERRCODE = 'HV860', MESSAGE = 'Agenda todo has changed';
  END IF;
  RETURN todo;
END
$function$;

ALTER FUNCTION hall.lock_agenda_todo(UUID, INTEGER) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall.lock_agenda_todo(UUID, INTEGER) FROM PUBLIC;

CREATE FUNCTION hall_api.list_agenda_todos(filters JSONB DEFAULT '{}'::jsonb)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  status_filter TEXT := nullif(filters ->> 'status', '');
  from_date DATE := nullif(filters ->> 'from', '')::date;
  to_date DATE := nullif(filters ->> 'to', '')::date;
  business_filter UUID := nullif(filters ->> 'businessId', '')::uuid;
  meeting_filter UUID := nullif(filters ->> 'meetingId', '')::uuid;
  assignee_filter UUID := nullif(filters ->> 'assigneeId', '')::uuid;
  today_date DATE := coalesce(nullif(filters ->> 'today', '')::date, CURRENT_DATE);
BEGIN
  PERFORM hall.require_todo_action('application.read', NULL);
  RETURN coalesce(
    (
      SELECT jsonb_agg(
        hall.agenda_todo_json(t)
        ORDER BY
          (t.completed_at IS NOT NULL) ASC,
          (t.due_date IS NULL) ASC,
          t.due_date ASC,
          t.completed_at DESC NULLS LAST,
          t.created_at ASC,
          t.id ASC
      )
      FROM hall.agenda_todo t
      WHERE (
        status_filter IS NULL
        OR (status_filter = 'open' AND t.completed_at IS NULL)
        OR (status_filter = 'completed' AND t.completed_at IS NOT NULL)
        OR (status_filter = 'overdue' AND t.completed_at IS NULL AND t.due_date IS NOT NULL AND t.due_date < today_date)
      )
      AND (from_date IS NULL OR (t.due_date IS NOT NULL AND t.due_date >= from_date))
      AND (to_date IS NULL OR (t.due_date IS NOT NULL AND t.due_date <= to_date))
      AND (business_filter IS NULL OR t.council_business_id = business_filter)
      AND (meeting_filter IS NULL OR t.council_meeting_id = meeting_filter)
      AND (assignee_filter IS NULL OR t.assignee_contact_id = assignee_filter)
    ),
    '[]'::jsonb
  );
END
$function$;

ALTER FUNCTION hall_api.list_agenda_todos(JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.list_agenda_todos(JSONB) FROM PUBLIC;

CREATE FUNCTION hall_api.open_agenda_todo(target UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
BEGIN
  PERFORM hall.require_todo_action('application.read', NULL);
  RETURN (SELECT hall.agenda_todo_json(t) FROM hall.agenda_todo t WHERE t.id = target);
END
$function$;

ALTER FUNCTION hall_api.open_agenda_todo(UUID) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.open_agenda_todo(UUID) FROM PUBLIC;

CREATE FUNCTION hall_api.create_agenda_todo(input JSONB, actor_display_name TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  actor TEXT := hall.require_todo_action('todo.create', NULL);
  actor_name TEXT := hall.resolve_todo_actor_name(actor, actor_display_name);
  todo hall.agenda_todo;
BEGIN
  INSERT INTO hall.agenda_todo (
    title,
    due_date,
    assignee_contact_id,
    council_business_id,
    council_meeting_id,
    notes_markdown,
    created_by_actor_id,
    created_by_name
  )
  VALUES (
    btrim(coalesce(input ->> 'title', '')),
    nullif(input ->> 'dueDate', '')::date,
    nullif(input ->> 'assigneeContactId', '')::uuid,
    nullif(input ->> 'councilBusinessId', '')::uuid,
    nullif(input ->> 'councilMeetingId', '')::uuid,
    coalesce(input ->> 'notesMarkdown', ''),
    actor,
    actor_name
  )
  RETURNING * INTO todo;
  RETURN hall.agenda_todo_json(todo);
END
$function$;

ALTER FUNCTION hall_api.create_agenda_todo(JSONB, TEXT) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.create_agenda_todo(JSONB, TEXT) FROM PUBLIC;

CREATE FUNCTION hall_api.update_agenda_todo(target UUID, expected_version INTEGER, input JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  todo hall.agenda_todo;
BEGIN
  PERFORM hall.require_todo_action('todo.update', target);
  PERFORM hall.lock_agenda_todo(target, expected_version);
  UPDATE hall.agenda_todo
  SET
    title = btrim(coalesce(input ->> 'title', '')),
    due_date = nullif(input ->> 'dueDate', '')::date,
    assignee_contact_id = nullif(input ->> 'assigneeContactId', '')::uuid,
    council_business_id = nullif(input ->> 'councilBusinessId', '')::uuid,
    council_meeting_id = nullif(input ->> 'councilMeetingId', '')::uuid,
    notes_markdown = coalesce(input ->> 'notesMarkdown', ''),
    updated_at = clock_timestamp(),
    version = version + 1
  WHERE id = target
  RETURNING * INTO todo;
  RETURN hall.agenda_todo_json(todo);
END
$function$;

ALTER FUNCTION hall_api.update_agenda_todo(UUID, INTEGER, JSONB) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.update_agenda_todo(UUID, INTEGER, JSONB) FROM PUBLIC;

CREATE FUNCTION hall_api.complete_agenda_todo(target UUID, expected_version INTEGER, actor_display_name TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  actor TEXT := hall.require_todo_action('todo.complete', target);
  actor_name TEXT := hall.resolve_todo_actor_name(actor, actor_display_name);
  current_todo hall.agenda_todo;
  todo hall.agenda_todo;
BEGIN
  current_todo := hall.lock_agenda_todo(target, expected_version);
  IF current_todo.completed_at IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'HV862', MESSAGE = 'Agenda todo is already completed';
  END IF;
  UPDATE hall.agenda_todo
  SET
    completed_at = clock_timestamp(),
    completed_by_actor_id = actor,
    completed_by_name = actor_name,
    updated_at = clock_timestamp(),
    version = version + 1
  WHERE id = target
  RETURNING * INTO todo;
  RETURN hall.agenda_todo_json(todo);
END
$function$;

ALTER FUNCTION hall_api.complete_agenda_todo(UUID, INTEGER, TEXT) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.complete_agenda_todo(UUID, INTEGER, TEXT) FROM PUBLIC;

CREATE FUNCTION hall_api.reopen_agenda_todo(target UUID, expected_version INTEGER)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
DECLARE
  current_todo hall.agenda_todo;
  todo hall.agenda_todo;
BEGIN
  PERFORM hall.require_todo_action('todo.reopen', target);
  current_todo := hall.lock_agenda_todo(target, expected_version);
  IF current_todo.completed_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'HV862', MESSAGE = 'Agenda todo is already open';
  END IF;
  UPDATE hall.agenda_todo
  SET
    completed_at = NULL,
    completed_by_actor_id = NULL,
    completed_by_name = NULL,
    updated_at = clock_timestamp(),
    version = version + 1
  WHERE id = target
  RETURNING * INTO todo;
  RETURN hall.agenda_todo_json(todo);
END
$function$;

ALTER FUNCTION hall_api.reopen_agenda_todo(UUID, INTEGER) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.reopen_agenda_todo(UUID, INTEGER) FROM PUBLIC;

CREATE FUNCTION hall_api.delete_agenda_todo(target UUID, expected_version INTEGER)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, hall
AS $function$
BEGIN
  PERFORM hall.require_todo_action('todo.delete', target);
  PERFORM hall.lock_agenda_todo(target, expected_version);
  DELETE FROM hall.agenda_todo WHERE id = target;
  RETURN FOUND;
END
$function$;

ALTER FUNCTION hall_api.delete_agenda_todo(UUID, INTEGER) OWNER TO hall_owner;
REVOKE ALL ON FUNCTION hall_api.delete_agenda_todo(UUID, INTEGER) FROM PUBLIC;
