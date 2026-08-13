const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

async function main() {
  const jobs = await p.generationJob.deleteMany({});
  console.log('Deleted', jobs.count, 'generation jobs');

  try {
    const posts = await p.wordPressPost.deleteMany({});
    console.log('Deleted', posts.count, 'wordpress posts');
  } catch (e) {
    console.log('WordPressPost table not found or empty');
  }
}

main().catch(console.error).finally(() => p.$disconnect());
