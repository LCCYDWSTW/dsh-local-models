/**
 * A tiny, read-only GGUF header probe. It reads only the metadata section and
 * never loads tensor data. All failures degrade to an empty summary, so a
 * model is never rejected because a newer GGUF metadata type was not known.
 */
import { open } from 'node:fs/promises';
const GGUF_MAGIC = 'GGUF';
const MAX_HEADER_BYTES = 8 * 1024 * 1024;
const VALUE_SIZES = {
    0: 1, // UINT8
    1: 1, // INT8
    2: 2, // UINT16
    3: 2, // INT16
    4: 4, // UINT32
    5: 4, // INT32
    6: 4, // FLOAT32
    7: 1, // BOOL
    10: 8, // UINT64
    11: 8, // INT64
    12: 8, // FLOAT64
};
class Cursor {
    buffer;
    offset;
    constructor(buffer, offset = 0) {
        this.buffer = buffer;
        this.offset = offset;
    }
    has(length) {
        return length >= 0 && this.offset + length <= this.buffer.length;
    }
    u32() {
        if (!this.has(4))
            return undefined;
        const value = this.buffer.readUInt32LE(this.offset);
        this.offset += 4;
        return value;
    }
    u64() {
        if (!this.has(8))
            return undefined;
        const value = this.buffer.readBigUInt64LE(this.offset);
        this.offset += 8;
        return value;
    }
    skip(length) {
        if (length < 0 || !this.has(length))
            return false;
        this.offset += length;
        return true;
    }
    string() {
        const length = this.u64();
        if (length === undefined || length > BigInt(this.buffer.length))
            return undefined;
        const size = Number(length);
        if (!this.has(size))
            return undefined;
        const value = this.buffer.toString('utf8', this.offset, this.offset + size);
        this.offset += size;
        return value;
    }
    /// Decode one scalar/string value, or skip a composite value.
    value(type) {
        const size = VALUE_SIZES[type];
        if (size !== undefined) {
            if (!this.has(size))
                return { ok: false };
            const at = this.offset;
            this.offset += size;
            if (type === 6)
                return { ok: true, value: this.buffer.readFloatLE(at) };
            if (type === 7)
                return { ok: true, value: this.buffer.readUInt8(at) !== 0 };
            if (type === 10) {
                const value = this.buffer.readBigUInt64LE(at);
                return value <= BigInt(Number.MAX_SAFE_INTEGER) ? { ok: true, value: Number(value) } : { ok: true };
            }
            if (type === 11) {
                const value = this.buffer.readBigInt64LE(at);
                return value >= BigInt(Number.MIN_SAFE_INTEGER) && value <= BigInt(Number.MAX_SAFE_INTEGER)
                    ? { ok: true, value: Number(value) }
                    : { ok: true };
            }
            if (type === 12)
                return { ok: true, value: this.buffer.readDoubleLE(at) };
            return { ok: true, value: this.buffer.readUIntLE(at, size) };
        }
        if (type === 8) {
            const value = this.string();
            return value === undefined ? { ok: false } : { ok: true, value };
        }
        if (type === 9) {
            const elementType = this.u32();
            const count = this.u64();
            if (elementType === undefined || count === undefined)
                return { ok: false };
            if (count > BigInt(16_000_000))
                return { ok: false };
            const n = Number(count);
            for (let i = 0; i < n; i += 1) {
                const element = this.value(elementType);
                if (!element.ok)
                    return { ok: false };
            }
            return { ok: true };
        }
        return { ok: false };
    }
}
/** Read architecture, native context length, and display name from a `.gguf` header. */
export async function readGgufSummary(file) {
    let handle;
    try {
        handle = await open(file, 'r');
        const stat = await handle.stat();
        const length = Math.min(stat.size, MAX_HEADER_BYTES);
        if (length < 24)
            return {};
        const buffer = Buffer.alloc(length);
        await handle.read(buffer, 0, length, 0);
        if (buffer.toString('ascii', 0, 4) !== GGUF_MAGIC)
            return {};
        const cursor = new Cursor(buffer, 4);
        const version = cursor.u32();
        if (version !== 2 && version !== 3)
            return {};
        const tensorCount = cursor.u64();
        const metadataCount = cursor.u64();
        if (tensorCount === undefined || metadataCount === undefined || metadataCount > 100000n)
            return {};
        const values = new Map();
        let architecture;
        let contextLength;
        let name;
        let parameterCount;
        for (let index = 0; index < Number(metadataCount); index += 1) {
            const key = cursor.string();
            if (key === undefined)
                break;
            const type = cursor.u32();
            if (type === undefined)
                break;
            const decoded = cursor.value(type);
            // Stop at the first unreadable value. Treat already-collected known
            // fields as a valid partial result, which covers large tokenizer arrays.
            if (!decoded.ok)
                break;
            const value = decoded.value;
            if (key === 'general.architecture' && typeof value === 'string')
                architecture = value;
            if (key === 'general.name' && typeof value === 'string')
                name = value;
            if (key.endsWith('.context_length') && typeof value === 'number')
                contextLength = value;
            if (key === 'general.parameter_count' && typeof value === 'number')
                parameterCount = value;
            if (value !== undefined)
                values.set(key, value);
            if (architecture !== undefined && contextLength === undefined) {
                const archContext = values.get(`${architecture}.context_length`);
                if (typeof archContext === 'number')
                    contextLength = archContext;
            }
            if (architecture !== undefined && contextLength !== undefined && name !== undefined)
                break;
        }
        return { architecture, contextLength, name, parameterCount };
    }
    catch {
        return {};
    }
    finally {
        await handle?.close().catch(() => undefined);
    }
}
