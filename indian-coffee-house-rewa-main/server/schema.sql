CREATE TABLE IF NOT EXISTS reservations (
id SERIAL PRIMARY KEY,
name VARCHAR(120) NOT NULL,
phone VARCHAR(30) NOT NULL,
reservation_date DATE NOT NULL,
reservation_time TIME NOT NULL,
guests INTEGER NOT NULL CHECK (guests BETWEEN 1 AND 50),
status VARCHAR(20) NOT NULL DEFAULT 'pending'
CHECK (status IN ('pending','confirmed','cancelled','completed')),
created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS reservations_date_idx ON reservations(reservation_date);