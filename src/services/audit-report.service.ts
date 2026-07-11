export const auditReportService = {
  describeStage() {
    return {
      name: "reporting",
      description: "Build structured audit sections and prepare dashboard and PDF-ready output data.",
      outputs: ["summary", "sections", "report_payload"],
    };
  },
};
