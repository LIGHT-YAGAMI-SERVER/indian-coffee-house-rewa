-- Reference schema for Indian Coffee House Rewa.
-- server/server.js creates these tables and indexes automatically at startup.
-- Do not run this file against an existing database as a migration; it does not
-- alter or rename existing columns.

CREATE TABLE IF NOT EXISTS reservations (
  id SERIAL PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  email VARCHAR(255) NOT NULL,
  date DATE NOT NULL,
  time TIME NOT NULL,
  guests INTEGER NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  confirmed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS reviews (
  id SERIAL PRIMARY KEY,
  name VARCHAR(60) NOT NULL,
  rating INTEGER NOT NULL,
  review VARCHAR(500) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_reservations_date_time
  ON reservations(date, time);

CREATE INDEX IF NOT EXISTS idx_reservations_email
  ON reservations(email);

CREATE INDEX IF NOT EXISTS idx_reviews_status
  ON reviews(status);

CREATE TABLE IF NOT EXISTS assistant_messages (
  id BIGSERIAL PRIMARY KEY,
  role VARCHAR(12) NOT NULL CHECK (role IN ('user', 'assistant')),
  message TEXT NOT NULL,
  source VARCHAR(20) NOT NULL DEFAULT 'rules',
  is_admin BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_assistant_messages_created
  ON assistant_messages(created_at DESC);


-- Admin-managed knowledge used by the ICH Café Assistant.
CREATE TABLE IF NOT EXISTS assistant_knowledge (
  id BIGSERIAL PRIMARY KEY,
  category VARCHAR(60) NOT NULL,
  title VARCHAR(160) NOT NULL,
  content TEXT NOT NULL,
  keywords TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_assistant_knowledge_active
  ON assistant_knowledge(is_active, category);
