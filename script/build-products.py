"""Builds server/data/products.json (GTIN -> product) from the FDA GUDID records
for Neodent (openFDA /device/udi, labeler DUNS 906713888).
Usage: python3 script/build-products.py jjgc.json
Sizes come from the FDA record, never from REF arithmetic. Cross-checked with
the Neodent US catalog (USLIT.2040)."""
import json, re, sys, collections

src = json.load(open(sys.argv[1]))
num = lambda v: re.search(r'\d+(?:[.,]\d+)?', str(v or ''))
def f(v, dec=1):
    m = num(v)
    if not m: return ''
    x = float(m.group().replace(',', '.'))
    return ('%.2f' % x) if round(x, 1) != x else '%.1f' % x

# FDA record omits (Ø7.0) or misprints (109.975) these; values from Neodent US catalog
LEN = {'1059': '8.0', '1060': '10.0', '1061': '11.5', '1062': '13.0'}
FIX = {'109.975': {'len': '18.0'}}

out = {}
for x in src:
    ids = [i['id'] for i in x.get('identifiers', []) if i.get('type') == 'Primary']
    if not ids or len(ids[0]) != 14: continue
    ref = (x.get('catalog_number') or x.get('version_or_model_number') or '').strip()
    if re.match(r'^\d{6}(-|$)', ref): ref = ref[:3] + '.' + ref[3:]
    desc = re.sub(r'\s+', ' ', x.get('device_description', '')).strip()
    D = desc.upper()
    s = collections.defaultdict(list)
    for z in x.get('device_sizes', []): s[z.get('type')].append(z.get('value') or z.get('text') or '')
    dia = f((s['Outer Diameter'] or s['Lumen/Inner Diameter'] or [''])[0])
    ln = f((s['Length'] or [''])[0])
    gh_txt = [t for t in s['Device Size Text, specify'] if 'ingival' in t]
    ang = f((s['Angle'] or [''])[0]).replace('.0', '')
    kind, name, size, d, l, surf, line, body = 'part', desc.title().replace("Gm ", "GM ").replace("Hs ", "HS ").replace("Ngm ", "NGM "), '', '', '', '', '', ''
    base = ref.split('.')[-1]
    is_impl = ref[:4] in ('109.', '140.') and 'IMPLANT' in D and re.search(r'\b(GM|NGM|HELIX SHORT)\b', D) and 'ZYGOM' not in D and not ref.endswith('-ET')
    if is_impl:
        kind = 'implant'
        surf = 'Acqua' if ref.startswith('140.') else 'NeoPoros'
        if 'HELIX SHORT' in D: name, line, body = 'Helix Short', 'Helix Short', 'Helix Short'
        elif 'NGM' in D: name, line, body = 'Helix GM Narrow', 'GM Narrow', 'Helix'
        elif 'DRIVE' in D: name, line, body = 'Drive Grand Morse', 'Grand Morse', 'Drive'
        elif 'TITAMAX' in D: name, line, body = 'Titamax Grand Morse', 'Grand Morse', 'Titamax'
        else: name, line, body = 'Helix Grand Morse', 'Grand Morse', 'Helix'
        if not ln: ln = LEN.get(base, '')
        ln = FIX.get(ref, {}).get('len', ln)
        d, l = dia, ln
        if d and l: size = f'Ø{d}×{l}mm'
        else: kind = 'part'
    elif 'MINI CONICAL ABUTMENT' in D and ref.startswith('115.') and not ref.endswith('-ET') and re.search(r'\b(GM|HS)\b', D):
        gh = f(gh_txt[0]) if gh_txt else f((s['Height'] or s['Length'] or [''])[0])
        if not ang:
            m = re.search(r'\b(17|30|45|60)\b', D); ang = m.group(1) if m else '0'
        if gh:
            kind = 'mua'; hs = ' HS' if 'HS ' in D else ''
            line = 'Helix Short' if hs else 'Grand Morse'; body = 'MUA'; surf = ang + '°'
            # Same naming the app already uses; HS keeps its own stock line
            name = f'MUA{hs} {ang}° GH {gh}mm'; size = f'GH {gh}mm · {ang}°'; d, l = gh, ang + '°'
            if 'EXACT' in D and int(ang) in (17, 30): name = name.replace('MUA', 'MUA Exact')
    elif 'TITANIUM BASE' in D and re.search(r'\b(HS)\b', D) and gh_txt and not ref.endswith('-ET'):
        gh = f(gh_txt[0]); kind = 'tibase'
        name = 'HS Titanium Base for Bridge' if 'BRIDGE' in D else 'HS Exact Titanium Base'
        size = f'GH {gh}mm'; d, l = gh, 'Base'; line, body, surf = 'Helix Short', 'Titanium Base', 'Bridge' if 'BRIDGE' in D else 'Exact'
    if kind == 'part':
        bits = []
        if dia: bits.append('Ø' + dia)
        if ln: bits.append('L ' + ln)
        if gh_txt: bits.append('GH ' + f(gh_txt[0]))
        hs_ = [f(h) for h in s['Height'] if num(h)]
        if hs_: bits.append('H ' + '/'.join(sorted(set(hs_), key=float)))
        if ang: bits.append(ang + '°')
        size = ' · '.join(bits); d = dia; l = ln
    out[ids[0]] = dict(b=x.get('brand_name', 'Neodent').title(), r=ref, n=name, k=kind, s=size, d=d, l=l, **({'u': surf, 'i': line, 'y': body} if kind != 'part' else {}))
json.dump(dict(sorted(out.items())), open('server/data/products.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(out), collections.Counter(v['k'] for v in out.values()))
