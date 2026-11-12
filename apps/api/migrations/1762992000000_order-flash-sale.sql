-- Up Migration

ALTER TABLE orders ADD COLUMN flash_sale_id bigint REFERENCES flash_sales (id) ON DELETE SET NULL;

-- Down Migration

ALTER TABLE orders DROP COLUMN flash_sale_id;
