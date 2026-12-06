// 4.6: finds the face in a wrestler picture so every render on a card can be sized the same way —
// by face size and face position — no matter how the picture was cropped (waist-up, arms out, full body, lots of
// empty space). Uses a small face-detection model that runs inside the bot (no outside service).
// Each picture is checked once; the result is remembered in render_faces (and in memory).
// If the model can't load or finds no face (masks!), a shape-based guess is used instead.
const path = require('path');
const { createCanvas } = require('@napi-rs/canvas');

let detector = null; // Promise<{tf, faceapi}|null>
function loadDetector() {
    if (detector) return detector;
    detector = (async () => {
        try {
            const tf = require('@tensorflow/tfjs');
            require('@tensorflow/tfjs-backend-wasm');
            const faceapi = require('@vladmandic/face-api/dist/face-api.node-wasm.js');
            await tf.setBackend('wasm');
            await tf.ready();
            const dir = path.join(path.dirname(require.resolve('@vladmandic/face-api/package.json')), 'model');
            await faceapi.nets.ssdMobilenetv1.loadFromDisk(dir);
            return { tf, faceapi };
        } catch (e) {
            console.warn('[faces] face finder unavailable, using shape guesses:', e.message);
            return null;
        }
    })();
    return detector;
}

const TRIM_VERSION = 'v3'; // v3 (4.8.1): better head guess when no face is found
const mem = new Map(); // key -> face|null
let chain = Promise.resolve(); // one detection at a time

let db = null;
function dbq() {
    if (db === undefined) return null;
    if (!db) { try { db = require('../db/pool'); } catch { db = undefined; return null; } }
    return db;
}

/** Biggest confident face, as fractions of the canvas. */
async function detect(canvas) {
    const d = await loadDetector();
    if (!d) return null;
    const s = Math.min(1, 640 / Math.max(canvas.width, canvas.height));
    const W = Math.max(1, Math.round(canvas.width * s)), H = Math.max(1, Math.round(canvas.height * s));
    const c = createCanvas(W, H), x = c.getContext('2d');
    x.fillStyle = '#808080'; x.fillRect(0, 0, W, H); // see-through parts → neutral grey
    x.drawImage(canvas, 0, 0, W, H);
    const px = x.getImageData(0, 0, W, H).data;
    const rgb = new Int32Array(W * H * 3);
    for (let i = 0, j = 0; i < px.length; i += 4, j += 3) { rgb[j] = px[i]; rgb[j + 1] = px[i + 1]; rgb[j + 2] = px[i + 2]; }
    const t = d.tf.tensor3d(rgb, [H, W, 3], 'int32');
    try {
        const found = await d.faceapi.detectAllFaces(t, new d.faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 }));
        if (!found.length) return null;
        // the main face: biggest box, nudged toward the top of the picture (not a face printed on gear)
        const best = found.map((f) => ({ f, k: f.box.width * f.box.height * f.score * (1.2 - f.box.y / H * 0.6) })).sort((a, b) => b.k - a.k)[0].f.box;
        return { x: best.x / W, y: best.y / H, w: best.width / W, h: best.height / H };
    } finally { t.dispose(); }
}

/** Shape guess for cut-outs when no face is found: the head is the top of the figure. */
function guess(canvas) {
    const W = canvas.width, H = canvas.height;
    const p = canvas.getContext('2d').getImageData(0, 0, W, H).data;
    const span = (y) => { let a = -1, b = -1; for (let x = 0; x < W; x++) if (p[(y * W + x) * 4 + 3] > 40) { if (a < 0) a = x; b = x; } return a < 0 ? null : [a, b]; };
    // the head is the first row that's wide enough to be a head (skips a raised bat, a belt held overhead, a hand…)
    let top = 0;
    while (top < H) { const sp = span(top); if (sp && sp[1] - sp[0] >= W * 0.16) break; top++; }
    if (top >= H) { top = 0; while (top < H && !span(top)) top++; }
    if (top >= H) return null;
    const row = Math.min(H - 1, Math.round(top + H * 0.1));
    const sp = span(row) || [0, W - 1];
    const hw = Math.min(sp[1] - sp[0], W * 0.6);
    const fh = hw * 0.95, fw = hw * 0.72, cx = (sp[0] + sp[1]) / 2;
    return { x: (cx - fw / 2) / W, y: (top + fh * 0.2) / H, w: fw / W, h: fh / H, guess: true };
}

/**
 * Where the face is in this (already trimmed) picture: {x,y,w,h} as fractions. `key` (the picture URL) is used to
 * remember it. Never throws.
 */
async function faceOf(url, canvas, { cutout = true } = {}) {
    // the face is stored relative to the trimmed picture, so a change in how pictures are trimmed/cut out
    // (TRIM_VERSION) means checking again
    const key = url ? `${TRIM_VERSION}:${url}` : null;
    const remembered = key && mem.has(key) ? mem.get(key) : undefined;
    let face = remembered;
    if (face === undefined && key) {
        const q = dbq();
        if (q) {
            try {
                const r = await q.query('SELECT face FROM render_faces WHERE url = $1', [key]);
                if (r.rows.length) face = r.rows[0].face;
            } catch { /* table missing in old databases — just detect */ }
        }
    }
    if (face === undefined) {
        const job = chain.then(() => detect(canvas).catch(() => null));
        chain = job.catch(() => null);
        face = await job;
        if (key) {
            const q = dbq();
            if (q) await q.query('INSERT INTO render_faces (url, face) VALUES ($1,$2) ON CONFLICT (url) DO UPDATE SET face = EXCLUDED.face, checked_at = NOW()', [key, face ? JSON.stringify(face) : null]).catch(() => {});
        }
    }
    if (key) { mem.set(key, face); if (mem.size > 800) mem.delete(mem.keys().next().value); }
    if (face) return face;
    return cutout ? guess(canvas) : null;
}

/** Forget a picture (e.g. after it was replaced). */
async function forget(url) {
    for (const k of [...mem.keys()]) if (k.endsWith(`:${url}`)) mem.delete(k);
    const q = dbq();
    if (q) await q.query(`DELETE FROM render_faces WHERE url = $1 OR url LIKE '%:' || $1`, [url]).catch(() => {});
}

module.exports = { faceOf, forget, loadDetector, _guess: guess };
