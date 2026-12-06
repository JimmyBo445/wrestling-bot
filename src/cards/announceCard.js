// 4.6: big "#ANDNEW / #ANDSTILL / #1 CONTENDER" graphics, in the style of TV title-change graphics:
// the phrase repeated across the background, the champion's render big in the middle, sparks and light rays in
// the show's colour, a gold belt plate, a huge chrome headline and the title + name in a band at the bottom.
// Everything is drawn here (no AI, no logos): the only pictures are the wrestlers' own uploaded renders.
const path = require('path');
const fs = require('fs');
const { createCanvas, GlobalFonts, loadImage } = require('@napi-rs/canvas');
const { loadArt } = require('./common');
const { faceOf } = require('./faceFrame');

const W = 1080, H = 1350;
const FONT_DIR = path.join(__dirname, '..', '..', 'assets', 'fonts');
for (const [file, family] of [['Anton-Regular.ttf', 'Anton'], ['BebasNeue-Regular.ttf', 'Bebas Neue'], ['Oswald-Variable.ttf', 'Oswald']]) {
    const p = path.join(FONT_DIR, file);
    if (fs.existsSync(p)) GlobalFonts.registerFromPath(p, family);
}
// the official FNLW logo (purple and gold banner), loaded once
const LOGO_PATH = path.join(__dirname, '..', '..', 'assets', 'brand', 'fnlw-logo.png');
let logoP = null;
const logo = () => (logoP ||= fs.existsSync(LOGO_PATH) ? loadImage(LOGO_PATH).catch(() => null) : Promise.resolve(null));
const HEAVY = (s) => `${s}px Anton, Impact, "DejaVu Sans", sans-serif`;
const COND = (s, w = 700) => `${w} ${s}px Oswald, "Bebas Neue", Anton, "DejaVu Sans", sans-serif`;

// colours per show: [deep, main, bright]
const THEMES = {
    raw: ['#2a0306', '#c3121c', '#ff4a3d'],
    smackdown: ['#020b2e', '#1347c9', '#4fa3ff'],
    luchaderpy: ['#1a0533', '#7a22c9', '#d08bff'],
    ple: ['#17130a', '#d8c08a', '#ffffff'], // PLEs / PPVs: white and gold
    default: ['#0d0d14', '#6b2bd1', '#c79bff']
};
const KIND = {
    new: { head: 'AND NEW!', bg: 'AND NEW! ' },
    still: { head: 'AND STILL!', bg: 'AND STILL! ' },
    contender: { head: '#1 CONTENDER', bg: '#1 CONTENDER ' }
};

// the same "random" sparks every time for the same name, so a re-post looks identical
function rng(seed) {
    let s = 0;
    for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
    return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function background(ctx, t, rand, kind) {
    // deep base with a glow behind the wrestler
    ctx.fillStyle = t[0];
    ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(W / 2, H * 0.42, 40, W / 2, H * 0.42, W * 0.9);
    g.addColorStop(0, t[2]); g.addColorStop(0.25, t[1]); g.addColorStop(1, t[0]);
    if (t === THEMES.ple) { g.addColorStop(0.12, '#ffffff'); }
    ctx.globalAlpha = 0.95; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
    // light rays from behind the wrestler
    ctx.save();
    ctx.translate(W / 2, H * 0.4);
    for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2 + rand() * 0.05;
        ctx.rotate(Math.PI * 2 / 28);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W * 1.2, -20 - rand() * 30); ctx.lineTo(W * 1.2, 20 + rand() * 30); ctx.closePath();
        ctx.fillStyle = `rgba(255,255,255,${0.025 + rand() * 0.04})`; ctx.fill();
        void a;
    }
    ctx.restore();
    // the phrase repeated across the background, slanted (outlined rows with a few solid ones)
    ctx.save();
    ctx.translate(W / 2, H * 0.42); ctx.rotate(-0.06); ctx.translate(-W / 2, -H * 0.42);
    const rowH = 118;
    for (let r = -1; r < 10; r++) {
        const y = 40 + r * rowH;
        const solid = r === 1 || r === 4;
        ctx.font = HEAVY(solid ? 150 : 112);
        const text = KIND[kind].bg.repeat(6);
        const off = -((r * 173) % 400) - 60;
        ctx.lineWidth = 2.5;
        if (solid) { ctx.fillStyle = 'rgba(255,255,255,0.13)'; ctx.fillText(text, off, y + 120); }
        else { ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.strokeText(text, off, y + 100); }
    }
    ctx.restore();
    const v = ctx.createLinearGradient(0, 0, 0, 220);
    v.addColorStop(0, 'rgba(0,0,0,0.55)'); v.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, 220);
    // smoke at the bottom
    const s = ctx.createLinearGradient(0, H * 0.55, 0, H);
    s.addColorStop(0, 'rgba(0,0,0,0)'); s.addColorStop(0.55, 'rgba(0,0,0,0.65)'); s.addColorStop(1, 'rgba(0,0,0,0.95)');
    ctx.fillStyle = s; ctx.fillRect(0, H * 0.55, W, H * 0.45);
}

