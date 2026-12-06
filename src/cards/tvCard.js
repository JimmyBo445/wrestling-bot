// 4.6: the "TV" card style. Every match in a division in ONE picture, as a stack of TV-style match panels:
// renders on each side, the FNLW show logo in the middle, the match type / title in a band, names under each side.
// RAW = red, SmackDown = blue, LuchaDerpy = purple; renders are always full colour.
// Renders are sized by FACE (faceFrame.js), so every wrestler's head is the same size and height on the card.
// The classic card (showCard.js) is untouched; staff pick the style (guilds.card_style).
const path = require('path');
const fs = require('fs');
const { createCanvas, GlobalFonts, loadImage } = require('@napi-rs/canvas');
const { loadArt } = require('./common');
const { faceOf } = require('./faceFrame');

const FONT_DIR = path.join(__dirname, '..', '..', 'assets', 'fonts');
for (const [file, family] of [['Anton-Regular.ttf', 'Anton'], ['Oswald-Variable.ttf', 'Oswald']]) {
    const p = path.join(FONT_DIR, file);
    if (fs.existsSync(p)) GlobalFonts.registerFromPath(p, family);
}
const HEAVY = (s) => `${s}px Anton, Impact, "DejaVu Sans", sans-serif`;
const COND = (s, w = 700) => `${w} ${s}px Oswald, Anton, "DejaVu Sans", sans-serif`;

const BRAND = path.join(__dirname, '..', '..', 'assets', 'brand');
const THEME = {
    raw: { deep: '#160203', mid: '#7d0a10', main: '#d0101b', bright: '#ff4040', logo: 'raw-lockup.png', stripes: 'diag', word: 'RAW' },
    smackdown: { deep: '#01061c', mid: '#0a2a8a', main: '#1554e0', bright: '#5ab0ff', logo: 'smackdown-lockup.png', stripes: 'beams', word: 'SMACKDOWN' },
    luchaderpy: { deep: '#0d0219', mid: '#4a1484', main: '#8a2be2', bright: '#e7b416', logo: 'luchaderpy-lockup.png', stripes: 'diag', word: 'LUCHA' }
};
const DIV = { mens: "MEN'S", womens: "WOMEN'S", custom: 'CUSTOM', custom_womens: "CUSTOM WOMEN'S", luchaderpy: 'LUCHADERPY' };

const imgCache = new Map();
const asset = (name) => {
    if (!imgCache.has(name)) imgCache.set(name, fs.existsSync(path.join(BRAND, name)) ? loadImage(path.join(BRAND, name)).catch(() => null) : Promise.resolve(null));
    return imgCache.get(name);
};

const W = 1080;

// ------------------------------------------------------------------ renders

/**
 * Older uploads were flattened onto the bot's dark background (#0d0d11) before 4.6. If a picture's border is that
 * colour, clear it again (flood fill from the edges only, so dark hair or gear inside the figure is kept).
 * Returns true if it changed anything.
 */
function unflatten(p, W, H) {
    // the old background survives JPEG as ~(13,12,17): very dark AND a little blue. Black clothing is usually neutral
    // or warm, so it's kept (4.6.2: the old loose match ate into black jackets touching the picture's edges).
    let tol = 9;
    const near = (i) => {
        const r = p[i], g = p[i + 1], b = p[i + 2];
        return Math.abs(r - 13) + Math.abs(g - 13) + Math.abs(b - 17) <= tol && b - r >= 2 && b - g >= 2;
    };
    let edge = 0, edgeTotal = 0;
    for (let x = 0; x < W; x += 4) { edgeTotal += 2; if (near(x * 4)) edge++; if (near(((H - 1) * W + x) * 4)) edge++; }
    for (let y = 0; y < H; y += 4) { edgeTotal += 2; if (near(y * W * 4)) edge++; if (near((y * W + W - 1) * 4)) edge++; }
    if (edge < edgeTotal * 0.45) return false;
    const seen = new Uint8Array(W * H), stack = [];
    const push = (x, y) => { const k = y * W + x; if (!seen[k] && near(k * 4)) { seen[k] = 1; stack.push(k); } };
    for (let x = 0; x < W; x++) { push(x, 0); push(x, H - 1); }
    for (let y = 0; y < H; y++) { push(0, y); push(W - 1, y); }
    const drain = (onPixel) => {
        while (stack.length) {
            const k = stack.pop(), x = k % W, y = (k - x) / W;
            onPixel(k);
            if (x > 0) push(x - 1, y); if (x < W - 1) push(x + 1, y); if (y > 0) push(x, y - 1); if (y < H - 1) push(x, y + 1);
        }
    };
    drain((k) => { p[k * 4 + 3] = 0; });
    // background trapped between an arm and the body: any other sizeable patch of (almost exactly) that colour
    tol = 4;
    const minPatch = Math.max(150, Math.round(W * H * 0.0015));
    for (let k0 = 0; k0 < W * H; k0++) {
        if (seen[k0] || !near(k0 * 4)) continue;
        seen[k0] = 1; stack.push(k0);
        const patch = [];
        drain((k) => patch.push(k));
        if (patch.length >= minPatch) for (const k of patch) p[k * 4 + 3] = 0;
    }
    return true;
}

