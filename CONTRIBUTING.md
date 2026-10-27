# Contributing to BK Mart

This guide explains how to set up the project, how the code is organized and how we work together. Read `PLAN.md` for what we build and `SCENARIOS.md` for the database scenarios behind it.

## 1. Prerequisites

| Tool | Version | Check |
|---|---|---|
| Node.js | 24 or newer (see `.nvmrc`) | `node -v` |
| pnpm | 12 (pinned in `package.json`) | `pnpm -v` (install with `corepack enable`) |
| Docker with Compose | recent | `docker compose version` |
| Git | any recent | `git --version` |

Recommended editor: VS Code with the ESLint, Prettier and Tailwind CSS IntelliSense extensions.

## 2. Setup

```bash
pnpm install          # installs every workspace
pnpm setup:env        # creates .env with generated secrets (never commit .env)
pnpm db:up            # starts PostgreSQL 18 and Redis 8 in Docker
pnpm db:migrate       # creates all tables
pnpm db:seed          # creates the admin account and sample categories
pnpm dev              # API on port 3000, web app on http://localhost:5173
```

Notes:

- The databases listen on the default host ports **5432** (PostgreSQL) and **6379** (Redis). If another project already uses them, stop it or change `PGPORT` / `REDIS_PORT` in `.env`.
- A read-only PostgreSQL replica listens on **5433** and serves product search. Remove `PGREAD_HOST` / `PGREAD_PORT` from `.env` to read from the primary instead.
- The seeded admin account is `admin@bkmart.local`; its password is the `SEED_ADMIN_PASSWORD` value in your own `.env`.
- Never paste passwords, `.env` contents or session cookies into chats, issues, screenshots or commits.

## 3. Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Runs the API (auto-restart) and the web app (hot reload) |
| `pnpm typecheck` | TypeScript check in every workspace |
| `pnpm lint` / `pnpm format` | ESLint / Prettier on the whole repository |
| `pnpm test` | Unit tests (Vitest, no database needed) |
| `pnpm --filter @bk-mart/api test:integration` | Integration tests against the running databases (checkout, cancel, flash sale) |
| `pnpm --filter @bk-mart/api demo:flash-sale` | Scenario 5 demo: 200 simultaneous buyers for 50 units in each mode |
| `pnpm build` | Production build of the API and the web app |
| `pnpm db:up` / `pnpm db:down` | Start / stop the databases (data is kept in Docker volumes) |
| `pnpm db:migrate` | Apply pending migrations |
| `pnpm db:seed full` | On an empty database: 10,000 products, 2,000 customers, 50,000 orders and 30,000 reviews for the demos (about 10 s); `pnpm db:seed` alone creates a small catalogue |
| `pnpm --filter @bk-mart/api migrate down` | Undo the last migration |
| `pnpm --filter @bk-mart/api migrate:create <name>` | Create a new SQL migration file |
| `docker compose down -v` | Delete the databases completely (then migrate and seed again) |

To open the databases directly: `docker compose exec postgres psql -U bkmart -d bkmart` and `docker compose exec redis redis-cli`.

## 4. Repository Layout

```
apps/
  api/                 Express REST API (TypeScript)
    migrations/        SQL migrations (node-pg-migrate)
    scripts/           migrate and seed scripts
    src/
      config/env.ts    environment variables, validated with zod
      db/              PostgreSQL pool and withTransaction helper
      redis/           Redis client
      middleware/      validation, authentication, error handling
      modules/<name>/  one folder per feature (see section 5)
      app.ts           Express app: middleware and route mounting
      server.ts        process entry point
    test/              API tests (Vitest + Supertest)
  web/                 React web application (Vite)
    src/
      app/             router and providers
      components/ui/   shadcn/ui components (generated, do not edit by hand)
      components/      shared app components (layout, form fields)
      features/<name>/ one folder per feature: api.ts (hooks) + pages
      lib/             api client and helpers
packages/
  shared/              zod schemas and types used by BOTH api and web
```

