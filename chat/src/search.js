// Finds cars in code, so a "which cars" answer never depends on the model reading every row.
// Every filter says true, false or null. null = the website does not say, so the car goes on a
// separate "check these" list instead of being dropped silently.
const money = n => '$' + Math.round(n).toLocaleString('en-US');
const same = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

// The site mixes "Head-Up Display", "Wifi Hotspot - Included", "X(Optional)" and "X - Not Available".
// Returns what the car lists, once each. optional = offered on the model, not confirmed on this car.
const listCache = new WeakMap();
export function featureEntries(c) {
  if (listCache.has(c)) return listCache.get(c);
  const seen = new Map();
  for (const raw of c.features ?? []) {
    if (/not available/i.test(raw)) continue;
    let name = raw.replace(/\s*-\s*(included|standard|yes)\s*$/i, '');
    const optional = /[-(]\s*optional\s*\)?\s*$/i.test(name);
    name = name.replace(/\s*[-(]\s*optional\s*\)?\s*$/i, '').replace(/\s+/g, ' ').trim();
    const key = same(name).replace(/s$/, '');
    if (key && (!seen.has(key) || (seen.get(key).optional && !optional))) seen.set(key, { name, optional });
  }
  const out = [...seen.values()];
  listCache.set(c, out);
  return out;
}

// [name, what counts, what never counts, what only hints at it]
// Dealer titles are tested too, because they name features the option list misses.
export const FEATURES = [
  ['sunroof', /(sun|moon|sky) ?roof|pan[ao]r[ao]m|\bpano\b|targa/i, /fob controls|view|monitor|camera/i],
  ['panoramic roof', /pan[ao]r[ao]m|\bpano\b|1st and 2nd row sunroof/i, /view|monitor|camera/i, /sky ?roof/i],
  ['navigation', /\bnav(i\w*)?\b/i, /turn-by-turn|onstar|siriusxm|navtraffic/i],
  ['Apple CarPlay', /car ?play/i, null, /smartphone (integration|interface)/i],
  ['Android Auto', /android auto/i, null, /smartphone (integration|interface)/i],
  ['heated seats', /heated[^;]{0,60}seat|seats?\b[^;]{0,60}heated/i, /cupholder|mirrors?, outside/i],
  ['ventilated/cooled seats', /(ventilated|cooled)[^;]{0,50}seat|seats?\b[^;]{0,60}(ventilat|cooled)/i, /cupholder|glovebox|brake/i],
  ['massage seats', /massag/i, null, /multi-?contour/i],
  ['heated steering wheel', /heated(?:(?!seat|mirror)[^,;]){0,60}steering|steering wheel,? (heat|w\/heat)|heated front seats,? armrests and steering/i],
  ['head-up display', /heads?[- ]?up|\bhud\b/i],
  ['360 camera', /\b360( ?(d|°|cam\w*))?(?![a-z0-9])|surround.?(view|vision|cam)|birds?.{0,2}eye|(aerial|panoramic|around|area|top) view|(left|right) side camera/i, /siriusxm/i],
  ['blind spot', /blind.?spot|blind zone|\bside assist|lane change (assist|alert)/i],
  ['adaptive cruise', /(adaptive|active|radar|intelligent)\b[^;]{0,20}cruise|cruise[^;]{0,15}adaptive|distronic|distance pacing/i],
  ['lane assist', /lane.?(keep|depart|assist|follow|trac|stay|cent)/i],
  ['remote start', /remote.{0,12}start/i, null, /enform remote/i],
  ['push-button start', /push.?button.{0,3}start|keyless.?(start|go)|push.?start/i],
  ['keyless entry', /keyless|proximity key|entry and drive/i],
  ['power liftgate', /power(ed)? (gesture )?(lift|tail)gate|liftgate, power|hands-?free (lift|tail)gate|power open and close trunk|power trunk/i, null, /hands-?free access/i],
  ['third row', /(3rd|third)[- ]row (seat|bench|package)|(seat|bench)s?,? (3rd|third)[- ]row|7 ?-?(pass|seat)/i, /window|protector|sunshade|belts|airbag/i],
  ['tow package', /\btow(ing)? (pack|hitch|group|prep)|max tow|trailer (hitch|tow)|trailering|tow hitch/i, /step rear/i, /\btowing equipment|trailer wiring/i],
  ['wireless charging', /wireless[^,;]{0,20}charg/i],
  ['memory seat', /memory/i, /^radio|onstar|gate|sd.?card/i],
  ['air suspension', /air (suspension|springs?)|airmatic/i],
  ['brand-name sound', /bu?r?mester|harman|\bbose\b|b&o|\bbang\b|bowers|levinson|meridian|\bakg\b|krell|\bjbl\b|infinity|\bnaim\b|rockford|\bels\b|dynaudio|\bfender\b|revel/i, /headphone/i],
  ['rear entertainment', /rear[- ]?(seat)?[- ]entertain|entertainment system, rear|dvd screen/i, /preparation/i],
  ['night vision', /night vision/i],
  ['leather seats', /leather[^,;]{0,30}(seat|uphols)|seat[^,;]{0,25}leather|lthr|nappa leather(?! steering)|leather-trimmed interior/i, /leatherette|steering|credit|dash|back material/i],
];

