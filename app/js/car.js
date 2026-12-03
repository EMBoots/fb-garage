// Parametric low-poly car models.
//
// A 3D model is ONE entry in TEMPLATES below: a short list of dimensions and layout choices.
// buildCar(car) turns the car's template into flat-shaded meshes; every mesh carries a part id
// from app/js/parts.js, so the part is clickable. Adding a car = adding one TEMPLATES entry.
//
// Axes: +x = front of car, +y = up, +z = passenger (right) side, -z = driver side. Units ~ metres.
// Ground is y = 0. The car sits so its front axle is at x = (wheelbase + overhangR - overhangF) / 2 - 0.13.
//
// ---------------------------------------------------------------- parameters
// Any parameter left out comes from DEFAULTS (a generic compact FWD sedan).
//   label            text in Car settings › 3D model and the Add car dialog
//   style            'sedan' | 'coupe' | 'convertible' (coupe with a fabric top, `topColor`) | 'hatchback' | 'wagon' | 'suv' |
//                    'van' (tall roof, short hood, tailgate) | 'pickup'
//   doors            2 | 4 (coupe and convertible are always 2)
// Size (metres)
//   wheelbase        front axle to rear axle
//   overhangF        front axle to the nose of the body (front edge of hood/fenders; bumper not included)
//   overhangR        rear axle to the tail panel (bumper not included)
//   track            wheel centre to wheel centre across the car
//   width            body width over the doors (mirrors and bumpers stick out a bit more)
//   wheelR           tyre radius;  tireWidth  tyre width
//   rideHeight       bottom of the body sides above the ground; floor, frame, seats and engine follow it
// Profile
//   hoodLen          nose to cowl (rear edge of the hood = base of the windshield)
//   hoodY, noseY     hood height at the cowl and at the nose
//   beltY, beltRise  belt line (top of the doors) at the cowl, and how much it rises towards the tail
//   roofY            roof height
//   roofLen          flat roof length for sedan / coupe / pickup cab (hatchback, wagon and SUV roofs run back to the hatch)
//   deckY, tailY     trunk lid height at the rear window and at the tail (sedan, coupe);
//                    for hatchback / wagon / SUV deckY is the bottom of the hatch glass
//   windshieldRake   windshield angle in degrees from horizontal (lower = more raked)
//   backlightRake    rear window angle (sedan/coupe), hatch / tailgate glass angle, or pickup cab back
// Mechanical
//   drive            'rwd' | 'fwd' | 'awd' | '4x4'
//   engine           'v' | 'inline' | 'boxer' (flat, horizontally opposed: low and wide, heads out to the sides);  cylinders  4 | 6 | 8
//   turbo            false | true: turbocharger under the engine + intercooler (on top of the engine under a hood scoop,
//                    otherwise in front of the radiator)
//   intercooler      where a turbo's intercooler goes: 'top' | 'front' | 'side' (passenger corner of the front bumper);
//                    default: 'top' with a hood scoop on a longitudinal engine, else 'front'
//   engineMount      'longitudinal' | 'transverse' (rwd and 4x4 always build longitudinal) | 'mid' (behind the seats, ahead of
//                    the rear axle, transaxle behind it: R8, C8 Corvette; drive 'rwd' or 'awd' = a propshaft forward to a front diff)
//   ignition         'optispark' (LT1 front distributor) | 'distributor' | 'coilpack' (wasted-spark coil pack + plug wires) | 'coils' (coil-on-plug)
//   frontBrakes, rearBrakes   'disc' | 'drum'
//   frontSusp        'sla' (upper + lower control arms, coil, shock) | 'strut'
//   rearSusp         'solid' (live axle, coils) | 'leaf' (live axle, leaf springs) | 'beam' (twist beam) | 'independent' | 'strut'
//   steering         'box' (steering gear + pitman/idler linkage) | 'rack' (rack and pinion)
//   frame            'ladder' (body-on-frame) | 'unibody' (front subframe + rails)
//   fuelTank         'behind' | 'ahead' of the rear axle;  exhaust 'dual' | 'single';  fans 1 | 2
// Look
//   bumpers          'chrome' (blades + rubber strip, chrome mirrors and side moldings) | 'body' (painted fascias) | 'black'
//   grille           'chrome' (vertical bars) | 'black' (slim slot) | 'kidney' (twin kidneys) | 'singleframe' (tall one-piece grille);  ornament  hood ornament
//   sideMolding      chrome strip along the doors (default: on with chrome bumpers)
//   skirts           rear wheel skirts on/off;  vinylTop  padded rear roof on/off
//   hoodScoop        scoop on the hood (open at the front) on/off
//   spoiler          null | 'lip' | 'wing' (trunk lid: blade on uprights) | 'roof' (hatch / wagon: lip over the rear glass)
//   cladding         unpainted black wheel-arch flares, side sills and lower bumper trim on/off
//   wheels           'wire' | 'alloy' | 'steel';  whitewalls on/off;  wheelColor  rim colour (default: silver alloy, dark steel)
//   paint, roofColor, interior   default colours (the car's Paint tab overrides them)
//
// Parts that depend on the layout (only these meshes are built; the rest of the catalog is shared):
//   rwd: transmission, driveshaft, rear-axle      fwd: transaxle, half-shafts
//   awd: transaxle, half-shafts, driveshaft, rear-axle      4x4: transmission, transfer-case, driveshaft, front-axle, half-shafts, rear-axle
//   steering box: steering-gear + steering-linkage      rack: steering-rack + steering-linkage (tie rods)
//   disc/drum: front-rotors + front-calipers | front-drums, rear-drums | rear-discs
//   ignition: optispark | distributor | (coils: ignition-coil only)
//   sedan/coupe: trunk-lid      hatchback/wagon/suv: liftgate      pickup: bed      4 doors: rear-doors
//   skirts: fender-skirts      cladding: rocker-panels (flares belong to the fenders / quarters)      turbo: turbocharger, intercooler
// Reference coordinates inside buildCar are the 1994 Fleetwood's (front axle 1.52, rear axle -1.57, cowl 0.97,
// nose 2.64, tail -2.9); X() maps them onto the current car's stations, so the Fleetwood itself builds unchanged.

import * as THREE from 'three';
import { LAYER_BY_ID, PART_BY_ID } from './parts.js';
import { buildCatalog, modelMatches, bodyFromText, driveFromText, brandFor, canonMake, norm, shapeParams, BODY } from './catalog.js';

const CHROME = '#dfe3e8';
const BLACK = '#1d1f24';
const RUBBER = '#18191c';

// shared edge materials: viewer swaps them for hover / selection outlines (CAD style)
export const EDGE = {
  normal: new THREE.LineBasicMaterial({ color: '#000', transparent: true, opacity: 0.3 }),
  hover: new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.75 }),
  sel: new THREE.LineBasicMaterial({ color: '#ffcd05' }),
};

export const DEFAULTS = {
  label: 'Custom car', style: 'sedan', doors: 4,
  wheelbase: 2.62, overhangF: 0.82, overhangR: 0.92, track: 1.48, width: 1.72, wheelR: 0.31, tireWidth: 0.2, rideHeight: 0.22,
  hoodLen: 1.22, hoodY: 0.84, noseY: 0.74, beltY: 0.88, beltRise: 0.06,
  roofY: 1.42, roofLen: 1.0, deckY: 0.97, tailY: 0.96, windshieldRake: 30, backlightRake: 32,
  drive: 'fwd', engine: 'inline', cylinders: 4, engineMount: 'transverse', ignition: 'coils', turbo: false,
  frontBrakes: 'disc', rearBrakes: 'drum', frontSusp: 'strut', rearSusp: 'beam', steering: 'rack',
  frame: 'unibody', fuelTank: 'ahead', exhaust: 'single', fans: 1,
  bumpers: 'body', grille: 'black', ornament: false, skirts: false, vinylTop: false, wheels: 'steel', whitewalls: false,
  hoodScoop: false, cladding: false, wheelColor: null, spoiler: null, intercooler: null,
  paint: '#3f5f7a', roofColor: null, interior: '#55575c',
};

