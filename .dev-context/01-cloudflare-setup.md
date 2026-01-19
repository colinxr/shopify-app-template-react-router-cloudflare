Implementation Plan for Fork
Here's a step-by-step plan to apply these changes to the upstream Shopify React Router template:
Phase 1: Build Configuration

1. Create vite.worker.config.ts with custom import redirect plugin
2. Add "build:worker" script to package.json
3. Update wrangler.toml with D1 binding
   Phase 2: Entry Points
4. Copy entry.server.tsx → entry.server.worker.tsx (convert to Web Streams)
5. Create entry.worker.ts (main fetch handler)
6. Add initShopify() call at start of each request
   Phase 3: Shopify Configuration
7. Create shopify.server.worker.ts with lazy initialization
8. Export Proxy objects for authenticate, unauthenticated, sessionStorage
9. Update shopify.server.ts to include no-op initShopify()
   Phase 4: Database
10. Update prisma/schema.prisma with driverAdapters preview feature
11. Create db.server.ts with AsyncLocalStorage pattern
12. Ensure D1 adapter is used in production
    Phase 5: Session Storage
13. Create worker-session-storage.ts implementing SessionStorage interface
14. Configure in both shopify.server.ts and shopify.server.worker.ts
    Phase 6: Testing & Validation
15. Ensure npm run build:worker works
16. Test with npx wrangler dev
17. Verify Prisma migrations work with D1
    Dependencies to Add
    {
    @cloudflare/vite-plugin: ^1.0.0,
    @cloudflare/workers-types: ^4.0.0,
    @prisma/adapter-d1: ^6.0.0,
    vite: ^6.0.0
    }
    Commands to Add
    {
    build:worker: prisma generate && TARGET=worker react-router build --config vite.worker.config.ts,
    dev:wrangler: npx wrangler dev --config wrangler.toml,
    deploy: npm run build:worker && npx wrangler deploy,
    db:migrate:remote: npx wrangler d1 execute <db-name> --remote --file=./prisma/migrations/latest.sql
    }

---

Cloudflare Worker Implementation - Code Samples

1. Build Configuration with Import Redirection
   vite.worker.config.ts
   import { reactRouter } from "@react-router/dev/vite";
   import { defineConfig, loadEnv } from "vite";
   import tsconfigPaths from "vite-tsconfig-paths";
   import path from "node:path";
   export default defineConfig(({ isSsrBuild, mode }) => {
   const env = loadEnv(mode, process.cwd(), "");

return {
plugins: [
// Custom plugin to redirect imports BEFORE TypeScript resolution
// This ensures routes/services get Cloudflare-compatible implementations
{
name: "shopify-server-redirect",
enforce: "pre",
resolveId(source, importer) {
// Redirect shopify.server → shopify.server.worker.ts
if (source.endsWith("/shopify.server") || source.endsWith("/shopify.server.ts")) {
return path.resolve(__dirname, "./app/shopify.server.worker.ts");
}
// Redirect entry.server → entry.server.worker.tsx
if (source.endsWith("/entry.server") || source.endsWith("/entry.server.tsx")) {
return path.resolve(__dirname, "./app/entry.server.worker.tsx");
}
return null;
},
},
reactRouter(),
tsconfigPaths(),
],
resolve: {
mainFields: ["browser", "module", "main"],
alias: [
// Regex-based aliases as fallback
{
find: /.*\/app\/shopify\.server(\.ts)?$/,
replacement: path.resolve(__dirname, "./app/shopify.server.worker.ts"),
},
{
find: /.*\/app\/entry\.server\.tsx$/,
replacement: path.resolve(__dirname, "./app/entry.server.worker.tsx"),
},
// Standard path aliases
{
find: "~/shopify.server",
replacement: path.resolve(__dirname, "./app/shopify.server.worker.ts"),
},
{
find: "~/entry.server",
replacement: path.resolve(__dirname, "./app/entry.server.worker.tsx"),
},
],
},
build: {
target: "es2022",
rollupOptions: isSsrBuild
? {
input: "./app/entry.worker.ts",
output: {
entryFileNames: "worker.js",
},
}
: undefined,
},
define: {
// Critical: tells db.server.ts we're in worker mode
"process.env.TARGET": JSON.stringify("worker"),
},
ssr: {
target: "webworker",
noExternal: true,
resolve: {
conditions: ["workerd", "worker", "browser"],
externalConditions: ["workerd", "worker"],
},
external: ["node:async_hooks"],
},
};
});
wrangler.toml
name = "your-app-name"
main = "./build/server/index.js"
compatibility_date = "2025-08-05"
compatibility_flags = ["nodejs_compat"]
[build]
command = "npm run build:worker"

# D1 Database binding - required for Prisma

[[d1_databases]]
binding = "DB"
database_name = "your-app-db"
database_id = "your-d1-database-id"

# Environment variables available at runtime

[vars]
NODE_ENV = "production"
[observability]
[observability.logs]
enabled = true
invocation_logs = true
package.json scripts
{
scripts: {
build: react-router build,
build:worker: prisma generate && TARGET=worker react-router build --config vite.worker.config.ts,
deploy: npm run build:worker && npx wrangler deploy,
dev:wrangler: npx wrangler dev --config wrangler.toml,
db:migrate:remote: npx wrangler d1 execute your-app-db --remote --file=./prisma/migrations/latest.sql
}
}

