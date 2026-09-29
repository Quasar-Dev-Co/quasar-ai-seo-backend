import { prisma } from "../../lib/prisma.js";
const defaults = {
    autoUpdateReports: true,
    exportFormat: "pdf",
    compactMode: false,
    betaFeatures: false,
};
function mapRow(row) {
    return {
        autoUpdateReports: row.autoUpdateReports,
        exportFormat: row.exportFormat === "json" ? "json" : "pdf",
        compactMode: row.compactMode,
        betaFeatures: row.betaFeatures,
    };
}
export const workspaceRepository = {
    async get(userId) {
        const row = await prisma.userWorkspaceSetting.findUnique({ where: { userId } });
        return row ? mapRow(row) : { ...defaults };
    },
    async update(userId, patch) {
        const row = await prisma.userWorkspaceSetting.upsert({
            where: { userId },
            create: { userId, ...defaults, ...patch },
            update: patch,
        });
        return mapRow(row);
    },
};
//# sourceMappingURL=workspace.repository.js.map