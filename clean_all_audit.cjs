const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

async function main() {
  // Get all audit job IDs
  const jobs = await p.auditJob.findMany({ select: { id: true } });
  const jobIds = jobs.map(j => j.id);
  console.log('Found', jobIds.length, 'audit jobs');

  if (jobIds.length > 0) {
    const r1 = await p.auditReport.deleteMany({ where: { auditJobId: { in: jobIds } } });
    console.log('Deleted AuditReports:', r1.count);

    const r2 = await p.crawledPage.deleteMany({ where: { auditJobId: { in: jobIds } } });
    console.log('Deleted CrawledPages:', r2.count);

    const r3 = await p.keywordRanking.deleteMany({ where: { auditJobId: { in: jobIds } } });
    console.log('Deleted KeywordRankings:', r3.count);

    const r4 = await p.serpCompetitor.deleteMany({ where: { auditJobId: { in: jobIds } } });
    console.log('Deleted SerpCompetitors:', r4.count);

    const r5 = await p.auditJob.deleteMany({ where: { id: { in: jobIds } } });
    console.log('Deleted AuditJobs:', r5.count);
  }

  // Delete all websites
  const r6 = await p.website.deleteMany({});
  console.log('Deleted Websites:', r6.count);

  // Delete all projects
  const r7 = await p.project.deleteMany({});
  console.log('Deleted Projects:', r7.count);

  // Verify
  const remaining = {
    project: await p.project.count(),
    website: await p.website.count(),
    auditJob: await p.auditJob.count(),
    crawledPage: await p.crawledPage.count(),
    keywordRanking: await p.keywordRanking.count(),
    serpCompetitor: await p.serpCompetitor.count(),
    auditReport: await p.auditReport.count(),
  };
  console.log('\n=== REMAINING COUNTS ===');
  console.log(remaining);

  await p.$disconnect();
}

main().catch(console.error);
