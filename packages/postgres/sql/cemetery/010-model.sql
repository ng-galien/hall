-- @implements-requirement HALL-FR-CEM-010
-- @implements-requirement HALL-FR-CEM-020
-- @implements-requirement HALL-FR-CEM-150
-- The outline is a polygon in the coordinates of the cemetery plan (survey units, y downwards).
CREATE TABLE hall.cemetery_plot (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  reference text NOT NULL,
  section text DEFAULT ''::text NOT NULL,
  kind text,
  notes text DEFAULT ''::text NOT NULL,
  outline jsonb,
  archived_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  updated_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  version integer DEFAULT 1 NOT NULL,
  handwritten_number text DEFAULT ''::text NOT NULL,
  plan_name text DEFAULT ''::text NOT NULL,
  mention text DEFAULT ''::text NOT NULL,
  recorded_state text DEFAULT 'unidentified'::text NOT NULL,
  places integer,
  CONSTRAINT cemetery_plot_pkey PRIMARY KEY (id),
  CONSTRAINT cemetery_plot_reference_check CHECK ((btrim(reference) <> ''::text) AND (length(reference) <= 40)),
  CONSTRAINT cemetery_plot_section_check CHECK (length(section) <= 80),
  CONSTRAINT cemetery_plot_kind_check CHECK ((kind IS NULL) OR (kind = ANY (ARRAY['inGround'::text, 'vault'::text]))),
  CONSTRAINT cemetery_plot_outline_check CHECK (((outline IS NULL) OR (((outline ->> 'type'::text) = 'Polygon'::text) AND (jsonb_typeof((outline -> 'coordinates'::text)) = 'array'::text)))),
  CONSTRAINT cemetery_plot_version_check CHECK (version > 0),
  CONSTRAINT cemetery_plot_handwritten_number_check CHECK (length(handwritten_number) <= 40),
  CONSTRAINT cemetery_plot_plan_name_check CHECK (length(plan_name) <= 200),
  CONSTRAINT cemetery_plot_mention_check CHECK (length(mention) <= 1000),
  CONSTRAINT cemetery_plot_recorded_state_check CHECK (recorded_state = ANY (ARRAY['unidentified'::text, 'free'::text, 'reclaimed'::text, 'commonGround'::text])),
  CONSTRAINT cemetery_plot_places_check CHECK ((places IS NULL) OR ((places >= 1) AND (places <= 50)))
);

CREATE UNIQUE INDEX cemetery_plot_active_reference_key ON hall.cemetery_plot USING btree (lower(reference)) WHERE (archived_at IS NULL);

ALTER TABLE hall.cemetery_plot OWNER TO hall_owner;
REVOKE ALL ON hall.cemetery_plot FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-150
-- Landmarks of the plan (church, wall), in the same coordinates as the plot outlines.
CREATE TABLE hall.cemetery_landmark (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  kind text NOT NULL,
  name text DEFAULT ''::text NOT NULL,
  outline jsonb NOT NULL,
  position integer NOT NULL,
  created_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  CONSTRAINT cemetery_landmark_pkey PRIMARY KEY (id),
  CONSTRAINT cemetery_landmark_position_key UNIQUE (position),
  CONSTRAINT cemetery_landmark_kind_check CHECK (kind = ANY (ARRAY['building'::text, 'wall'::text])),
  CONSTRAINT cemetery_landmark_name_check CHECK (length(name) <= 200),
  CONSTRAINT cemetery_landmark_outline_check CHECK (((outline ->> 'type'::text) = 'Polygon'::text) AND (jsonb_typeof((outline -> 'coordinates'::text)) = 'array'::text))
);

ALTER TABLE hall.cemetery_landmark OWNER TO hall_owner;
REVOKE ALL ON hall.cemetery_landmark FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-160
-- Control points pair a point of the plan with its longitude and latitude.
CREATE TABLE hall.cemetery_plan_calibration (
  singleton boolean DEFAULT true NOT NULL,
  control_points jsonb DEFAULT '[]'::jsonb NOT NULL,
  updated_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  version integer DEFAULT 1 NOT NULL,
  CONSTRAINT cemetery_plan_calibration_pkey PRIMARY KEY (singleton),
  CONSTRAINT cemetery_plan_calibration_singleton_check CHECK (singleton),
  CONSTRAINT cemetery_plan_calibration_points_check CHECK (jsonb_typeof(control_points) = 'array'::text),
  CONSTRAINT cemetery_plan_calibration_version_check CHECK (version > 0)
);

