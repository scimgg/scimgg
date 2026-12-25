/**
 * Writes the gzip containers of the dat2 cache the trim builds: bzip2 ones are re-encoded, and an
 * archive the trim rewrites (cacheArchiveRewrites.ts) is stored the same way.
 *
 * A dat2 container is `[compression u8][length u32][uncompressed size u32][payload][version]`,
 * the version trailer being 0, 2 or 4 bytes; a stored one has no uncompressed size. The trailer is
 * copied, so `Container.decode` returns the same revision. The reference tables' CRCs would describe
 * the upstream bytes, not these; the client never checks them, and the trim zeroes them.
 */
import { gunzipSync, gzipSync } from 'node:zlib';
import { Bzip2 } from '../src/rs/compression/Bzip2';
import { CompressionType } from '../src/rs/compression/CompressionType';

/** Each container compression's name in messages. */
const COMPRESSION_NAMES: Readonly<Record<CompressionType, 'none' | 'bzip2' | 'gzip'>> = {
  [CompressionType.None]: 'none',
  [CompressionType.Bzip2]: 'bzip2',
  [CompressionType.Gzip]: 'gzip',
};

// Every bzip2 stream opens with a block header (pi) or, if empty, the end-of-stream marker
// (sqrt pi). The container drops the "BZh1" file header (see Bzip2.decompress), so these are
// its first bytes; XTEA-encrypted bytes would not be.
const BZIP2_BLOCK_MAGIC = [0x31, 0x41, 0x59, 0x26, 0x53, 0x59];
const BZIP2_END_MAGIC = [0x17, 0x72, 0x45, 0x38, 0x50, 0x90];
const GZIP_OS_BYTE = 9;
const GZIP_OS_UNKNOWN = 0xff;

/**
 * Returns `container` with a bzip2 payload replaced by gzip; any other container is returned
 * unchanged. `Bzip2.initWasm()` must have resolved. Throws on a container it cannot re-encode
 * faithfully - truncated, encrypted, or decompressing to the wrong size - because
 * the trim could not pack it either.
 */
export function gzipBzip2Container(container: Uint8Array, key: string): Uint8Array {
  if (container[0] !== CompressionType.Bzip2) return container;
  return rewriteContainer(container, key, (data) => data);
}

/**
 * Returns a gzip container holding `rewrite(data)`, where `data` is what `container` decodes to
 * whatever its compression. The version trailer is copied, as for a bzip2 conversion. Throws like
 * {@link gzipBzip2Container} on a container it cannot decode.
 */
export function rewriteContainer(
  container: Uint8Array,
  key: string,
  rewrite: (data: Uint8Array) => Uint8Array,
): Uint8Array {
  const { data, trailer } = decodeContainer(container, key);
  return encodeGzipContainer(rewrite(data), trailer);
}

function decodeContainer(container: Uint8Array, key: string): { data: Uint8Array; trailer: Uint8Array } {
  const compression = container[0] as CompressionType;
  const name = COMPRESSION_NAMES[compression];
  if (!name) throw new Error(`container ${key} has unknown compression ${compression}`);
  const headerSize = compression === CompressionType.None ? 5 : 9;
  if (container.length < headerSize) {
    throw new Error(`${name} container ${key} is truncated (${container.length} bytes)`);
  }
  const view = new DataView(container.buffer, container.byteOffset, container.byteLength);
  const length = view.getUint32(1);
  const payload = container.subarray(headerSize, headerSize + length);
  const trailer = container.subarray(headerSize + length);
  if (payload.length !== length || trailer.length > 4) {
    throw new Error(
      `${name} container ${key} declares a ${length}-byte payload but holds ${container.length - headerSize}`,
    );
  }
  if (compression === CompressionType.None) return { data: payload, trailer };

  const actualSize = view.getUint32(5);
  const data = compression === CompressionType.Bzip2 ? bunzip2(payload, actualSize, key) : gunzipSync(payload);
  if (data.length !== actualSize) {
    throw new Error(`${name} container ${key} decompressed to ${data.length} bytes, not ${actualSize}`);
  }
  return { data, trailer };
}

function bunzip2(payload: Uint8Array, actualSize: number, key: string): Uint8Array {
  const starts = (magic: readonly number[]) => magic.every((byte, i) => payload[i] === byte);
  if (!starts(BZIP2_BLOCK_MAGIC) && !starts(BZIP2_END_MAGIC)) {
    throw new Error(
      `bzip2 container ${key} does not open with a bzip2 block: it is XTEA-encrypted or corrupt, and cannot ` +
        `be re-encoded without its key. The trimmed cache ships every archive decompressed, so it cannot ship at all.`,
    );
  }
  const data = Bzip2.decompress(payload, actualSize);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

/** zlib level 9, memLevel 9, and byte-identical whatever machine writes it. */
function encodeGzipContainer(data: Uint8Array, trailer: Uint8Array): Uint8Array {
  const gzip = gzipSync(data, { level: 9, memLevel: 9 });
  // zlib already writes a zero mtime; the OS byte is the only header field that depends on the
  // build machine, so pin it to "unknown" and keep the artifact byte-identical across platforms.
  gzip[GZIP_OS_BYTE] = GZIP_OS_UNKNOWN;

  const out = new Uint8Array(9 + gzip.length + trailer.length);
  const view = new DataView(out.buffer);
  out[0] = CompressionType.Gzip;
  view.setUint32(1, gzip.length);
  view.setUint32(5, data.length);
  out.set(gzip, 9);
  out.set(trailer, 9 + gzip.length);
  return out;
}
