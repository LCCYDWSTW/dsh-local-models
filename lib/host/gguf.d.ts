export interface GgufSummary {
    architecture?: string;
    contextLength?: number;
    name?: string;
    parameterCount?: number;
}
/** Read architecture, native context length, and display name from a `.gguf` header. */
export declare function readGgufSummary(file: string): Promise<GgufSummary>;
