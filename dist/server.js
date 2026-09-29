import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./config/logger.js";
import { startImageGenerationWorker } from "./queues/image-generation.queue.js";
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