"""Real Stripe test-mode checks against a running API (see TODO-payments.md, "Run it locally").

    python3 -I tools/payments/stripe_e2e.py [api-base-url]   # default http://localhost:4001

Needs: the API with PAYMENTS_PROVIDER=stripe, `stripe listen --forward-to <api>/webhooks/stripe`,
the seeded demo user (demo@rip.local / wildcard-demo), console email (dev codes exposed), and
STRIPE_SECRET_KEY (sk_test_...) in the repo's .env. Never prints keys.
Covers: card succeeds; decline then retry on the same idempotency key; cancel; $5 rejected.
"""
import json, os, re, sys, time, uuid, urllib.request, urllib.parse, pathlib
API = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4001'
ENV = pathlib.Path(__file__).resolve().parents[2] / '.env'
SK = re.search(r'^STRIPE_SECRET_KEY=(.*)$', ENV.read_text(), re.M).group(1)
assert SK.startswith('sk_test_'), 'refusing to run against a non-test key'
REGION = {'X-Dev-Region': 'US-NC'}

def call(method, path, body=None, headers=None):
    data = json.dumps(body).encode() if body is not None else None
    h = {'content-type': 'application/json', **REGION, **(headers or {})}
    req = urllib.request.Request(API + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'{}')

def stripe(path, form=None):
    data = urllib.parse.urlencode(form or {}).encode() if form is not None else None
    req = urllib.request.Request('https://api.stripe.com/v1' + path, data=data, method='POST' if form is not None else 'GET',
                                 headers={'authorization': f'Bearer {SK}'})
    try:
        with urllib.request.urlopen(req) as r: return json.loads(r.read())
    except urllib.error.HTTPError as e: return json.loads(e.read())

def wait_status(token, dep_id, want, tries=20):
    for _ in range(tries):
        s, j = call('GET', f'/wallet/deposits/{dep_id}', headers={'authorization': f'Bearer {token}'})
        if j.get('deposit', {}).get('status') == want: return j
        time.sleep(1)
    return j

s, j = call('POST', '/auth/email/start', {'email': 'demo@rip.local', 'password': 'wildcard-demo'})
s, j = call('POST', '/auth/email/verify', {'email': 'demo@rip.local', 'code': j['devCode']})
token = j['token']; auth = {'authorization': f'Bearer {token}'}
bal0 = call('GET', '/wallet', headers=auth)[1]['balanceCents']
print('start balance', bal0)

# 1) Card succeeds
key = f'dep-e2e-{uuid.uuid4()}'
s, d = call('POST', '/wallet/deposit', {'amountCents': '2500'}, {**auth, 'idempotency-key': key})
pi = d['clientSecret'].split('_secret_')[0]
print('1 deposit', s, d['deposit']['status'], 'secret?', bool(d['clientSecret']), 'pk test?', d['publishableKey'].startswith('pk_test_'))
c = stripe(f'/payment_intents/{pi}/confirm', {'payment_method': 'pm_card_visa', 'return_url': 'https://example.com'})
print('  stripe confirm ->', c.get('status'), c.get('error', {}).get('message', ''))
j = wait_status(token, d['deposit']['id'], 'succeeded')
print('  after webhook ->', j['deposit']['status'], 'balance', j['balanceCents'])

# 2) Declined, then retry same key succeeds
key = f'dep-e2e-{uuid.uuid4()}'
s, d = call('POST', '/wallet/deposit', {'amountCents': '1000'}, {**auth, 'idempotency-key': key})
pi = d['clientSecret'].split('_secret_')[0]
c = stripe(f'/payment_intents/{pi}/confirm', {'payment_method': 'pm_card_chargeDeclined', 'return_url': 'https://example.com'})
print('2 declined confirm ->', c.get('error', {}).get('decline_code') or c.get('status'))
time.sleep(3)
s, j = call('GET', f"/wallet/deposits/{d['deposit']['id']}", headers=auth)
print('  after decline ->', j['deposit']['status'])
s, again = call('POST', '/wallet/deposit', {'amountCents': '1000'}, {**auth, 'idempotency-key': key})
print('  retry same key -> same deposit?', again['deposit']['id'] == d['deposit']['id'], 'same secret?', again['clientSecret'] == d['clientSecret'])
c = stripe(f'/payment_intents/{pi}/confirm', {'payment_method': 'pm_card_visa', 'return_url': 'https://example.com'})
j = wait_status(token, d['deposit']['id'], 'succeeded')
print('  retry paid ->', j['deposit']['status'], 'balance', j['balanceCents'])

# 3) Canceled
key = f'dep-e2e-{uuid.uuid4()}'
s, d = call('POST', '/wallet/deposit', {'amountCents': '1000'}, {**auth, 'idempotency-key': key})
pi = d['clientSecret'].split('_secret_')[0]
stripe(f'/payment_intents/{pi}/cancel', {})
j = wait_status(token, d['deposit']['id'], 'failed')
print('3 canceled ->', j['deposit']['status'], 'balance', j['balanceCents'])

# 4) Under minimum
s, j = call('POST', '/wallet/deposit', {'amountCents': '500'}, {**auth, 'idempotency-key': f'dep-e2e-{uuid.uuid4()}'})
print('4 $5 deposit ->', s, j.get('error', {}).get('message'))
