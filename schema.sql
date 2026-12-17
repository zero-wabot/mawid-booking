-- D1 schema for the booking template
CREATE TABLE IF NOT EXISTS bookings (
  id           TEXT PRIMARY KEY,
  service_id   TEXT NOT NULL,
  service_name TEXT NOT NULL,
  price        INTEGER NOT NULL DEFAULT 0,
  date         TEXT NOT NULL,              -- YYYY-MM-DD
  time         TEXT NOT NULL,              -- HH:MM (24h)
  name         TEXT NOT NULL,
  phone        TEXT NOT NULL,              -- normalized: 1xxxxxxxxx
  notes        TEXT,
  status       TEXT NOT NULL DEFAULT 'pending',  -- pending | confirmed | cancelled
  created_at   TEXT NOT NULL
);

-- ميعاد واحد فعّال لكل وقت في اليوم (يلغي التكرار حتى لو الاتنين ضغطوا في نفس اللحظة)
CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_slot
  ON bookings(date, time) WHERE status IN ('pending', 'confirmed');

CREATE INDEX IF NOT EXISTS idx_bookings_date  ON bookings(date);
CREATE INDEX IF NOT EXISTS idx_bookings_phone ON bookings(phone);
