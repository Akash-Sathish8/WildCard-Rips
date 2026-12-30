"""Write docs/designs/gaming-models.csv: one spec row per catalog product, from gaming-prices.csv and dims.jsonl (product-page text only, no images)."""
import os, csv, json, re, html
REPO=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../docs/designs/'); R2=os.environ.get('RESEARCH_DIR','research-out').rstrip('/')+'/'
rows=[r for r in csv.DictReader(open(REPO+'gaming-prices.csv')) if r['in_catalog']=='yes']
D={}
for f in ('dims.jsonl',):
    for l in open(R2+f):
        j=json.loads(l)
        if 'error' not in j: D[j['url']]=j
HEX={'black':'#1A1A1A','white':'#F4F4F4','red':'#D62828','blue':'#1F5FBF','green':'#2E9E44','yellow':'#F4C430','pink':'#F29AC0','purple':'#7B4FBF','orange':'#F08A24','gray':'#8C8C8C','grey':'#8C8C8C','silver':'#C0C0C0','gold':'#C9A43B','brown':'#7A4E2D','beige':'#D9C7A3','cream':'#F3E9D2','teal':'#2A9D8F','navy':'#1D2D5A','lavender':'#B9A6E0','mint':'#9EDFC1','turquoise':'#30C5C0','clear':'#E8F1F5'}
def family(r):
    n=r['name'].lower(); t=r['type']
    if t=='Console': return 'console'
    if t=='Game': return 'game case'
    for k,f in [('mouse pad|mousepad','mouse pad'),('mouse','mouse'),('keyboard','keyboard'),('headset','headset'),('camera','camera'),('microsd','memory card'),('controller|control pad|joy-con|wheel|grip','controller'),
                ('bitty pop.*(2-pack|pack)','mini figure set'),('bitty pop','mini figure'),('mystery mini','blind box figure'),('blind box','blind box figure'),('keychain','keychain'),('pin\\b|badge','pin'),('ornament','ornament'),('plush|pouch','plush'),
                ('amiibo','amiibo figure'),('pop!.*(ride|deluxe|moment|town|cover)','vinyl figure diorama'),('pop!','vinyl figure'),('mug|tumbler|bottle|cup','drinkware'),('bag|tote|duffel|backpack','bag'),('blanket|pillow','soft goods'),('box|canister|tin|cube','storage box'),('towel','towel'),('reflector|light','lamp')]:
        if re.search(k,n): return f
    return {'Collectible':'figure','Merch':'merch','Accessory':'accessory','Controller':'controller'}.get(t,'other')
U={'"':25.4,'”':25.4,'in':25.4,'inch':25.4,'inches':25.4,'cm':10,'mm':1}
def dims(j):
    L=(j or {}).get('dims',[])
    t=' | '.join(L)
    m=re.search(r'Product Length \| ([\d.]+): Product Width \| ([\d.]+): Product Height(?: \| ([\d.]+))?',t)
    if m:
        v=[round(float(x)*25.4) for x in m.groups() if x]
        if len(v)>=2: return 'x'.join(map(str,v)),'product page specs (inches): '+m.group(0)
    return dims0(j)
def dims0(j):
    for l in j.get('dims',[]) if j else []:
        if re.search(r'weight|lbs?\b|oz\b|resolution|dpi|cable length|storage|battery',l,re.I) and not re.search(r'dimension|height|width|depth|size',l,re.I): continue
        m=re.search(r'(\d+(?:\.\d+)?)\s*(?:"|”|in\b|inch(?:es)?|cm\b|mm\b)?\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:"|”|in\b|inch(?:es)?|cm\b|mm\b)?(?:\s*[x×]\s*(\d+(?:\.\d+)?))?\s*(\"|”|in\b|inch(?:es)?|cm\b|mm\b)',l,re.I)
        if m:
            u=U[m.group(4).lower().rstrip('.')]; v=[round(float(x)*u) for x in m.groups()[:3] if x]; return 'x'.join(map(str,v)),l
        hs=re.findall(r'(height|width|depth|length|thickness|diameter)\s*:?\s*(\d+(?:\.\d+)?)\s*(mm|cm|in|inches|")',l,re.I)
        if hs: return '; '.join(f'{a.lower()} {round(float(b)*U[c.lower()])}' for a,b,c in hs),l
        m=re.search(r'(\d+(?:\.\d+)?)\s*(?:-| )?(?:"|”|in\b|inch(?:es)?)\s*(tall|high)?',l,re.I)
        if m and re.search(r'tall|stand|height|size|measures|figure|plush|"|inch',l,re.I): return f'height {round(float(m.group(1))*25.4)}',l
    m=re.search(r'(\d+(?:\.\d+)?)\s*(?:"|”|-inch| inch)',(j or {}).get('h1','')+' ')
    if m: return f'height {round(float(m.group(1))*25.4)}', 'product name: '+j['h1']
    return '',''
def describe(r,j):
    d=html.unescape(re.sub(r'<[^>]+>',' ',(j or {}).get('desc',''))); d=re.sub(r'\s+',' ',d).strip()
    s=re.split(r'(?<=[.!])\s',d); out=''
    for x in s:
        if len(out)+len(x)>260: break
        out+=(' ' if out else '')+x
    return out or d[:260]
out=[]
for r in rows:
    j=D.get(r['url']); dm,src=dims(j)
    cols=[c for c in (j or {}).get('colors',[]) if c in HEX][:4]
    out.append({'key':r['key'],'name':r['name'],'type':r['type'],'platform':r['platform'],'model_family':family(r),
        'dimensions_mm':dm,'dimensions_text':src,'dimensions_source_url':r['url'] if dm else '',
        'main_colors_hex':' '.join(HEX[c] for c in cols),'color_words':' '.join(cols),
        'description':describe(r,j),'spec_page_read_utc':(j or {}).get('checked','')})
# Published rows stay as they are (keys are stable once the modeler has them); only new catalog keys are added.
prev=list(csv.DictReader(open(REPO+'gaming-models.csv'))) if os.path.exists(REPO+'gaming-models.csv') else []
have={r['key'] for r in prev}
out=prev+[r for r in out if r['key'] not in have]
w=csv.DictWriter(open(REPO+'gaming-models.csv','w',newline=''),fieldnames=list(out[0].keys()),lineterminator='\n'); w.writeheader(); w.writerows(out)
print(len(out),'rows;',sum(1 for o in out if o['dimensions_mm']),'with dims;',sum(1 for o in out if o['description']),'with description')
