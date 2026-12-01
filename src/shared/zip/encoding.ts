/** Decodes base64 (whitespace ignored) into bytes. Throws on invalid input. */
export function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replace(/\s/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/**
 * Bytes of a CFDI XML that Magento may send raw or base64-encoded: text that
 * starts with `<` is the XML itself; otherwise it is decoded, and kept as text
 * when it is not valid base64.
 */
export function xmlBytes(value: string): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  if (value.trimStart().startsWith('<')) return encoder.encode(value);
  try {
    return decodeBase64(value);
  } catch {
    return encoder.encode(value);
  }
}
