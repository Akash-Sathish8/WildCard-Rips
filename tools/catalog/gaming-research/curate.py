# v2 curation: prices-v1.csv (old rows, stable keys) + fresh evidence (gs3/gen2/gen2m/nintendo.csv) -> repo gaming-prices.csv + gaming-recheck.csv
import csv,json,os,re,collections,sys
R2=os.environ.get('RESEARCH_DIR','research-out').rstrip('/')+'/'; REPO=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../docs/designs/')
old=list(csv.DictReader(open(R2+'prices-v1.csv')))
def jl(f): return [json.loads(l) for l in open(R2+f)] if os.path.exists(R2+f) else []
gsid=lambda u: (re.search(r'/(\d+)\.html',u) or [None,None])[1]
GS={gsid(j['url']):j for j in jl('gs3.jsonl')+jl('gs3new.jsonl') if 'error' not in j}
GEN={j['url']:j for j in jl('gen2.jsonl')+jl('gen2m.jsonl')+jl('gen2f.jsonl')+jl('gen2r.jsonl')+jl('gen2x.jsonl')}
NIN={}
for x in csv.DictReader(open(os.environ.get('SEED_DIR',R2+'seed').rstrip('/')+'/nintendo.csv')): NIN[x['url']]=x
money=lambda s: [float(m.replace(',','')) for m in re.findall(r'\$\s?([\d,]+\.\d{2})',s or '')]
def win(s,n=110):
    i=(s or '').find('$'); return (s or '')[max(0,i-40):i+n] if i>=0 else (s or '')[:n]
def gs_eval(j):
    c={x['value']:x for x in j['cards']}; n=c.get('New') or {}; po=c.get('Pre-Owned') or {}
    sel=j.get('selCond'); top=money(j.get('seen',''))[:1]
    price=(money(n.get('price'))[:1] or (top if sel=='New' else []))
    price=price[0] if price else None; pop=(money(po.get('price'))[:1] or [None])[0]
    seen=j.get('seen',''); d=j.get('delivery','')
    r=[]
    if sel!='New': r.append('New not selectable (page opens on '+str(sel)+')')
    if 'buyable' not in (n.get('cls') or '').split(): r.append('New not available')
    if price is None: r.append('no New price')
    if 'Ship to Home' not in d or re.search(r'Ship to Home Not Available|not available to ship',d,re.I): r.append('New not available to ship')
    if re.search(r'exclusively in stores|Available In Stores',seen,re.I): r.append('in stores only')
    if j.get('atc')!='Add to Cart': r.append('no Add to Cart')
    if price and pop and pop>price: r.append('New priced below Pre-Owned (clearance; regular price not shown)')
    if j.get('blocked'): r.append('blocked')
    ptxt=f"New card: {n.get('price')}; Pre-Owned card: {po.get('price')}; strike: {n.get('strike') or 'none'}; page: {win(seen)}"
    stxt=f"selected: {sel}; New card class: {n.get('cls','')}; button: {j.get('atc')}; {d[:110]}"
    return dict(condition=sel or '', regular=price, current=price, stock='In stock (New, Ship to Home)' if not r else 'Not available: '+'; '.join(r), ok=not r, reasons=r, ptxt=ptxt, stxt=stxt, checked=j['checked'], upc=(j.get('upc') or '').lstrip('0'), name=j.get('name',''))
