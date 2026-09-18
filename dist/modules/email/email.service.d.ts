export declare const emailService: {
    isConfigured(): boolean;
    sendPasswordResetEmail(toEmail: string, resetLink: string): Promise<{
        sent: boolean;
        error?: string;
    }>;
};
