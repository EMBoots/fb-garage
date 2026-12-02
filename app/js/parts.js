// Part catalog. Built around the 1994 Cadillac Fleetwood (5.7L LT1, 4L60-E, rear drum / front disc), plus the
// parts other layouts need (transaxle, CV axles, transfer case, rack & pinion, rear discs, liftgate, bed …).
// A car only shows the parts its 3D template builds meshes for (see car.js), plus parts marked `virtual`.
// terms: exact component titles in the manuals (matched exactly)
// kw:    looser keywords (matched as "title contains")
// ra:    RockAuto part-type search
// tools: suggested tools (Harbor Freight search)
// virtual: no mesh (a service item, not a component); always listed

export const LAYERS = [
  { id: 'body',       name: 'Body panels',            color: '#b23a48' },
  { id: 'glass',      name: 'Glass',                  color: '#7fb7d9' },
  { id: 'lights',     name: 'Lights & exterior trim', color: '#f2c14e' },
  { id: 'interior',   name: 'Interior',               color: '#a68a64' },
  { id: 'engine',     name: 'Engine',                 color: '#8d99ae' },
  { id: 'cooling',    name: 'Cooling & A/C',          color: '#4cc9f0' },
  { id: 'fuel',       name: 'Fuel & air intake',      color: '#f77f00' },
  { id: 'electrical', name: 'Electrical',             color: '#ffd166' },
  { id: 'drivetrain', name: 'Transmission & axle',    color: '#9b5de5' },
  { id: 'suspension', name: 'Suspension & steering',  color: '#06d6a0' },
  { id: 'brakes',     name: 'Brakes',                 color: '#ef476f' },
  { id: 'exhaust',    name: 'Exhaust',                color: '#c0844a' },
  { id: 'frame',      name: 'Frame',                  color: '#5c677d' },
  { id: 'wheels',     name: 'Wheels & tires',         color: '#adb5bd' },
];

