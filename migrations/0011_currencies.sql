-- Amounts in the visitor's own currency.
-- One row: units of each currency for one US dollar, refreshed once a day.
CREATE TABLE exchange_rates (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  as_of TEXT NOT NULL,
  rates TEXT NOT NULL,
  fetched_at TEXT NOT NULL
);
-- Chosen by the person. NULL: from the country in their profile, or where they are visiting from.
ALTER TABLE users ADD COLUMN currency TEXT;
