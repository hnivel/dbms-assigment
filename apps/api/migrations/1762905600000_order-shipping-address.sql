-- Up Migration

ALTER TABLE orders ADD COLUMN shipping_address jsonb;
UPDATE orders o
SET shipping_address = jsonb_build_object('line', a.line, 'city', a.city, 'phone', a.phone)
FROM addresses a
WHERE a.id = o.address_id;

-- Down Migration

ALTER TABLE orders DROP COLUMN shipping_address;
