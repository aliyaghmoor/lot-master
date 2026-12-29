import os, re, json, html, subprocess, urllib.parse, datetime

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RAW = os.environ.get('LOT_RAW') or os.path.join(ROOT, 'data', 'raw')
os.makedirs(RAW, exist_ok=True)
DATE = r'\d{4} [A-Z][a-z]{2} \d{1,2}'

def text_of(h):
    t = re.sub(r'<script.*?</script>|<style.*?</style>', '', h, flags=re.S)
    t = re.sub(r'<[^>]+>', '\n', t)
    t = html.unescape(t)
    return re.sub(r'\s*\n\s*', '\n', t)

def parse_page(slug):
    h = open(os.path.join(RAW, slug + '.html'), encoding='utf-8', errors='replace').read()
    t = text_of(h)
    c = {'slug': slug, 'url': 'https://www.mrmotor.com/cars/used/' + slug}
    m = re.search(r'<title>\s*Used\s+(.*?)\s+for Sale in', h, re.S)
    c['title'] = re.sub(r'\s+', ' ', html.unescape(m.group(1))).strip() if m else slug
    spec = {}
    for lab in ['Make', 'Model', 'Year', 'Body Style', 'Odometer', 'Transmission', 'Engine', 'Engine Size',
                'Driveline', 'Exterior', 'Interior', 'Doors', 'Passengers', 'Fuel Type', 'City Fuel', 'Hwy Fuel', 'Stock Number']:
        ms = re.findall(r'\n' + re.escape(lab) + r':\n([^\n]+)\n', t)
        if ms:
            spec[lab] = ms[-1].strip()
    c['stock'] = spec.get('Stock Number', '')
    c['year'] = int(spec['Year']) if spec.get('Year', '').isdigit() else None
    c['make'] = spec.get('Make', '')
    c['model'] = spec.get('Model', '')
    c['body'] = spec.get('Body Style', '')
    c['km'] = int(re.sub(r'\D', '', spec.get('Odometer', '')) or 0)
    c['trans'] = spec.get('Transmission', '')
    eng = spec.get('Engine', '')
    if spec.get('Engine Size') and spec['Engine Size'] != '-':
        eng = (spec['Engine Size'].replace(' l', 'L') + ' ' + eng).strip()
    c['engine'] = eng
    c['drive'] = spec.get('Driveline', '')
    c['ext'] = spec.get('Exterior', '')
    c['int'] = spec.get('Interior', '')
    c['fuel'] = spec.get('Fuel Type', '')
    c['seats'] = spec.get('Passengers', '')
    # The dealer's own VIN field. Old cars have short VINs, and typos (16 characters, or O for 0) happen.
    dv = re.search(r'data-vin="([^"]*)"', h)
    vins = re.findall(r'\b[A-HJ-NPR-Z0-9]{17}\b', h)
    vins = [v for v in vins if re.search(r'[A-Z]', v) and re.search(r'\d', v)]
    c['vin'] = html.unescape(dv.group(1)).strip().upper() if dv and dv.group(1).strip() else (vins[0] if vins else '')
    c['vinCheck'] = '' if not c['vin'] or re.fullmatch(r'[A-HJ-NPR-Z0-9]{17}', c['vin']) else (
        'older-style VIN' if (c.get('year') or 2000) < 1981 else 'this VIN looks mistyped on the website')
    # price: the listing price shown near the title
    head = t[:t.find('Features & Options')] if 'Features & Options' in t else t
    pm = re.findall(r'\$\s?([\d,]{5,9})(?!\.\d)', head)
    prices = [int(p.replace(',', '')) for p in pm if int(p.replace(',', '')) >= 2000]
    c['price'] = prices[0] if prices else None
    wm = re.search(r'\nWarranty\n([^\n]+)\n', t)
    c['warranty'] = wm.group(1).strip() if wm else ''
    feats = []
    fm = re.search(r'Features & Options\n(.*?)\nMake:\n', t, re.S)
    if fm:
        for line in fm.group(1).split('\n'):
            line = line.strip()
            if line and line not in ('View All Options', 'Exterior', 'Interior', 'Safety', 'Entertainment', 'Mechanical') and line not in feats:
                feats.append(line)
    c['features'] = feats
    og = re.search(r'og:image" content="([^"]+)', h)
    c['img'] = og.group(1) if og else ''
    pics = []
    for p in re.findall(r'https://[^"\' )]+?/pic-[^"\' )]+', h):
        if p not in pics:
            pics.append(p)
    c['photos'] = len(pics)
    if len(pics) > 1:
        c['img2'] = pics[1] if pics[0] == c['img'] else pics[0]
    docs = re.findall(r'href="([^"]+listingdocuments[^"]+)"', h, re.I)
    c['carfaxUrl'] = ''
    for d in docs:
        u = html.unescape(d)
        p = urllib.parse.urlsplit(u)
        c['carfaxUrl'] = urllib.parse.urlunsplit((p.scheme, p.netloc, urllib.parse.quote(urllib.parse.unquote(p.path)), p.query, ''))
        break
    return c

