/**
 * Server-Sent Events parsing for llama-server's OpenAI-compatible streaming
 * responses. The parser is transport-agnostic so chunk boundaries, line-ending
 * styles, comments and multi-line data fields can be unit-tested directly;
 * `readSse` adapts a fetch response body (or any async iterable) into events.
 */
/**
 * Incremental SSE parser. Feed decoded text chunks in wire order and call
 * `end()` once the byte stream finishes; every returned event is complete.
 */
export class SseParser {
    buffer = '';
    pendingCR = false;
    dataLines = [];
    eventName;
    eventId;
    /**
     * Consume one decoded text chunk and return the events it completed.
     * Chunks may split anywhere, including inside a CRLF pair.
     */
    push(chunk) {
        if (chunk.length === 0)
            return [];
        let text = chunk;
        if (this.pendingCR) {
            text = `\r${text}`;
            this.pendingCR = false;
        }
        if (text.endsWith('\r')) {
            this.pendingCR = true;
            text = text.slice(0, -1);
        }
        // Remaining lone CR bytes are valid line terminators in SSE.
        this.buffer += text.replace(/\r\n?/g, '\n');
        return this.drain(false);
    }
    /**
     * Flush the parser at end of stream. A final event without a trailing blank
     * line is still dispatched, so tolerant servers do not lose their last frame.
     */
    end() {
        if (this.pendingCR) {
            this.pendingCR = false;
            this.buffer += '\n';
        }
        const events = this.drain(true);
        if (this.dataLines.length > 0)
            events.push(this.dispatch());
        else
            this.resetEventFields();
        return events;
    }
    drain(flush) {
        const events = [];
        let newline = this.buffer.indexOf('\n');
        while (newline >= 0) {
            const line = this.buffer.slice(0, newline);
            this.buffer = this.buffer.slice(newline + 1);
            this.consumeLine(line, events);
            newline = this.buffer.indexOf('\n');
        }
        if (flush && this.buffer.length > 0) {
            const line = this.buffer;
            this.buffer = '';
            this.consumeLine(line, events);
        }
        return events;
    }
    consumeLine(line, events) {
        if (line.length === 0) {
            if (this.dataLines.length > 0)
                events.push(this.dispatch());
            else
                this.resetEventFields();
            return;
        }
        // Comment lines (": keep-alive") carry no fields.
        if (line.charCodeAt(0) === 0x3a)
            return;
        const colon = line.indexOf(':');
        const field = colon < 0 ? line : line.slice(0, colon);
        let value = colon < 0 ? '' : line.slice(colon + 1);
        if (value.startsWith(' '))
            value = value.slice(1);
        switch (field) {
            case 'data':
                this.dataLines.push(value);
                break;
            case 'event':
                this.eventName = value;
                break;
            case 'id':
                if (!value.includes('\0'))
                    this.eventId = value;
                break;
            default:
                // `retry`, unknown fields and malformed field names are ignored.
                break;
        }
    }
    dispatch() {
        const event = { data: this.dataLines.join('\n') };
        if (this.eventName !== undefined && this.eventName.length > 0)
            event.event = this.eventName;
        if (this.eventId !== undefined)
            event.id = this.eventId;
        this.resetEventFields();
        return event;
    }
    resetEventFields() {
        this.dataLines = [];
        this.eventName = undefined;
        this.eventId = undefined;
    }
}
/** Create the abort error carried out of {@link readSse}. */
export function abortError(signal) {
    const reason = signal.reason;
    if (reason instanceof Error)
        return reason;
    const error = new Error(typeof reason === 'string' && reason.length > 0 ? reason : 'The operation was aborted');
    error.name = 'AbortError';
    return error;
}
function isReadableStream(input) {
    return typeof input.getReader === 'function';
}
function abortedSignal(signal) {
    return signal !== undefined && signal.aborted ? signal : undefined;
}
/**
 * Decode an SSE byte source and yield dispatched events. Chunk boundaries and
 * multi-byte UTF-8 sequences may split anywhere. Aborting the signal cancels the
 * underlying stream and throws an abort error; an early consumer return also
 * cancels the stream so the HTTP connection is not left open.
 */
export async function* readSse(input, signal) {
    const parser = new SseParser();
    const decoder = new TextDecoder('utf-8');
    const pushText = (text) => text.length > 0 ? parser.push(text) : [];
    if (isReadableStream(input)) {
        const reader = input.getReader();
        let completed = false;
        const onAbort = () => {
            void reader.cancel(signal?.reason).catch(() => undefined);
        };
        if (abortedSignal(signal) !== undefined)
            onAbort();
        else
            signal?.addEventListener('abort', onAbort, { once: true });
        try {
            while (true) {
                const aborted = abortedSignal(signal);
                if (aborted !== undefined)
                    throw abortError(aborted);
                const { done, value } = await reader.read();
                const abortedAfterRead = abortedSignal(signal);
                if (abortedAfterRead !== undefined)
                    throw abortError(abortedAfterRead);
                if (done) {
                    completed = true;
                    break;
                }
                if (value !== undefined && value.byteLength > 0) {
                    yield* pushText(decoder.decode(value, { stream: true }));
                }
            }
            yield* pushText(decoder.decode());
            yield* parser.end();
        }
        finally {
            signal?.removeEventListener('abort', onAbort);
            if (!completed) {
                try {
                    await reader.cancel(signal?.reason);
                }
                catch {
                    // The body was already errored or closed by the fetch abort.
                }
            }
            try {
                reader.releaseLock();
            }
            catch {
                // A cancelled reader may already have released its lock.
            }
        }
        return;
    }
    for await (const chunk of input) {
        const aborted = abortedSignal(signal);
        if (aborted !== undefined)
            throw abortError(aborted);
        const text = typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
        if (text.length > 0)
            yield* pushText(text);
    }
    const abortedAtEnd = abortedSignal(signal);
    if (abortedAtEnd !== undefined)
        throw abortError(abortedAtEnd);
    yield* pushText(decoder.decode());
    yield* parser.end();
}
