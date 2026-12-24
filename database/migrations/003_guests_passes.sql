CREATE TABLE guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  club_id uuid REFERENCES clubs ON DELETE SET NULL, user_id uuid REFERENCES users ON DELETE SET NULL,
  event_id uuid REFERENCES events ON DELETE SET NULL,
  name text NOT NULL, category text NOT NULL CHECK (category IN ('vip','performer','speaker')),
  coordinator_name text NOT NULL DEFAULT '', coordinator_phone text NOT NULL DEFAULT '',
  arrival_at timestamptz, arrival_details text NOT NULL DEFAULT '',
  departure_at timestamptz, departure_details text NOT NULL DEFAULT '',
  accommodation text NOT NULL DEFAULT '', transport text NOT NULL DEFAULT '',
  reporting_at timestamptz, reporting_place text NOT NULL DEFAULT '', special_requirements text NOT NULL DEFAULT '',
  internal_notes text NOT NULL DEFAULT '',  -- never returned to the guest
  created_by uuid REFERENCES users ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (departure_at IS NULL OR arrival_at IS NULL OR departure_at > arrival_at)
);
CREATE INDEX guests_festival_idx ON guests (festival_id, created_at DESC);
CREATE TABLE invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_id uuid NOT NULL UNIQUE REFERENCES guests ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','invited','accepted','declined','cancelled')),
  token_hash bytea UNIQUE, expires_at timestamptz,
  invited_at timestamptz, responded_at timestamptz, response_note text NOT NULL DEFAULT ''
);

CREATE TABLE passes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  user_id uuid REFERENCES users ON DELETE CASCADE, guest_id uuid UNIQUE REFERENCES guests ON DELETE CASCADE,
  holder_name text NOT NULL,
  pass_type text NOT NULL CHECK (pass_type IN ('attendee','vip','performer','speaker','vendor','volunteer','organiser')),
  serial text NOT NULL, zones text[] NOT NULL,
  -- Part of the signed QR credential. Bumping it invalidates every earlier QR for this pass.
  credential_version int NOT NULL DEFAULT 1,
  valid_from timestamptz NOT NULL, valid_until timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (festival_id, serial), CHECK (num_nonnulls(user_id, guest_id) >= 1), CHECK (valid_until > valid_from)
);
CREATE UNIQUE INDEX one_pass_per_user ON passes (festival_id, user_id) WHERE guest_id IS NULL;

CREATE TABLE checkpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  venue_id uuid NOT NULL REFERENCES venues ON DELETE CASCADE,
  name text NOT NULL, UNIQUE (festival_id, name)
);
CREATE TABLE checkpoint_assignments (
  checkpoint_id uuid NOT NULL REFERENCES checkpoints ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, PRIMARY KEY (checkpoint_id, user_id)
);

-- One row per stay. exited_at IS NULL means "currently inside".
CREATE TABLE admissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  pass_id uuid NOT NULL REFERENCES passes ON DELETE CASCADE,
  venue_id uuid NOT NULL REFERENCES venues ON DELETE CASCADE,
  layer text NOT NULL CHECK (layer IN ('campus','venue')), -- campus gate vs. a venue inside the campus
  entered_at timestamptz NOT NULL DEFAULT now(), exited_at timestamptz,
  exit_reason text CHECK (exit_reason IN ('scan','transfer')),
  CHECK (exited_at IS NULL OR exited_at >= entered_at)
);
-- A pass can be inside the campus once and inside one venue once. Duplicate concurrent scans cannot pass this.
CREATE UNIQUE INDEX one_active_admission ON admissions (pass_id, layer) WHERE exited_at IS NULL;
CREATE INDEX admissions_active_idx ON admissions (venue_id) WHERE exited_at IS NULL;
CREATE INDEX admissions_time_idx ON admissions (festival_id, entered_at);

CREATE TABLE scans (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  pass_id uuid REFERENCES passes ON DELETE CASCADE,
  checkpoint_id uuid NOT NULL REFERENCES checkpoints ON DELETE CASCADE,
  venue_id uuid NOT NULL REFERENCES venues ON DELETE CASCADE,
  scanner_id uuid REFERENCES users ON DELETE SET NULL,
  direction text NOT NULL CHECK (direction IN ('in','out')), result text NOT NULL,
  occupancy_after int, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scans_time_idx ON scans (festival_id, created_at DESC);
CREATE INDEX scans_scanner_idx ON scans (scanner_id, id DESC);
CREATE INDEX scans_pass_idx ON scans (pass_id, id DESC);