---

2. Main Worker Entry Point
   app/entry.worker.ts
   /// <reference types="@cloudflare/workers-types" />
   import { createRequestHandler } from "@react-router/cloudflare";
   import { prismaStorage, createPrismaClient } from "./db.server";
   import { initShopify } from "./shopify.server";
   // Define environment variable types
   interface Env {
   DB: D1Database;
   SHOPIFY_API_KEY: string;
   SHOPIFY_API_SECRET: string;
   SHOPIFY_APP_URL?: string;
   SCOPES?: string;
   SHOP_CUSTOM_DOMAIN?: string;
   SESSION_SECRET?: string;
   NODE_ENV?: string;
   }
   // Create the request handler from React Router
   const handleRequest = createRequestHandler({
   build: () =>
   import("virtual:react-router/server-build").then((m: any) => m.build || m),
   mode: "production",
   getLoadContext({ context }: any) {
   return {
   cloudflare: {
   env: context.env as Env,
   ctx: context.ctx,
   },
   };
   },
   });
   // Export the default Cloudflare Worker fetch handler
   export default {
   async fetch(request: Request, env: Env, ctx: ExecutionContext) {
   try {
   // Step 1: Initialize Shopify with runtime environment variables
   // This MUST be called at the start of every request
   initShopify({
   SHOPIFY_API_KEY: env.SHOPIFY_API_KEY,
   SHOPIFY_API_SECRET: env.SHOPIFY_API_SECRET,
   SHOPIFY_APP_URL: env.SHOPIFY_APP_URL,
   SCOPES: env.SCOPES,
   SHOP_CUSTOM_DOMAIN: env.SHOP_CUSTOM_DOMAIN,
   });
   // Step 2: Create request-scoped Prisma client with D1 adapter
   const prisma = createPrismaClient({ DB: env.DB });
   // Step 3: Scope the Prisma client to this request using AsyncLocalStorage
   return prismaStorage.run(prisma, () => {
   return handleRequest({
   request,
   env,
   waitUntil: ctx.waitUntil.bind(ctx),
   passThroughOnException: ctx.passThroughOnException.bind(ctx),
   params: {},
   data: {},
   next: () => Promise.resolve(new Response(null, { status: 404 })),
   functionPath: "",
   } as any);
   });
   } catch (error) {
   console.error("Worker error:", error);
   return new Response("Internal Server Error", { status: 500 });
   }
   },
   };

---

3. SSR Entry Point for Cloudflare
   app/entry.server.worker.tsx
   import type { EntryContext } from "react-router";
   import { ServerRouter } from "react-router";
   import { isbot } from "isbot";
   import { renderToReadableStream } from "react-dom/server";
   export default async function handleRequest(
   request: Request,
   responseStatusCode: number,
   responseHeaders: Headers,
   reactRouterContext: EntryContext,
   ) {
   // Render to Web Streams (required for Cloudflare)
   const body = await renderToReadableStream(
   <ServerRouter context={reactRouterContext} url={request.url} />,
   {
   signal: request.signal,
   onError(error: unknown) {
   // Log streaming rendering errors
   console.error(error);
   responseStatusCode = 500;
   },
   },
   );
   // Wait for bot requests to fully render
   if (isbot(request.headers.get("user-agent") || "")) {
   await body.allReady;
   }
   responseHeaders.set("Content-Type", "text/html");
   return new Response(body, {
   headers: responseHeaders,
   status: responseStatusCode,
   });
   }
   Comparison with Node.js entry (app/entry.server.tsx)
   import { PassThrough } from "stream";
   import { renderToPipeableStream } from "react-dom/server";
   import { ServerRouter } from "react-router";
   import { createReadableStreamFromReadable } from "@react-router/node";
   import { type EntryContext } from "react-router";
   import { isbot } from "isbot";
   import { addDocumentResponseHeaders } from "./shopify.server";
   export const streamTimeout = 5000;
   export default async function handleRequest(
   request: Request,
   responseStatusCode: number,
   responseHeaders: Headers,
   reactRouterContext: EntryContext,
   ) {
   addDocumentResponseHeaders(request, responseHeaders);

const userAgent = request.headers.get("user-agent");
const callbackName = isbot(userAgent ?? '')
? "onAllReady"
: "onShellReady";
return new Promise((resolve, reject) => {
const { pipe, abort } = renderToPipeableStream(
<ServerRouter context={reactRouterContext} url={request.url} />,
{
[callbackName]: () => {
const body = new PassThrough();
const stream = createReadableStreamFromReadable(body);
responseHeaders.set("Content-Type", "text/html");
resolve(
new Response(stream, {
headers: responseHeaders,
status: responseStatusCode,
})
);
pipe(body);
},
onShellError(error: unknown) {
reject(error);
},
onError(error: unknown) {
responseStatusCode = 500;
console.error(error);
},
}
);
setTimeout(abort, streamTimeout + 1000);
});
}

---

