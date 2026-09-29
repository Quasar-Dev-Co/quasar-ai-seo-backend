export type WorkspacePreferences = {
    autoUpdateReports: boolean;
    exportFormat: "pdf" | "json";
    compactMode: boolean;
    betaFeatures: boolean;
};
export declare const workspaceRepository: {
    get(userId: string): Promise<WorkspacePreferences>;
    update(userId: string, patch: Partial<WorkspacePreferences>): Promise<WorkspacePreferences>;
};
