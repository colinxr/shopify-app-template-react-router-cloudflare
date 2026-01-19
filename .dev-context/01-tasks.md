# Cloudflare Worker Implementation Tasks

## Overview

Break down the Cloudflare Worker implementation into small, reviewable PRs. Each commit should leave the codebase in a working state.

---

## Phase 1: Dependencies & Build Configuration

### Ticket 1: Add Cloudflare Worker dependencies

**Goal:** Add required dependencies for Cloudflare Workers support.

**Changes:**

- Add `@cloudflare/vite-plugin` to dependencies
- Add `@cloudflare/workers-types` to devDependencies
- Add `vite` to dependencies (if not present)

**Commit message:**

```
chore: add Cloudflare Worker dependencies

- @cloudflare/vite-plugin: Vite plugin for building workers
- @cloudflare/workers-types: TypeScript types for Worker globals
```

**Verification:**

- `npm install` completes without errors
- Types are recognized in TypeScript files

---

### Ticket 2: Create worker Vite configuration

**Goal:** Create a Vite config that builds for Cloudflare Workers with import redirection.

**Changes:**

- Create `vite.worker.config.ts` with:
  - Import redirect plugin for `shopify.server` → `shopify.server.worker.ts`
  - Import redirect plugin for `entry.server` → `entry.server.worker.tsx`
  - SSR build targeting `es2022`
  - `process.env.TARGET` define for "worker"
  - Web Worker SSR settings

**Commit message:**

```
feat: create worker Vite configuration with import redirection

- Custom plugin redirects server imports to worker-specific implementations
- Targets es2022 for modern worker features
- Defines TARGET=worker for environment detection
```

**Files created:**

- `vite.worker.config.ts`

**Verification:**

- Config loads without errors
- Import redirection logic is testable

---

### Ticket 3: Add worker build scripts to package.json

**Goal:** Add npm scripts for building and deploying workers.

**Changes:**

- Add `build:worker` script
- Add `dev:wrangler` script
- Add `deploy` script
- Add `db:migrate:remote` script

**Commit message:**

```
chore: add Cloudflare Worker npm scripts

- build:worker: Build for Cloudflare with Prisma generation
- dev:wrangler: Run local dev server with Wrangler
- deploy: Build and deploy to Cloudflare
- db:migrate:remote: Run migrations on remote D1
```

**Verification:**

- Scripts are recognized by npm
- Build completes with correct output

---

## Phase 2: Database Layer

### Ticket 4: Update Prisma schema for D1 compatibility

**Goal:** Add driverAdapters preview feature and update session model.

**Changes:**

- Update `prisma/schema.prisma`:
  - Add `previewFeatures = ["driverAdapters"]`
  - Add `engineType = "library"`
  - Add `Session` model with all required fields
  - Add index on `shop` field

**Commit message:**

```
feat: update Prisma schema for D1 compatibility

- Enable driverAdapters preview feature for D1 support
- Add Session model with Shopify session fields
- Add index on shop for faster lookups
```

**Verification:**

- `npx prisma generate` completes successfully
- Generated client has D1 adapter support

---

### Ticket 5: Implement async-local-storage database layer

**Goal:** Create db.server.ts with request-scoped Prisma client for workers.

**Changes:**

- Create `app/db.server.ts`:
  - Import `PrismaClient` and `PrismaD1`
  - Export `prismaStorage` AsyncLocalStorage
  - Create `createPrismaClient` factory
  - Add `isCloudflareWorker` detection
  - Export proxy `prisma` that auto-selects correct client
  - Export `createPrismaClient` for manual instantiation

**Commit message:**

```
feat: implement async-local-storage database layer

- Request-scoped Prisma client using AsyncLocalStorage
- Auto-detects Cloudflare vs Node.js environment
- Factory function for creating clients with D1 adapter
- Proxy export provides seamless cross-platform imports
```

**Files created:**

- `app/db.server.ts`

**Verification:**

- Prisma client works in both environments
- No connection leaks between requests

---

### Ticket 6: Create D1-compatible session storage

**Goal:** Implement SessionStorage interface for Cloudflare Workers.

**Changes:**

- Create `app/worker-session-storage.ts`:
  - Implement `SessionStorage` interface
  - Use Prisma for persistence
  - Handle D1 race conditions with upsert retry
  - Map Session objects to/from Prisma rows
  - Support online access user info

**Commit message:**

```
feat: create D1-compatible session storage

- Implements Shopify SessionStorage interface
- Stores sessions in Prisma with D1 adapter
- Handles race conditions with upsert pattern
- Maps Shopify Session objects to database rows
```

**Files created:**

- `app/worker-session-storage.ts`

**Verification:**

- Session storage operations work correctly
- Migrations create required Session table

---

## Phase 3: Shopify Server Layer

### Ticket 7: Create worker-specific Shopify server module

**Goal:** Create Shopify server with lazy initialization pattern for Workers.

**Changes:**

- Create `app/shopify.server.worker.ts`:
  - Import web-api adapter
  - Export `initShopify(env)` function
  - Use module singletons for state
  - Implement proxy pattern for `authenticate`, `unauthenticated`, `sessionStorage`
  - Export all ShopifyApp exports

**Commit message:**

```
feat: create worker-specific Shopify server with lazy init

- Lazy initialization pattern for Cloudflare Workers
- Module-singleton stores initialized app instance
- Proxy pattern forwards to initialized instance
- Enables runtime env vars that aren't available at build time
```