4. Shopify Initialization with Lazy Loading
   Cloudflare version (app/shopify.server.worker.ts)
   import "@shopify/shopify-api/adapters/web-api";
   import {
   ApiVersion,
   AppDistribution,
   shopifyApp,
   type ShopifyApp,
   } from "@shopify/shopify-app-react-router/server";
   import { WorkerSessionStorage } from "./worker-session-storage";
   import prisma from "./db.server";
   export const apiVersion = ApiVersion.October25;
   // ============================================================================
   // STATE MANAGEMENT FOR CLOUDFLARE
   // In Cloudflare, module-scope variables persist between requests in the same
   // isolate. We use these singletons to store the initialized app.
   // ============================================================================
   let appInstance: ShopifyApp<any> | undefined;
   let currentApiKey: string | undefined;
   export interface ShopifyEnv {
   SHOPIFY*API_KEY: string;
   SHOPIFY_API_SECRET: string;
   SHOPIFY_APP_URL?: string;
   SCOPES?: string;
   SHOP_CUSTOM_DOMAIN?: string;
   }
   // ============================================================================
   // INITIALIZATION - Called once per request in entry.worker.ts
   // ============================================================================
   export function initShopify(env: ShopifyEnv) {
   // Optimization: Skip re-initialization if already initialized with same API key
   if (appInstance && currentApiKey === env.SHOPIFY_API_KEY) {
   return;
   }
   currentApiKey = env.SHOPIFY_API_KEY;
   appInstance = shopifyApp({
   apiKey: env.SHOPIFY_API_KEY,
   apiSecretKey: env.SHOPIFY_API_SECRET,
   apiVersion: apiVersion,
   scopes: env.SCOPES?.split(","),
   appUrl: env.SHOPIFY_APP_URL || "https://your-app.workers.dev",
   authPathPrefix: "/auth",
   sessionStorage: new WorkerSessionStorage(prisma),
   distribution: AppDistribution.AppStore,
   future: {
   expiringOfflineAccessTokens: false,
   },
   ...(env.SHOP_CUSTOM_DOMAIN
   ? { customShopDomains: [env.SHOP_CUSTOM_DOMAIN] }
   : {}),
   });
   }
   // ============================================================================
   // INTERNAL HELPER - Enforces initialization
   // ============================================================================
   function getApp(): ShopifyApp<any> {
   if (!appInstance) {
   throw new Error(
   "ShopifyApp not initialized! Ensure initShopify(env) is called in entry.worker.ts before handling requests."
   );
   }
   return appInstance;
   }
   // ============================================================================
   // BRIDGE PATTERN - Export Proxies that forward to the initialized instance
   // ============================================================================
   // Simple function wrappers
   export const login = (...args: any[]) => (getApp() as any).login(...args);
   export const registerWebhooks = (...args: any[]) => getApp().registerWebhooks(...args);
   export const addDocumentResponseHeaders = (...args: any[]) =>
   getApp().addDocumentResponseHeaders(...args);
   // Proxies for objects with properties (required because we can't destructure)
   export const authenticate = new Proxy({} as ShopifyApp<any>["authenticate"], {
   get: (*, prop) => (getApp().authenticate as any)[prop],
   });
   export const unauthenticated = new Proxy(
   {} as ShopifyApp<any>["unauthenticated"],
   {
   get: (_, prop) => (getApp().unauthenticated as any)[prop],
   },
   );
   export const sessionStorage = new Proxy(
   {} as ShopifyApp<any>["sessionStorage"],
   {
   get: (_, prop) => (getApp().sessionStorage as any)[prop],
   },
   );
   // Default export as Proxy
   export default new Proxy({} as ShopifyApp<any>, {
   get: (\_, prop) => (getApp() as any)[prop],
   });
   Node.js version (app/shopify.server.ts) - for comparison
   import "@shopify/shopify-app-react-router/adapters/node";
   import {
   ApiVersion,
   AppDistribution,
   shopifyApp,
   } from "@shopify/shopify-app-react-router/server";
   import { WorkerSessionStorage } from "./worker-session-storage";
   import prisma from "./db.server";
   // Simple module-level initialization (works because process.env is available)
   const shopify = shopifyApp({
   apiKey: process.env.SHOPIFY_API_KEY,
   apiSecretKey: process.env.SHOPIFY_API_SECRET || "",
   apiVersion: ApiVersion.October25,
   scopes: process.env.SCOPES?.split(","),
   appUrl: process.env.SHOPIFY_APP_URL || "https://your-app.workers.dev",
   authPathPrefix: "/auth",
   sessionStorage: new WorkerSessionStorage(prisma),
   distribution: AppDistribution.AppStore,
   future: {
   expiringOfflineAccessTokens: false,
   },
   ...(process.env.SHOP_CUSTOM_DOMAIN
   ? { customShopDomains: [process.env.SHOP_CUSTOM_DOMAIN] }
   : {}),
   });
   // Direct exports - no proxy needed
   export default shopify;
   export const apiVersion = ApiVersion.October25;
   export const addDocumentResponseHeaders = shopify.addDocumentResponseHeaders;
   export const authenticate = shopify.authenticate;
   export const unauthenticated = shopify.unauthenticated;
   export const login = shopify.login;
   export const registerWebhooks = shopify.registerWebhooks;
   export const sessionStorage = shopify.sessionStorage;
   // No-op for worker entry compatibility
   export function initShopify(env: any) {
   // No-op in Node.js - already initialized at module scope
   }