ALTER TABLE hall.cemetery_plan_calibration OWNER TO hall_owner;
REVOKE ALL ON hall.cemetery_plan_calibration FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-030
-- @implements-requirement HALL-FR-CEM-040
-- @implements-requirement HALL-FR-CEM-050
-- @implements-requirement HALL-FR-CEM-060
-- @implements-requirement HALL-FR-CEM-070
CREATE TABLE hall.cemetery_concession (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  plot uuid NOT NULL,
  holder_contact uuid,
  kind text,
  beneficiaries text DEFAULT ''::text NOT NULL,
  duration_years integer,
  granted_on date,
  amount_paid numeric(12,2),
  deed_number text DEFAULT ''::text NOT NULL,
  renews uuid,
  ended_on date,
  end_reason text,
  created_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  updated_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  version integer DEFAULT 1 NOT NULL,
  holder_name text DEFAULT ''::text NOT NULL,
  term text DEFAULT 'fixed'::text NOT NULL,
  maintained_by_bequest boolean DEFAULT false NOT NULL,
  CONSTRAINT cemetery_concession_pkey PRIMARY KEY (id),
  CONSTRAINT cemetery_concession_plot_fkey FOREIGN KEY (plot) REFERENCES hall.cemetery_plot(id) ON DELETE RESTRICT,
  CONSTRAINT cemetery_concession_holder_contact_fkey FOREIGN KEY (holder_contact) REFERENCES hall.contact(id) ON DELETE RESTRICT,
  CONSTRAINT cemetery_concession_renews_fkey FOREIGN KEY (renews) REFERENCES hall.cemetery_concession(id) ON DELETE RESTRICT,
  CONSTRAINT cemetery_concession_renews_key UNIQUE (renews),
  CONSTRAINT cemetery_concession_kind_check CHECK ((kind IS NULL) OR (kind = ANY (ARRAY['individual'::text, 'collective'::text, 'family'::text]))),
  CONSTRAINT cemetery_concession_term_check CHECK (term = ANY (ARRAY['fixed'::text, 'perpetual'::text, 'unknown'::text])),
  CONSTRAINT cemetery_concession_duration_check CHECK (((term = 'fixed'::text) AND (((duration_years >= 1) AND (duration_years <= 15)) OR (duration_years = ANY (ARRAY[30, 50])))) OR ((term <> 'fixed'::text) AND (duration_years IS NULL))),
  CONSTRAINT cemetery_concession_holder_check CHECK ((holder_contact IS NULL) OR (holder_name = ''::text)),
  CONSTRAINT cemetery_concession_holder_name_check CHECK (length(holder_name) <= 200),
  CONSTRAINT cemetery_concession_amount_check CHECK ((amount_paid IS NULL) OR (amount_paid >= (0)::numeric)),
  CONSTRAINT cemetery_concession_deed_number_check CHECK (length(deed_number) <= 80),
  CONSTRAINT cemetery_concession_end_check CHECK (((ended_on IS NULL) AND (end_reason IS NULL)) OR ((ended_on IS NOT NULL) AND (end_reason IS NOT NULL) AND ((granted_on IS NULL) OR (ended_on >= granted_on)))),
  CONSTRAINT cemetery_concession_end_reason_check CHECK ((end_reason IS NULL) OR (end_reason = ANY (ARRAY['renewed'::text, 'reclaimedAfterExpiry'::text, 'reclaimedForAbandonment'::text, 'relinquished'::text]))),
  CONSTRAINT cemetery_concession_version_check CHECK (version > 0)
);

CREATE UNIQUE INDEX cemetery_concession_current_key ON hall.cemetery_concession USING btree (plot) WHERE (ended_on IS NULL);
CREATE INDEX cemetery_concession_holder_idx ON hall.cemetery_concession USING btree (holder_contact);

ALTER TABLE hall.cemetery_concession OWNER TO hall_owner;
REVOKE ALL ON hall.cemetery_concession FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-080
CREATE TABLE hall.cemetery_burial (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  plot uuid NOT NULL,
  last_name text NOT NULL,
  first_name text DEFAULT ''::text NOT NULL,
  birth_name text DEFAULT ''::text NOT NULL,
  born_on date,
  died_on date,
  buried_on date,
  exhumed_on date,
  notes text DEFAULT ''::text NOT NULL,
  created_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  updated_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  version integer DEFAULT 1 NOT NULL,
  died_for_france boolean DEFAULT false NOT NULL,
  CONSTRAINT cemetery_burial_pkey PRIMARY KEY (id),
  CONSTRAINT cemetery_burial_plot_fkey FOREIGN KEY (plot) REFERENCES hall.cemetery_plot(id) ON DELETE RESTRICT,
  CONSTRAINT cemetery_burial_last_name_check CHECK (btrim(last_name) <> ''::text),
  CONSTRAINT cemetery_burial_birth_check CHECK ((born_on IS NULL) OR (died_on IS NULL) OR (born_on <= died_on)),
  CONSTRAINT cemetery_burial_burial_check CHECK ((buried_on IS NULL) OR (died_on IS NULL) OR (buried_on >= died_on)),
  CONSTRAINT cemetery_burial_exhumation_check CHECK ((exhumed_on IS NULL) OR (buried_on IS NULL) OR (exhumed_on >= buried_on)),
  CONSTRAINT cemetery_burial_version_check CHECK (version > 0)
);

CREATE INDEX cemetery_burial_plot_idx ON hall.cemetery_burial USING btree (plot, buried_on);

