// 4.9: "Tale of the tape" fight poster for @FNLW Cody vs Seth. Stats only (never a prediction).
const path = require('path');
const fs = require('fs');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { loadArt } = require('./common');
const { faceOf } = require('./faceFrame');
const tv = require('./tvCard'); // fonts + prepare + drawWrestler

const W = 1080, H = 1350;
const HEAVY = (s) => `${s}px Anton, Impact, "DejaVu Sans", sans-serif`;
const COND = (s, w = 700) => `${w} ${s}px Oswald, Anton, "DejaVu Sans", sans-serif`;
const BRAND = path.join(__dirname, '..', '..', 'assets', 'brand');
const SIDES = [{ main: '#d0101b', deep: '#2a0204', hot: '#ff5a5a' }, { main: '#1554e0', deep: '#020a2a', hot: '#5ab0ff' }];

function shrink(ctx, text, maxW, size, fn, min = 12) {
    let s = size; ctx.font = fn(s);
    while (ctx.measureText(text).width > maxW && s > min) { s -= 1; ctx.font = fn(s); }
    return s;
}

async function art(url) {
    if (!url) return null;
    const img = await loadArt(url).catch(() => null);
    if (!img) return null;
    const a = tv.prepare(img);
    a.face = await faceOf(url, a.canvas, { cutout: a.cutout }).catch(() => null);
    return a;
}

/**
 * data: { a, b, h2h: { a, b, n } } where a/b = { name, imageUrl, overall, w, l, streak, reigns, current, legacy, finisher }
 */
