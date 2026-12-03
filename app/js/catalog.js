// Model catalog: whole brands of 3D models from one line per generation (tier 2), plus generic stand-ins (tier 1).
//
// Tiers, as car.js resolves a car whose template is 'auto' (resolveAuto):
//   3. a hand-built TEMPLATES entry in car.js whose `info` matches the car's make, model (and trim), year and body;
//   2. a generation row from app/js/models/<brand>.js that matches make + model (or an alias) + year, in the car's body style;
//   1. a generic body (GENERIC below) in the car's body style, with the brand's look and, after a VIN lookup, the car's real drivetrain
//      and engine (car.shape, from NHTSA's vPIC decoder through /api/vehicle/vin).
//
// A generation row (positional, to keep the data files short):
//   [model, gen, from, to, bodies, wheelbase, length, width, height, layout, engines, extra?]
//   model     name as people write it ('A4', '3 Series', 'Silverado 1500')
//   gen       generation code ('B5', 'E46', 'GMT800')
//   from, to  model years (to = 2026 for a current model)
//   bodies    space-separated BODY keys, optionally with the maker's name: 'sedan wagon:Avant conv:Cabriolet' (_ = space);
//             a hatchback named Sportback / Gran Coupe / Gran Turismo / Fastback / Coupe is built as a fastback
//   wheelbase, length, width, height   mm, the maker's figures (width without mirrors)
//   layout    LAYOUTS key; 'fwd/awdt' = front drive with all-wheel drive available (the first is the default)
//   engines   '|'-separated engine labels, the usual one first ('1.8L I4 turbo|2.8L V6'); I/V/W/VR/H + cylinders and
//             'turbo' / TFSI / TDI / TSI are read from the label to build the engine
//   extra     { a: alias regex (tested on the lower-case model text), any build parameter (spoiler, hoodScoop, cladding, grille,
//             rearBrakes…), <body key>: { parameters for that body only } }
// Everything else (overhangs, hood, roof and deck heights, glass angles, wheel size…) is worked out in derive() from those numbers,
// the body style, the layout and the era. A brand file's look(year, style, layout) sets grille, bumpers, ignition, brakes and colours.

import AUDI from './models/audi.js';
import BMW from './models/bmw.js';
import BUICK from './models/buick.js';
import CADILLAC from './models/cadillac.js';
import CHEVROLET from './models/chevrolet.js';
import GMC from './models/gmc.js';
import MERCEDES from './models/mercedes.js';
import PONTIAC from './models/pontiac.js';
import SUBARU from './models/subaru.js';
import VOLKSWAGEN from './models/volkswagen.js';

export const BRANDS = [AUDI, BMW, BUICK, CADILLAC, CHEVROLET, GMC, MERCEDES, PONTIAC, SUBARU, VOLKSWAGEN];

export const BODY = {
  sedan: { style: 'sedan', doors: 4, name: 'Sedan' },
  coupe: { style: 'coupe', doors: 2, name: 'Coupe' },
  conv: { style: 'convertible', doors: 2, name: 'Convertible' },
  hatch3: { style: 'hatchback', doors: 2, name: '3-door hatchback' },
  hatch5: { style: 'hatchback', doors: 4, name: '5-door hatchback' },
  wagon: { style: 'wagon', doors: 4, name: 'Wagon' },
  suv: { style: 'suv', doors: 4, name: 'SUV' },
  pickup2: { style: 'pickup', doors: 2, name: 'Regular cab pickup' },
  pickup4: { style: 'pickup', doors: 4, name: 'Crew cab pickup' },
  van: { style: 'van', doors: 4, name: 'Van' },
};

