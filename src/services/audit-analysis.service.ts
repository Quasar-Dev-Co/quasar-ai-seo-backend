export const auditAnalysisService = {
  describeStage() {
    return {
      name: "analysis",
      description: "Score technical health, speed, on-page depth, authority, and positioning to generate recommendations.",
      outputs: ["scores", "issues", "priorities"],
    };
  },
};
