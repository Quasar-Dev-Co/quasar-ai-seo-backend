export const auditKeywordService = {
  describeStage() {
    return {
      name: "keyword-intelligence",
      description: "Fetch ranking keywords, SERP competitors, search volume, CPC, and opportunity gaps from external SEO providers.",
      outputs: ["rankings", "keyword_gaps", "competitors"],
    };
  },
};
