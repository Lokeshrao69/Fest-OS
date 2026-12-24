-- FestOS core schema: identity, scheduling, operations.
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

-- ───────────── Identity ─────────────
CREATE TABLE festivals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  tagline text NOT NULL DEFAULT '',
  -- production: history is immutable. demo / simulation: may be reset as a whole.
  kind text NOT NULL DEFAULT 'production' CHECK (kind IN ('production','demo','simulation')),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  registration_open boolean NOT NULL DEFAULT true,
  amber_pct int NOT NULL DEFAULT 75 CHECK (amber_pct BETWEEN 1 AND 99),
  red_pct int NOT NULL DEFAULT 90 CHECK (red_pct BETWEEN 2 AND 100),
  token_ttl_seconds int NOT NULL DEFAULT 60 CHECK (token_ttl_seconds BETWEEN 5 AND 600),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on), CHECK (red_pct > amber_pct)
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text,                       -- NULL: synthetic simulation user, can never log in
  full_name text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  is_demo boolean NOT NULL DEFAULT false,
  is_synthetic boolean NOT NULL DEFAULT false,
  interests text[] NOT NULL DEFAULT '{}',
  budget_paise bigint CHECK (budget_paise IS NULL OR budget_paise >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_uq ON users (lower(email));

CREATE TABLE festival_memberships (
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('attendee','club','vendor','admin','security','guest')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (festival_id, user_id)
);
CREATE INDEX memberships_user_idx ON festival_memberships (user_id);
CREATE INDEX memberships_role_idx ON festival_memberships (festival_id, role);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash bytea NOT NULL UNIQUE,         -- SHA-256 of the cookie value; the raw value is never stored
  csrf_token text NOT NULL,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  ip text, user_agent text
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

CREATE TABLE password_resets (
  token_hash bytea PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  issued_by uuid REFERENCES users ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);

CREATE TABLE clubs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  name text NOT NULL, slug text NOT NULL, category text NOT NULL DEFAULT 'General',
  description text NOT NULL DEFAULT '', contact text NOT NULL DEFAULT '',
  UNIQUE (festival_id, slug), UNIQUE (id, festival_id)
);
CREATE TABLE club_members (
  club_id uuid NOT NULL REFERENCES clubs ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  PRIMARY KEY (club_id, user_id)
);
CREATE INDEX club_members_user_idx ON club_members (user_id);

-- ───────────── Venues & bookings ─────────────
CREATE TABLE venues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  slug text NOT NULL, name text NOT NULL, description text NOT NULL DEFAULT '',
  location text NOT NULL DEFAULT '',
  area text NOT NULL DEFAULT 'central' CHECK (area IN ('north','central','south')),
  category text NOT NULL CHECK (category IN ('auditorium','lecture','seminar','lab','arena','open_air','sports','food','exhibition','gate')),
  zone text NOT NULL DEFAULT 'general' CHECK (zone IN ('general','vip','backstage','workshop')),
  capacity int NOT NULL CHECK (capacity > 0),
  has_projector boolean NOT NULL DEFAULT false, has_audio boolean NOT NULL DEFAULT false,
  has_mics boolean NOT NULL DEFAULT false, has_stage boolean NOT NULL DEFAULT false,
  accessible boolean NOT NULL DEFAULT true, accessibility_notes text NOT NULL DEFAULT '',
  is_indoor boolean NOT NULL DEFAULT true, bookable boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available','unavailable')),
  setup_minutes int NOT NULL DEFAULT 0 CHECK (setup_minutes BETWEEN 0 AND 240),
  cleanup_minutes int NOT NULL DEFAULT 0 CHECK (cleanup_minutes BETWEEN 0 AND 240),
  admissions_paused boolean NOT NULL DEFAULT false,
  occupancy int NOT NULL DEFAULT 0,
  map_node text,
  UNIQUE (festival_id, slug), UNIQUE (id, festival_id),
  -- Last line of defence for admission control: over-admission is impossible even if service code is wrong.
  CONSTRAINT occupancy_within_capacity CHECK (occupancy >= 0 AND occupancy <= capacity)
);

CREATE TABLE venue_maintenance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue_id uuid NOT NULL REFERENCES venues ON DELETE CASCADE,
  start_time timestamptz NOT NULL, end_time timestamptz NOT NULL,
  reason text NOT NULL, created_by uuid REFERENCES users ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_time > start_time)
);

