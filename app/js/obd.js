// Trouble codes (owner request 38): what an OBD-II code (P0300, U0100…) or a GM OBD-I code (12-99, before 1996) means, and a
// troubleshooting tree to start from. Generic meanings (SAE J2012 style) for the common codes and families; manufacturer codes (P1xxx,
// B/C/U with a 1 or 3) only get the system they belong to: the car's service manual has the exact meaning and the test chart.
// Pure data + helpers, no DOM (ui/codes.js draws the page).

export const OBD_SYS = { P: 'Powertrain (engine, transmission)', B: 'Body', C: 'Chassis (brakes, steering, suspension)', U: 'Network (modules talking to each other)' };
// P0 / P2 second digit (the subsystem)
const P_SUB = {
  0: 'Fuel and air metering, auxiliary emission controls', 1: 'Fuel and air metering', 2: 'Fuel and air metering (injector circuit)',
  3: 'Ignition system or misfire', 4: 'Auxiliary emission controls', 5: 'Vehicle speed, idle control and auxiliary inputs',
  6: 'Computer and output circuits', 7: 'Transmission', 8: 'Transmission', 9: 'Transmission', A: 'Hybrid propulsion',
};

// families: a code range → what it is + the checks for a troubleshooting tree ([check phrased so OK = fine, the cause if it's bad])
export const FAMILIES = {
  misfire: { label: 'Misfire', checks: [
    ['Spark plugs and plug wires / coils OK? (swap the coil or wire to another cylinder: does the misfire follow it?)', 'Worn or fouled spark plug, bad plug wire or ignition coil'],
    ['Fuel injector on that cylinder clicking, resistance in spec?', 'Clogged or failed fuel injector / its wiring'],
    ['Intake sealed, no vacuum leaks? (listen, smoke test, intake gasket)', 'Vacuum leak (intake manifold gasket, hose)'],
    ['Fuel pressure in spec at idle and under load?', 'Low fuel pressure (pump, filter, regulator)'],
    ['Compression / leak-down on the cylinder OK?', 'Low compression (valve, rings, head gasket)'],
  ] },
  lean: { label: 'Running lean', checks: [
    ['Intake sealed, no vacuum leaks? (smoke test, PCV hose, intake gasket, brake booster hose)', 'Vacuum leak'],
    ['MAF sensor clean, reading in spec (grams/s at idle ≈ engine size in liters × 1.5)?', 'Dirty or failing MAF sensor'],
    ['Fuel pressure and volume in spec?', 'Weak fuel pump, clogged filter or bad regulator'],
    ['Exhaust sealed ahead of the oxygen sensor?', 'Exhaust leak letting air in before the O2 sensor'],
    ['Injectors flowing evenly?', 'Restricted fuel injectors'],
  ] },
  rich: { label: 'Running rich', checks: [
    ['Fuel pressure normal (not high), regulator vacuum hose dry of fuel?', 'Leaking fuel pressure regulator'],
    ['Injectors sealed (none dripping with the engine off)?', 'Leaking fuel injector'],
    ['MAF and coolant temp readings plausible?', 'MAF or coolant temperature sensor reading wrong'],
    ['EVAP purge valve closed at idle?', 'EVAP purge valve stuck open'],
  ] },
  o2: { label: 'Oxygen sensor', checks: [
    ['Connector and wiring to the sensor OK (no melted / chafed wires)?', 'Damaged O2 sensor wiring or connector'],
    ['Heater circuit fuse and heater resistance OK?', 'O2 sensor heater failed or its fuse / circuit'],
    ['Exhaust sealed near the sensor?', 'Exhaust leak at the sensor'],
    ['Sensor switching quickly on the scan tool (0.1-0.9 V)?', 'Worn-out oxygen sensor'],
  ] },
  cat: { label: 'Catalytic converter', checks: [
    ['No misfire or other codes stored? (fix those first)', 'Misfire or rich running overheated the converter'],
    ['Exhaust sealed between the converter and the rear O2 sensor?', 'Exhaust leak'],
    ['Rear O2 sensor reading steady (not copying the front one)?', 'Rear O2 sensor faulty'],
    ['Converter quiet and not restricted (back pressure test)?', 'Worn-out or damaged catalytic converter'],
  ] },
  evap: { label: 'EVAP (fuel vapour) system', checks: [
    ['Gas cap tight, seal not cracked?', 'Loose or bad gas cap'],
    ['Purge and vent valves click and seal?', 'Purge or vent valve / solenoid'],
    ['EVAP hoses and filler neck OK (smoke test)?', 'Leaking EVAP hose, filler neck or canister'],
  ] },
  egr: { label: 'EGR', checks: [
    ['EGR passages and valve free of carbon?', 'Clogged EGR passages or stuck EGR valve'],
    ['Vacuum supply / EGR solenoid working?', 'EGR vacuum hose or control solenoid'],
    ['EGR position / DPFE sensor and hoses OK?', 'EGR sensor or its hoses'],
  ] },
  sensor: { label: 'Sensor circuit', checks: [
    ['Connector clean and tight, no green corrosion or bent pins?', 'Corroded or loose connector'],
    ['5 V reference, ground and signal wires OK at the sensor (meter, wiggle test)?', 'Broken, shorted or chafed wire'],
    ['Sensor reading plausible on the scan tool / meter?', 'Failed sensor'],
  ] },
  knock: { label: 'Knock sensor', checks: [
    ['Knock sensor connector and wiring OK?', 'Knock sensor wiring or connector'],
    ['Sensor tightened to spec (too loose or too tight changes its signal)?', 'Knock sensor torque wrong'],
    ['Engine free of real knock? (fuel octane, timing, carbon, overheating)', 'Actual detonation'],
    ['Sensor resistance / output in spec?', 'Failed knock sensor'],
  ] },
  crank: { label: 'Crank / cam position', checks: [
    ['Sensor connector and wiring OK (also near the exhaust and starter)?', 'Crank or cam sensor wiring'],
    ['Sensor and its reluctor / tone ring undamaged, air gap right?', 'Damaged sensor or reluctor ring'],
    ['Timing chain / belt in time (correlation codes)?', 'Stretched timing chain or jumped belt'],
    ['Sensor signal on a scope / meter while cranking?', 'Failed crank or cam sensor'],
  ] },
  coil: { label: 'Ignition coil circuit', checks: [
    ['Coil connector and wiring OK?', 'Coil wiring or connector'],
    ['Coil primary / secondary resistance in spec?', 'Failed ignition coil'],
    ['Power feed / fuse to the coils OK?', 'Coil power supply'],
  ] },
  injector: { label: 'Fuel injector circuit', checks: [
    ['Injector connector and wiring OK?', 'Injector wiring or connector'],
    ['Injector resistance in spec (compare with the others)?', 'Failed injector coil'],
    ['Injector power feed / fuse OK?', 'Injector power supply'],
  ] },
  cooling: { label: 'Engine temperature', checks: [
    ['Coolant level full, no air in the system?', 'Low coolant or air pocket'],
    ['Engine reaches normal temperature (upper hose hot) in 10-15 minutes?', 'Thermostat stuck open'],
    ['Coolant temperature sensor reading matches the engine (IR thermometer)?', 'Coolant temperature sensor or its wiring'],
  ] },
  idle: { label: 'Idle control', checks: [
    ['Throttle body and IAC passage clean?', 'Dirty throttle body / idle air passage'],
    ['Intake sealed, no vacuum leaks?', 'Vacuum leak'],
    ['IAC valve / electronic throttle moving, wiring OK?', 'Idle air control valve or throttle motor'],
  ] },
  voltage: { label: 'System voltage', checks: [
    ['Battery tested good, terminals clean and tight?', 'Weak battery or loose / corroded terminals'],
    ['Charging voltage 13.8-14.7 V running?', 'Alternator / voltage regulator'],
    ['Engine and body ground straps OK?', 'Bad ground connection'],
  ] },
  speed: { label: 'Vehicle speed', checks: [
    ['Speedometer works? Speed sensor connector and wiring OK?', 'Speed sensor wiring'],
    ['Sensor output (AC volts) rises with wheel speed?', 'Failed vehicle speed sensor'],
    ['ABS / transmission module that shares the signal OK?', 'Module sharing the speed signal'],
  ] },
  trans: { label: 'Transmission', checks: [
    ['Fluid level right, fluid not burnt or full of debris?', 'Low or worn-out transmission fluid'],
    ['Transmission connector and wiring OK (case connector leaks are common)?', 'Transmission wiring or case connector'],
    ['Solenoid resistance in spec, solenoid clicks when commanded?', 'Failed shift / pressure / TCC solenoid'],
    ['Line pressure in spec?', 'Valve body, pump or internal fault'],
  ] },
  pcm: { label: 'Engine computer', checks: [
    ['Battery voltage steady, PCM grounds and fuses OK?', 'PCM power or ground'],
    ['Code stays away after clearing, with power and grounds fixed?', 'Engine computer (PCM / ECM) or its memory chip'],
  ] },
  network: { label: 'Module communication', checks: [
    ['Battery charged, all fuses OK?', 'Low voltage or a blown module fuse'],
    ['Module that isn’t talking powered and grounded?', 'Module power / ground'],
    ['Network wiring and connectors OK (water damage, chafing)?', 'Network wiring (CAN / class 2) or connector'],
    ['Module answers when tested alone?', 'Failed module'],
  ] },
  fuel: { label: 'Fuel delivery', checks: [
    ['Fuel pump relay and fuse OK, pump runs 2 s at key on?', 'Fuel pump relay, fuse or wiring'],
    ['Fuel pressure in spec?', 'Weak fuel pump or clogged filter'],
    ['Fuel level sender reading OK?', 'Fuel level sender'],
  ] },
  generic: { label: 'This system', checks: [
    ['Fuses and connectors for this circuit OK?', 'Fuse, connector or wiring'],
    ['Part reading / working as the manual describes?', 'The part this code is about'],
  ] },
};

