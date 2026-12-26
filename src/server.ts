import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { startImageGenerationWorker } from "./queues/image-generation.queue.js";
import { ensureChangeTable } from "./modules/keyword-research/mcp-history.js";
import { startScheduledPostRunner } from "./modules/keyword-research/mcp-publishing.js";
import { ensureUsageTables, installUsageTracking } from "./lib/ai-usage.js";
import { ensureGoogleAccountTable } from "./modules/google/google-accounts.js";
import { ensureMcpKeyTable } from "./modules/admin-mcp/mcp-keys.js";
import { startReminderRunner } from "./modules/portal/portal.chat.js";
import { attachRealtime } from "./modules/portal/portal.realtime.js";
import { ensurePortalTables } from "./modules/portal/portal.tables.js";

installUsageTracking();
ensureUsageTables().catch((error) => logger.error({ error }, "Could not create API usage tables"));

const app = createApp();

startImageGenerationWorker();
startScheduledPostRunner();
ensureChangeTable().catch((error) => logger.error({ error }, "Could not create the change history table"));
ensureGoogleAccountTable().catch((error) => logger.error({ error }, "Could not create the Google accounts table"));
ensurePortalTables().catch((error) => logger.error({ error }, "Could not create the client portal tables"));
ensureMcpKeyTable().catch((error) => logger.error({ error }, "Could not create the MCP access key table"));

const server = app.listen(env.PORT, () => {
  logger.info(
    {
      port: env.PORT,
      url: env.APP_URL,
      environment: env.NODE_ENV,
    },
    "Quasar AI SEO backend started",
  );
});

// Live portal messages (Socket.IO) and the email when a message waits too long for an answer.
attachRealtime(server);
startReminderRunner();
