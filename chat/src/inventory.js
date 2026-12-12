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

// The site mixes "Head-Up Display", "Wifi Hotspot - Included" and "Night Vision - Not Available".
// Keep what the car has, once each. Some cars list 200+ options, far too many to send every time.
export function featureList(c) {
  const seen = new Map();
  for (const raw of c.features ?? []) {
    if (/not available/i.test(raw)) continue;
    const name = raw.replace(/\s*-\s*(included|standard|yes)\s*$/i, '').replace(/\s+/g, ' ').trim();
    const key = name.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/s$/, '');
    if (key && !seen.has(key)) seen.set(key, name);
  }
  return [...seen.values()];
}

// Features customers ask about, sent with every car. The lookup tool covers the rest.
const POPULAR = [
  ['sunroof', /sun ?roof|moon ?roof/i], ['panoramic roof', /pan[ao]r[ao]m/i], ['navigation', /navigat/i],
  ['Apple CarPlay', /car ?play/i], ['Android Auto', /android auto/i], ['heated seats', /heated.*seat|seats?\b.*heated/i],
  ['ventilated/cooled seats', /(ventilated|cooled).*seat|seats?\b.*(ventilated|cooled)/i], ['massage seats', /massag/i],
  ['heated steering wheel', /heated steering|steering wheel\W.*heated/i], ['head-up display', /heads?[- ]?up/i],
  ['360 camera', /360|surround view|birds?.?eye/i], ['blind spot', /blind.?spot/i], ['adaptive cruise', /adaptive.*cruise|cruise.*adaptive|distronic/i],
  ['lane assist', /lane.?(keep|depart|assist|change)/i], ['remote start', /remote.*start/i], ['keyless entry', /keyless/i],
  ['power liftgate', /(power|hands-?free).*(liftgate|tailgate)/i], ['third row', /3rd row|third.?row/i], ['tow package', /\btow(ing)?\b|trailer/i],
  ['wireless charging', /wireless.*charg/i], ['memory seat', /memory/i], ['air suspension', /air suspension|airmatic/i],
  ['premium sound', /burmester|harman|bose|b&o|bang|bowers|mark levinson|meridian|akg|krell|infinity|jbl/i],
  ['rear entertainment', /rear.*entertain|dvd/i], ['night vision', /night vision/i], ['leather', /leather seat|nappa/i],
];

export function inventoryText(cars) {
  const rows = [...cars].sort((a, b) => (a.stock < b.stock ? -1 : a.stock > b.stock ? 1 : 0)).map(c => {
    const all = featureList(c);
    all.push(c.title); // dealer titles name features the option list misses
    const has = POPULAR.filter(([, re]) => all.some(x => re.test(x))).map(([n]) => n);
    return [
      `#${c.stock} | ${c.title}`,
      `price ${c.price == null ? 'not listed (call for price)' : money(c.price)} | ${c.km ? c.km.toLocaleString('en-US') + ' km' : 'km n/a'} | ${c.body} | ${c.ext} outside, ${c.int} inside | ${c.engine} | ${c.drive} | ${c.trans} | ${c.fuel} | seats ${c.seats || 'n/a'} | VIN ${c.vin}`,
      carfax(c),
      c.warranty ? `Warranty: ${c.warranty}` : '',
      `Popular features listed: ${has.join(', ') || 'none'}`,
    ].filter(Boolean).join('\n');
  });
  return `${cars.length} cars on the lot.\n\n${rows.join('\n\n')}`;
}

// Runs the model's look_up_features call. Returns plain text.
export function lookUpFeatures(cars, input) {
  const stocks = Array.isArray(input?.stocks) ? input.stocks.map(s => String(s).replace(/^#/, '').trim().toLowerCase()) : [];
  const words = String(input?.contains ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!stocks.length && !words.length) return 'Give stocks, contains, or both.';
  const pool = stocks.length ? cars.filter(c => stocks.includes(c.stock.toLowerCase())) : cars;
  const out = [];
  for (const s of stocks) if (!pool.some(c => c.stock.toLowerCase() === s)) out.push(`#${s}: not on the lot`);
  if (words.length) {
    for (const c of pool) {
      const hit = [...featureList(c), `listing title: ${c.title}`].filter(x => words.every(w => x.toLowerCase().includes(w)));
      if (hit.length) out.push(`#${c.stock} ${c.title}: ${hit.slice(0, 3).join('; ')}`);
    }
    if (!out.length) out.push(`No car${stocks.length ? ' of these' : ''} lists a feature containing "${words.join(' ')}".`);
  } else {
    for (const c of pool.slice(0, 5)) out.push(`#${c.stock} ${c.title}: ${featureList(c).join('; ')}`);
    if (pool.length > 5) out.push('Only the first 5 cars are shown. Ask for fewer.');
  }
  return out.join('\n');
}