/** Is it a cut-out (see-through corners, or an old flattened render)? Then trim the empty space so every render lines up the same way. */
function prepare(img) {
    const c = createCanvas(img.width, img.height), x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, img.width, img.height), p = d.data;
    const a = (px, py) => p[(py * img.width + px) * 4 + 3];
    let cutout = [a(0, 0), a(img.width - 1, 0), a(0, img.height - 1), a(img.width - 1, img.height - 1)].filter((v) => v < 20).length >= 2;
    if (!cutout && unflatten(p, img.width, img.height)) { x.putImageData(d, 0, 0); cutout = true; }
    if (!cutout) return { canvas: c, cutout: false };
    let x0 = img.width, y0 = img.height, x1 = 0, y1 = 0;
    for (let yy = 0; yy < img.height; yy += 2) for (let xx = 0; xx < img.width; xx += 2) if (a(xx, yy) > 24) { x0 = Math.min(x0, xx); x1 = Math.max(x1, xx); y0 = Math.min(y0, yy); y1 = Math.max(y1, yy); }
    if (x1 <= x0 || y1 <= y0) return { canvas: c, cutout: true };
    const o = createCanvas(x1 - x0 + 1, y1 - y0 + 1);
    o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
    return { canvas: o, cutout: true };
}

/**
 * Draws one wrestler. Sized by face: the face is `faceH` px tall, centred in the slot, with room above it for hair.
 * Photos (not cut-outs) are cover-cropped around the face. `clip` is the area the render may spill into.
 * No picture → a silhouette.
 */
