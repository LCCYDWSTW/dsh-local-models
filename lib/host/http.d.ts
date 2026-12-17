/** Minimal JSON HTTP helpers for the plugin's same-origin management routes. */
import type { IncomingMessage, ServerResponse } from 'node:http';
export declare class HttpError extends Error {
    readonly status: number;
    readonly code: string;
    constructor(status: number, code: string, message: string);
}
/** Send a JSON response with non-cacheable API headers. */
export declare function sendJson(res: ServerResponse, status: number, body: unknown, headers?: Record<string, string>): void;
/** Send one structured API error. */
export declare function sendError(res: ServerResponse, status: number, code: string, message: string): void;
/**
 * Read and parse a bounded JSON request body. Returns undefined for an empty
 * body, which lets handlers supply their own defaults where appropriate.
 */
export declare function readJsonBody(req: IncomingMessage, maxBytes?: number): Promise<unknown>;
/** Narrow a parsed body to a non-array plain object. */
export declare function asObject(value: unknown, label?: string): Record<string, unknown>;
/** Return a required non-empty string field. */
export declare function requiredString(body: Record<string, unknown>, field: string): string;
/** Return an optional string field, treating blank strings as absent. */
export declare function optionalString(body: Record<string, unknown>, field: string): string | undefined;
/** Return an optional positive integer field. */
export declare function optionalPositiveInt(body: Record<string, unknown>, field: string, max?: number): number | undefined;
/** Convert an arbitrary thrown value into a user-facing error message. */
export declare function errorMessage(error: unknown): string;
/** Extract a stable error code when a thrown module error carries one. */
export declare function errorCode(error: unknown, fallback?: string): string;
