"""Generates the editable Draw.io diagrams for the report.

Run:  python gen_diagrams.py
Each diagram is a list of nodes and edges kept in step with the implemented system.
"""
from pathlib import Path
from xml.sax.saxutils import escape

OUT = Path(__file__).parent

# Palette follows docs/design/DESIGN_SYSTEM.md (crisp print-friendly architectural palette)
S = {
    'client':  'rounded=1;arcSize=18;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#111111;fontColor=#111111;',
    'core':    'rounded=1;arcSize=18;whiteSpace=wrap;html=1;fillColor=#111111;strokeColor=#111111;fontColor=#FFFFFF;',
    'pine':    'rounded=1;arcSize=18;whiteSpace=wrap;html=1;fillColor=#0A5C48;strokeColor=#074234;fontColor=#FFFFFF;',
    'ai':      'rounded=1;arcSize=18;whiteSpace=wrap;html=1;fillColor=#FF9500;strokeColor=#B86E00;fontColor=#111111;',
    'worker':  'rounded=1;arcSize=18;whiteSpace=wrap;html=1;fillColor=#FFE7C2;strokeColor=#B86E00;fontColor=#111111;',
    'infra':   'rounded=1;arcSize=18;whiteSpace=wrap;html=1;fillColor=#F2F3F5;strokeColor=#8A8F98;fontColor=#111111;',
    'db':      'shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;size=10;fillColor=#F2F3F5;strokeColor=#8A8F98;fontColor=#111111;',
    'topic':   'shape=process;whiteSpace=wrap;html=1;size=0.08;fillColor=#FFFFFF;strokeColor=#111111;fontColor=#111111;',
    'group':   'rounded=1;arcSize=6;whiteSpace=wrap;html=1;fillColor=none;dashed=1;strokeColor=#8A8F98;verticalAlign=top;align=left;spacingLeft=10;spacingTop=4;fontStyle=1;fontColor=#4B4F57;',
    'note':    'shape=note;whiteSpace=wrap;html=1;size=12;fillColor=#FFFFFF;strokeColor=#BFBFBF;fontColor=#4B4F57;align=left;spacingLeft=6;',
    'entity':  'swimlane;fontStyle=1;childLayout=stackLayout;horizontal=1;startSize=26;fillColor=#111111;fontColor=#FFFFFF;strokeColor=#111111;rounded=1;arcSize=8;html=1;',
    'field':   'text;strokeColor=none;fillColor=#FFFFFF;align=left;verticalAlign=middle;spacingLeft=6;html=1;fontColor=#111111;fontSize=11;',
    'lifeline':'rounded=1;whiteSpace=wrap;html=1;fillColor=#111111;fontColor=#FFFFFF;strokeColor=#111111;fontSize=11;',
    'line':    'endArrow=none;dashed=1;html=1;strokeColor=#8A8F98;',
}
E = {
    'solid': 'edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeColor=#111111;fontSize=10;labelBackgroundColor=#FFFFFF;',
    'event': 'edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeColor=#B86E00;dashed=1;fontSize=10;fontColor=#B86E00;labelBackgroundColor=#FFFFFF;',
    'msg':   'html=1;endArrow=block;endFill=1;strokeColor=#111111;fontSize=10;labelBackgroundColor=#FFFFFF;align=center;verticalAlign=bottom;',
    'ret':   'html=1;endArrow=open;dashed=1;strokeColor=#4B4F57;fontSize=10;labelBackgroundColor=#FFFFFF;verticalAlign=bottom;',
    'evmsg': 'html=1;endArrow=block;endFill=1;dashed=1;strokeColor=#B86E00;fontColor=#B86E00;fontSize=10;labelBackgroundColor=#FFFFFF;verticalAlign=bottom;',
}