function drawWrestler(ctx, art, x, y, w, h, th, { faceH, clip } = {}) {
    const cl = clip || [x, y, w, h];
    ctx.save();
    ctx.beginPath(); ctx.rect(cl[0], cl[1], cl[2], cl[3]); ctx.clip();
    if (!art) {
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        const cx = x + w / 2, fh = faceH || h * 0.26, hy = y + fh * 0.62 + fh / 2;
        ctx.beginPath(); ctx.ellipse(cx, hy, fh * 0.42, fh * 0.55, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.moveTo(cx - fh * 1.7, y + h); ctx.quadraticCurveTo(cx - fh * 1.6, hy + fh * 0.9, cx, hy + fh * 0.75);
        ctx.quadraticCurveTo(cx + fh * 1.6, hy + fh * 0.9, cx + fh * 1.7, y + h); ctx.closePath(); ctx.fill();
        ctx.restore();
        return;
    }
    const img = art.canvas, iw = img.width, ih = img.height;
    const fh = faceH || h * 0.26;
    const face = art.face;
    let sc, dx, dy;
    if (face) {
        sc = fh / (face.h * ih);
        dx = x + w / 2 - (face.x + face.w / 2) * iw * sc;
        dy = y + fh * 0.62 - face.y * ih * sc;
    } else { // photo with no face found: plain cover crop, top-aligned
        sc = Math.max(w / iw, h / ih);
        dx = x + (w - iw * sc) / 2; dy = y;
    }
    if (!art.cutout) { // a photo must cover its slot
        sc = Math.max(sc, w / iw, h / ih);
        if (face) { dx = x + w / 2 - (face.x + face.w / 2) * iw * sc; dy = y + fh * 0.62 - face.y * ih * sc; }
        dx = Math.min(x, Math.max(x + w - iw * sc, dx));
        dy = Math.min(y, Math.max(y + h - ih * sc, dy));
    }
    const dw = iw * sc, dh = ih * sc;
    let src = img;
    if (art.cutout && dy + dh < y + h - 4) {
        // the picture ends above the name bar: fade its bottom edge instead of a hard cut
        const o = createCanvas(iw, ih), ox = o.getContext('2d');
        ox.drawImage(img, 0, 0);
        ox.globalCompositeOperation = 'destination-out';
        const g = ox.createLinearGradient(0, ih * 0.82, 0, ih);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
        ox.fillStyle = g; ox.fillRect(0, ih * 0.82, iw, ih * 0.18);
        src = o;
    }
    if (art.cutout) { ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = 30; }
    ctx.drawImage(src, dx, dy, dw, dh);
    ctx.restore();
    if (!art.cutout) { // soften a photo's hard edges into the background
        for (const [gx, dir] of [[x, 1], [x + w, -1]]) {
            const g = ctx.createLinearGradient(gx, 0, gx + dir * w * 0.18, 0);
            g.addColorStop(0, th.deep); g.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = g; ctx.fillRect(dir > 0 ? gx : gx - w * 0.18, y, w * 0.18, h);
        }
    }
}

// ------------------------------------------------------------------ backgrounds

function rng(seed) { let s = seed >>> 0 || 7; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

function panelBackground(ctx, y, h, th, rand) {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, th.mid); g.addColorStop(0.55, th.deep); g.addColorStop(1, '#000');
    ctx.fillStyle = g; ctx.fillRect(0, y, W, h);
    const glow = ctx.createRadialGradient(W / 2, y + h * 0.45, 20, W / 2, y + h * 0.45, W * 0.55);
    glow.addColorStop(0, `${th.main}aa`); glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, y, W, h);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, y, W, h); ctx.clip();
    // light rays from the top centre
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 14; i++) {
        const bx = W / 2 + (i - 6.5) * 95; // where the ray lands at the bottom
        ctx.beginPath(); ctx.moveTo(W / 2, y - 40); ctx.lineTo(bx - 40, y + h); ctx.lineTo(bx + 40, y + h); ctx.closePath();
        ctx.fillStyle = `rgba(255,255,255,${0.012 + rand() * 0.02})`; ctx.fill();
    }
    ctx.restore();
    // a giant, faint show name across the panel
    ctx.save();
    ctx.translate(W / 2, y + h * 0.55); ctx.rotate(-0.08);
    ctx.font = HEAVY(Math.round(h * 0.62)); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.strokeText(th.word, (rand() - 0.5) * 120, 0);
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillText(th.word, (rand() - 0.5) * 120 + 18, 14);
    ctx.restore();
    // arena lights (soft blurred dots) and smoke
    for (let i = 0; i < 16; i++) {
        const bx = rand() * W, by = y + rand() * h * 0.45, br = 8 + rand() * 26;
        const g2 = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        g2.addColorStop(0, `rgba(255,255,255,${0.1 + rand() * 0.2})`); g2.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g2; ctx.fillRect(bx - br, by - br, br * 2, br * 2);
    }
    for (let i = 0; i < 7; i++) {
        const sx = rand() * W, sy = y + h * (0.35 + rand() * 0.6), sr = 140 + rand() * 220;
        const g3 = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr);
        g3.addColorStop(0, i % 3 === 0 ? `${th.bright}26` : 'rgba(200,205,220,0.07)'); g3.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g3; ctx.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
    }
    // halftone dots fading in from the bottom corners
    for (const cx of [0, W]) {
        for (let dy = 0; dy < h * 0.7; dy += 14) {
            for (let dx = 0; dx < W * 0.32; dx += 14) {
                const t = 1 - Math.hypot(dx / (W * 0.32), dy / (h * 0.7));
                if (t <= 0) continue;
                ctx.fillStyle = `rgba(255,255,255,${0.09 * t})`;
                ctx.beginPath(); ctx.arc(cx === 0 ? dx + 7 : W - dx - 7, y + h - dy - 7, 2.6 * t + 0.4, 0, Math.PI * 2); ctx.fill();
            }
        }
    }
    if (th.stripes === 'beams') {
        // SmackDown: neon light beams from the corners
        for (const side of [-1, 1]) {
            for (let k = 0; k < 2; k++) {
                const bx = W / 2 + side * (W * 0.42 - k * 70);
                ctx.save();
                ctx.shadowColor = th.bright; ctx.shadowBlur = 24;
                ctx.strokeStyle = k ? 'rgba(160,210,255,0.55)' : 'rgba(220,240,255,0.95)'; ctx.lineWidth = k ? 3 : 5;
                ctx.beginPath(); ctx.moveTo(bx, y - 10); ctx.lineTo(bx + side * 90, y + h + 10); ctx.stroke();
                ctx.restore();
            }
        }
    } else {
        // RAW / LuchaDerpy: slanted stripes
        for (let i = -6; i < 30; i++) {
            const sx = i * 60 + (rand() * 20);
            ctx.fillStyle = `rgba(255,255,255,${0.025 + rand() * 0.035})`;
            ctx.beginPath(); ctx.moveTo(sx, y + h); ctx.lineTo(sx + 26, y + h); ctx.lineTo(sx + 26 + h * 0.7, y); ctx.lineTo(sx + h * 0.7, y); ctx.closePath(); ctx.fill();
        }
    }
    // embers
    for (let i = 0; i < 26; i++) {
        const ex = rand() * W, ey = y + rand() * h * 0.8, len = 4 + rand() * 10;
        ctx.strokeStyle = rand() > 0.5 ? 'rgba(255,120,60,0.75)' : `${th.bright}cc`; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex + len * 0.5, ey - len); ctx.stroke();
    }
    ctx.restore();
}