function listsFeature(c, name) {
  const [, yes, never, hint] = FEATURES.find(f => f[0] === name);
  let maybe = false;
  for (const e of [...featureEntries(c), { name: c.title }]) {
    if (never?.test(e.name)) continue;
    if (yes.test(e.name)) { if (!e.optional) return true; maybe = true; } else if (hint?.test(e.name)) maybe = true;
  }
  return maybe ? null : false;
}

// Some listings give a third row and only 5 seats. That is a "check it", not a yes or a no.
function thirdRow(c) {
  const listed = listsFeature(c, 'third row'), seats = num(c.seats);
  if (seats == null) return listed;
  return seats >= 6 ? true : listed === false ? false : null;
}
export const hasFeature = (c, name) => (name === 'third row' ? thirdRow(c) : listsFeature(c, name));

// One typo is forgiven in long words: one listing says "Bumester".
function nearly(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
}
const wordsOf = s => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const stem = w => (w.length > 5 ? w.replace(/(ing|ed|es|e|s)$/, '') : w);

// Every word must appear in the same option. "massage" also finds "massaging".
export function matchText(entries, term) {
  const want = wordsOf(term).map(stem);
  if (!want.length) return false;
  let maybe = false;
  for (const e of entries) {
    const have = wordsOf(e.name);
    if (want.every(w => have.some(h => h.startsWith(w)))) { if (!e.optional) return true; maybe = true; }
    else if (want.every(w => have.some(h => h.startsWith(w) || (w.length >= 7 && nearly(w, stem(h)))))) maybe = true;
  }
  return maybe ? null : false;
}

// "c300" finds "C 300", "rx" finds "RX 350", and "q5" does not find "SQ5".
function modelRe(m) {
  const k = same(m);
  return new RegExp('(?<![a-z0-9])' + [...k].join('[^a-z0-9]*') + (/\d$/.test(k) ? '(?![0-9])' : '(?![a-z])'), 'i');
}

const colour = s => {
  const v = String(s ?? '').toLowerCase().replace('grey', 'gray').replace(/^dark |^light /, '').trim();
  return v && v !== '-' ? v : null;
};
const num = v => (v == null || v === '' || v === '-' || !Number.isFinite(Number(v)) ? null : Number(v));
const val = s => (s && s !== '-' ? s : null);
const cylinders = c => num(/(\d+) cylinder/i.exec(c.engine ?? '')?.[1]);
const claim = c => (!c.cf ? null : !c.cf.damageFound ? 0 : c.cf.maxAmount > 0 ? c.cf.maxAmount : null);
const gearbox = c => (val(c.trans) ? (/manual/i.test(c.trans) ? 'manual' : 'automatic') : null);

const oneOf = (v, list) => (v == null ? null : list.includes(v));
const between = (lo, hi) => (v, x) => (v == null ? null : lo ? v >= x : v <= x);
const atLeast = between(true), atMost = between(false);
const all = rs => (rs.includes(false) ? false : rs.includes(null) ? null : true);
const any = rs => (rs.includes(true) ? true : rs.includes(null) ? null : false);

