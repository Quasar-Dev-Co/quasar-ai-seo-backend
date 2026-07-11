export const auditCrawlerService = {
  describeStage() {
    return {
      name: "crawl",
      description: "Crawl every reachable page, extract metadata, headings, canonicals, links, and indexability signals.",
      outputs: ["pages", "technical_signals", "internal_link_map"],
    };
  },
};
