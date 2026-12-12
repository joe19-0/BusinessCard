/**
 * Lightweight, zero-dependency QR Code SVG generator (ISO/IEC 18004, Byte mode, ECC Level M, Versions 1-10).
 */
(function (global) {
    "use strict";

    const EXP = new Uint8Array(512);
    const LOG = new Uint8Array(256);
    {
        let val = 1;
        for (let i = 0; i < 255; i++) {
            EXP[i] = val;
            LOG[val] = i;
            val <<= 1;
            if (val & 0x100) val ^= 0x11d;
        }
        for (let i = 255; i < 512; i++) {
            EXP[i] = EXP[i - 255];
        }
    }

    function gfMul(a, b) {
        if (a === 0 || b === 0) return 0;
        return EXP[LOG[a] + LOG[b]];
    }

    function rsGenerator(degree) {
        let poly = [1];
        for (let i = 0; i < degree; i++) {
            const next = new Array(poly.length + 1).fill(0);
            const factor = EXP[i];
            for (let j = 0; j < poly.length; j++) {
                next[j] ^= poly[j];
                next[j + 1] ^= gfMul(poly[j], factor);
            }
            poly = next;
        }
        return poly;
    }

    function rsRemainder(data, ecLen) {
        const gen = rsGenerator(ecLen);
        const res = new Uint8Array(ecLen);
        for (let i = 0; i < data.length; i++) {
            const factor = data[i] ^ res[0];
            for (let j = 0; j < ecLen - 1; j++) {
                res[j] = res[j + 1] ^ gfMul(gen[j + 1], factor);
            }
            res[ecLen - 1] = gfMul(gen[ecLen], factor);
        }
        return res;
    }

    // [version, totalDataBytes, ecBytesPerBlock, g1Blocks, g1DataBytes, g2Blocks, g2DataBytes]
    const VERSION_SPEC_M = [
        null,
        [1, 16, 10, 1, 16, 0, 0],
        [2, 28, 16, 1, 28, 0, 0],
        [3, 44, 26, 1, 44, 0, 0],
        [4, 64, 18, 2, 32, 0, 0],
        [5, 86, 24, 2, 43, 0, 0],
        [6, 108, 16, 4, 27, 0, 0],
        [7, 124, 18, 4, 31, 0, 0],
        [8, 154, 22, 2, 38, 2, 39],
        [9, 182, 22, 3, 36, 2, 37],
        [10, 216, 26, 4, 43, 1, 44],
    ];

    const ALIGNMENT_POS = [
        null,
        [],
        [6, 18],
        [6, 22],
        [6, 26],
        [6, 30],
        [6, 34],
        [6, 22, 38],
        [6, 24, 42],
        [6, 26, 46],
        [6, 28, 50],
    ];

    function utf8Bytes(str) {
        if (typeof TextEncoder !== "undefined") {
            return new TextEncoder().encode(str);
        }
        const encoded = unescape(encodeURIComponent(str));
        const bytes = new Uint8Array(encoded.length);
        for (let i = 0; i < encoded.length; i++) {
            bytes[i] = encoded.charCodeAt(i);
        }
        return bytes;
    }

    function pickVersion(byteLen) {
        for (let v = 1; v < VERSION_SPEC_M.length; v++) {
            const totalDataBits = VERSION_SPEC_M[v][1] * 8;
            const countBits = v >= 10 ? 16 : 8;
            const requiredBits = 4 + countBits + byteLen * 8;
            if (requiredBits <= totalDataBits) return VERSION_SPEC_M[v];
        }
        throw new Error("QR payload exceeds supported length (Version 10-M).");
    }

    function buildCodewords(bytes, spec) {
        const [version, totalDataBytes, ecLen, g1Count, g1Len, g2Count, g2Len] = spec;
        const bits = [];
        const pushBits = (val, len) => {
            for (let i = len - 1; i >= 0; i--) {
                bits.push((val >> i) & 1);
            }
        };

        // Byte mode (0100) + length + payload
        pushBits(0b0100, 4);
        pushBits(bytes.length, version >= 10 ? 16 : 8);
        for (let i = 0; i < bytes.length; i++) {
            pushBits(bytes[i], 8);
        }

        const totalDataBits = totalDataBytes * 8;
        const terminatorLen = Math.min(4, totalDataBits - bits.length);
        pushBits(0, terminatorLen);

        while (bits.length % 8 !== 0) bits.push(0);

        const dataBytes = new Uint8Array(totalDataBytes);
        let idx = 0;
        for (let i = 0; i < bits.length; i += 8) {
            let b = 0;
            for (let k = 0; k < 8; k++) b = (b << 1) | bits[i + k];
            dataBytes[idx++] = b;
        }
        const pad = [0xec, 0x11];
        for (let p = 0; idx < totalDataBytes; p++) {
            dataBytes[idx++] = pad[p & 1];
        }

        // Split into RS blocks
        const dataBlocks = [];
        const ecBlocks = [];
        let offset = 0;
        for (let i = 0; i < g1Count; i++) {
            const block = dataBytes.subarray(offset, offset + g1Len);
            dataBlocks.push(block);
            ecBlocks.push(rsRemainder(block, ecLen));
            offset += g1Len;
        }
        for (let i = 0; i < g2Count; i++) {
            const block = dataBytes.subarray(offset, offset + g2Len);
            dataBlocks.push(block);
            ecBlocks.push(rsRemainder(block, ecLen));
            offset += g2Len;
        }

        const out = [];
        const maxDataLen = Math.max(g1Len, g2Len);
        for (let i = 0; i < maxDataLen; i++) {
            for (const block of dataBlocks) {
                if (i < block.length) out.push(block[i]);
            }
        }
        for (let i = 0; i < ecLen; i++) {
            for (const block of ecBlocks) {
                out.push(block[i]);
            }
        }
        return out;
    }

    function createEmptyMatrix(size) {
        const modules = Array.from({ length: size }, () => new Uint8Array(size));
        const isFunc = Array.from({ length: size }, () => new Uint8Array(size));
        return { size, modules, isFunc };
    }

    function setFunc(grid, r, c, dark) {
        grid.modules[r][c] = dark ? 1 : 0;
        grid.isFunc[r][c] = 1;
    }

    function placeFinder(grid, top, left) {
        const size = grid.size;
        for (let dr = -1; dr <= 7; dr++) {
            for (let dc = -1; dc <= 7; dc++) {
                const r = top + dr;
                const c = left + dc;
                if (r < 0 || r >= size || c < 0 || c >= size) continue;
                const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
                const dark = dist !== 2 && dist !== 4;
                setFunc(grid, r, c, dark);
            }
        }
    }

    function placeAlignment(grid, cr, cc) {
        for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
                const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
                setFunc(grid, cr + dr, cc + dc, dark);
            }
        }
    }

    function placeFunctionPatterns(grid, version) {
        const size = grid.size;
        placeFinder(grid, 0, 0);
        placeFinder(grid, 0, size - 7);
        placeFinder(grid, size - 7, 0);

        // Timing patterns
        for (let i = 8; i < size - 8; i++) {
            const dark = i % 2 === 0;
            setFunc(grid, 6, i, dark);
            setFunc(grid, i, 6, dark);
        }

        // Alignment patterns
        const pos = ALIGNMENT_POS[version];
        for (const r of pos) {
            for (const c of pos) {
                const inTopLeft = r <= 8 && c <= 8;
                const inTopRight = r <= 8 && c >= size - 8;
                const inBottomLeft = r >= size - 8 && c <= 8;
                if (!inTopLeft && !inTopRight && !inBottomLeft) {
                    placeAlignment(grid, r, c);
                }
            }
        }

        // Dark module
        setFunc(grid, size - 8, 8, true);

        // Reserve format info slots
        for (let i = 0; i < 9; i++) {
            if (i !== 6) {
                setFunc(grid, 8, i, false);
                setFunc(grid, i, 8, false);
            }
        }
        for (let i = 0; i < 8; i++) {
            setFunc(grid, 8, size - 1 - i, false);
            if (i < 7) setFunc(grid, size - 1 - i, 8, false);
        }

        // Version info (Versions 7+)
        if (version >= 7) {
            let rem = version;
            for (let i = 0; i < 12; i++) {
                rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
            }
            const vBits = (version << 12) | rem;
            for (let i = 0; i < 18; i++) {
                const bit = ((vBits >> i) & 1) === 1;
                const a = size - 11 + (i % 3);
                const b = Math.floor(i / 3);
                setFunc(grid, a, b, bit);
                setFunc(grid, b, a, bit);
            }
        }
    }

    function placeDataBits(grid, codewords) {
        const size = grid.size;
        let bitIdx = 0;
        const totalBits = codewords.length * 8;
        let dir = -1;

        for (let right = size - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5;
            for (let step = 0; step < size; step++) {
                const r = dir === -1 ? size - 1 - step : step;
                for (let dx = 0; dx < 2; dx++) {
                    const c = right - dx;
                    if (grid.isFunc[r][c]) continue;
                    let dark = 0;
                    if (bitIdx < totalBits) {
                        dark = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
                        bitIdx++;
                    }
                    grid.modules[r][c] = dark;
                }
            }
            dir = -dir;
        }
    }

    function maskMatches(pattern, r, c) {
        switch (pattern) {
            case 0: return (r + c) % 2 === 0;
            case 1: return r % 2 === 0;
            case 2: return c % 3 === 0;
            case 3: return (r + c) % 3 === 0;
            case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
            case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
            case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
            case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
            default: return false;
        }
    }

    function applyFormatInfo(grid, maskPattern) {
        // ECC Level M = 00
        const data = maskPattern & 0x7;
        let rem = data;
        for (let i = 0; i < 10; i++) {
            rem = (rem << 1) ^ ((rem >> 9) * 0x537);
        }
        const bits = ((data << 10) | rem) ^ 0x5412;
        const size = grid.size;

        for (let i = 0; i < 15; i++) {
            const dark = ((bits >> i) & 1) === 1 ? 1 : 0;

            if (i < 6) grid.modules[i][8] = dark;
            else if (i < 8) grid.modules[i + 1][8] = dark;
            else grid.modules[size - 15 + i][8] = dark;

            if (i < 8) grid.modules[8][size - 1 - i] = dark;
            else if (i < 9) grid.modules[8][7] = dark;
            else grid.modules[8][14 - i] = dark;
        }
    }

    function applyMask(grid, pattern) {
        const size = grid.size;
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                if (!grid.isFunc[r][c] && maskMatches(pattern, r, c)) {
                    grid.modules[r][c] ^= 1;
                }
            }
        }
    }

    function penaltyScore(grid) {
        const size = grid.size;
        const m = grid.modules;
        let score = 0;

        // Rule 1: 5+ consecutive same-color modules in row/col
        for (let r = 0; r < size; r++) {
            let runColor = m[r][0];
            let runLen = 1;
            for (let c = 1; c < size; c++) {
                if (m[r][c] === runColor) {
                    runLen++;
                } else {
                    if (runLen >= 5) score += 3 + (runLen - 5);
                    runColor = m[r][c];
                    runLen = 1;
                }
            }
            if (runLen >= 5) score += 3 + (runLen - 5);
        }
        for (let c = 0; c < size; c++) {
            let runColor = m[0][c];
            let runLen = 1;
            for (let r = 1; r < size; r++) {
                if (m[r][c] === runColor) {
                    runLen++;
                } else {
                    if (runLen >= 5) score += 3 + (runLen - 5);
                    runColor = m[r][c];
                    runLen = 1;
                }
            }
            if (runLen >= 5) score += 3 + (runLen - 5);
        }

        // Rule 2: 2x2 blocks
        for (let r = 0; r < size - 1; r++) {
            for (let c = 0; c < size - 1; c++) {
                const v = m[r][c];
                if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) {
                    score += 3;
                }
            }
        }

        // Rule 3: 1:1:3:1:1 finder-like pattern with 4 light modules on either side
        const checkLine = (getBit) => {
            for (let i = 0; i <= size - 11; i++) {
                const a = getBit(i), b = getBit(i + 1), c = getBit(i + 2), d = getBit(i + 3),
                    e = getBit(i + 4), f = getBit(i + 5), g = getBit(i + 6), h = getBit(i + 7),
                    j = getBit(i + 8), k = getBit(i + 9), l = getBit(i + 10);
                if (a && !b && c && d && e && !f && g && !h && !j && !k && !l) score += 40;
                if (!a && !b && !c && !d && e && !f && g && h && j && !k && l) score += 40;
            }
        };
        for (let r = 0; r < size; r++) checkLine((c) => m[r][c]);
        for (let c = 0; c < size; c++) checkLine((r) => m[r][c]);

        // Rule 4: Balance of dark modules
        let darkCount = 0;
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) darkCount += m[r][c];
        }
        const percent = (darkCount * 100) / (size * size);
        const prev5 = Math.floor(percent / 5) * 5;
        const next5 = prev5 + 5;
        score += Math.min(Math.abs(prev5 - 50), Math.abs(next5 - 50)) * 2;

        return score;
    }

    function encodeMatrix(text) {
        const bytes = utf8Bytes(String(text));
        const spec = pickVersion(bytes.length);
        const version = spec[0];
        const size = version * 4 + 17;
        const codewords = buildCodewords(bytes, spec);

        const base = createEmptyMatrix(size);
        placeFunctionPatterns(base, version);
        placeDataBits(base, codewords);

        let bestMask = 0;
        let bestScore = Infinity;
        for (let mask = 0; mask < 8; mask++) {
            applyMask(base, mask);
            applyFormatInfo(base, mask);
            const s = penaltyScore(base);
            if (s < bestScore) {
                bestScore = s;
                bestMask = mask;
            }
            applyMask(base, mask);
        }

        applyMask(base, bestMask);
        applyFormatInfo(base, bestMask);
        return base.modules;
    }

    function createQrSvgDataUri(text, quietZone) {
        const margin = typeof quietZone === "number" ? quietZone : 2;
        const modules = encodeMatrix(text);
        const size = modules.length;
        const total = size + margin * 2;
        const paths = [];

        for (let r = 0; r < size; r++) {
            let runStart = -1;
            for (let c = 0; c <= size; c++) {
                const dark = c < size && modules[r][c] === 1;
                if (dark && runStart === -1) {
                    runStart = c;
                } else if (!dark && runStart !== -1) {
                    paths.push(`M${runStart + margin},${r + margin}h${c - runStart}v1h-${c - runStart}z`);
                    runStart = -1;
                }
            }
        }

        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#ffffff"/><path fill="#111111" d="${paths.join("")}"/></svg>`;
        return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    }

    global.BusinessCardQR = {
        encodeMatrix,
        createQrSvgDataUri,
    };
})(window);