// drivetrain / chassis presets
const fwd = { drive: 'fwd', engineMount: 'transverse', frontSusp: 'strut', rearSusp: 'beam', steering: 'rack', frame: 'unibody', fuelTank: 'ahead' };
const rwd = { drive: 'rwd', engineMount: 'longitudinal', frontSusp: 'strut', rearSusp: 'independent', steering: 'rack', frame: 'unibody', fuelTank: 'ahead' };
const truck = { drive: '4x4', engineMount: 'longitudinal', frontSusp: 'sla', rearSusp: 'leaf', steering: 'box', frame: 'ladder', fuelTank: 'ahead' };
export const LAYOUTS = {
  fwd,                                                                   // transverse FWD, twist beam rear
  fwdi: { ...fwd, rearSusp: 'independent' },                             // transverse FWD, independent rear
  awdt: { ...fwd, drive: 'awd', rearSusp: 'independent' },               // transverse AWD (Haldex, 4Motion, GM AWD crossovers)
  fwdl: { ...fwd, engineMount: 'longitudinal', frontSusp: 'sla' },       // Audi: engine ahead of the front axle, FWD
  awdl: { ...fwd, drive: 'awd', engineMount: 'longitudinal', frontSusp: 'sla', rearSusp: 'independent' },   // Audi quattro
  boxer: { ...fwd, drive: 'awd', engineMount: 'longitudinal', engine: 'boxer', rearSusp: 'strut' },        // Subaru symmetrical AWD
  rwd,                                                                   // unibody RWD, struts in front (BMW)
  awdr: { ...rwd, drive: 'awd' },                                        // BMW xDrive
  rwds: { ...rwd, frontSusp: 'sla' },                                    // unibody RWD with control arms (Mercedes, Cadillac, Camaro)
  awds: { ...rwd, frontSusp: 'sla', drive: 'awd' },                      // Mercedes 4MATIC, Cadillac AWD
  rwdl: { ...rwd, frontSusp: 'sla', rearSusp: 'solid', steering: 'box', frame: 'ladder', fuelTank: 'behind' },   // GM B/D-body
  rwdf: { ...rwd, frontSusp: 'sla', rearSusp: 'solid' },                 // GM F-body / unibody live axle
  rear: { ...rwd, engineMount: 'mid', frontSusp: 'sla', rearSusp: 'independent', fuelTank: 'ahead' },   // mid-engine (R8, C8)
  truck,                                                                 // body-on-frame pickup, leaf springs, 4x4 (2WD offered too)
  truckr: { ...truck, steering: 'rack' },                                // newer pickups (rack steering)
  suvf: { ...truck, rearSusp: 'solid' },                                 // body-on-frame SUV, coil live axle
  suvi: { ...truck, rearSusp: 'independent', steering: 'rack' },         // body-on-frame SUV, independent rear
  vanr: { ...truck, drive: 'rwd' },                                      // full-size RWD van
};
// share of the overhang ahead of the front axle, hood length as a share of the body length
const FRONT = { fwd: 0.52, fwdi: 0.52, awdt: 0.52, fwdl: 0.56, awdl: 0.56, boxer: 0.5, rwd: 0.45, awdr: 0.45, rwds: 0.45, awds: 0.45,
  rwdl: 0.45, rwdf: 0.47, rear: 0.42, truck: 0.42, truckr: 0.42, suvf: 0.44, suvi: 0.44, vanr: 0.4 };
const HOOD = { fwd: 0.265, fwdi: 0.27, awdt: 0.27, fwdl: 0.32, awdl: 0.32, boxer: 0.27, rwd: 0.32, awdr: 0.32, rwds: 0.32, awds: 0.32,
  rwdl: 0.3, rwdf: 0.34, rear: 0.24, truck: 0.3, truckr: 0.3, suvf: 0.27, suvi: 0.27, vanr: 0.2 };

// tier 1: generic bodies (mm) for cars the catalog doesn't know
const GENERIC = {
  sedan: [2750, 4800, 1820, 1450, 'fwdi'], coupe: [2700, 4600, 1820, 1370, 'rwd'], conv: [2600, 4450, 1800, 1340, 'rwd'],
  hatch3: [2550, 4150, 1760, 1440, 'fwd'], hatch5: [2620, 4350, 1790, 1460, 'fwd'], wagon: [2750, 4750, 1810, 1480, 'fwdi'],
  suv: [2800, 4750, 1900, 1720, 'awdt'], pickup2: [3400, 5350, 2010, 1880, 'truck'], pickup4: [3750, 5880, 2030, 1910, 'truck'],
  van: [3050, 5150, 1990, 1760, 'fwdi'],
};

export const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const slug = s => norm(s).replace(/ /g, '-');
const MAKE_ALIAS = { chevy: 'chevrolet', vw: 'volkswagen', mercedes: 'mercedes-benz', 'mercedes benz': 'mercedes-benz', benz: 'mercedes-benz', mb: 'mercedes-benz' };
export const canonMake = m => { const n = norm(m); return MAKE_ALIAS[n] || n.replace(/ /g, '-'); };
const BRAND_BY_MAKE = Object.fromEntries(BRANDS.map(b => [canonMake(b.make), b]));
export const brandFor = make => BRAND_BY_MAKE[canonMake(make)] || null;

