import { FEATURES, featureEntries, hasFeature, matchText } from './search.js';

// Turns the app's cars.js into compact text for the model. Output depends only on the
// cars themselves, so it stays byte-identical (and prompt-cached) until the lot changes.
export function parseCars(js) {
  const lot = JSON.parse(js.slice(js.indexOf('=') + 1).trim().replace(/;$/, ''));
  if (!Array.isArray(lot.cars) || !lot.cars.length) throw new Error('cars.js has no cars');
  return lot;
}

const money = n => '$' + Math.round(n).toLocaleString('en-US');
const yn = v => (v ? 'yes' : 'no');

function carfax(c) {
  const f = c.cf;
  if (!f) return 'Carfax: NOT AVAILABLE on the website';
  const out = [`Carfax: ${c.headline}`];
  if (f.damageFound) {
    if (f.incidents?.length) out.push(`incident dates ${f.incidents.join(', ')}`);
    const a = f.uniqueAmounts ?? [];
    out.push(a.length ? `amounts on report ${a.map(money).join(', ')}` : 'no dollar amount on report');
    if (f.damageNotes?.length) out.push(`notes: ${f.damageNotes.join(' / ')}`);
  }
  out.push(f.oneOwnerBadge ? 'one-owner badge' : `owner records ${f.owners || 'not shown'}`);
  out.push(`registered ${f.regIn || 'n/a'}${f.branding ? ' (' + f.branding + ')' : ''}`);
  out.push(`US/import history ${yn(f.usHistory || f.imported)}`);
  if (f.uses?.length) out.push(`use ${f.uses.join(', ')}`);
  out.push(`service records ${f.services}`, `open recall ${yn(f.openRecall)}`, `lien ${f.lien}`);
  if (f.stolen) out.push('STOLEN RECORD');
  if (f.reportDate) out.push(`report date ${f.reportDate}`);
  return out.join('; ');
}

export function inventoryText(cars) {
  const rows = [...cars].sort((a, b) => (a.stock < b.stock ? -1 : a.stock > b.stock ? 1 : 0)).map(c => {
    const has = FEATURES.map(f => f[0]).filter(f => hasFeature(c, f));
    return [
      `#${c.stock} | ${c.title}`,
      `price ${c.price == null ? 'not listed (call for price)' : money(c.price)} | ${c.km ? c.km.toLocaleString('en-US') + ' km' : 'km n/a'} | ${c.body} | ${c.ext} outside, ${c.int} inside | ${c.engine} | ${c.drive} | ${c.trans} | ${c.fuel} | seats ${c.seats || 'n/a'} | VIN ${c.vin ? c.vin + (c.vinCheck ? ` (${c.vinCheck}, check the car)` : '') : 'not on the website (check the car)'}`,
      carfax(c),
      c.warranty ? `Warranty: ${c.warranty}` : '',
      `Popular features listed: ${has.join(', ') || 'none'}`,
    ].filter(Boolean).join('\n');
  });
  return `${cars.length} cars on the lot.\n\n${rows.join('\n\n')}`;
}

// Runs the model's look_up_features call. Returns plain text.
export function lookUpFeatures(cars, input) {
  const stocks = [input?.stocks ?? []].flat().map(s => String(s).replace(/^#/, '').trim().toLowerCase()).filter(Boolean);
  if (!stocks.length) return 'Give stocks. To search the whole lot use find_cars.';
  const contains = String(input?.contains ?? '').trim();
  const name = e => e.name + (e.optional ? ' (optional, not confirmed on this car)' : '');
  return stocks.slice(0, 5).map(s => {
    const c = cars.find(x => x.stock.toLowerCase() === s);
    if (!c) return `#${s}: not on the lot`;
    const all = featureEntries(c);
    const list = contains ? all.filter(e => matchText([e], contains) !== false) : all;
    return `#${c.stock} ${c.title}: ${list.map(name).join('; ') || `nothing listed for "${contains}"`}`;
  }).join('\n') + (stocks.length > 5 ? '\nOnly the first 5 cars are shown. Ask for fewer.' : '');
}