CREATE TABLE bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  venue_id uuid NOT NULL, club_id uuid NOT NULL,
  requested_by uuid REFERENCES users ON DELETE SET NULL,
  title text NOT NULL, purpose text NOT NULL DEFAULT '', category text NOT NULL DEFAULT 'General',
  start_time timestamptz NOT NULL, end_time timestamptz NOT NULL,
  headcount int NOT NULL CHECK (headcount > 0),
  needs_projector boolean NOT NULL DEFAULT false, needs_audio boolean NOT NULL DEFAULT false,
  needs_mics boolean NOT NULL DEFAULT false, needs_stage boolean NOT NULL DEFAULT false,
  needs_accessible boolean NOT NULL DEFAULT false,
  equipment_notes text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '',
  setup_minutes int NOT NULL DEFAULT 0 CHECK (setup_minutes BETWEEN 0 AND 240),
  cleanup_minutes int NOT NULL DEFAULT 0 CHECK (cleanup_minutes BETWEEN 0 AND 240),
  -- Effective reservation = event time widened by the buffers. Maintained by trigger, used by the constraint.
  blocked_from timestamptz NOT NULL, blocked_until timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('draft','pending','approved','rejected','cancelled','completed')),
  decision_reason text, decided_by uuid REFERENCES users ON DELETE SET NULL, decided_at timestamptz,
  suggested_venue_id uuid REFERENCES venues ON DELETE SET NULL,
  suggested_start timestamptz, suggested_end timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, festival_id),
  -- Composite keys make a cross-festival booking unrepresentable.
  FOREIGN KEY (venue_id, festival_id) REFERENCES venues (id, festival_id) ON DELETE CASCADE,
  FOREIGN KEY (club_id, festival_id) REFERENCES clubs (id, festival_id) ON DELETE CASCADE,
  CONSTRAINT booking_interval_valid CHECK (end_time > start_time AND end_time - start_time <= interval '24 hours'),
  CONSTRAINT prevent_overlapping_approved_bookings EXCLUDE USING gist (
    venue_id WITH =, tstzrange(blocked_from, blocked_until, '[)') WITH &&
  ) WHERE (status IN ('approved','completed'))
);
CREATE INDEX bookings_venue_time_idx ON bookings (venue_id, start_time);
CREATE INDEX bookings_status_idx ON bookings (festival_id, status, start_time);
CREATE INDEX bookings_club_idx ON bookings (club_id, created_at DESC);

CREATE FUNCTION bookings_compute_block() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.blocked_from  := NEW.start_time - make_interval(mins => NEW.setup_minutes);
  NEW.blocked_until := NEW.end_time   + make_interval(mins => NEW.cleanup_minutes);
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER bookings_block BEFORE INSERT OR UPDATE ON bookings FOR EACH ROW EXECUTE FUNCTION bookings_compute_block();

-- An exclusion constraint cannot span two tables, so approved bookings and maintenance windows are both
-- projected here by triggers. The constraint below then stops booking/maintenance races as well.
CREATE TABLE venue_holds (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  venue_id uuid NOT NULL REFERENCES venues ON DELETE CASCADE,
  period tstzrange NOT NULL,
  booking_id uuid UNIQUE REFERENCES bookings ON DELETE CASCADE,
  maintenance_id uuid UNIQUE REFERENCES venue_maintenance ON DELETE CASCADE,
  CHECK (num_nonnulls(booking_id, maintenance_id) = 1),
  CONSTRAINT prevent_overlapping_holds EXCLUDE USING gist (venue_id WITH =, period WITH &&)
);
CREATE FUNCTION sync_booking_hold() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM venue_holds WHERE booking_id = NEW.id;
  IF NEW.status IN ('approved','completed') THEN
    INSERT INTO venue_holds (venue_id, period, booking_id)
    VALUES (NEW.venue_id, tstzrange(NEW.blocked_from, NEW.blocked_until, '[)'), NEW.id);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER bookings_hold AFTER INSERT OR UPDATE ON bookings FOR EACH ROW EXECUTE FUNCTION sync_booking_hold();
CREATE FUNCTION sync_maintenance_hold() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM venue_holds WHERE maintenance_id = NEW.id;
  INSERT INTO venue_holds (venue_id, period, maintenance_id)
  VALUES (NEW.venue_id, tstzrange(NEW.start_time, NEW.end_time, '[)'), NEW.id);
  RETURN NULL;
END $$;
CREATE TRIGGER maintenance_hold AFTER INSERT OR UPDATE ON venue_maintenance FOR EACH ROW EXECUTE FUNCTION sync_maintenance_hold();

CREATE TABLE booking_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id uuid NOT NULL REFERENCES bookings ON DELETE CASCADE,
  actor_id uuid REFERENCES users ON DELETE SET NULL,
  action text NOT NULL, note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX booking_history_idx ON booking_history (booking_id, id);

