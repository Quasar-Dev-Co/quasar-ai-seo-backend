const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

const USER_ID = 'da4df0f6-03ba-48d4-8330-04f90f312956';

async function main() {
  // Check generation jobs
  const jobs = await p.generationJob.findMany({
    where: { userId: USER_ID },
    select: { id: true, prompt: true, status: true, createdAt: true }
  });
  console.log('=== GENERATION JOBS ===');
  console.log('Count:', jobs.length);
  jobs.forEach(j => console.log(`  [${j.status}] ${j.id} | ${j.prompt.slice(0, 80)}... | ${j.createdAt.toISOString()}`));

  // Check post skills
  const skills = await p.postSkill.findMany({
    where: { userId: USER_ID },
    select: { id: true, name: true, slug: true }
  });
  console.log('\n=== POST SKILLS ===');
  console.log('Count:', skills.length);
  skills.forEach(s => console.log(`  ${s.name} | ${s.id}`));

  // Check wordpress sites
  const sites = await p.wordPressSite.findMany({
    where: { userId: USER_ID },
    select: { id: true, siteUrl: true, siteName: true }
  });
  console.log('\n=== WORDPRESS SITES ===');
  console.log('Count:', sites.length);
  sites.forEach(s => console.log(`  ${s.siteName} | ${s.siteUrl} | ${s.id}`));

  // Check wordpress posts for those sites
  const siteIds = sites.map(s => s.id);
  let posts = [];
  if (siteIds.length > 0) {
    posts = await p.wordPressPost.findMany({
      where: { siteId: { in: siteIds } },
      select: { id: true, title: true, status: true }
    });
    console.log('\n=== WORDPRESS POSTS ===');
    console.log('Count:', posts.length);
    posts.forEach(pt => console.log(`  [${pt.status}] ${pt.title} | ${pt.id}`));
  }

  // Check wordpress site data
  let siteDataCount = 0;
  if (siteIds.length > 0) {
    siteDataCount = await p.wordPressSiteData.count({ where: { siteId: { in: siteIds } } });
    console.log('\nWordPressSiteData:', siteDataCount);
  }

  // Delete everything
  if (posts.length > 0) {
    const d1 = await p.wordPressPost.deleteMany({ where: { siteId: { in: siteIds } } });
    console.log('\nDeleted WordPressPosts:', d1.count);
  }
  if (siteDataCount > 0) {
    const d2 = await p.wordPressSiteData.deleteMany({ where: { siteId: { in: siteIds } } });
    console.log('Deleted WordPressSiteData:', d2.count);
  }
  if (siteIds.length > 0) {
    const d3 = await p.wordPressSite.deleteMany({ where: { id: { in: siteIds } } });
    console.log('Deleted WordPressSites:', d3.count);
  }
  if (skills.length > 0) {
    const d4 = await p.postSkill.deleteMany({ where: { userId: USER_ID } });
    console.log('Deleted PostSkills:', d4.count);
  }
  if (jobs.length > 0) {
    const d5 = await p.generationJob.deleteMany({ where: { userId: USER_ID } });
    console.log('Deleted GenerationJobs:', d5.count);
  }

  // Verify
  const remaining = {
    generationJob: await p.generationJob.count({ where: { userId: USER_ID } }),
    postSkill: await p.postSkill.count({ where: { userId: USER_ID } }),
    wordPressSite: await p.wordPressSite.count({ where: { userId: USER_ID } }),
    wordPressPost: await p.wordPressPost.count(),
    wordPressSiteData: await p.wordPressSiteData.count(),
  };
  console.log('\n=== REMAINING ===');
  console.log(remaining);

  await p.$disconnect();
}

main().catch(console.error);
