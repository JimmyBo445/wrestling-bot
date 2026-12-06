// 4.8: wrestler & player "trading cards" (Topps-Chrome style). Front: the render breaking out of a chrome frame over a
// refractor background in the division's colours, the name plate, the division and a set number. Back: the stats.
// Sent as two pictures (front + back).
const path = require('path');
const fs = require('fs');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { loadArt } = require('./common');
const { faceOf } = require('./faceFrame');
const tv = require('./tvCard'); // registers Anton / Oswald, and has prepare() + drawWrestler()

const W = 1080, H = 1512, R = 40, IN = 30; // card size (5:7), corner radius, chrome border width
const HEAVY = (s) => `${s}px Anton, Impact, "DejaVu Sans", sans-serif`;
const COND = (s, w = 700) => `${w} ${s}px Oswald, Anton, "DejaVu Sans", sans-serif`;
const BRAND = path.join(__dirname, '..', '..', 'assets', 'brand');

// division colours: deep (background), main, hot (highlights), accent
const DIV = {
    mens: { label: "MEN'S", deep: '#1c0602', main: '#d9481a', hot: '#ff9a4d', accent: '#ffd36b' },
    womens: { label: "WOMEN'S", deep: '#1a0216', main: '#d62e8f', hot: '#ff7ad1', accent: '#ffe066' },
    custom: { label: 'CUSTOM', deep: '#021714', main: '#17a88c', hot: '#5ff2d2', accent: '#c8ff6b' },
    custom_womens: { label: "CUSTOM WOMEN'S", deep: '#12002a', main: '#ff2fb3', hot: '#3ff4ff', accent: '#ffd23f' },
    luchaderpy: { label: 'LUCHADERPY', deep: '#0d0219', main: '#8a2be2', hot: '#c98bff', accent: '#e7b416' }
};
const themeOf = (d) => DIV[d] || DIV.mens;

const imgCache = new Map();
const asset = (name) => {
    if (!imgCache.has(name)) imgCache.set(name, fs.existsSync(path.join(BRAND, name)) ? loadImage(path.join(BRAND, name)).catch(() => null) : Promise.resolve(null));
    return imgCache.get(name);
};
function rng(seed) { let s = seed >>> 0 || 7; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const seedOf = (str) => [...String(str || 'x')].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 17);

function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function shrink(ctx, text, maxW, size, fn, min = 12) {
    let s = size; ctx.font = fn(s);
    while (ctx.measureText(text).width > maxW && s > min) { s -= 1; ctx.font = fn(s); }
    return s;
}
function star(ctx, cx, cy, r, rot = -Math.PI / 2, inner = 0.45) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
        const a = rot + (i * Math.PI) / 5, rr = i % 2 ? r * inner : r;
        ctx[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    ctx.closePath();
}

/** The chrome frame: silver metal with a rainbow refractor sheen. */
function chrome(ctx, th, rand) {
    ctx.save();
    rrect(ctx, 0, 0, W, H, R); ctx.clip();
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#f5f7fa'); g.addColorStop(0.18, '#8b939d'); g.addColorStop(0.35, '#eef1f5'); g.addColorStop(0.5, '#6b737d');
    g.addColorStop(0.65, '#f2f4f7'); g.addColorStop(0.82, '#7d8690'); g.addColorStop(1, '#e6e9ee');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // refractor rainbow bands
    ctx.globalCompositeOperation = 'overlay';
    const rb = ctx.createLinearGradient(0, H, W, 0);
    ['#ff3b6b', '#ffb03b', '#f6ff5c', '#3bffa6', '#3bb9ff', '#a23bff', '#ff3bd2'].forEach((c, i, a) => rb.addColorStop(i / (a.length - 1), c));
    ctx.globalAlpha = 0.55; ctx.fillStyle = rb; ctx.fillRect(0, 0, W, H);
    // a tint of the division colour, and sparkle
    ctx.globalAlpha = 0.35; ctx.fillStyle = th.main; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 1;
    for (let i = 0; i < 140; i++) {
        const x = rand() * W, y = rand() * H, s = 1 + rand() * 2.5;
        ctx.fillStyle = `rgba(255,255,255,${0.15 + rand() * 0.5})`; ctx.fillRect(x, y, s, s);
    }
    ctx.restore();
}

