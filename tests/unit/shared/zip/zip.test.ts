import { describe, expect, it } from 'vitest';
import { decodeBase64, xmlBytes } from '@/shared/zip/encoding';
import { createStoredZip, crc32 } from '@/shared/zip/zip';

const text = (value: string) => new TextEncoder().encode(value);

interface ParsedEntry {
  readonly name: string;
  readonly crc: number;
  readonly data: Uint8Array;
}

/** Minimal reader of a stored zip: end record → central directory → local headers. */
function readZip(bytes: Uint8Array): ParsedEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const endOffset = bytes.length - 22;
  expect(view.getUint32(endOffset, true)).toBe(0x06054b50);
  const count = view.getUint16(endOffset + 10, true);
  const centralSize = view.getUint32(endOffset + 12, true);
  let offset = view.getUint32(endOffset + 16, true);
  expect(offset + centralSize).toBe(endOffset);

  const entries: ParsedEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    expect(view.getUint32(offset, true)).toBe(0x02014b50);
    expect(view.getUint16(offset + 10, true)).toBe(0); // stored
    const crc = view.getUint32(offset + 16, true);
    const compressed = view.getUint32(offset + 20, true);
    const size = view.getUint32(offset + 24, true);
    expect(compressed).toBe(size);
    const nameLength = view.getUint16(offset + 28, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength));

    expect(view.getUint32(localOffset, true)).toBe(0x04034b50);
    expect(view.getUint32(localOffset + 14, true)).toBe(crc);
    const localNameLength = view.getUint16(localOffset + 26, true);
    const extraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + extraLength;
    entries.push({ name, crc, data: bytes.subarray(dataStart, dataStart + size) });
    offset += 46 + nameLength;
  }
  return entries;
}

describe('crc32', () => {
  it('matches the reference check value', () => {
    expect(crc32(text('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
});

describe('createStoredZip', () => {
  it('round-trips the entries with their names, sizes and CRC', () => {
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0xff]);
    const xml = text('<cfdi:Comprobante Total="10.00"/>');
    const zip = createStoredZip([
      { name: 'factura_000000123.pdf', data: pdf },
      { name: 'factura_000000123.xml', data: xml },
    ]);

    const entries = readZip(zip);
    expect(entries.map((entry) => entry.name)).toEqual([
      'factura_000000123.pdf',
      'factura_000000123.xml',
    ]);
    expect(Array.from(entries[0]!.data)).toEqual(Array.from(pdf));
    expect(new TextDecoder().decode(entries[1]!.data)).toBe('<cfdi:Comprobante Total="10.00"/>');
    for (const entry of entries) expect(entry.crc).toBe(crc32(entry.data));
  });

  it('writes an empty archive as a bare end record', () => {
    const zip = createStoredZip([]);
    expect(zip.length).toBe(22);
    expect(readZip(zip)).toEqual([]);
  });
});

describe('invoice encodings', () => {
  it('decodes base64, ignoring whitespace', () => {
    expect(Array.from(decodeBase64('JVBE\nRg=='))).toEqual([0x25, 0x50, 0x44, 0x46]);
  });

  it('keeps a raw XML as its UTF-8 bytes and decodes a base64 one', () => {
    const xml = '<?xml version="1.0"?><cfdi nombre="Pérez"/>';
    expect(new TextDecoder().decode(xmlBytes(xml))).toBe(xml);
    const encoded = Buffer.from(xml, 'utf8').toString('base64');
    expect(new TextDecoder().decode(xmlBytes(encoded))).toBe(xml);
  });

  it('keeps an undecodable value as text', () => {
    expect(new TextDecoder().decode(xmlBytes('not base64!'))).toBe('not base64!');
  });
});