export const PARTS = [
  // ---------------- body
  { id: 'hood', name: 'Hood', layer: 'body', terms: ['Hood'], kw: ['Hood'], ra: 'hood', tools: ['trim panel removal tool'] },
  { id: 'front-fenders', name: 'Front fenders', layer: 'body', terms: ['Fender'], kw: ['Fender', 'Body & Frame', 'Body and Frame'], ra: 'fender', tools: ['body filler', 'trim removal'] },
  { id: 'front-doors', name: 'Front doors', layer: 'body', terms: ['Doors', 'Power Locks', 'Power Door Lock Relay'], kw: ['Door Lock', 'Door Latch', 'Door Handle', 'Door Trim Panel'], ra: 'door', tools: ['door panel removal tool', 'door hinge pin'] },
  { id: 'rear-doors', name: 'Rear doors', layer: 'body', terms: ['Doors', 'Power Locks'], kw: ['Door Lock', 'Door Latch', 'Door Handle'], ra: 'door', tools: ['door panel removal tool'] },
  { id: 'roof', name: 'Roof & pillars', layer: 'body', terms: ['Sunroof / Moonroof'], kw: ['Roof', 'Headliner', 'Vinyl Top'], ra: 'roof', tools: [] },
  { id: 'trunk-lid', name: 'Trunk lid', layer: 'body', terms: ['Trunk / Liftgate', 'Power Trunk / Liftgate Lock Actuator', 'Trunk / Liftgate Solenoid', 'Trunk / Liftgate Switch'], kw: ['Trunk', 'Deck Lid', 'Luggage'], ra: 'trunk', tools: [] },
  { id: 'liftgate', name: 'Liftgate / hatch', layer: 'body', terms: ['Trunk / Liftgate', 'Power Trunk / Liftgate Lock Actuator', 'Trunk / Liftgate Solenoid', 'Trunk / Liftgate Switch'], kw: ['Liftgate', 'Lift Gate', 'Hatch', 'Tailgate', 'Back Door', 'Liftgate Support'], ra: 'liftgate lift support', tools: ['trim panel removal tool'] },
  { id: 'bed', name: 'Pickup bed & tailgate', layer: 'body', terms: ['Tailgate', 'Pickup Box'], kw: ['Pickup Box', 'Cargo Box', 'Tailgate', 'Truck Bed', 'Bed Liner'], ra: 'tailgate', tools: [] },
  { id: 'rear-quarters', name: 'Rear quarter panels', layer: 'body', terms: [], kw: ['Quarter Panel', 'Body & Frame'], ra: 'quarter panel', tools: ['body filler'] },
  { id: 'rocker-panels', name: 'Rocker panels & side sills', layer: 'body', terms: [], kw: ['Rocker Panel', 'Side Sill', 'Sill', 'Body Side Molding', 'Wheel Opening Molding', 'Fender Flare'], ra: 'rocker panel', tools: ['trim clip removal tool'] },
  { id: 'fender-skirts', name: 'Rear fender skirts', layer: 'body', terms: [], kw: ['Skirt', 'Wheel Opening'], ra: 'fender skirt', tools: [] },
  { id: 'front-bumper', name: 'Front bumper', layer: 'body', terms: [], kw: ['Bumper', 'Energy Absorber'], ra: 'bumper', tools: [] },
  { id: 'rear-bumper', name: 'Rear bumper', layer: 'body', terms: [], kw: ['Bumper', 'Energy Absorber'], ra: 'bumper', tools: [] },
  { id: 'cowl-wipers', name: 'Cowl, wipers & washer', layer: 'lights', terms: ['Wiper Motor', 'Wiper Gear Box', 'Wiper Switch', 'Windshield Washer Pump', 'Windshield Washer Motor', 'Washer Fluid Level Switch'], kw: ['Wiper', 'Washer'], ra: 'wiper', tools: ['wiper arm puller'] },

  // ---------------- glass
  { id: 'windshield', name: 'Windshield', layer: 'glass', terms: [], kw: ['Windshield', 'Glass'], ra: 'windshield', tools: ['windshield removal'] },
  { id: 'rear-glass', name: 'Rear window', layer: 'glass', terms: ['Heated Glass Element Relay'], kw: ['Rear Window', 'Defogger', 'Rear Defog', 'Heated Glass'], ra: 'rear window defroster', tools: [] },
  { id: 'side-glass', name: 'Door glass & power windows', layer: 'glass', terms: ['Windows'], kw: ['Window Motor', 'Window Regulator', 'Power Window', 'Window Switch'], ra: 'window regulator', tools: ['door panel removal tool'] },

  // ---------------- lights & trim
  { id: 'headlamps', name: 'Headlamps & front lamps', layer: 'lights', terms: ['Headlamp', 'Headlamp Switch', 'Headlamp Relay', 'Headlamp Dimmer Switch', 'Cornering Lamp', 'Parking Lamp', 'Daytime Running Lamp', 'Turn Signals', 'Turn Signal Bulb'], kw: ['Headlamp', 'Headlight', 'Twilight Sentinel', 'Cornering', 'Parking Lamp'], ra: 'headlight', tools: ['headlight aiming'] },
  { id: 'grille', name: 'Grille & hood ornament', layer: 'lights', terms: [], kw: ['Grille', 'Ornament', 'Emblem'], ra: 'grille', tools: [] },
  { id: 'taillamps', name: 'Tail, brake & backup lamps', layer: 'lights', terms: ['Tail Lamp', 'Tail Light Bulb', 'Brake Lamp', 'Backup Lamp', 'Backup Lamp Switch', 'Trailer Lamps', 'Hazard Warning Lamps', 'Turn Signal Flasher', 'Hazard Warning Flasher'], kw: ['Tail Lamp', 'Taillamp', 'Stop Lamp', 'Back-Up', 'Backup'], ra: 'tail light', tools: [] },
  { id: 'mirrors', name: 'Outside mirrors', layer: 'lights', terms: ['Mirrors'], kw: ['Mirror'], ra: 'mirror', tools: [] },

  // ---------------- interior
  { id: 'dashboard', name: 'Instrument panel & gauges', layer: 'interior', terms: ['Speedometer Head', 'Fuel Gauge', 'Temperature Gauge', 'Oil Pressure Gauge', 'Volt Meter Gauge', 'Check Gauges Lamp', 'Malfunction Indicator Lamp', 'Radio/Stereo', 'Cigarette Lighter', 'Speaker', 'Antenna'], kw: ['Instrument Panel', 'Instrument Cluster', 'Gauges', 'Radio', 'Cluster'], ra: 'instrument cluster', tools: ['trim panel removal tool'] },
  { id: 'steering-wheel', name: 'Steering wheel & column', layer: 'interior', terms: ['Steering Wheel', 'Steering Column', 'Ignition Switch', 'Ignition Switch Lock Cylinder', 'Turn Signal Switch', 'Clockspring Assembly / Spiral Cable', 'Cruise Control Switch', 'Shift Interlock'], kw: ['Steering Column', 'Steering Wheel', 'Ignition Lock', 'Multifunction'], ra: 'steering column', tools: ['steering wheel puller', 'lock plate compressor'] },
  { id: 'airbag', name: 'Air bag (SRS)', layer: 'interior', terms: ['Air Bag', 'Air Bag Systems', 'Air Bag Control Module', 'Air Bag(s) Arming and Disarming', 'Impact Sensor', 'Standby Power Supply'], kw: ['Air Bag', 'SRS', 'Supplemental Inflatable', 'Inflator'], ra: 'air bag', tools: [] },
  { id: 'front-seat', name: 'Front seat & power seat', layer: 'interior', terms: ['Seats', 'Power Seat Motor', 'Power Seat Control Module', 'Seat Temperature Control Module'], kw: ['Seat', 'Power Seat'], ra: 'seat', tools: [] },
  { id: 'rear-seat', name: 'Rear seat', layer: 'interior', terms: ['Seats'], kw: ['Rear Seat'], ra: 'seat', tools: [] },
  { id: 'pedals', name: 'Pedals & brake light switch', layer: 'interior', terms: ['Accelerator Pedal', 'Brake Light Switch', 'Brake Switch (Cruise Control)', 'Brake Switch - TCC'], kw: ['Pedal', 'Stoplamp Switch'], ra: 'brake light switch', tools: [] },
  { id: 'floor', name: 'Floor pan, firewall & carpet', layer: 'interior', terms: [], kw: ['Floor Pan', 'Carpet', 'Dash Panel', 'Firewall', 'Water Leak', 'Sealing'], ra: 'carpet', tools: [] },
  { id: 'hvac-controls', name: 'Climate control (HVAC)', layer: 'interior', terms: ['Control Assembly', 'Control Module HVAC', 'Air Door Actuator / Motor', 'Cabin Temperature Sensor / Switch', 'Solar Sensor', 'Ambient Light Sensor'], kw: ['Climate Control', 'Programmer', 'Control Head', 'Actuator'], ra: 'climate control', tools: [] },

  // ---------------- engine
  { id: 'engine-block', name: 'Engine block ({engine})', layer: 'engine', terms: ['Engine', 'Crankshaft', 'Crankshaft Main Bearing', 'Piston', 'Piston Ring', 'Connecting Rod', 'Connecting Rod Bearing', 'Camshaft', 'Camshaft, Lifters and Push Rods', 'Timing Chain', 'Timing Cover', 'Rear Crankshaft Main Bearing Seal', 'Compression Check', 'Engine Mount', 'Seals and Gaskets', 'Flex Plate'], kw: ['Engine Assembly', 'Short Block', 'Crankshaft', 'Timing Chain', 'Engine Mount'], ra: 'engine mount', tools: ['engine hoist', 'engine stand', 'compression tester'] },
  { id: 'cylinder-heads', name: 'Cylinder heads & valvetrain', layer: 'engine', terms: ['Cylinder Head Assembly', 'Rocker Arm Assembly', 'Push Rod', 'Lifter / Lash Adjuster', 'Valve', 'Valve Clearance', 'Valve Guide'], kw: ['Cylinder Head', 'Rocker', 'Valve Cover', 'Head Gasket'], ra: 'cylinder head gasket', tools: ['valve spring compressor', 'torque wrench', 'torque angle gauge'] },
  { id: 'valve-covers', name: 'Valve covers', layer: 'engine', terms: [], kw: ['Valve Cover', 'Rocker Arm Cover', 'Rocker Cover'], ra: 'valve cover gasket', tools: ['torque wrench'] },
  { id: 'intake-manifold', name: 'Intake manifold', layer: 'engine', terms: ['Intake Manifold', 'Positive Crankcase Ventilation', 'Positive Crankcase Ventilation Valve', 'EGR Valve', 'Exhaust Gas Recirculation', 'Manifold Pressure/Vacuum Sensor'], kw: ['Intake Manifold', 'PCV', 'EGR'], ra: 'intake manifold gasket', tools: ['torque wrench', 'gasket scraper'] },
  { id: 'oil-system', name: 'Oil pan, pump & filter', layer: 'engine', terms: ['Oil Pan', 'Oil Pump', 'Engine Oil', 'Engine Lubrication', 'Engine Oil Pressure', 'Oil Pressure Sensor', 'Oil Level Sensor', 'Oil Change Reminder Lamp', 'Oil Pressure Warning Lamp/Indicator'], kw: ['Oil Pan', 'Oil Filter', 'Oil Pump', 'Engine Oil'], ra: 'oil filter', tools: ['oil filter wrench', 'oil drain pan', 'car ramps'] },
  { id: 'serpentine-belt', name: 'Serpentine belt & tensioner', layer: 'engine', terms: ['Drive Belt', 'Drive Belt Tensioner'], kw: ['Drive Belt', 'Accessory Drive', 'Serpentine'], ra: 'serpentine belt', tools: ['serpentine belt tool'] },
  { id: 'harmonic-balancer', name: 'Harmonic balancer / crank pulley', layer: 'engine', terms: [], kw: ['Balancer', 'Crankshaft Pulley', 'Torsional Damper', 'Vibration Damper'], ra: 'harmonic balancer', tools: ['harmonic balancer puller', 'harmonic balancer installer'] },
  { id: 'spark-plugs', name: 'Spark plugs & wires', layer: 'engine', terms: ['Spark Plug', 'Ignition Cable', 'Firing Order', 'Number One Cylinder'], kw: ['Spark Plug', 'Ignition Wire', 'Plug Wire'], ra: 'spark plug', tools: ['spark plug socket', 'spark plug gap', 'spark plug wire puller'] },
  { id: 'optispark', name: 'Distributor (Opti-Spark)', layer: 'engine', terms: ['Distributor', 'Distributor Cap', 'Ignition Rotor', 'Ignition Timing', 'Ignition System'], kw: ['Distributor', 'Optispark', 'Opti-Spark', 'Optical'], ra: 'distributor', tools: ['harmonic balancer puller'] },
  { id: 'distributor', name: 'Distributor, cap & rotor', layer: 'engine', terms: ['Distributor', 'Distributor Cap', 'Ignition Rotor', 'Ignition Timing', 'Ignition System'], kw: ['Distributor', 'Distributor Cap', 'Rotor', 'Ignition Timing'], ra: 'distributor cap', tools: ['timing light', 'spark plug wire puller'] },
  { id: 'ignition-coil', name: 'Ignition coil & module', layer: 'engine', terms: ['Ignition Coil', 'Ignition Control Module', 'Knock Sensor'], kw: ['Ignition Coil', 'Ignition Module', 'Knock Sensor'], ra: 'ignition coil', tools: ['spark tester'] },

  // ---------------- cooling & HVAC
  { id: 'radiator', name: 'Radiator', layer: 'cooling', terms: ['Radiator', 'Coolant', 'Cooling System', 'Coolant Level Sensor', 'Coolant Level Indicator Lamp'], kw: ['Radiator', 'Coolant', 'Cooling System'], ra: 'radiator', tools: ['coolant funnel', 'cooling system pressure tester'] },
  { id: 'cooling-fans', name: 'Electric cooling fans', layer: 'cooling', terms: ['Radiator Cooling Fan Motor', 'Radiator Cooling Fan Motor Relay', 'Radiator Cooling Fan Temperature Sensor / Switch', 'Fan Clutch'], kw: ['Cooling Fan', 'Engine Cooling Fan', 'Fan Motor'], ra: 'radiator fan', tools: [] },
  { id: 'water-pump', name: 'Water pump', layer: 'cooling', terms: ['Water Pump'], kw: ['Water Pump'], ra: 'water pump', tools: ['gasket scraper', 'torque wrench'] },
  { id: 'thermostat', name: 'Thermostat & temp sensors', layer: 'cooling', terms: ['Thermostat', 'Coolant Temperature Sensor/Switch (For Computer)', 'Temperature Switch (Warning Indicator)', 'Temperature Warning Lamp/Indicator'], kw: ['Thermostat', 'Coolant Temperature'], ra: 'thermostat', tools: [] },
  { id: 'radiator-hoses', name: 'Radiator & heater hoses', layer: 'cooling', terms: ['Heater Hose', 'Heater Control Valve'], kw: ['Hose', 'Heater Hose', 'Radiator Hose'], ra: 'radiator hose', tools: ['hose clamp pliers', 'hose removal'] },
  { id: 'coolant-reservoir', name: 'Coolant recovery tank', layer: 'cooling', terms: ['Coolant Level Sensor'], kw: ['Reservoir', 'Recovery', 'Surge Tank'], ra: 'coolant reservoir', tools: [] },
  { id: 'ac-compressor', name: 'A/C compressor', layer: 'cooling', terms: ['Compressor HVAC', 'Compressor Clutch', 'Compressor Clutch Coil', 'Compressor Clutch Bearing', 'Compressor Clutch Hub', 'Compressor Clutch Relay', 'Compressor Shaft Seal', 'Refrigerant', 'Refrigerant Oil', 'Refrigerant Pressure Sensor / Switch', 'A/C Signal'], kw: ['Compressor', 'Refrigerant', 'A/C System'], ra: 'a/c compressor', tools: ['a/c manifold gauge', 'vacuum pump', 'a/c clutch tool'] },
  { id: 'ac-condenser', name: 'A/C condenser', layer: 'cooling', terms: [], kw: ['Condenser'], ra: 'a/c condenser', tools: ['a/c manifold gauge'] },
  { id: 'ac-accumulator', name: 'A/C accumulator & orifice tube', layer: 'cooling', terms: ['Accumulator', 'Expansion Block/Orifice Tube'], kw: ['Accumulator', 'Orifice Tube'], ra: 'a/c accumulator', tools: ['orifice tube tool', 'a/c line disconnect'] },
  { id: 'heater-core', name: 'Heater core & evaporator', layer: 'cooling', terms: ['Heater Core', 'Evaporator Core'], kw: ['Heater Core', 'Evaporator'], ra: 'heater core', tools: [] },
  { id: 'blower-motor', name: 'Blower motor', layer: 'cooling', terms: ['Blower Motor'], kw: ['Blower Motor', 'Blower'], ra: 'blower motor', tools: [] },

  // ---------------- fuel & air
  { id: 'air-cleaner', name: 'Air cleaner & filter', layer: 'fuel', terms: ['Air Cleaner Housing', 'Air Filter Element', 'Air Temperature Sensor ( Ambient / Intake )'], kw: ['Air Cleaner', 'Air Filter', 'Intake Air Temperature'], ra: 'air filter', tools: [] },
  { id: 'maf', name: 'Mass air flow sensor', layer: 'fuel', terms: ['Air Flow Meter/Sensor'], kw: ['Mass Air Flow', 'MAF', 'Air Flow'], ra: 'mass air flow sensor', tools: ['multimeter'] },
  { id: 'throttle-body', name: 'Throttle body, TPS & IAC', layer: 'fuel', terms: ['Throttle Body', 'Throttle Position Sensor', 'Idle Speed', 'Idle Speed/Throttle Actuator - Electronic', 'Throttle Cable/Linkage'], kw: ['Throttle Body', 'Throttle Position', 'Idle Air Control', 'IAC'], ra: 'throttle body', tools: ['multimeter'] },
  { id: 'turbocharger', name: 'Turbocharger & wastegate', layer: 'fuel', terms: ['Turbocharger', 'Wastegate', 'Turbocharger Bypass Valve', 'Boost Pressure Sensor', 'Boost Control Solenoid'], kw: ['Turbo', 'Wastegate', 'Boost'], ra: 'turbocharger', tools: ['boost leak tester', 'penetrating oil'] },
  { id: 'intercooler', name: 'Intercooler & charge pipes', layer: 'fuel', terms: ['Intercooler', 'Charge Air Cooler'], kw: ['Intercooler', 'Charge Air', 'Turbocharger Air Duct'], ra: 'intercooler', tools: ['boost leak tester', 'hose clamp pliers'] },
  { id: 'fuel-injectors', name: 'Fuel injectors & rail', layer: 'fuel', terms: ['Fuel Injector', 'Fuel Rail', 'Fuel Pressure', 'Fuel Pressure Regulator', 'Fuel Pressure Release'], kw: ['Fuel Injector', 'Fuel Rail', 'Fuel Pressure'], ra: 'fuel injector', tools: ['fuel pressure tester', 'fuel line disconnect'] },
  { id: 'fuel-tank', name: 'Fuel tank & sender', layer: 'fuel', terms: ['Fuel Tank', 'Fuel Gauge Sender', 'Fuel Filler Cap', 'Fillpipe Restrictor', 'Low Fuel Lamp/Indicator'], kw: ['Fuel Tank', 'Sending Unit', 'Fuel Gauge'], ra: 'fuel tank', tools: ['transmission jack', 'fuel line disconnect'] },
  { id: 'fuel-pump', name: 'Fuel pump & relay', layer: 'fuel', terms: ['Fuel Pump', 'Fuel Pump Relay'], kw: ['Fuel Pump'], ra: 'fuel pump', tools: ['fuel pressure tester', 'fuel line disconnect'] },
  { id: 'fuel-filter', name: 'Fuel filter & lines', layer: 'fuel', terms: ['Fuel Filter', 'Fuel Supply Line', 'Fuel Return Line'], kw: ['Fuel Filter', 'Fuel Line'], ra: 'fuel filter', tools: ['fuel line disconnect', 'flare nut wrench'] },
  { id: 'evap', name: 'EVAP canister', layer: 'fuel', terms: ['Evaporative Emission Control Canister', 'Evaporative Emissions System', 'Canister Purge Solenoid', 'Evaporative Canister Filter'], kw: ['EVAP', 'Canister'], ra: 'evaporative emissions canister', tools: ['smoke machine'] },

  // ---------------- electrical
  { id: 'battery', name: 'Battery & cables', layer: 'electrical', terms: ['Battery', 'Charging System', 'Ammeter Gauge'], kw: ['Battery'], ra: 'battery', tools: ['battery tester', 'battery terminal cleaner', 'battery charger'] },
  { id: 'alternator', name: 'Alternator', layer: 'electrical', terms: ['Alternator', 'Charging System'], kw: ['Alternator', 'Generator', 'Charging'], ra: 'alternator', tools: ['serpentine belt tool', 'multimeter'] },
  { id: 'starter', name: 'Starter motor', layer: 'electrical', terms: ['Starter Motor', 'Starter Solenoid', 'Starter Drive/Bendix', 'Starting System', 'Neutral Safety Switch'], kw: ['Starter'], ra: 'starter', tools: ['socket extension', 'jack stands'] },
  { id: 'pcm', name: 'PCM (engine computer)', layer: 'electrical', terms: ['Engine Control Module', 'Computers and Control Systems', 'PROM - Programmable Read Only Memory', 'Data Link Connector', 'Diagnostic Connector', 'Output Driver', 'Information Bus'], kw: ['Powertrain Control Module', 'PCM', 'ECM', 'Engine Control Module', 'Diagnostic Trouble Code'], ra: 'engine control module', tools: ['obd1 scanner', 'multimeter'] },
  { id: 'underhood-fuses', name: 'Underhood electrical center', layer: 'electrical', terms: ['Relay Box', 'Fuse', 'Fuse Block'], kw: ['Underhood', 'Relay Center', 'Electrical Center', 'Fusible Link', 'Maxi'], ra: 'relay', tools: ['fuse puller', 'circuit tester'] },
  { id: 'ip-fuses', name: 'Instrument panel fuse block', layer: 'electrical', terms: ['Fuse Block', 'Fuse', 'Circuit Breaker'], kw: ['Fuse Panel', 'Fuse Block', 'Circuit Breaker', 'Fuses'], ra: 'fuse', tools: ['fuse puller', 'circuit tester'] },
  { id: 'horns', name: 'Horns', layer: 'electrical', terms: ['Horn', 'Horn Relay'], kw: ['Horn'], ra: 'horn', tools: [] },
  { id: 'ebcm', name: 'ABS / traction control module (EBCM)', layer: 'electrical', terms: ['Electronic Brake Control Module', 'ABS Main Relay', 'Diagnostic Connector - ABS', 'ABS Light', 'Traction Control Switch'], kw: ['EBCM', 'Electronic Brake Control', 'Traction Control'], ra: 'abs control module', tools: ['obd1 scanner'] },
  { id: 'wiring', name: 'Wiring harness & grounds', layer: 'electrical', terms: [], kw: ['Wiring Diagram', 'Ground Distribution', 'Grounding Point', 'Power Distribution', 'Connector'], ra: 'connector', tools: ['wire stripper', 'crimping tool', 'multimeter', 'soldering iron'] },

  // ---------------- drivetrain
  { id: 'transmission', name: 'Transmission ({trans})', layer: 'drivetrain', terms: ['Automatic Transmission/Transaxle', 'Fluid - A/T', 'Fluid Pan', 'Valve Body', 'Shift Solenoid', 'Pressure Regulating Solenoid', 'Torque Converter Clutch Solenoid', 'Transmission Position Sensor/Switch', 'Transmission Speed Sensor', 'Transmission Temperature Sensor/Switch', 'Vehicle Speed Sensor', 'Band Apply Servo', 'Extension Housing', 'Bell Housing', 'Case', 'Shift Cable', 'Shift Linkage', 'Transmission Mode Switch'], kw: ['Transmission', '4L60', 'Hydra-Matic', 'Torque Converter'], ra: 'automatic transmission filter', tools: ['transmission jack', 'transmission funnel', 'fluid pump'] },
  { id: 'transaxle', name: 'Transaxle ({trans})', layer: 'drivetrain', terms: ['Automatic Transmission/Transaxle', 'Manual Transmission/Transaxle', 'Fluid - A/T', 'Fluid - M/T', 'Fluid - Differential', 'Differential Assembly', 'Clutch', 'Clutch Master Cylinder', 'Clutch Slave Cylinder', 'Shift Solenoid', 'Torque Converter Clutch Solenoid', 'Transmission Position Sensor/Switch', 'Transmission Speed Sensor', 'Vehicle Speed Sensor', 'Shift Cable', 'Shift Linkage'], kw: ['Transaxle', 'Transmission', 'Torque Converter', 'Clutch', 'Differential'], ra: 'transmission filter', tools: ['transmission jack', 'transmission funnel', 'fluid pump'] },
  { id: 'driveshaft', name: 'Driveshaft & U-joints', layer: 'drivetrain', terms: ['Drive/Propeller Shaft'], kw: ['Driveshaft', 'Drive Shaft', 'Universal Joint', 'U-Joint', 'Propeller'], ra: 'universal joint', tools: ['u-joint press', 'ball joint press'] },
  { id: 'half-shafts', name: 'CV axles (half shafts)', layer: 'drivetrain', terms: ['Axle Shaft Assembly', 'Drive Axles, Bearings and Joints', 'Constant Velocity Joint', 'Constant Velocity Joint Boot', 'CV Joint', 'CV Boot', 'Axle Nut'], kw: ['CV Joint', 'CV Boot', 'CV Axle', 'Half Shaft', 'Halfshaft', 'Drive Axle', 'Axle Shaft'], ra: 'cv axle', tools: ['axle nut socket', 'cv boot clamp pliers', 'ball joint separator', 'slide hammer'] },
  { id: 'transfer-case', name: 'Transfer case', layer: 'drivetrain', terms: ['Transfer Case', 'Fluid - Transfer Case', 'Transfer Case Actuator', 'Transfer Case Motor', 'Four Wheel Drive Selector Switch', 'Four Wheel Drive Indicator Lamp'], kw: ['Transfer Case', '4WD', '4x4', 'Four Wheel Drive', 'Encoder Motor'], ra: 'transfer case', tools: ['fluid pump', 'transmission jack'] },
  { id: 'front-axle', name: 'Front differential', layer: 'drivetrain', terms: ['Differential Assembly', 'Fluid - Differential', 'Front Drive Axle', 'Axle Disconnect', 'Locking Hub', 'Pinion Seal'], kw: ['Front Differential', 'Front Axle', 'Front Drive Axle', 'Axle Actuator', 'Locking Hub'], ra: 'differential', tools: ['gear oil pump', 'seal puller'] },
  { id: 'rear-axle', name: 'Rear axle & differential', layer: 'drivetrain', terms: ['Differential Assembly', 'Differential Axle Housing', 'Axle Shaft Assembly', 'Pinion Gear', 'Fluid - Differential', 'Drive Axles, Bearings and Joints', 'Axle Beam'], kw: ['Differential', 'Axle', 'Ring and Pinion', 'Rear Axle'], ra: 'differential', tools: ['axle bearing puller', 'slide hammer', 'gear oil pump'] },

  // ---------------- suspension & steering
  { id: 'front-control-arms', name: 'Front control arms & ball joints', layer: 'suspension', terms: ['Control Arm', 'Control Arm Bushing', 'Ball Joint'], kw: ['Control Arm', 'Ball Joint', 'Bushing'], ra: 'control arm', tools: ['ball joint press', 'pickle fork', 'spring compressor'] },
  { id: 'front-springs', name: 'Front coil springs', layer: 'suspension', terms: ['Suspension Spring ( Coil / Leaf )'], kw: ['Coil Spring', 'Spring'], ra: 'coil spring', tools: ['coil spring compressor'] },
  { id: 'front-shocks', name: 'Front shocks', layer: 'suspension', terms: ['Suspension Strut / Shock Absorber'], kw: ['Shock Absorber', 'Shock'], ra: 'shock / strut', tools: ['jack stands'] },
  { id: 'sway-bar', name: 'Stabilizer (sway) bar', layer: 'suspension', terms: ['Stabilizer Bar'], kw: ['Stabilizer', 'Sway Bar', 'Stabilizer Shaft'], ra: 'sway bar link', tools: [] },
  { id: 'knuckles', name: 'Steering knuckles & wheel bearings', layer: 'suspension', terms: ['Wheel Bearing', 'Wheel Speed Sensor'], kw: ['Knuckle', 'Wheel Bearing', 'Hub', 'Spindle'], ra: 'wheel bearing', tools: ['bearing packer', 'seal puller'] },
  { id: 'steering-gear', name: 'Steering gear (box)', layer: 'suspension', terms: ['Steering Gear', 'Steering'], kw: ['Steering Gear', 'Gear Box'], ra: 'steering gear', tools: ['pitman arm puller'] },
  { id: 'steering-rack', name: 'Steering rack & pinion', layer: 'suspension', terms: ['Steering Gear', 'Steering Gear Boot', 'Power Steering Line/Hose'], kw: ['Rack and Pinion', 'Rack & Pinion', 'Steering Rack', 'Inner Tie Rod', 'Steering Gear'], ra: 'rack and pinion', tools: ['inner tie rod tool', 'tie rod puller'] },
  { id: 'steering-linkage', name: 'Steering linkage & tie rods', layer: 'suspension', terms: [], kw: ['Tie Rod', 'Center Link', 'Idler Arm', 'Pitman Arm', 'Relay Rod', 'Steering Linkage'], ra: 'tie rod end', tools: ['tie rod puller', 'pickle fork'] },
  { id: 'power-steering-pump', name: 'Power steering pump', layer: 'suspension', terms: ['Power Steering Pump', 'Power Steering Bleeding', 'Power Steering Pressure Switch'], kw: ['Power Steering Pump', 'Power Steering'], ra: 'power steering pump', tools: ['power steering pulley puller'] },
  { id: 'rear-suspension', name: 'Rear springs, shocks & arms', layer: 'suspension', terms: ['Suspension Spring ( Coil / Leaf )', 'Suspension Strut / Shock Absorber', 'Control Arm', 'Ride Height Sensor', 'Suspension Control ( Automatic - Electronic )'], kw: ['Rear Suspension', 'Level Control', 'Trailing Arm', 'Rear Shock'], ra: 'shock / strut', tools: ['coil spring compressor'] },
  { id: 'alignment', name: 'Alignment', layer: 'suspension', virtual: true, terms: ['Alignment'], kw: ['Alignment', 'Camber', 'Caster', 'Toe'], ra: 'alignment', tools: ['camber gauge'] },

  // ---------------- brakes
  { id: 'front-rotors', name: 'Front brake rotors', layer: 'brakes', terms: ['Brake Rotor/Disc'], kw: ['Rotor', 'Disc Brake'], ra: 'brake rotor', tools: ['brake caliper tool', 'torque wrench'] },
  { id: 'front-calipers', name: 'Front calipers & pads', layer: 'brakes', terms: ['Brake Caliper', 'Brake Pad'], kw: ['Caliper', 'Brake Pad', 'Disc Brake'], ra: 'brake pad', tools: ['brake caliper tool', 'c-clamp', 'brake bleeder'] },
  { id: 'rear-drums', name: 'Rear drum brakes', layer: 'brakes', terms: ['Brake Drum', 'Brake Shoe', 'Wheel Cylinder', 'Backing Plate'], kw: ['Drum Brake', 'Brake Shoe', 'Wheel Cylinder', 'Brake Drum'], ra: 'brake shoe', tools: ['brake spring tool', 'brake adjusting tool', 'drum brake'] },
  { id: 'rear-discs', name: 'Rear disc brakes', layer: 'brakes', terms: ['Brake Rotor/Disc', 'Brake Caliper', 'Brake Pad', 'Parking Brake Shoe'], kw: ['Rear Disc', 'Rotor', 'Caliper', 'Brake Pad'], ra: 'brake rotor', tools: ['brake caliper tool', 'brake caliper wind back', 'brake bleeder'] },
  { id: 'front-drums', name: 'Front drum brakes', layer: 'brakes', terms: ['Brake Drum', 'Brake Shoe', 'Wheel Cylinder', 'Backing Plate'], kw: ['Drum Brake', 'Brake Shoe', 'Wheel Cylinder', 'Front Brake'], ra: 'brake shoe', tools: ['brake spring tool', 'brake adjusting tool'] },
  { id: 'master-cylinder', name: 'Master cylinder & booster', layer: 'brakes', terms: ['Brake Master Cylinder', 'Vacuum Brake Booster', 'Brake Fluid', 'Brake Fluid Level Sensor/Switch', 'Brake Proportioning/Combination Valve', 'Brake Warning Indicator', 'Brake Bleeding'], kw: ['Master Cylinder', 'Booster', 'Brake Fluid', 'Bleeding'], ra: 'brake master cylinder', tools: ['brake bleeder', 'flare nut wrench', 'bench bleed kit'] },
  { id: 'abs-modulator', name: 'ABS hydraulic modulator', layer: 'brakes', terms: ['Hydraulic Control Assembly - Antilock Brakes', 'Antilock Brakes / Traction Control Systems', 'Brake Fluid Pump', 'Brake Fluid Pressure Sensor/Switch'], kw: ['Anti-Lock', 'Antilock', 'ABS', 'Modulator'], ra: 'abs modulator', tools: ['brake bleeder', 'obd1 scanner'] },
  { id: 'brake-lines', name: 'Brake lines & hoses', layer: 'brakes', terms: ['Brake Line', 'Brake Hose/Line', 'Brake Hose', 'Hydraulic Line, Brake'], kw: ['Brake Line', 'Brake Hose', 'Brake Pipe', 'Hydraulic Line'], ra: 'brake hydraulic hose', tools: ['brake line flaring tool', 'tubing cutter', 'tubing bender', 'flare nut wrench', 'brake bleeder'] },
  { id: 'parking-brake', name: 'Parking brake', layer: 'brakes', terms: ['Parking Brake Cable'], kw: ['Parking Brake'], ra: 'parking brake cable', tools: ['brake cable tool'] },

  // ---------------- exhaust
  { id: 'exhaust-manifolds', name: 'Exhaust manifolds', layer: 'exhaust', terms: ['Exhaust Manifold'], kw: ['Exhaust Manifold'], ra: 'exhaust manifold gasket', tools: ['penetrating oil', 'stud extractor', 'torque wrench'] },
  { id: 'o2-sensor', name: 'Oxygen sensor', layer: 'exhaust', terms: ['Oxygen Sensor'], kw: ['Oxygen Sensor', 'O2 Sensor'], ra: 'oxygen sensor', tools: ['oxygen sensor socket'] },
  { id: 'catalytic', name: 'Catalytic converter', layer: 'exhaust', terms: ['Catalytic Converter', 'Air Injection', 'Air Injection Pump', 'Air Injection Check Valve'], kw: ['Catalytic', 'Converter', 'AIR Pump'], ra: 'catalytic converter', tools: ['exhaust pipe cutter', 'muffler clamp'] },
  { id: 'mufflers', name: 'Exhaust pipes & mufflers', layer: 'exhaust', terms: ['Exhaust System'], kw: ['Muffler', 'Exhaust Pipe', 'Tail Pipe', 'Resonator', 'Exhaust System'], ra: 'muffler', tools: ['exhaust pipe expander', 'exhaust hanger removal'] },

  // ---------------- frame & wheels
  { id: 'frame', name: 'Frame & crossmembers', layer: 'frame', terms: [], kw: ['Frame', 'Crossmember', 'Body Mount', 'Frame Dimensions'], ra: 'body mount', tools: ['floor jack', 'jack stands'] },
  { id: 'tires', name: 'Tires & wheels', layer: 'wheels', terms: ['Wheel Stud / Lug Nut'], kw: ['Tire', 'Wheels', 'Lug Nut', 'Tire Pressure', 'Wheel Stud'], ra: 'wheel', tools: ['torque wrench', 'tire pressure gauge', 'breaker bar', 'impact wrench'] },
  { id: 'spare', name: 'Spare tire & jack', layer: 'wheels', terms: [], kw: ['Spare', 'Jacking', 'Lifting', 'Hoisting'], ra: 'jack', tools: ['floor jack', 'jack stands'] },
];

