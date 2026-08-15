const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

const USER_EMAIL = 'info.pravas.cs@gmail.com';

async function main() {
  const user = await p.user.findUnique({ where: { email: USER_EMAIL } });
  if (!user) {
    console.log('User not found:', USER_EMAIL);
    return;
  }
  console.log('User:', user.email, '| ID:', user.id);

  // Find projects for this user
  const projects = await p.project.findMany({ where: { userId: user.id } });
  console.log('Projects:', projects.length, projects.map(p => p.id));

  // Find websites for those projects
  const projectIds = projects.map(pr => pr.id);
  const websites = projectIds.length > 0
    ? await p.website.findMany({ where: { projectId: { in: projectIds } } })
    : [];
  console.log('Websites:', websites.length, websites.map(w => w.id));

  // Find audit jobs for those websites
  const websiteIds = websites.map(w => w.id);
  const auditJobs = websiteIds.length > 0
    ? await p.auditJob.findMany({ where: { websiteId: { in: websiteIds } } })
    : [];
  console.log('AuditJobs:', auditJobs.length, auditJobs.map(a => a.id));

  if (auditJobs.length === 0) {
    console.log('No audit jobs to delete.');
    await p.$disconnect();
    return;
  }

  const auditJobIds = auditJobs.map(a => a.id);

  // Delete child records first (cascade should handle it, but be explicit)
  const delReport = await p.auditReport.deleteMany({ where: { auditJobId: { in: auditJobIds } } });
  console.log('Deleted AuditReports:', delReport.count);

  const delCrawled = await p.crawledPage.deleteMany({ where: { auditJobId: { in: auditJobIds } } });
  console.log('Deleted CrawledPages:', delCrawled.count);

  const delKeywords = await p.keywordRanking.deleteMany({ where: { auditJobId: { in: auditJobIds } } });
  console.log('Deleted KeywordRankings:', delKeywords.count);

  const delSerp = await p.serpCompetitor.deleteMany({ where: { auditJobId: { in: auditJobIds } } });
  console.log('Deleted SerpCompetitors:', delSerp.count);

  // Delete audit jobs
  const delJobs = await p.auditJob.deleteMany({ where: { id: { in: auditJobIds } } });
  console.log('Deleted AuditJobs:', delJobs.count);

  // Optionally delete websites and projects too
  if (websiteIds.length > 0) {
    const delWebsites = await p.website.deleteMany({ where: { id: { in: websiteIds } } });
    console.log('Deleted Websites:', delWebsites.count);
  }
  if (projectIds.length > 0) {
    const delProjects = await p.project.deleteMany({ where: { id: { in: projectIds } } });
    console.log('Deleted Projects:', delProjects.count);
  }

  console.log('\nDone! All audit data cleaned for', USER_EMAIL);
  await p.$disconnect();
}

main().catch(console.error);