function sparks(ctx, t, rand, n = 140) {
    ctx.save();
    for (let i = 0; i < n; i++) {
        const x = rand() * W, y = H * 0.2 + rand() * H * 0.65;
        const r = 1 + rand() * 3.2;
        const hot = rand() > 0.35;
        ctx.shadowColor = hot ? '#ffb43a' : t[2]; ctx.shadowBlur = 10 + rand() * 14;
        ctx.fillStyle = hot ? `rgba(255,${150 + Math.floor(rand() * 90)},60,${0.55 + rand() * 0.45})` : 'rgba(255,255,255,0.8)';
        ctx.beginPath();
        if (rand() > 0.5) { ctx.ellipse(x, y, r * 3.2, r * 0.8, -0.6 + rand() * 0.4, 0, Math.PI * 2); } else ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
}

/** A gold belt plate drawn in code (centre plate + two side plates) with the title's initials. */
function beltPlate(ctx, cx, cy, scale, label, t) {
    const gold = (x0, y0, x1, y1) => {
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, '#fff3c2'); g.addColorStop(0.3, '#e8bf4a'); g.addColorStop(0.55, '#8a6410'); g.addColorStop(0.8, '#f5d77a'); g.addColorStop(1, '#a87b17');
        return g;
    };
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(scale, scale);
    ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 8;
    // strap
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.roundRect(-330, -34, 660, 68, 30); ctx.fill();
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    for (const side of [-1, 1]) {
        ctx.fillStyle = gold(side * 230, -60, side * 300, 60);
        ctx.beginPath(); ctx.roundRect(side * 265 - 52, -58, 104, 116, 18); ctx.fill();
        ctx.strokeStyle = '#5c420a'; ctx.lineWidth = 4; ctx.stroke();
        ctx.fillStyle = t[1]; ctx.beginPath(); ctx.arc(side * 265, 0, 30, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#fff3c2'; ctx.lineWidth = 3; ctx.stroke();
    }
    // centre plate: an octagon
    ctx.beginPath();
    const R = 140, k = 0.42;
    const pts = [[-R * k, -R], [R * k, -R], [R, -R * k], [R, R * k], [R * k, R], [-R * k, R], [-R, R * k], [-R, -R * k]];
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * 1.25, y * 0.85) : ctx.moveTo(x * 1.25, y * 0.85)));
    ctx.closePath();
    ctx.fillStyle = gold(-170, -120, 170, 120); ctx.fill();
    ctx.strokeStyle = '#5c420a'; ctx.lineWidth = 6; ctx.stroke();
    ctx.beginPath(); ctx.ellipse(0, 0, 112, 78, 0, 0, Math.PI * 2); ctx.fillStyle = '#1a1206'; ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = '#f5d77a'; ctx.stroke();
    ctx.fillStyle = gold(-80, -40, 80, 40); ctx.font = HEAVY(84); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, 6);
    ctx.restore();
}