def gen_eval(j,url):
    if 'error' in j or j.get('blocked') or (j.get('status') or 200)>=400:
        return dict(condition='',regular=None,current=None,stock='UNREADABLE',ok=False,reasons=['page unreadable'],ptxt='',stxt=j.get('error','blocked')[:120],checked=j.get('checked',''),upc='',name='')
    ld=j.get('ldPrice'); ld=float(ld) if ld not in (None,'') else None
    cur=ld if ld is not None else (float(j['prices'][0].replace(',','')) if j.get('prices') else None)
    strike=[v for s in j.get('strike') or [] for v in money(s)]
    regs=[v for v in strike if cur and v>cur]
    nin=NIN.get(url); nr=None
    if nin:
        try: nr=float(nin['regular'])
        except: nr=None
        if nr and cur and nr>cur: regs.append(nr)
    ps=[float(x.replace(',','')) for x in j.get('prices') or []]
    off=' '.join(j.get('offText') or [])
    pct=[int(q) for q in re.findall(r'(\d+)% off',off,re.I)]
    sav=[float(q.replace(',','')) for q in re.findall(r'save \$([\d,.]+)',off,re.I)]
    for a in ps[1:4]:
        if cur and a>cur and (any(abs(round(100*(1-cur/a))-q)<=1 for q in pct) or any(abs(a-cur-q)<0.011 for q in sav)): regs.append(a); break
    reg=max(regs) if regs else cur
    st=' '.join(j.get('stockText') or []); av=(j.get('ldAvail') or '').split('/')[-1]
    r=[]
    if cur is None: r.append('price not readable')
    if re.search(r'sold out|out of stock|currently unavailable|notify me|coming soon|pre-?order',st,re.I) or (av and av not in ('InStock','LimitedAvailability')): r.append('not in stock: '+(av or st)[:40])
    if not re.search(r'add to cart|buy now',st,re.I): r.append('no add-to-cart')
    ptxt=f"ld offer: {ld}; strike/was: {'; '.join(j.get('strike') or []) or 'none'}; {('api regular: '+str(nr)+'; ') if nin else ''}page: {win(j.get('seen',''))}"
    stxt=f"ld availability: {av or 'none'}; seen: {', '.join(j.get('stockText') or [])}"
    return dict(condition='New',regular=reg,current=cur,stock=av or st[:40],ok=not r,reasons=r,ptxt=ptxt,stxt=stxt,checked=j.get('checked',''),upc=str(j.get('gtin') or '').lstrip('0'),name=j.get('h1') or j.get('ldName') or '')
def evid(url):
    if 'gamestop.com' in url:
        j=GS.get(gsid(url)); return (gs_eval(j) if j else None), (j['url'] if j else url)
    j=GEN.get(url); return (gen_eval(j,url) if j else None), url
BANQ=re.compile(r'replacement|eyeshade|bracket|\bstand\b|battery cover|pot cover|cable|adapter|rattle|lovey|board book|\b\d{1,2} ?(m|mo|months?)\b|onesie|bodysuit|\bbib\b|socks|hair tie|t-?shirt|\btee\b|hoodie|sweat|beanie|\bhat\b|\bcap\b|pajama|pants|shirt|jacket|dress|leggings|slippers|apparel|wrist strap|joy-con\W*2? straps|pompompurin|sanrio|hello kitty|game[- ]key card|game card case|cardboard model|playstand|- (xs|s|m|l|xl|xxl|2xl|3xl)$',re.I)
HOME=re.compile(r'my mario|fisher-price|little people|infant|grabber|bath toy|hello, mario|wood block|kitchen|apron|oven mitt|hot pad|measuring cup|casserole|gratin|platter|ceramic containers|cookie jar|salt and pepper|soap dispenser|freeze pack|drip hanger|bento|hair pin|compact mirror|headband|eye mask|necktie|wallet|id holder|wristlet|protection case|lunch tote|picnic blanket|insulated bag',re.I)
BAN=re.compile(r'refurb|recertif|pre-owned|digital code|download|gift card|code in box|e-?shop card|madden|\bfc ?2\d|nba 2k|\bmlb\b|\bnhl\b|\bpga\b|wwe 2k|wild card football|membership|subscription',re.I)
TRIV=re.compile(r'\s*\((metallic|flocked|glow[^)]*|chrome|diamond[^)]*|blacklight|gitd|translucent)\)',re.I)
def plat_fix(name,pl,url):
    n=re.sub('[™®©]','',name).lower()
    if 'gamestop.com' in url:
        if '/nintendo-switch-2/' in url or re.search(r'switch 2',n): return 'Nintendo Switch 2'
        if '/nintendo-switch/' in url: return 'Nintendo Switch'
        if 'playstation-5' in url: return 'PlayStation 5'
        if 'xbox-series' in url: return 'Xbox Series X|S'
    if re.search(r'switch 2\s*/\s*nintendo switch',n): return 'Nintendo Switch 2 and Nintendo Switch'
    if re.search(r'switch 2|joy-con 2',n): return 'Nintendo Switch 2'
    return pl
STOP={'the','a','an','of','and','edition','nintendo','switch','2','playstation','5','ps5','xbox','series','x','s','one','for','standard','game'}
def norm(name): return ' '.join(t for t in re.findall(r'[a-z0-9]+',re.sub('[™®©]','',name).lower().replace('&',' and ')) if t not in STOP)
RET={'Nintendo Store':'nintendo','PlayStation Direct':'playstation','Logitech G':'logitech','Funko':'funko','GameStop':'gamestop','Xbox (xbox.com)':'xbox','Square Enix Store':'squareenix','Razer':'razer','Corsair':'corsair'}
LOGI=json.load(open(R2+'logi_names.json')) if os.path.exists(R2+'logi_names.json') else {}
def deliv(ret,v,ty):
    if ret=='nintendo': return (6.99 if v<50 else 0),'store page: $6.99 UPS Ground, free over $50'
    if ret=='logitech': return 0,'store page: free shipping on all orders'
    if ret=='funko': return (8.95 if v<65 else 0),'store page: free over $65; under that $8.95 modeled (amount not shown)'
    if ret=='gamestop': return (15.0 if ty=='Console' else 7.99),'product page: Ship to Home $7.99 (free only for paid Pro members on $54+); consoles $15 modeled'
    return (8.95 if v<35 else 0),'modeled: shipping page not read'