---

5. Prisma Client with AsyncLocalStorage
   app/db.server.ts
   import { PrismaClient } from "@prisma/client";
   import { PrismaD1 } from "@prisma/adapter-d1";
   import { AsyncLocalStorage } from "node:async_hooks";
   // Declare global for Node.js singleton pattern
   declare global {
   var prismaGlobal: PrismaClient | undefined;
   }
   export type PrismaEnvironment =
   | {
   DB?: D1Database;
   prisma?: PrismaClient;
   }
   | undefined;
   // ============================================================================
   // ASYNC LOCAL STORAGE - Request-scoped client for Cloudflare
   // ============================================================================
   export const prismaStorage = new AsyncLocalStorage<PrismaClient>();
   // ============================================================================
   // CLIENT FACTORY
   // ============================================================================
   function createPrismaClient(env?: PrismaEnvironment): PrismaClient {
   // Cloudflare with D1 binding
   if (env?.DB) {
   const adapter = new PrismaD1(env.DB);
   return new PrismaClient({ adapter });
   }
   // Cloudflare without D1 binding - error
   if (isCloudflareWorker()) {
   throw new Error(
   "Prisma Client accessed in Cloudflare Worker without D1 binding. " +
   "Ensure prismaStorage.run() is called in entry.worker.ts."
   );
   }
   // Node.js - use singleton
   return new PrismaClient();
   }
   // ============================================================================
   // ENVIRONMENT DETECTION
   // ============================================================================
   function isCloudflareWorker(): boolean {
   // Set by vite.worker.config.ts during build
   return typeof process !== "undefined" && process.env.TARGET === "worker";
   }
   // ============================================================================
   // PROXY EXPORT - Auto-detects environment and returns correct client
   // ============================================================================
   function getPrismaClient(): PrismaClient {
   if (isCloudflareWorker()) {
   // Cloudflare: Get from AsyncLocalStorage
   const store = prismaStorage.getStore();
   if (!store) {
   throw new Error(
   "Prisma Client accessed outside of request context. " +
   "Ensure prismaStorage.run() wraps your request handler."
   );
   }
   return store;
   }
   // Node.js: Use singleton
   if (!global.prismaGlobal) {
   global.prismaGlobal = createPrismaClient();
   }
   return global.prismaGlobal;
   }
   // Proxy pattern allows importing `prisma` and having it work correctly
   // in both environments without any changes to the import statement
   const prisma = new Proxy({} as PrismaClient, {
   get(target, prop) {
   const client = getPrismaClient();
   const value = client[prop];
   if (typeof value === "function") {
   return value.bind(client);
   }
   return value;
   },
   });
   export { createPrismaClient };
   export default prisma;

---

