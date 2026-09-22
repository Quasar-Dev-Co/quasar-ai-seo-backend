import { prisma } from "../../lib/prisma.js";

export type WorkspacePreferences = {
  autoUpdateReports: boolean;
  exportFormat: "pdf" | "json";
  compactMode: boolean;
  betaFeatures: boolean;
};

const defaults: WorkspacePreferences = {
  autoUpdateReports: true,
  exportFormat: "pdf",
  compactMode: false,
  betaFeatures: false,
};

function mapRow(row: {
  autoUpdateReports: boolean;
  exportFormat: string;
  compactMode: boolean;
  betaFeatures: boolean;
}): WorkspacePreferences {
  return {
    autoUpdateReports: row.autoUpdateReports,
    exportFormat: row.exportFormat === "json" ? "json" : "pdf",
    compactMode: row.compactMode,
    betaFeatures: row.betaFeatures,
  };
}

export const workspaceRepository = {
  async get(userId: string): Promise<WorkspacePreferences> {
    const row = await prisma.userWorkspaceSetting.findUnique({ where: { userId } });
    return row ? mapRow(row) : { ...defaults };
  },

  async update(userId: string, patch: Partial<WorkspacePreferences>): Promise<WorkspacePreferences> {
    const row = await prisma.userWorkspaceSetting.upsert({
      where: { userId },
      create: { userId, ...defaults, ...patch },
      update: patch,
    });
    return mapRow(row);
  },
};
