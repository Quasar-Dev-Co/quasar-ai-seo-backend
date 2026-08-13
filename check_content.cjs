const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
p.generationJob.findMany({
  where: { status: 'completed' },
  orderBy: { createdAt: 'desc' },
  take: 1,
  select: { id: true, status: true, model: true, result: true, createdAt: true }
}).then(jobs => {
  if (jobs.length === 0) {
    console.log('No completed jobs found');
    return;
  }
  const job = jobs[0];
  console.log('Job ID:', job.id);
  console.log('Model:', job.model);
  console.log('Created:', job.createdAt);
  console.log('---RESULT---');
  console.log(JSON.stringify(job.result, null, 2));
}).catch(e => console.error(e)).finally(() => p.$disconnect());
