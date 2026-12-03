// Shared look for the GM brands (Buick, Cadillac, Chevrolet, GMC, Pontiac): ignition and brakes by era, chrome on older trucks.
//   o.grille, o.paint, o.molding (side moldings before 2005), o.ornament (hood ornament on sedans / coupes before o.ornamentTo),
//   o.discFrom (first model year with rear discs on front-drive cars)
export function gmLook(y, style, lk, o = {}) {
  const frame = /^(truck|suv|vanr)/.test(lk) || style === 'pickup';
  const L = { grille: o.grille || 'black', interior: o.interior || '#3a3b3f' };
  if (o.paint) L.paint = o.paint;
  if (frame) {
    L.ignition = y < 1999 ? 'distributor' : 'coils';
    L.rearBrakes = y < 2007 ? 'drum' : 'disc';
    L.bumpers = y < 2007 ? 'chrome' : 'body';
    L.wheels = y < 1999 ? 'steel' : 'alloy';
  } else if (lk === 'rwdl' || lk === 'rwdf') {
    L.ignition = y >= 1993 && y <= 1997 ? 'optispark' : y < 1993 ? 'distributor' : 'coils';
    L.rearBrakes = lk === 'rwdl' || y < 1998 ? 'drum' : 'disc';
  } else {
    L.ignition = y < 1996 ? 'distributor' : y < 2009 ? 'coilpack' : 'coils';
    if (lk.startsWith('fwd')) L.rearBrakes = y < (o.discFrom ?? 2008) ? 'drum' : 'disc';
  }
  if (o.molding && y < 2005 && !frame) L.sideMolding = true;
  if (o.ornament && y < (o.ornamentTo ?? 2000) && (style === 'sedan' || style === 'coupe')) L.ornament = true;
  return L;
}
