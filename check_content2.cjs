const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
p.generationJob.findMany({
  where: { status: 'completed' },
  orderBy: { createdAt: 'desc' },
  take: 1,
  select: { result: true }
}).then(jobs => {
  if (jobs.length === 0) { console.log('No completed jobs'); return; }
  const result = jobs[0].result;
  console.log('TITLE:', result.title);
  console.log('META:', result.metaDescription);
  console.log('SLUG:', result.slug);
  console.log('WORDS:', result.wordCount);
  console.log('READ TIME:', result.readingTime);
  console.log('HEADINGS:', JSON.stringify(result.headings, null, 2));
  console.log('---BODY LENGTH:', result.body.length, 'chars---');
  console.log('---BODY FIRST 3000 CHARS---');
  console.log(result.body.slice(0, 3000));
  console.log('---BODY LAST 1000 CHARS---');
  console.log(result.body.slice(-1000));
}).catch(e => console.error(e)).finally(() => p.$disconnect());
