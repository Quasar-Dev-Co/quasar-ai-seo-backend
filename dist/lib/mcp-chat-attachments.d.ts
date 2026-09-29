export declare const MAX_ATTACHMENT_BYTES: number;
export type ChatAttachmentKind = "image" | "sheet" | "document" | "pdf" | "file";
export type ChatAttachment = {
    id: string;
    fileName: string;
    mimeType: string;
    kind: ChatAttachmentKind;
    size: number;
    url: string;
    mediaId?: number;
    excerpt?: string;
};
type AttachmentIndex = ChatAttachment & {
    userId: string;
    sessionId: string;
    filePath: string;
    text?: string;
};
export declare function publicAttachmentUrl(id: string): string;
export declare function saveChatAttachment(userId: string, sessionId: string, fileName: string, mimeType: string, buffer: Buffer): Promise<ChatAttachment>;
export declare function readChatAttachment(id: string): AttachmentIndex | null;
export declare function loadOwnedAttachment(userId: string, sessionId: string, id: string): ChatAttachment | null;
export declare function attachmentText(id: string): string;
/**
 * A small JPEG data URL of an uploaded image, so vision-capable models can
 * actually look at it instead of only seeing its link.
 */
export declare function attachmentImageDataUrl(id: string): Promise<string | null>;
export {};