def money(s):
    return float(s.replace('$', '').replace(',', ''))

def parse_carfax(slug):
    pdf = os.path.join(RAW, slug + '.pdf')
    if not os.path.exists(pdf):
        return None
    lay_p = os.path.join(RAW, slug + '.txt')
    pl_p = os.path.join(RAW, slug + '.plain.txt')
    if not os.path.exists(lay_p):
        subprocess.run(['pdftotext', '-enc', 'UTF-8', '-layout', pdf, lay_p], check=False)
    if not os.path.exists(pl_p):
        subprocess.run(['pdftotext', '-enc', 'UTF-8', pdf, pl_p], check=False)
    lay = open(lay_p, encoding='utf-8', errors='replace').read()
    pl = open(pl_p, encoding='utf-8', errors='replace').read()
    flat = re.sub(r'\s+', ' ', pl)
    f = {}
    m = re.search(r'Report(?: \([A-Z]+\))? ?#:? ?(\d+)', flat)
    f['report'] = m.group(1) if m else ''
    m = re.search(r'Report Date: ([A-Z][a-z]+ \d{1,2}, \d{4})', flat)
    f['reportDate'] = m.group(1) if m else ''
    m = re.search(r'Last Reported Odometer: ([\d,]+) ?KM', flat)
    f['lastOdo'] = int(m.group(1).replace(',', '')) if m else None
    f['damageFound'] = bool(re.search(r'(?<!No )Accident/Damage Records Found', flat))
    if re.search(r'No Accident/Damage Records Found', flat):
        f['damageFound'] = False
    m = re.search(r'Last Registered In: ?([^()]{2,40}?) ?\(([^)]+)\)', flat)
    f['regIn'] = m.group(1).strip() if m else ''
    f['branding'] = m.group(2).strip() if m else ''
    m = re.search(r'(\d+) Service Records? Found', flat)
    f['services'] = int(m.group(1)) if m else 0
    f['usHistory'] = bool(re.search(r'(?<!No )U\.S\. History Found', flat)) and not re.search(r'No U\.S\. History Found', flat)
    f['openRecall'] = not re.search(r'No Open Recalls Found', flat) and bool(re.search(r'Open Recalls? Found', flat))
    f['stolen'] = not re.search(r'Not Actively Declared Stolen', flat)
    f['imported'] = bool(re.search(r'(?<!No )Import/Export Records Found', flat)) and not re.search(r'No Import/Export Records Found', flat)
    if re.search(r'No lien records found', flat, re.I):
        f['lien'] = 'none'
    elif re.search(r'Lien Check', flat) and re.search(r'lien records? found|Enforceable lien', flat, re.I):
        f['lien'] = 'found'
    else:
        f['lien'] = 'not checked'
    brands = re.findall(r'registered in the province of ([^()]{2,30}?) in Canada with ([A-Za-z -]+?) branding', flat) + re.findall(r'In the province of ([^()]{2,30}?) with ([A-Za-z -]+?) branding', flat)
    f['provinces'] = []
    for p, b in brands:
        s = p.strip() + ' (' + b.strip() + ')'
        if s not in f['provinces']:
            f['provinces'].append(s)
    first = len(re.findall(r'First Owner Reported', flat, re.I))
    new = len(re.findall(r'New Owner Reported', flat, re.I))
    f['owners'] = (first + new) or None
    f['oneOwnerBadge'] = bool(re.search(r'One Owner\S{0,3} Badge', flat))
    uses = []
    for u in re.findall(r'Previous Use: ([A-Za-z /-]+?)(?= Vehicle| Registration| Previous| \d{4} |$| [A-Z][a-z]+ Vehicle| ODOMETER| Motor| Canadian| Insurance| Service| Police|\s*$)', flat):
        u = u.strip()
        if u and u not in uses and len(u) < 25:
            uses.append(u)
    f['uses'] = uses
    # accident / damage section, layout text keeps page order
    lines = lay.split('\n')
    start = end = None
    for i, l in enumerate(lines):
        s = l.strip()
        if start is None and s == 'Accident/Damage' and re.search(r'INCIDENT DATE|There are no|RECORD DATE|Other Damage', ' '.join(lines[i + 1:i + 6])):
            start = i
        elif start is not None and re.match(r'Registration(\s{3,}|$)', s):
            end = i
            break
    sec = '\n'.join(lines[start:end]) if start is not None and end else ''
    f['incidents'] = []
    f['amounts'] = []
    f['damageNotes'] = []
    if f['damageFound'] and sec:
        main, _, other = sec.partition('Other Damage Records')
        clean = re.sub(r'Estimate Date: (?:' + DATE + r'|n/a)', '', main)
        dates = []
        for d in re.findall(r'(?m)^\s{0,6}(' + DATE + r')\b', clean):
            if d not in dates:
                dates.append(d)
        f['incidents'] = dates
        amts = [money(a) for a in re.findall(r'\$[\d,]+\.\d\d', sec)]
        f['amounts'] = amts
        # readable notes from the plain text version of the same section
        pm = re.search(r'\nAccident/Damage\n(.*?)\nRegistration\n', pl, re.S)
        ptxt = re.sub(r'\s+', ' ', pm.group(1)) if pm else re.sub(r'\s+', ' ', sec)
        notes = []
        for mm in re.finditer(r'(Estimate\*?: [A-Z /&-]+?)(?= \||$)|(Claim: [A-Za-z /&-]+?)(?= Claim| Estimate| Police| [A-Z][a-z]+, Canada| n/a|\$| AMOUNT| INCIDENT|\*|$)|(Police Reported Accident: Accident reported(?:: [a-z ]+damage)?)|(Auction Announcement: [A-Z /&-]+)', ptxt):
            s = (mm.group(0) or '').strip()
            s = s.replace('Estimate*:', 'Estimate:').replace('Police Reported Accident: Accident reported:', 'Police report:').replace('Police Reported Accident: Accident reported', 'Police report: accident reported')
            if s and s not in notes:
                notes.append(s)
        f['damageNotes'] = notes[:12]
        od = [d for d in re.findall(DATE, other)]
        f['otherDamage'] = len(od)
        if re.search(r'Glass Record', other) and 'Glass record' not in f['damageNotes']:
            f['damageNotes'].append('Glass record')
    return f