class Diagram:
    def __init__(self, name):
        self.name, self.cells, self.n = name, [], 0

    def _id(self):
        self.n += 1
        return f'c{self.n}'

    def node(self, label, x, y, w=160, h=56, style='client', parent='1', nid=None):
        nid = nid or self._id()
        self.cells.append(
            f'<mxCell id="{nid}" value="{escape(label, {chr(34): "&quot;"})}" style="{S.get(style, style)}" vertex="1" parent="{parent}">'
            f'<mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry"/></mxCell>')
        return nid

    def edge(self, src, tgt, label='', style='solid'):
        self.cells.append(
            f'<mxCell id="{self._id()}" value="{escape(label, {chr(34): "&quot;"})}" style="{E.get(style, style)}" edge="1" parent="1" source="{src}" target="{tgt}">'
            f'<mxGeometry relative="1" as="geometry"/></mxCell>')

    def line(self, x1, y1, x2, y2, label='', style='msg'):
        self.cells.append(
            f'<mxCell id="{self._id()}" value="{escape(label, {chr(34): "&quot;"})}" style="{E.get(style, S.get(style, style))}" edge="1" parent="1">'
            f'<mxGeometry relative="1" as="geometry"><mxPoint x="{x1}" y="{y1}" as="sourcePoint"/>'
            f'<mxPoint x="{x2}" y="{y2}" as="targetPoint"/></mxGeometry></mxCell>')

    def entity(self, title, fields, x, y, w=220):
        h = 30 + 20 * len(fields)
        eid = self.node(f'<b>{title}</b>', x, y, w, h, 'entity')
        for i, f in enumerate(fields):
            self.node(f, 0, 26 + 20 * i, w, 20, 'field', parent=eid)
        return eid

    def save(self):
        xml = ('<mxfile host="Awaaz gen_diagrams.py"><diagram name="' + self.name + '" id="' + self.name + '">'
               '<mxGraphModel grid="1" gridSize="10" page="0" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>'
               + ''.join(self.cells) + '</root></mxGraphModel></diagram></mxfile>')
        (OUT / f'{self.name}.drawio').write_text(xml, encoding='utf-8')
        print('wrote', self.name)


# 1. Component architecture ----------------------------------------------------
def component():
    g = Diagram('component_architecture')
    g.node('Clients (Next.js 16)', 20, 20, 230, 330, 'group')
    owner = g.node('<b>Owner web app</b><br>RTL native script · voice-first<br>live status · desktop &amp; phone', 40, 60, 190, 74)
    cust = g.node('<b>Customer portal</b><br>Next.js · invoices, payments<br>reminders &amp; live alerts', 40, 180, 190, 70)
    g.node('Node.js 22 modular monolith (Express 5, TypeScript)', 300, 20, 460, 490, 'group')
    api = g.node('<b>REST API</b> /api/v1 — auth · tenancy · Ajv/zod · 16 modules · reports', 320, 60, 420, 64, 'core')
    sock = g.node('<b>Socket.IO 4.8</b> — tenant:&lt;tid&gt; (owner) &amp; customer:&lt;phone&gt; rooms', 320, 150, 420, 52, 'pine')
    wg = g.node('Kafka consumer groups (in-process via registerConsumers)', 320, 230, 420, 260, 'group')
    g.node('awaaz-executor<br><font style="font-size:10px">Mongo transactions</font>', 340, 270, 180, 44, 'worker')
    g.node('awaaz-notifier<br><font style="font-size:10px">simulated notifications</font>', 340, 326, 180, 44, 'worker')
    g.node('awaaz-audit<br><font style="font-size:10px">all 5 topics → auditLogs</font>', 340, 382, 180, 44, 'worker')
    g.node('awaaz-cache<br><font style="font-size:10px">Redis key invalidation</font>', 540, 270, 180, 44, 'worker')
    g.node('awaaz-realtime<br><font style="font-size:10px">business.updated push</font>', 540, 326, 180, 44, 'worker')
    pw = g.node('awaaz-pipeline<br><font style="font-size:10px">AI orchestration + resolve</font>', 540, 430, 180, 44, 'worker')
    mongo = g.node('<b>MongoDB 8.0 (rs0)</b><br>shared DB · tenantPlugin<br>18 collections · transactions', 880, 20, 230, 84, 'db')
    redis = g.node('<b>Redis 7.4</b><br>dashboard tile cache<br>OTP &amp; API rate limits', 880, 134, 230, 82, 'db')
    kafka = g.node('<b>Apache Kafka 3.9.1</b> (KRaft)<br>5 topics incl. awaaz.dlq<br>key = tenantId (3 partitions)', 880, 248, 230, 84, 'infra')
    ai = g.node('<b>AI service</b> (Python FastAPI)<br>STT → translate → interpret<br>engines: real | groq | mock', 880, 386, 230, 102, 'ai')
    X = lambda ex, ey, nx, ny: f'exitX={ex};exitY={ey};entryX={nx};entryY={ny};'
    g.edge(owner, api, 'HTTPS JSON / audio', E['solid'] + X(1, 0.3, 0, 0.35))
    g.edge(owner, sock, 'WebSocket', E['solid'] + X(1, 0.8, 0, 0.35))
    g.edge(cust, api, 'HTTPS JSON', E['solid'] + X(1, 0.25, 0, 0.8))
    g.edge(cust, sock, 'WebSocket', E['solid'] + X(1, 0.75, 0, 0.75))
    g.edge(api, mongo, 'Mongoose + tenantPlugin', E['solid'] + X(1, 0.2, 0, 0.5))
    g.edge(api, redis, 'cache-aside (X-Cache)', E['solid'] + X(1, 0.6, 0, 0.5))
    g.edge(api, kafka, 'produce', E['solid'] + X(1, 0.9, 0, 0.25))
    g.edge(kafka, wg, 'consume (6 consumer groups)', E['event'] + X(0, 0.75, 1, 0.3))
    g.edge(pw, ai, 'HTTP /pipeline &amp; /transcribe', E['solid'] + X(1, 0.5, 0, 0.6))
    g.save()