ALTER TABLE hall.cemetery_burial OWNER TO hall_owner;
REVOKE ALL ON hall.cemetery_burial FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-100
-- @implements-requirement HALL-FR-CEM-110
-- @implements-requirement HALL-FR-CEM-120
-- @implements-requirement HALL-FR-CEM-190
-- Abandonment steps follow CGCT L2223-17 and R2223-12 to R2223-18: report, posting from the
-- report to its certificate (one month at least), second report one year after the certificate.
CREATE TABLE hall.cemetery_reclaim (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  concession uuid,
  kind text NOT NULL,
  first_report_on date,
  second_report_on date,
  council_decision uuid,
  order_on date,
  cancelled_on date,
  cancellation_reason text DEFAULT ''::text NOT NULL,
  created_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  updated_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  version integer DEFAULT 1 NOT NULL,
  plot uuid NOT NULL,
  posting_started_on date,
  posting_certified_on date,
  notoriety_act_on date,
  burial_delay_attested boolean DEFAULT false NOT NULL,
  CONSTRAINT cemetery_reclaim_pkey PRIMARY KEY (id),
  CONSTRAINT cemetery_reclaim_concession_fkey FOREIGN KEY (concession) REFERENCES hall.cemetery_concession(id) ON DELETE RESTRICT,
  CONSTRAINT cemetery_reclaim_plot_fkey FOREIGN KEY (plot) REFERENCES hall.cemetery_plot(id) ON DELETE RESTRICT,
  CONSTRAINT cemetery_reclaim_council_decision_fkey FOREIGN KEY (council_decision) REFERENCES hall.council_decision(id) ON DELETE RESTRICT,
  CONSTRAINT cemetery_reclaim_kind_check CHECK (kind = ANY (ARRAY['afterExpiry'::text, 'abandonment'::text, 'commonGround'::text])),
  CONSTRAINT cemetery_reclaim_after_expiry_check CHECK ((kind <> 'afterExpiry'::text) OR ((concession IS NOT NULL) AND (first_report_on IS NULL) AND (posting_started_on IS NULL) AND (second_report_on IS NULL) AND (council_decision IS NULL) AND (order_on IS NOT NULL))),
  CONSTRAINT cemetery_reclaim_common_ground_check CHECK ((kind <> 'commonGround'::text) OR ((concession IS NULL) AND (first_report_on IS NULL) AND (posting_started_on IS NULL) AND (second_report_on IS NULL) AND (council_decision IS NULL) AND (order_on IS NOT NULL))),
  CONSTRAINT cemetery_reclaim_abandonment_steps_check CHECK ((kind <> 'abandonment'::text) OR ((concession IS NOT NULL) AND (first_report_on IS NOT NULL)
    AND ((posting_started_on IS NULL) OR ((posting_started_on >= first_report_on) AND (posting_started_on <= (first_report_on + 8))))
    AND ((posting_started_on IS NULL) = (posting_certified_on IS NULL))
    AND ((posting_certified_on IS NULL) OR (posting_certified_on >= (posting_started_on + '1 mon'::interval)::date))
    AND ((second_report_on IS NULL) OR ((posting_certified_on IS NOT NULL) AND (second_report_on >= (posting_certified_on + '1 year'::interval)::date)))
    AND ((council_decision IS NULL) OR (second_report_on IS NOT NULL))
    AND ((order_on IS NULL) OR (council_decision IS NOT NULL)))),
  CONSTRAINT cemetery_reclaim_closure_check CHECK ((order_on IS NULL) OR (cancelled_on IS NULL)),
  CONSTRAINT cemetery_reclaim_cancellation_check CHECK (((cancelled_on IS NULL) AND (cancellation_reason = ''::text)) OR ((cancelled_on IS NOT NULL) AND (btrim(cancellation_reason) <> ''::text))),
  CONSTRAINT cemetery_reclaim_version_check CHECK (version > 0)
);

CREATE UNIQUE INDEX cemetery_reclaim_open_key ON hall.cemetery_reclaim USING btree (plot) WHERE ((order_on IS NULL) AND (cancelled_on IS NULL));

ALTER TABLE hall.cemetery_reclaim OWNER TO hall_owner;
REVOKE ALL ON hall.cemetery_reclaim FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-180
-- Documents of a plot are workspace resources; detaching keeps the resource.
CREATE TABLE hall.cemetery_plot_document (
  plot uuid NOT NULL,
  resource uuid NOT NULL,
  attached_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
  CONSTRAINT cemetery_plot_document_pkey PRIMARY KEY (plot, resource),
  CONSTRAINT cemetery_plot_document_plot_fkey FOREIGN KEY (plot) REFERENCES hall.cemetery_plot(id) ON DELETE RESTRICT,
  CONSTRAINT cemetery_plot_document_resource_fkey FOREIGN KEY (resource) REFERENCES hall.resource(id) ON DELETE CASCADE
);

CREATE INDEX cemetery_plot_document_resource_idx ON hall.cemetery_plot_document USING btree (resource);

ALTER TABLE hall.cemetery_plot_document OWNER TO hall_owner;
REVOKE ALL ON hall.cemetery_plot_document FROM PUBLIC;
