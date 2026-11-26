"""Workload of the Query Processing experiments (report Section 5.4, Appendix C) for demo 03.

Same generator, seed and scale as the query-dbms repository, so the demo runs on the data the report
measured. Standard library only. Writes into the directory given as the first argument:
  products.csv, customers.csv, orders.csv, order_items.csv   rows for the PostgreSQL schema demo_qp
  redis.resp                                                 the Redis layout of the report, as RESP
                                                             commands for `redis-cli --pipe`, with every
                                                             key under the demo:qp: prefix
"""
from __future__ import annotations

import csv
import json
import random
import sys
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

CATEGORIES = ("electronics", "books", "home", "fashion", "sports", "beauty", "toys", "grocery")
ADJECTIVES = ("Smart", "Eco", "Premium", "Classic", "Ultra", "Compact", "Pro", "Essential")
NOUNS = ("Kit", "Device", "Set", "Collection", "Pack", "Series", "Bundle", "Edition")
STATUSES = ("completed", "completed", "completed", "shipped", "processing", "cancelled")
PRODUCTS, CUSTOMERS, ORDERS = 10_000, 5_000, 40_000  # scale "demo" of query-dbms
SEED = 20261008
PREFIX = "demo:qp:"


def generate():
    rng = random.Random(SEED)
    products, prices, categories = [], {}, {}
    for product_id in range(1, PRODUCTS + 1):
        category = CATEGORIES[(product_id - 1) % len(CATEGORIES)]
        price = Decimal(rng.randrange(500, 200_001)) / 100
        prices[product_id], categories[product_id] = price, category
        products.append((
            product_id,
            f"{ADJECTIVES[product_id % len(ADJECTIVES)]} {category.title()} {NOUNS[product_id % len(NOUNS)]} {product_id}",
            category, f"{price:.2f}", rng.randrange(0, 501), f"{rng.uniform(2.5, 5.0):.2f}",
        ))
    customers = [(c, f"Customer {c}", f"customer{c}@example.test") for c in range(1, CUSTOMERS + 1)]

    orders, items = [], []
    units, revenue = defaultdict(int), defaultdict(Decimal)
    base = datetime(2024, 1, 1, tzinfo=timezone.utc)
    item_id = 1
    hot_limit = max(10, PRODUCTS // 100)
    for order_id in range(1, ORDERS + 1):
        customer_id = rng.randrange(1, CUSTOMERS + 1)
        created_at = base + timedelta(minutes=rng.randrange(0, 730 * 24 * 60))
        status = rng.choice(STATUSES)
        count = rng.randint(1, 5)
        chosen: set[int] = set()
        while len(chosen) < count:
            chosen.add(rng.randrange(1, hot_limit + 1) if rng.random() < 0.45 else rng.randrange(1, PRODUCTS + 1))
        total = Decimal("0")
        for product_id in sorted(chosen):
            quantity = rng.randint(1, 4)
            total += prices[product_id] * quantity
            items.append((item_id, order_id, product_id, quantity, f"{prices[product_id]:.2f}"))
            if status != "cancelled":
                units[product_id] += quantity
                revenue[product_id] += prices[product_id] * quantity
            item_id += 1
        orders.append((order_id, customer_id, created_at.isoformat(), status, f"{total:.2f}"))
    sales = [(p, categories[p], units[p], revenue[p]) for p in range(1, PRODUCTS + 1)]
    return products, customers, orders, items, sales


def resp(out, *args) -> None:
    parts = [str(a).encode() for a in args]
    out.write(b"*%d\r\n" % len(parts))
    for part in parts:
        out.write(b"$%d\r\n%s\r\n" % (len(part), part))


def main(directory: str) -> None:
    out_dir = Path(directory)
    products, customers, orders, items, sales = generate()
    tables = {
        "products": (("product_id", "name", "category", "price", "stock", "rating"), products),
        "customers": (("customer_id", "name", "email"), customers),
        "orders": (("order_id", "customer_id", "created_at", "status", "total_amount"), orders),
        "order_items": (("order_item_id", "order_id", "product_id", "quantity", "unit_price"), items),
    }
    for name, (header, rows) in tables.items():
        with (out_dir / f"{name}.csv").open("w", newline="", encoding="utf-8") as handle:
            writer = csv.writer(handle)
            writer.writerow(header)
            writer.writerows(rows)

    # Redis layout of query-dbms (src/loaders.py): product Hashes, rolled-up product sales in integer
    # cents, the best-seller Sorted Set, the precomputed dashboard Hash, order Hashes with their items as
    # JSON and one Sorted Set of order ids per customer.
    items_by_order = defaultdict(list)
    for item in items:
        items_by_order[item[1]].append(dict(zip(tables["order_items"][0], map(str, item))))
    by_category = defaultdict(Decimal)
    with (out_dir / "redis.resp").open("wb") as out:
        for row in products:
            fields = [v for pair in zip(tables["products"][0], row) for v in pair]
            resp(out, "HSET", f"{PREFIX}product:{row[0]}", *fields)
        for product_id, category, sold, money in sales:
            resp(out, "HSET", f"{PREFIX}product_sales:{product_id}", "product_id", product_id,
                 "category", category, "units_sold", sold, "revenue_cents", int(money * 100))
            resp(out, "ZADD", f"{PREFIX}ranking:best_sellers", sold, product_id)
            by_category[category] += money
        dashboard = [v for c, m in by_category.items() for v in (c, int(m * 100))]
        resp(out, "HSET", f"{PREFIX}dashboard:revenue_by_category", *dashboard)
        for row in orders:
            fields = [v for pair in zip(tables["orders"][0], row) for v in pair]
            resp(out, "HSET", f"{PREFIX}order:{row[0]}", *fields)
            resp(out, "SET", f"{PREFIX}order_items:{row[0]}", json.dumps(items_by_order[row[0]], separators=(",", ":")))
            resp(out, "ZADD", f"{PREFIX}customer_orders:{row[1]}", datetime.fromisoformat(row[2]).timestamp(), row[0])
    print(f"{len(products)} products, {len(customers)} customers, {len(orders)} orders, {len(items)} order items (seed {SEED})")


if __name__ == "__main__":
    main(sys.argv[1])