async function renderTapePoster(data) {
    const c = createCanvas(W, H), ctx = c.getContext('2d');
    // split background: red left, blue right, with a diagonal seam
    for (const [i, s] of SIDES.entries()) {
        ctx.save();
        ctx.beginPath();
        if (i === 0) { ctx.moveTo(0, 0); ctx.lineTo(W * 0.58, 0); ctx.lineTo(W * 0.42, H); ctx.lineTo(0, H); }
        else { ctx.moveTo(W * 0.58, 0); ctx.lineTo(W, 0); ctx.lineTo(W, H); ctx.lineTo(W * 0.42, H); }
        ctx.closePath(); ctx.clip();
        const g = ctx.createRadialGradient(i ? W * 0.78 : W * 0.22, H * 0.3, 40, i ? W * 0.78 : W * 0.22, H * 0.35, H * 0.8);
        g.addColorStop(0, s.main); g.addColorStop(0.5, s.deep); g.addColorStop(1, '#050507');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'lighter';
        for (let k = 0; k < 7; k++) { // light rays
            ctx.fillStyle = 'rgba(255,255,255,0.035)';
            const x0 = (i ? W * 0.78 : W * 0.22);
            ctx.beginPath(); ctx.moveTo(x0, -40); ctx.lineTo(x0 - 380 + k * 120, H * 0.6); ctx.lineTo(x0 - 330 + k * 120, H * 0.6); ctx.closePath(); ctx.fill();
        }
        ctx.restore();
    }
    // gold seam
    ctx.save(); ctx.strokeStyle = '#f3cf63'; ctx.lineWidth = 8; ctx.shadowColor = '#f3cf63'; ctx.shadowBlur = 24;
    ctx.beginPath(); ctx.moveTo(W * 0.58, 0); ctx.lineTo(W * 0.42, H); ctx.stroke(); ctx.restore();

    // renders, one per side, facing the middle
    const [A, B] = await Promise.all([art(data.a.imageUrl), art(data.b.imageUrl)]);
    tv.drawWrestler(ctx, A, -40, 170, W * 0.62, 600, { deep: SIDES[0].deep }, { faceH: 150, clip: [0, 0, W * 0.5, 780] });
    tv.drawWrestler(ctx, B, W * 0.42, 170, W * 0.62, 600, { deep: SIDES[1].deep }, { faceH: 150, clip: [W * 0.5, 0, W * 0.5, 780] });
    const fade = ctx.createLinearGradient(0, 600, 0, 790); fade.addColorStop(0, 'rgba(5,5,8,0)'); fade.addColorStop(1, 'rgba(5,5,8,0.96)');
    ctx.fillStyle = fade; ctx.fillRect(0, 600, W, 190);

    // headline
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.font = `italic ${HEAVY(92)}`; ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.strokeText('TALE OF THE TAPE', W / 2, 120);
    const hg = ctx.createLinearGradient(0, 40, 0, 120); hg.addColorStop(0, '#ffffff'); hg.addColorStop(0.5, '#c9d1da'); hg.addColorStop(0.55, '#7d8690'); hg.addColorStop(1, '#eef1f5');
    ctx.fillStyle = hg; ctx.fillText('TALE OF THE TAPE', W / 2, 120);
    ctx.restore();
    const logoPath = path.join(BRAND, 'fnlw-logo.png');
    if (fs.existsSync(logoPath)) { const lg = await loadImage(logoPath); const lw = 170, lh = lg.height * lw / lg.width; ctx.drawImage(lg, W / 2 - lw / 2, 138, lw, lh); }

    // VS
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `italic ${HEAVY(150)}`;
    ctx.lineWidth = 12; ctx.strokeStyle = '#000'; ctx.strokeText('VS', W / 2, 560);
    ctx.fillStyle = '#f3cf63'; ctx.shadowColor = 'rgba(243,207,99,0.8)'; ctx.shadowBlur = 30; ctx.fillText('VS', W / 2, 560);
    ctx.restore();

    // name strips
    for (const [i, who] of [data.a, data.b].entries()) {
        const name = String(who.name || '').toUpperCase();
        const x = i ? W / 2 + 20 : 40, w = W / 2 - 60, y = 745;
        ctx.save();
        ctx.fillStyle = SIDES[i].main; ctx.beginPath(); ctx.moveTo(x + 14, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w - 14, y + 62); ctx.lineTo(x, y + 62); ctx.closePath(); ctx.fill();
        const s = shrink(ctx, name, w - 40, 46, (z) => COND(z, 700), 18);
        ctx.font = COND(s, 700); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(name, x + w / 2, y + 33);
        ctx.restore();
    }

    // the stat rows: left value · LABEL · right value (better one in gold)
    const pct = (x) => (x.w + x.l ? Math.round((x.w / (x.w + x.l)) * 100) : null);
    const rows = [
        ['OVERALL', data.a.overall ?? '—', data.b.overall ?? '—', 'high'],
        ['RECORD', `${data.a.w}-${data.a.l}`, `${data.b.w}-${data.b.l}`, null],
        ['WIN %', pct(data.a) === null ? '—' : `${pct(data.a)}%`, pct(data.b) === null ? '—' : `${pct(data.b)}%`, 'high'],
        ['STREAK', data.a.streak || '—', data.b.streak || '—', null],
        ['TITLE REIGNS', data.a.reigns, data.b.reigns, 'high'],
        ['CHAMPION NOW', data.a.current || '—', data.b.current || '—', null],
        ['LEGACY', data.a.legacy, data.b.legacy, 'high'],
        ['FINISHER', data.a.finisher || '—', data.b.finisher || '—', null],
        ['HEAD TO HEAD', data.h2h.n ? data.h2h.a : '—', data.h2h.n ? data.h2h.b : '—', 'high']
    ];
    let y = 838;
    const rowH = 50;
    rows.forEach(([label, l, r, rule], k) => {
        ctx.save();
        ctx.fillStyle = k % 2 ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.08)'; ctx.fillRect(40, y, W - 80, rowH - 6);
        const num = (v) => (typeof v === 'number' ? v : parseFloat(String(v)));
        let lw = false, rw = false;
        if (rule === 'high' && Number.isFinite(num(l)) && Number.isFinite(num(r)) && num(l) !== num(r)) { lw = num(l) > num(r); rw = !lw; }
        ctx.textBaseline = 'middle';
        ctx.font = COND(24, 700); ctx.fillStyle = '#9aa1ab'; ctx.textAlign = 'center'; ctx.fillText(label, W / 2, y + rowH / 2 - 3);
        for (const [v, x, align, win] of [[l, W / 2 - 150, 'right', lw], [r, W / 2 + 150, 'left', rw]]) {
            const t = String(v);
            const s = shrink(ctx, t, 300, 34, (z) => COND(z, 700), 16);
            ctx.font = COND(s, 700); ctx.textAlign = align; ctx.fillStyle = win ? '#f3cf63' : '#ffffff'; ctx.fillText(t, x, y + rowH / 2 - 3);
        }
        ctx.restore();
        y += rowH;
    });
    ctx.save(); ctx.font = COND(22, 500); ctx.fillStyle = '#7c838d'; ctx.textAlign = 'center';
    ctx.fillText('STATS ONLY · YOU DECIDE THE REST IN THE RING', W / 2, H - 22); ctx.restore();
    return c.toBuffer('image/png');
}

module.exports = { renderTapePoster };