-- ───────────── Events ─────────────
CREATE TABLE events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  club_id uuid, venue_id uuid NOT NULL,
  booking_id uuid UNIQUE REFERENCES bookings ON DELETE SET NULL,
  title text NOT NULL, description text NOT NULL DEFAULT '',
  category text NOT NULL CHECK (category IN ('Music','Dance','Technology','Gaming','Entrepreneurship','Workshops','Sports','Art','Food','Comedy')),
  performer text, start_time timestamptz NOT NULL, end_time timestamptz NOT NULL,
  requires_registration boolean NOT NULL DEFAULT false,
  capacity int CHECK (capacity IS NULL OR capacity > 0),
  registered_count int NOT NULL DEFAULT 0 CHECK (registered_count >= 0),
  featured boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, festival_id),
  FOREIGN KEY (venue_id, festival_id) REFERENCES venues (id, festival_id) ON DELETE CASCADE,
  FOREIGN KEY (club_id, festival_id) REFERENCES clubs (id, festival_id) ON DELETE CASCADE,
  CHECK (end_time > start_time),
  CONSTRAINT registrations_within_capacity CHECK (capacity IS NULL OR registered_count <= capacity)
);
CREATE INDEX events_time_idx ON events (festival_id, start_time);
CREATE INDEX events_venue_idx ON events (venue_id, start_time);

CREATE TABLE event_registrations (
  event_id uuid NOT NULL REFERENCES events ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX registrations_user_idx ON event_registrations (user_id);
CREATE TABLE event_favourites (
  event_id uuid NOT NULL REFERENCES events ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, PRIMARY KEY (user_id, event_id)
);
CREATE TABLE itinerary_items (
  event_id uuid NOT NULL REFERENCES events ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  reminded_at timestamptz, PRIMARY KEY (user_id, event_id)
);

-- ───────────── Operations ─────────────
CREATE TABLE announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  title text NOT NULL, body text NOT NULL,
  category text NOT NULL CHECK (category IN ('schedule','venue','general','capacity','operational','urgent')),
  audience text NOT NULL CHECK (audience IN ('everyone','attendee','vendor','club','guest','security','event','venue')),
  event_id uuid REFERENCES events ON DELETE CASCADE, venue_id uuid REFERENCES venues ON DELETE CASCADE,
  recipients int NOT NULL DEFAULT 0,
  created_by uuid REFERENCES users ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX announcements_idx ON announcements (festival_id, created_at DESC);
CREATE TABLE notifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  kind text NOT NULL, title text NOT NULL, body text NOT NULL DEFAULT '', link text,
  read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications (user_id, festival_id, id DESC);
CREATE INDEX notifications_unread_idx ON notifications (user_id, festival_id) WHERE read_at IS NULL;

CREATE TABLE incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('medical','security','crowd','technical','facility','lost_found','other')),
  severity text NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  venue_id uuid REFERENCES venues ON DELETE SET NULL, location text NOT NULL DEFAULT '',
  description text NOT NULL,
  reporter_id uuid REFERENCES users ON DELETE SET NULL, assigned_to uuid REFERENCES users ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved')),
  resolution text, created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz,
  CHECK ((status = 'resolved') = (resolved_at IS NOT NULL))
);
CREATE INDEX incidents_idx ON incidents (festival_id, status, created_at DESC);

CREATE TABLE audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  festival_id uuid REFERENCES festivals ON DELETE CASCADE,
  actor_id uuid REFERENCES users ON DELETE SET NULL,
  action text NOT NULL, entity text NOT NULL, entity_id text, meta jsonb NOT NULL DEFAULT '{}',
  request_id text, ip text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_time_idx ON audit_logs (festival_id, id DESC);

CREATE TABLE activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  kind text NOT NULL, message text NOT NULL, amount_paise bigint,
  severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('info','good','warn','bad')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_idx ON activity (festival_id, id DESC);

CREATE TABLE simulation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  festival_id uuid REFERENCES festivals ON DELETE CASCADE,
  source_festival_id uuid NOT NULL REFERENCES festivals ON DELETE CASCADE,
  scenario text NOT NULL, seed int NOT NULL,
  speed int NOT NULL CHECK (speed BETWEEN 1 AND 10), intensity int NOT NULL CHECK (intensity BETWEEN 1 AND 5),
  status text NOT NULL CHECK (status IN ('running','paused','stopped','completed','failed','interrupted')),
  tick int NOT NULL DEFAULT 0, stats jsonb NOT NULL DEFAULT '{}', log jsonb NOT NULL DEFAULT '[]', error text,
  started_by uuid REFERENCES users ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz
);
