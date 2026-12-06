// Rebuilds the logo files in assets/brand (4.6). Only needed to remake them: the finished PNGs are committed.
// Usage: RAW_LOGO=path/to/raw.png SMACKDOWN_LOGO=path/to/smackdown.webp node tools/brand.js
// Builds the FNLW show logos: removes the WWE "W", clears backgrounds, recolours the FNLW logo per show,
// and stacks the recoloured FNLW badge above each show logo.
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const fs = require('fs');
const OUT = require('path').join(__dirname, '..', 'assets', 'brand');
const cv = (w, h) => { const c = createCanvas(w, h); return [c, c.getContext('2d')]; };
const save = (c, name) => fs.writeFileSync(`${OUT}/${name}`, c.toBuffer('image/png'));

function hsv(r, g, b) {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, mx ? d / mx : 0, mx / 255];
}
/** Turns near-white pixels connected to the edge see-through (flood fill), so white inside the logo stays. */
function clearEdgeWhite(ctx, w, h, tol = 40) {
    const d = ctx.getImageData(0, 0, w, h), p = d.data;
    const white = (i) => p[i + 3] > 0 && Math.min(p[i], p[i + 1], p[i + 2]) > 255 - tol && Math.max(p[i], p[i + 1], p[i + 2]) - Math.min(p[i], p[i + 1], p[i + 2]) < 30;
    const seen = new Uint8Array(w * h), stack = [];
    for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
    for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
    while (stack.length) {
        const k = stack.pop();
        if (seen[k]) continue;
        seen[k] = 1;
        if (!white(k * 4)) continue;
        p[k * 4 + 3] = 0;
        const x = k % w, y = (k / w) | 0;
        if (x > 0) stack.push(k - 1); if (x < w - 1) stack.push(k + 1); if (y > 0) stack.push(k - w); if (y < h - 1) stack.push(k + w);
    }
    // soften the light halo left around the edge
    for (let k = 0; k < w * h; k++) {
        if (p[k * 4 + 3] === 0) continue;
        const i = k * 4, mn = Math.min(p[i], p[i + 1], p[i + 2]);
        const x = k % w, y = (k / w) | 0;
        const nearClear = [k - 1, k + 1, k - w, k + w].some((n) => n >= 0 && n < w * h && p[n * 4 + 3] === 0 && Math.abs((n % w) - x) <= 1 && Math.abs(((n / w) | 0) - y) <= 1);
        if (nearClear && mn > 190) p[i + 3] = Math.round(255 * (255 - mn) / 65);
    }
    ctx.putImageData(d, 0, 0);
}
/** Crops away fully see-through borders. */
function trim(c) {
    const ctx = c.getContext('2d'), { width: w, height: h } = c, p = ctx.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (p[(y * w + x) * 4 + 3] > 12) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const [o, octx] = cv(x1 - x0 + 1, y1 - y0 + 1); octx.drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
    return o;
}
/** First row (from the top) where `test` matches at least `share` of the row. */
function firstRow(ctx, w, h, test, share) {
    const p = ctx.getImageData(0, 0, w, h).data;
    for (let y = 0; y < h; y++) {
        let n = 0;
        for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (test(p[i], p[i + 1], p[i + 2], p[i + 3])) n++; }
        if (n >= w * share) return y;
    }
    return 0;
}