// ------------------------------------------------------------------ text helpers

function shrink(ctx, text, maxW, size, fn, min = 12) {
    let s = size; ctx.font = fn(s);
    while (ctx.measureText(text).width > maxW && s > min) { s -= 1; ctx.font = fn(s); }
    return s;
}

/** A white slanted name strip (like the SmackDown graphics): dark text on white. */
function nameStrip(ctx, text, x, y, w, align, th) {
    const label = String(text).toUpperCase();
    const s = shrink(ctx, label, w - 36, 30, (z) => COND(z, 700), 14);
    ctx.font = COND(s, 700);
    const tw = Math.min(w, ctx.measureText(label).width + 40);
    const bx = align === 'left' ? x : x + w - tw;
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(bx + 10, y); ctx.lineTo(bx + tw, y); ctx.lineTo(bx + tw - 10, y + 40); ctx.lineTo(bx, y + 40); ctx.closePath(); ctx.fill();
    ctx.fillStyle = th.main; ctx.fillRect(align === 'left' ? bx : bx + tw - 6, y, 6, 40);
    ctx.fillStyle = '#0b0b10'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    ctx.fillText(label, bx + tw / 2, y + 21);
    ctx.restore();
}

// ------------------------------------------------------------------ one match panel

async function drawMatch(ctx, m, y, h, th, arts, logo, rand) {
    panelBackground(ctx, y, h, th, rand);
    const inset = 8;
    const top = y + inset, body = h - inset - 64; // space at the bottom for names
    const art = (u) => (u ? arts.get(u) || null : null);
    const sides = m.mode === 'sides' ? m.sides : null;

    // show logo first, so the wrestlers stand in front of it; the match label band is drawn on top later
    const main = /main event/i.test(m.stipulation || '');
    // free-for-alls have a wrestler in the middle, so the logo goes in the top corner and the label sits low
    const ffa = !sides;
    let ly = y + h * 0.08 + (main ? 34 : 0), lh = 0;
    if (logo) {
        const lw = ffa ? Math.min(h * 0.42, 190) : Math.min(h * 0.6, 300);
        lh = logo.height * lw / logo.width;
        ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 20;
        ctx.drawImage(logo, ffa ? 22 : W / 2 - lw / 2, ffa ? y + 18 : ly, lw, lh); ctx.restore();
    }

    // one face size per panel type, so heads line up across the whole card
    const faceFor = (slotW) => Math.min(body * 0.28, slotW * 0.36);
    if (sides) {
        // each side gets ~44% of the width; partners stand side by side, overlapping a little
        sides.forEach((side, si) => {
            const n = side.members.length;
            const half = W * 0.44;
            const slotW = n === 1 ? half : Math.min(half * 0.66, (half / n) * 1.3);
            const fh = faceFor(n === 1 ? half * 0.8 : slotW);
            // partners get some room: about two face-widths apart, but clear of the logo in the middle
            const step = n > 1 ? Math.min(fh * 1.9, (W * 0.47 - slotW) / (n - 1)) : 0;
            const span = slotW + (n - 1) * step;
            const x0 = si === 0 ? 0 : W - span;
            const clip = si === 0 ? [0, y, W / 2, h] : [W / 2, y, W / 2, h];
            // draw the outer ones first so the inner ones sit on top
            const order = side.members.map((_, i) => i).sort((a, b) => (si === 0 ? a - b : b - a));
            for (const i of order) drawWrestler(ctx, art(side.members[i].imageUrl), x0 + i * step, top, slotW, body, th, { faceH: fh, clip });
        });
    } else {
        const n = m.entrants.length;
        const slotW = Math.min(W * 0.36, (W / n) * 1.25);
        const step = n > 1 ? (W - slotW) / (n - 1) : 0;
        const fh = faceFor(slotW);
        m.entrants.forEach((e, i) => drawWrestler(ctx, art(e.imageUrl), i * step, top, slotW, body, th, { faceH: fh, clip: [0, y, W, h] }));
    }

    // fade the bottom of the renders into the name bar
    const f = ctx.createLinearGradient(0, y + h - 130, 0, y + h);
    f.addColorStop(0, 'rgba(0,0,0,0)'); f.addColorStop(1, 'rgba(0,0,0,0.9)');
    ctx.fillStyle = f; ctx.fillRect(0, y + h - 130, W, 130);

    if (ffa) { ly = y + h - 64 - 112 - lh; }
    const nice = { 'Tag Team (2v2)': 'Tag Team', 'Tag Team (3v3)': '3-on-3 Tag Team', '5-Way': '5-Way' };
    const label = (m.title ? `${m.title} Match` : `${nice[m.label] || m.label} Match`).toUpperCase();
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    let s = shrink(ctx, label, 440, 26, (z) => COND(z, 700));
    const bandY = ly + lh + 38;
    const bw = Math.min(480, ctx.measureText(label).width + 50);
    ctx.fillStyle = 'rgba(0,0,0,0.8)'; ctx.fillRect(W / 2 - bw / 2, bandY - 30, bw, 42);
    ctx.fillStyle = th.main; ctx.fillRect(W / 2 - bw / 2, bandY + 12, bw, 4);
    ctx.fillStyle = m.title ? '#f3cf63' : '#ffffff'; ctx.font = COND(s, 700);
    ctx.fillText(label, W / 2, bandY + 2);
    const stip = String(m.stipulation || '').split(' · ').filter((b) => !/^main event$/i.test(b)).join('  •  ');
    if (stip) {
        const st = stip.toUpperCase();
        s = shrink(ctx, st, 470, 22, (z) => COND(z, 600));
        ctx.font = COND(s, 600); ctx.fillStyle = '#ffffff'; ctx.shadowColor = th.main; ctx.shadowBlur = 12;
        ctx.fillText(st, W / 2, bandY + 44); ctx.shadowBlur = 0;
    }
    // 4.7.1: title matches show the belt (the picture uploaded for that title), between the two sides
    const belt = m.titleImage ? arts.get(m.titleImage) : null;
    if (belt) {
        const b = belt.canvas;
        let bx, by, maxW, maxH;
        if (ffa) { maxW = 260; maxH = 95; bx = W / 2; by = bandY - 36 - maxH / 2; } // just above the match name, low in the middle
        else {
            const zoneTop = bandY + (stip ? 60 : 28), zoneBottom = y + h - 62;
            maxW = 330; maxH = Math.max(50, Math.min(150, zoneBottom - zoneTop));
            bx = W / 2; by = zoneTop + Math.min(maxH, zoneBottom - zoneTop) / 2;
        }
        const sc = Math.min(maxW / b.width, maxH / b.height), bw2 = b.width * sc, bh2 = b.height * sc;
        ctx.save();
        ctx.shadowColor = 'rgba(243,207,99,0.55)'; ctx.shadowBlur = 26;
        if (!belt.cutout) { ctx.beginPath(); ctx.rect(bx - bw2 / 2, by - bh2 / 2, bw2, bh2); ctx.clip(); }
        ctx.drawImage(b, bx - bw2 / 2, by - bh2 / 2, bw2, bh2);
        ctx.restore();
    }
    if (main) { // a gold MAIN EVENT tag at the top
        ctx.font = HEAVY(26); const t = 'MAIN EVENT', tw = ctx.measureText(t).width + 34;
        ctx.fillStyle = '#e8bf4a'; ctx.fillRect(W / 2 - tw / 2, y + 14, tw, 38);
        ctx.fillStyle = '#140d00'; ctx.fillText(t, W / 2, y + 44);
    }

    // names along the bottom
    const nameY = y + h - 54;
    if (sides) {
        sides.forEach((side, si) => {
            const txt = side.teamName ? `${side.teamName}` : side.members.map((mm) => mm.name).join(' & ');
            nameStrip(ctx, txt, si === 0 ? 24 : W / 2 + 20, nameY, W / 2 - 44, si === 0 ? 'left' : 'right', th);
        });
        ctx.font = HEAVY(40); ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
        ctx.shadowColor = th.main; ctx.shadowBlur = 16; ctx.fillText('VS', W / 2, nameY + 38); ctx.shadowBlur = 0;
    } else {
        const n = m.entrants.length, cw = (W - 40) / n;
        m.entrants.forEach((e, i) => nameStrip(ctx, e.name, 20 + i * cw + 4, nameY, cw - 8, 'left', th));
    }
}