/** The refractor background inside the frame: glow, rings, prism mosaic, light streaks, star confetti, chrome stars. */
function refractor(ctx, th, rand, x, y, w, h) {
    ctx.save();
    rrect(ctx, x, y, w, h, 22); ctx.clip();
    const g = ctx.createRadialGradient(x + w * 0.5, y + h * 0.38, 40, x + w * 0.5, y + h * 0.45, h * 0.8);
    g.addColorStop(0, th.hot); g.addColorStop(0.35, th.main); g.addColorStop(1, th.deep);
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    // concentric rings
    ctx.globalCompositeOperation = 'multiply';
    for (let r = 40; r < h; r += 34) {
        ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.arc(x + w * 0.5, y + h * 0.42, r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'lighter';
    // prism mosaic (refractor squares) in the corners
    const sq = 38;
    for (let gy = y; gy < y + h; gy += sq) for (let gx = x; gx < x + w; gx += sq) {
        const dx = (gx - (x + w / 2)) / (w / 2), dy = (gy - (y + h * 0.42)) / (h / 2);
        const edge = Math.min(1, Math.max(0, Math.hypot(dx, dy) - 0.55));
        if (edge <= 0 || rand() > 0.75) continue;
        const hue = (gx * 0.4 + gy * 0.25 + rand() * 60) % 360;
        ctx.fillStyle = `hsla(${hue},90%,65%,${0.08 + edge * 0.28 * rand()})`;
        ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + sq, gy); ctx.lineTo(gx, gy + sq); ctx.closePath(); ctx.fill();
    }
    // light streaks sweeping across
    for (let i = 0; i < 9; i++) {
        const hue = [330, 20, 200, 280, 50][i % 5];
        ctx.strokeStyle = `hsla(${hue},100%,70%,${0.18 + rand() * 0.22})`; ctx.lineWidth = 3 + rand() * 9;
        ctx.beginPath();
        const sx = x + w * (0.55 + rand() * 0.5), sy = y - 20;
        ctx.moveTo(sx, sy);
        ctx.bezierCurveTo(sx - w * 0.5, y + h * 0.3, sx + w * 0.3, y + h * 0.6, x + w * (0.2 + rand() * 0.8), y + h + 20);
        ctx.stroke();
    }
    // star confetti
    for (let i = 0; i < 70; i++) {
        const cx = x + rand() * w, cy = y + rand() * h, r = 6 + rand() * 14;
        ctx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${0.25 + rand() * 0.4})` : th.accent;
        ctx.globalAlpha = 0.35 + rand() * 0.45;
        star(ctx, cx, cy, r, rand() * Math.PI); ctx.fill();
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
}

/** Big chrome stars (outlined, metallic) — like the Topps Chrome star cards. */
function chromeStar(ctx, cx, cy, r, rot, th) {
    ctx.save();
    star(ctx, cx, cy, r, rot, 0.5);
    const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.45, '#aab3bd'); g.addColorStop(0.55, th.hot); g.addColorStop(1, '#5b636d');
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 18;
    ctx.fillStyle = g; ctx.fill();
    ctx.shadowBlur = 0;
    star(ctx, cx, cy, r * 0.72, rot, 0.5);
    const g2 = ctx.createLinearGradient(cx, cy - r, cx, cy + r);
    g2.addColorStop(0, th.deep); g2.addColorStop(1, th.main);
    ctx.globalAlpha = 0.85; ctx.fillStyle = g2; ctx.fill();
    ctx.restore();
}

async function prepareArt(url) {
    if (!url) return null;
    const img = await loadArt(url).catch(() => null);
    if (!img) return null;
    const a = tv.prepare(img);
    a.face = await faceOf(url, a.canvas, { cutout: a.cutout }).catch(() => null);
    return a;
}

/** Women's design: chrome stars on a pink refractor (Topps Chrome star card). */
async function frontStars(ctx, data, th, rand, art) {
    chrome(ctx, th, rand);
    const ix = IN, iy = IN, iw = W - IN * 2, ih = H - IN * 2;
    refractor(ctx, th, rand, ix, iy, iw, ih);

    // the division written big down the side, behind the wrestler
    ctx.save();
    rrect(ctx, ix, iy, iw, ih, 22); ctx.clip();
    ctx.translate(ix + 120, iy + ih * 0.5); ctx.rotate(-Math.PI / 2);
    const word = `${th.label} DIVISION`;
    const ws = shrink(ctx, word, ih * 0.9, 170, (z) => HEAVY(z), 60);
    ctx.font = HEAVY(ws); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.strokeText(word, 0, 0);
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillText(word, 0, 0);
    ctx.restore();

    // chrome stars behind the render
    chromeStar(ctx, W * 0.78, H * 0.24, 210, -0.25, th);
    chromeStar(ctx, W * 0.2, H * 0.36, 110, 0.3, th);
    chromeStar(ctx, W * 0.86, H * 0.80, 150, 0.1, th);

    // the render: big, sized by face, head breaking out over the top of the frame
    const faceH = 200;
    if (art && art.cutout && art.face) {
        // sized by face, but always big enough to reach down behind the name plate; the head pokes over the frame
        const img = art.canvas, f = art.face, fh = f.h * img.height, fy = f.y * img.height;
        const headTop = IN + 70, plateTop = H - 250;
        let sc = Math.max(230 / fh, (plateTop + 70 - headTop) / (img.height - fy));
        sc = Math.min(sc, 340 / fh);
        const dw = img.width * sc, dh = img.height * sc;
        const dx = W / 2 - (f.x + f.w / 2) * img.width * sc, dy = headTop - fy * sc;
        ctx.save();
        rrect(ctx, 0, 0, W, H, R); ctx.clip();
        let src = img;
        if (dy + dh < H - 140) { // the picture ends above the name plate: fade its bottom edge out
            const o = createCanvas(img.width, img.height), ox = o.getContext('2d');
            ox.drawImage(img, 0, 0); ox.globalCompositeOperation = 'destination-out';
            const fg = ox.createLinearGradient(0, img.height * 0.8, 0, img.height);
            fg.addColorStop(0, 'rgba(0,0,0,0)'); fg.addColorStop(1, 'rgba(0,0,0,1)');
            ox.fillStyle = fg; ox.fillRect(0, img.height * 0.8, img.width, img.height * 0.2);
            src = o;
        }
        ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 34;
        ctx.drawImage(src, dx, dy, dw, dh);
        ctx.restore();
    } else if (art && art.cutout) {
        tv.drawWrestler(ctx, art, W * 0.12, IN - 4, W * 0.76, H * 0.84, { deep: th.deep }, { faceH, clip: [0, 0, W, H * 0.86] });
    } else if (art) {
        ctx.save(); rrect(ctx, ix + 60, iy + 90, iw - 120, ih * 0.7, 18); ctx.clip();
        tv.drawWrestler(ctx, art, ix + 60, iy + 90, iw - 120, ih * 0.7, { deep: th.deep }, { faceH: 160 });
        ctx.restore();
        ctx.save(); rrect(ctx, ix + 60, iy + 90, iw - 120, ih * 0.7, 18); ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.stroke(); ctx.restore();
    } else {
        tv.drawWrestler(ctx, null, W * 0.15, IN + 40, W * 0.7, H * 0.8, { deep: th.deep }, { faceH, clip: [0, 0, W, H * 0.86] });
    }

    // FNLW logo top-left (and LuchaDerpy's logo under it on LuchaDerpy cards)
    const logo = await asset('fnlw-logo.png');
    if (logo) { const lw = 230, lh = logo.height * lw / logo.width; ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 14; ctx.drawImage(logo, IN + 26, IN + 22, lw, lh); ctx.restore(); }

    // name plate: slanted black bar with a chrome edge and a division stripe
    const py = H - 250, ph = 118;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 20;
    const plate = () => { ctx.beginPath(); ctx.moveTo(IN + 30, py); ctx.lineTo(W - 250, py); ctx.lineTo(W - 290, py + ph); ctx.lineTo(IN - 10, py + ph); ctx.closePath(); };
    plate();
    const pg = ctx.createLinearGradient(0, py, 0, py + ph); pg.addColorStop(0, '#2a2d33'); pg.addColorStop(1, '#050608');
    ctx.fillStyle = pg; ctx.fill(); ctx.shadowBlur = 0;
    ctx.lineWidth = 6; const eg = ctx.createLinearGradient(0, py, W, py + ph); eg.addColorStop(0, '#ffffff'); eg.addColorStop(0.5, '#8d96a0'); eg.addColorStop(1, '#f2f4f7');
    ctx.strokeStyle = eg; plate(); ctx.stroke();
    ctx.fillStyle = th.main; ctx.fillRect(IN + 30, py + ph - 14, W - 330 - IN, 8);
    const name = String(data.name || '').toUpperCase();
    const ns = shrink(ctx, name, W - 380, 76, (z) => COND(z, 700), 30);
    ctx.font = COND(ns, 700); ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(name, (IN + W - 270) / 2, py + ph / 2 - 4);
    ctx.restore();

    // division + show tab under the plate
    const tabY = py + ph + 14;
    ctx.save();
    const tabText = `${th.label} DIVISION`;
    ctx.font = COND(30, 700); const tw = ctx.measureText(tabText).width + 60;
    ctx.fillStyle = th.main; ctx.beginPath(); ctx.moveTo(IN + 40, tabY); ctx.lineTo(IN + 40 + tw, tabY); ctx.lineTo(IN + 26 + tw, tabY + 46); ctx.lineTo(IN + 26, tabY + 46); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(tabText, IN + 66, tabY + 24);
    if (data.division === 'luchaderpy') {
        const ld = await asset('luchaderpy.png');
        if (ld) { const lw = 300, lh = ld.height * lw / ld.width; ctx.drawImage(ld, IN + 60 + tw, tabY - 6, lw, lh); }
    }
    ctx.restore();

    // set number on a chrome star, bottom right
    const sx = W - 170, sy = H - 215;
    chromeStar(ctx, sx, sy, 130, -0.1, th);
    ctx.save();
    const no = `${String(data.cardNo || 1).padStart(3, '0')}`;
    ctx.font = HEAVY(64); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff'; ctx.shadowColor = 'rgba(0,0,0,0.8)'; ctx.shadowBlur = 10;
    ctx.fillText(no, sx, sy - 6);
    ctx.font = COND(24, 700); ctx.fillText(`OF ${data.setSize || '???'}`, sx, sy + 40);
    ctx.restore();
}


// ------------------------------------------------------------------------------------------------ shared front pieces

/**
 * The render, big and sized by face. Head top at `headTop`, face centred on `cx`, at least tall enough to reach `bottom`.
 * `clipPath(ctx)` limits where it may draw. The bottom edge fades out if the picture ends early.
 */
function bigRender(ctx, art, th, { headTop, bottom, cx = W / 2, minFace = 230, maxFace = 340, clipPath, glow = null }) {
    if (!art) {
        ctx.save(); if (clipPath) { clipPath(ctx); ctx.clip(); }
        tv.drawWrestler(ctx, null, cx - 360, headTop - 60, 720, bottom - headTop + 60, { deep: th.deep }, { faceH: minFace });
        ctx.restore();
        return;
    }
    const img = art.canvas;
    if (!art.cutout || !art.face) { // a photo: cover the area, centred on the face if there is one
        ctx.save(); if (clipPath) { clipPath(ctx); ctx.clip(); }
        tv.drawWrestler(ctx, art, cx - 450, headTop - 80, 900, bottom - headTop + 80, { deep: th.deep }, { faceH: minFace });
        ctx.restore();
        return;
    }
    const f = art.face, fh = f.h * img.height, fy = f.y * img.height;
    // 4.8.1: filling the card down to `bottom` comes first (a short render floating in the middle looks cheap);
    // the face only caps the size when it would get silly-big
    let sc = Math.max(minFace / fh, (bottom - headTop) / (img.height - fy));
    sc = Math.min(sc, Math.max(maxFace, 520) / fh);
    const dw = img.width * sc, dh = img.height * sc;
    const dx = cx - (f.x + f.w / 2) * img.width * sc, dy = headTop - fy * sc;
    let src = img;
    if (dy + dh < bottom + 60) {
        const o = createCanvas(img.width, img.height), ox = o.getContext('2d');
        ox.drawImage(img, 0, 0); ox.globalCompositeOperation = 'destination-out';
        const fg = ox.createLinearGradient(0, img.height * 0.8, 0, img.height);
        fg.addColorStop(0, 'rgba(0,0,0,0)'); fg.addColorStop(1, 'rgba(0,0,0,1)');
        ox.fillStyle = fg; ox.fillRect(0, img.height * 0.8, img.width, img.height * 0.2);
        src = o;
    }
    ctx.save();
    if (clipPath) { clipPath(ctx); ctx.clip(); }
    ctx.shadowColor = glow || 'rgba(0,0,0,0.6)'; ctx.shadowBlur = glow ? 40 : 34;
    ctx.drawImage(src, dx, dy, dw, dh);
    ctx.restore();
}

const cardClip = (ctx) => rrect(ctx, 0, 0, W, H, R);

async function fnlwLogo(ctx, x, y, w) {
    const logo = await asset('fnlw-logo.png');
    if (!logo) return 0;
    const h = logo.height * w / logo.width;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 14; ctx.drawImage(logo, x, y, w, h); ctx.restore();
    return h;
}

/** Metal fill (silver, or gold when `gold`). */
function metal(ctx, x0, y0, x1, y1, gold = false) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    const stops = gold ? ['#fff3c4', '#b8862a', '#ffe9a0', '#7a5410', '#ffeeb0', '#9c6c18', '#fff1c0'] : ['#ffffff', '#8b939d', '#eef1f5', '#5f6772', '#f2f4f7', '#7d8690', '#f5f7fa'];
    stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
    return g;
}

function serial(ctx, text, x, y, size, color, align = 'left') {
    ctx.save(); ctx.font = HEAVY(size); ctx.textAlign = align; ctx.textBaseline = 'alphabetic';
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,0.65)'; ctx.strokeText(text, x, y);
    ctx.fillStyle = color; ctx.fillText(text, x, y); ctx.restore();
}
const setNo = (data) => `${String(data.cardNo || 1).padStart(3, '0')}/${data.setSize || '???'}`;

// ------------------------------------------------------------------------------------------------ Men's: framed window + flames

function flames(ctx, x, y, w, h, rand) {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#1a0300'); g.addColorStop(0.55, '#7a1200'); g.addColorStop(1, '#ff5a00');
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 46; i++) { // flame tongues rising from the bottom
        const bx = x + rand() * w, bw = 60 + rand() * 160, top = y + h * (0.05 + rand() * 0.6);
        const fg = ctx.createLinearGradient(0, y + h, 0, top);
        fg.addColorStop(0, `rgba(255,${120 + rand() * 80 | 0},20,0.55)`); fg.addColorStop(0.6, 'rgba(255,60,0,0.25)'); fg.addColorStop(1, 'rgba(255,40,0,0)');
        ctx.fillStyle = fg;
        const sway = (rand() - 0.5) * 120;
        ctx.beginPath(); ctx.moveTo(bx - bw / 2, y + h);
        ctx.bezierCurveTo(bx - bw / 2, y + h * 0.7, bx + sway - bw * 0.3, top + h * 0.2, bx + sway, top);
        ctx.bezierCurveTo(bx + sway + bw * 0.3, top + h * 0.25, bx + bw / 2, y + h * 0.7, bx + bw / 2, y + h);
        ctx.closePath(); ctx.fill();
    }
    for (let i = 0; i < 160; i++) { // embers
        ctx.fillStyle = `rgba(255,${180 + rand() * 75 | 0},80,${0.3 + rand() * 0.6})`;
        const s = 1.5 + rand() * 3.5; ctx.fillRect(x + rand() * w, y + rand() * h, s, s);
    }
    ctx.restore();
}

async function frontFlames(ctx, data, th, rand, art) {
    // outer: red chrome refractor
    chrome(ctx, th, rand);
    ctx.save(); rrect(ctx, IN, IN, W - IN * 2, H - IN * 2, 22); ctx.clip();
    const bg = ctx.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#3a0602'); bg.addColorStop(0.45, '#b4230e'); bg.addColorStop(0.7, '#ff7a2a'); bg.addColorStop(1, '#4a0a03');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'overlay'; ctx.globalAlpha = 0.6;
    for (let i = 0; i < 30; i++) { // icy/fire refractor shards
        ctx.fillStyle = rand() > 0.5 ? '#ffffff' : '#7fd3ff';
        ctx.beginPath(); const sx = rand() * W, sy = rand() * H; ctx.moveTo(sx, sy); ctx.lineTo(sx + 80 + rand() * 120, sy + (rand() - 0.5) * 200); ctx.lineTo(sx + (rand() - 0.5) * 100, sy + 120 + rand() * 160); ctx.closePath(); ctx.fill();
    }
    ctx.restore();

    // the framed window (thick red border, white inner line, slanted corners like the RAW autograph card)
    const wx = 92, wy = 110, ww = W - 184, wh = 900, cut = 46;
    const win = (c, inset = 0) => { const x0 = wx + inset, y0 = wy + inset, x1 = wx + ww - inset, y1 = wy + wh - inset, k = cut - inset * 0.6;
        c.beginPath(); c.moveTo(x0 + k, y0); c.lineTo(x1 - k, y0); c.lineTo(x1, y0 + k); c.lineTo(x1, y1 - k); c.lineTo(x1 - k, y1); c.lineTo(x0 + k, y1); c.lineTo(x0, y1 - k); c.lineTo(x0, y0 + k); c.closePath(); };
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 26; win(ctx, -22); ctx.fillStyle = th.main; ctx.fill(); ctx.restore();
    ctx.save(); win(ctx, -10); ctx.lineWidth = 6; ctx.strokeStyle = '#ffffff'; ctx.stroke(); ctx.restore();
    ctx.save(); win(ctx); ctx.clip(); flames(ctx, wx, wy, ww, wh, rand); ctx.restore();

    // the wrestler: inside the window, head allowed to break out over the top border
    bigRender(ctx, art, th, { headTop: wy - 30, bottom: wy + wh + 40, minFace: 210, maxFace: 300,
        clipPath: (c) => { c.beginPath(); c.rect(wx, 0, ww, wy + wh); } });

    // logo badge overlapping the bottom of the window
    const by = wy + wh - 40;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 16;
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(W / 2 - 170, by); ctx.lineTo(W / 2 + 170, by); ctx.lineTo(W / 2 + 150, by + 120); ctx.lineTo(W / 2 - 150, by + 120); ctx.closePath(); ctx.fill();
    ctx.restore();
    await fnlwLogo(ctx, W / 2 - 130, by + 14, 260);

    // name: red plate, first name small, last name big (like the autograph card)
    const parts = String(data.name || '').toUpperCase().split(/\s+/);
    const last = parts.length > 1 ? parts.pop() : parts[0], first = parts.length && parts[0] !== last ? parts.join(' ') : '';
    const py = H - 300, ph = 190;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 20;
    ctx.fillStyle = th.main; ctx.beginPath(); ctx.moveTo(150, py); ctx.lineTo(W - 150, py); ctx.lineTo(W - 180, py + ph); ctx.lineTo(180, py + ph); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0; ctx.lineWidth = 5; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    if (first) { const s1 = shrink(ctx, first, W - 420, 44, (z) => COND(z, 600), 20); ctx.font = COND(s1, 600); ctx.fillText(first, W / 2, py + 62); }
    const s2 = shrink(ctx, last, W - 400, 104, (z) => HEAVY(z), 40); ctx.font = HEAVY(s2); ctx.fillText(last, W / 2, py + (first ? 165 : 135));
    ctx.restore();
    serial(ctx, setNo(data), W - IN - 40, H - IN - 34, 40, '#ffffff', 'right');
    divisionTag(ctx, th, IN + 40, H - IN - 74);
}

function divisionTag(ctx, th, x, y) {
    ctx.save();
    const t = `${th.label} DIVISION`; ctx.font = COND(26, 700); const tw = ctx.measureText(t).width + 44;
    ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.beginPath(); ctx.moveTo(x + 10, y); ctx.lineTo(x + tw, y); ctx.lineTo(x + tw - 10, y + 40); ctx.lineTo(x, y + 40); ctx.closePath(); ctx.fill();
    ctx.fillStyle = th.hot; ctx.fillRect(x, y + 36, tw - 10, 4);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(t, x + 22, y + 21);
    ctx.restore();
}

// ------------------------------------------------------------------------------------------------ Custom: light streaks

async function frontStreaks(ctx, data, th, rand, art) {
    // thin dark border like a slabbed card
    ctx.save(); cardClip(ctx); ctx.clip();
    ctx.fillStyle = '#05060c'; ctx.fillRect(0, 0, W, H);
    const ix = 26, iy = 26, iw = W - 52, ih = H - 52;
    rrect(ctx, ix, iy, iw, ih, 18); ctx.clip();
    const bg = ctx.createLinearGradient(0, 0, W, H); bg.addColorStop(0, '#04122a'); bg.addColorStop(0.5, '#061b3d'); bg.addColorStop(1, '#020611');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // a faint ring (ropes + turnbuckle) on the left, tinted
    ctx.globalAlpha = 0.35; ctx.strokeStyle = '#4a7dff';
    for (let i = 0; i < 3; i++) { ctx.lineWidth = 14; ctx.beginPath(); ctx.moveTo(ix, H * (0.42 + i * 0.09)); ctx.lineTo(W * 0.36, H * (0.40 + i * 0.09)); ctx.stroke(); }
    ctx.fillStyle = '#1b2f6a'; ctx.fillRect(W * 0.33, H * 0.36, 34, H * 0.34);
    for (let i = 0; i < 260; i++) { ctx.fillStyle = `rgba(120,160,255,${rand() * 0.25})`; ctx.fillRect(ix + rand() * W * 0.45, H * 0.5 + rand() * H * 0.45, 3, 3); } // crowd dots
    ctx.globalAlpha = 1;
    // neon light trails sweeping from the top right down through the card
    ctx.globalCompositeOperation = 'lighter';
    const hues = [th.hot, '#ff3fa4', '#ffd23f', '#5ad1ff', '#b35cff', th.accent];
    for (let i = 0; i < 26; i++) {
        const col = hues[i % hues.length];
        const off = (i - 13) * 18 + (rand() - 0.5) * 20;
        ctx.strokeStyle = col; ctx.globalAlpha = 0.25 + rand() * 0.5; ctx.lineWidth = 2 + rand() * 7;
        ctx.shadowColor = col; ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.moveTo(W + 40, H * 0.05 + off);
        ctx.bezierCurveTo(W * 0.55 + off, H * 0.15 + off, W * 0.95 + off * 0.5, H * 0.55, W * 0.45 + off, H + 40);
        ctx.stroke();
    }
    ctx.shadowBlur = 0; ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    ctx.restore();

    // the wrestler with a soft glow
    bigRender(ctx, art, th, { headTop: 200, bottom: H - 190, cx: W * 0.47, minFace: 230, maxFace: 320, clipPath: (c) => rrect(c, 26, 26, W - 52, H - 52, 18), glow: th.hot });

    await fnlwLogo(ctx, 70, 64, 220);
    // minimal name, like the light-streak card
    ctx.save();
    const name = String(data.name || '').toUpperCase().split('').join(' ');
    const ns = shrink(ctx, name, W - 300, 52, (z) => COND(z, 600), 22);
    ctx.font = COND(ns, 600); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = th.hot; ctx.shadowBlur = 20; ctx.fillStyle = '#ffffff'; ctx.fillText(name, W / 2, H - 120);
    ctx.restore();
    divisionTag(ctx, th, W / 2 - 150, H - 96);
    serial(ctx, setNo(data), W - 70, 120, 40, '#ffffff', 'right');
}

// ------------------------------------------------------------------------------------------------ Custom Women's: neon synthwave

async function frontSynthwave(ctx, data, th, rand, art) {
    ctx.save(); cardClip(ctx); ctx.clip();
    // night sky to pink horizon
    const hz = H * 0.6;
    const sky = ctx.createLinearGradient(0, 0, 0, hz);
    sky.addColorStop(0, '#07001a'); sky.addColorStop(0.55, '#3a0a6b'); sky.addColorStop(1, '#ff3fa4');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, hz);
    for (let i = 0; i < 160; i++) { ctx.fillStyle = `rgba(255,255,255,${rand() * 0.8})`; const s = rand() * 2.6; ctx.fillRect(rand() * W, rand() * hz * 0.7, s, s); }
    // the striped sun
    const sr = 330, scy = hz - 120;
    ctx.save();
    ctx.beginPath(); ctx.arc(W / 2, scy, sr, 0, Math.PI * 2); ctx.clip();
    const sun = ctx.createLinearGradient(0, scy - sr, 0, scy + sr);
    sun.addColorStop(0, '#ffe45c'); sun.addColorStop(0.5, '#ff7a3d'); sun.addColorStop(1, '#ff2f8f');
    ctx.fillStyle = sun; ctx.fillRect(W / 2 - sr, scy - sr, sr * 2, sr * 2);
    ctx.globalCompositeOperation = 'destination-out';
    for (let k = 0; k < 9; k++) { const yy = scy + 20 + k * 34, hh = 4 + k * 3.2; ctx.fillRect(W / 2 - sr, yy, sr * 2, hh); } // the cut stripes
    ctx.restore();
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.shadowColor = '#ff5fb8'; ctx.shadowBlur = 80;
    ctx.fillStyle = 'rgba(255,90,170,0.12)'; ctx.beginPath(); ctx.arc(W / 2, scy, sr + 10, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    // neon grid floor
    const floor = ctx.createLinearGradient(0, hz, 0, H);
    floor.addColorStop(0, '#1a0033'); floor.addColorStop(1, '#05000f');
    ctx.fillStyle = floor; ctx.fillRect(0, hz, W, H - hz);
    ctx.save(); ctx.strokeStyle = th.main; ctx.shadowColor = th.main; ctx.shadowBlur = 14; ctx.lineWidth = 3;
    for (let i = -14; i <= 14; i++) { ctx.beginPath(); ctx.moveTo(W / 2 + i * 26, hz); ctx.lineTo(W / 2 + i * 190, H); ctx.stroke(); }
    for (let k = 0; k < 12; k++) { const yy = hz + Math.pow(k / 11, 2.1) * (H - hz); ctx.globalAlpha = 0.4 + k / 20; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W, yy); ctx.stroke(); }
    ctx.restore();
    // horizon glow line
    ctx.save(); ctx.shadowColor = th.hot; ctx.shadowBlur = 30; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, hz); ctx.lineTo(W, hz); ctx.stroke(); ctx.restore();
    ctx.restore();

    // the wrestler, rim-lit in cyan
    bigRender(ctx, art, th, { headTop: 190, bottom: H - 230, cx: W / 2, minFace: 230, maxFace: 330, clipPath: cardClip, glow: th.hot });

    // neon frame around the whole card
    ctx.save();
    for (const [col, inset, lw] of [[th.main, 26, 8], [th.hot, 42, 3]]) {
        ctx.shadowColor = col; ctx.shadowBlur = 24; ctx.strokeStyle = col; ctx.lineWidth = lw;
        rrect(ctx, inset, inset, W - inset * 2, H - inset * 2, 26); ctx.stroke();
    }
    ctx.restore();

    await fnlwLogo(ctx, 74, 70, 210);
    serial(ctx, setNo(data), W - 74, 120, 42, th.hot, 'right');
    // name: chrome-pink neon type with a cyan glow
    ctx.save();
    const name = String(data.name || '').toUpperCase();
    const ns = shrink(ctx, name, W - 200, 120, (z) => `italic ${HEAVY(z)}`, 44);
    ctx.font = `italic ${HEAVY(ns)}`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const ny = H - 150;
    ctx.shadowColor = th.hot; ctx.shadowBlur = 30; ctx.lineWidth = 10; ctx.strokeStyle = '#1b0033'; ctx.strokeText(name, W / 2, ny);
    const tg = ctx.createLinearGradient(0, ny - ns, 0, ny);
    tg.addColorStop(0, '#ffffff'); tg.addColorStop(0.45, '#ffd0ef'); tg.addColorStop(0.5, th.main); tg.addColorStop(1, '#ffe45c');
    ctx.fillStyle = tg; ctx.fillText(name, W / 2, ny);
    ctx.restore();
    divisionTag(ctx, th, W / 2 - 180, H - 110);
}

// ------------------------------------------------------------------------------------------------ LuchaDerpy: old-school lucha libre poster

function papelPicado(ctx, y, rand) {
    const cols = ['#e8352f', '#f2b705', '#8a2be2', '#1bb36b', '#ff5fb8', '#1e88e5'];
    ctx.save();
    ctx.strokeStyle = '#2a1a0a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, y); ctx.quadraticCurveTo(W / 2, y + 26, W, y); ctx.stroke();
    const fw = 92;
    for (let i = 0, x = 6; x < W; i++, x += fw + 8) {
        const sag = 26 * (1 - Math.pow((x + fw / 2 - W / 2) / (W / 2), 2)) * 0.5;
        const top = y + sag, h = 120;
        ctx.save();
        ctx.translate(x + fw / 2, top); ctx.rotate((rand() - 0.5) * 0.08); ctx.translate(-(x + fw / 2), -top);
        ctx.fillStyle = cols[i % cols.length];
        ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x + fw, top); ctx.lineTo(x + fw, top + h);
        for (let k = 6; k >= 0; k--) ctx.lineTo(x + (fw * k) / 6, top + h - (k % 2 ? 12 : 0)); // scalloped bottom
        ctx.closePath(); ctx.fill();
        // cut-out pattern: a little diamond + dots
        ctx.globalCompositeOperation = 'destination-out';
        const cx = x + fw / 2, cy = top + h * 0.45;
        ctx.beginPath(); ctx.moveTo(cx, cy - 26); ctx.lineTo(cx + 18, cy); ctx.lineTo(cx, cy + 26); ctx.lineTo(cx - 18, cy); ctx.closePath(); ctx.fill();
        for (const [dx, dy] of [[-28, -34], [28, -34], [-28, 34], [28, 34]]) { ctx.beginPath(); ctx.arc(cx + dx, cy + dy, 6, 0, Math.PI * 2); ctx.fill(); }
        ctx.restore();
    }
    ctx.restore();
}

async function frontLuchaPoster(ctx, data, th, rand, art) {
    ctx.save(); cardClip(ctx); ctx.clip();
    // aged poster paper
    const paper = ctx.createLinearGradient(0, 0, W, H);
    paper.addColorStop(0, '#f3e2bd'); paper.addColorStop(0.5, '#ead2a0'); paper.addColorStop(1, '#d9bb84');
    ctx.fillStyle = paper; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 9000; i++) { ctx.fillStyle = `rgba(90,60,20,${rand() * 0.08})`; ctx.fillRect(rand() * W, rand() * H, 2, 2); } // grain
    // purple + gold sunburst behind the wrestler
    const cx = W / 2, cy = 620;
    ctx.save(); ctx.globalAlpha = 0.9;
    for (let i = 0; i < 28; i++) {
        const a0 = (i / 28) * Math.PI * 2, a1 = ((i + 0.5) / 28) * Math.PI * 2;
        ctx.fillStyle = i % 2 ? th.main : th.accent;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a0) * 1400, cy + Math.sin(a0) * 1400); ctx.lineTo(cx + Math.cos(a1) * 1400, cy + Math.sin(a1) * 1400); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    // fade the burst into the paper at the edges
    const vg = ctx.createRadialGradient(cx, cy, 200, cx, cy, 760);
    vg.addColorStop(0, 'rgba(234,210,160,0)'); vg.addColorStop(1, 'rgba(234,210,160,0.95)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // the wrestler
    bigRender(ctx, art, th, { headTop: 330, bottom: H - 400, cx: W / 2, minFace: 210, maxFace: 300, clipPath: (c) => rrect(c, 40, 40, W - 80, H - 80, 18) });

    // papel picado banner across the top, and the poster headline
    papelPicado(ctx, 60, rand);
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.font = `italic ${HEAVY(96)}`; ctx.lineWidth = 12; ctx.strokeStyle = '#1a0d00';
    ctx.strokeText('¡LUCHA LIBRE!', W / 2, 300); ctx.fillStyle = '#e8352f'; ctx.fillText('¡LUCHA LIBRE!', W / 2, 300);
    ctx.restore();

    // name on a big ribbon banner, poster style
    const py = H - 395, ph = 150;
    ctx.save();
    ctx.shadowColor = 'rgba(40,20,0,0.5)'; ctx.shadowBlur = 16;
    ctx.fillStyle = '#5b1aa6'; // ribbon tails
    for (const side of [-1, 1]) { const ex = side < 0 ? 70 : W - 70; ctx.beginPath(); ctx.moveTo(ex, py + 30); ctx.lineTo(ex - side * 70, py + 30); ctx.lineTo(ex - side * 40, py + 30 + ph / 2); ctx.lineTo(ex - side * 70, py + ph + 30); ctx.lineTo(ex, py + ph + 30); ctx.closePath(); ctx.fill(); }
    ctx.fillStyle = th.main; ctx.fillRect(110, py, W - 220, ph);
    ctx.shadowBlur = 0; ctx.lineWidth = 6; ctx.strokeStyle = th.accent; ctx.strokeRect(122, py + 12, W - 244, ph - 24);
    const name = String(data.name || '').toUpperCase();
    const ns = shrink(ctx, name, W - 320, 100, (z) => HEAVY(z), 40);
    ctx.font = HEAVY(ns); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 8; ctx.strokeStyle = '#1a0d00'; ctx.strokeText(name, W / 2, py + ph / 2 + 4);
    ctx.fillStyle = th.accent; ctx.fillText(name, W / 2, py + ph / 2 + 4);
    ctx.restore();
    // poster small print + logos
    const ld = await asset('luchaderpy.png');
    if (ld) { const lw = 440, lh = ld.height * lw / ld.width; ctx.drawImage(ld, W / 2 - lw / 2, H - 165, lw, lh); }
    ctx.save(); ctx.font = COND(30, 700); ctx.fillStyle = '#1a0d00'; ctx.textAlign = 'center';
    ctx.fillText('FUNCIÓN ESPECIAL  ·  ARENA FNLW', W / 2, H - 182);
    ctx.restore();
    await fnlwLogo(ctx, 64, H - 150, 170);
    serial(ctx, setNo(data), W - 70, H - 80, 38, '#ffffff', 'right');
    // thick black poster border with an inner red line
    ctx.save(); ctx.lineWidth = 34; ctx.strokeStyle = '#140a02'; rrect(ctx, 17, 17, W - 34, H - 34, R - 10); ctx.stroke();
    ctx.lineWidth = 6; ctx.strokeStyle = '#e8352f'; rrect(ctx, 44, 44, W - 88, H - 88, 18); ctx.stroke(); ctx.restore();
}

// ------------------------------------------------------------------------------------------------ front: pick the division's design

const DESIGNS = { womens: frontStars, mens: frontFlames, custom: frontStreaks, custom_womens: frontSynthwave, luchaderpy: frontLuchaPoster };

/**
 * Front of a wrestler card. Each division has its own card design.
 * data: { name, division, imageUrl, cardNo, setSize }
 */
async function renderFront(data) {
    const th = themeOf(data.division);
    const rand = rng(seedOf(data.name));
    const c = createCanvas(W, H), ctx = c.getContext('2d');
    const art = await prepareArt(data.imageUrl);
    await (DESIGNS[data.division] || frontStars)(ctx, data, th, rand, art);
    // transparent rounded corners
    ctx.globalCompositeOperation = 'destination-in'; cardClip(ctx); ctx.fill(); ctx.globalCompositeOperation = 'source-over';
    return c.toBuffer('image/png');
}

// ------------------------------------------------------------------------------------------------ back

function section(ctx, th, x, y, w, title) {
    ctx.save();
    ctx.fillStyle = th.main; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w - 14, y + 44); ctx.lineTo(x, y + 44); ctx.closePath(); ctx.fill();
    ctx.font = COND(28, 700); ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(title.toUpperCase(), x + 18, y + 23);
    ctx.restore();
    return y + 62;
}

function lines(ctx, list, x, y, w, size = 27, gap = 8, color = '#eef0f4') {
    ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    for (const l of list) {
        const parts = Array.isArray(l) ? l : [[l, color, 500]];
        let cx = x;
        for (const [txt, col, wt] of parts) {
            ctx.font = COND(size, wt || 500); ctx.fillStyle = col || color;
            let t = String(txt);
            while (cx + ctx.measureText(t).width > x + w && t.length > 3) t = `${t.slice(0, -2)}…`;
            ctx.fillText(t, cx, y); cx += ctx.measureText(t).width;
        }
        y += size + gap;
    }
    ctx.restore();
    return y;
}

function wrap(ctx, text, maxW, max = 4) {
    const words = String(text || '').split(/\s+/).filter(Boolean), out = [];
    let cur = '';
    for (const wd of words) {
        const t = cur ? `${cur} ${wd}` : wd;
        if (ctx.measureText(t).width > maxW && cur) { out.push(cur); cur = wd; if (out.length >= max) break; } else cur = t;
    }
    if (cur && out.length < max) out.push(cur);
    return out;
}

/**
 * Back of a wrestler card.
 * data: { name, division, imageUrl, cardNo, setSize, alignment, overall, player,
 *         record: { w, l, d, streak, form: ['W','L',..] }, titles: [{ name, times, current, team }], legacy: [..strings],
 *         finisher, signatures: [..], billedFrom, heightWeight, bio, debut, rivals: [{ name, w, l }], moments: [..strings] }
 */
async function renderBack(data) {
    const th = themeOf(data.division);
    const rand = rng(seedOf(`${data.name}b`));
    const c = createCanvas(W, H), ctx = c.getContext('2d');
    chrome(ctx, th, rand);
    const ix = IN, iy = IN, iw = W - IN * 2, ih = H - IN * 2;
    // dark panel with a little refractor at the edges
    refractor(ctx, th, rand, ix, iy, iw, ih);
    ctx.save(); rrect(ctx, ix + 18, iy + 18, iw - 36, ih - 36, 18); ctx.fillStyle = 'rgba(6,7,10,0.88)'; ctx.fill(); ctx.restore();

    // header: headshot circle, name, line, card number
    const art = await prepareArt(data.imageUrl);
    const hx = ix + 50, hy = iy + 46, hs = 190;
    ctx.save();
    ctx.beginPath(); ctx.arc(hx + hs / 2, hy + hs / 2, hs / 2, 0, Math.PI * 2);
    const rg = ctx.createRadialGradient(hx + hs / 2, hy + hs / 2, 10, hx + hs / 2, hy + hs / 2, hs / 2); rg.addColorStop(0, th.hot); rg.addColorStop(1, th.deep);
    ctx.fillStyle = rg; ctx.fill(); ctx.clip();
    if (art) tv.drawWrestler(ctx, art, hx - hs * 0.25, hy - 6, hs * 1.5, hs * 2.2, { deep: th.deep }, { faceH: hs * 0.42, clip: [hx, hy, hs, hs] });
    ctx.restore();
    ctx.save(); ctx.beginPath(); ctx.arc(hx + hs / 2, hy + hs / 2, hs / 2, 0, Math.PI * 2); ctx.lineWidth = 8; ctx.strokeStyle = th.main; ctx.stroke(); ctx.restore();

    const tx = hx + hs + 34, tw = W - tx - IN - 190;
    ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    const name = String(data.name || '').toUpperCase();
    const ns = shrink(ctx, name, tw, 78, (z) => HEAVY(z), 34); ctx.font = HEAVY(ns); ctx.fillStyle = '#fff'; ctx.fillText(name, tx, hy + 82);
    ctx.font = COND(30, 600); ctx.fillStyle = th.hot;
    ctx.fillText([`${th.label} DIVISION`, data.alignment ? String(data.alignment).toUpperCase() : null].filter(Boolean).join('  •  '), tx, hy + 128);
    ctx.font = COND(26, 500); ctx.fillStyle = '#b9bec7';
    if (data.player) ctx.fillText(`Played by ${data.player}`, tx, hy + 168);
    ctx.restore();
    // overall + card number on the right
    ctx.save(); ctx.textAlign = 'center';
    if (data.overall) {
        ctx.font = HEAVY(96); ctx.fillStyle = th.accent; ctx.fillText(String(data.overall), W - IN - 110, hy + 100);
        ctx.font = COND(24, 700); ctx.fillStyle = '#fff'; ctx.fillText('OVERALL', W - IN - 110, hy + 134);
    }
    ctx.font = COND(24, 600); ctx.fillStyle = '#9aa1ab'; ctx.fillText(`#${String(data.cardNo || 1).padStart(3, '0')} / ${data.setSize || '???'}`, W - IN - 110, hy + 178);
    ctx.restore();

    // two columns
    const top = hy + hs + 40;
    const colW = (iw - 36 - 50 * 2 - 40) / 2;
    const lx = ix + 18 + 50, rx = lx + colW + 40;
    const rec = data.record || {};
    let ly = section(ctx, th, lx, top, colW, 'Record');
    ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = HEAVY(84); ctx.fillStyle = '#fff'; const recText = `${rec.w || 0}-${rec.l || 0}${rec.d ? `-${rec.d}` : ''}`; ctx.fillText(recText, lx, ly + 76);
    const rw = ctx.measureText(recText).width;
    const games = (rec.w || 0) + (rec.l || 0);
    ctx.font = COND(28, 600); ctx.fillStyle = th.hot; ctx.fillText(games ? `${Math.round((rec.w / games) * 100)}% WINS` : 'NO MATCHES YET', lx + rw + 24, ly + 40);
    ctx.fillStyle = '#c9ced6'; ctx.font = COND(26, 500); if (rec.streak) ctx.fillText(rec.streak, lx + rw + 24, ly + 76);
    ctx.restore();
    ly += 96;
    if (rec.form?.length) { // last 5 as chips
        let fx = lx;
        ctx.save(); ctx.font = COND(24, 700); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (const r of rec.form.slice(0, 5)) {
            ctx.fillStyle = r === 'W' ? '#2fbf5b' : r === 'L' ? '#d8343f' : '#7c838d'; rrect(ctx, fx, ly, 50, 40, 8); ctx.fill();
            ctx.fillStyle = '#fff'; ctx.fillText(r, fx + 25, ly + 21); fx += 58;
        }
        ctx.font = COND(22, 500); ctx.fillStyle = '#9aa1ab'; ctx.textAlign = 'left'; ctx.fillText('LAST 5', fx + 6, ly + 21);
        ctx.restore();
        ly += 64;
    }
    ly = section(ctx, th, lx, ly + 6, colW, 'Titles');
    const tl = (data.titles || []).slice(0, 7).map((t) => [[t.current ? '★ ' : '', th.accent, 700], [`${t.name}`, t.current ? th.accent : '#eef0f4', t.current ? 700 : 500], [t.times > 1 ? `  ${t.times}x` : '', '#ffffff', 700], [t.team ? `  (${t.team})` : '', '#9aa1ab', 500]]);
    ly = lines(ctx, tl.length ? tl : ['No title reigns yet.'], lx, ly, colW, 27);
    if ((data.legacy || []).length) {
        ly = section(ctx, th, lx, ly + 14, colW, 'Legacy');
        ly = lines(ctx, data.legacy.slice(0, 5).map((s) => [['★ ', th.accent, 700], [s, '#eef0f4', 500]]), lx, ly, colW, 27);
    }
    ly = section(ctx, th, lx, ly + 14, colW, 'Rivals');
    lines(ctx, (data.rivals || []).length ? data.rivals.slice(0, 4).map((r) => [[`${r.name}  `, '#ffffff', 600], [`${r.w}-${r.l}`, r.w >= r.l ? '#2fbf5b' : '#ff6b74', 700]]) : ['No rivals yet.'], lx, ly, colW, 27);

    let ry = section(ctx, th, rx, top, colW, 'Moves');
    ry = lines(ctx, [[['FINISHER  ', th.hot, 700], [data.finisher || '—', '#ffffff', 600]]], rx, ry, colW, 28);
    const sigs = (data.signatures || []).slice(0, 4);
    if (sigs.length) ry = lines(ctx, [[['SIGNATURES', th.hot, 700]], ...sigs.map((s) => `• ${s}`)], rx, ry, colW, 26, 6);
    ry = section(ctx, th, rx, ry + 14, colW, 'Bio');
    const facts = [
        data.billedFrom ? [['FROM  ', th.hot, 700], [data.billedFrom, '#fff', 500]] : null,
        data.heightWeight ? [['HT/WT  ', th.hot, 700], [data.heightWeight, '#fff', 500]] : null,
        data.debut ? [['DEBUT  ', th.hot, 700], [data.debut, '#fff', 500]] : null
    ].filter(Boolean);
    ry = lines(ctx, facts, rx, ry, colW, 27);
    if (data.bio) {
        ctx.font = COND(25, 400);
        ry = lines(ctx, wrap(ctx, data.bio, colW, 5).map((l) => [[l, '#c9ced6', 400]]), rx, ry + 4, colW, 25, 6);
    }
    if ((data.moments || []).length) {
        ry = section(ctx, th, rx, ry + 14, colW, 'Big moments');
        lines(ctx, data.moments.slice(0, 5).map((m) => [['▸ ', th.accent, 700], [m, '#eef0f4', 500]]), rx, ry, colW, 26);
    }

    // footer
    const logo = await asset('fnlw-logo.png');
    if (logo) { const lw = 170, lh = logo.height * lw / logo.width; ctx.drawImage(logo, W / 2 - lw / 2, H - IN - 30 - lh, lw, lh); }
    return c.toBuffer('image/png');
}

module.exports = { renderFront, renderBack, DIV, DESIGNS };