(async () => {
    // ---- SmackDown: drop the W (everything above the black plate), clear the white background
    {
        const img = await loadImage(process.env.RAW_LOGO || 'raw-source.png');
        const [c, ctx] = cv(img.width, img.height); ctx.drawImage(img, 0, 0);
        const top = firstRow(ctx, c.width, c.height, (r, g, b, a) => a > 200 && Math.max(r, g, b) < 60, 0.35);
        const [s, sctx] = cv(c.width, c.height - top + 6); sctx.drawImage(c, 0, -(top - 6));
        clearEdgeWhite(sctx, s.width, s.height, 120);
        save(trim(s), 'smackdown.png');
        console.log('smackdown plate starts at', top);
    }
    // ---- RAW: drop the W (everything above the top red bar); the logo itself is a full rectangle
    {
        const img = await loadImage(process.env.SMACKDOWN_LOGO || 'smackdown-source.webp');
        const [c, ctx] = cv(img.width, img.height); ctx.drawImage(img, 0, 0);
        const top = firstRow(ctx, c.width, c.height, (r, g, b) => r > 170 && g < 60 && b < 60, 0.5);
        const [s, sctx] = cv(c.width, c.height - top); sctx.drawImage(c, 0, -top);
        save(s, 'raw.png');
        console.log('raw bar starts at', top);
    }
    // ---- FNLW recoloured per show: purple letters + gold outline → show colours
    const logo = await loadImage(`${OUT}/fnlw-logo.png`);
    const variants = {
        // RAW: light grey letters like the RAW lettering, red outline
        raw: { letters: [[245, 245, 246], [205, 206, 210]], outline: [[238, 30, 40], [190, 0, 15]] },
        // SmackDown: blue letters like "DOWN", silver outline like "SMACK"
        smackdown: { letters: [[70, 140, 230], [30, 70, 170]], outline: [[235, 238, 242], [165, 172, 182]], border: 9, borderColor: '#dfe4ea', overlap: 0.06 }
    };
    for (const [name, v] of Object.entries(variants)) {
        const [c, ctx] = cv(logo.width, logo.height); ctx.drawImage(logo, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, c.height), p = d.data;
        for (let k = 0; k < c.width * c.height; k++) {
            const i = k * 4; if (!p[i + 3]) continue;
            const [hh, ss, vv] = hsv(p[i], p[i + 1], p[i + 2]);
            const y = (k / c.width) | 0, t = y / c.height; // top → bottom gradient
            let pair = null;
            if (ss > 0.25 && hh >= 230 && hh <= 320) pair = v.letters;
            else if (ss > 0.3 && hh >= 25 && hh <= 70) pair = v.outline;
            if (!pair) continue;
            const shade = Math.min(1.15, vv / (pair === v.letters ? 0.55 : 0.85));
            for (let ch = 0; ch < 3; ch++) p[i + ch] = Math.max(0, Math.min(255, Math.round((pair[0][ch] * (1 - t) + pair[1][ch] * t) * shade)));
        }
        ctx.putImageData(d, 0, 0);
        let badge = c;
        if (v.border) { // an even border all the way round (the recoloured outline alone looked thin on top)
            const r = v.border, [b, bctx] = cv(c.width + r * 2, c.height + r * 2);
            const [t, tctx] = cv(c.width, c.height);
            tctx.drawImage(c, 0, 0); tctx.globalCompositeOperation = 'source-in'; tctx.fillStyle = v.borderColor; tctx.fillRect(0, 0, c.width, c.height);
            for (let a = 0; a < 360; a += 10) bctx.drawImage(t, r + Math.cos(a * Math.PI / 180) * r, r + Math.sin(a * Math.PI / 180) * r);
            bctx.drawImage(c, r, r);
            badge = b;
        }
        save(badge, `fnlw-${name}.png`);
        // lockup: FNLW badge above the show logo, overlapping it a little (where the W was)
        const show = await loadImage(`${OUT}/${name}.png`);
        const W = 1600, sw = W, sh = Math.round(show.height * sw / show.width);
        const bw = Math.round(W * 0.42), bh = Math.round(badge.height * bw / badge.width);
        const overlap = Math.round(bh * (v.overlap ?? 0.18));
        const [L, lctx] = cv(W, bh + sh - overlap);
        lctx.drawImage(show, 0, bh - overlap, sw, sh);
        lctx.shadowColor = 'rgba(0,0,0,0.55)'; lctx.shadowBlur = 18;
        lctx.drawImage(badge, (W - bw) / 2, 0, bw, bh);
        save(L, `${name}-lockup.png`);
    }
    console.log(fs.readdirSync(OUT));
})();

// ---- LuchaDerpy: no show logo yet, so draw a wordmark in the FNLW purple and gold, with the FNLW logo on top
(async () => {
    await new Promise((r) => setTimeout(r, 1500)); // after the main build above
    const { GlobalFonts } = require('@napi-rs/canvas');
    GlobalFonts.registerFromPath(require('path').join(__dirname, '..', 'assets', 'fonts', 'Anton-Regular.ttf'), 'Anton');
    const Wd = 1600, Hd = 330;
    const [c, x] = cv(Wd, Hd);
    const plate = () => { x.beginPath(); x.moveTo(80, 20); x.lineTo(Wd - 14, 20); x.lineTo(Wd - 80, Hd - 14); x.lineTo(14, Hd - 14); x.closePath(); };
    plate(); x.fillStyle = '#e7b416'; x.fill();
    x.save(); x.translate(Wd / 2, Hd / 2); x.scale(0.982, 0.9); x.translate(-Wd / 2, -Hd / 2); plate(); x.fillStyle = '#0e0b12'; x.fill(); x.restore();
    // one line: LUCHA (gold) + DERPY (purple), slanted, stretched to fill the plate
    x.font = '230px Anton'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    const w1 = x.measureText('LUCHA').width, w2 = x.measureText('DERPY').width, gap = 24;
    const total = w1 + gap + w2, sx = Math.min(1.45, 1300 / total);
    x.save(); x.translate(Wd / 2, Hd / 2 + 6); x.transform(1, 0, -0.2, 1, 0, 0); x.scale(sx, 1);
    const part = (t, left, top, bot) => {
        const g = x.createLinearGradient(0, -110, 0, 110); g.addColorStop(0, top); g.addColorStop(1, bot);
        x.textAlign = 'left';
        x.lineWidth = 16; x.strokeStyle = '#e7b416'; x.strokeText(t, left, 0);
        x.lineWidth = 7; x.strokeStyle = '#0e0b12'; x.strokeText(t, left, 0);
        x.fillStyle = g; x.fillText(t, left, 0);
    };
    part('LUCHA', -total / 2, '#fff4c2', '#e2a812');
    part('DERPY', -total / 2 + w1 + gap, '#b06cff', '#5a1a9e');
    x.restore();
    save(c, 'luchaderpy.png');
    const badge = await loadImage(`${OUT}/fnlw-logo.png`), show = c;
    const W = 1600, bw = Math.round(W * 0.42), bh = Math.round(badge.height * bw / badge.width), overlap = Math.round(bh * 0.1);
    const [L, lctx] = cv(W, bh + Hd - overlap);
    lctx.drawImage(show, 0, bh - overlap);
    lctx.shadowColor = 'rgba(0,0,0,0.55)'; lctx.shadowBlur = 18;
    lctx.drawImage(badge, (W - bw) / 2, 0, bw, bh);
    save(L, 'luchaderpy-lockup.png');
    console.log('luchaderpy done');
})();
