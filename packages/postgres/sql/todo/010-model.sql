-- @implements-requirement HALL-FR-CAL-250
-- @implements-requirement HALL-FR-CAL-260
CREATE TABLE hall.agenda_todo (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  title text NOT NULL,
  due_date date,
  assignee_contact_id uuid,
  council_business_id uuid,
  council_meeting_id uuid,
  notes_markdown text DEFAULT ''::text NOT NULL,
  completed_at timestamp with time zone,
  completed_by_actor_id text,
  completed_by_name text,
  created_by_actor_id text NOT NULL,
  created_by_name text NOT NULL,
  created_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  updated_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  version integer DEFAULT 1 NOT NULL,
  CONSTRAINT agenda_todo_pkey PRIMARY KEY (id),
  CONSTRAINT agenda_todo_assignee_contact_id_fkey FOREIGN KEY (assignee_contact_id) REFERENCES hall.contact(id) ON DELETE SET NULL,
  CONSTRAINT agenda_todo_council_business_id_fkey FOREIGN KEY (council_business_id) REFERENCES hall.council_business(id) ON DELETE SET NULL,
  CONSTRAINT agenda_todo_council_meeting_id_fkey FOREIGN KEY (council_meeting_id) REFERENCES hall.council_meetings(id) ON DELETE SET NULL,
  CONSTRAINT agenda_todo_title_check CHECK ((btrim(title) <> ''::text)),
  CONSTRAINT agenda_todo_created_by_actor_id_check CHECK ((btrim(created_by_actor_id) <> ''::text)),
  CONSTRAINT agenda_todo_created_by_name_check CHECK ((btrim(created_by_name) <> ''::text)),
  CONSTRAINT agenda_todo_version_check CHECK ((version > 0)),
  CONSTRAINT agenda_todo_completion_check CHECK (((completed_at IS NULL) AND (completed_by_actor_id IS NULL) AND (completed_by_name IS NULL)) OR ((completed_at IS NOT NULL) AND (completed_by_actor_id IS NOT NULL) AND (btrim(completed_by_actor_id) <> ''::text) AND (completed_by_name IS NOT NULL) AND (btrim(completed_by_name) <> ''::text)))
);

CREATE INDEX agenda_todo_open_due_idx ON hall.agenda_todo USING btree (due_date, created_at, id) WHERE (completed_at IS NULL);
CREATE INDEX agenda_todo_assignee_idx ON hall.agenda_todo USING btree (assignee_contact_id) WHERE (assignee_contact_id IS NOT NULL);
CREATE INDEX agenda_todo_business_idx ON hall.agenda_todo USING btree (council_business_id) WHERE (council_business_id IS NOT NULL);
CREATE INDEX agenda_todo_meeting_idx ON hall.agenda_todo USING btree (council_meeting_id) WHERE (council_meeting_id IS NOT NULL);

ALTER TABLE hall.agenda_todo OWNER TO hall_owner;
REVOKE ALL ON hall.agenda_todo FROM PUBLIC;
