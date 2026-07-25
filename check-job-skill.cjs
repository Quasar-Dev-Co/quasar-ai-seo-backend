const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
p.agentJob.findMany({
  orderBy: { createdAt: 'desc' },
  take: 1,
  select: { id: true, status: true, errorMessage: true, skillId: true, prompt: true }
}).then(j => {
  console.log(JSON.stringify(j, null, 2));
  process.exit(0);
}).catch(e => { console.error(e); process.exit(1); });