// [from, to, family, meaning (with {n} = number from the code)] for P0 codes; first match wins
const P0 = [
  [100, 104, 'sensor', 'Mass air flow (MAF) sensor circuit'], [105, 109, 'sensor', 'Manifold absolute pressure (MAP) / barometric sensor circuit'],
  [110, 114, 'sensor', 'Intake air temperature (IAT) sensor circuit'], [115, 119, 'sensor', 'Engine coolant temperature (ECT) sensor circuit'],
  [120, 124, 'sensor', 'Throttle position sensor (TPS) A circuit'], [125, 125, 'cooling', 'Insufficient coolant temperature for closed loop fuel control'],
  [128, 128, 'cooling', 'Coolant thermostat: coolant below regulating temperature'],
  [130, 135, 'o2', 'O2 sensor circuit, bank 1 sensor 1 (upstream)'], [136, 141, 'o2', 'O2 sensor circuit, bank 1 sensor 2 (downstream)'],
  [142, 147, 'o2', 'O2 sensor circuit, bank 1 sensor 3'], [150, 155, 'o2', 'O2 sensor circuit, bank 2 sensor 1 (upstream)'],
  [156, 161, 'o2', 'O2 sensor circuit, bank 2 sensor 2 (downstream)'], [162, 167, 'o2', 'O2 sensor circuit, bank 2 sensor 3'],
  [171, 171, 'lean', 'System too lean, bank 1'], [172, 172, 'rich', 'System too rich, bank 1'],
  [174, 174, 'lean', 'System too lean, bank 2'], [175, 175, 'rich', 'System too rich, bank 2'],
  [180, 189, 'sensor', 'Fuel temperature / fuel composition sensor circuit'], [190, 194, 'sensor', 'Fuel rail pressure sensor circuit'],
  [201, 212, 'injector', 'Fuel injector circuit, cylinder {n}', 200], [200, 200, 'injector', 'Fuel injector circuit'],
  [220, 229, 'sensor', 'Throttle position sensor B / C circuit'], [230, 233, 'fuel', 'Fuel pump circuit'],
  [234, 234, 'generic', 'Turbo / supercharger overboost'], [261, 296, 'injector', 'Fuel injector circuit low / high or contribution, cylinder group'],
  [300, 300, 'misfire', 'Random / multiple cylinder misfire detected'], [301, 312, 'misfire', 'Cylinder {n} misfire detected', 300],
  [325, 334, 'knock', 'Knock sensor circuit'], [335, 339, 'crank', 'Crankshaft position sensor circuit'],
  [340, 349, 'crank', 'Camshaft position sensor circuit'], [351, 362, 'coil', 'Ignition coil {n} primary / secondary circuit', 350],
  [400, 409, 'egr', 'Exhaust gas recirculation (EGR) system'], [410, 419, 'evap', 'Secondary air injection system'],
  [420, 420, 'cat', 'Catalyst system efficiency below threshold, bank 1'], [430, 430, 'cat', 'Catalyst system efficiency below threshold, bank 2'],
  [421, 429, 'cat', 'Catalyst efficiency / temperature, bank 1'], [431, 439, 'cat', 'Catalyst efficiency / temperature, bank 2'],
  [440, 440, 'evap', 'EVAP system malfunction'], [441, 441, 'evap', 'EVAP system incorrect purge flow'],
  [442, 442, 'evap', 'EVAP system small leak detected'], [455, 455, 'evap', 'EVAP system large leak detected'], [456, 456, 'evap', 'EVAP system very small leak detected'],
  [443, 459, 'evap', 'EVAP purge / vent valve or pressure sensor circuit'], [460, 464, 'fuel', 'Fuel level sensor circuit'],
  [480, 485, 'cooling', 'Cooling fan control circuit'], [500, 503, 'speed', 'Vehicle speed sensor'],
  [505, 509, 'idle', 'Idle control system'], [520, 524, 'sensor', 'Engine oil pressure sensor / switch circuit'],
  [530, 534, 'sensor', 'A/C refrigerant pressure sensor circuit'], [560, 563, 'voltage', 'System voltage'],
  [600, 606, 'pcm', 'Control module (PCM) internal / communication'], [700, 700, 'trans', 'Transmission control system (more codes in the transmission module)'],
  [705, 709, 'trans', 'Transmission range (PRNDL) sensor circuit'], [710, 714, 'trans', 'Transmission fluid temperature sensor circuit'],
  [715, 719, 'trans', 'Input / turbine speed sensor circuit'], [720, 724, 'trans', 'Output speed sensor circuit'],
  [725, 729, 'trans', 'Engine speed input circuit'], [730, 730, 'trans', 'Incorrect gear ratio'], [731, 736, 'trans', 'Gear {n} incorrect ratio', 730],
  [740, 744, 'trans', 'Torque converter clutch (TCC) circuit'], [745, 749, 'trans', 'Pressure control solenoid A'],
  [750, 754, 'trans', 'Shift solenoid A'], [755, 759, 'trans', 'Shift solenoid B'], [760, 764, 'trans', 'Shift solenoid C'],
  [765, 769, 'trans', 'Shift solenoid D'], [770, 774, 'trans', 'Shift solenoid E'],
];
const P_TAIL = { 0: '', 1: ' range / performance', 2: ' low', 3: ' high', 4: ' intermittent' };
const SENSOR_STARTS = new Set([100, 105, 110, 115, 120, 220, 325, 335, 340, 705, 710]);
const O2_TAIL = { 0: '', 1: ': low voltage', 2: ': high voltage', 3: ': slow response', 4: ': no activity', 5: ': heater circuit' };