// model templates available for cars (a car's "template" field). Add a car = add an entry here.
// `info` (optional) puts the template in the Add car model list: make, model, generation, years [first, last] and the usual
// trim / engine / transmission. `variants` (optional): [{ years: [from, to], info: {...}, ...parameters }] for model years
// that differ (engine, ignition…); the car's `year` picks one, so a 1993 and a 1995 can share a body but not every part.
// `engines` / `transmissions` (optional): [{ label, years?: [from, to], ...parameters }] when buyers had a choice. Add car and Car settings
// offer the year's options in a dropdown; the car's engine text (exact label) applies that option's build parameters, so picking a VR6
// in a GTI builds a V6 instead of the turbo four. Use exactly the same label in `info.engine` / `info.trans` for the usual pick.
export const TEMPLATES = {
  fleetwood94: {
    label: 'Full-size RWD sedan (1993-96 Fleetwood)',
    info: { make: 'Cadillac', model: 'Fleetwood', gen: 'RWD sedan', years: [1993, 1996], engine: '5.7L LT1', trans: '4L60-E' },
    variants: [{ years: [1993, 1993], info: { engine: '5.7L L05', trans: '4L60' }, ignition: 'distributor' }],
    style: 'sedan', doors: 4,
    wheelbase: 3.09, overhangF: 1.12, overhangR: 1.33, track: 1.60, width: 1.98, wheelR: 0.36, tireWidth: 0.23, rideHeight: 0.30,
    hoodLen: 1.67, hoodY: 0.935, noseY: 0.875, beltY: 0.94, beltRise: 0.015,
    roofY: 1.405, roofLen: 1.30, deckY: 0.975, tailY: 0.955, windshieldRake: 32.23, backlightRake: 38.93,
    drive: 'rwd', engine: 'v', cylinders: 8, engineMount: 'longitudinal', ignition: 'optispark',
    frontBrakes: 'disc', rearBrakes: 'drum', frontSusp: 'sla', rearSusp: 'solid', steering: 'box',
    frame: 'ladder', fuelTank: 'behind', exhaust: 'dual', fans: 2,
    bumpers: 'chrome', grille: 'chrome', ornament: true, skirts: true, vinylTop: true, wheels: 'wire', whitewalls: true,
    paint: '#6d1a2a', roofColor: '#2b1418', interior: '#8a6e57',
  },
  'compact-fwd': {
    label: 'Compact FWD sedan (generic)',
    style: 'sedan', doors: 4,
    wheelbase: 2.62, overhangF: 0.82, overhangR: 0.92, track: 1.48, width: 1.72, wheelR: 0.31, tireWidth: 0.2, rideHeight: 0.22,
    hoodLen: 1.22, hoodY: 0.84, noseY: 0.74, beltY: 0.88, beltRise: 0.06,
    roofY: 1.42, roofLen: 1.0, deckY: 0.97, tailY: 0.96, windshieldRake: 30, backlightRake: 32,
    drive: 'fwd', engine: 'inline', cylinders: 4, engineMount: 'transverse', ignition: 'coils',
    frontBrakes: 'disc', rearBrakes: 'drum', frontSusp: 'strut', rearSusp: 'beam', steering: 'rack',
    frame: 'unibody', fuelTank: 'ahead', exhaust: 'single', fans: 1,
    bumpers: 'body', grille: 'black', ornament: false, skirts: false, vinylTop: false, wheels: 'steel', whitewalls: false,
    paint: '#3f5f7a', interior: '#55575c',
  },
  // 2006-11 Honda Civic sedan (FD): 1.8 R18 i-VTEC, cab-forward windshield, short tall deck. 4488 x 1752 x 1435, wb 2700, 205/55R16
  'civic-8g': {
    label: 'Honda Civic sedan (2006-11, 8th gen)',
    info: { make: 'Honda', model: 'Civic', gen: '8th gen sedan', years: [2006, 2011], engine: '1.8L I4 (R18)', trans: '5-speed auto' },
    engines: [
      { label: '1.8L I4 (R18)' },
      { label: '2.0L I4 (K20Z3, Si)', years: [2007, 2011], rearBrakes: 'disc' },
      { label: '1.3L I4 hybrid (LDA, IMA)' },
      { label: '1.8L I4 CNG (R18, GX)' },
    ],
    transmissions: [{ label: '5-speed auto' }, { label: '5-speed manual' }, { label: '6-speed manual (Si)', years: [2007, 2011] }, { label: 'CVT (Hybrid)' }],
    style: 'sedan', doors: 4,
    wheelbase: 2.70, overhangF: 0.80, overhangR: 0.76, track: 1.515, width: 1.75, wheelR: 0.316, tireWidth: 0.205, rideHeight: 0.24,
    hoodLen: 1.12, hoodY: 0.93, noseY: 0.72, beltY: 0.90, beltRise: 0.09,
    roofY: 1.43, roofLen: 1.0, deckY: 1.0, tailY: 0.98, windshieldRake: 30, backlightRake: 29,
    drive: 'fwd', engine: 'inline', cylinders: 4, engineMount: 'transverse', ignition: 'coils',
    frontBrakes: 'disc', rearBrakes: 'drum', frontSusp: 'strut', rearSusp: 'independent', steering: 'rack',
    frame: 'unibody', fuelTank: 'ahead', exhaust: 'single', fans: 2,
    bumpers: 'body', grille: 'black', ornament: false, skirts: false, vinylTop: false, wheels: 'alloy', whitewalls: false,
    paint: '#a3a5a8', interior: '#3c3e42',
  },
  // BMW 328is coupe (E36, 1996-99) with M Sport package: M52 2.8 straight six, Z-axle rear, 225/45R17. 4433 x 1710 x 1340, wb 2700
  'e36-328is': {
    label: 'BMW 328is coupe (E36, M Sport)',
    info: { make: 'BMW', model: '328is', gen: 'E36 coupe', years: [1996, 1999], trim: 'M Sport', engine: '2.8L I6 (M52)', trans: '5-speed manual' },
    transmissions: [{ label: '5-speed manual' }, { label: '4-speed automatic' }],
    style: 'coupe', doors: 2,
    wheelbase: 2.70, overhangF: 0.72, overhangR: 0.86, track: 1.43, width: 1.71, wheelR: 0.317, tireWidth: 0.225, rideHeight: 0.21,
    hoodLen: 1.30, hoodY: 0.90, noseY: 0.70, beltY: 0.89, beltRise: 0.05,
    roofY: 1.34, roofLen: 0.80, deckY: 0.97, tailY: 0.96, windshieldRake: 27, backlightRake: 25,
    drive: 'rwd', engine: 'inline', cylinders: 6, engineMount: 'longitudinal', ignition: 'coils',
    frontBrakes: 'disc', rearBrakes: 'disc', frontSusp: 'strut', rearSusp: 'independent', steering: 'rack',
    frame: 'unibody', fuelTank: 'ahead', exhaust: 'single', fans: 1,
    bumpers: 'body', grille: 'kidney', ornament: false, skirts: false, vinylTop: false, wheels: 'alloy', whitewalls: false,
    paint: '#b4b8bc', interior: '#2e3034',
  },
  // Audi S5 coupe (B8.5, 2012-17): 3.0 TFSI supercharged V6 ahead of the front axle, quattro, 255/35R19. 4640 x 1854 x 1369, wb 2751
  's5-b85': {
    label: 'Audi S5 coupe (B8.5, 2012-17)',
    info: { make: 'Audi', model: 'S5', gen: 'B8.5 coupe', years: [2012, 2017], engine: '3.0L V6 supercharged (TFSI)', trans: '7-speed S tronic' },
    engines: [
      { label: '3.0L V6 supercharged (TFSI)', years: [2013, 2017] },
      { label: '4.2L V8 (FSI)', years: [2012, 2012], cylinders: 8 },   // the US coupe kept the V8 until the 2013 facelift
    ],
    transmissions: [
      { label: '7-speed S tronic', years: [2013, 2017] },
      { label: '6-speed manual' },
      { label: '6-speed Tiptronic automatic', years: [2012, 2012] },
    ],
    style: 'coupe', doors: 2,
    wheelbase: 2.75, overhangF: 0.84, overhangR: 0.89, track: 1.585, width: 1.85, wheelR: 0.33, tireWidth: 0.255, rideHeight: 0.22,
    hoodLen: 1.50, hoodY: 0.93, noseY: 0.76, beltY: 0.94, beltRise: 0.05,
    roofY: 1.36, roofLen: 0.70, deckY: 1.0, tailY: 0.99, windshieldRake: 26, backlightRake: 20,
    drive: 'awd', engine: 'v', cylinders: 6, engineMount: 'longitudinal', ignition: 'coils',
    frontBrakes: 'disc', rearBrakes: 'disc', frontSusp: 'sla', rearSusp: 'independent', steering: 'rack',
    frame: 'unibody', fuelTank: 'ahead', exhaust: 'dual', fans: 2,
    bumpers: 'body', grille: 'singleframe', ornament: false, skirts: false, vinylTop: false, wheels: 'alloy', whitewalls: false,
    paint: '#16171a', interior: '#202124',
  },
  // Buick Park Avenue (1997-2005, incl. 2002): 3800 Series II V6 (coil pack), 4T65-E, 4-wheel discs, 225/60R16. 5253 x 1897 x 1458, wb 2896
  'parkave-97': {
    label: 'Buick Park Avenue (1997-2005)',
    info: { make: 'Buick', model: 'Park Avenue', gen: '2nd gen', years: [1997, 2005], engine: '3.8L V6 (3800 Series II)', trans: '4T65-E' },
    engines: [
      { label: '3.8L V6 (3800 Series II)' },
      { label: '3.8L V6 supercharged (3800 Series II L67, Ultra)', years: [1997, 2003] },
      { label: '3.8L V6 supercharged (3800 Series III L32, Ultra)', years: [2004, 2005] },
    ],
    transmissions: [{ label: '4T65-E' }, { label: '4T65-E HD (Ultra)' }],
    style: 'sedan', doors: 4,
    wheelbase: 2.896, overhangF: 0.98, overhangR: 1.20, track: 1.587, width: 1.90, wheelR: 0.338, tireWidth: 0.225, rideHeight: 0.27,
    hoodLen: 1.55, hoodY: 0.94, noseY: 0.80, beltY: 0.94, beltRise: 0.04,
    roofY: 1.45, roofLen: 1.20, deckY: 1.0, tailY: 0.98, windshieldRake: 29, backlightRake: 30,
    drive: 'fwd', engine: 'v', cylinders: 6, engineMount: 'transverse', ignition: 'coilpack',
    frontBrakes: 'disc', rearBrakes: 'disc', frontSusp: 'strut', rearSusp: 'independent', steering: 'rack',
    frame: 'unibody', fuelTank: 'ahead', exhaust: 'dual', fans: 2,
    bumpers: 'body', sideMolding: true, grille: 'chrome', ornament: true, skirts: false, vinylTop: false, wheels: 'alloy', whitewalls: false,
    paint: '#b3a68c', interior: '#a89a80',
  },
  // Buick Roadmaster sedan (1991-96 B-body; 1994-96 LT1 + 4L60-E, same chassis family as the Fleetwood), 235/70R15. 5481 x 1984 x 1440, wb 2944
  'roadmaster-91': {
    label: 'Buick Roadmaster sedan (1991-96)',
    info: { make: 'Buick', model: 'Roadmaster', gen: 'B-body sedan', years: [1991, 1996], engine: '5.7L LT1', trans: '4L60-E' },
    variants: [
      { years: [1991, 1991], info: { engine: '5.0L L03', trans: '4L60' }, ignition: 'distributor' },
      { years: [1992, 1993], info: { engine: '5.7L L05', trans: '4L60' }, ignition: 'distributor' },
    ],
    style: 'sedan', doors: 4,
    wheelbase: 2.944, overhangF: 0.95, overhangR: 1.30, track: 1.555, width: 1.98, wheelR: 0.355, tireWidth: 0.235, rideHeight: 0.30,
    hoodLen: 1.55, hoodY: 0.93, noseY: 0.86, beltY: 0.93, beltRise: 0.02,
    roofY: 1.42, roofLen: 1.25, deckY: 0.98, tailY: 0.96, windshieldRake: 31, backlightRake: 33,
    drive: 'rwd', engine: 'v', cylinders: 8, engineMount: 'longitudinal', ignition: 'optispark',
    frontBrakes: 'disc', rearBrakes: 'drum', frontSusp: 'sla', rearSusp: 'solid', steering: 'box',
    frame: 'ladder', fuelTank: 'behind', exhaust: 'dual', fans: 2,
    bumpers: 'body', sideMolding: true, grille: 'chrome', ornament: true, skirts: false, vinylTop: false, wheels: 'steel', whitewalls: false,
    paint: '#c8b99b', interior: '#9c8a70',
  },
  // Subaru WRX sedan (VB, 2022-): 2.4 FA24F turbo flat four, top-mount intercooler under the hood scoop, symmetrical AWD,
  // black arch / sill cladding, 245/40R18. 4669 x 1826 x 1468, wb 2670
  'wrx-vb': {
    label: 'Subaru WRX sedan (2022-, VB)',
    info: { make: 'Subaru', model: 'WRX', gen: 'VB sedan', years: [2022, 2026], engine: '2.4L H4 turbo (FA24F)', trans: '6-speed manual' },
    transmissions: [{ label: '6-speed manual' }, { label: 'Subaru Performance Transmission (CVT)' }],
    style: 'sedan', doors: 4,
    wheelbase: 2.67, overhangF: 0.82, overhangR: 0.94, track: 1.565, width: 1.77, wheelR: 0.327, tireWidth: 0.245, rideHeight: 0.21,
    hoodLen: 1.2, hoodY: 0.95, noseY: 0.74, beltY: 0.97, beltRise: 0.07,
    roofY: 1.455, roofLen: 0.78, deckY: 1.04, tailY: 1.03, windshieldRake: 27, backlightRake: 23,
    drive: 'awd', engine: 'boxer', cylinders: 4, engineMount: 'longitudinal', ignition: 'coils', turbo: true,
    frontBrakes: 'disc', rearBrakes: 'disc', frontSusp: 'strut', rearSusp: 'independent', steering: 'rack',
    frame: 'unibody', fuelTank: 'ahead', exhaust: 'dual', fans: 2,
    bumpers: 'body', grille: 'black', ornament: false, skirts: false, vinylTop: false, hoodScoop: true, cladding: true,
    wheels: 'alloy', wheelColor: '#2b2d31', whitewalls: false,
    paint: '#1f47c4', interior: '#1e1f22',
  },
  // Volkswagen GTI 3-door (Mk4, 1999-2005): 1.8T transverse turbo four with the side-mount intercooler in the bumper corner,
  // torsion-beam rear, 4-wheel discs, 225/45R17. 4149 x 1735 x 1444, wb 2511
  'gti-mk4': {
    label: 'Volkswagen GTI 3-door (Mk4, 1999-2005)',
    info: { make: 'Volkswagen', model: 'GTI', gen: 'Mk4 hatchback', years: [1999, 2005], engine: '1.8L I4 turbo (1.8T)', trans: '5-speed manual' },
    engines: [
      { label: '1.8L I4 turbo (1.8T)', years: [2000, 2005] },
      { label: '2.0L I4 (8v)', years: [1999, 2001], turbo: false, ignition: 'coilpack' },
      { label: '2.8L VR6 (12v)', years: [1999, 2002], engine: 'v', cylinders: 6, turbo: false, ignition: 'coilpack' },
      { label: '2.8L VR6 (24v)', years: [2002, 2005], engine: 'v', cylinders: 6, turbo: false, ignition: 'coils' },
    ],
    transmissions: [
      { label: '5-speed manual' },
      { label: '6-speed manual (VR6 24v, 337 / 20th Anniversary)', years: [2002, 2005] },
      { label: '4-speed automatic', years: [1999, 2002] },
      { label: '5-speed Tiptronic automatic', years: [2002, 2005] },
    ],
    style: 'hatchback', doors: 2,
    wheelbase: 2.51, overhangF: 0.74, overhangR: 0.62, track: 1.50, width: 1.72, wheelR: 0.317, tireWidth: 0.225, rideHeight: 0.23,
    hoodLen: 1.02, hoodY: 0.92, noseY: 0.72, beltY: 0.95, beltRise: 0.05,
    roofY: 1.43, deckY: 0.98, tailY: 0.96, windshieldRake: 30, backlightRake: 55,
    drive: 'fwd', engine: 'inline', cylinders: 4, engineMount: 'transverse', ignition: 'coils', turbo: true, intercooler: 'side',
    frontBrakes: 'disc', rearBrakes: 'disc', frontSusp: 'strut', rearSusp: 'beam', steering: 'rack',
    frame: 'unibody', fuelTank: 'ahead', exhaust: 'single', fans: 2,
    bumpers: 'body', grille: 'black', ornament: false, skirts: false, vinylTop: false, spoiler: 'roof',
    wheels: 'alloy', whitewalls: false,
    paint: '#77797c', interior: '#2a2b2e',
  },
  // Subaru Impreza WRX wagon (GG, 2002-07): 2.0 EJ205 turbo flat four (2.5 EJ255 from 2006), coil pack + plug wires, top-mount intercooler
  // under the scoop, struts all round, 205/55R16. 4415 x 1695 x 1485, wb 2525
  'wrx-gg': {
    label: 'Subaru Impreza WRX wagon (GG, 2002-07)',
    info: { make: 'Subaru', model: 'Impreza', gen: 'GG wagon', years: [2002, 2007], trim: 'WRX Wagon', engine: '2.0L H4 turbo (EJ205)', trans: '5-speed manual' },
    engines: [{ label: '2.0L H4 turbo (EJ205)', years: [2002, 2005] }, { label: '2.5L H4 turbo (EJ255)', years: [2006, 2007] }],
    transmissions: [{ label: '5-speed manual' }, { label: '4-speed automatic' }],
    style: 'wagon', doors: 4,
    wheelbase: 2.525, overhangF: 0.80, overhangR: 0.85, track: 1.465, width: 1.69, wheelR: 0.316, tireWidth: 0.205, rideHeight: 0.24,
    hoodLen: 1.15, hoodY: 0.94, noseY: 0.76, beltY: 0.96, beltRise: 0.04,
    roofY: 1.46, deckY: 1.0, tailY: 0.98, windshieldRake: 30, backlightRake: 62,
    drive: 'awd', engine: 'boxer', cylinders: 4, engineMount: 'longitudinal', ignition: 'coilpack', turbo: true,
    frontBrakes: 'disc', rearBrakes: 'disc', frontSusp: 'strut', rearSusp: 'strut', steering: 'rack',
    frame: 'unibody', fuelTank: 'ahead', exhaust: 'single', fans: 2,
    bumpers: 'body', grille: 'black', ornament: false, skirts: false, vinylTop: false, hoodScoop: true, spoiler: 'roof',
    wheels: 'alloy', wheelColor: '#b39a5a', whitewalls: false,
    paint: '#1f4fb8', interior: '#2c2d31',
  },
  // Subaru Impreza WRX STI sedan (GD, 2004-07): 2.5 EJ257 turbo flat four, 6-speed, Brembo 4-wheel discs, big rear wing,
  // gold 17" wheels, 225/45R17. 4465 x 1740 x 1425, wb 2525
  'sti-gd': {
    label: 'Subaru Impreza WRX STI sedan (GD, 2004-07)',
    info: { make: 'Subaru', model: 'Impreza', gen: 'GD sedan', years: [2004, 2007], trim: 'WRX STI', engine: '2.5L H4 turbo (EJ257)', trans: '6-speed manual' },
    style: 'sedan', doors: 4,
    wheelbase: 2.525, overhangF: 0.82, overhangR: 0.88, track: 1.50, width: 1.74, wheelR: 0.317, tireWidth: 0.225, rideHeight: 0.21,
    hoodLen: 1.15, hoodY: 0.93, noseY: 0.74, beltY: 0.95, beltRise: 0.05,
    roofY: 1.42, roofLen: 0.95, deckY: 1.02, tailY: 1.0, windshieldRake: 29, backlightRake: 25,
    drive: 'awd', engine: 'boxer', cylinders: 4, engineMount: 'longitudinal', ignition: 'coilpack', turbo: true,
    frontBrakes: 'disc', rearBrakes: 'disc', frontSusp: 'strut', rearSusp: 'strut', steering: 'rack',
    frame: 'unibody', fuelTank: 'ahead', exhaust: 'dual', fans: 2,
    bumpers: 'body', grille: 'black', ornament: false, skirts: false, vinylTop: false, hoodScoop: true, spoiler: 'wing',
    wheels: 'alloy', wheelColor: '#b8975a', whitewalls: false,
    paint: '#eceeed', interior: '#26272a',
  },
};

// Generated templates (app/js/catalog.js + app/js/models/*.js): 'make/model/gen/body' keys with `gen: true`, and 'generic/<body>'
// stand-ins with `generic: true`. They aren't listed one by one in the UI: a car with template 'auto' gets one through resolveAuto().
const CATALOG = buildCatalog();
Object.assign(TEMPLATES, CATALOG.templates);
export const CATALOG_INDEX = CATALOG.index;
const OWN = Object.entries(TEMPLATES).filter(([, t]) => t.info && !t.gen && !t.generic);

/** which body (BODY key) a car is: its `body` field, else words in model / trim ("Avant", "Crew Cab"), else its VIN lookup's */
export function carBody(car) {
  return (BODY[car.body] && car.body) || bodyFromText(`${car.model || ''} ${car.trim || ''}`) || car.shape?.body || '';
}

/** template for a car whose template is 'auto': { key, over (extra build parameters), tier: 'own' | 'catalog' | 'generic', why } */
export function resolveAuto(car = {}) {
  const y = +car.year || 0, make = canonMake(car.make), text = `${car.model || ''} ${car.trim || ''}`;
  const want = carBody(car), wantStyle = BODY[want]?.style;
  // tier 3: a hand-built template for this exact car
  for (const [key, t] of OWN) {
    const i = t.info;
    if (canonMake(i.make) !== make || !y || y < i.years[0] || y > i.years[1]) continue;
    if (!modelMatches({ names: [norm(i.model)] }, car.model)) continue;
    if (wantStyle && t.style !== wantStyle) continue;
    const trimWords = norm(i.trim).split(' ').filter(w => w && !BODY_WORD.has(w));
    if (trimWords.length && !trimWords.every(w => norm(text).split(' ').includes(w))) continue;
    return { key, over: {}, tier: 'own', why: t.label };
  }
  // tier 2: a generation row of this model
  const rows = (CATALOG_INDEX[make] || []).filter(e => modelMatches(e, car.model) || modelMatches(e, text));
  if (rows.length) {
    const dist = e => (y >= e.from && y <= e.to) ? 0 : Math.min(Math.abs(y - e.from), Math.abs(y - e.to));
    // the generation covering the year (else the nearest); among those the one that has the wanted body
    const best = Math.min(...rows.map(dist));
    const near = rows.filter(e => dist(e) === best);
    // the maker's own body name in the model / trim ("Escalade EXT", "A4 allroad") wins unless a body was picked
    const words = ` ${norm(text)} `;
    const named = e => BODY[car.body] ? '' : Object.keys(e.named || {}).find(k => words.includes(` ${e.named[k]} `)) || '';
    const pick = near.find(named) || near.find(e => want && e.bodies.includes(want)) || near.find(e => wantStyle && e.bodies.some(b => BODY[b].style === wantStyle)) || near[0];
    const b = named(pick) || ((want && pick.bodies.includes(want)) ? want : pick.bodies.find(x => BODY[x].style === wantStyle)
      || (SIMILAR[want] || []).find(x => pick.bodies.includes(x)) || pick.bodies[0]);
    const key = `${pick.base}/${b}`, t = TEMPLATES[key];
    const drive = car.shape?.drive || driveFromText(text);
    // an engine that isn't one of the generation's listed options (e.g. from a VIN lookup) still sets the engine layout
    const listed = !car.engine || car.engine === t.info.engine || (t.engines || []).some(o => o.label === car.engine);
    const eng = listed ? {} : car.shape?.engine === car.engine ? shapeParams({ engine: car.shape.engine, config: car.shape.config }) : engineOver(car.engine);
    if (t.engine === 'boxer' && eng.engine && eng.engine !== 'boxer') delete eng.engine;
    return { key, over: { ...((drive && t.alt?.[drive]) || {}), ...eng }, tier: 'catalog', why: t.label };
  }
  // tier 1: generic body in the brand's look, with the VIN lookup's drivetrain and engine
  const b = want || 'sedan', brand = brandFor(car.make);
  const look = brand?.look?.(y || 2010, BODY[b].style, '') || {};
  const over = { ...look, ...shapeParams(car.shape || {}), ...(car.engine ? engineOver(car.engine) : {}) };
  return { key: `generic/${b}`, over, tier: 'generic', why: TEMPLATES[`generic/${b}`].label };
}
/** the next best body when a generation doesn't come in the asked-for one (a "4 door" Golf is the 5-door hatch) */
const SIMILAR = { sedan: ['hatch5', 'wagon'], hatch5: ['sedan', 'wagon'], wagon: ['hatch5', 'suv'], coupe: ['hatch3', 'conv'], hatch3: ['coupe', 'hatch5'],
  conv: ['coupe', 'hatch3'], pickup2: ['pickup4'], pickup4: ['pickup2'], suv: ['wagon', 'van'], van: ['suv'] };
