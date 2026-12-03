export type PickedPdf = {
    file: File;
    bytes: Uint8Array;
    pageCount: number;
};

export type ProtectedPdfResult = {
    blob: Blob;
    name: string;
    size: number;
    pageCount: number;
};