/** engine label → build parameters (configuration, cylinders, turbo) */
export function parseEngine(label) {
  const s = ` ${String(label || '').toUpperCase()} `;
  let engine = 'inline', cylinders = 4, m;
  if ((m = s.match(/[\s(](?:VR|W|V)(\d{1,2})\b/))) { engine = 'v'; cylinders = +m[1]; }
  else if ((m = s.match(/[\s(](?:H|FLAT[- ]?)(\d)\b/))) { engine = 'boxer'; cylinders = +m[1]; }
  else if ((m = s.match(/[\s(](?:I|L|INLINE[- ]?|STRAIGHT[- ]?)(\d)\b/))) { cylinders = +m[1]; }
  else if ((m = s.match(/\b(\d{1,2}) ?CYL/))) { cylinders = +m[1]; if (cylinders >= 8) engine = 'v'; }
  if (engine === 'v') cylinders = Math.min(8, Math.max(6, cylinders));      // V10 / V12 / W12 are drawn as a V8
  else if (engine === 'boxer') cylinders = cylinders >= 6 ? 6 : 4;
  else cylinders = Math.max(3, Math.min(6, cylinders));
  const turbo = /TURBO|TFSI|TDI|\bTSI\b|\bT\b|\d\.\dT\b|ECOBOOST|BITURBO|\bTT\b/.test(s) && !/SUPERCHARG/.test(s);
  return { engine, cylinders, turbo, exhaust: cylinders >= 8 ? 'dual' : 'single' };
}

const rad = d => d * Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r3 = v => Math.round(v * 1000) / 1000;

/** build parameters for one body of one generation (also used for the generic bodies) */
function derive(brand, row, tok, name = '') {
  const [model, gen, from, to, , wb, len, wid, hgt, layoutSpec, engines = '', x = {}] = row;
  const body = BODY[tok], style = body.style;
  const lays = layoutSpec.split('/'), lk = lays[0], lay = LAYOUTS[lk];
  const eng = parseEngine(String(engines).split('|')[0]);
  const P = { ...lay, ...(lay.engine ? {} : eng), ...(lay.engine === 'boxer' ? { cylinders: eng.cylinders, turbo: eng.turbo, exhaust: eng.exhaust } : {}) };
  const truckish = style === 'pickup', suv = style === 'suv', van = style === 'van', tall = truckish || suv || van;
  const lift = ['hatchback', 'wagon', 'suv', 'van'].includes(style);
  const look = { ignition: from < 1996 ? 'distributor' : 'coils', frontBrakes: 'disc', rearBrakes: 'disc', bumpers: 'body', grille: 'black',
    wheels: 'alloy', fans: 2, ...(brand?.look?.(from, style, lk) || {}) };
  Object.assign(P, look, x, x[tok] || {});
  for (const k of Object.keys(BODY)) delete P[k];
  delete P.a;
  const W = wid / 1000, H = hgt / 1000, L = len / 1000, WB = wb / 1000;
  const old = from < 1996, modern = from >= 2005;
  const Lb = L - (P.bumpers === 'chrome' ? 0.32 : 0.24);
  const ov = Math.max(0.8, Lb - WB), fF = FRONT[lk] ?? 0.5;
  const S = {
    style, doors: body.doors,
    wheelbase: r3(WB), overhangF: r3(ov * fF), overhangR: r3(ov * (1 - fF)),
    width: r3(W - 0.01), track: r3(W * (truckish || van ? 0.84 : 0.86)), roofY: r3(H - 0.02),
  };
  S.wheelR = r3(truckish ? 0.385 + (modern ? 0.015 : 0) : suv ? 0.355 + (modern ? 0.02 : 0) : van ? 0.33
    : clamp(0.3 + 0.025 * (L - 4.2) + (modern ? 0.012 : 0), 0.29, 0.355));
  S.tireWidth = r3(clamp(0.185 + (W - 1.7) * 0.35 + (modern ? 0.02 : 0), 0.175, 0.285));
  S.rideHeight = r3(truckish ? 0.42 : suv ? (lk.startsWith('suv') ? 0.38 : 0.32) : van ? (lk === 'vanr' ? 0.36 : 0.27)
    : lk === 'rwdl' ? 0.29 : style === 'wagon' && P.cladding ? 0.25 : 0.22);
  // hood height as a share of the roof; low sports cars get a relatively taller hood so the engine stays under it
  S.hoodY = r3(S.roofY * (truckish ? 0.62 : suv ? (H < 1.66 ? 0.64 : 0.6) : van ? (lk === 'vanr' ? 0.6 : 0.55) : Math.max(0.66, 0.66 + (1.42 - H) * 0.6)));
  S.noseY = r3(S.hoodY - (truckish ? (old ? 0.04 : 0.07) : suv ? 0.12 : van ? 0.2 : old ? 0.12 : 0.18));
  S.beltY = r3(S.hoodY + 0.02);
  S.beltRise = old ? 0.025 : 0.05;
  S.hoodLen = r3(Math.max(0.85, Lb * (HOOD[lk] ?? 0.28)));
  S.deckY = r3(S.beltY + (lift ? 0.04 : 0.06));
  S.tailY = r3(S.deckY - 0.02);
  const era = from < 1990 ? [34, 32] : from < 2000 ? [31, 29] : from < 2010 ? [28, 26] : [26, 24];
  S.windshieldRake = era[0] - (style === 'coupe' || style === 'convertible' ? 2 : 0) + (truckish || van ? 6 : suv ? 4 : 0);
  S.backlightRake = style === 'coupe' || style === 'convertible' ? era[1] - 5 : style === 'sedan' ? era[1]
    : truckish ? 78 : style === 'hatchback' && FASTBACK.test(name) ? 24 : { hatchback: 55, wagon: 64, suv: 68, van: 70 }[style];
  S.roofLen = style === 'sedan' ? (old ? 0.4 : modern ? 0.32 : 0.36) * WB : (old ? 0.3 : 0.26) * WB;
  fit(S, tok);
  return { ...P, ...S, ...(x[tok] || {}), ...Object.fromEntries(Object.entries(x).filter(([k]) => !(k in BODY) && k !== 'a' && k in S)) };
}

// liftbacks shaped like a sedan / coupe: the hatch glass is nearly as flat as a coupe's rear window
const FASTBACK = /sportback|gran coupe|gran turismo|fastback|coupe/i;

/** keep the glass, roof, trunk and bed inside the body (what buildCar assumes) */
function fit(S, tok) {
  const xF = (S.wheelbase + S.overhangR - S.overhangF) / 2 - 0.13, xR = xF - S.wheelbase;
  const nose = xF + S.overhangF, tail = xR - S.overhangR;
  const topY = S.roofY - 0.01, lift = ['hatchback', 'wagon', 'suv', 'van'].includes(S.style);
  const wsTop = () => nose - S.hoodLen - 0.04 - (topY - S.hoodY - 0.025) / Math.tan(rad(S.windshieldRake));
  if (lift) {
    // roof from the windshield to the top of the hatch glass: at least 0.6 m (else steeper glass, then a shorter hood)
    for (let i = 0; i < 30; i++) {
      const roofRear = tail + 0.05 + (topY - S.deckY) / Math.tan(rad(S.backlightRake));
      if (wsTop() - roofRear >= 0.6) break;
      if (S.backlightRake < 80) S.backlightRake += 3; else S.hoodLen = r3(S.hoodLen - 0.05);
    }
  } else if (S.style === 'pickup') {
    // the cab ends where the bed starts: 6.5 ft bed on a regular cab, 5.8 ft on a crew cab
    const bed = tok === 'pickup2' ? 2.0 : 1.75;
    const blBotX = tail + bed + 0.08, roofRear = blBotX + (topY - S.beltY - 0.02) / Math.tan(rad(S.backlightRake));
    S.roofLen = r3(clamp(wsTop() - roofRear, 0.45, 2.2));
  } else {
    // trunk at least 0.35 m (coupe / convertible 0.3 m) behind the rear window
    const minDeck = S.style === 'sedan' ? 0.38 : 0.3;
    for (let i = 0; i < 30; i++) {
      const roofRear = wsTop() - S.roofLen, blBotX = roofRear - (topY - S.deckY) / Math.tan(rad(S.backlightRake));
      if (blBotX - tail >= minDeck) break;
      if (S.roofLen > 0.55) S.roofLen -= 0.05; else if (S.backlightRake < 45) S.backlightRake += 2; else S.hoodLen = r3(S.hoodLen - 0.05);
    }
  }
  S.roofLen = r3(S.roofLen);
}

/** text (model + trim) → BODY key it names, if any */
const BODY_WORDS = [
  [/\b(avant|wagon|estate|touring|sport ?wagen|variant|allroad|shooting brake|sports? tourer)\b/, 'wagon'],
  [/\b(cabrio|cabriolet|convertible|roadster|spyder|spider|volante|drop ?top)\b/, 'conv'],
  [/\b(crew|crew ?cab|double ?cab|extended|ext ?cab|quad ?cab|crewmax|club ?cab)\b/, 'pickup4'],
  [/\b(regular ?cab|reg ?cab|standard ?cab|single ?cab)\b/, 'pickup2'],
  [/\b(3 ?door|3dr|three door)\b/, 'hatch3'],
  [/\b(sportback|gran coupe|gran turismo|fastback|hatchback|hatch|5 ?door|5dr|liftback)\b/, 'hatch5'],
  [/\b(coupe|2 ?door|2dr)\b/, 'coupe'],
  [/\b(sedan|saloon|4 ?door|4dr)\b/, 'sedan'],
  [/\b(van|minivan|cargo)\b/, 'van'],
];
export function bodyFromText(t) {
  const s = norm(t);
  for (const [re, k] of BODY_WORDS) if (re.test(s)) return k;
  return '';
}
const DRIVE_WORDS = [[/\b(quattro|xdrive|ix|4matic|4motion|awd|all wheel|syncro|symmetrical)\b/, 'awd'], [/\b(4x4|4wd|z71|k ?\d{4}|4 wheel)\b/, '4x4'],
  [/\b(2wd|4x2|rwd|c ?\d{4}|sdrive)\b/, 'rwd'], [/\b(fwd|front wheel)\b/, 'fwd']];
export function driveFromText(t) {
  const s = norm(t);
  for (const [re, k] of DRIVE_WORDS) if (re.test(s)) return k;
  return '';
}

/** every generated template: { key: template } and an index per make for resolveAuto */
export function buildCatalog() {
  const templates = {}, index = {};
  for (const b of BRANDS) {
    const mk = canonMake(b.make);
    for (const row of b.models) {
      const [model, gen, from, to, bodies, , , , , layoutSpec, engines = '', x = {}] = row;
      const base = `${slug(b.make)}/${slug(model)}/${slug(gen)}`;
      const toks = String(bodies).split(/\s+/).filter(Boolean).map(t => {
        const [k, n] = t.split(':');
        if (!BODY[k]) throw new Error(`catalog: unknown body ${k} in ${base}`);
        return { k, name: n ? n.replace(/_/g, ' ') : BODY[k].name, own: !!n };
      });
      const engs = String(engines).split('|').filter(Boolean);
      for (const { k, name } of toks) {
        const P = derive(b, row, k, name);
        // other drives offered on this generation (e.g. quattro on an FWD A4): applied when the car's text or VIN says so
        const alt = {};
        for (const l of layoutSpec.split('/').slice(1)) alt[LAYOUTS[l].drive] = { ...LAYOUTS[l] };
        if (P.drive === '4x4') alt.rwd = { drive: 'rwd' };
        templates[`${base}/${k}`] = {
          ...P, gen: true, alt,
          label: `${b.make} ${model} ${name} (${gen}, ${from}–${to})`,
          info: { make: b.make, model, gen: `${gen} ${name.toLowerCase()}`, years: [from, to], engine: engs[0] || '' },
          engines: engs.length > 1 ? engs.map(l => ({ label: l, ...parseEngine(l) })) : undefined,
        };
      }
      (index[mk] ||= []).push({
        model, names: [norm(model)], re: x.a ? new RegExp(x.a) : null, from, to, base, bodies: toks.map(t => t.k),
        named: Object.fromEntries(toks.filter(t => t.own).map(t => [t.k, norm(t.name)])),  // maker's body names (EXT, allroad…)
      });
    }
  }
  for (const [k, [wb, len, wid, hgt, lay]] of Object.entries(GENERIC)) {
    templates[`generic/${k}`] = { ...derive(null, ['Generic', '', 2010, 2026, k, wb, len, wid, hgt, lay, ''], k), generic: true,
      label: `Generic ${BODY[k].name.toLowerCase()}` };
  }
  return { templates, index };
}

/** does the car's model text name this catalog model? */
export function modelMatches(entry, text) {
  const s = norm(text);
  if (!s) return false;
  return entry.names.some(n => s === n || s.startsWith(n + ' ') || s.replace(/ /g, '') === n.replace(/ /g, '')) || !!entry.re?.test(s);
}

/** models the catalog knows for a make (for the Add car suggestions) */
export function catalogModels(index, make, year) {
  const y = +year || 0;
  const list = (index[canonMake(make)] || []).filter(e => !y || (y >= e.from - 1 && y <= e.to + 1));
  return [...new Set(list.map(e => e.model))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/** a VIN lookup's shape (style, drive, engine…) → build parameters on top of a generic body */
export function shapeParams(shape = {}) {
  const P = {};
  if (shape.drive) P.drive = shape.drive;
  if (shape.drive === 'rwd' || shape.drive === '4x4') P.engineMount = 'longitudinal';
  if (shape.engine) Object.assign(P, parseEngine(shape.engine));
  if (shape.config === 'boxer') { P.engine = 'boxer'; P.engineMount = 'longitudinal'; P.cylinders = P.cylinders >= 6 ? 6 : 4; }
  else if (shape.config === 'v' && shape.engine) { P.engine = 'v'; P.cylinders = Math.min(8, Math.max(6, P.cylinders)); }
  return P;
}
