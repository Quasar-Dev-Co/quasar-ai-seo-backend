interface BuildResult {
    success: boolean;
    html: string;
    iterations: number;
    reviews: Array<{
        iteration: number;
        issues: string[];
        verdict: "pass" | "fix";
    }>;
    finalReview: {
        issues: string[];
        verdict: "pass" | "fix";
    };
    permalink?: string;
    error?: string;
}
interface PublishResult {
    success: boolean;
    postId?: number;
    permalink?: string;
    error?: string;
}
export declare const webBuilderService: {
    /**
     * Multi-agent code generation loop:
     * 1. Code Writer writes the landing page HTML
     * 2. Code Reviewer reviews it
     * 3. If issues found, Code Fixer fixes them
     * 4. Loop until pass or max iterations
     */
    buildLandingPage(userId: string, designSpec: string, brandInfo: string, websiteUrl: string, model?: string): Promise<BuildResult>;
    /**
     * Publish the generated HTML to WordPress as a page
     */
    publishToWordPress(userId: string, html: string, pageTitle: string, status?: "draft" | "publish", renderOptions?: {
        headerType?: string;
        footerType?: string;
        headerElementorId?: number;
        footerElementorId?: number;
    }): Promise<PublishResult>;
    /**
     * Update an existing WordPress page with new content
     */
    updateWordPressPage(userId: string, pageId: number, html: string, pageTitle: string, status?: "draft" | "publish"): Promise<PublishResult>;
    /**
     * List WordPress pages (post_type = 'page') from the connected site
     */
    listPages(userId: string): Promise<{
        success: boolean;
        pages?: Array<{
            id: number;
            title: string;
            status: string;
            permalink: string;
            date: string;
        }>;
        error?: string;
    }>;
};
export {};
