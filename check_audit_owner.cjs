const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();

async function main() {
  // Check all projects and their userId
  const projects = await p.project.findMany({ select: { id: true, name: true, userId: true } });
  console.log('=== ALL PROJECTS ===');
  projects.forEach(pr => console.log(`  ${pr.id} | ${pr.name} | userId: ${pr.userId}`));

  // Check all websites
  const websites = await p.website.findMany({ select: { id: true, url: true, projectId: true } });
  console.log('\n=== ALL WEBSITES ===');
  websites.forEach(w => console.log(`  ${w.id} | ${w.url} | projectId: ${w.projectId}`));

  // Check all audit jobs
  const jobs = await p.auditJob.findMany({ select: { id: true, status: true, websiteId: true, createdAt: true } });
  console.log('\n=== ALL AUDIT JOBS ===');
  jobs.forEach(j => console.log(`  ${j.id} | ${j.status} | websiteId: ${j.websiteId} | ${j.createdAt.toISOString()}`));

  // Check crawled pages
  const crawled = await p.crawledPage.count();
  console.log('\nCrawledPages:', crawled);

  // Check keyword rankings
  const keywords = await p.keywordRanking.count();
  console.log('KeywordRankings:', keywords);

  // Check audit reports
  const reports = await p.auditReport.count();
  console.log('AuditReports:', reports);

  // Check seo tasks for this user
  const tasks = await p.seoTask.findMany({ where: { userId: 'da4df0f6-03ba-48d4-8330-04f90f312956' }, select: { id: true, title: true, status: true } });
  console.log('\n=== SEO TASKS FOR info.pravas.cs ===');
  console.log('Count:', tasks.length);
  tasks.forEach(t => console.log(`  ${t.id} | ${t.title} | ${t.status}`));

  // Check google sheet records for this user
  const sheets = await p.googleSheetRecord.findMany({ where: { userId: 'da4df0f6-03ba-48d4-8330-04f90f312956' }, select: { id: true, title: true } });
  console.log('\n=== GOOGLE SHEET RECORDS FOR info.pravas.cs ===');
  console.log('Count:', sheets.length);
  sheets.forEach(s => console.log(`  ${s.id} | ${s.title}`));

  // Check google connections for this user
  const gconn = await p.googleConnection.findMany({ where: { userId: 'da4df0f6-03ba-48d4-8330-04f90f312956' }, select: { id: true, email: true } });
  console.log('\n=== GOOGLE CONNECTIONS FOR info.pravas.cs ===');
  console.log('Count:', gconn.length);
  gconn.forEach(g => console.log(`  ${g.id} | ${g.email}`));

  await p.$disconnect();
}

main().catch(console.error);
