// 4.4: the extras a match on the card can have, besides the belt and stipulation.
// They show where the stipulation goes (so the card itself looks the same):
//   ⭐ Main event (one per division) · 🎯 Championship eliminator (the winner becomes #1 contender)
//   📣 Open challenge · 🧑‍⚖️ Special guest referee / enforcer / manager (any wrestler)

const GUEST_ROLES = {
    referee: { label: 'Special Guest Referee', short: 'Guest Ref', emoji: '🧑‍⚖️' },
    enforcer: { label: 'Special Enforcer', short: 'Enforcer', emoji: '🛡' },
    manager: { label: 'Special Guest Manager', short: 'Guest Manager', emoji: '🎩' }
};

// 4.4: silly, crazy stipulations for heated rivalries (staff can still type their own)
const FUN_STIPULATIONS = [
    'Food Fight', 'Pillow Fight', 'Kiss My Feet Match', 'Loser Wears a Dress', 'Dog Collar Match', 'Hair vs Hair',
    'Mask vs Mask', 'Loser Eats Dog Food', 'Lumberjack Match', 'Parking Lot Brawl', 'Hardcore Lunch Room',
    'Tuxedo Match', 'Loser Becomes Winner\'s Butler', 'Pie Eating Contest',
    'Dance Off', 'Arm Wrestling Contest', 'Loser Must Say "I Love You"', 'Thumbtack Match', 'Inflatable Match',
    'Dumpster Match', 'Loser Leaves the Group Chat', 'Mystery Partner', 'Trash Can Only', 'Wrestle in Your Pajamas'
];

function read(x) {
    if (!x) return {};
    if (typeof x === 'string') { try { return JSON.parse(x) || {}; } catch (_) { return {}; } }
    return x;
}

/** Nothing set → null, so empty extras aren't stored. */
function clean(x) {
    const e = read(x);
    const out = {};
    if (e.main) out.main = true;
    if (e.oc) out.oc = true;
    if (e.elim) out.elim = true;
    if (e.guest && GUEST_ROLES[e.guest.role] && e.guest.id) out.guest = { role: e.guest.role, id: String(e.guest.id), name: String(e.guest.name || 'TBD') };
    return Object.keys(out).length ? out : null;
}

/**
 * The text that goes where the stipulation is shown. contenderTitle = the #1 contender title's name (if any).
 * Order: MAIN EVENT · eliminator/#1 contender · stipulation · open challenge · guest role.
 */
function line(m, contenderTitle = null, { short = false } = {}) {
    const e = read(m.extras);
    const bits = [];
    // short = the card picture, where space is tight
    const elimName = short ? String(contenderTitle || '').replace(/\s*Championship$/i, '') || 'Title' : contenderTitle || 'Championship';
    if (e.main) bits.push('Main Event');
    if (m.contender_title_id) bits.push(e.elim ? `${elimName} Eliminator` : `#1 Contender: ${contenderTitle || 'title'}`);
    if (m.stipulation) bits.push(m.stipulation);
    if (e.oc) bits.push('Open Challenge');
    if (e.guest) bits.push(`${(short ? GUEST_ROLES[e.guest.role]?.short : GUEST_ROLES[e.guest.role]?.label) || 'Special Guest'}: ${e.guest.name}`);
    return bits.join(' · ') || null;
}

/** Short emoji text for plain-text running orders (staff screens, pings). */
function tags(m) {
    const e = read(m.extras);
    const bits = [];
    if (e.main) bits.push('⭐ Main event');
    if (e.oc) bits.push('📣 Open challenge');
    if (e.guest) bits.push(`${GUEST_ROLES[e.guest.role]?.emoji || '🧑‍⚖️'} ${GUEST_ROLES[e.guest.role]?.label || 'Guest'}: ${e.guest.name}`);
    return bits.length ? ` · ${bits.join(' · ')}` : '';
}

module.exports = { GUEST_ROLES, FUN_STIPULATIONS, read, clean, line, tags };
