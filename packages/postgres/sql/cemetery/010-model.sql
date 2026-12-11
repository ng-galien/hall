-- @implements-requirement HALL-FR-CEM-010
-- @implements-requirement HALL-FR-CEM-020
CREATE TABLE hall.cemetery_plot (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  reference text NOT NULL,
  section text DEFAULT ''::text NOT NULL,
  kind text NOT NULL,
  notes text DEFAULT ''::text NOT NULL,
  outline jsonb,
  archived_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  updated_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  version integer DEFAULT 1 NOT NULL,
  CONSTRAINT cemetery_plot_pkey PRIMARY KEY (id),
  CONSTRAINT cemetery_plot_reference_check CHECK ((btrim(reference) <> ''::text) AND (length(reference) <= 40)),
  CONSTRAINT cemetery_plot_section_check CHECK (length(section) <= 80),
  CONSTRAINT cemetery_plot_kind_check CHECK (kind = ANY (ARRAY['inGround'::text, 'vault'::text])),
  CONSTRAINT cemetery_plot_outline_check CHECK (((outline IS NULL) OR (((outline ->> 'type'::text) = 'Polygon'::text) AND (jsonb_typeof((outline -> 'coordinates'::text)) = 'array'::text)))),
  CONSTRAINT cemetery_plot_version_check CHECK (version > 0)
);

CREATE UNIQUE INDEX cemetery_plot_active_reference_key ON hall.cemetery_plot USING btree (lower(reference)) WHERE (archived_at IS NULL);

ALTER TABLE hall.cemetery_plot OWNER TO hall_owner;
REVOKE ALL ON hall.cemetery_plot FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-030
-- @implements-requirement HALL-FR-CEM-040
-- @implements-requirement HALL-FR-CEM-050
-- @implements-requirement HALL-FR-CEM-060
-- @implements-requirement HALL-FR-CEM-070
CREATE TABLE hall.cemetery_concession (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  plot uuid NOT NULL,
  holder_contact uuid NOT NULL,
  kind text NOT NULL,
  beneficiaries text DEFAULT ''::text NOT NULL,
  duration_years integer,
  granted_on date NOT NULL,
  amount_paid numeric(12,2),
  deed_number text DEFAULT ''::text NOT NULL,
  renews uuid,
  ended_on date,
  end_reason text,
  created_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  updated_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  version integer DEFAULT 1 NOT NULL,
  CONSTRAINT cemetery_concession_pkey PRIMARY KEY (id),
  CONSTRAINT cemetery_concession_plot_fkey FOREIGN KEY (plot) REFERENCES hall.cemetery_plot(id) ON DELETE RESTRICT,
  CONSTRAINT cemetery_concession_holder_contact_fkey FOREIGN KEY (holder_contact) REFERENCES hall.contact(id) ON DELETE RESTRICT,
  CONSTRAINT cemetery_concession_renews_fkey FOREIGN KEY (renews) REFERENCES hall.cemetery_concession(id) ON DELETE RESTRICT,
  CONSTRAINT cemetery_concession_renews_key UNIQUE (renews),
  CONSTRAINT cemetery_concession_kind_check CHECK (kind = ANY (ARRAY['individual'::text, 'collective'::text, 'family'::text])),
  CONSTRAINT cemetery_concession_duration_check CHECK (((duration_years IS NULL) OR ((duration_years >= 1) AND (duration_years <= 15)) OR (duration_years = ANY (ARRAY[30, 50])))),
  CONSTRAINT cemetery_concession_amount_check CHECK ((amount_paid IS NULL) OR (amount_paid >= (0)::numeric)),
  CONSTRAINT cemetery_concession_deed_number_check CHECK (length(deed_number) <= 80),
  CONSTRAINT cemetery_concession_end_check CHECK (((ended_on IS NULL) AND (end_reason IS NULL)) OR ((ended_on IS NOT NULL) AND (end_reason IS NOT NULL) AND (ended_on >= granted_on))),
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
  died_on date NOT NULL,
  buried_on date NOT NULL,
  exhumed_on date,
  notes text DEFAULT ''::text NOT NULL,
  created_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  updated_at timestamp with time zone DEFAULT transaction_timestamp() NOT NULL,
  version integer DEFAULT 1 NOT NULL,
  CONSTRAINT cemetery_burial_pkey PRIMARY KEY (id),
  CONSTRAINT cemetery_burial_plot_fkey FOREIGN KEY (plot) REFERENCES hall.cemetery_plot(id) ON DELETE RESTRICT,
  CONSTRAINT cemetery_burial_last_name_check CHECK (btrim(last_name) <> ''::text),
  CONSTRAINT cemetery_burial_birth_check CHECK ((born_on IS NULL) OR (born_on <= died_on)),
  CONSTRAINT cemetery_burial_burial_check CHECK (buried_on >= died_on),
  CONSTRAINT cemetery_burial_exhumation_check CHECK ((exhumed_on IS NULL) OR (exhumed_on >= buried_on)),
  CONSTRAINT cemetery_burial_version_check CHECK (version > 0)
);

