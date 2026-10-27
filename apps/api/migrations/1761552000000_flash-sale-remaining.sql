-- Up Migration

ALTER TABLE flash_sales ADD COLUMN remaining integer NOT NULL DEFAULT 0 CHECK (remaining >= 0);
UPDATE flash_sales SET remaining = quantity;
CREATE INDEX flash_sales_window_idx ON flash_sales (starts_at, ends_at);

-- Down Migration

DROP INDEX flash_sales_window_idx;
ALTER TABLE flash_sales DROP COLUMN remaining;