6.  Custom Session Storage for D1
    app/worker-session-storage.ts
    import { Session } from "@shopify/shopify-api";
    import { SessionStorage } from "@shopify/shopify-app-session-storage";
    import { PrismaClient, Prisma } from "@prisma/client";
    import prisma from "./db.server";
    export class WorkerSessionStorage implements SessionStorage {
    constructor(private prismaClient: PrismaClient = prisma) {}
    // ============================================================================
    // SESSION STORAGE INTERFACE IMPLEMENTATION
    // ============================================================================
    async storeSession(session: Session): Promise<boolean> {
    const data = this.sessionToRow(session);
    try {
    await this.prismaClient.session.upsert({
    where: { id: session.id },
    update: data,
    create: data,
    });
    return true;
    } catch (error) {
    if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
    ) {
    // Handle race condition - another request created the session
    await this.prismaClient.session.upsert({
    where: { id: session.id },
    update: data,
    create: data,
    });
    return true;
    }
    throw error;
    }
    }
    async loadSession(id: string): Promise<Session | undefined> {
    const row = await this.prismaClient.session.findUnique({
    where: { id },
    });
    if (!row) {
    return undefined;
    }
    return this.rowToSession(row);
    }
    async deleteSession(id: string): Promise<boolean> {
    try {
    await this.prismaClient.session.delete({
    where: { id },
    });
    } catch {
    // Ignore errors - session might not exist
    }
    return true;
    }
    async deleteSessions(ids: string[]): Promise<boolean> {
    await this.prismaClient.session.deleteMany({
    where: { id: { in: ids } },
    });
    return true;
    }
    async findSessionsByShop(shop: string): Promise<Session[]> {
    const sessions = await this.prismaClient.session.findMany({
    where: { shop },
    take: 25,
    orderBy: { expires: "desc" },
    });
    return sessions.map((session) => this.rowToSession(session));
    }
    // ============================================================================
    // TYPE MAPPERS
    // ============================================================================
    private sessionToRow(session: Session): any {
    const sessionParams = session.toObject();
        return {
          id: session.id,
          shop: session.shop,
          state: session.state,
          isOnline: session.isOnline,
          scope: session.scope || null,
          expires: session.expires || null,
          accessToken: session.accessToken || "",
          // Online access user info (for OAuth)
          userId: sessionParams.onlineAccessInfo?.associated_user?.id
            ? BigInt(sessionParams.onlineAccessInfo.associated_user.id)
            : null,
          firstName:
            sessionParams.onlineAccessInfo?.associated_user?.first_name || null,
          lastName:
            sessionParams.onlineAccessInfo?.associated_user?.last_name || null,
          email: sessionParams.onlineAccessInfo?.associated_user?.email || null,
          accountOwner:
            sessionParams.onlineAccessInfo?.associated_user?.account_owner || false,
          locale: sessionParams.onlineAccessInfo?.associated_user?.locale || null,
          collaborator:
            sessionParams.onlineAccessInfo?.associated_user?.collaborator || false,
          emailVerified:
            sessionParams.onlineAccessInfo?.associated_user?.email_verified || false,
          // Refresh token for offline sessions
          refreshToken: sessionParams.refreshToken || null,
          refreshTokenExpires: sessionParams.refreshTokenExpires || null,
        };
    }
    private rowToSession(row: any): Session {
    const sessionParams: any = {
    id: row.id,
    shop: row.shop,
    state: row.state,
    isOnline: row.isOnline,
    };
    // Online access user
    if (row.userId) sessionParams.userId = String(row.userId);
    if (row.firstName) sessionParams.firstName = String(row.firstName);
    if (row.lastName) sessionParams.lastName = String(row.lastName);
    if (row.email) sessionParams.email = String(row.email);
    if (row.locale) sessionParams.locale = String(row.locale);
    if (row.accountOwner !== null) sessionParams.accountOwner = row.accountOwner;
    if (row.collaborator !== null) sessionParams.collaborator = row.collaborator;
    if (row.emailVerified !== null) sessionParams.emailVerified = row.emailVerified;
        // Session fields
        if (row.expires) sessionParams.expires = row.expires.getTime();
        if (row.scope) sessionParams.scope = row.scope;
        if (row.accessToken) sessionParams.accessToken = row.accessToken;
        if (row.refreshToken) sessionParams.refreshToken = row.refreshToken;
        if (row.refreshTokenExpires)
          sessionParams.refreshTokenExpires = row.refreshTokenExpires.getTime();
        return Session.fromPropertyArray(Object.entries(sessionParams), true);
    }
    }
    Prisma Schema (prisma/schema.prisma)
    generator client {
    provider = "prisma-client-js"
    previewFeatures = ["driverAdapters"]
    engineType = "library"
    }
    datasource db {
    provider = "sqlite"
    url = env("DATABASE_URL")
    }
    model Session {
    id String @id
    shop String
    state String
    isOnline Boolean @default(false)
    scope String?
    expires DateTime?
    accessToken String
    userId BigInt?
    firstName String?
    lastName String?
    email String?
    accountOwner Boolean @default(false)
    locale String?
    collaborator Boolean? @default(false)
    emailVerified Boolean? @default(false)
    refreshToken String?
    refreshTokenExpires DateTime?

@@index([shop])
}

---

7. Dependency Injection Container
   app/container/index.ts
   import Bottle from "bottlejs";
   // Define Admin API interface (minimal for our needs)
   interface AdminApi {
   graphql: (
   query: string,
   options?: { variables?: Record<string, unknown> },
   ) => Promise<Response>;
   }
   // Container factory function
   export function createContainer(admin: AdminApi) {
   const bottle = new Bottle();
   // ============================================================================
   // LIFECYCLE PATTERNS
   // ============================================================================
   // bottle.value() - Shared instance (same for all requests)
   // bottle.service() - Singleton (created once, stateless)
   // bottle.factory() - New instance per call (for stateful objects)
   // ============================================================================
   // Infrastructure - shared admin API client
   bottle.value("adminApi", admin);
   // Validators - stateless singletons
   bottle.service("CustomerValidator", CustomerValidator);
   bottle.service("SampleValidator", SampleValidator);
   // Repositories - factory because they need adminApi
   bottle.factory(
   "CustomerRepository",
   (container) => new CustomerRepository(container.adminApi),
   );
   bottle.factory(
   "SampleRepository",
   (container) => new SampleRepository(container.adminApi),
   );
   // Services - orchestrate repositories and validators
   bottle.factory(
   "CustomerService",
   (container) =>
   new HcpCustomerService(
   container.CustomerRepository,
   container.CustomerValidator,
   ),
   );
   bottle.factory(
   "SamplesService",
   (container) =>
   new HcpSamplesService(
   container.SampleRepository,
   container.SampleValidator,
   ),
   );
   return bottle.container;
   }
   // Export type for TypeScript
   export type Container = ReturnType<typeof createContainer>;
   // Import statements for actual implementation
   import { CustomerRepository } from "../services/hcp-customer/repository";
   import { CustomerValidator } from "../services/hcp-customer/validator";
   import { HcpCustomerService } from "../services/hcp-customer/service";
   import { SampleRepository } from "../services/hcp-samples/repository";
   import { SampleValidator } from "../services/hcp-samples/validator";
   import { HcpSamplesService } from "../services/hcp-samples/service";

---