const BODY_WORD = new Set(['wagon', 'sedan', 'coupe', 'hatchback', 'convertible']);
/** a typed engine text on a generic body: only trust it when it names the layout (V8, I4, H4…) */
function engineOver(text) {
  return /(v|vr|w|h|i|l|flat ?)\d{1,2}/i.test(text) ? shapeParams({ engine: text }) : {};
}

/** the template key a car actually uses (resolves 'auto') */
export function tplKey(car = {}) {
  return car.template === 'auto' ? resolveAuto(car).key : (TEMPLATES[car.template] ? car.template : 'fleetwood94');
}

/** the variant of a template that covers `year` (or {}) */
export function variantFor(t, year) {
  const y = parseInt(year, 10);
  return (t?.variants || []).find(v => y >= v.years[0] && y <= v.years[1]) || {};
}
/** the engine or transmission choices (kind 'engines' | 'transmissions') a template offers in a model year: [{ label, years?, ...params }].
 *  No year → every option. Options without `years` are offered every year. */
export function templateOptions(key, year, kind) {
  const y = parseInt(year, 10);
  return (TEMPLATES[key]?.[kind] || []).filter(o => !o.years || !y || (y >= o.years[0] && y <= o.years[1]));
}
/** make / model / engine… for a template in a given model year (for the Add car form). Engine and transmission are the
 *  usual ones: `info`'s (or the year variant's) when that's offered in this year, else the year's first option. */
export function templateInfo(key, year) {
  const t = TEMPLATES[key];
  if (!t?.info) return null;
  const info = { ...t.info, ...(variantFor(t, year).info || {}) };
  for (const [kind, field] of [['engines', 'engine'], ['transmissions', 'trans']]) {
    const opts = templateOptions(key, year, kind);
    if (opts.length && !opts.some(o => o.label === info[field])) info[field] = opts[0].label;
  }
  return info;
}

/** the full parameter set for a car (template + its model-year variant + the build parameters of its engine option + defaults) */
export function specFor(car = {}) {
  const auto = car.template === 'auto' ? resolveAuto(car) : null;
  const t = TEMPLATES[auto ? auto.key : car.template] || TEMPLATES.fleetwood94;
  const { years, info, ...yearParams } = variantFor(t, car.year);
  const { info: _info, variants: _variants, engines: _engines, transmissions: _trans, alt: _alt, ...params } = t;
  // the car's engine text picks an engine option (exact label); its parameters (e.g. a V6 instead of a turbo four) win
  const eng = (t.engines || []).find(o => o.label === car.engine);
  const { label: _label, years: _years, ...engineParams } = eng || {};
  const S = { ...DEFAULTS, ...params, ...yearParams, ...engineParams, ...(auto?.over || {}) };
  if (S.style === 'coupe' || S.style === 'convertible') S.doors = 2;
  if ((S.drive === 'rwd' || S.drive === '4x4') && S.engineMount !== 'mid') S.engineMount = 'longitudinal';
  return S;
}