CREATE INDEX cemetery_burial_plot_idx ON hall.cemetery_burial USING btree (plot, buried_on);

ALTER TABLE hall.cemetery_burial OWNER TO hall_owner;
REVOKE ALL ON hall.cemetery_burial FROM PUBLIC;

-- @implements-requirement HALL-FR-CEM-100
-- @implements-requirement HALL-FR-CEM-110
-- @implements-requirement HALL-FR-CEM-120
CREATE TABLE hall.cemetery_reclaim (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  concession uuid NOT NULL,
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
  CONSTRAINT cemetery_reclaim_pkey PRIMARY KEY (id),
  CONSTRAINT cemetery_reclaim_concession_fkey FOREIGN KEY (concession) REFERENCES hall.cemetery_concession(id) ON DELETE RESTRICT,
  CONSTRAINT cemetery_reclaim_council_decision_fkey FOREIGN KEY (council_decision) REFERENCES hall.council_decision(id) ON DELETE RESTRICT,
  CONSTRAINT cemetery_reclaim_kind_check CHECK (kind = ANY (ARRAY['afterExpiry'::text, 'abandonment'::text])),
  CONSTRAINT cemetery_reclaim_after_expiry_check CHECK ((kind <> 'afterExpiry'::text) OR ((first_report_on IS NULL) AND (second_report_on IS NULL) AND (council_decision IS NULL) AND (order_on IS NOT NULL))),
  CONSTRAINT cemetery_reclaim_abandonment_steps_check CHECK ((kind <> 'abandonment'::text) OR ((first_report_on IS NOT NULL)
    AND ((second_report_on IS NULL) OR (second_report_on >= (first_report_on + '3 years'::interval)::date))
    AND ((council_decision IS NULL) OR (second_report_on IS NOT NULL))
    AND ((order_on IS NULL) OR (council_decision IS NOT NULL)))),
  CONSTRAINT cemetery_reclaim_closure_check CHECK ((order_on IS NULL) OR (cancelled_on IS NULL)),
  CONSTRAINT cemetery_reclaim_cancellation_check CHECK (((cancelled_on IS NULL) AND (cancellation_reason = ''::text)) OR ((cancelled_on IS NOT NULL) AND (btrim(cancellation_reason) <> ''::text))),
  CONSTRAINT cemetery_reclaim_version_check CHECK (version > 0)
);

CREATE UNIQUE INDEX cemetery_reclaim_open_key ON hall.cemetery_reclaim USING btree (concession) WHERE ((order_on IS NULL) AND (cancelled_on IS NULL));

ALTER TABLE hall.cemetery_reclaim OWNER TO hall_owner;
REVOKE ALL ON hall.cemetery_reclaim FROM PUBLIC;
