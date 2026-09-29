import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { startImageGenerationWorker } from "./queues/image-generation.queue.js";
import { ensureUsageTables, installUsageTracking } from "./lib/ai-usage.js";
installUsageTracking();
ensureUsageTables().catch((error) => logger.error({ error }, "Could not create API usage tables"));
const app = createApp();
startImageGenerationWorker();
app.listen(env.PORT, () => {
    logger.info({
        port: env.PORT,
        url: env.APP_URL,
        environment: env.NODE_ENV,
    }, "Quasar AI SEO backend started");
});
//# sourceMappingURL=server.js.map