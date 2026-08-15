const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

const USER_ID = 'da4df0f6-03ba-48d4-8330-04f90f312956';

async function main() {
  // Check agent jobs
  const jobs = await p.agentJob.findMany({
    where: { userId: USER_ID },
    select: { id: true, prompt: true, status: true, createdAt: true }
  });
  console.log('=== AGENT JOBS FOR info.pravas.cs ===');
  console.log('Count:', jobs.length);
  jobs.forEach(j => console.log(`  [${j.status}] ${j.id} | ${j.prompt.slice(0, 80)}... | ${j.createdAt.toISOString()}`));

  // Check skills
  const skills = await p.skill.findMany({
    where: { userId: USER_ID },
    select: { id: true, name: true, slug: true }
  });
  console.log('\n=== SKILLS FOR info.pravas.cs ===');
  console.log('Count:', skills.length);
  skills.forEach(s => console.log(`  ${s.name} | ${s.id}`));

  // Check generated files for those jobs
  const jobIds = jobs.map(j => j.id);
  if (jobIds.length > 0) {
    const files = await p.generatedFile.findMany({
      where: { agentJobId: { in: jobIds } },
      select: { id: true, fileName: true }
    });
    console.log('\n=== GENERATED FILES ===');
    console.log('Count:', files.length);
    files.forEach(f => console.log(`  ${f.fileName} | ${f.id}`));
  }

  // Delete everything
  if (jobIds.length > 0) {
    const d1 = await p.generatedFile.deleteMany({ where: { agentJobId: { in: jobIds } } });
    console.log('\nDeleted GeneratedFiles:', d1.count);

    const d2 = await p.agentJob.deleteMany({ where: { id: { in: jobIds } } });
    console.log('Deleted AgentJobs:', d2.count);
  }

  if (skills.length > 0) {
    const d3 = await p.skill.deleteMany({ where: { userId: USER_ID } });
    console.log('Deleted Skills:', d3.count);
  }

  // Verify
  const remaining = {
    agentJob: await p.agentJob.count({ where: { userId: USER_ID } }),
    skill: await p.skill.count({ where: { userId: USER_ID } }),
    generatedFile: 0
  };
  console.log('\n=== REMAINING ===');
  console.log(remaining);

  await p.$disconnect();
}

main().catch(console.error);
