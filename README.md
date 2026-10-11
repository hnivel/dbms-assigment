# BK Mart

E-commerce web application for the Database Management Systems assignment (CO3021, HK261): an electronics store whose orders, payments and stock live in **PostgreSQL** and whose sessions, carts, caches, rankings and counters live in **Redis**.

| | |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, shadcn/ui, TanStack Query, React Hook Form |
| Backend | Node.js 24, Express 5, TypeScript, node-postgres (hand-written SQL), node-pg-migrate, express-session with Redis |
| Databases | PostgreSQL 18, Redis 8 (Docker Compose) |
| Tooling | pnpm workspaces, ESLint, Prettier, Vitest, Husky |

## Quick start

```bash
pnpm install
pnpm setup:env
pnpm db:up
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Then open http://localhost:5173.

## Documents

- `PLAN.md`: what the application does, data design, query coverage, team and sprints.
- `SCENARIOS.md`: the database problems the shop solves with PostgreSQL and Redis, and how each is demonstrated.
- `CONTRIBUTING.md`: setup, code structure, workflow and Definition of Done.