8.  Service Layer Pattern
    app/services/hcp-customer/validator.ts
    import { z } from "zod";
    import type { CreateCustomerInput } from "./types";
    import { ValidationError } from "../shared/errors";
    // Form data schema (snake_case from HTML forms)
    const RawFormDataSchema = z.object({
    first_name: z.string().optional().default(""),
    last_name: z.string().optional().default(""),
    email: z.string().optional().default(""),
    specialty: z.string().optional().default(""),
    credentials: z.string().optional().default(""),
    license_npi: z.string().optional().default(""),
    institution_name: z.string().optional().default(""),
    business_address: z.string().optional().default(""),
    address_line_2: z.string().optional().default(""),
    city: z.string().optional().default(""),
    state: z.string().optional().default(""),
    zip_code: z.string().optional().default(""),
    country: z.string().optional().default("US"),
    });
    // Internal schema (camelCase)
    export const CreateCustomerSchema = z.object({
    firstName: z.string().min(1).max(100),
    lastName: z.string().min(1).max(100),
    email: z.string().email(),
    specialty: z.string().min(1).max(100),
    credentials: z.string().min(1).max(50),
    licenseNpi: z
    .string()
    .regex(/^\d{10}$/, "NPI must be 10 digits")
    .optional()
    .default(""),
  institutionName: z.string().min(1).max(200),
  businessAddress: z.string().min(1).max(255),
  addressLine2: z.string().max(255).optional().default(""),
  city: z.string().min(1).max(100),
  state: z.string().min(2).max(50),
  zipCode: z.string().regex(/^\d{5}(-\d{4})?$/, "Invalid ZIP code format"),
    country: z.string().length(2).default("US"),
    });
    export type ValidatedCustomerInput = z.infer<typeof CreateCustomerSchema>;
    export class CustomerValidator {
    /\*\*
    - Validate already-parsed object
      \*/
      validate(data: unknown): ValidatedCustomerInput {
      const result = CreateCustomerSchema.safeParse(data);


        if (!result.success) {
          const errors = result.error.issues.map((err) => ({
            field: err.path.join("."),
            message: err.message,
          }));
          throw new ValidationError(errors);
        }

        return result.data;
    }
    /\*\*
    - Validate FormData directly from HTTP request
      \*/
      validateFormData(formData: FormData): ValidatedCustomerInput {
      // Convert FormData to plain object
      const rawData: Record<string, string> = {};
      for (const [key, value] of formData.entries()) {
      rawData[key] = value.toString();
      }
      // First validate raw form data
      const rawResult = RawFormDataSchema.safeParse(rawData);
      if (!rawResult.success) {
      const errors = rawResult.error.issues.map((err) => ({
      field: err.path.join("."),
      message: err.message,
      }));
      throw new ValidationError(errors);
      }
      // Transform and validate internal schema
      const {
      first_name,
      last_name,
      email,
      specialty,
      credentials,
      license_npi,
      institution_name,
      business_address,
      address_line_2,
      city,
      state,
      zip_code,
      country,
      } = rawResult.data;
      return this.validate({
      firstName: first_name,
      lastName: last_name,
      email,
      specialty,
      credentials,
      licenseNpi: license_npi,
      institutionName: institution_name,
      businessAddress: business_address,
      addressLine2: address_line_2,
      city,
      state,
      zipCode: zip_code,
      country,
      });
      }
      }
      app/services/shared/errors.ts
      export class ValidationError extends Error {
      public statusCode = 400;
      constructor(
      public errors: Array<{ field: string; message: string }>
      ) {
      super("Validation failed");
      this.name = "ValidationError";
      }
      }
      app/services/hcp-customer/repository.ts
      import { HCP_CUSTOMER_TAG } from "./constants";
      import type { Customer, CustomerDTO } from "./types";
      import { GraphQLError, CustomerCreationError } from "./errors";
      interface AdminApi {
      graphql: (
      query: string,
      options?: { variables?: Record<string, unknown> },
      ) => Promise<Response>;
      }
      export class CustomerRepository {
      constructor(private admin: AdminApi) {}
      async create(dto: CustomerDTO): Promise<Customer> {
      try {
      const mutation = await this.admin.graphql(
      `mutation customerCreate($input: CustomerInput!) {
          customerCreate(input: $input) {
            customer {
              id
              email
              firstName
              lastName
              tags
            }
            userErrors {
              field
              message
            }
          }
        }`,
      {
      variables: {
      input: {
      firstName: dto.firstName,
      lastName: dto.lastName,
      email: dto.email,
      tags: dto.tags,
      addresses: [
      {
      address1: dto.businessAddress,
      address2: dto.addressLine2,
      city: dto.city,
      provinceCode: dto.state,
      zip: dto.zipCode,
      countryCode: dto.country,
      company: dto.institutionName,
      firstName: dto.firstName,
      lastName: dto.lastName,
      },
      ],
      metafields: [
      {
      namespace: "hcp",
      key: "speciality",
      value: dto.specialty,
      type: "single_line_text_field",
      },
      {
      namespace: "hcp",
      key: "credentials",
      value: dto.credentials,
      type: "single_line_text_field",
      },
      {
      namespace: "hcp",
      key: "license",
      value: dto.licenseNpi,
      type: "single_line_text_field",
      },
      ],
      },
      },
      },
      );
      if (!mutation.ok) {
      const errorText = await mutation.text();
      throw new GraphQLError(
      "Failed to create customer",
      mutation.status,
      undefined,
      [{ message: errorText }],
      );
      }
      const result = await mutation.json();
      if (result.errors) {
      throw new GraphQLError(
      "GraphQL mutation failed",
      400,
      undefined,
      result.errors,
      );
      }
      if (result.data?.customerCreate?.userErrors?.length > 0) {
      throw new CustomerCreationError(result.data.customerCreate.userErrors);
      }
      return result.data?.customerCreate?.customer;
      } catch (error) {
      if (error instanceof CustomerCreationError) throw error;
      if (error instanceof GraphQLError) throw error;
      throw new GraphQLError("Failed to create customer", 500, error, [
      { message: error instanceof Error ? error.message : String(error) },
      ]);
      }
      }
      }
      app/services/hcp-customer/service.ts
      import { CustomerRepository } from "./repository";
      import type { CustomerDTO } from "./types";
      export class HcpCustomerService {
      constructor(
      private repo: CustomerRepository,
      // Inject validator for validation logic
      ) {}
      async createCustomer(
      dto: CustomerDTO,
      ): Promise<{ customer: unknown; message: string }> {
      // Business logic: Create customer via repository
      const customer = await this.repo.create(dto);


        return {
          customer,
          message: "HCP customer created successfully",
        };
    }
    }

