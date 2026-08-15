const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

async function main() {
  const skills = await p.postSkill.findMany({
    select: { id: true, name: true, slug: true, description: true, filePath: true, mainFile: true }
  });
  console.log('=== POST SKILLS ===');
  for (const s of skills) {
    console.log(`\nName: ${s.name}`);
    console.log(`Slug: ${s.slug}`);
    console.log(`Description: ${s.description}`);
    console.log(`FilePath: ${s.filePath}`);
    console.log(`MainFile: ${s.mainFile}`);
  }
  await p.$disconnect();
}

main().catch(console.error);