// GM OBD-I (two-digit codes, 1981-1995). Common GM meanings; the exact list differs by engine and year, so the manual's code chart wins.
export const GM_OBD1 = {
  12: ['generic', 'No reference pulses (normal with the key on and the engine off; flashed first when the readout starts)'],
  13: ['o2', 'O2 sensor circuit open (left / only sensor)'], 14: ['sensor', 'Coolant temperature sensor: high temperature indicated (signal low)'],
  15: ['sensor', 'Coolant temperature sensor: low temperature indicated (signal high)'], 16: ['crank', 'Opti-Spark / distributor low-resolution signal (LT1)'],
  21: ['sensor', 'Throttle position sensor: voltage high'], 22: ['sensor', 'Throttle position sensor: voltage low'],
  23: ['sensor', 'Intake air temperature sensor: low temperature indicated (signal high)'], 24: ['speed', 'Vehicle speed sensor: no signal'],
  25: ['sensor', 'Intake air temperature sensor: high temperature indicated (signal low)'], 26: ['pcm', 'Quad driver module (PCM output) fault'],
  28: ['trans', 'Transmission fluid pressure switch assembly'], 32: ['egr', 'EGR system'],
  33: ['sensor', 'Mass air flow sensor: signal high (MAP sensor high on engines without MAF)'],
  34: ['sensor', 'Mass air flow sensor: signal low (MAP sensor low on engines without MAF)'], 35: ['idle', 'Idle air control (IAC) error'],
  36: ['crank', 'Opti-Spark / distributor high-resolution signal (LT1)'], 37: ['trans', 'Brake switch stuck on (TCC)'], 38: ['trans', 'Brake switch stuck off (TCC)'],
  42: ['coil', 'Ignition control (EST) circuit'], 43: ['knock', 'Knock sensor / electronic spark control circuit'],
  44: ['lean', 'O2 sensor: lean exhaust indicated (left / only bank)'], 45: ['rich', 'O2 sensor: rich exhaust indicated (left / only bank)'],
  51: ['pcm', 'PROM / MEM-CAL / EEPROM error'], 52: ['pcm', 'CALPAK missing or engine oil temperature / system voltage fault (varies by engine)'],
  53: ['voltage', 'System voltage high'], 58: ['trans', 'Transmission fluid temperature: high temperature indicated (signal low)'],
  59: ['trans', 'Transmission fluid temperature: low temperature indicated (signal high)'],
  63: ['o2', 'O2 sensor circuit open (right bank)'], 64: ['lean', 'O2 sensor: lean exhaust indicated (right bank)'],
  65: ['rich', 'O2 sensor: rich exhaust indicated (right bank)'], 72: ['speed', 'Vehicle speed sensor signal loss'],
  73: ['trans', 'Pressure control solenoid (transmission)'], 75: ['voltage', 'System voltage low (transmission)'],
  81: ['trans', '2-3 shift solenoid circuit'], 82: ['trans', '1-2 shift solenoid circuit'], 85: ['trans', 'Undefined gear ratio'],
  86: ['trans', 'Low gear ratio'], 87: ['trans', 'High gear ratio'], 90: ['trans', 'TCC solenoid circuit'],
};
const GM_MAKES = /^(chev|chevrolet|cadillac|buick|pontiac|gmc|oldsmobile|olds|saturn|geo|hummer)$/i;

