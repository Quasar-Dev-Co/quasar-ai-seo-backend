const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
p.generationJob.findMany({
  orderBy: { createdAt: 'desc' },
  take: 3,
  select: { id: true, status: true, errorMessage: true, model: true, createdAt: true }
}).then(j => console.log(JSON.stringify(j, null, 2))).catch(e => console.error(e)).finally(() => p.$disconnect());
