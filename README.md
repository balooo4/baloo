# Baloo Barbers

Local-first MVP platform for a barbershop: **Next.js 16 (App Router)** + **Payload CMS v3** + **PostgreSQL 16** + **Tailwind CSS v4**, in a single repo.

## Requirements

- Node.js **24 LTS** (`nvm use` — see `.nvmrc`; Payload 3.94 requires Node ≥ 22.23.5)
- Docker (for the local PostgreSQL)

## Run locally

```bash
nvm use                       # Node 24
cp .env.example .env          # then set PAYLOAD_SECRET (openssl rand -hex 32)
npm run db:up                 # starts postgres:16 on localhost:5432 (db: barbershop)
npm install
npm run dev                   # http://localhost:3000  →  admin: http://localhost:3000/admin
```

On first visit to `/admin` you'll be asked to create the first admin user.
In development, Payload's Postgres adapter auto-syncs the schema (`push` mode), so no migrations are needed yet.
Before deploying to production, create migrations with `npm run payload migrate:create`.

## Useful scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Next.js + Payload dev server |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run generate:types` | Regenerate `src/payload-types.ts` after schema changes |
| `npm run generate:importmap` | Regenerate admin import map (after adding custom admin components) |
| `npm run db:up` / `db:down` | Start / stop local PostgreSQL |

## Structure

```
src/
  access/            shared access-control helpers
  app/(frontend)/    public site (Tailwind) — placeholder for now
  app/(payload)/     Payload admin + REST/GraphQL routes (generated)
  collections/       Barbers, Services, Appointments, BlockedSlots, Products, Media, Users
  fields/            reusable fields (slug, seo, time range)
  globals/           SiteSettings
  utilities/         slugify (uk transliteration), time helpers
  payload.config.ts
  payload-types.ts   generated
```

Admin UI defaults to Ukrainian (English available in the user's account settings).