# 2. Frontend / backend structure ----------------------------------------------
def frontend_backend():
    g = Diagram('frontend_backend')
    g.node('web (Next.js 16 App Router · React 19)', 20, 20, 380, 440, 'group')
    y = 60
    for t in ['<b>Owner routes</b> /owner: home (mic, status, history, tiles), invoices, customers, stock, reports, activity',
              '<b>Customer routes</b> /portal: cross-shop invoices, payments, reminders, live notification toast',
              '<b>Auth routes</b> /, /login/[role], /onboarding (native script language, spoken shop name)',
              '<b>Design system</b> Card · Button · Pill · BigNumber · StatusBadge · MicButton · CommandCard · Skeleton',
              '<b>Data layer</b> TanStack Query v5 + typed REST client + Socket.IO client',
              '<b>i18n &amp; RTL</b> ur · pa (Shahmukhi) · ps · bal · sd · skr labels, Noto Nastaliq/Naskh']:
        g.node(t, 40, y, 340, 56, 'client'); y += 64
    g.node('api (Node 22 · Express 5 Modular Monolith)', 450, 20, 580, 440, 'group')
    g.node('<b>platform</b><br>config · pino logger (requestId, maskPhone) · errors · security · kafka · redis · socket · health', 470, 60, 540, 60, 'infra')
    g.node('<b>auth</b><br>OTP (HMAC) · JWT<br>refresh rotation · RBAC', 470, 135, 165, 62, 'core')
    g.node('<b>tenancy</b><br>AsyncLocalStorage<br>Mongoose tenantPlugin', 655, 135, 170, 62, 'pine')
    g.node('<b>voice &amp; catalogue</b><br>27 actions · JSON Schema<br>resolve · atomic execute', 845, 135, 165, 62, 'core')
    mods = ['businesses', 'users', 'customers', 'suppliers', 'products',
            'inventory', 'invoices', 'payments', 'purchases', 'expenses',
            'reminders', 'reports', 'notifications', 'audit', 'portal']
    for i, m in enumerate(mods):
        g.node(m, 470 + (i % 5) * 109, 218 + (i // 5) * 52, 100, 40, 'client')
    g.node('Each module owns: *.model.ts · *.service.ts · *.routes.ts · zod schema · shared/intent.schema.json', 470, 390, 540, 44, 'note')
    g.save()


# 3. Voice pipeline (stages) ---------------------------------------------------
def voice_pipeline():
    g = Diagram('voice_pipeline')
    a = g.node('<b>Audio</b><br>webm/ogg/wav ≤ 2 MB<br>duration 0.4–30 s', 20, 60, 155, 64, 'client')
    s1 = g.node('<b>a. Speech-to-text</b><br>MMS-1b-all / Whisper<br>+ CTC/logprob confidence', 210, 60, 170, 64, 'ai')
    s2 = g.node('<b>b. Translate</b><br>NLLB-200 / Marian /<br>Groq gpt-oss-20b → EN', 415, 60, 165, 64, 'ai')
    s3 = g.node('<b>c. Interpret</b><br>Qwen2.5-1.5B / gpt-oss-120b<br>EN → actions[] (1–5)', 615, 60, 185, 64, 'ai')
    s4 = g.node('<b>d. Validate</b><br>27-action catalogue<br>strict schema + zod (Node)', 835, 60, 175, 64, 'core')
    r = g.node('<b>Resolve</b><br>names → DB records<br>missing / ambiguous check', 1045, 60, 170, 64, 'pine')
    pend = g.node('<b>PendingAction</b><br>5-min TTL · atomic confirm<br>Confirm / Cancel', 1250, 60, 175, 64, 'core')
    for x, y in [(a, s1), (s1, s2), (s2, s3), (s3, s4), (s4, r), (r, pend)]:
        g.edge(x, y)
    low = g.node('low confidence → "please repeat"', 210, 175, 170, 44, 'note')
    uns = g.node('unknown / unsupported →<br>"I cannot do this yet" + logged', 835, 175, 180, 54, 'note')
    clar = g.node('missing field → ask<br>2+ matches → choose or add (phone)', 1045, 175, 180, 54, 'note')
    q = g.node('read-only question → answered<br>directly from MongoDB (no confirm)', 1250, 175, 175, 54, 'note')
    g.edge(s1, low, '', 'event'); g.edge(s4, uns, '', 'event'); g.edge(r, clar, '', 'event'); g.edge(pend, q, '', 'event')
    g.node('Mock mode (AI_ENGINE=mock): text injected via POST /voice/commands/text; phrasebook + rule parser — zero GPU or internet', 210, 275, 830, 38, 'note')
    g.save()


# 4. Voice command sequence ----------------------------------------------------
def voice_sequence():
    g = Diagram('voice_sequence')
    parts = ['Owner (browser)', 'API', 'Kafka', 'awaaz-pipeline', 'AI service', 'MongoDB', 'awaaz-executor', 'awaaz-notifier', 'Customer (browser)']
    xs = [65 + i * 150 for i in range(len(parts))]
    top, bottom = 20, 900
    for name, x in zip(parts, xs):
        g.node(name, x - 65, top, 130, 40, 'lifeline')
        g.line(x, top + 40, x, bottom, '', 'line')
    X = dict(zip(parts, xs))
    steps = [
        ('Owner (browser)', 'API', 'POST /voice/commands (audio, JWT)', 'msg'),
        ('API', 'MongoDB', 'voiceCommands{received}', 'msg'),
        ('API', 'Kafka', 'voice.command.received (key=tenantId)', 'evmsg'),
        ('API', 'Owner (browser)', '202 Accepted · socket: command.status', 'ret'),
        ('Kafka', 'awaaz-pipeline', 'consume (group awaaz-pipeline)', 'evmsg'),
        ('awaaz-pipeline', 'AI service', 'POST /v1/pipeline (in-memory decode)', 'msg'),
        ('AI service', 'awaaz-pipeline', 'transcript, English, actions[]', 'ret'),
        ('awaaz-pipeline', 'MongoDB', 'validate + resolve; pendingActions; delete audio', 'msg'),
        ('awaaz-pipeline', 'Kafka', 'command.interpreted', 'evmsg'),
        ('awaaz-pipeline', 'Owner (browser)', 'socket: awaiting_confirmation', 'ret'),
        ('Owner (browser)', 'API', 'POST /voice/pending/:id/confirm', 'msg'),
        ('API', 'Kafka', 'command.confirmed', 'evmsg'),
        ('Kafka', 'awaaz-executor', 'consume (group awaaz-executor)', 'evmsg'),
        ('awaaz-executor', 'MongoDB', 'atomic confirm + execute in transaction', 'msg'),
        ('awaaz-executor', 'Kafka', 'domain.events: invoice.created', 'evmsg'),
        ('awaaz-executor', 'Owner (browser)', 'socket: executed + business.updated', 'ret'),
        ('Kafka', 'awaaz-notifier', 'consume (group awaaz-notify)', 'evmsg'),
        ('awaaz-notifier', 'Customer (browser)', 'socket: notification (customer:&lt;phone&gt;)', 'ret'),
    ]
    y = 90
    for a, b, label, st in steps:
        g.line(X[a], y, X[b], y, label, st)
        y += 44
    g.save()


# 5. Kafka event flow ----------------------------------------------------------
def kafka_flow():
    g = Diagram('kafka_event_flow')
    X = lambda ex, ey, nx, ny: f'exitX={ex};exitY={ey};entryX={nx};entryY={ny};'
    api = g.node('<b>API</b><br>(Express 5)', 20, 175, 120, 100, 'core')
    tg = g.node('Topics (3 partitions · key = tenantId)', 195, 10, 275, 415, 'group')
    t1 = g.node('voice.command.received', 225, 50, 215, 44, 'topic')
    t2 = g.node('command.interpreted', 225, 126, 215, 44, 'topic')
    t3 = g.node('command.confirmed', 225, 202, 215, 44, 'topic')
    t4 = g.node('domain.events<br><font style="font-size:10px">invoice.created · payment.recorded ·<br>payment.sent · stock.changed · reminder.sent</font>', 225, 282, 215, 76, 'topic')
    wg = g.node('6 Consumer groups (consume() wrapper)', 545, 10, 255, 415, 'group')
    pw = g.node('pipeline handler<br><i>awaaz-pipeline</i>', 570, 44, 205, 52, 'worker')
    ex = g.node('executor handler<br><i>awaaz-executor</i>', 570, 196, 205, 52, 'worker')
    nw = g.node('notification handler<br><i>awaaz-notifier</i>', 570, 268, 205, 44, 'worker')
    cw = g.node('cache invalidator<br><i>awaaz-cache</i>', 570, 320, 205, 44, 'worker')
    rw = g.node('realtime push<br><i>awaaz-realtime</i>', 570, 372, 205, 44, 'worker')
    aw = g.node('audit handler <i>awaaz-audit</i><br>consumes all 5 topics → auditLogs', 220, 462, 225, 56, 'worker')
    dlq = g.node('awaaz.dlq', 880, 185, 185, 46, 'topic')
    g.edge(api, t1, 'produce', E['solid'] + X(1, 0.15, 0, 0.5))
    g.edge(api, t3, 'produce', E['solid'] + X(1, 0.6, 0, 0.5))
    g.edge(api, t4, 'REST changes', E['solid'] + X(1, 0.9, 0, 0.5))
    g.edge(t1, pw, 'consume', E['event'] + X(1, 0.5, 0, 0.5))
    g.edge(pw, t2, 'produce', E['solid'] + X(0.5, 1, 1, 0.5))
    g.edge(t3, ex, 'consume', E['event'] + X(1, 0.5, 0, 0.5))
    g.edge(ex, t4, 'produce', E['solid'] + X(0, 0.85, 1, 0.15))
    g.edge(t4, nw, '', E['event'] + X(1, 0.45, 0, 0.5))
    g.edge(t4, cw, '', E['event'] + X(1, 0.72, 0, 0.5))
    g.edge(t4, rw, '', E['event'] + X(1, 0.95, 0, 0.5))
    g.edge(tg, aw, 'all topics', E['event'] + X(0.5, 1, 0.5, 0))
    g.edge(wg, dlq, 'failed after 3 retries', E['event'] + X(1, 0.45, 0, 0.5))
    g.node('<b>Envelope</b> {eventId, type, tenantId, userId, requestId,<br>occurredAt, version, payload}<br>'
           '<b>Key</b> = tenantId (per-business partition order)<br>'
           '<b>Idempotency</b> processedEvents unique(consumerGroup, eventId)', 835, 278, 270, 118, 'note')
    g.save()


# 6. Data model ----------------------------------------------------------------
def data_model():
    g = Diagram('data_model')
    ents = {
        'businesses': (['_id (= tenantId)', 'name, nameTranscript', 'language, onboarded', 'ownerUserId', 'invoiceSeq, receiptSeq'], 20, 20),
        'users': (['_id', 'phone, role (unique pair)', 'tenantId (owners)', 'displayLanguage, lastLoginAt'], 20, 180),
        'otpRecords': (['phone, role', 'codeHash (HMAC)', 'attempts', 'expiresAt (TTL 5m)'], 20, 325),
        'refreshTokens': (['userId', 'tokenHash (SHA-256)', 'expiresAt (TTL)', 'revokedAt'], 20, 465),
        'customers': (['tenantId', 'name, nameNormalized', 'phone (unique/tenant)', 'notes'], 300, 20),
        'products': (['tenantId', 'name, nameNormalized', 'unit, price', 'stockQty, lowStockThreshold'], 300, 175),
        'inventoryTransactions': (['tenantId', 'productId, productName', 'type add|reduce|adjust|sale|purchase', 'qtyChange, qtyAfter, refId'], 300, 345),
        'invoices': (['tenantId', 'invoiceNumber (unique/tenant)', 'customerId, customerPhone', 'items[]{productId,name,qty,unitPrice}', 'subtotal, discount, total', 'paid, balance', 'status unpaid|partly_paid|paid', 'date, voiceCommandId'], 580, 20),
        'payments': (['tenantId', 'customerId, customerPhone', 'direction received|sent', 'receiptNumber? (unique/tenant)', 'amount, method, allocations[]', 'receivedAt'], 580, 255),
        'reminders': (['tenantId', 'customerId, customerPhone', 'amountDue, message', 'sentAt'], 580, 445),
        'suppliers': (['tenantId', 'name, nameNormalized', 'phone'], 860, 20),
        'purchases': (['tenantId', 'supplierId', 'items[]', 'total, date'], 860, 150),
        'expenses': (['tenantId', 'category, amount', 'note, date'], 1140, 435),
        'voiceCommands': (['tenantId', 'status, language, input', 'transcript, english', 'sttConfidence, audioDeletedAt', 'intentRaw, intentActions'], 860, 290),
        'pendingActions': (['tenantId', 'commandId (unique/tenant)', 'actions (validated JSON)', 'status, expiresAt (TTL)'], 860, 470),
        'notifications': (['tenantId', 'eventId (unique/tenant)', 'customerPhone, type', 'amount, invoiceNumber, readAt'], 1140, 20),
        'auditLogs': (['tenantId', 'eventId (unique/tenant)', 'topic, type, requestId', 'occurredAt, data'], 1140, 175),
        'processedEvents': (['consumerGroup', 'eventId (unique pair)', 'processedAt (TTL 7d)'], 1140, 320),
    }
    ids = {k: g.entity(k, f, x, y, w=230) for k, (f, x, y) in ents.items()}
    for a, b in [('businesses', 'users'), ('businesses', 'customers'), ('customers', 'invoices'), ('invoices', 'payments'),
                 ('products', 'inventoryTransactions'), ('suppliers', 'purchases'), ('voiceCommands', 'pendingActions')]:
        g.edge(ids[a], ids[b], '1 : n', 'solid')
    g.edge(ids['customers'], ids['reminders'], '1 : n', E['solid'] + 'exitX=0.85;exitY=1;entryX=0;entryY=0.5;')
    g.save()


# 7. Multi-tenant auth ---------------------------------------------------------
def multitenant():
    g = Diagram('multitenant_auth')
    steps = [
        ('<b>1. OTP login</b><br>phone → 6-digit code (HMAC,<br>5 min, 5 tries, rate-limited)', 'client'),
        ('<b>2. Token issued</b><br>JWT access {sub, role, tid/phone}<br>15 min + rotating refresh', 'core'),
        ('<b>3. authenticate</b><br>verify HS256 signature,<br>iss, aud, exp', 'core'),
        ('<b>4. tenantContext</b><br>AsyncLocalStorage ← token.tid only<br>(client tenantId ignored)', 'pine'),
        ('<b>5. Mongoose tenantPlugin</b><br>adds {tenantId} to every query/save<br>no context → throw (fail closed)', 'core'),
        ('<b>6. MongoDB 8.0</b><br>compound indexes {tenantId, …}<br>unique per tenant', 'db'),
    ]
    prev = None
    for i, (t, st) in enumerate(steps):
        n = g.node(t, 20 + i * 200, 55, 180, 92, st)
        if prev:
            g.edge(prev, n)
        prev = n
    g.node('<b>Kafka</b>: key = tenantId; consume() runs runWithTenant(msg.tenantId)', 220, 195, 385, 46, 'note')
    g.node('<b>Socket.IO</b>: server joins tenant:&lt;tid&gt; / customer:&lt;phone&gt; from token; no client join', 625, 195, 405, 46, 'note')
    g.node('<b>Customer portal</b>: explicit { scope: "customer" } helper reads only records where customerPhone == verified token phone', 220, 260, 810, 42, 'note')
    g.save()


# 8. Deployment ----------------------------------------------------------------
def deployment():
    g = Diagram('deployment')
    X = lambda ex, ey, nx, ny: f'exitX={ex};exitY={ey};entryX={nx};entryY={ny};'
    br = g.node('Browser<br>(owner / customer)', 20, 130, 140, 62, 'client')
    g.node('Windows 11 host · Docker Desktop (WSL 2 engine, virtual disks on D:)', 195, 20, 955, 480, 'group')
    g.node('docker compose project "awaaz" · bridge network (ports bound to 127.0.0.1)', 215, 58, 915, 420, 'group')
    web = g.node('<b>web</b><br>Next.js 16 :3000', 240, 125, 155, 62, 'client')
    api = g.node('<b>api</b><br>Node 22 :4000<br><font style="font-size:10px">REST · Socket.IO · 6 Kafka groups</font>', 450, 120, 225, 72, 'core')
    ai = g.node('<b>ai</b><br>FastAPI :8000<br><font style="font-size:10px">mock | real | groq</font>', 925, 125, 175, 64, 'ai')
    mg = g.node('<b>mongo</b> 8.0<br>rs0 (:27018)<br>volume mongo-data', 250, 320, 175, 74, 'db')
    rd = g.node('<b>redis</b> 7.4<br>128 MB LRU (:6379)', 460, 320, 160, 74, 'db')
    kf = g.node('<b>kafka</b> 3.9.1 KRaft<br>(:29092) · volume kafka-data', 660, 320, 205, 74, 'infra')
    ext = g.node('Optional Host AI (:8100)<br>or Groq Free Tier API', 925, 320, 175, 74, 'note')
    g.edge(br, web, 'localhost:3000', E['solid'] + X(1, 0.5, 0, 0.5))
    g.edge(web, api, 'REST / WS', E['solid'] + X(1, 0.5, 0, 0.5))
    g.edge(api, ai, 'HTTP /v1/*', E['solid'] + X(1, 0.5, 0, 0.5))
    g.edge(api, mg, 'Mongoose', E['solid'] + X(0.2, 1, 0.5, 0))
    g.edge(api, rd, 'ioredis', E['solid'] + X(0.5, 1, 0.5, 0))
    g.edge(api, kf, 'produce &amp; consume', E['event'] + X(0.85, 1, 0.45, 0))
    g.edge(ai, ext, 'if AI_ENGINE=groq', E['event'] + X(0.5, 1, 0.5, 0))
    g.node('Healthchecks on mongo/redis/kafka/api/ai · .env secrets excluded from Git · .cache/huggingface mounted read-only in real mode', 240, 422, 790, 38, 'note')
    g.save()


# 9. Lifecycle states (Voice Command & Invoice) --------------------------------
def lifecycle():
    g = Diagram('lifecycle_states')
    X = lambda ex, ey, nx, ny: f'exitX={ex};exitY={ey};entryX={nx};entryY={ny};'
    g.node('Voice Command State Machine (voiceCommands + pendingActions)', 20, 20, 700, 370, 'group')
    rec = g.node('<b>received</b>', 45, 70, 115, 42, 'client')
    proc = g.node('<b>processing</b><br><font style="font-size:10px">AI + validate</font>', 200, 66, 125, 50, 'ai')
    await_c = g.node('<b>awaiting_confirmation</b><br><font style="font-size:10px">PendingAction (5m TTL)</font>', 375, 66, 165, 50, 'pine')
    exec_s = g.node('<b>executing → executed</b><br><font style="font-size:10px">MongoDB tx + events</font>', 575, 66, 130, 50, 'core')
    ans = g.node('<b>answered</b><br><font style="font-size:10px">read-only query</font>', 570, 175, 135, 48, 'client')
    clar = g.node('<b>needs_clarification /<br>needs_choice / repeat</b>', 200, 175, 155, 52, 'worker')
    rej = g.node('<b>rejected / failed</b><br><font style="font-size:10px">invalid / unsupported / 503</font>', 40, 175, 135, 52, 'note')
    canc = g.node('<b>cancelled / expired / superseded</b>', 355, 290, 225, 48, 'note')
    g.edge(rec, proc, '', E['solid'] + X(1, 0.5, 0, 0.5))
    g.edge(proc, await_c, 'change', E['solid'] + X(1, 0.5, 0, 0.5))
    g.edge(await_c, exec_s, 'Confirm', E['solid'] + X(1, 0.5, 0, 0.5))
    g.edge(proc, ans, 'query', E['solid'] + X(0.85, 1, 0.5, 0))
    g.edge(proc, clar, 'missing / 2+', E['event'] + X(0.5, 1, 0.5, 0))
    g.edge(proc, rej, 'invalid', E['event'] + X(0.2, 1, 0.8, 0))
    g.edge(await_c, canc, 'Cancel / 5m TTL / new speech', E['event'] + X(0.45, 1, 0.45, 0))

    g.node('Invoice &amp; Payment State Machine', 750, 20, 310, 370, 'group')
    unp = g.node('<b>unpaid</b><br><font style="font-size:10px">paid = 0, balance = total</font>', 785, 70, 240, 52, 'client')
    part = g.node('<b>partly_paid</b><br><font style="font-size:10px">0 &lt; paid &lt; total</font>', 785, 175, 240, 52, 'worker')
    paid = g.node('<b>paid</b><br><font style="font-size:10px">paid ≥ total, balance = 0</font>', 785, 280, 240, 52, 'pine')
    g.edge(unp, part, 'partial payment', E['solid'] + X(0.5, 1, 0.5, 0))
    g.edge(part, paid, 'FIFO settlement', E['solid'] + X(0.5, 1, 0.5, 0))
    g.edge(unp, paid, 'full payment', E['solid'] + X(1, 0.5, 1, 0.5))
    g.node('OVERPAYMENT &amp; NO_DUES refused (409); discount capped at balance', 775, 348, 260, 34, 'note')
    g.save()


if __name__ == '__main__':
    for f in (component, frontend_backend, voice_pipeline, voice_sequence, kafka_flow, data_model, multitenant, deployment, lifecycle):
        f()
