export function resample(input, from, to) {
    if (from === to)
        return input;
    const ratio = from / to;
    const outLen = Math.floor(input.length / ratio);
    const out = new Float32Array(outLen);
    const half = Math.max(0.5, ratio / 2);
    for (let i = 0; i < outLen; i++) {
        const c = i * ratio;
        const a = Math.max(0, Math.floor(c - half));
        const b = Math.min(input.length - 1, Math.ceil(c + half));
        let sum = 0;
        for (let k = a; k <= b; k++)
            sum += input[k];
        out[i] = sum / (b - a + 1);
    }
    return out;
}
export function toBase64(buf) {
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000)
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
}