---

9. Route with App Proxy Pattern
   app/routes/hcp.customer.tsx
   import type { ActionFunctionArgs } from "react-router";
   import { createContainer } from "../container";
   import { ValidationError } from "../services/shared/errors";
   import { jsonResponse, CORS_HEADERS } from "../services/shared/api";
   import { authenticateAppProxy } from "../services/shared/app-proxy";
   import {
   CustomerCreationError,
   GraphQLError,
   } from "../services/hcp-customer/errors";
   import { CustomerValidator } from "../services/hcp-customer/validator";
   import { createCustomerDTO } from "../services/hcp-customer/types";
   // CORS preflight
   export const loader = async () => {
   return new Response(null, { headers: CORS_HEADERS });
   };
   // Main action handler
   export const action = async ({ request }: ActionFunctionArgs) => {
   try {
   // Step 1: Authenticate via app proxy
   const authResult = await authenticateAppProxy(request);
   if (authResult instanceof Response) return authResult;
   // Step 2: Create dependency injection container
   const { CustomerService, CustomerValidator: Validator } = createContainer(
   authResult.admin,
   );
   // Step 3: Parse and validate form data
   const formData = await request.formData();
   const validated = Validator.validateFormData(formData);
   // Step 4: Transform to DTO
   const customerDto = createCustomerDTO(validated);
   // Step 5: Execute business logic
   const result = await CustomerService.createCustomer(customerDto);
   // Step 6: Return success response
   return jsonResponse(result);
   } catch (error) {
   // Step 7: Handle errors by type
   if (error instanceof ValidationError) {
   return jsonResponse({ errors: error.errors }, error.statusCode);
   }
   if (error instanceof CustomerCreationError) {
   return jsonResponse(
   {
   status: "error",
   code: error.statusCode,
   errors: error.errors,
   },
   error.statusCode,
   );
   }
   if (error instanceof GraphQLError) {
   return jsonResponse(
   {
   status: "error",
   code: error.statusCode,
   error: error.message,
   graphqlErrors: error.graphqlErrors,
   },
   error.statusCode,
   );
   }
   // Unexpected error
   console.error("Unexpected error:", error);
   return jsonResponse({ error: "Internal server error" }, 500);
   }
   };
   app/services/shared/api.ts
   export const CORS_HEADERS = {
   "Access-Control-Allow-Origin": "\*",
   "Access-Control-Allow-Methods": "POST, OPTIONS",
   "Access-Control-Allow-Headers": "Content-Type",
   };
   export function jsonResponse(data: unknown, init: ResponseInit | number = {}) {
   let responseInit: ResponseInit;
   if (typeof init === "number") {
   responseInit = { status: init };
   } else {
   responseInit = init;
   }
   const headers = new Headers(responseInit.headers);
   // Apply CORS headers
   for (const [key, value] of Object.entries(CORS_HEADERS)) {
   headers.set(key, value);
   }
   return Response.json(data, {
   ...responseInit,
   headers,
   });
   }
   app/services/shared/app-proxy.ts
   import { authenticate, unauthenticated } from "../../shopify.server";
   import { jsonResponse } from "./api";
   export interface AppProxyContext {
   shop: string;
   admin: {
   graphql: (
   query: string,
   options?: { variables?: Record<string, unknown> },
   ) => Promise<Response>;
   };
   }
   export async function authenticateAppProxy(
   request: Request,
   ): Promise<AppProxyContext | Response> {
   // Authenticate via Shopify app proxy
   const context = await authenticate.public.appProxy(request);
   if (!context.session?.shop) {
   return jsonResponse(
   { error: "Authentication failed", message: "No shop in session" },
   401,
   );
   }
   const shop = context.session.shop;
   // Get admin API access
   try {
   const result = await unauthenticated.admin(shop);
   return {
   shop,
   admin: result.admin,
   };
   } catch {
   return jsonResponse(
   {
   error: "Session not found",
   message: `No offline session for shop: ${shop}. Reinstall required.`,
   },
   401,
   );
   }
   }

---

