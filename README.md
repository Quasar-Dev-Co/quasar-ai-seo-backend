# Quasar AI SEO Backend

Node.js and TypeScript backend service for running full SEO audit jobs.

## What this backend is for

- accept audit creation requests from the frontend
- run long audit jobs outside the Next.js app
- manage crawl, keyword, analysis, and reporting stages
- expose audit status and results through an API

## Suggested architecture

- `Next.js` frontend for dashboard and report views
- this backend for API, queues, workers, and integrations
- `PostgreSQL` for persistence
- `Redis` + `BullMQ` for background jobs

## Current scaffold

- Express API server
- environment configuration with `zod`
- logging with `pino`
- Redis and BullMQ queue foundation
- audit module with create, list, and get endpoints
- placeholder audit pipeline services

## Endpoints

- `GET /health`
- `GET /api/audits`
- `POST /api/audits`
- `GET /api/audits/:id`

## Run locally

```bash
npm install
cp .env.example .env
npm run dev
```

## Next backend steps

1. add Prisma and PostgreSQL models
2. add BullMQ workers for crawl and enrichment stages
3. integrate DataForSEO, PageSpeed, and AI providers
4. generate structured report payloads and PDF exports