/** Huge chrome headline with a dark outline, inner shine and a coloured glow. */
function chrome(ctx, text, cx, baseline, maxW, size, t) {
    let s = size;
    ctx.font = HEAVY(s);
    while (ctx.measureText(text).width > maxW && s > 60) { s -= 4; ctx.font = HEAVY(s); }
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.save();
    ctx.shadowColor = t[2]; ctx.shadowBlur = 40;
    ctx.lineJoin = 'round'; ctx.lineWidth = 22; ctx.strokeStyle = '#05050a'; ctx.strokeText(text, cx, baseline);
    ctx.restore();
    const g = ctx.createLinearGradient(0, baseline - s * 0.8, 0, baseline);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.42, '#d9dde6'); g.addColorStop(0.5, '#7d8494'); g.addColorStop(0.58, '#eef1f6'); g.addColorStop(1, '#9aa2b3');
    ctx.fillStyle = g; ctx.fillText(text, cx, baseline);
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.strokeText(text, cx, baseline);
    return s;
}

function shrink(ctx, text, maxW, size, fontFn) {
    let s = size;
    ctx.font = fontFn(s);
    while (ctx.measureText(text).width > maxW && s > 20) { s -= 2; ctx.font = fontFn(s); }
    return s;
}

/**
 * data: { kind: 'new'|'still'|'contender', theme: 'raw'|'smackdown'|'luchaderpy'|'ple', titleName, names: [..],
 *         imageUrls: [..] (same order), event (PLE / show name, optional), league ('FNLW'),
 *         beltImage (optional Buffer: the title's uploaded belt picture instead of the drawn plate) }
 */