export const PART_BY_ID = Object.fromEntries(PARTS.map(p => [p.id, p]));
export const LAYER_BY_ID = Object.fromEntries(LAYERS.map(l => [l.id, l]));

/** display name for a part on a given car: fills {engine}/{trans}, drops empty parentheses */
export function partName(part, car) {
  if (!part) return '';
  return part.name
    .replace(/\{(\w+)\}/g, (_, k) => (car && car[k]) || '')
    .replace(/\s*\(\s*\)/g, '');
}

/** Which of `parts` a store listing is for, best first (part ids). `type` is the store's part type
 *  ("Shock / Strut & Coil Spring Assembly"), `text` anything else (category, description, notes).
 *  Used by the shopping list's pasted links and the Send to Garage page. */
const PP_STOP = new Set(['and', 'the', 'of', 'for', 'with', 'assembly', 'kit', 'set', 'system', 'front', 'rear', 'left', 'right', 'upper', 'lower', 'inner', 'outer', 'driver', 'passenger', 'side', 'new']);
const ppNorm = (str) => String(str || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(Boolean)
  .map(w => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
export function rankParts(parts, { type = '', text = '' }, nameOf = (id) => PART_BY_ID[id]?.name, limit = 3) {
  const T = new Set(ppNorm(type)), A = new Set([...T, ...ppNorm(text)]);
  for (const S of [T, A]) if (S.has('strut')) S.add('shock');   // a strut is the shock on most cars
  const head = ppNorm(type).find(w => !PP_STOP.has(w));          // stores name the main thing first
  const front = A.has('front'), rear = A.has('rear');
  const scored = parts.filter(p => !p.virtual).map(p => {
    const keys = new Set([p.ra, ...p.kw, ...p.terms, nameOf(p.id)].map(k => ppNorm(k).filter(w => !PP_STOP.has(w)).join(' ')).filter(Boolean));
    let st = 0, sa = 0, hd = false;
    for (const k of keys) {
      const ws = k.split(' ');
      if (ws.every(w => T.has(w))) st += 3 * ws.length; else if (ws.every(w => A.has(w))) sa += ws.length;
      if (head && ws.includes(head)) hd = true;
    }
    // with a store part type, the type decides; descriptions and notes only rank among the parts it matched
    let sc = T.size ? (st ? st + sa : 0) : sa;
    if (!sc) return [0, p];
    if (hd) sc += 2;
    if (ppNorm(LAYER_BY_ID[p.layer]?.name).some(w => A.has(w))) sc += 1;
    const isF = /front/.test(p.id), isR = /rear/.test(p.id);
    if ((isF && rear && !front) || (isR && front && !rear)) sc *= 0.3;
    else if (isR && !front && !rear) sc -= 2;
    return [sc, p];
  }).filter(([sc]) => sc >= 3).sort((a, b) => b[0] - a[0]);
  return scored.slice(0, limit).map(([, p]) => p.id);
}
