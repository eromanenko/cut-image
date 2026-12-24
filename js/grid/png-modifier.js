const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
        c = ((c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1));
    }
    crcTable[i] = c;
}

function crc32(buffer, offset, length) {
    let crc = 0xFFFFFFFF;
    for (let i = offset; i < offset + length; i++) {
        crc = crcTable[(crc ^ buffer[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
}

export async function injectPngDpi(blob, dpi) {
    if (blob.type !== 'image/png' || !dpi || dpi <= 0) {
        return blob;
    }

    const arrayBuffer = await blob.arrayBuffer();
    const dataView = new DataView(arrayBuffer);
    const uint8Array = new Uint8Array(arrayBuffer);

    // Check PNG signature
    if (dataView.getUint32(0) !== 0x89504E47 || dataView.getUint32(4) !== 0x0D0A1A0A) {
        return blob;
    }

    const chunks = [];
    let offset = 8;
    let oldPhysLength = 0;

    while (offset < arrayBuffer.byteLength - 11) {
        const length = dataView.getUint32(offset);
        const type = String.fromCharCode(uint8Array[offset + 4], uint8Array[offset + 5], uint8Array[offset + 6], uint8Array[offset + 7]);
        const chunkLength = length + 12;

        if (type === 'pHYs') {
            oldPhysLength += chunkLength;
        } else {
            chunks.push({ type, offset, length: chunkLength });
        }

        offset += chunkLength;
    }

    const pixelsPerMeter = Math.round(dpi / 0.0254);
    
    // Create new pHYs chunk (length 9 + 12 = 21 bytes)
    const physChunk = new Uint8Array(21);
    const physView = new DataView(physChunk.buffer);
    
    physView.setUint32(0, 9); // Length
    physChunk[4] = 112; // 'p'
    physChunk[5] = 72;  // 'H'
    physChunk[6] = 89;  // 'Y'
    physChunk[7] = 115; // 's'
    
    physView.setUint32(8, pixelsPerMeter); // X pixels per unit
    physView.setUint32(12, pixelsPerMeter); // Y pixels per unit
    physChunk[16] = 1; // Unit specifier: 1 = meter

    const crc = crc32(physChunk, 4, 13);
    physView.setUint32(17, crc);

    // Build new ArrayBuffer
    let newLength = 8 + 21; // signature + new pHYs
    for (const chunk of chunks) {
        newLength += chunk.length;
    }

    const newArrayBuffer = new ArrayBuffer(newLength);
    const newUint8Array = new Uint8Array(newArrayBuffer);

    // Copy signature
    newUint8Array.set(uint8Array.subarray(0, 8), 0);
    let currentOffset = 8;

    for (const chunk of chunks) {
        newUint8Array.set(uint8Array.subarray(chunk.offset, chunk.offset + chunk.length), currentOffset);
        currentOffset += chunk.length;

        // Insert pHYs immediately after IHDR
        if (chunk.type === 'IHDR') {
            newUint8Array.set(physChunk, currentOffset);
            currentOffset += physChunk.length;
        }
    }
    
    return new Blob([newArrayBuffer], { type: 'image/png' });
}

/**
 * Inject DPI metadata into a JPEG Blob via the JFIF APP0 segment.
 * Updates an existing JFIF APP0 segment in-place, or inserts one right after SOI (FF D8).
 */
export async function injectJpegDpi(blob, dpi) {
    if ((blob.type !== 'image/jpeg' && blob.type !== 'image/jpg') || !dpi || dpi <= 0) {
        return blob;
    }

    const dpiInt = Math.max(1, Math.min(65535, Math.round(dpi)));
    const arrayBuffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);

    // Check JPEG SOI signature (FF D8)
    if (bytes.length < 4 || bytes[0] !== 0xFF || bytes[1] !== 0xD8) {
        return blob;
    }

    let offset = 2;
    while (offset < bytes.length - 4) {
        // Skip fill bytes
        while (offset < bytes.length && bytes[offset] === 0xFF) {
            offset++;
        }
        if (offset >= bytes.length) break;

        const marker = bytes[offset];
        // Stop at SOS (DA) or EOI (D9)
        if (marker === 0xDA || marker === 0xD9) break;
        // Standalone markers without length (RST0-RST7, TEM)
        if (marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) {
            offset++;
            continue;
        }
        if (offset + 2 >= bytes.length) break;

        const segLen = (bytes[offset + 1] << 8) | bytes[offset + 2];
        if (segLen < 2 || offset + 1 + segLen > bytes.length) break;

        // APP0 JFIF segment: marker=E0, len>=16, "JFIF\0"
        if (
            marker === 0xE0 &&
            segLen >= 16 &&
            bytes[offset + 3] === 0x4A && // 'J'
            bytes[offset + 4] === 0x46 && // 'F'
            bytes[offset + 5] === 0x49 && // 'I'
            bytes[offset + 6] === 0x46 && // 'F'
            bytes[offset + 7] === 0x00
        ) {
            bytes[offset + 10] = 1; // density units: 1 = dots per inch
            bytes[offset + 11] = (dpiInt >> 8) & 0xFF;
            bytes[offset + 12] = dpiInt & 0xFF;
            bytes[offset + 13] = (dpiInt >> 8) & 0xFF;
            bytes[offset + 14] = dpiInt & 0xFF;
            return new Blob([bytes], { type: 'image/jpeg' });
        }

        offset += 1 + segLen;
    }

    // No JFIF APP0 segment found — insert one immediately after SOI (FF D8)
    const jfifSegment = new Uint8Array([
        0xFF, 0xE0,             // APP0 marker
        0x00, 0x10,             // Segment length = 16
        0x4A, 0x46, 0x49, 0x46, 0x00, // "JFIF\0"
        0x01, 0x01,             // JFIF version 1.1
        0x01,                   // Units: 1 = dots per inch
        (dpiInt >> 8) & 0xFF, dpiInt & 0xFF, // Xdensity
        (dpiInt >> 8) & 0xFF, dpiInt & 0xFF, // Ydensity
        0x00, 0x00              // No thumbnail
    ]);

    const out = new Uint8Array(bytes.length + jfifSegment.length);
    out.set(bytes.subarray(0, 2), 0);
    out.set(jfifSegment, 2);
    out.set(bytes.subarray(2), 2 + jfifSegment.length);

    return new Blob([out], { type: 'image/jpeg' });
}