async function renderAnnounceCard(data) {
    const t = THEMES[data.theme] || THEMES.default;
    const kind = KIND[data.kind] ? data.kind : 'new';
    const rand = rng(`${data.names.join('&')}:${data.titleName}:${kind}`);
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');
    background(ctx, t, rand, kind);
    sparks(ctx, t, rand, 90);

    // the champion(s)
    // same face-based sizing as the TV cards (required here to avoid a load-order loop)
    const { prepare, drawWrestler } = require('./tvCard');
    const imgs = await Promise.all((data.imageUrls || []).map(async (u) => {
        const img = u ? await loadArt(u).catch(() => null) : null;
        if (!img) return null;
        const a = prepare(img);
        a.face = await faceOf(u, a.canvas, { cutout: a.cutout }).catch(() => null);
        return a;
    }));
    const n = Math.max(1, Math.min(3, (data.imageUrls || []).length || data.names.length));
    const top = 150, h = 820;
    const w = n === 1 ? 760 : n === 2 ? 520 : 380;
    const gap = n === 1 ? 0 : -60;
    const total = n * w + (n - 1) * gap;
    const faceH = n === 1 ? 235 : n === 2 ? 180 : 140;
    for (let i = 0; i < n; i++) {
        const x = (W - total) / 2 + i * (w + gap);
        drawWrestler(ctx, imgs[i] || null, x, top, w, h, { deep: t[0] }, { faceH, clip: [0, 0, W, top + h] });
    }
    const fade = ctx.createLinearGradient(0, top + h * 0.7, 0, top + h);
    fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,0.85)');
    ctx.fillStyle = fade; ctx.fillRect(0, top + h * 0.7, W, h * 0.3);
    sparks(ctx, t, rand, 50);

    // top corners: league + show/event
    ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 16;
    const L = await logo();
    if (L) ctx.drawImage(L, 30, 26, 300, 300 * L.height / L.width);
    else { ctx.font = HEAVY(64); ctx.fillStyle = '#fff'; ctx.fillText(data.league || 'FNLW', 44, 34); }
    if (data.event) {
        ctx.textAlign = 'right'; ctx.fillStyle = '#fff';
        const s = shrink(ctx, data.event.toUpperCase(), 520, 44, (x) => COND(x));
        ctx.font = COND(s); ctx.fillText(data.event.toUpperCase(), W - 44, 44);
    }
    ctx.shadowBlur = 0;

    // belt, headline, title and names
    const words = String(data.titleName || 'FNLW').replace(/\b(championship|champion|title|the|of)\b/gi, '').replace(/['’]s\b/g, '').trim().split(/\s+/).filter(Boolean);
    const initials = (words.length > 1 ? words.map((x) => x[0]).join('').slice(0, 3) : (words[0] || 'FNLW').slice(0, 2)).toUpperCase();
    // a burst of fire / light behind the belt
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [rad, sx, sy, a] of [[560, 1.7, 0.36, 0.9], [300, 1.4, 0.5, 0.9], [140, 1.6, 0.6, 1]]) {
        const burst = ctx.createRadialGradient(W / 2, 860, 4, W / 2, 860, rad);
        burst.addColorStop(0, `rgba(255,240,190,${a})`); burst.addColorStop(0.3, `rgba(255,140,30,${a * 0.8})`); burst.addColorStop(0.7, `rgba(200,40,10,${a * 0.35})`); burst.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.save(); ctx.translate(W / 2, 860); ctx.scale(sx, sy); ctx.translate(-W / 2, -860);
        ctx.fillStyle = burst; ctx.fillRect(0, 0, W, H * 2); ctx.restore();
    }
    // flame licks along the burst
    for (let i = 0; i < 26; i++) {
        const x = W * 0.08 + rand() * W * 0.84, y = 830 + rand() * 70, len = 40 + rand() * 120;
        const fl = ctx.createLinearGradient(x, y, x, y - len);
        fl.addColorStop(0, 'rgba(255,170,40,0.55)'); fl.addColorStop(1, 'rgba(255,60,0,0)');
        ctx.fillStyle = fl; ctx.beginPath(); ctx.moveTo(x - 14, y); ctx.quadraticCurveTo(x + (rand() - 0.5) * 40, y - len * 0.6, x + (rand() - 0.5) * 20, y - len); ctx.quadraticCurveTo(x + 10, y - len * 0.4, x + 14, y); ctx.fill();
    }
    ctx.restore();
    sparks(ctx, t, rand, 40);
    if (kind !== 'contender') {
        // a real belt picture if staff uploaded one (fit into the belt's spot), otherwise the drawn gold plate
        let belt = null;
        if (data.beltImage) {
            const b = await require('@napi-rs/canvas').loadImage(data.beltImage).catch(() => null);
            if (b) belt = require('./tvCard').prepare(b).canvas;
        }
        if (belt) {
            const sc = Math.min(700 / belt.width, 300 / belt.height);
            const bw = belt.width * sc, bh = belt.height * sc;
            ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = 30;
            ctx.drawImage(belt, W / 2 - bw / 2, 846 - bh / 2, bw, bh); ctx.restore();
        } else beltPlate(ctx, W / 2, 846, 0.92, initials, t);
    }
    chrome(ctx, KIND[kind].head, W / 2, 1160, W - 40, 236, t);

    // title in gold, names in white (tag teams: "A & B")
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const title = (kind === 'contender' ? `#1 contender for the ${data.titleName}` : data.titleName || '').toUpperCase();
    let s = shrink(ctx, title, W - 120, 54, (x) => COND(x, 700));
    const gg = ctx.createLinearGradient(0, 1190, 0, 1240);
    gg.addColorStop(0, '#fff1b8'); gg.addColorStop(0.5, '#e8bf4a'); gg.addColorStop(1, '#b8871f');
    ctx.fillStyle = gg; ctx.font = COND(s, 700);
    ctx.save(); ctx.transform(1, 0, -0.18, 1, 0, 0); ctx.fillText(title, W / 2 + 1225 * 0.18, 1225); ctx.restore();
    const who = data.names.join(' & ').toUpperCase();
    s = shrink(ctx, who, W - 100, 92, (x) => COND(x, 700));
    ctx.font = COND(s, 700); ctx.fillStyle = '#fff'; ctx.shadowColor = t[1]; ctx.shadowBlur = 24;
    ctx.save(); ctx.transform(1, 0, -0.18, 1, 0, 0); ctx.fillText(who, W / 2 + 1318 * 0.18, 1318); ctx.restore();
    ctx.shadowBlur = 0;
    return canvas.toBuffer('image/png');
}

module.exports = { renderAnnounceCard, THEMES };
