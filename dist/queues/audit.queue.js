import { Queue } from "bullmq";
import { env } from "../config/env.js";
export const auditQueue = new Queue("audit-processing", {
    connection: {
        url: env.REDIS_URL,
    },
    defaultJobOptions: {
        removeOnComplete: 100,
        removeOnFail: 200,
        attempts: 3,
    },
});
//# sourceMappingURL=audit.queue.js.map