export function buildCar(car = {}) {
  const S = specFor(car);
  const root = new THREE.Group();
  const meshesByPart = {};
  const layerGroups = {};

  function material(color, opts = {}) {
    return new THREE.MeshStandardMaterial({
      color, flatShading: true, roughness: opts.rough ?? 0.55, metalness: opts.metal ?? 0.1,
      transparent: !!opts.transparent, opacity: opts.opacity ?? 1, side: opts.side ?? THREE.FrontSide,
      emissive: opts.emissive ?? '#000000', emissiveIntensity: opts.emissiveIntensity ?? 0,
    });
  }

  function layerGroup(id) {
    if (!layerGroups[id]) {
      const g = new THREE.Group();
      g.name = 'layer:' + id;
      layerGroups[id] = g;
      root.add(g);
    }
    return layerGroups[id];
  }

  /** register a mesh for a part */
  function add(partId, geom, opts = {}) {
    const part = PART_BY_ID[partId];
    if (!part) throw new Error('unknown part ' + partId);
    const color = opts.color ?? LAYER_BY_ID[part.layer].color;
    const mat = material(color, opts);
    const mesh = new THREE.Mesh(geom, mat);
    if (opts.pos) mesh.position.set(...opts.pos);
    if (opts.rot) mesh.rotation.set(...opts.rot);
    if (opts.scale) mesh.scale.set(...opts.scale);
    mesh.castShadow = opts.shadow !== false;
    mesh.receiveShadow = true;
    mesh.userData.partId = partId;
    mesh.userData.baseColor = new THREE.Color(color);
    mesh.userData.baseOpacity = opts.opacity ?? 1;
    mesh.userData.glass = !!opts.glassy;
    mesh.userData.paint = opts.paintRole || null;
    if (opts.edges !== false) {
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geom, 28), EDGE.normal);
      e.raycast = () => {};
      e.userData.isEdge = true;
      mesh.add(e);
    }
    layerGroup(part.layer).add(mesh);
    (meshesByPart[partId] ||= []).push(mesh);
    mesh.userData.basePos = mesh.position.clone();
    return mesh;
  }
  const both = (fn) => { fn(1); fn(-1); };

  // ---------- geometry helpers
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cylX = (r, len, seg = 12, r2) => { const g = new THREE.CylinderGeometry(r2 ?? r, r, len, seg); g.rotateZ(Math.PI / 2); return g; };
  const cylY = (r, len, seg = 12) => new THREE.CylinderGeometry(r, r, len, seg);
  const cylZ = (r, len, seg = 12) => { const g = new THREE.CylinderGeometry(r, r, len, seg); g.rotateX(Math.PI / 2); return g; };
  const tube = (pts, r = 0.02, seg = 6, closed = false) =>
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), closed), Math.max(12, pts.length * 10), r, seg, closed);
  const v = (x, y, z) => new THREE.Vector3(x, y, z);

  /** a flat slab between two (x,y) points spanning width w in z, centered at zc */
  function slab(x1, y1, x2, y2, w, t = 0.04, zc = 0) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const g = box(len, t, w);
    g.rotateZ(Math.atan2(y2 - y1, x2 - x1));
    g.translate((x1 + x2) / 2, (y1 + y2) / 2, zc);
    return g;
  }
  /** beam between two 3d points */
  function beam(a, b, w = 0.08, h = 0.1) {
    const A = v(...a), B = v(...b);
    const len = A.distanceTo(B);
    const g = box(len, h, w);
    const m = new THREE.Matrix4().lookAt(A, B, v(0, 1, 0));
    g.rotateY(-Math.PI / 2);
    g.applyMatrix4(m);
    g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
    return g;
  }
  /** round bar from a to b (any direction); r2 = radius at the b end */
  function rod(a, b, r, seg = 8, r2) {
    const A = v(...a), B = v(...b), d = B.clone().sub(A);
    const g = new THREE.CylinderGeometry(r2 ?? r, r, d.length(), seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v(0, 1, 0), d.normalize()));
    g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
    return g;
  }
  /** side panel from a 2d outline (x,y) extruded in z. side=+1 right, -1 left */
  function sidePanel(shape, zInner, t, side) {
    const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false });
    g.translate(0, 0, side > 0 ? zInner : -zInner - t);
    return g;
  }
  /** side profile x0..x1 (x0 < x1), bottom yb, top yt0 (at x0) .. yt1 (at x1), with an optional wheel arch cut out */
  function panelShape(x0, x1, yb, yt0, yt1, arch) {
    const s = new THREE.Shape();
    const { cx, cy, r } = arch || {};
    const dx = arch ? Math.sqrt(r * r - (yb - cy) ** 2) : 0;
    if (!arch || cx + dx <= x0 || cx - dx >= x1) {
      s.moveTo(x0, yb); s.lineTo(x1, yb);
    } else if (cx - dx >= x0 && cx + dx <= x1) {
      // arch fully inside the panel (fenders, quarters)
      const a = Math.atan2(yb - cy, dx);
      s.moveTo(x0, yb);
      s.lineTo(cx - dx, yb);
      s.absarc(cx, cy, r, Math.PI - a, a, true);
      s.lineTo(x1, yb);
    } else {
      // arch runs past an end of the panel (quarter meets the rear door, door corner notched around the wheel)
      const top = x => cy + Math.sqrt(Math.max(0, r * r - (x - cx) ** 2));
      const lo = Math.max(x0, cx - dx), hi = Math.min(x1, cx + dx);
      if (lo > x0) { s.moveTo(x0, yb); s.lineTo(lo, yb); } else s.moveTo(x0, top(x0));
      for (let i = 1; i < 12; i++) { const x = lo + (hi - lo) * i / 12; s.lineTo(x, top(x)); }
      if (hi < x1) { s.lineTo(hi, yb); s.lineTo(x1, yb); } else s.lineTo(x1, top(x1));
    }
    s.lineTo(x1, yt1);
    s.lineTo(x0, yt0);
    s.closePath();
    return s;
  }
  function polyShape(pts) {
    const s = new THREE.Shape();
    s.moveTo(...pts[0]);
    pts.slice(1).forEach(p => s.lineTo(...p));
    s.closePath();
    return s;
  }
  function helix(cx, cz, y0, y1, r, turns = 5, tr = 0.012) {
    const pts = [];
    const n = turns * 12;
    for (let i = 0; i <= n; i++) {
      const a = (i / 12) * Math.PI * 2;
      pts.push(v(cx + Math.cos(a) * r, y0 + (y1 - y0) * (i / n), cz + Math.sin(a) * r));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, tr, 5, false);
  }

  // ================= LAYOUT (stations derived from the parameters)
  const style = S.style;
  const lift = ['hatchback', 'wagon', 'suv', 'van'].includes(style);    // rear glass is part of a hatch / tailgate
  const soft = style === 'convertible';                                  // fabric top instead of a painted roof
  const pickup = style === 'pickup';
  const twoDoor = S.doors <= 2;
  const xF = (S.wheelbase + S.overhangR - S.overhangF) / 2 - 0.13, xR = xF - S.wheelbase;
  const nose = xF + S.overhangF, tail = xR - S.overhangR, cowlX = nose - S.hoodLen;
  const WR = S.wheelR, TRACK = S.track / 2, RH = S.rideHeight;
  const mid = S.engineMount === 'mid';                             // engine behind the seats (no rear seat, no spare)
  const TB = 0.06, ZO = S.width / 2, ZB = ZO - TB;                // body side inner z & thickness
  const kz = ZB / 0.93, kt = TRACK / 0.80, kw = WR / 0.36;       // scale vs. the Fleetwood
  const dy = RH - 0.30, dw = WR - 0.36, dc = S.hoodY - 0.935;    // height shifts vs. the Fleetwood
  const Z = z => z * kz, ZT = z => z * kt;
  // Fleetwood reference x → this car (piecewise linear between tail, rear axle, cowl, front axle, nose)
  const XK = [[-2.9, tail], [-1.57, xR], [0.97, cowlX], [1.52, xF], [2.64, nose]];
  const X = (x) => {
    if (x <= XK[0][0]) return x - XK[0][0] + XK[0][1];
    for (let i = 1; i < XK.length; i++) {
      if (x <= XK[i][0]) { const [a0, b0] = XK[i - 1], [a1, b1] = XK[i]; return b0 + (x - a0) * (b1 - b0) / (a1 - a0); }
    }
    return x - 2.64 + nose;
  };
  const belt = x => Math.round((S.beltY + S.beltRise * (cowlX - x) / (cowlX - tail)) * 200) / 200;  // snapped to 5 mm
  const rad = d => d * Math.PI / 180;

  // greenhouse
  const aX = cowlX - 0.04, wsY = S.hoodY + 0.025, topY = S.roofY - 0.01;
  const wsTan = Math.tan(rad(S.windshieldRake)), blTan = Math.tan(rad(S.backlightRake));
  const wsTopX = aX - (topY - wsY) / wsTan;
  let roofRearX, blBotX, blBotY;
  if (lift) {
    blBotY = S.deckY; blBotX = tail + 0.05; roofRearX = blBotX + (topY - blBotY) / blTan;
  } else {
    roofRearX = wsTopX - S.roofLen;
    blBotY = pickup ? belt(roofRearX) + 0.02 : S.deckY;
    blBotX = roofRearX - (topY - blBotY) / blTan;
  }
  // doors
  const doorFront = cowlX - 0.01;
  const qX = lift ? xR + 0.31 : pickup ? blBotX + 0.06 : roofRearX - 0.2;   // rear edge of the rearmost door / cab side
  const bX = (doorFront + qX) / 2 + 0.03;                                   // B pillar (4 doors)
  const dX = pickup ? qX : doorFront - 0.6 * (doorFront - qX);              // rear edge of a 2-door's door
  const doorEnd = twoDoor ? dX : qX;
  const ARCH_F = { cx: xF, cy: WR, r: WR + 0.09 };
  const ARCH_R = { cx: xR, cy: WR, r: WR + 0.09 };
  // notch a door around the wheel only when the arch reaches well into it
  const archFor = (x0, x1) => [ARCH_F, ARCH_R].find(A => {
    const dx = Math.sqrt(A.r * A.r - (RH - 0.02 - A.cy) ** 2);
    return Math.min(x1, A.cx + dx) - Math.max(x0, A.cx - dx) > 0.15;
  });

  const paint = { color: car.paint?.body || S.paint, metal: 0.35, rough: 0.35, paintRole: 'body' };
  const fabric = { color: S.topColor || '#202124', rough: 0.95, metal: 0 };   // convertible top
  const chrome = { color: CHROME, metal: 0.9, rough: 0.2 };
  const chromeTrim = S.bumpers === 'chrome';
  const molding = S.sideMolding ?? chromeTrim;
  const interior = { color: car.paint?.interior || S.interior, paintRole: 'interior' };
  const tailBot = RH + (chromeTrim ? 0.4 : 0.24);   // bottom edge of the tail panel / tailgate (meets the bumper)

  // ================= BODY =================
  const hoodAt = x => S.hoodY + (S.noseY - S.hoodY) * (x - cowlX) / (nose - 0.04 - cowlX);   // hood centre line
  add('hood', slab(cowlX, S.hoodY, nose - 0.04, S.noseY, 2 * ZB - 0.12, 0.045), paint);
  add('hood', slab(nose - 0.08, S.noseY + 0.005, nose, S.noseY - 0.015, 2 * ZB - 0.12, 0.03), { ...paint, edges: false });
  let scoop = null;   // { x0, x1, w } when the hood has a scoop (a top-mount intercooler sits under it)
  if (S.hoodScoop) {
    const x0 = cowlX + 0.2, x1 = Math.min(x0 + 0.46, nose - 0.35), w = Z(0.62), h = 0.075;
    const top = x => hoodAt(x) + 0.02;
    scoop = { x0, x1, w };
    // side profile: flush with the hood at the back, rising to an open mouth at the front
    add('hood', sidePanel(polyShape([[x0, top(x0)], [x1, top(x1)], [x1, top(x1) + h], [x1 - 0.12, top(x1 - 0.12) + h + 0.004]]), -w / 2, w, 1), paint);
    add('hood', box(0.012, h - 0.018, w - 0.06).translate(x1 + 0.002, top(x1) + h / 2, 0), { color: '#0c0d0f', edges: false });   // mouth
  }
  both(s => {
    add('front-fenders', sidePanel(panelShape(cowlX, nose, RH, S.hoodY, S.noseY, ARCH_F), ZB, TB, s), paint);
    add('front-fenders', slab(cowlX, S.hoodY, nose, S.noseY, 0.12, 0.04, s * ZB), paint);
    const door = (id, x0, x1) => {
      add(id, sidePanel(panelShape(x0, x1, RH - 0.02, belt(x0), belt(x1), archFor(x0, x1)), ZB + 0.005, TB, s), paint);
      if (molding) add(id, box(x1 - x0 - 0.02, 0.035, 0.02).translate((x0 + x1) / 2, RH + 0.26, s * (ZB + TB + 0.012)), { ...chrome, edges: false });
    };
    if (twoDoor) door('front-doors', dX, doorFront);
    else { door('front-doors', bX, doorFront); door('rear-doors', qX, bX - 0.01); }
    if (!pickup) {
      const q0 = tail + 0.02, q1 = doorEnd - 0.01;
      add('rear-quarters', sidePanel(panelShape(q0, q1, RH, belt(q0), belt(q1), ARCH_R), ZB, TB, s), paint);
      add('rear-quarters', slab(q0, belt(q0), q1, belt(q0), 0.12, 0.04, s * ZB), paint);
    }
    if (S.skirts) {
      // rear wheel skirt (fills the rear wheel opening)
      const sk = new THREE.Shape();
      const r = ARCH_R.r - 0.005, ddy = RH - ARCH_R.cy, dx = Math.sqrt(r * r - ddy * ddy), a = Math.atan2(ddy, dx);
      sk.moveTo(ARCH_R.cx - dx, RH);
      sk.absarc(ARCH_R.cx, ARCH_R.cy, r, Math.PI - a, a, true);
      sk.closePath();
      add('fender-skirts', sidePanel(sk, ZB + 0.01, 0.05, s), paint);
    }
    // pillars
    add('roof', slab(aX, S.hoodY + 0.02, wsTopX, topY, 0.07, 0.06, s * (ZB - 0.05)), paint);                     // A pillar
    const bp = twoDoor ? dX : bX;
    if (!soft) add('roof', box(0.07, topY - belt(bp), 0.05).translate(bp - 0.015, (topY + belt(bp)) / 2, s * (ZB - 0.03)), paint); // B pillar
    const pX = roofRearX + (lift ? 0.12 : 0.08);                                                                    // C / D pillar
    add('roof', sidePanel(polyShape([[pX, belt(pX)], [blBotX, blBotY - 0.015], [roofRearX, S.roofY], [pX, S.roofY]]), ZB - 0.07, 0.06, s), soft ? fabric : paint);
  });
  add('roof', slab(wsTopX, S.roofY, roofRearX, S.roofY, 2 * ZB - 0.04, 0.05), soft ? fabric : paint);
  const clad = { color: '#1b1c1f', rough: 0.85, metal: 0 };   // unpainted textured plastic
  if (S.cladding) {
    // wheel-arch flares: a band around each arch, standing proud of the body side
    const flare = (A, id) => {
      const yb = RH - 0.01, ri = A.r - 0.005, ro = A.r + 0.06;
      const ai = Math.asin(Math.max(-1, Math.min(1, (yb - A.cy) / ri))), ao = Math.asin(Math.max(-1, Math.min(1, (yb - A.cy) / ro)));
      const sh = new THREE.Shape();
      sh.moveTo(A.cx + ro * Math.cos(ao), A.cy + ro * Math.sin(ao));
      sh.absarc(A.cx, A.cy, ro, ao, Math.PI - ao, false);
      sh.lineTo(A.cx + ri * Math.cos(Math.PI - ai), A.cy + ri * Math.sin(Math.PI - ai));
      sh.absarc(A.cx, A.cy, ri, Math.PI - ai, ai, true);
      sh.closePath();
      both(s => add(id, sidePanel(sh, ZB + TB - 0.01, 0.035, s), clad));
      return ro;
    };
    const roF = flare(ARCH_F, 'front-fenders'), roR = flare(ARCH_R, pickup ? 'bed' : 'rear-quarters');
    // side sills between the flares
    const s0 = xR + roR - 0.03, s1 = xF - roF + 0.03;
    both(s => add('rocker-panels', box(s1 - s0, 0.1, 0.03).translate((s0 + s1) / 2, RH + 0.04, s * (ZB + TB + 0.008)), clad));
  }
  if (S.vinylTop) {
    // vinyl padded landau look on rear roof
    add('roof', slab(roofRearX + 0.46, S.roofY + 0.027, roofRearX, S.roofY + 0.027, 2 * ZB - 0.08, 0.012),
      { color: car.paint?.roof || S.roofColor || '#2b1418', rough: 0.9, edges: false, paintRole: 'roof' });
  }
  if (lift) {
    add('liftgate', slab(blBotX, blBotY, tail, tailBot, 2 * ZB - 0.12, 0.045), paint);
    add('liftgate', slab(roofRearX + 0.02, S.roofY - 0.005, blBotX + 0.005, blBotY + 0.005, 0.06, 0.04, ZB - 0.11), paint);
    add('liftgate', slab(roofRearX + 0.02, S.roofY - 0.005, blBotX + 0.005, blBotY + 0.005, 0.06, 0.04, -ZB + 0.11), paint);
  } else if (pickup) {
    // cab back wall
    add('roof', box(0.05, blBotY - RH, 2 * ZO).translate(blBotX - 0.025, (blBotY + RH) / 2, 0), paint);
    // bed: sides, floor, front wall, tailgate
    const bedFront = blBotX - 0.08, bedTop = belt(bedFront) + 0.02, floorY = WR + 0.24;
    both(s => {
      add('bed', sidePanel(panelShape(tail, bedFront, RH + 0.04, bedTop, bedTop, ARCH_R), ZB, TB, s), paint);
      add('bed', slab(tail, bedTop, bedFront, bedTop, 0.1, 0.03, s * (ZB + 0.03)), paint);
    });
    add('bed', box(bedFront - tail - 0.06, 0.03, 2 * ZB).translate((bedFront + tail) / 2, floorY, 0), { color: '#3a3d42' });
    add('bed', box(0.04, bedTop - floorY, 2 * ZB).translate(bedFront - 0.02, (bedTop + floorY) / 2, 0), paint);
    add('bed', box(0.05, bedTop - floorY + 0.06, 2 * ZO).translate(tail + 0.025, (bedTop + floorY - 0.06) / 2, 0), paint);
  } else {
    add('trunk-lid', slab(blBotX, S.deckY, tail + 0.04, S.tailY, 2 * ZB - 0.12, 0.045), paint);
    add('trunk-lid', slab(tail + 0.04, S.tailY, tail, tailBot, 2 * ZB - 0.12, 0.04), paint); // rear panel
  }
  // rear spoiler: 'wing' (blade on two uprights) or 'lip' on a trunk lid; 'roof' (lip over the hatch glass) on a hatch / wagon / SUV
  if (S.spoiler === 'roof' && lift) {
    add('liftgate', slab(roofRearX + 0.03, S.roofY + 0.01, roofRearX - 0.14, S.roofY - 0.035, 2 * ZB - 0.14, 0.03), paint);
  } else if ((S.spoiler === 'wing' || S.spoiler === 'lip') && !lift && !pickup) {
    const lidX1 = tail + 0.04, deckAt = x => S.deckY + (S.tailY - S.deckY) * (blBotX - x) / (blBotX - lidX1);
    if (S.spoiler === 'lip') {
      add('trunk-lid', slab(lidX1 + 0.14, deckAt(lidX1 + 0.14) + 0.02, lidX1 + 0.01, S.tailY + 0.05, 2 * ZB - 0.16, 0.025), paint);
    } else {
      const wx = lidX1 + 0.16, wy = deckAt(wx) + 0.17;
      both(s => add('trunk-lid', box(0.12, wy - deckAt(wx), 0.035).translate(wx + 0.02, (wy + deckAt(wx)) / 2, s * (ZB - 0.2)), paint));   // uprights
      add('trunk-lid', slab(wx + 0.14, wy + 0.005, wx - 0.12, wy + 0.04, 2 * ZB - 0.06, 0.025), paint);                                     // blade
      both(s => add('trunk-lid', box(0.24, 0.07, 0.015).translate(wx + 0.01, wy + 0.02, s * (ZB - 0.025)), paint));                         // end plates
    }
  }
  // bumpers
  if (S.bumpers === 'chrome') {
    add('front-bumper', box(0.2, 0.2, 2 * ZO + 0.02).translate(nose + 0.08, RH + 0.12, 0), chrome);
    add('front-bumper', box(0.04, 0.05, 2 * ZO + 0.02).translate(nose + 0.19, RH + 0.13, 0), { color: RUBBER, edges: false });
    add('rear-bumper', box(0.2, 0.22, 2 * ZO + 0.02).translate(tail - 0.04, RH + 0.12, 0), chrome);
    add('rear-bumper', box(0.04, 0.05, 2 * ZO + 0.02).translate(tail - 0.15, RH + 0.14, 0), { color: RUBBER, edges: false });
    add('front-bumper', box(0.06, 0.12, 2 * ZO - 0.08).translate(nose - 0.02, RH, 0), { color: BLACK, edges: false }); // valance
  } else {
    const fb = S.bumpers === 'body' ? paint : { color: '#2a2c30', rough: 0.8 };
    add('front-bumper', box(0.16, 0.26, 2 * ZO - 0.02).translate(nose + 0.05, RH + 0.12, 0), fb);
    add('front-bumper', box(0.03, 0.07, Z(0.8)).translate(nose + 0.13, RH + 0.06, 0), { color: BLACK, edges: false }); // lower intake
    add('rear-bumper', box(0.14, 0.26, 2 * ZO - 0.02).translate(tail - 0.04, RH + 0.13, 0), fb);
    if (S.cladding) {
      add('front-bumper', box(0.1, 0.045, 2 * ZO - 0.08).translate(nose + 0.08, RH - 0.03, 0), clad);   // front lip
      add('rear-bumper', box(0.1, 0.08, 2 * ZO - 0.2).translate(tail - 0.08, RH + 0.03, 0), clad);     // diffuser
    }
  }
  // cowl & wipers
  add('cowl-wipers', slab(aX, S.hoodY + 0.015, cowlX + 0.03, S.hoodY + 0.005, 2 * ZB - 0.12, 0.03), { color: BLACK });
  const wsLine = x => wsY + (aX - x) * wsTan;
  const wx0 = aX - 0.03, wx1 = wx0 - 0.355 * Math.cos(rad(S.windshieldRake));
  both(s => add('cowl-wipers', slab(wx0, wsLine(wx0) + 0.011, wx1, wsLine(wx1) + 0.002, 0.025, 0.015, Z(s * 0.32 - 0.1)), { color: BLACK, edges: false }));

  // ================= GLASS =================
  const glass = { color: '#9cc9e6', transparent: true, opacity: 0.35, metal: 0.4, rough: 0.05, glassy: true, edges: false, side: THREE.DoubleSide, shadow: false };
  const gy0 = S.beltY + 0.015, gyT = S.roofY - 0.025, gz = ZB - 0.035;
  add('windshield', slab(aX, wsY, wsTopX, topY, 2 * ZB - 0.2, 0.012), glass);
  add('rear-glass', slab(roofRearX, topY, blBotX, blBotY, 2 * ZB - 0.24, 0.012), glass);
  both(s => {
    const rect = (x0, x1) => add('side-glass', sidePanel(polyShape([[x0, gy0], [x1, gy0], [x1, gyT], [x0, gyT]]), gz, 0.012, s), glass);
    const fr = (twoDoor ? dX : bX) + 0.02;
    add('side-glass', sidePanel(polyShape([[aX - 0.03, gy0], [fr, gy0], [fr, gyT], [wsTopX + 0.01, gyT]]), gz, 0.012, s), glass);
    const back = lift ? Math.max(qX + 0.02, pX0() + 0.01) : roofRearX + 0.09;
    if (!twoDoor) rect(bX - 0.05, back);
    else if (dX - 0.05 - back > 0.1) rect(dX - 0.05, back);                           // coupe / 2-door hatch quarter window
    if (lift && !twoDoor && qX - 0.06 - (pX0() + 0.01) > 0.12) rect(qX - 0.06, pX0() + 0.01);  // wagon / SUV quarter window
  });
  function pX0() { return roofRearX + 0.12; }

  // ================= LIGHTS & TRIM =================
  if (S.grille === 'chrome') {
    const gw = Z(0.64);
    add('grille', box(0.05, 0.3, gw).translate(nose + 0.005, S.noseY - 0.175, 0), chrome);
    for (let i = -4; i <= 4; i++) add('grille', box(0.03, 0.26, 0.018).translate(nose + 0.032, S.noseY - 0.175, Z(i * 0.065)), { color: '#9aa1a9', metal: 0.9, edges: false });
  } else if (S.grille === 'kidney') {
    both(s => {
      add('grille', box(0.035, 0.15, 0.17).translate(nose + 0.005, S.noseY - 0.08, s * 0.1), chrome);
      add('grille', box(0.03, 0.12, 0.14).translate(nose + 0.012, S.noseY - 0.08, s * 0.1), { color: '#16171a', edges: false });
    });
  } else if (S.grille === 'singleframe') {
    const gt = S.noseY - 0.03, gb = RH + 0.1, gw = Z(0.56);
    add('grille', box(0.04, gt - gb + 0.02, gw + 0.03).translate(nose + 0.11, (gt + gb) / 2, 0), chrome);
    add('grille', box(0.04, gt - gb, gw).translate(nose + 0.117, (gt + gb) / 2, 0), { color: '#16171a', edges: false });
    for (let i = 1; i < 6; i++) add('grille', box(0.03, 0.01, gw - 0.02).translate(nose + 0.125, gb + (gt - gb) * i / 6, 0), { color: '#55595f', metal: 0.6, edges: false });
  } else {
    add('grille', box(0.04, 0.13, Z(0.62)).translate(nose + 0.005, S.noseY - 0.09, 0), { color: '#16171a' });
    for (const yy of [-0.03, 0.02]) add('grille', box(0.03, 0.012, Z(0.6)).translate(nose + 0.02, S.noseY - 0.09 + yy, 0), { color: '#55595f', metal: 0.6, edges: false });
  }
  if (S.ornament) add('grille', new THREE.ConeGeometry(0.025, 0.08, 6).translate(nose - 0.14, S.noseY + 0.05, 0), chrome);
  both(s => {
    const hy = S.grille === 'chrome' ? S.noseY - 0.155 : S.noseY - 0.08, hh = S.grille === 'chrome' ? 0.16 : 0.12;
    add('headlamps', box(0.05, hh, 0.42).translate(nose, hy, s * Z(0.57)), { color: '#fff7d6', emissive: '#fff2b0', emissiveIntensity: 0.25 });
    add('headlamps', (chromeTrim ? box(0.34, 0.14, 0.03) : box(0.16, 0.06, 0.03)).translate(nose - (chromeTrim ? 0.17 : 0.1), S.noseY - (chromeTrim ? 0.155 : 0.1), s * (ZO - 0.005)), { color: '#ffb347', emissive: '#ff9500', emissiveIntensity: 0.2 });
    add('taillamps', box(0.05, chromeTrim ? 0.46 : 0.28, 0.16).translate(tail + 0.015, RH + (chromeTrim ? 0.4 : 0.52), s * (ZB - 0.03)), { color: '#c1121f', emissive: '#a4161a', emissiveIntensity: 0.35 });
    if (!pickup) add('taillamps', box(0.03, 0.08, Z(0.6)).translate(tail - 0.01, RH + 0.58, s * Z(0.42)), { color: '#c1121f', emissive: '#a4161a', emissiveIntensity: 0.25 });
    add('mirrors', box(0.13, 0.08, 0.14).translate(aX - 0.13, belt(aX) + 0.08, s * (ZO + 0.04)), chromeTrim ? chrome : { color: BLACK });
    add('mirrors', box(0.06, 0.03, 0.08).translate(aX - 0.11, belt(aX) + 0.03, s * (ZO - 0.02)), { color: BLACK, edges: false });
  });

  // ================= INTERIOR =================
  const bulkX = cowlX - 1.39;                                      // mid-engine: bulkhead behind the seat backs
  const floorRear = pickup ? blBotX + 0.02 : mid ? bulkX : X(-2.27), floorFront = cowlX + 0.06;
  add('floor', box(floorFront - floorRear, 0.03, 2 * ZB - 0.02).translate((floorFront + floorRear) / 2, RH + 0.01, 0), { color: '#5b4636', rough: 0.95, edges: false });
  add('floor', box(0.03, 0.5, 2 * ZB - 0.12).translate(cowlX + 0.03, RH + 0.3, 0), { color: '#3c3f45' }); // firewall
  if (mid) add('floor', box(0.03, 0.55, 2 * ZB - 0.12).translate(bulkX, RH + 0.3, 0), { color: '#3c3f45' }); // rear bulkhead
  add('dashboard', box(0.36, 0.26, 2 * ZB - 0.14).translate(cowlX - 0.23, S.hoodY - 0.135, 0), { color: '#4a3b30' });
  add('dashboard', box(0.04, 0.13, 0.46).translate(cowlX - 0.42, S.hoodY - 0.055, Z(-0.42)), { color: '#111', emissive: '#4cc9f0', emissiveIntensity: 0.15 });
  add('hvac-controls', box(0.04, 0.14, 0.26).translate(cowlX - 0.41, S.hoodY - 0.155, 0.02), { color: '#222', emissive: '#06d6a0', emissiveIntensity: 0.15 });
  const zD = Z(-0.42);
  add('steering-wheel', new THREE.TorusGeometry(0.19, 0.02, 6, 18).rotateY(Math.PI / 2).rotateZ(0.45).translate(cowlX - 0.54, S.hoodY - 0.035, zD), { color: '#3b2a22', edges: false });
  add('steering-wheel', tube([[cowlX - 0.52, S.hoodY - 0.045, zD], [cowlX - 0.27, S.hoodY - 0.185, zD], [cowlX + 0.01, S.hoodY - 0.315, zD]], 0.03), { color: '#2a2a2a', edges: false });
  add('airbag', cylX(0.075, 0.05, 10).rotateZ(0.45).translate(cowlX - 0.53, S.hoodY - 0.035, zD), { color: '#7a5c4a', edges: false });
  add('airbag', box(0.06, 0.08, 0.3).translate(cowlX - 0.39, S.hoodY + 0.005, Z(0.42)), { color: '#6b5242' });
  const fs = twoDoor ? doorFront - 0.95 : bX + 0.07;
  add('front-seat', box(0.56, 0.12, 2 * ZB - 0.24).translate(fs, RH + 0.2, 0), interior);
  add('front-seat', box(0.12, 0.52, 2 * ZB - 0.24).rotateZ(0.16).translate(fs - 0.29, RH + 0.52, 0), interior);
  add('front-seat', box(0.3, 0.06, 0.3).translate(fs, RH + 0.1, Z(-0.45)), { color: '#333', edges: false }); // power seat motor
  if (!(pickup && twoDoor) && !mid) {
    const rs = pickup ? blBotX + 0.4 : lift ? qX + 0.23 : roofRearX + 0.03;
    add('rear-seat', box(0.56, 0.12, 2 * ZB - 0.2).translate(rs, RH + 0.2, 0), interior);
    add('rear-seat', box(0.12, 0.5, 2 * ZB - 0.2).rotateZ(0.2).translate(rs - 0.29, RH + 0.52, 0), interior);
  }
  add('pedals', box(0.03, 0.08, 0.1).rotateZ(0.4).translate(cowlX - 0.13, RH + 0.15, Z(-0.48)), { color: '#333' });
  add('pedals', box(0.03, 0.12, 0.06).rotateZ(0.4).translate(cowlX - 0.11, RH + 0.13, Z(-0.3)), { color: '#333' });

  // ================= ENGINE =================
  // Engine parts are modelled in an engine frame: origin = block centre, +x = crank pulley end, +z = right bank / intake side.
  // Longitudinal: frame = world axes. Transverse: pulley end points to the passenger side, transaxle to the driver side.
  const trans = S.engineMount === 'transverse';
  const fwdish = (S.drive === 'fwd' || S.drive === 'awd') && !mid;
  const vee = S.engine === 'v', boxer = S.engine === 'boxer';
  const perBank = vee || boxer ? S.cylinders / 2 : S.cylinders;
  const L = vee ? (perBank > 4 ? 0.16 : 0.19) * perBank : boxer ? 0.17 * perBank + 0.02 : 0.14 * S.cylinders, fx = L / 2, kL = L / 0.76;
  // a boxer is short, so its car usually has a short nose: pull the radiator / fans forward to make room
  const cs = boxer ? 0.07 : 0;
  // longitudinal engines stay clear of the fans: belt at least 0.38 behind the nose (0.31 for a boxer)
  // mid-engine: flywheel end just ahead of the rear axle, but the belt stays clear of the bulkhead behind the seats
  const xE = mid ? Math.min(xR + 0.28 + fx, bulkX - 0.19 - fx)
    : trans ? xF + 0.1 : Math.min(fwdish ? xF + fx + 0.08 : X(1.58), nose - 0.52 + cs - fx);
  // sits on the frame, but always under the hood (mid: under the engine cover); a boxer sits low with its crank near the axle line
  const yE = mid ? Math.min(RH + (vee ? 0.2 : 0.17), S.deckY - 0.5)
    : boxer ? Math.min(RH + 0.24, hoodAt(xE) - 0.3) : Math.min(RH + (vee ? 0.2 : 0.17), hoodAt(xE) - 0.41);
  const EM = new THREE.Matrix4().makeTranslation(xE, yE, trans ? 0.1 : 0);
  if (trans) EM.multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
  const E = g => g.applyMatrix4(EM);
  const ep = (x, y, z) => v(x, y, z).applyMatrix4(EM).toArray();
  const cylPos = (i, n, a = -0.28) => kL * (a + i * 0.54 / Math.max(1, n - 1));

  const iron = { color: '#7d8590' }, alum = { color: '#aeb6bf', metal: 0.5 };
  if (vee) {
    add('engine-block', E(box(L, 0.28, 0.5)), iron);
    both(s => add('engine-block', E(box(0.1, 0.08, 0.08).translate(0.02, -0.12, s * 0.34)), { color: BLACK })); // mounts
    both(s => {
      add('cylinder-heads', E(box(L, 0.13, 0.22).rotateX(s * -0.75).translate(0, 0.19, s * 0.25)), alum);
      add('valve-covers', E(box(L - 0.04, 0.06, 0.15).rotateX(s * -0.75).translate(0, 0.25, s * 0.33)), { color: '#2b2d42', metal: 0.4 });
      for (let i = 0; i < perBank; i++) {
        add('spark-plugs', E(cylY(0.016, 0.1, 6).rotateX(s * 1.1).translate(cylPos(i, perBank), 0.1, s * 0.43)), { color: '#e63946', edges: false });
      }
      if (S.ignition !== 'coils') add('spark-plugs', E(tube([[-0.28 * kL, 0.12, s * 0.45], [-0.03 * kL, 0.18, s * 0.47], [0.28 * kL, 0.12, s * 0.45], [fx + 0.04, 0, s * 0.1]], 0.008, 5)), { color: '#e63946', edges: false });
      add('exhaust-manifolds', E(box(L - 0.14, 0.08, 0.06).translate(0, -0.01, s * 0.37)), { color: '#a5714a', metal: 0.4, rough: 0.7 });
      add('fuel-injectors', E(cylX(0.012, L - 0.1, 6).translate(0, 0.29, s * 0.16)), { color: '#ced4da', edges: false });
      for (let i = 0; i < perBank; i++) add('fuel-injectors', E(cylY(0.016, 0.05, 6).translate(cylPos(i, perBank, -0.26), 0.26, s * 0.16)), { color: '#264653', edges: false });
      if (S.ignition === 'coils') add('ignition-coil', E(box(L - 0.12, 0.04, 0.07).rotateX(s * -0.75).translate(0, 0.29, s * 0.36)), { color: '#111' });
    });
    add('intake-manifold', E(box(L - 0.06, 0.12, 0.3).translate(0, 0.29, 0)), alum);
    add('intake-manifold', E(box(0.5 * kL, 0.06, 0.2).translate(0.04, 0.37, 0)), alum);
    add('oil-system', E(box(L - 0.14, 0.1, 0.42).translate(0.02, -0.19, 0)), { color: '#30343b' });
    add('oil-system', E(cylY(0.05, 0.12, 10).translate(-0.26 * kL, -0.19, -0.3)), { color: '#1d4ed8', edges: false });
  } else if (boxer) {
    // flat engine: crankcase in the middle, a head + valve cover out on each side, plugs pointing sideways
    add('engine-block', E(box(L, 0.26, 0.4)), alum);
    both(s => add('engine-block', E(box(0.1, 0.07, 0.07).translate(0.02, -0.16, s * 0.17)), { color: BLACK })); // mounts
    both(s => {
      add('cylinder-heads', E(box(L - 0.02, 0.2, 0.12).translate(0, 0, s * 0.26)), alum);
      add('valve-covers', E(box(L - 0.06, 0.16, 0.05).translate(0, 0.01, s * 0.345)), { color: '#2b2d42', metal: 0.4 });
      for (let i = 0; i < perBank; i++) {
        add('spark-plugs', E(cylZ(0.016, 0.08, 6).translate(cylPos(i, perBank), 0.05, s * 0.39)), { color: '#e63946', edges: false });
        if (S.ignition === 'coils') add('ignition-coil', E(box(0.05, 0.05, 0.05).translate(cylPos(i, perBank), 0.05, s * 0.4)), { color: '#111' });
      }
      if (S.ignition !== 'coils') add('spark-plugs', E(tube([[cylPos(0, perBank), 0.06, s * 0.42], [0, 0.1, s * 0.43], [cylPos(perBank - 1, perBank), 0.06, s * 0.42], [fx - 0.1, 0.18, -0.24]], 0.008, 5)), { color: '#e63946', edges: false });
      add('exhaust-manifolds', E(box(L - 0.1, 0.05, 0.07).translate(0, -0.14, s * 0.26)), { color: '#a5714a', metal: 0.4, rough: 0.7 });
      add('intake-manifold', E(box(L - 0.12, 0.05, 0.12).rotateX(s * 0.5).translate(0, 0.16, s * 0.15)), alum);   // runners down to the heads
      add('fuel-injectors', E(cylX(0.012, L - 0.1, 6).translate(0, 0.13, s * 0.22)), { color: '#ced4da', edges: false });
      for (let i = 0; i < perBank; i++) add('fuel-injectors', E(cylY(0.016, 0.05, 6).translate(cylPos(i, perBank, -0.26), 0.11, s * 0.22)), { color: '#264653', edges: false });
    });
    add('exhaust-manifolds', E(box(0.07, 0.05, 0.56).translate(fx - 0.03, -0.24, 0)), { color: '#a5714a', metal: 0.4, rough: 0.7 }); // crossover under the front
    add('intake-manifold', E(box(L - 0.08, 0.08, 0.2).translate(0, 0.2, 0)), alum);
    add('oil-system', E(box(L * 0.7, 0.08, 0.26).translate(fx * 0.3, -0.17, 0)), { color: '#30343b' });   // pan sits forward, clear of the diff
    add('oil-system', E(cylY(0.05, 0.1, 10).translate(fx * 0.2, 0.2, -0.16)), { color: '#1d4ed8', edges: false });
  } else {
    add('engine-block', E(box(L, 0.3, 0.32)), iron);
    both(s => add('engine-block', E(box(0.1, 0.08, 0.08).translate(0.02, -0.12, s * 0.2)), { color: BLACK }));
    add('cylinder-heads', E(box(L, 0.12, 0.28).translate(0, 0.21, 0)), alum);
    add('valve-covers', E(box(L - 0.04, 0.06, 0.2).translate(0, 0.3, 0)), { color: '#2b2d42', metal: 0.4 });
    for (let i = 0; i < perBank; i++) add('spark-plugs', E(cylY(0.016, 0.12, 6).translate(cylPos(i, perBank), 0.32, 0.03)), { color: '#e63946', edges: false });
    if (S.ignition !== 'coils') add('spark-plugs', E(tube([[cylPos(0, perBank), 0.38, 0.03], [0, 0.42, 0.06], [cylPos(perBank - 1, perBank), 0.38, 0.03], [-fx + 0.06, 0.36, 0.1]], 0.008, 5)), { color: '#e63946', edges: false });
    add('exhaust-manifolds', E(box(L - 0.1, 0.1, 0.07).translate(0, 0.08, -0.2)), { color: '#a5714a', metal: 0.4, rough: 0.7 });
    add('intake-manifold', E(box(L - 0.08, 0.06, 0.16).translate(0, 0.2, 0.22)), alum);
    add('intake-manifold', E(box(L - 0.1, 0.12, 0.1).translate(0, 0.14, 0.33)), alum);
    add('fuel-injectors', E(cylX(0.012, L - 0.1, 6).translate(0, 0.25, 0.17)), { color: '#ced4da', edges: false });
    for (let i = 0; i < perBank; i++) add('fuel-injectors', E(cylY(0.016, 0.05, 6).translate(cylPos(i, perBank, -0.26), 0.22, 0.17)), { color: '#264653', edges: false });
    if (S.ignition === 'coils') {
      for (let i = 0; i < perBank; i++) add('ignition-coil', E(box(0.05, 0.05, 0.05).translate(cylPos(i, perBank), 0.355, 0.03)), { color: '#111' });
      add('ignition-coil', E(box(L - 0.1, 0.02, 0.03).translate(0, 0.36, 0.07)), { color: '#333', edges: false });
    }
    add('oil-system', E(box(L - 0.1, 0.1, 0.28).translate(0, -0.2, 0)), { color: '#30343b' });
    add('oil-system', E(cylY(0.05, 0.12, 10).translate(-0.12 * kL, -0.1, 0.22)), { color: '#1d4ed8', edges: false });
  }
  if (S.ignition === 'optispark') add('optispark', E(cylX(0.07, 0.08, 10).translate(fx + 0.02, -0.04, 0)), { color: '#1d1d1d' });
  if (S.ignition === 'distributor') {
    const dp = vee ? [-fx - 0.02, 0.36, 0] : [-fx + 0.06, 0.24, 0.12];
    add('distributor', E(cylY(0.05, 0.14, 10).translate(...dp)), { color: '#1d1d1d' });
    add('distributor', E(cylY(0.075, 0.05, 10).translate(dp[0], dp[1] + 0.09, dp[2])), { color: '#222' });
  }
  if (S.ignition !== 'coils') {
    // coil pack on its bracket; a boxer's sits low beside the intake (driver side) so it stays under a flat hood
    const cp = boxer ? [fx - 0.1, 0.22, -0.28] : [fx - 0.01, 0.34, -0.2];
    add('ignition-coil', E(box(0.08, 0.08, 0.08).translate(...cp)), { color: '#111' });
    add('ignition-coil', E(box(0.1, 0.03, 0.08).translate(cp[0], cp[1] - 0.05, cp[2])), { color: '#333', edges: false });
  }
  add('harmonic-balancer', E(cylX(0.1, 0.06, 14).translate(fx + 0.09, -0.16, 0)), { color: '#555b63' });
  // belt loop around pulleys
  const bx = fx + 0.14;
  add('serpentine-belt', E(tube([[bx, -0.27, 0], [bx, -0.12, 0.48], [bx, 0.32, 0.36], [bx, 0.18, 0.0], [bx, 0.29, -0.36], [bx, 0.12, -0.42], [bx, -0.2, -0.12]], 0.014, 5, true)), { color: '#111', edges: false });

  // ================= COOLING & HVAC =================
  const radX = nose - 0.24 + cs, radH = Math.min(0.48, S.noseY - RH - 0.08), radY = RH + 0.06 + radH / 2, radW = Z(1.4);
  add('radiator', box(0.06, radH, radW).translate(radX, radY, 0), { color: '#2f4858' });
  add('radiator', box(0.07, 0.06, radW + 0.02).translate(radX, radY + radH / 2 + 0.02, 0), { color: '#222' });
  add('ac-condenser', box(0.03, radH - 0.04, radW - 0.04).translate(nose - 0.17 + cs, radY, 0), { color: '#495057' });
  const fanR = Math.min(0.2, radH / 2 - 0.02);
  for (const fz of S.fans > 1 ? [Z(0.33), -Z(0.33)] : [Z(0.12)]) {
    add('cooling-fans', cylX(fanR, 0.06, 16).translate(nose - 0.32 + cs, radY, fz), { color: '#222' });
    add('cooling-fans', cylX(0.04, 0.08, 8).translate(nose - 0.35 + cs, radY, fz), { color: '#555', edges: false });
  }
  add('water-pump', E(cylX(0.09, 0.1, 12).translate(fx + 0.07, 0.08, 0)), alum);
  add('thermostat', E(cylY(0.04, 0.06, 8).translate(fx + 0.07, 0.19, 0)), alum);
  if (mid) {
    // coolant pipes from the engine forward under the floor to the radiator in the nose (and up to the heater core at the firewall)
    const uf = RH - 0.04, ef = xE + fx + 0.24;
    add('radiator-hoses', tube([ep(fx + 0.07, 0.2, 0.02), ep(fx + 0.2, -0.1, 0.2), [ef, uf, Z(0.3)], [radX - 0.3, uf, Z(0.3)], [radX - 0.03, radY + 0.15, Z(0.5)]], 0.028), { color: '#111', edges: false });
    add('radiator-hoses', tube([ep(fx + 0.07, 0, 0.06), ep(fx + 0.2, -0.15, -0.2), [ef, uf, Z(-0.3)], [radX - 0.3, uf, Z(-0.3)], [radX - 0.03, radY - 0.15, Z(-0.55)]], 0.028), { color: '#111', edges: false });
    add('radiator-hoses', tube([ep(fx - 0.01, 0.1, 0.2), [ef, uf, Z(0.18)], [cowlX - 0.1, uf, Z(0.18)], [cowlX + 0.05, 0.66 + dy, Z(0.5)]], 0.018), { color: '#111', edges: false });
  } else {
    add('radiator-hoses', tube([ep(fx + 0.07, 0.2, 0.02), ep(fx + 0.19, 0.3, 0.25), [radX - 0.03, radY + 0.22, Z(0.5)]], 0.028), { color: '#111', edges: false });
    add('radiator-hoses', tube([ep(fx + 0.07, 0, 0.06), ep(fx + 0.24, -0.12, -0.3), [radX - 0.03, radY - 0.2, Z(-0.55)]], 0.028), { color: '#111', edges: false });
    add('radiator-hoses', tube([ep(fx - 0.01, 0.1, 0.2), [X(1.5), 0.72 + dy, Z(0.55)], [cowlX + 0.05, 0.66 + dy, Z(0.5)]], 0.018), { color: '#111', edges: false });
  }
  add('coolant-reservoir', box(0.2, 0.16, 0.12).translate(X(1.75), 0.74 + dy, Z(0.8)), { color: '#f1f1e6', transparent: true, opacity: 0.85 });
  add('ac-compressor', E(cylX(0.09, 0.2, 12).translate(fx + (boxer ? 0.07 : 0.01), -0.05, boxer ? -0.38 : 0.38)), { color: '#adb5bd', metal: 0.5 });
  add('ac-accumulator', cylY(0.05, 0.2, 10).translate(cowlX + 0.11, 0.72 + dy, Z(0.55)), { color: '#5e6472' });
  add('heater-core', box(0.2, 0.18, 0.32).translate(cowlX - 0.15, 0.62 + dy, Z(0.38)), { color: '#4cc9f0' });
  add('blower-motor', cylZ(0.08, 0.12, 12).translate(cowlX + 0.1, 0.62 + dy, Z(0.66)), { color: '#3a506b' });

  // ================= FUEL & AIR =================
  let tb, acPos;   // throttle body inlet, air cleaner centre
  if (vee) {
    add('throttle-body', E(cylX(0.07, 0.12, 12).translate(fx + 0.04, 0.31, 0)), alum);
    tb = ep(fx + 0.12, 0.31, 0.04);
  } else if (boxer) {
    add('throttle-body', E(cylX(0.06, 0.1, 12).translate(fx - 0.01, 0.23, 0)), alum);   // on the front of the intake
    tb = ep(fx + 0.06, 0.23, 0.02);
  } else {
    add('throttle-body', E(cylX(0.06, 0.1, 12).translate(-fx - 0.02, 0.14, 0.33)), alum);
    tb = ep(-fx - 0.08, 0.14, 0.33);
  }
  // turbocharger (engine frame): boxer under the passenger bank, inline on the exhaust side, V outboard of the right bank
  let turbOut = null, inlet = tb;   // turbine outlet (downpipe start); where the air cleaner duct ends
  if (S.turbo) {
    // (a transverse inline's exhaust side faces the radiator, so its turbo tucks in low, below the fans)
    const T = boxer ? [-0.04, -0.24, 0.2] : vee ? [0, -0.02, 0.5] : trans ? [0.02, -0.2, -0.27] : [0.02, 0.02, -0.34];
    const tp = (dx, dyy = 0) => ep(T[0] + dx, T[1] + dyy, T[2]);
    add('turbocharger', E(cylX(0.065, 0.08, 12).translate(T[0] - 0.02, T[1], T[2])), { color: '#a5714a', metal: 0.5, rough: 0.6 });   // turbine
    add('turbocharger', E(cylX(0.035, 0.04, 10).translate(T[0] + 0.04, T[1], T[2])), { color: '#555b63', metal: 0.5 });               // centre section
    add('turbocharger', E(cylX(0.06, 0.07, 12).translate(T[0] + 0.095, T[1], T[2])), alum);                                         // compressor
    turbOut = tp(-0.08, -0.03);
    inlet = tp(0.15);
    const compOut = tp(0.1, 0.07);
    const icMode = mid ? 'mid' : S.intercooler === 'side' ? 'side' : scoop && !trans && S.intercooler !== 'front' ? 'top' : 'front';
    if (icMode === 'mid') {
      // standing in the side intake beside the engine
      const ic = [xE, yE + 0.12, Z(0.72)];
      add('intercooler', box(0.32, 0.26, 0.06).translate(...ic), { color: '#3d4a57', metal: 0.4 });
      add('intercooler', tube([compOut, [ic[0] - 0.2, ic[1] - 0.05, ic[2] - 0.05]], 0.03), { color: '#2b2b2b', edges: false });
      add('intercooler', tube([[ic[0] + 0.2, ic[1] + 0.05, ic[2] - 0.05], tb], 0.03), { color: '#2b2b2b', edges: false });
    } else if (icMode === 'side') {
      // side-mount intercooler standing in the passenger-side corner of the front bumper (VW 1.8T style)
      const icx = nose - 0.07, icy = RH + 0.18, icz = Z(0.6), cool = Z(0.78);
      add('intercooler', box(0.06, 0.22, 0.28).translate(icx, icy, icz), { color: '#3d4a57', metal: 0.4 });
      add('intercooler', tube([compOut, [radX - 0.14, RH + 0.2, cool], [icx - 0.04, icy - 0.06, icz + 0.1]], 0.03), { color: '#2b2b2b', edges: false });
      add('intercooler', tube([[icx - 0.04, icy + 0.07, icz - 0.1], [radX - 0.1, icy + 0.25, Z(0.68)], tb], 0.03), { color: '#2b2b2b', edges: false });
    } else if (icMode === 'top') {
      // top-mount intercooler right under the scoop, outlet straight down into the throttle body
      const icX = (scoop.x0 + scoop.x1) / 2, icY = hoodAt(icX + 0.2) - 0.065;   // clear of the hood at its front (lower) end
      add('intercooler', box(0.4, 0.07, Math.min(scoop.w, Z(0.58))).translate(icX, icY, 0), { color: '#3d4a57', metal: 0.4 });
      // charge pipe: boxer runs back under the head, then up behind it; others go straight up behind the engine
      const up = boxer ? [ep(-fx - 0.03, -0.2, 0.16), ep(-fx - 0.04, 0.18, 0.3)] : [ep(-fx - 0.04, 0.02, T[2] + 0.08)];
      add('intercooler', tube([compOut, ...up, [icX - 0.18, icY - 0.02, Z(0.2)]], 0.032), { color: '#adb5bd', metal: 0.6, edges: false });
      add('intercooler', tube([[icX + 0.1, icY - 0.035, Z(-0.1)], [tb[0] + 0.02, (icY + tb[1]) / 2, tb[2] - 0.04], tb], 0.035), { color: '#2b2b2b', edges: false });
    } else {
      // front-mount intercooler ahead of the A/C condenser, pipes round both sides of the radiator
      const icx = Math.min(nose - 0.11 + cs, nose - 0.075), icH = Math.min(0.3, radH * 0.6), icy = RH + 0.04 + icH / 2, icW = radW;
      add('intercooler', box(0.05, icH, icW).translate(icx, icy, 0), { color: '#3d4a57', metal: 0.4 });
      add('intercooler', tube([compOut, [radX - 0.12, icy + 0.1, Z(0.78)], [icx - 0.02, icy, icW / 2 - 0.02]], 0.032), { color: '#adb5bd', metal: 0.6, edges: false });
      add('intercooler', tube([[icx - 0.02, icy, -icW / 2 + 0.02], [radX - 0.12, icy + 0.15, Z(-0.78)], tb], 0.032), { color: '#adb5bd', metal: 0.6, edges: false });
    }
  }
  // intake parts drop with a low hood (no change for the Fleetwood)
  const ia = Math.min(0, hoodAt(nose - 0.44) - 0.065 - (0.82 + dy));
  if (mid) acPos = [xE - fx * 0.3, yE + 0.2, Z(-0.66)];
  else if (trans) acPos = [xE - 0.05, yE + 0.26, Z(-0.47)];
  else acPos = [nose - 0.42, 0.76 + dy + ia, Z(0.6)];
  add('air-cleaner', box(0.32, 0.16, 0.3).translate(...acPos), { color: '#222' });
  const maf = trans || mid ? [(inlet[0] + acPos[0]) / 2, (inlet[1] + acPos[1]) / 2 + 0.03, (inlet[2] + acPos[2]) / 2] : [nose - 0.44, 0.82 + dy + ia, Z(0.32)];
  // a turbo's inlet duct drops down past the front of the passenger bank
  const duct = mid ? [inlet, maf, [acPos[0] + 0.12, acPos[1] + 0.04, acPos[2] + 0.12]]
    : trans ? [inlet, maf, [acPos[0], acPos[1], acPos[2] + 0.14]]
    : S.turbo && boxer ? [inlet, ep(fx + 0.05, -0.2, 0.3), ep(fx + 0.05, 0.05, 0.44), [acPos[0] - 0.04, acPos[1] - 0.08, acPos[2] - 0.1]]
    : [inlet, [nose - 0.44, 0.84 + dy + ia, Z(0.18)], [nose - 0.44, 0.8 + dy + ia, Z(0.44)]];
  add('air-cleaner', tube(duct, 0.06, 8), { color: '#2b2b2b', edges: false });
  add('maf', (trans || mid ? cylX(0.065, 0.08, 10) : cylZ(0.065, 0.08, 10)).translate(...maf), { color: '#6c757d' });
  const tankAhead = S.fuelTank === 'ahead';
  // mid-engine: a flat tank under the seats (where a front-engine car has its transmission tunnel and rear seat)
  const tankX = mid ? cowlX - 0.95 : tankAhead ? xR + 0.55 : xR - 0.61, tankY = mid ? RH - 0.06 : tankAhead ? RH - 0.02 : 0.44 + dy;
  add('fuel-tank', box(0.6, mid ? 0.12 : tankAhead ? 0.2 : 0.24, mid || tankAhead ? Z(0.9) : 0.7).translate(tankX, tankY, 0), { color: '#495057' });
  add('fuel-pump', cylY(0.06, 0.06, 10).translate(tankX + 0.12, tankY + (mid ? 0.08 : tankAhead ? 0.13 : 0.15), 0.12), { color: '#f77f00' });
  const fl0 = mid ? [tankX - 0.28, tankY, Z(-0.3)] : [tankX + 0.28, tankY - 0.02, Z(-0.3)];
  const flt = mid ? [fl0[0] - 0.4, RH - 0.05, Z(-0.45)] : [fl0[0] + 0.6, 0.3 + dy, Z(-0.5)];
  add('fuel-filter', cylX(0.03, 0.16, 8).translate(flt[0] + 0.1, flt[1], flt[2]), { color: '#f77f00' });
  const fuelPts = [fl0, flt];
  if (!mid && X(0) > flt[0] + 0.3) fuelPts.push([X(0), 0.3 + dy, Z(-0.55)]);
  if (!mid) fuelPts.push([X(1.15), 0.33 + dy, Z(-0.5)]);
  fuelPts.push(ep(-0.13, boxer ? 0.13 : 0.22, vee ? -0.22 : boxer ? -0.22 : 0.2), ep(0.02, boxer ? 0.13 : 0.3, vee ? -0.16 : boxer ? -0.22 : 0.17));
  add('fuel-filter', tube(fuelPts, 0.008), { color: '#ffb703', edges: false });
  add('evap', cylY(0.06, 0.2, 10).translate(nose - 0.39, 0.5 + dy, Z(-0.78)), { color: '#333' });

  // ================= ELECTRICAL =================
  const batX = X(1.95);
  add('battery', box(0.26, 0.2, 0.17).translate(batX, 0.68 + dy, Z(-0.72)), { color: '#22223b' });
  add('battery', box(0.05, 0.03, 0.04).translate(batX - 0.07, 0.8 + dy, Z(-0.72)), { color: '#e63946', edges: false });
  add('battery', tube([[batX - 0.07, 0.8 + dy, Z(-0.72)], [X(1.7), 0.6 + dy, Z(-0.55)],
    ...(mid ? [[cowlX - 0.05, RH - 0.04, Z(-0.55)], [xE + fx + 0.2, RH - 0.04, Z(-0.3)]] : []), ep(-fx + 0.15, -0.12, 0.22)], 0.012), { color: '#e63946', edges: false });
  // boxer: alternator tucked in on top, starter on the driver side (the passenger side has the turbo and intake duct)
  add('alternator', E(cylX(0.09, 0.16, 12).translate(fx + 0.04, 0.23, boxer ? 0.24 : 0.34)), { color: '#adb5bd', metal: 0.5 });
  add('starter', E(cylX(0.06, 0.22, 10).translate(-fx + 0.1, -0.14, boxer ? -0.27 : 0.27)), { color: '#343a40' });
  add('pcm', box(0.06, 0.22, 0.16).translate(nose - 0.36, 0.56 + dy, Z(-0.74)), { color: '#6c757d' });
  add('underhood-fuses', box(0.2, 0.09, 0.17).translate(cowlX + 0.15, 0.78 + dy, Z(0.76)), { color: '#111' });
  add('ip-fuses', box(0.12, 0.16, 0.04).translate(cowlX - 0.25, S.hoodY - 0.315, Z(-0.84)), { color: '#ffd166' });
  both(s => add('horns', cylX(0.05, 0.05, 10).translate(nose - 0.12, 0.48 + dy, s * Z(0.58)), { color: '#111' }));
  add('ebcm', box(0.18, 0.1, 0.12).translate(pickup ? cowlX + 0.3 : tail + 0.7, 0.72 + dy, Z(-0.76)), { color: '#6c757d' });
  add('wiring', tube([[nose - 0.34, 0.55 + dy, Z(-0.82)], [X(1.6), 0.8 + dy, Z(-0.84)], [cowlX + 0.08, 0.82 + dy, Z(-0.6)], [cowlX - 0.17, 0.62 + dy, Z(-0.7)], [X(0.2), 0.33 + dy, Z(-0.86)], [X(-2.0), 0.33 + dy, Z(-0.86)], [tail + 0.3, 0.7 + dy, Z(-0.82)]], 0.012), { color: '#111', edges: false });
  add('wiring', tube([[nose - 0.34, 0.55 + dy, Z(0.82)], [X(1.6), 0.8 + dy, Z(0.84)], [cowlX + 0.15, 0.8 + dy, Z(0.76)]], 0.012), { color: '#111', edges: false });

  // ================= DRIVETRAIN =================
  const dtGrey = { color: '#9ba3ae', metal: 0.4 }, axleGrey = { color: '#6c757d' };
  const hubZ = TRACK - 0.13;
  /** CV half shaft from (x, y, z0) out to the wheel hub on side s */
  const halfShaft = (id, x, y, z0, s) => {
    const z1 = s * hubZ;
    add(id, rod([x, y, z0], [x, WR, z1], 0.024, 8), { color: '#adb5bd', metal: 0.5, edges: false });
    for (const [zc, rr] of [[z0 + s * 0.07, 0.05], [z1 - s * 0.07, 0.055]]) add(id, cylZ(rr, 0.1, 10).translate(x, y + (WR - y) * ((zc - z0) / (z1 - z0)), zc), { color: '#222' });
  };
  let tOut;   // where the propshaft leaves the gearbox (rwd / 4x4 / awd)
  if (mid) {
    // transaxle behind the engine: bellhousing, gearbox reaching past the axle line, differential on it, half shafts to the rear wheels
    add('transaxle', E(new THREE.CylinderGeometry(0.15, 0.22, 0.3, 10).rotateZ(Math.PI / 2).translate(-fx - 0.15, -0.04, 0)), dtGrey);
    const g0 = ep(-fx - 0.3, 0, 0)[0], g1 = Math.min(g0 - 0.25, xR - 0.32);
    add('transaxle', box(g0 - g1, 0.26, 0.32).translate((g0 + g1) / 2, WR + 0.04, 0), dtGrey);
    add('transaxle', new THREE.SphereGeometry(0.13, 10, 8).translate(xR, WR + 0.02, 0), dtGrey);
    both(s => halfShaft('half-shafts', xR, WR + 0.02, 0, s));
    if (S.drive === 'awd') {
      // quattro-style: a propshaft from the gearbox forward under the engine and the cabin to a front differential
      const fd = [xF - 0.02, WR + 0.02, 0];
      add('driveshaft', rod([g0 - 0.05, RH - 0.03, -0.14], [fd[0] - 0.14, fd[1] - 0.02, fd[2]], 0.035, 10), { color: '#adb5bd', metal: 0.5, edges: false });
      add('front-axle', new THREE.SphereGeometry(0.13, 10, 8).translate(...fd), axleGrey);
      both(s => halfShaft('half-shafts', fd[0], fd[1], fd[2], s));
    }
  } else if (fwdish) {
    // transaxle on the engine's rear face, differential on the front axle line
    add('transaxle', E(new THREE.CylinderGeometry(0.15, 0.24, 0.36, 10).rotateZ(Math.PI / 2).translate(-fx - 0.18, -0.04, 0)), dtGrey);
    const dz = trans ? ep(-fx - 0.2, 0, 0)[2] : 0;
    add('transaxle', new THREE.SphereGeometry(0.12, 10, 8).translate(xF, WR + 0.02, dz), dtGrey);
    both(s => halfShaft('half-shafts', xF, WR + 0.02, dz, s));
    if (S.drive === 'awd') {
      add('transaxle', box(0.16, 0.14, 0.16).translate(xF - 0.12, WR + 0.02, dz + 0.12), { color: '#5c636e' }); // transfer unit
      tOut = [xF - 0.2, WR + 0.02, 0];
    }
  } else {
    add('transmission', E(new THREE.CylinderGeometry(0.12, 0.27, 0.85, 10).rotateZ(Math.PI / 2).translate(-fx - 0.42, -0.06, 0)), dtGrey);
    add('transmission', E(box(0.42, 0.04, 0.3).translate(-fx - 0.48, -0.23, 0)), { color: '#5c636e' });
    if (S.drive === '4x4') {
      add('transfer-case', E(box(0.3, 0.3, 0.28).translate(-fx - 0.99, -0.12, -0.05)), { color: '#5c636e' });
      tOut = ep(-fx - 1.15, -0.09, 0);
      // front driveshaft + front differential + front half shafts (independent front)
      const fd = [xF + 0.02, WR + 0.02, -0.12];
      add('driveshaft', rod(ep(-fx - 0.9, -0.15, -0.16), [fd[0] - 0.12, fd[1], fd[2]], 0.035, 10), { color: '#adb5bd', metal: 0.5, edges: false });
      add('front-axle', new THREE.SphereGeometry(0.14, 10, 8).translate(...fd), axleGrey);
      add('front-axle', cylX(0.05, 0.12, 10).translate(fd[0] - 0.14, fd[1], fd[2]), axleGrey);
      both(s => halfShaft('half-shafts', fd[0], fd[1], fd[2], s));
    } else {
      add('transmission', E(cylX(0.07, 0.3, 10).translate(-fx - 0.99, -0.08, 0)), dtGrey);
      tOut = ep(-fx - 1.15, -0.09, 0);
    }
  }
  if (tOut) {
    const A = tOut, B = [xR + 0.14, WR + 0.01, 0];
    const ang = Math.atan2(A[1] - B[1], A[0] - B[0]), len = Math.hypot(A[0] - B[0], A[1] - B[1]) + 0.02;
    add('driveshaft', new THREE.CylinderGeometry(0.045, 0.045, len, 10).rotateZ(Math.PI / 2 + ang).translate((A[0] + B[0]) / 2, (A[1] + B[1]) / 2, 0), { color: '#adb5bd', metal: 0.5, edges: false });
    add('driveshaft', box(0.06, 0.08, 0.08).translate(A[0], A[1], 0), { color: '#555' });
    add('driveshaft', box(0.06, 0.08, 0.08).translate(B[0], B[1], 0), { color: '#555' });
    // rear differential: live axle tube or independent half shafts
    const live = S.rearSusp === 'solid' || S.rearSusp === 'leaf';
    add('rear-axle', new THREE.SphereGeometry(live ? 0.17 : 0.14, 10, 8).translate(xR, WR, 0.02), axleGrey);
    add('rear-axle', cylX(0.06, 0.16, 10).translate(xR + 0.18, WR, 0.02), axleGrey);
    if (live) add('rear-axle', cylZ(0.045, 2 * TRACK - 0.18, 10).translate(xR, WR, 0), axleGrey);
    else both(s => halfShaft('rear-axle', xR, WR, 0.02, s));
  }

  // ================= SUSPENSION & STEERING =================
  const susp = { color: '#2d6a4f' }, spring = { color: '#06d6a0', edges: false }, shock = { color: '#f8f9fa', edges: false };
  both(s => {
    add('knuckles', box(0.12, 0.3, 0.06).translate(xF, 0.38 + dw, s * ZT(0.64)), { color: '#40916c' });
    add('knuckles', cylZ(0.07, 0.08, 10).translate(xF, WR, s * ZT(0.68)), { color: '#555' });
    if (S.frontSusp === 'strut') {
      add('front-control-arms', beam([xF + 0.15, 0.22 + dw, s * ZT(0.3)], [xF, 0.22 + dw, s * ZT(0.63)], 0.26, 0.04), susp);
      const top = [xF - 0.04, S.hoodY - 0.1, s * ZT(0.55)];
      add('front-shocks', rod([xF - 0.02, WR + 0.05, s * ZT(0.62)], top, 0.03, 8), shock);
      add('front-springs', helix(xF - 0.035, s * ZT(0.57), WR + 0.22, S.hoodY - 0.16, 0.07, 5), spring);
    } else {
      add('front-control-arms', beam([xF + 0.12, 0.25 + dw, s * ZT(0.38)], [xF, 0.24 + dw, s * ZT(0.63)], 0.24, 0.04), susp);
      add('front-control-arms', beam([xF + 0.08, 0.56 + dw, s * ZT(0.42)], [xF, 0.53 + dw, s * ZT(0.62)], 0.18, 0.035), susp);
      add('front-springs', helix(xF + 0.02, s * ZT(0.5), 0.27 + dw, 0.53 + dw, 0.075, 5), spring);
      add('front-shocks', cylY(0.022, 0.32, 8).translate(xF + 0.02, 0.41 + dw, s * ZT(0.5)), shock);
    }
    // rear
    switch (S.rearSusp) {
      case 'solid':
        add('rear-suspension', helix(xR, s * ZT(0.47), 0.4 + dw, 0.64 + dw, 0.08, 4), spring);
        add('rear-suspension', beam([xR - 0.16, 0.36 + dw, s * ZT(0.6)], [xR - 0.26, 0.66 + dw, s * ZT(0.64)], 0.035, 0.035), shock);
        add('rear-suspension', beam([xR + 0.05, 0.3 + dw, s * ZT(0.55)], [xR + 0.62, 0.3 + dw, s * ZT(0.6)], 0.06, 0.05), susp);
        add('rear-suspension', beam([xR + 0.05, 0.5 + dw, s * ZT(0.14)], [xR + 0.5, 0.45 + dw, s * ZT(0.34)], 0.05, 0.04), susp);
        break;
      case 'leaf':
        for (let i = 0; i < 3; i++) {
          const yy = WR - 0.07 - i * 0.022, l = 0.7 - i * 0.18;
          add('rear-suspension', beam([xR + l, yy + 0.05, s * ZT(0.55)], [xR, yy, s * ZT(0.55)], 0.06, 0.018), susp);
          add('rear-suspension', beam([xR, yy, s * ZT(0.55)], [xR - l, yy + 0.05, s * ZT(0.55)], 0.06, 0.018), susp);
        }
        add('rear-suspension', beam([xR - 0.16, WR - 0.02, s * ZT(0.48)], [xR - 0.24, WR + 0.3, s * ZT(0.5)], 0.035, 0.035), shock);
        break;
      case 'beam':
        add('rear-suspension', beam([xR + 0.55, WR + 0.03, s * ZT(0.6)], [xR, WR, s * ZT(0.62)], 0.06, 0.08), susp);
        add('rear-suspension', helix(xR + 0.06, s * ZT(0.5), WR + 0.02, WR + 0.25, 0.07, 4), spring);
        add('rear-suspension', beam([xR - 0.08, WR, s * ZT(0.58)], [xR - 0.12, WR + 0.38, s * ZT(0.56)], 0.035, 0.035), shock);
        add('rear-suspension', cylZ(0.06, 0.08, 10).translate(xR, WR, s * ZT(0.68)), { color: '#555' }); // hub / bearing
        break;
      case 'strut':
        add('rear-suspension', rod([xR - 0.02, WR + 0.05, s * ZT(0.62)], [xR - 0.04, S.beltY - 0.05, s * ZT(0.55)], 0.03, 8), shock);
        add('rear-suspension', helix(xR - 0.035, s * ZT(0.57), WR + 0.22, S.beltY - 0.1, 0.07, 5), spring);
        add('rear-suspension', beam([xR + 0.05, WR - 0.1, s * ZT(0.2)], [xR, WR - 0.1, s * ZT(0.62)], 0.05, 0.04), susp);
        add('rear-suspension', beam([xR + 0.5, WR - 0.08, s * ZT(0.55)], [xR, WR - 0.08, s * ZT(0.62)], 0.04, 0.04), susp);
        add('rear-suspension', box(0.1, 0.26, 0.06).translate(xR, WR, s * ZT(0.64)), { color: '#40916c' });
        break;
      default: // independent (upper + lower arms, coil-over)
        add('rear-suspension', box(0.1, 0.26, 0.06).translate(xR, WR, s * ZT(0.64)), { color: '#40916c' });
        add('rear-suspension', beam([xR + 0.1, WR - 0.11, s * ZT(0.3)], [xR, WR - 0.12, s * ZT(0.63)], 0.22, 0.04), susp);
        add('rear-suspension', beam([xR + 0.06, WR + 0.18, s * ZT(0.36)], [xR, WR + 0.17, s * ZT(0.62)], 0.14, 0.03), susp);
        add('rear-suspension', helix(xR - 0.08, s * ZT(0.5), WR - 0.06, WR + 0.22, 0.065, 5), spring);
        add('rear-suspension', rod([xR - 0.08, WR - 0.1, s * ZT(0.5)], [xR - 0.08, WR + 0.26, s * ZT(0.5)], 0.022, 8), shock);
    }
  });
  if (S.rearSusp === 'beam') add('rear-suspension', box(0.09, 0.1, 2 * ZT(0.6)).translate(xR + 0.15, WR - 0.03, 0), susp); // twist beam
  if (S.steering === 'rack') {
    const ry = WR + 0.02, rx = xF - 0.14, re = ZT(0.42);
    add('steering-rack', cylZ(0.03, 2 * re, 10).translate(rx, ry, 0), { color: '#1b4332' });
    both(s => add('steering-rack', cylZ(0.045, 0.1, 10).translate(rx, ry, s * (re - 0.05)), { color: '#111', edges: false })); // boots
    add('steering-rack', box(0.1, 0.1, 0.1).translate(rx, ry + 0.03, Z(-0.3)), { color: '#1b4332' });
    add('steering-rack', tube([[rx, ry + 0.08, Z(-0.3)], [(rx + cowlX) / 2, (ry + S.hoodY - 0.315) / 2 + 0.05, Z(-0.38)], [cowlX + 0.01, S.hoodY - 0.315, zD]], 0.02), { color: '#555', edges: false });
    both(s => add('steering-linkage', beam([rx, ry, s * re], [rx + 0.02, WR, s * ZT(0.66)], 0.025, 0.025), { color: '#52b788' }));
  } else {
    both(s => add('steering-linkage', beam([xF - 0.16, 0.3 + dw, s * ZT(0.38)], [xF - 0.14, 0.33 + dw, s * ZT(0.66)], 0.025, 0.025), { color: '#52b788' }));
    add('steering-linkage', cylZ(0.02, ZT(0.78), 8).translate(xF - 0.16, 0.3 + dw, 0), { color: '#52b788', edges: false });
    add('steering-linkage', box(0.16, 0.04, 0.04).translate(xF - 0.06, 0.33 + dw, ZT(-0.42)), { color: '#52b788' }); // pitman
    add('steering-linkage', box(0.16, 0.04, 0.04).translate(xF - 0.06, 0.33 + dw, ZT(0.42)), { color: '#52b788' });  // idler
    add('steering-gear', box(0.16, 0.13, 0.13).translate(xF + 0.1, 0.4 + dw, ZT(-0.48)), { color: '#1b4332' });
    add('steering-gear', tube([[xF + 0.1, 0.46 + dw, ZT(-0.48)], [X(1.2), 0.58 + dy, Z(-0.44)], [cowlX + 0.01, S.hoodY - 0.315, zD]], 0.02), { color: '#555', edges: false });
  }
  add('power-steering-pump', E(cylX(0.075, 0.12, 12).translate(fx + 0.04, 0.2, -0.35)), { color: '#adb5bd', metal: 0.5 });
  const sb = xF + 0.1;
  add('sway-bar', tube([[sb, 0.27 + dw, ZT(-0.6)], [sb + 0.2, 0.28 + dw, ZT(-0.35)], [sb + 0.22, 0.28 + dw, 0], [sb + 0.2, 0.28 + dw, ZT(0.35)], [sb, 0.27 + dw, ZT(0.6)]], 0.016), { color: '#2d6a4f', edges: false });

  // ================= BRAKES =================
  both(s => {
    if (S.frontBrakes === 'drum') add('front-drums', cylZ(WR - 0.11, 0.08, 16).translate(xF, WR, s * ZT(0.7)), { color: '#5a5a5a', metal: 0.5 });
    else {
      add('front-rotors', cylZ(WR - 0.1, 0.03, 18).translate(xF, WR, s * ZT(0.715)), { color: '#9a9a9a', metal: 0.7, edges: false });
      add('front-calipers', box(0.12, 0.15, 0.08).rotateZ(0.6).translate(xF - 0.17 * kw, WR + 0.12 * kw, s * ZT(0.715)), { color: '#ef476f' });
    }
    if (S.rearBrakes === 'disc') {
      add('rear-discs', cylZ(WR - 0.12, 0.025, 18).translate(xR, WR, s * ZT(0.715)), { color: '#9a9a9a', metal: 0.7, edges: false });
      add('rear-discs', box(0.1, 0.13, 0.07).rotateZ(-0.6).translate(xR + 0.15 * kw, WR + 0.11 * kw, s * ZT(0.715)), { color: '#ef476f' });
    } else add('rear-drums', cylZ(WR - 0.11, 0.08, 16).translate(xR, WR, s * ZT(0.7)), { color: '#5a5a5a', metal: 0.5 });
  });
  // drop it under a low hood when it would show through (S-10 / Sonoma); every other car keeps it where it was
  const mcOver = 0.915 + dy - hoodAt(cowlX + 0.26), mcY = mcOver > 0.03 ? -mcOver - 0.02 : 0;
  add('master-cylinder', box(0.2, 0.07, 0.08).translate(cowlX + 0.16, 0.83 + dy + mcY, Z(-0.48)), { color: '#adb5bd', metal: 0.5 });
  add('master-cylinder', box(0.12, 0.05, 0.1).translate(cowlX + 0.16, 0.89 + dy + mcY, Z(-0.48)), { color: '#f8f9fa', transparent: true, opacity: 0.9 });
  add('master-cylinder', cylX(0.16, 0.12, 16).translate(cowlX + 0.07, 0.76 + dy + mcY, Z(-0.48)), { color: '#343a40', metal: 0.4 });
  add('abs-modulator', box(0.14, 0.12, 0.14).translate(cowlX + 0.25, 0.62 + dy, Z(-0.66)), { color: '#ef476f' });
  add('parking-brake', box(0.04, 0.1, 0.06).rotateZ(0.5).translate(cowlX - 0.19, 0.5 + dy, Z(-0.66)), { color: '#333' });
  both(s => add('parking-brake', tube([[X(0.2), 0.31 + dy, Z(-0.25)], [X(-0.8), 0.3 + dy, s * Z(0.35)], [xR + 0.05, 0.33 + dw, s * ZT(0.64)]], 0.006), { color: '#ced4da', edges: false }));
  // brake lines: hard lines from the master cylinder to the ABS unit, out to each front wheel, back along the driver-side rail to the rear,
  // then a short rubber hose at every wheel
  {
    const bl = { color: '#b9a27a', metal: 0.6, edges: false }, hose = { color: '#222', edges: false };
    const mc = [cowlX + 0.24, 0.8 + dy, Z(-0.48)], abs = [cowlX + 0.25, 0.62 + dy, Z(-0.66) + 0.07];
    const line = (pts) => add('brake-lines', tube(pts, 0.005, 5), bl);
    const flex = (a, b) => add('brake-lines', tube([a, b], 0.009, 6), hose);
    line([mc, [cowlX + 0.28, 0.78 + dy, Z(-0.56)], abs]);
    both(s => {
      const end = [xF + 0.08, WR + 0.16, s * ZT(0.52)];
      line([abs, s < 0 ? [xF + 0.25, 0.5 + dy, Z(-0.56)] : [cowlX + 0.2, 0.56 + dy, 0], ...(s > 0 ? [[xF + 0.25, 0.5 + dy, Z(0.56)]] : []), end]);
      flex(end, [xF + 0.02, WR + 0.08, s * ZT(0.66)]);
    });
    const back = [xR + 0.5, 0.34 + dy, Z(-0.56)];
    line([abs, [cowlX + 0.12, 0.36 + dy, Z(-0.56)], [cowlX - 0.3, 0.33 + dy, Z(-0.56)], back]);
    const live = S.rearSusp === 'solid' || S.rearSusp === 'leaf';
    if (live) {
      // to the T-fitting on the axle, then along the axle tube to each wheel
      const t = [xR + 0.06, WR + 0.08, -0.08];
      flex(back, t);
      both(s => { line([t, [xR + 0.06, WR + 0.06, s * ZT(0.55)], [xR + 0.03, WR + 0.04, s * ZT(0.66)]]); });
    } else {
      both(s => {
        const end = [xR + 0.2, WR + 0.12, s * ZT(0.5)];
        line([back, ...(s > 0 ? [[xR + 0.42, 0.36 + dy, 0]] : []), end]);
        flex(end, [xR + 0.04, WR + 0.08, s * ZT(0.66)]);
      });
    }
  }

  // ================= EXHAUST =================
  const exh = { color: '#a5714a', metal: 0.4, rough: 0.7 };
  const pipeY = 0.24 + dy;
  const sides = S.exhaust === 'dual' ? [1, -1] : [-1];
  if (mid) {
    // headers off the back of the engine, past the transaxle to one transverse muffler behind the axle, tail pipes out the back
    const mx = Math.max(xR - 0.55, tail + 0.3);
    for (const s of sides) {
      const head = turbOut ? [turbOut, [turbOut[0] - 0.2, pipeY + 0.1, turbOut[2]]]
        : vee ? [ep(-0.28 * kL, -0.04, s * 0.4), ep(-0.43 * kL, -0.23, s * 0.36)]
        : boxer ? [ep(0, -0.2, s * 0.26), ep(-fx, -0.24, s * 0.26)] : [ep(-0.28 * kL, 0.04, -0.24), ep(-0.43 * kL, -0.23, -0.3)];
      add('mufflers', tube([...head, [xR + 0.1, pipeY + 0.06, s * Z(0.36)], [mx + 0.1, WR - 0.02, s * Z(0.36)]], 0.03), { ...exh, edges: false });
      add('mufflers', tube([[mx - 0.08, WR + 0.02, s * Z(0.42)], [tail - 0.06, WR + 0.0, s * Z(0.42)]], 0.03), { ...exh, edges: false });
    }
    add('mufflers', box(0.22, 0.18, Z(1.1)).translate(mx, WR + 0.02, 0), { color: '#7f5539', metal: 0.4 });
    add('catalytic', box(0.4, 0.11, 0.2).translate(xE - fx + 0.15, pipeY + 0.06, Z(-0.36)), { color: '#c0844a', metal: 0.5 });
    add('o2-sensor', cylY(0.016, 0.07, 6).translate(xE - fx + 0.4, pipeY + 0.12, Z(-0.36)), { color: '#ffd166', edges: false });
  }
  for (const s of mid ? [] : sides) {
    // downpipe(s) from the manifold(s) to the cat
    let head;
    if (turbOut && trans) head = [turbOut, [turbOut[0] + 0.02, pipeY + 0.02, turbOut[2]], [xE - 0.2, pipeY, 0.12]];   // down, then back under the engine
    else if (turbOut) head = [turbOut, [turbOut[0] - 0.25, Math.min(turbOut[1], pipeY + 0.04), turbOut[2] * 0.5]];   // downpipe from the turbine
    else if (trans) head = [ep(0, 0.02, -0.26), ep(0, -0.22, -0.34), [xE - 0.2, pipeY, 0.12]];
    else if (boxer) head = [ep(fx - 0.03, -0.26, s * 0.1), ep(-fx - 0.05, -0.26, s * 0.06)];
    else if (vee) head = [ep(-0.28 * kL, -0.04, s * 0.4), ep(-0.43 * kL, -0.23, s * 0.36)];
    else head = [ep(-0.28 * kL, 0.04, -0.24), ep(-0.43 * kL, -0.23, -0.3)];
    add('mufflers', tube([...head, [X(0.85), pipeY, s * 0.18], [X(0.55), pipeY, 0.12]], 0.03), { ...exh, edges: false });
    add('mufflers', tube([[X(-0.05), pipeY, 0.12], [X(-0.35), pipeY, s * Z(0.4)]], 0.03), { ...exh, edges: false });
    if (!tankAhead) {
      // muffler under the rear seat, tail pipe kicks up over the axle
      add('mufflers', box(0.6, 0.13, 0.22).translate(X(-0.7), pipeY, s * Z(0.42)), { color: '#7f5539', metal: 0.4 });
      add('mufflers', tube([[X(-1.0), pipeY, s * Z(0.44)], [X(-1.25), 0.3 + dy, s * Z(0.46)], [xR, 0.58 + dw, s * Z(0.48)], [X(-1.9), 0.32 + dy, s * Z(0.48)], [tail - 0.08, 0.27 + dy, s * Z(0.46)]], 0.028), { ...exh, edges: false });
    } else {
      // pipe runs beside the tank and under the rear axle beam, muffler behind the axle
      add('mufflers', tube([[X(-0.35), pipeY, s * Z(0.4)], [tankX + 0.4, pipeY, s * Z(0.5)], [xR + 0.25, pipeY, s * Z(0.5)], [xR - 0.2, pipeY + 0.03, s * Z(0.38)]], 0.028), { ...exh, edges: false });
      add('mufflers', box(0.5, 0.13, 0.26).translate(xR - 0.48, pipeY + 0.04, s * Z(0.35)), { color: '#7f5539', metal: 0.4 });
      add('mufflers', tube([[xR - 0.73, pipeY + 0.04, s * Z(0.4)], [tail - 0.08, 0.27 + dy, s * Z(0.46)]], 0.028), { ...exh, edges: false });
    }
  }
  if (!mid) {
    add('catalytic', box(0.5, 0.11, 0.24).translate(X(0.25), pipeY, 0.12), { color: '#c0844a', metal: 0.5 });
    add('o2-sensor', cylY(0.016, 0.07, 6).translate(X(0.75), 0.28 + dy, 0.15), { color: '#ffd166', edges: false });
  }

  // ================= FRAME =================
  const fr = { color: '#3d4452' };
  if (S.frame === 'ladder') {
    const rail = [[2.6, 0.3, 0.42], [1.05, 0.3, 0.42], [0.55, 0.28, 0.65], [-1.1, 0.28, 0.65], [-1.35, 0.5, 0.6], [-1.85, 0.5, 0.6], [-2.05, 0.4, 0.56], [-2.9, 0.4, 0.56]];
    both(s => {
      for (let i = 1; i < rail.length; i++) {
        const [x0, y0, z0] = rail[i - 1], [x1, y1, z1] = rail[i];
        add('frame', beam([X(x0), y0 + dy, s * Z(z0)], [X(x1), y1 + dy, s * Z(z1)], 0.08, 0.12), fr);
      }
    });
    for (const [x, y, w] of [[2.6, 0.3, 0.84], [1.55, 0.24, 0.84], [0.45, 0.28, 1.3], [-1.05, 0.28, 1.3], [-2.02, 0.42, 1.12], [-2.88, 0.4, 1.12]]) {
      add('frame', box(0.08, 0.08, Z(w)).translate(X(x), y + dy, 0), fr);
    }
  } else {
    // unibody: front subframe, frame rails, rear crossmember
    both(s => {
      add('frame', beam([nose - 0.1, 0.32 + dy, s * Z(0.5)], [cowlX + 0.05, 0.3 + dy, s * Z(0.5)], 0.07, 0.1), fr);
      add('frame', beam([cowlX + 0.05, 0.3 + dy, s * Z(0.5)], [cowlX - 0.3, 0.26 + dy, s * Z(0.62)], 0.07, 0.08), fr);
      add('frame', beam([cowlX - 0.3, 0.26 + dy, s * Z(0.62)], [xR + 0.5, 0.26 + dy, s * Z(0.62)], 0.07, 0.06), fr);
      add('frame', beam([xR + 0.5, 0.26 + dy, s * Z(0.62)], [tail + 0.05, 0.34 + dy, s * Z(0.6)], 0.07, 0.08), fr);
    });
    add('frame', box(0.1, 0.06, Z(1.0)).translate(xF - 0.02, 0.22 + dy, 0), fr);   // front crossmember / subframe
    add('frame', box(0.08, 0.06, Z(1.24)).translate(xR + 0.4, 0.28 + dy, 0), fr);  // rear crossmember
    add('frame', box(0.08, 0.08, Z(1.2)).translate(tail + 0.12, 0.34 + dy, 0), fr);
  }

  // ================= WHEELS =================
  const tw = S.tireWidth;
  const rimColor = S.wheelColor || (S.wheels === 'steel' ? '#3a3d42' : '#e9ecef');
  const spokeColor = S.wheelColor ? '#' + new THREE.Color(S.wheelColor).offsetHSL(0, 0, 0.07).getHexString() : '#ced4da';
  for (const [x, z] of [[xF, TRACK], [xF, -TRACK], [xR, TRACK], [xR, -TRACK]]) {
    const s = Math.sign(z), face = z + s * (tw / 2 + 0.005);
    add('tires', cylZ(WR, tw, 22).translate(x, WR, z), { color: RUBBER, rough: 0.95 });
    add('tires', cylZ(0.215 * kw, tw + 0.005, 18).translate(x, WR, z), { color: rimColor, metal: 0.8, rough: 0.25, edges: false });
    if (S.whitewalls) add('tires', cylZ(0.29 * kw, tw + 0.002, 22).translate(x, WR, z), { color: '#f8f9fa', rough: 0.6, edges: false, scale: [1, 1, 1] }); // whitewall band
    if (S.wheels === 'wire') {
      for (let i = 0; i < 10; i++) {
        const a = i / 10 * Math.PI * 2;
        add('tires', box(0.18 * kw, 0.012, 0.01).rotateZ(a).translate(x + Math.cos(a) * 0.1 * kw, WR + Math.sin(a) * 0.1 * kw, face), { color: '#ced4da', metal: 0.9, edges: false, shadow: false });
      }
    } else if (S.wheels === 'alloy') {
      for (let i = 0; i < 5; i++) {
        const a = i / 5 * Math.PI * 2;
        add('tires', box(0.17 * kw, 0.045 * kw, 0.012).rotateZ(a).translate(x + Math.cos(a) * 0.09 * kw, WR + Math.sin(a) * 0.09 * kw, face), { color: spokeColor, metal: 0.8, edges: false, shadow: false });
      }
    } else {
      add('tires', cylZ(0.19 * kw, 0.012, 18).translate(x, WR, face - s * 0.002), { color: '#b9bec5', metal: 0.7, rough: 0.35, edges: false, shadow: false }); // hubcap
    }
    add('tires', cylZ(0.05 * kw, 0.02, 10).translate(x, WR, face + s * 0.005), { color: S.wheels === 'wire' ? '#b8860b' : '#8d939b', metal: 0.8, edges: false });
  }
  const spX = tail + 0.45;
  if (!mid) add('spare', cylY(WR - 0.02, 0.2, 20).translate(spX, pickup ? RH + 0.04 : 0.62 + dy, pickup ? 0 : Z(0.3)), { color: RUBBER, rough: 0.95 });
  if (!mid) add('spare', box(0.3, 0.08, 0.1).translate(pickup ? cowlX - 0.6 : spX, pickup ? RH + 0.06 : 0.6 + dy, Z(-0.5)), { color: '#444' });

  return { root, meshesByPart, layerGroups, spec: S };
}