/** OBD-I (two-digit codes) for this car? GM cars before 1996 */
export const obdOne = (c) => +c?.year > 0 && +c.year < 1996 && GM_MAKES.test(String(c.make || '').trim().split(/\s+/)[0]);

/** normalize what was typed: "p300" → "P0300", "32" → "32" */
export function normCode(s) {
  const t = String(s || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^\d{2}$/.test(t)) return t;
  let m = t.match(/^([PBCU])([0-3A-F]?)([0-9A-F]{3})$/);
  if (m) return m[1] + (m[2] || '0') + m[3];
  return '';
}
/** every code found in a line of text ("P0300, P0171 and 44") */
export function parseCodes(text) {
  const out = [];
  for (const w of String(text || '').toUpperCase().split(/[\s,;/]+/)) {
    const c = normCode(w);
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

/** → { code, kind: 'obd2'|'obd1', system, generic, meaning, family, known } */
export function lookupCode(code) {
  code = normCode(code);
  if (!code) return null;
  if (/^\d{2}$/.test(code)) {
    const g = GM_OBD1[+code];
    return { code, kind: 'obd1', system: 'GM OBD-I (two-digit code)', generic: false, meaning: g ? g[1] : 'Not in Peeg’s list: look it up in the manual’s code chart',
      family: g ? g[0] : 'generic', known: !!g };
  }
  const L = code[0], d1 = code[1], rest = code.slice(2);
  const out = { code, kind: 'obd2', system: OBD_SYS[L], generic: d1 === '0' || d1 === '2', meaning: '', family: 'generic', known: false };
  if (L === 'U') out.family = 'network';
  if (L === 'P') {
    const sub = P_SUB[rest[0]] || '';
    if (d1 === '0') {
      const n = parseInt(rest, 10);
      const row = !isNaN(n) && P0.find(r => n >= r[0] && n <= r[1]);
      if (row) {
        out.family = row[2];
        let meaning = row[3].replace('{n}', row[4] != null ? String(n - row[4]) : '');
        if (SENSOR_STARTS.has(row[0]) && n - row[0] <= 4) meaning += P_TAIL[n - row[0]];
        if (row[2] === 'o2') meaning += O2_TAIL[n - row[0]] || '';
        out.meaning = meaning;
        out.known = true;
      } else out.meaning = sub ? `Generic code in: ${sub}` : 'Generic powertrain code';
    } else out.meaning = d1 === '2' ? `Generic code in: ${sub || 'powertrain'}` : `Maker-specific code in: ${sub || 'powertrain'}`;
    if (!out.known) out.family = ({ 3: 'misfire', 7: 'trans', 8: 'trans', 9: 'trans', 5: 'idle', 6: 'pcm' })[rest[0]] || 'generic';
  } else if (!out.meaning) out.meaning = `${out.generic ? 'Generic' : 'Maker-specific'} ${OBD_SYS[L].split(' (')[0].toLowerCase()} code`;
  return out;
}

/** search words for the manual: the code itself, plus words for what it is */
export function codeQueries(info) {
  if (info.kind === 'obd1') return [`code ${info.code}`, `DTC ${info.code}`, `trouble code ${info.code}`];
  return [info.code, `DTC ${info.code}`, info.meaning.replace(/\(.*?\)|,.*$/g, '').replace(/[^\w\s/-]/g, ' ').trim()].filter(Boolean);
}

/** a troubleshooting tree (diag.js nodes) for one code: does it come back → the family's checks in order → causes */
export function codeTree(info, node) {
  const fam = FAMILIES[info.family] || FAMILIES.generic;
  const root = node({ type: 'test', text: `Does ${info.code} come back after clearing it and driving the way it set?`, notes: 'Write down the freeze-frame data before clearing.' });
  const nodes = [root];
  nodes.push(node({ type: 'cause', text: 'Intermittent: wiggle-test the wiring for that circuit and watch for it to return', parent: root.id, label: 'No' }));
  let parent = root, label = 'Yes';
  for (const [check, cause] of fam.checks) {
    const t = node({ type: 'test', text: check, parent: parent.id, label });
    nodes.push(t, node({ type: 'cause', text: cause, parent: t.id, label: 'Bad' }));
    parent = t; label = 'OK';
  }
  nodes.push(node({ type: 'cause', text: `Something else: follow the manual's diagnostic chart for ${info.code}`, parent: parent.id, label }));
  return { nodes, root: root.id };
}
