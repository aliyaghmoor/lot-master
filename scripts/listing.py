import re, json, urllib.request, urllib.parse
UA = {'User-Agent': 'Mozilla/5.0', 'X-Requested-With': 'XMLHttpRequest'}
BASE = 'https://www.mrmotor.com'

def live_slugs():
    h = urllib.request.urlopen(urllib.request.Request(BASE + '/used-cars/', headers=UA), timeout=60).read().decode('utf-8', 'replace')
    m = re.search(r'var conditions = (\{.*?\});', h, re.S)
    cond = json.loads(m.group(1))
    out, start, limit = [], 0, 28
    while start < 2000:
        form = [('action', 'load_listing'), ('limit', limit), ('start', start)]
        for k, v in cond.items():
            form.append(('conditions[%s]' % k, '' if v is None else v))
        req = urllib.request.Request(BASE + '/wp-admin/admin-ajax.php', data=urllib.parse.urlencode(form).encode(), headers=UA)
        r = urllib.request.urlopen(req, timeout=60).read().decode('utf-8', 'replace')
        cards = re.split(r'(?=<div[^>]+search-result-item)', r)[1:]
        if not cards:
            break
        live = 0
        for c in cards:
            if 'SoldVehicle' in c or re.search(r'>\s*SOLD\s*<', c):
                continue
            s = re.search(r'/cars/used/([^"?/]+)', c)
            if s and s.group(1) not in out:
                out.append(s.group(1)); live += 1
        if live == 0:
            break
        start += limit
    return out

if __name__ == '__main__':
    s = live_slugs()
    print(len(s)); print(s[:3], s[-2:])