const SORTS = {
  price_low: ['lowest price first', c => c.price, 1], price_high: ['highest price first', c => c.price, -1],
  km_low: ['lowest km first', c => num(c.km), 1], km_high: ['highest km first', c => num(c.km), -1],
  newest: ['newest first', c => c.year, -1], oldest: ['oldest first', c => c.year, 1],
  claim_low: ['lowest Carfax claim first', claim, 1], claim_high: ['highest Carfax claim first', claim, -1],
};
const CARFAX = { clean: 'clean Carfax', damage: 'damage on Carfax', none: 'no Carfax on the website' };
const uniq = a => [...new Set(a.filter(Boolean))].sort();

// name: [schema, test(car, value), label(value)]. Choices come from the cars on the lot.
function filters(cars) {
  const pick = (values, description) => ({ type: 'array', items: { type: 'string', enum: values }, ...(description ? { description } : {}) });
  const words = description => ({ type: 'array', items: { type: 'string' }, description });
  const n = description => ({ type: 'number', ...(description ? { description } : {}) });
  const yes = description => ({ type: 'boolean', description });
  const or = v => v.join(' or ');
  return {
    stocks: [words('Only these stock numbers'), (c, v) => v.some(s => same(s) === same(c.stock)), v => v.map(s => '#' + s.replace(/^#/, '')).join(', ')],
    makes: [pick(uniq(cars.map(c => c.make)), 'Any of these'), (c, v) => oneOf(c.make, v), or],
    models: [words('Any of these, as written in the model or title, for example "GLC", "C300", "Range Rover", "911"'),
      (c, v) => v.some(m => modelRe(m).test(`${c.model} | ${c.title}`)), or],
    bodies: [pick(uniq(cars.map(c => c.body)), 'Any of these. SUV includes crossovers.'),
      (c, v) => oneOf(val(c.body), v.includes('SUV') ? [...v, 'Crossover'] : v), or],
    drive: [pick(uniq(cars.map(c => val(c.drive))), 'Any of these. For all-wheel or four-wheel drive give both AWD and 4X4.'), (c, v) => oneOf(val(c.drive), v), or],
    fuel: [pick(uniq(cars.map(c => val(c.fuel)))), (c, v) => oneOf(val(c.fuel), v), or],
    transmission: [pick(['automatic', 'manual']), (c, v) => oneOf(gearbox(c), v), or],
    exterior: [pick(uniq(cars.map(c => colour(c.ext))), 'Outside colour, any of these'), (c, v) => oneOf(colour(c.ext), v), v => or(v) + ' outside'],
    interior: [pick(uniq(cars.map(c => colour(c.int))), 'Inside colour, any of these'), (c, v) => oneOf(colour(c.int), v), v => or(v) + ' inside'],
    min_price: [n(), (c, v) => atLeast(c.price, v), v => money(v) + ' or more'],
    max_price: [n(), (c, v) => atMost(c.price, v), v => money(v) + ' or less'],
    min_km: [n(), (c, v) => atLeast(num(c.km), v), v => v.toLocaleString('en-US') + ' km or more'],
    max_km: [n(), (c, v) => atMost(num(c.km), v), v => v.toLocaleString('en-US') + ' km or less'],
    min_year: [n(), (c, v) => atLeast(c.year, v), v => v + ' or newer'],
    max_year: [n(), (c, v) => atMost(c.year, v), v => v + ' or older'],
    min_seats: [n('Number of seats'), (c, v) => (v >= 6 && thirdRow(c) === null ? null : atLeast(num(c.seats), v)), v => v + '+ seats'],
    max_seats: [n('Number of seats'), (c, v) => atMost(num(c.seats), v), v => 'up to ' + v + ' seats'],
    cylinders: [{ type: 'array', items: { type: 'integer' }, description: 'Any of these, for example [8] for a V8' }, (c, v) => (c.fuel === 'Electric' ? false : oneOf(cylinders(c), v)), v => or(v) + ' cylinder'],
    carfax: [pick(Object.keys(CARFAX), 'clean = no accident or damage reported, damage = has a record, none = no Carfax on the website'),
      (c, v) => (c.cf ? v.includes(c.cf.damageFound ? 'damage' : 'clean') : v.includes('none') || null), v => or(v.map(x => CARFAX[x]))],
    min_claim: [n('Largest dollar amount on the Carfax'), (c, v) => atLeast(claim(c), v), v => 'Carfax claim ' + money(v) + ' or more'],
    max_claim: [n('Largest dollar amount on the Carfax. Clean cars count as 0.'), (c, v) => atMost(claim(c), v), v => 'Carfax claim ' + money(v) + ' or less'],
    one_owner: [yes('One-owner badge, or one owner record'), (c, v) => (c.cf ? !!(c.cf.oneOwnerBadge || c.cf.owners === 1) === v : null), v => (v ? 'one owner' : 'more than one owner')],
    max_owner_records: [n(), (c, v) => (c.cf?.oneOwnerBadge ? true : atMost(num(c.cf?.owners), v)), v => v + ' owner records or fewer'],
    us_history: [yes('US or import history on the Carfax'), (c, v) => (c.cf ? !!(c.cf.usHistory || c.cf.imported) === v : null), v => (v ? 'US or import history' : 'no US or import history')],
    registered: [pick(uniq(cars.map(c => c.cf?.regIn)), 'Province on the Carfax'), (c, v) => oneOf(c.cf?.regIn ?? null, v), v => 'registered in ' + or(v)],
    past_use: [pick(['Personal', 'Commercial', 'Lease', 'Fleet'], 'Any of these uses on the Carfax'),
      (c, v) => (c.cf?.uses?.length ? v.some(u => c.cf.uses.some(x => x.startsWith(u))) : null), v => or(v).toLowerCase() + ' use'],
    min_service_records: [n(), (c, v) => atLeast(num(c.cf?.services), v), v => v + '+ service records'],
    open_recall: [yes('Open recall on the Carfax'), (c, v) => (c.cf ? !!c.cf.openRecall === v : null), v => (v ? 'open recall' : 'no open recall')],
    lien: [pick(['found', 'none', 'not checked']), (c, v) => oneOf(c.cf?.lien ?? null, v), v => 'lien ' + or(v)],
    features: [pick(FEATURES.map(f => f[0]), 'Car must have all of these. Always use this when the feature is in the list.'),
      (c, v) => all(v.map(f => hasFeature(c, f))), v => v.join(' + ')],
    text: [words('Anything else: car must match all of these in its options, title, engine or warranty. One thing per item, for example ["burmester"]. For another way to say the same thing use "a|b", for example ["captain|bucket 2nd row"].'),
      (c, v) => {
        const entries = [...featureEntries(c), ...[c.title, c.engine, c.warranty, ...(c.cf?.damageNotes ?? [])].filter(Boolean).map(name => ({ name }))];
        return all(v.map(t => any(String(t).split('|').map(x => matchText(entries, x)))));
      }, v => v.map(t => `"${t.replace(/\|/g, '" or "')}"`).join(' + ')],
  };
}

const schemaCache = new WeakMap();
const filtersFor = cars => {
  if (!schemaCache.has(cars)) schemaCache.set(cars, filters(cars));
  return schemaCache.get(cars);
};

export function findCarsTool(cars) {
  const properties = Object.fromEntries(Object.entries(filtersFor(cars)).map(([k, f]) => [k, f[0]]));
  properties.sort = { type: 'string', enum: Object.keys(SORTS) };
  properties.limit = { type: 'integer', description: 'Only for questions like "the cheapest" or "top 3". Needs sort. Leave out to get every match.' };
  return {
    name: 'find_cars',
    description: 'Search and count every car on the lot exactly. Give only the filters the question asks for; a car must pass all of them. No filters returns the whole lot. The app prints the complete list of matches under your answer.',
    input_schema: { type: 'object', properties },
    eager_input_streaming: true,
  };
}

// Returns { error } or { label, total, cars, maybe }.
export function findCars(cars, input) {
  const F = filtersFor(cars);
  const use = [];
  const labels = [];
  for (const [k, raw] of Object.entries(input && typeof input === 'object' ? input : {})) {
    if (k === 'sort' || k === 'limit' || raw == null || (Array.isArray(raw) && !raw.length)) continue;
    const f = F[k];
    if (!f) return { error: `Unknown filter "${k}".` };
    const s = f[0];
    let v = raw;
    if (s.type === 'array') {
      v = Array.isArray(raw) ? raw : [raw];
      if (s.items.type === 'integer') v = v.map(Number);
      else v = v.map(x => String(x).trim()).filter(Boolean);
      if (!v.length) continue;
      if (s.items.enum) {
        const bad = v.find(x => !s.items.enum.some(e => same(e) === same(x)));
        if (bad !== undefined) return { error: `"${bad}" is not a choice for ${k}. Choices: ${s.items.enum.join(', ')}. If nothing fits, no car on the lot has it, or try text.` };
        v = v.map(x => s.items.enum.find(e => same(e) === same(x)));
      } else if (s.items.type === 'string' && v.some(x => !same(x))) return { error: `Give letters or numbers for ${k}.` };
    } else if (s.type === 'number') {
      v = Number(raw);
      if (!Number.isFinite(v)) return { error: `${k} must be a number.` };
    } else if (typeof v !== 'boolean') {
      if (v !== 'true' && v !== 'false') return { error: `${k} must be true or false.` };
      v = v === 'true';
    }
    use.push(c => f[1](c, v));
    labels.push(f[2](v));
  }
  const sort = SORTS[input?.sort];
  if (input?.sort && !sort) return { error: `sort must be one of ${Object.keys(SORTS).join(', ')}.` };
  const limit = input?.limit == null ? 0 : Math.floor(Number(input.limit));
  if (!(limit >= 0)) return { error: 'limit must be a positive number.' };
  if (limit && !sort) return { error: 'limit needs sort.' };

  let hits = [], maybe = [];
  for (const c of cars) {
    const r = all(use.map(t => t(c)));
    if (r === true) hits.push(c); else if (r === null) maybe.push(c);
  }
  const total = hits.length;
  if (sort) {
    const [label, key, dir] = sort;
    labels.push(label);
    hits.sort((a, b) => (key(a) == null) - (key(b) == null) || dir * (key(a) - key(b)) || (a.stock < b.stock ? -1 : 1));
    if (limit && limit < hits.length) { // keep ties: two cars can share the lowest price
      const last = key(hits[limit - 1]);
      hits = hits.filter((c, i) => i < limit || key(c) === last);
      maybe = [];
    }
  } else hits.sort((a, b) => (a.make + a.model).localeCompare(b.make + b.model) || b.year - a.year || (a.stock < b.stock ? -1 : 1));
  return { label: labels.join(', ') || 'every car on the lot', total, cars: hits, maybe };
}

const row = c => `#${c.stock} ${c.year} ${c.make} ${c.model}, ${c.price == null ? 'call for price' : money(c.price)}, ${c.km ? c.km.toLocaleString('en-US') + ' km' : 'km not listed'}`;

// What the model reads.
export function resultText(r) {
  if (r.error) return r.error;
  const out = [r.cars.length < r.total ? `${r.total} cars match (${r.label}). First ${r.cars.length}:` : `${r.total} cars match (${r.label}).`];
  for (const c of r.cars) out.push(`${row(c)}, ${c.headline}`);
  if (r.maybe.length) out.push(`The website does not say for sure for ${r.maybe.length} more: ${r.maybe.map(c => '#' + c.stock).join(', ')}`);
  return out.join('\n');
}

// What the app prints under the answer: every match, unless the answer already named them all.
export function listText(r, answer) {
  if (r.error) return '';
  const named = c => new RegExp('#' + c.stock + '(?![A-Za-z0-9])', 'i').test(answer);
  const out = [];
  if (!r.cars.every(named)) {
    out.push(r.cars.length < r.total ? `**First ${r.cars.length} of ${r.total}: ${r.label}**` : `**All ${r.total}: ${r.label}**`);
    for (const c of r.cars) out.push('- ' + row(c));
  }
  if (!r.maybe.every(named)) {
    out.push(out.length ? '**Not sure from the website, check these:**' : `**Not sure from the website (${r.label}), check these:**`);
    for (const c of r.maybe) out.push('- ' + row(c));
  }
  return out.join('\n');
}
