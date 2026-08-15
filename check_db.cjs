const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

async function main() {
  const models = [
    'user', 'project', 'website', 'auditJob', 'crawledPage',
    'keywordRanking', 'serpCompetitor', 'auditReport', 'googleConnection',
    'deviceSession', 'twoFASettings', 'seoTask', 'taskComment',
    'googleSheetRecord', 'generationJob', 'postSkill', 'wordPressPost',
    'wordPressSiteData'
  ];

  console.log('=== DATABASE RECORD COUNTS ===\n');
  for (const m of models) {
    try {
      const count = await p[m].count();
      console.log(`${m}: ${count}`);
    } catch (e) {
      console.log(`${m}: N/A (${e.message.split('\n')[0]})`);
    }
  }

  // Show recent generation jobs
  console.log('\n=== RECENT GENERATION JOBS ===\n');
  const jobs = await p.generationJob.findMany({
    orderBy: { createdAt: 'desc' },
    take: 5,
    select: { id: true, prompt: true, status: true, model: true, createdAt: true, errorMessage: true }
  });
  for (const j of jobs) {
    console.log(`[${j.status}] ${j.id} | ${j.model} | ${j.createdAt.toISOString()}`);
    console.log(`  Prompt: ${j.prompt.slice(0, 100)}...`);
    if (j.errorMessage) console.log(`  Error: ${j.errorMessage.slice(0, 200)}`);
  }

  // Show users
  console.log('\n=== USERS ===\n');
  const users = await p.user.findMany({ select: { id: true, email: true, name: true, createdAt: true } });
  for (const u of users) {
    console.log(`${u.email} | ${u.name || 'no name'} | ${u.id} | ${u.createdAt.toISOString()}`);
  }

  // Show post skills
  console.log('\n=== POST SKILLS ===\n');
  const skills = await p.postSkill.findMany({ select: { id: true, name: true, description: true, createdAt: true } });
  for (const s of skills) {
    console.log(`${s.name} | ${s.id} | ${s.description?.slice(0, 80) || ''}`);
  }

  // Show WordPress posts
  console.log('\n=== WORDPRESS POSTS ===\n');
  const posts = await p.wordPressPost.findMany({
    orderBy: { createdAt: 'desc' },
    take: 5,
    select: { id: true, title: true, status: true, createdAt: true }
  });
  for (const post of posts) {
    console.log(`[${post.status}] ${post.title} | ${post.id} | ${post.createdAt.toISOString()}`);
  }

  await p.$disconnect();
}

main().catch(console.error);