**Files created:**

- `app/shopify.server.worker.ts`

**Verification:**

- `initShopify` can be called with runtime env
- All exports work after initialization

---

### Ticket 8: Update Node.js Shopify server with no-op initShopify

**Goal:** Add initShopify compatibility to existing Node.js server.

**Changes:**

- Update `app/shopify.server.ts`:
  - Add no-op `initShopify(env)` function
  - Ensure all exports match worker version
  - Keep existing module-level initialization

**Commit message:**

```
chore: add initShopify compatibility to Node.js server

- Add no-op initShopify for worker entry compatibility
- Ensure consistent exports between Node.js and Worker versions
```

**Files modified:**

- `app/shopify.server.ts`

**Verification:**

- Node.js server still works as before
- `initShopify` is callable without error

---

## Phase 4: Entry Points

### Ticket 9: Create worker entry server (SSR)

**Goal:** Create Cloudflare-compatible SSR entry point using Web Streams.

**Changes:**

- Create `app/entry.server.worker.tsx`:
  - Use `renderToReadableStream` instead of Node streams
  - Remove PassThrough stream handling
  - Handle bot requests with `allReady`
  - Keep signature compatible with React Router

**Commit message:**

```
feat: create worker entry server with Web Streams

- Use renderToReadableStream for Cloudflare-compatible streaming
- Remove Node.js stream dependencies
- Handle bot requests for SEO optimization
- Maintains React Router entry point signature
```

**Files created:**

- `app/entry.server.worker.tsx`

**Verification:**

- SSR renders correctly in worker environment
- Streaming works without Node.js streams

---

### Ticket 10: Create worker main entry point

**Goal:** Create the main fetch handler for Cloudflare Workers.

**Changes:**

- Create `app/entry.worker.ts`:
  - Define `Env` interface for type safety
  - Create Prisma client with D1 binding
  - Initialize Shopify with env vars
  - Wrap handler with AsyncLocalStorage
  - Export default fetch handler

**Commit message:**

```
feat: create main worker entry point

- Type-safe environment variable interface
- Request-scoped Prisma client creation
- Shopify initialization at request start
- AsyncLocalStorage for dependency injection
- Cloudflare Worker fetch handler export
```

**Files created:**

- `app/entry.worker.ts`

**Verification:**

- Worker compiles without type errors
- Fetches are handled correctly

---

## Phase 5: Deployment Configuration

### Ticket 11: Create wrangler.toml configuration

**Goal:** Configure Cloudflare Workers deployment.

**Changes:**

- Create `wrangler.toml`:
  - Set name and main entry point
  - Configure compatibility date and flags
  - Add D1 database binding
  - Add observability settings
  - Add vars section

**Commit message:**

```
feat: create wrangler deployment configuration

- Configure D1 database binding
- Set compatibility flags for nodejs_compat
- Add observability logging
- Document required environment variables
```

**Files created:**

- `wrangler.toml`

**Verification:**

- Wrangler recognizes the config
- Local dev runs without errors

---

### Ticket 12: Update environment template

**Goal:** Document required environment variables for workers.

**Changes:**

- Update `.env`:
  - Add all required Shopify variables
  - Add `TARGET` variable documentation
  - Add database URL
- Add Cloudflare secrets documentation in template

**Commit message:**

```
docs: document required environment variables

- Add Shopify API credentials and scopes
- Document Cloudflare-specific secrets
- Add helper comments for secret management
```

**Files modified:**

- `.env` (or create if doesn't exist)

**Verification:**

- All required variables are documented
- Secrets can be set via wrangler CLI

---

## Phase 6: Testing & Validation

### Ticket 13: Create worker build verification test

**Goal:** Ensure worker build produces valid output.

**Changes:**

- Create verification script or test that:
  - Runs `npm run build:worker`
  - Checks output file exists
  - Validates exports are present

**Commit message:**

```
test: add worker build verification

- Verifies build:worker produces valid output
- Checks entry point exports are present
- Ensures worker can be deployed
```

**Files created:**

- `scripts/verify-worker-build.mjs` (or similar)

**Verification:**

- Build output is valid
- Worker deploys without errors

---

### Ticket 14: Add integration test for async-local-storage

**Goal:** Verify database layer works correctly across requests.

**Changes:**

- Create integration test:
  - Simulates multiple concurrent requests
  - Verifies Prisma clients are isolated
  - Confirms no state leakage

**Commit message:**

```
test: verify request-scoped Prisma isolation

- Simulates concurrent requests
- Verifies AsyncLocalStorage isolates clients
- Ensures no cross-request state pollution
```

**Files created:**

- `__tests__/integration/prisma-isolation.test.ts`

**Verification:**

- Tests pass with correct isolation behavior

---

## Summary

| Phase | Tickets | Focus Area                    |
| ----- | ------- | ----------------------------- |
| 1     | 1-3     | Build configuration & scripts |
| 2     | 4-6     | Database layer (Prisma + D1)  |
| 3     | 7-8     | Shopify server abstraction    |
| 4     | 9-10    | Worker entry points           |
| 5     | 11-12   | Deployment configuration      |
| 6     | 13-14   | Testing & validation          |

Each ticket should be reviewable in isolation and leave the codebase functional. After all tickets, the application can run with `npm run dev:wrangler` and deploy with `npm run deploy`.
