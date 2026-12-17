/**
 * Server-Sent Events parsing for llama-server's OpenAI-compatible streaming
 * responses. The parser is transport-agnostic so chunk boundaries, line-ending
 * styles, comments and multi-line data fields can be unit-tested directly;
 * `readSse` adapts a fetch response body (or any async iterable) into events.
 */
/** One dispatched SSE event. */
export interface SseEvent {
    /** Event type from an `event:` field, when the server named one. */
    event?: string;
    /** Payload joined from all `data:` fields, without the trailing newline. */
    data: string;
    /** Event id when the server sent an `id:` field for this event. */
    id?: string;
}
/**
 * Incremental SSE parser. Feed decoded text chunks in wire order and call
 * `end()` once the byte stream finishes; every returned event is complete.
 */
export declare class SseParser {
    private buffer;
    private pendingCR;
    private dataLines;
    private eventName;
    private eventId;
    /**
     * Consume one decoded text chunk and return the events it completed.
     * Chunks may split anywhere, including inside a CRLF pair.
     */
    push(chunk: string): SseEvent[];
    /**
     * Flush the parser at end of stream. A final event without a trailing blank
     * line is still dispatched, so tolerant servers do not lose their last frame.
     */
    end(): SseEvent[];
    private drain;
    private consumeLine;
    private dispatch;
    private resetEventFields;
}
/** Byte or text source accepted by {@link readSse}. */
export type SseInput = ReadableStream<Uint8Array> | AsyncIterable<Uint8Array> | AsyncIterable<string>;
/** Create the abort error carried out of {@link readSse}. */
export declare function abortError(signal: AbortSignal): Error;
/**
 * Decode an SSE byte source and yield dispatched events. Chunk boundaries and
 * multi-byte UTF-8 sequences may split anywhere. Aborting the signal cancels the
 * underlying stream and throws an abort error; an early consumer return also
 * cancels the stream so the HTTP connection is not left open.
 */
export declare function readSse(input: SseInput, signal?: AbortSignal): AsyncGenerator<SseEvent>;