def summarize(c):
    cf = c.get('cf')
    if not cf:
        c['status'] = 'nocarfax'
        c['headline'] = 'No Carfax on the website'
        c['summary'] = 'No Carfax report is attached to this car on mrmotor.com. Pull one before quoting history.'
        return
    amts = cf['amounts']
    mx = max(amts) if amts else 0
    cf['maxAmount'] = mx
    cf['uniqueAmounts'] = sorted(set(amts), reverse=True)
    n = len(cf['incidents']) or (1 if cf['damageFound'] else 0)
    branded = cf['branding'] and cf['branding'].lower() != 'normal'
    if not cf['damageFound'] and not branded:
        c['status'] = 'clean'
        c['headline'] = 'Clean Carfax'
    elif cf['damageFound'] and amts:
        c['status'] = 'claims'
        c['headline'] = ('%d damage record%s' % (n, '' if n == 1 else 's')) + ', largest $' + format(int(round(mx)), ',')
    elif cf['damageFound']:
        c['status'] = 'claims'
        c['headline'] = ('%d damage record%s' % (n, '' if n == 1 else 's')) + ', no dollar amount listed'
    else:
        c['status'] = 'branded'
        c['headline'] = 'Branding: ' + cf['branding']
    bits = []
    if c['status'] == 'clean':
        bits.append('No accident or damage records on the Carfax.')
    elif cf['damageFound']:
        yrs = sorted({d[:4] for d in cf['incidents']})
        s = '%d accident/damage record%s' % (n, '' if n == 1 else 's')
        if yrs:
            s += ' (' + ', '.join(yrs) + ')'
        if amts:
            s += '. Amounts on the report: ' + ', '.join('$' + format(int(round(a)), ',') for a in cf['uniqueAmounts'][:6])
        bits.append(s + '.')
    if branded:
        bits.append('Registered with ' + cf['branding'] + ' branding.')
    if cf.get('oneOwnerBadge'):
        bits.append('Carfax One Owner badge.')
    elif cf['owners']:
        bits.append('%d owner record%s on the Carfax%s.' % (cf['owners'], '' if cf['owners'] == 1 else 's', '' if cf['owners'] == 1 else ' (counts every ownership change, dealers and lease transfers included)'))
    else:
        bits.append('Owner count not shown on the report.')
    if cf['regIn']:
        bits.append('Last registered in ' + cf['regIn'] + '.')
    if cf['imported'] or cf['usHistory']:
        bits.append('Has U.S. / import history.')
    if cf['uses']:
        bits.append('Previous use: ' + ', '.join(cf['uses']) + '.')
    bits.append('%d service record%s.' % (cf['services'], '' if cf['services'] == 1 else 's'))
    if cf['openRecall']:
        bits.append('Open recall listed.')
    if cf['lien'] == 'found':
        bits.append('Lien record found.')
    elif cf['lien'] == 'none':
        bits.append('No liens found.')
    if cf['stolen']:
        bits.append('CHECK: stolen status not confirmed clear.')
    c['summary'] = ' '.join(bits)


import sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, HERE)
from listing import live_slugs, UA

CACHE_P = os.path.join(ROOT, 'carfax_cache.json')

def download(url, path):
    req = urllib.request.Request(url, headers={'User-Agent': UA['User-Agent']})
    with urllib.request.urlopen(req, timeout=90) as r:
        data = r.read()
    with open(path, 'wb') as f:
        f.write(data)

def main():
    slugs = live_slugs()
    print('live cars on site:', len(slugs))
    if len(slugs) < 40:
        sys.exit('Too few cars returned by the site; keeping the previous data.')
    cache = json.load(open(CACHE_P, encoding='utf-8')) if os.path.exists(CACHE_P) else {}

    def one(slug):
        try:
            download('https://www.mrmotor.com/cars/used/' + slug, os.path.join(RAW, slug + '.html'))
            c = parse_page(slug)
            u = c['carfaxUrl']
            if not u:
                c['cf'] = None
            elif u in cache:
                c['cf'] = cache[u]
            else:
                for ext in ('.pdf', '.txt', '.plain.txt'):
                    p = os.path.join(RAW, slug + ext)
                    if os.path.exists(p):
                        os.remove(p)
                download(u, os.path.join(RAW, slug + '.pdf'))
                c['cf'] = parse_carfax(slug)
                c['_new'] = True
            summarize(c)
            return c
        except Exception as e:
            print('ERR', slug, str(e)[:120])
            return None

    with ThreadPoolExecutor(6) as ex:
        res = list(ex.map(one, slugs))
    cars = [c for c in res if c]
    failed = len(res) - len(cars)
    print('parsed', len(cars), 'failed', failed, 'new carfax read', sum(1 for c in cars if c.pop('_new', False)))
    if failed > max(5, len(slugs) // 10):
        sys.exit('Too many cars failed; keeping the previous data.')
    new_cache = {}
    for c in cars:
        if c['carfaxUrl'] and c['cf']:
            cf = dict(c['cf'])
            for k in ('maxAmount', 'uniqueAmounts'):
                cf.pop(k, None)
            new_cache[c['carfaxUrl']] = cf
    now = datetime.datetime.now(datetime.timezone.utc)
    out = {'built': now.strftime('%Y-%m-%d'), 'builtAt': now.strftime('%Y-%m-%dT%H:%M:%SZ'), 'cars': cars}
    with open(os.path.join(ROOT, 'cars.js'), 'w', encoding='utf-8') as fo:
        fo.write('window.LOT=' + json.dumps(out, ensure_ascii=False, separators=(',', ':')) + ';')
    with open(CACHE_P, 'w', encoding='utf-8') as fo:
        json.dump(new_cache, fo, ensure_ascii=False, sort_keys=True, indent=0)
    from collections import Counter
    print('status', dict(Counter(c['status'] for c in cars)))

if __name__ == '__main__':
    main()