## 5. Frontend: adding a page

1. Create `apps/web/src/features/<name>/`.
2. Put the data hooks in `api.ts`: `useQuery` for reads, `useMutation` for writes, built on `api.get/post/patch/delete` from `lib/api-client.ts`. See `features/auth/api.ts`.
3. Build pages with the components in `components/ui`. Need another shadcn component? Run `pnpm dlx shadcn@latest add <component>` inside `apps/web` instead of writing it by hand.
4. Forms use React Hook Form with `zodResolver` and the **same schema** from `@bk-mart/shared` that the API validates with, so both sides agree on the rules.
5. Register the route in `app/router.tsx`.
6. Every page handles loading, empty and error states.

Styling: Tailwind utility classes only; no new CSS files. Use `cn()` from `lib/utils.ts` to combine classes.

## 6. Backend: adding a feature

Every feature is a module in `apps/api/src/modules/<name>/` with four files. Copy `modules/categories` as the template.

| File | Responsibility | Rules |
|---|---|---|
| `<name>.routes.ts` | URLs, middleware order | Validate every input with `validate('body' \| 'query' \| 'params', schema)`; protect with `requireAuth` or `requireRole('admin')` |
| `<name>.controller.ts` | HTTP in, HTTP out | Read input from `res.locals.body/query/params` (already validated); no SQL here |
| `<name>.service.ts` | Business rules | Throw `notFound()`, `conflict()`, ... from `lib/errors.ts`; never send responses |
| `<name>.repository.ts` | SQL only | Hand-written, parameterised SQL (`$1, $2`); map snake_case rows to camelCase objects |

Steps:

1. Add the request/response schemas to `packages/shared/src/schemas/<name>.ts` and export them from `packages/shared/src/index.ts`.
2. Write the repository, service, controller and routes.
3. Mount the router in `apps/api/src/app.ts`.
4. Add tests in `apps/api/test/`.

Database rules:

- **Never** build SQL by concatenating user input; always use `$n` parameters.
- Several statements that must succeed or fail together go through `withTransaction(async (client) => ...)`, passing `client` to each repository call.
- Constraint errors from PostgreSQL (unique, foreign key, check) are turned into 409/400 responses by the error handler automatically.
- Write SQL readable enough to quote in the report: the assignment grades the query types (insert, delete, update, single and composite conditions, join, subquery, aggregate).

Redis rules:

- PostgreSQL is the source of truth. Redis holds sessions, carts, caches, rankings and counters only.
- Every key has a prefix (`cart:`, `cache:product:`, ...) and, except rankings, an expiry. See `PLAN.md` section 4.2 before adding a new key.
- After any write that changes cached data, delete the matching cache key.

## 7. Database migrations

- Create one with `pnpm --filter @bk-mart/api migrate:create add-something`. It is a `.sql` file with an `-- Up Migration` and a `-- Down Migration` section; write both.
- **Never edit a migration that is already on `main`.** Add a new one instead.
- Run `pnpm db:migrate` after pulling changes that contain new migrations.

## 8. Troubleshooting

| Problem | Fix |
|---|---|
| `port is already allocated` on `pnpm db:up` | Another container uses the port; change `PGPORT` or `REDIS_PORT` in `.env` |
| `Invalid environment configuration` when starting the API | `.env` is missing or a value is empty; run `pnpm setup:env` on a fresh clone |
| `relation "..." does not exist` | Run `pnpm db:migrate` |
| pnpm warns about ignored build scripts | Only `argon2` and `esbuild` are allowed (in `pnpm-workspace.yaml`); ask before adding others |
| Login works but the next request is logged out | Use the web app through `http://localhost:5173` (the dev proxy keeps the cookie on one origin) |
| Database in a bad state | `docker compose down -v`, then `pnpm db:up && pnpm db:migrate && pnpm db:seed` |
