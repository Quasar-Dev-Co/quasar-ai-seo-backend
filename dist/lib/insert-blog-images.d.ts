export type BlogImage = {
    placement: string;
    url: string;
};
export declare function blogImageFigure(img: BlogImage): string;
export declare function insertImagesIntoBody(body: string, images: BlogImage[]): string;