rows=[]; recheck=[]
def rec(key,url,e,role):
    recheck.append({'key':key,'role':role,'url':url,'checked_utc':e['checked'] if e else '','condition':e['condition'] if e else '','regular_price_usd':e['regular'] if e and e['regular'] is not None else '','current_price_usd':e['current'] if e and e['current'] is not None else '','stock':e['stock'] if e else 'NOT RECHECKED','price_text_seen':e['ptxt'] if e else '','stock_text_seen':e['stxt'] if e else ''})
for o in old:
    url=o['url']; e,_=evid(url); rec(o['key'],url,e,'primary')
    r=dict(key=o['key'],brand=o['brand'],name=o['name'],type=o['type'],platform=o['platform'],retailer=o['retailer'],retailer_id=o['retailer_id'],id_type=o['id_type'],identifier=o['identifier'],url=url,ev=e,old_excl=o['exclusion'])
    rows.append(r)
oldurls={o['url'] for o in old}
GSPLAT={'nintendo-switch-2':'Nintendo Switch 2','nintendo-switch':'Nintendo Switch','playstation-5':'PlayStation 5','playstation-4':'PlayStation 4','xbox-series-x':'Xbox Series X|S','xbox-one':'Xbox One'}
for j in jl('gs3new.jsonl'):
    url=j['url']
    if 'error' in j or url in oldurls: continue
    e,_=evid(url)
    if not e: continue
    upc=(j.get('upc') or '').strip(); key='g-gamestop-'+(upc or gsid(url))
    m=re.search(r'---(nintendo-switch-2|nintendo-switch|playstation-5|playstation-4|xbox-series-x|xbox-one)',url) or re.search(r'/video-games/(nintendo-switch-2|nintendo-switch|playstation-5|playstation-4|xbox-one)/',url)
    pl=GSPLAT.get(m.group(1),'') if m else ''
    rec(key,url,e,'primary')
    rows.append(dict(key=key,brand=re.sub(r'\s+-\s+[^-]+$','',re.sub(r'\s+',' ',j.get('name') or '').strip()),name=re.sub(r'\s+',' ',j.get('name') or '').strip(),type='Game',platform=pl,retailer='GameStop',retailer_id='gamestop',id_type='UPC' if upc else 'SKU',identifier=upc or gsid(url),url=url,ev=e,old_excl=''))
    oldurls.add(url)
for url,j in GEN.items():
    if url in oldurls: continue
    if 'funko.com' in url:
        e=gen_eval(j,url); fid=re.search(r'/(\d+)\.html',url)[1]; key='g-funko-'+fid; rec(key,url,e,'primary')
        rows.append(dict(key=key,brand='Funko',name=re.sub(r'\s+',' ',e['name']).strip(),type='Collectible',platform='',retailer='Funko',retailer_id='funko',id_type='SKU',identifier=fid,url=url,ev=e,old_excl='')); continue
    if 'razer.com' in url or 'shop.mattel.com' in url:
        e=gen_eval(j,url); slug=url.rstrip('/').split('/')[-1]
        if 'razer.com' in url: key='g-razer-'+slug; meta=dict(brand='Razer',type='Accessory',platform='PC',retailer='Razer',retailer_id='razer',id_type='SKU',identifier=str(j.get('sku') or slug))
        else:
            code=slug.split('-')[-1].upper(); key='g-mattel-'+code.lower(); meta=dict(brand='Hot Wheels',type='Collectible',platform='',retailer='Mattel Shop',retailer_id='mattel',id_type='Model',identifier=code)
        nm=re.sub(r'\s+',' ',e['name']).strip()
        if 'razer.com' in url: nm={'razer-goliathus-mobile':'Razer Goliathus Mobile Gaming Mouse Mat','espeon-umbreon-razer-gigantus-v2':'Razer Gigantus V2 Medium Gaming Mouse Mat - Espeon & Umbreon Edition','wuthering-waves-razer-gigantus-v2':'Razer Gigantus V2 XXL Gaming Mouse Mat - Wuthering Waves Edition'}.get(slug) or ' '.join(w.capitalize() for w in slug.split('-'))+' Gaming Mouse Mat'
        rec(key,url,e,'primary'); rows.append(dict(key=key,name=nm,url=url,ev=e,old_excl='',**meta)); continue
    if 'nintendo.com' not in url: continue
    n=NIN.get(url); e=gen_eval(j,url); key='g-nintendo-'+re.sub(r'[^a-z0-9]+','-',((n or {}).get('upc') or (n or {}).get('sku') or url.rstrip('/').split('-')[-1]).lower()).strip('-')
    rec(key,url,e,'primary')
    pt=(n or {}).get('product_type','')
    ty='Merch' if 'MERCHANDISE' in pt else 'Game' if 'GAMES' in pt else 'Accessory'
    rows.append(dict(key=key,brand='Nintendo',name=re.sub(r'\s+',' ',(n or {}).get('name') or e['name']).strip(),type=ty,platform=(n or {}).get('platform',''),retailer='Nintendo Store',retailer_id='nintendo',id_type='UPC' if (n or {}).get('upc') else 'SKU',identifier=(n or {}).get('upc') or (n or {}).get('sku') or '',url=url,ev=e,old_excl=''))