10. Testing Patterns
    Unit Test Pattern
    // **tests**/unit/customer-validator.test.ts
    import { describe, it, expect, beforeEach } from "vitest";
    import { CustomerValidator } from "~/services/hcp-customer/validator";
    describe("CustomerValidator", () => {
    let validator: CustomerValidator;
    beforeEach(() => {
    validator = new CustomerValidator();
    });
    describe("validateFormData", () => {
    it("should validate valid form data", () => {
    const formData = new FormData();
    formData.set("first_name", "John");
    formData.set("last_name", "Doe");
    formData.set("email", "john@example.com");
    formData.set("specialty", "Cardiology");
    formData.set("credentials", "MD");
    formData.set("license_npi", "1234567890");
    formData.set("institution_name", "General Hospital");
    formData.set("business_address", "123 Main St");
    formData.set("city", "Boston");
    formData.set("state", "MA");
    formData.set("zip_code", "02101");
    formData.set("country", "US");
    const result = validator.validateFormData(formData);
    expect(result.firstName).toBe("John");
    expect(result.lastName).toBe("Doe");
    expect(result.email).toBe("john@example.com");
    });
    it("should throw ValidationError for invalid email", () => {
    const formData = new FormData();
    formData.set("first_name", "John");
    formData.set("last_name", "Doe");
    formData.set("email", "not-an-email");
    // ... other required fields
    expect(() => validator.validateFormData(formData)).toThrow();
    });
    });
    });
    Integration Test Pattern
    // **tests**/integration/hcp.customer.test.ts
    import { describe, it, expect, vi } from "vitest";
    describe("POST /hcp/customer", () => {
    it("should create customer successfully", async () => {
    // Mock the Shopify server module
    vi.mock("~/shopify.server", () => ({
    authenticate: {
    public: {
    appProxy: vi.fn().mockResolvedValue({
    session: { shop: "test-shop.myshopify.com" },
    }),
    },
    },
    unauthenticated: {
    admin: vi.fn().mockResolvedValue({
    admin: {
    graphql: vi.fn().mockResolvedValue(
    new Response(
    JSON.stringify({
    data: {
    customerCreate: {
    customer: { id: "gid://shopify/Customer/1", email: "test@example.com" },
    userErrors: [],
    },
    },
    }),
    ),
    ),
    },
    }),
    },
    }));
    // Import after mocking
    const { action } = await import("~/routes/hcp.customer");
    const formData = new FormData();
    formData.set("first_name", "Test");
    formData.set("last_name", "User");
    formData.set("email", "test@example.com");
    // ... other required fields
    const request = new Request("https://test.com/hcp/customer", {
    method: "POST",
    body: formData,
    });
    const response = await action({ request });
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.message).toBe("HCP customer created successfully");
    });
    });
    Vitest Config
    // vitest.config.ts
    import { defineConfig } from 'vitest/config';
    import tsconfigPaths from 'vite-tsconfig-paths';
    export default defineConfig({
    plugins: [tsconfigPaths()],
    test: {
    globals: true,
    environment: 'happy-dom',
    include: ['__tests__/**/*.{test,spec}.{ts,tsx}'],
    coverage: {
    provider: 'v8',
    reporter: ['text', 'json', 'html'],
    exclude: [
    'node_modules/',
    'build/',
    '.react-router/',
    'app/shopify.server.ts',
    'app/shopify.server.worker.ts',
    'app/db.server.ts',
    ],
    },
    },
    });

---

11. Environment Variables
    .env (local development)

# Database

DATABASE_URL="file:dev.sqlite"

# Shopify (from Shopify Partner Dashboard)

SHOPIFY_API_KEY="your-api-key"
SHOPIFY_API_SECRET="your-api-secret"
SHOPIFY_APP_URL="http://localhost:3000"
SCOPES="read_products,write_products,read_customers,write_customers"
SESSION_SECRET="your-session-secret-min-32-chars"
Cloudflare Secrets (production)

# Set via wrangler CLI

npx wrangler secret put SHOPIFY_API_KEY
npx wrangler secret put SHOPIFY_API_SECRET
npx wrangler secret put SCOPES
npx wrangler secret put SESSION_SECRET

# SHOPIFY_APP_URL and SHOP_CUSTOM_DOMAIN can be set in wrangler.toml [vars] section

---

12. Deployment Commands

# 1. Generate Prisma client

npx prisma generate

# 2. Build for Cloudflare Workers

npm run build:worker

# 3. Deploy to Cloudflare

npm run deploy

# 4. Run database migrations on D1

npm run db:migrate:remote

# 5. Set production secrets (if not already set)

## npx wrangler secret put SHOPIFY_API_KEY --env production

Summary
This implementation provides:

1. Zero changes to routes and services - They remain platform-agnostic
2. Build-time file swapping - Vite plugin redirects imports
3. Request-scoped dependencies - AsyncLocalStorage for Prisma
4. Lazy Shopify initialization - Proxy pattern for env vars
5. Shared session storage - Works with both SQLite and D1
6. Clean separation - Platform-specific code isolated
   The key insight is that Cloudflare Workers' restrictions (no process.env at module scope, no Node.js streams, request-scoped bindings) can be elegantly handled by deferring initialization to request time and using AsyncLocalStorage for dependency injection.