// ------------------------------------------------------------------ the whole card

/** Same data as the classic card (cardService.buildShowData). */
async function renderTvCard(data) {
    const th = THEME[data.brand] || THEME.raw;
    const n = Math.max(1, data.matches.length);
    const PH = n <= 3 ? 470 : n <= 6 ? 400 : 340; // panel height shrinks a little for long cards
    const HEAD = 0, GAP = 10; // no header or footer: every match already carries the show logo
    const H = HEAD + n * PH + (n - 1) * GAP;
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    const rand = rng(n * 977 + (data.matches[0]?.number || 1));

    // load every render once (trimmed / prepared)
    const urls = [...new Set(data.matches.flatMap((m) => (m.mode === 'sides' ? m.sides.flatMap((sd) => sd.members) : m.entrants).map((x) => x.imageUrl)).filter(Boolean))];
    const arts = new Map();
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(6, urls.length) }, async () => {
        while (next < urls.length) {
            const u = urls[next++];
            const img = await loadArt(u).catch(() => null);
            if (!img) continue;
            const a = prepare(img);
            a.face = await faceOf(u, a.canvas, { cutout: a.cutout }).catch(() => null);
            arts.set(u, a);
        }
    }));

    // belt pictures (Buffers from title_images), trimmed the same way as renders
    for (const m of data.matches) {
        if (!m?.titleImage || arts.has(m.titleImage)) continue;
        const img = await require('@napi-rs/canvas').loadImage(m.titleImage).catch(() => null);
        if (img) arts.set(m.titleImage, prepare(img));
    }

    const small = await asset(th.logo);
    for (let i = 0; i < n; i++) {
        const m = data.matches[i];
        if (!m) continue;
        await drawMatch(ctx, m, HEAD + i * (PH + GAP), PH, th, arts, small, rand);
    }

    return canvas.toBuffer('image/png');
}

module.exports = { renderTvCard, THEME, prepare, drawWrestler, _unflatten: unflatten };