for r in rows:
    e=r['ev']; reasons=[]
    if r['retailer_id']=='logitech' and r['url'] in LOGI: r['name']=LOGI[r['url']]
    r['name']=re.sub(r'\s+',' ',r['name']).strip(); r['platform']=plat_fix(r['name'],r['platform'],r['url'])
    if e is None: reasons.append('not rechecked')
    elif not e['ok']: reasons+=e['reasons']
    if BAN.search(r['name']): reasons.append('banned type')
    if BANQ.search(r['name']): reasons.append('quality: part, cable, adapter, baby item or clothing')
    if re.search(r'joy-con\W*2? \((l|r)\) ',r['name'],re.I): reasons.append('quality: single replacement Joy-Con half')
    if HOME.search(r['name']): reasons.append('quality: baby, kitchen, toiletry or personal item, not a gaming prize')
    if not r['identifier']: reasons.append('no UPC/SKU/model on page')
    for k in ('not in stock','second source only','duplicate'):
        pass
    if r['retailer_id'] in ('playstation','xbox'): reasons.append('store terms bar resellers from buying (PlayStation Direct / Microsoft Store)')
    if r['old_excl'] and re.search(r'second source only|listed under GameStop',r['old_excl']): reasons.append('second-source page (attached to its primary)')
    r['reasons']=reasons
# merge duplicates: same UPC or same normalized title+platform; primary prefers maker store over GameStop
pref={'nintendo':0,'logitech':0,'xbox':0,'funko':0,'playstation':1,'gamestop':2}
groups=collections.defaultdict(list)
idx={}
def find(k):
    while idx.get(k,k)!=k: k=idx[k]
    return k
def union(a,b): idx[find(a)]=find(b)
by=collections.defaultdict(list)
for r in rows:
    if r['identifier']: by['u:'+r['identifier'].lstrip('0')].append(r['key'])
    if r['type'] in ('Game','Console','Controller','Accessory'): by['n:'+norm(r['name'])+'|'+r['platform']].append(r['key'])
for ks in by.values():
    for k in ks[1:]: union(k,ks[0])
K={r['key']:r for r in rows}
for r in rows: groups[find(r['key'])].append(r)
final=[]
for g in groups.values():
    g.sort(key=lambda r:(bool(r['reasons'] and not r['reasons']==['second-source page (attached to its primary)']),pref.get(r['retailer_id'],1),r['key']))
    p=g[0]; others=[x for x in g[1:]]
    p['reasons']=[x for x in p['reasons'] if not x.startswith('second-source page')]
    p['second']=None
    for x in others:
        if x['ev'] and x['ev']['ok'] and x['retailer_id']!=p['retailer_id']: p['second']=x; break
    for x in others: x['reasons']=['duplicate of '+p['key']+' (merged as second source)' if p['second'] is x else 'duplicate of '+p['key']]
    final+=g
SEC={g[0]['second']['key']:g[0]['key'] for g in groups.values() if g[0].get('second')}
for x in recheck:
    if x['key'] in SEC: x['role']='second source of '+SEC[x['key']]
# trivial variants (Funko finishes; Joy-Con colorways) inside a retailer
seen={}
for r in sorted(final,key=lambda r:r['key']):
    if r['reasons']: continue
    b=TRIV.sub('',r['name']).lower()
    b=re.sub(r'joy-con\W*2? \(l\)/\(r\).*','joy-con pair',b)
    k=(r['retailer_id'],b,r['platform'])
    if k in seen: r['reasons'].append('trivial variant of '+seen[k])
    else: seen[k]=r['key']
out=[]
for r in sorted(final,key=lambda r:r['key']):
    e=r['ev'] or {}; v=e.get('regular'); cur=e.get('current'); s=r.get('second'); se=(s or {}).get('ev') or {}
    ty=r['type']
    if not r['reasons'] and (ty=='Console' or (v or 0)>100) and not s: r['reasons'].append('needs in-stock second source (over $100 or console)')
    if not r['reasons'] and v is None: r['reasons'].append('no regular price')
    d,dsrc=deliv(r['retailer_id'],v or 0,ty)
    dis=abs(se['regular']-v)/v*100 if s and v and se.get('regular') else None
    out.append({'key':r['key'],'in_catalog':'no' if r['reasons'] else 'yes','exclusion':'; '.join(r['reasons']),'brand':r['brand'],'name':r['name'],'type':ty,'platform':r['platform'],'retailer':r['retailer'],'retailer_id':r['retailer_id'],'id_type':r['id_type'],'identifier':r['identifier'],'url':r['url'],'condition':e.get('condition',''),'regular_price_usd':v if v is not None else '','current_price_usd':cur if cur is not None else '','stock':e.get('stock','NOT RECHECKED'),'shipping_to_winner_usd':d,'shipping_source':dsrc,'checked_utc':e.get('checked',''),'modeled_cost_usd':max(v,cur) if v and cur else (v or ''),'second_source':s['retailer'] if s else '','second_source_url':s['url'] if s else '','second_source_price_usd':se.get('regular','') if s else '','second_source_stock':se.get('stock','') if s else '','second_source_checked_utc':se.get('checked','') if s else '','disagreement_pct':round(dis,1) if dis is not None else '','flag_over_5pct':'yes' if dis and dis>5 else '','chase':'yes' if ty=='Console' and not r['reasons'] else 'no','pools':''})
for o in out:
    if o['in_catalog']!='yes': continue
    v=float(o['regular_price_usd']); p=[]
    if o['type']=='Console': p=['g10','g25','g75']
    else:
        if 5.99<=v<=80: p.append('g10')
        if 10<=v<=200: p.append('g25')
        if v>=30: p.append('g75')
    o['pools']='|'.join(p)
    o['seasonal']='yes' if re.search(r'ornament|winter collection|christmas|holiday|winter greeting',o['name'],re.I) else ''
    if not p: o['in_catalog']='no'; o['exclusion']='value below the $10 pack range ($5.99 minimum)'
for o in out: o.setdefault('seasonal','')
# Stores whose terms bar automated reading (gaming-research.md): never re-read; kept for a manual check or an approved feed.
MANUAL_ONLY={'nintendo','gamestop','logitech'}
CHARACTER=re.compile(r'amiibo|ornament|plush|\bpins?\b|badge|figure|figurine|statue|pok[eé]mon|espeon|umbreon',re.I)
for o in out:
    o['character']='yes' if o['retailer_id']=='funko' or CHARACTER.search(o['name']) or (o['type']=='Collectible' and o['retailer_id']!='razer') else ''
    if o['in_catalog']!='yes': continue
    if o['retailer_id'] in MANUAL_ONLY:
        o['in_catalog']='no'; o['exclusion']='needs_manual_or_feed_check: store terms bar automated reading (last read '+o['checked_utc']+')'
    elif o['character']:
        o['in_catalog']='no'; o['exclusion']='character item (kept out of the default packs)'
w=csv.DictWriter(open(REPO+'gaming-prices.csv','w',newline=''),fieldnames=list(out[0].keys()),lineterminator='\n'); w.writeheader(); w.writerows(out)
w=csv.DictWriter(open(REPO+'gaming-recheck.csv','w',newline=''),fieldnames=list(recheck[0].keys()),lineterminator='\n'); w.writeheader(); w.writerows(recheck)
inc=[o for o in out if o['in_catalog']=='yes']
print(len(out),'rows',len(inc),'in',len(recheck),'recheck rows')
print(collections.Counter(o['type'] for o in inc)); print(collections.Counter(o['retailer'] for o in inc))
print(collections.Counter(p for o in inc for p in o['pools'].split('|')))
print(collections.Counter(re.sub(r' of g-.*| \(.*|: .*','',x) for o in out for x in o['exclusion'].split('; ') if x).most_common(14))
