#!/usr/bin/env python3
"""QuasarAISEO Audit - Volledig SEO Audit Rapport in het Nederlands voor ronmeijering.nl"""
from fpdf import FPDF
import os

class DutchPDF(FPDF):
    def __init__(self):
        super().__init__('P', 'mm', 'A4')
        self.set_auto_page_break(True, 25)
        fp = "/System/Library/Fonts/Supplemental/Arial Unicode.ttf"
        if not os.path.exists(fp):
            fp = "/Library/Fonts/Arial.ttf"
        if os.path.exists(fp):
            self.add_font("F", "", fp, uni=True)
            self.add_font("F", "B", fp, uni=True)
            self.ff = "F"
        else:
            self.ff = "Helvetica"

    def header(self):
        if self.page_no() > 1:
            self.set_fill_color(15, 23, 42)
            self.rect(0, 0, 210, 15, 'F')
            self.set_text_color(255, 255, 255)
            self.set_font(self.ff, 'B', 8)
            self.cell(0, 10, 'QuasarAISEO Audit - ronmeijering.nl', 0, 0, 'L')
            self.cell(0, 10, f'Pag. {self.page_no()}', 0, 0, 'R')
            self.ln(15)

    def footer(self):
        self.set_y(-15)
        self.set_text_color(128)
        self.set_font(self.ff, '', 7)
        self.cell(0, 10, '(c) 2026 QuasarAISEO Team - Vertrouwelijk Rapport', 0, 0, 'C')

    def st(self, title, level=1):
        self.ln(3)
        if level == 1:
            self.set_fill_color(30, 41, 59)
            self.set_text_color(255, 255, 255)
            self.set_font(self.ff, 'B', 14)
            self.cell(0, 10, f'  {title}', 0, 1, 'L', fill=True)
            self.ln(2)
        elif level == 2:
            self.set_text_color(30, 41, 59)
            self.set_font(self.ff, 'B', 12)
            self.cell(0, 8, title, 0, 1, 'L')
        else:
            self.set_text_color(51, 65, 85)
            self.set_font(self.ff, 'B', 10)
            self.cell(0, 6, title, 0, 1, 'L')
        self.set_text_color(0)

    def txt(self, text, bold=False, size=9):
        self.set_font(self.ff, 'B' if bold else '', size)
        self.multi_cell(0, 5, text)
        self.ln(1)

    def bul(self, text, size=9):
        self.set_font(self.ff, '', size)
        self.set_x(self.get_x() + 5)
        self.multi_cell(0, 5, f'- {text}')
        self.ln(0.5)

    def kvt(self, data):
        self.set_font(self.ff, '', 9)
        for k, v in data:
            self.set_fill_color(241, 245, 249)
            self.set_text_color(51, 65, 85)
            self.cell(70, 7, k, 0, 0, 'L', fill=True)
            self.set_text_color(0)
            self.cell(120, 7, str(v), 0, 1, 'L')
        self.ln(2)

    def warn(self, text, t='warning'):
        c = {'warning': (254, 243, 199), 'error': (254, 226, 226),
             'success': (220, 252, 231), 'info': (219, 234, 254)}
        tc = {'warning': (161, 98, 7), 'error': (185, 28, 28),
              'success': (22, 101, 52), 'info': (30, 58, 138)}
        self.set_fill_color(*c.get(t, c['info']))
        self.set_text_color(*tc.get(t, tc['info']))
        self.set_font(self.ff, '', 9)
        self.multi_cell(0, 6, text, fill=True)
        self.ln(2)
        self.set_text_color(0)

    def score(self, label, val, mx=100, color=None):
        if color is None:
            color = (34, 197, 94) if val >= 80 else (234, 179, 8) if val >= 50 else (239, 68, 68)
        self.set_fill_color(*color)
        self.set_text_color(255)
        self.set_font(self.ff, 'B', 11)
        x, y = self.get_x(), self.get_y()
        self.rect(x, y, 40, 15, 'F')
        self.set_xy(x, y + 2)
        self.cell(40, 5, label, 0, 0, 'C')
        self.set_xy(x, y + 7)
        self.set_font(self.ff, 'B', 14)
        self.cell(40, 6, f'{val}/{mx}', 0, 0, 'C')
        self.set_xy(x + 45, y)
        self.set_text_color(0)

    def tbl(self, headers, rows, widths):
        self.set_font(self.ff, 'B', 8)
        self.set_fill_color(30, 41, 59)
        self.set_text_color(255)
        for i, h in enumerate(headers):
            self.cell(widths[i], 7, h, 0, 0, 'C', fill=True)
        self.ln()
        self.set_text_color(0)
        for row in rows:
            self.set_font(self.ff, '', 7)
            for i, c in enumerate(row):
                self.cell(widths[i], 6, str(c), 0, 0, 'L')
            self.ln()
        self.ln(2)

    def action(self, num, title, desc, color):
        self.set_font(self.ff, 'B', 9)
        self.set_text_color(*color)
        self.cell(10, 6, f'#{num}', 0, 0, 'L')
        self.set_text_color(0)
        self.cell(0, 6, title, 0, 1, 'L')
        self.set_font(self.ff, '', 8)
        self.set_x(25)
        self.multi_cell(0, 5, desc)
        self.ln(1)


def build_report():
    pdf = DutchPDF()
    pdf.set_left_margin(15)
    pdf.set_right_margin(15)

    # ===== COVER =====
    pdf.add_page()
    pdf.set_fill_color(15, 23, 42)
    pdf.rect(0, 0, 210, 297, 'F')
    pdf.set_xy(15, 40)
    pdf.set_text_color(99, 102, 241)
    pdf.set_font(pdf.ff, 'B', 28)
    pdf.cell(0, 15, 'QuasarAISEO', 0, 1, 'L')
    pdf.set_text_color(148, 163, 184)
    pdf.set_font(pdf.ff, '', 12)
    pdf.cell(0, 8, 'SEO & AI Visibility Audit Team', 0, 1, 'L')
    pdf.set_draw_color(99, 102, 241)
    pdf.set_line_width(0.8)
    pdf.line(15, 75, 195, 75)
    pdf.set_xy(15, 90)
    pdf.set_text_color(255)
    pdf.set_font(pdf.ff, 'B', 24)
    pdf.multi_cell(0, 12, 'Volledig SEO Audit Rapport')
    pdf.set_xy(15, 110)
    pdf.set_text_color(99, 102, 241)
    pdf.set_font(pdf.ff, 'B', 18)
    pdf.cell(0, 10, 'ronmeijering.nl', 0, 1, 'L')
    pdf.set_text_color(148, 163, 184)
    pdf.set_font(pdf.ff, '', 12)
    pdf.cell(0, 8, 'Persoonlijk Leiderschap Coaching', 0, 1, 'L')
    pdf.set_fill_color(30, 41, 59)
    pdf.rect(15, 145, 180, 50, 'F')
    info = [('Rapportdatum:', '26 juni 2026'),
            ('Analyse door:', 'QuasarAISEO Audit Team'),
            ('URL:', 'https://ronmeijering.nl/'),
            ('Locatie:', 'Nederland (Google NL)'),
            ('Taal:', 'Nederlands (nl)')]
    for i, (k, v) in enumerate(info):
        pdf.set_xy(20, 150 + i * 8)
        pdf.set_text_color(148, 163, 184)
        pdf.set_font(pdf.ff, '', 10)
        pdf.cell(60, 7, k, 0, 0, 'L')
        pdf.set_text_color(255)
        pdf.cell(100, 7, v, 0, 1, 'L')
    pdf.set_xy(15, 260)
    pdf.set_text_color(99, 102, 241)
    pdf.set_font(pdf.ff, 'B', 10)
    pdf.cell(0, 6, 'Vertrouwelijk Rapport', 0, 1, 'L')
    pdf.set_text_color(100, 116, 139)
    pdf.set_font(pdf.ff, '', 8)
    pdf.multi_cell(0, 5, 'Dit rapport is vertrouwelijk en uitsluitend bedoeld voor de eigenaar van ronmeijering.nl. '
                         'Gegenereerd door het QuasarAISEO Audit Team met DataForSEO, Lighthouse en On-Page API.')

    # ===== INHOUD =====
    pdf.add_page()
    pdf.st('Inhoudsopgave', 1)
    pdf.ln(3)
    toc = [
        ('1. Samenvatting en Scores', '3'),
        ('2. Bedrijfsprofiel en Website Overzicht', '4'),
        ('3. Technische SEO Analyse', '5'),
        ('4. On-Page SEO Analyse', '7'),
        ('5. Zoekwoord Analyse', '10'),
        ('6. SERP Analyse', '14'),
        ('7. Technologie Stack', '15'),
        ('8. Structured Data en Schema.org', '16'),
        ('9. AI Visibility (GEO/AEO)', '17'),
        ('10. Verbeterplan - Actiepunten', '18'),
        ('11. Conclusie en Aanbevelingen', '21'),
    ]
    for item, page in toc:
        pdf.set_font(pdf.ff, 'B', 10)
        pdf.cell(150, 6, item, 0, 0, 'L')
        pdf.cell(0, 6, page, 0, 1, 'R')

    # ===== 1. SAMENVATTING =====
    pdf.add_page()
    pdf.st('1. Samenvatting en Scores', 1)
    pdf.txt('Dit rapport bevat een volledige SEO-analyse van ronmeijering.nl, uitgevoerd door '
            'het QuasarAISEO Audit Team op 26 juni 2026. De analyse omvat technische SEO, '
            'on-page optimalisatie, zoekwoordprestaties, concurrentieanalyse, SERP-analyse, '
            'AI-zichtbaarheid en een concreet verbeterplan.')
    pdf.ln(2)
    pdf.st('Scores Overzicht', 2)
    pdf.score('On-Page', 96)
    pdf.score('Perform.', 19)
    pdf.score('SEO Tech', 72)
    pdf.score('Keywords', 35)
    pdf.ln(20)
    pdf.score('AI Vis.', 30)
    pdf.score('Backlinks', 0, color=(239, 68, 68))
    pdf.score('Local', 20)
    pdf.score('Totaal', 45, color=(234, 179, 8))
    pdf.ln(20)
    pdf.st('Belangrijkste Bevindingen', 2)
    pdf.warn('KRITIEK: De website is NIET zichtbaar in Google voor de belangrijkste zoekwoorden '
             '"persoonlijk leiderschap coach" en "burn-out coach Nederland". De site rangschikt '
             'voornamelijk voor afvallen en eetstoornissen, niet voor de kernservices.', 'error')
    pdf.warn('PRESTATIEPROBLEEM: FCP 3.1s, LCP 3.8s. Google streeft naar LCP < 2.5s. '
             'De trage server-responstijd (TTFB: 1016ms) is de hoofdoorzaak.', 'warning')
    pdf.warn('META DESCRIPTION TE LANG: 301 karakters (max 160 aanbevolen). Resulteert in '
             'afgeknipte tekst in zoekresultaten.', 'warning')
    pdf.warn('GEEN STRUCTURED DATA: Geen Schema.org gevonden. Beperkt rich snippets en '
             'AI-citaties.', 'warning')
    pdf.warn('POSITIEF: On-page score 96.34/100. HTTPS actief, SEO-vriendelijke URLs, '
             'goede canonical, sterke content-consistentie (85.7% en 92.7%).', 'success')
    pdf.warn('POSITIEF: 48 organische zoekwoorden, 20 nieuw in laatste update. '
             'Organische zichtbaarheid aanwezig voor gezondheidsonderwerpen.', 'success')

    # ===== 2. BEDRIJFSPROFIEL =====
    pdf.add_page()
    pdf.st('2. Bedrijfsprofiel en Website Overzicht', 1)
    pdf.st('Over Ron Meijering', 2)
    pdf.txt('Ron Meijering is persoonlijk leiderschap coach en burn-out coach in Nederland. '
            'Hij helpt ondernemers, werknemers en leidinggevenden die vastlopen via de '
            '"Strategische Reset" - een intensieve dagcoaching naar helderheid, rust en regie. '
            'Warm, direct en zonder omwegen.')
    pdf.st('Website Details', 2)
    pdf.kvt([
        ('URL', 'https://ronmeijering.nl/'),
        ('Title Tag', 'Persoonlijk leiderschap coach | Vastlopen doorbreken | Ron Meijering'),
        ('Title Lengte', '68 karakters (optimaal: 50-60)'),
        ('Meta Description', '301 karakters (te lang, max 160)'),
        ('Canonical', 'https://ronmeijering.nl/'),
        ('Taal', 'Nederlands (nl_NL)'),
        ('Server', 'Apache'),
        ('CMS', 'WordPress + Elementor 4.1.4'),
        ('Domein Rank', '127-139 (DataForSEO)'),
        ('Telefoon', '0850041727'),
        ('Social Media', 'Facebook, LinkedIn'),
        ('On-Page Score', '96.34/100'),
    ])
    pdf.st('Diensten en Doelgroep', 2)
    pdf.txt('De website richt zich op drie doelgroepen:', bold=True)
    pdf.bul('Werknemers: voorkom uitval door burn-out en stress')
    pdf.bul('Ondernemers: die te veel dragen en vastlopen')
    pdf.bul('Teams: meer rust en eigenaarschap in organisaties')
    pdf.txt('Kernaanbod: De Strategische Reset - een intensieve dagcoaching voor direct resultaat.')

    # ===== 3. TECHNISCHE SEO =====
    pdf.add_page()
    pdf.st('3. Technische SEO Analyse', 1)
    pdf.st('3.1 Server en Hosting', 2)
    pdf.kvt([
        ('Web Server', 'Apache HTTP Server'),
        ('Database', 'MySQL'),
        ('Programmeertaal', 'PHP'),
        ('CMS', 'WordPress'),
        ('Page Builder', 'Elementor 4.1.4'),
        ('JavaScript Libraries', 'jQuery'),
        ('Hosting Land', 'Nederland (NL)'),
        ('GZIP Compressie', 'Niet geactiveerd'),
    ])
    pdf.warn('AANBEVELING: Activeer GZIP/Brotli compressie op Apache om bestandsgrootte '
             'met 60-80% te verkleinen en laadtijd te verbeteren.', 'warning')

    pdf.st('3.2 Pagina Snelheid (Google Lighthouse 13.4.0)', 2)
    pdf.kvt([
        ('First Contentful Paint', '3.1s (Score: 5/100 - Zeer Slecht)'),
        ('Largest Contentful Paint', '3.8s (Score: 19/100 - Slecht)'),
        ('Speed Index', '3.1s (Score: 24/100 - Slecht)'),
        ('Time to Interactive', '1.17s (Goed)'),
        ('DOM Complete', '1.31s'),
        ('TTFB (Waiting Time)', '1016ms (Slecht - doel < 600ms)'),
        ('HTTPS', 'Ja (Score: 100/100)'),
    ])
    pdf.warn('KRITIEK: FCP 5/100 en LCP 19/100 zijn zeer slecht. LCP doel < 2.5s. '
             'Oorzaak: trage TTFB (1016ms) en render-blocking resources.', 'error')

    pdf.st('3.3 Core Web Vitals', 2)
    pdf.kvt([
        ('CLS', '0 (Uitstekend)'),
        ('FID', '0ms (Uitstekend)'),
        ('LCP', '3825ms (Slecht)'),
        ('Total DOM Size', '158.502 bytes'),
        ('Plain Text Rate', '4.1% (Laag - doel > 10%)'),
        ('Render Blocking Scripts', '1'),
        ('Render Blocking Stylesheets', '1'),
        ('Scripts Count', '30'),
    ])
    pdf.warn('Content-to-code ratio slechts 4.1%. 95.9% code, 4.1% tekst. '
             'Verhoog tekstinhoud of verklein code-base.', 'warning')

    pdf.add_page()
    pdf.st('3.4 Mobile Vriendelijkheid', 2)
    pdf.txt('Elementor met responsive design. Viewport tag aanwezig. Waarschuwing: '
            '"Has node with more than 60 childs" - te complexe DOM structuur.')
    pdf.warn('Optimaliseer DOM structuur door overtollige geneste elementen te verwijderen. '
             'Elementor genereert vaak diep geneste HTML.', 'warning')

    pdf.st('3.5 Beveiliging en HTTPS', 2)
    pdf.kvt([
        ('HTTPS Actief', 'Ja (100/100)'),
        ('SSL Certificaat', 'Aanwezig en geldig'),
        ('Mixed Content', 'Niet gedetecteerd'),
        ('Security Headers', 'Niet volledig geconfigureerd'),
    ])
    pdf.warn('Voeg toe: HSTS, X-Content-Type-Options, X-Frame-Options, CSP. '
             'Via .htaccess of WordPress security plugin.', 'info')

    # ===== 4. ON-PAGE SEO =====
    pdf.add_page()
    pdf.st('4. On-Page SEO Analyse', 1)
    pdf.st('4.1 Title Tag en Meta Description', 2)
    pdf.kvt([
        ('Title Tag', 'Persoonlijk leiderschap coach | Vastlopen doorbreken | Ron Meijering'),
        ('Title Lengte', '68 karakters (ideaal: 50-60)'),
        ('Title -> Content', '85.7% (Goed)'),
        ('Meta Description', '301 karakters (KRITIEK: te lang!)'),
        ('Description -> Content', '92.7% (Uitstekend)'),
        ('Duplicate Meta Tags', 'Ja (description, generator)'),
    ])
    pdf.warn('ACTIE: Kort meta description in tot max 160 karakters. Voorstel: "Ron Meijering '
             'helpt ondernemers, werknemers en leidinggevenden persoonlijk leiderschap te nemen. '
             'Eén dag. Direct resultaat." (125 karakters)', 'error')
    pdf.warn('ACTIE: Verwijder gedupliceerde meta tags. Controleer theme en SEO plugin.', 'warning')

    pdf.st('4.2 Heading Structuur (H1-H3)', 2)
    pdf.txt('H1 (1 gevonden - correct):', bold=True)
    pdf.bul('"Je hoofd staat nooit stil. Maar niemand ziet hoeveel energie dat kost."')
    pdf.txt('H2 (7 gevonden - correct):', bold=True)
    for h in ['Je hebt alles.', 'Wilskracht houdt je vast',
              'Coaching voor werknemers, ondernemers en teams',
              'Wat is de Strategische Reset?',
              'Wat mensen zeggen over werken met Ron Meijering',
              'Wie is Ron Meijering?', 'Wat heb jij op dit moment nodig?']:
        pdf.bul(h)
    pdf.txt('H3 (3 gevonden):', bold=True)
    for h in ['Voor wie', 'Werknemer: voorkom uitval',
              'Ondernemer: je draagt te veel', 'Team: meer rust en eigenaarschap']:
        pdf.bul(h)
    pdf.warn('H1 bevat geen primair zoekwoord "persoonlijk leiderschap coach". '
             'Overweeg aanpassing of extra H2 met zoekwoord.', 'info')

    pdf.add_page()
    pdf.st('4.3 Content Analyse en Leesbaarheid', 2)
    pdf.kvt([
        ('Aantal Woorden', '1.102 (aan de korte kant)'),
        ('Plain Text Rate', '4.1% (Laag)'),
        ('Flesch-Kincaid Index', '71.661 (Goed leesbaar)'),
        ('SMOG Index', '8.842 (Goed)'),
        ('Leesbaarheid', 'Middelbare school / HBO niveau'),
    ])
    pdf.warn('Breid homepage uit naar 1.500-2.000 woorden met methodiek, case studies, FAQ.', 'warning')

    pdf.st('4.4 Canonical en Duplicate Content', 2)
    pdf.kvt([
        ('Canonical', 'https://ronmeijering.nl/ (correct)'),
        ('SEO-Friendly URL', 'Ja'),
        ('URL Lengte', '24 karakters (Goed)'),
        ('Duplicate Meta Tags', 'Ja (description, generator)'),
    ])

    pdf.st('4.5 Interne en Externe Links', 2)
    pdf.kvt([
        ('Interne Links', '18'),
        ('Externe Links', '5'),
        ('Totaal Links', '23'),
        ('Link Ratio', '3.6:1 (Goed)'),
        ('Favicon', 'Aanwezig (WebP)'),
    ])
    pdf.warn('Slechts 18 interne links. Verhoog naar 30-50 met links naar blog, '
             'diensten, contact. Gebruik relevante anchor texts.', 'warning')

    pdf.add_page()
    pdf.st('4.6 Social Media en Open Graph', 2)
    pdf.kvt([
        ('OG:Locale', 'nl_NL'),
        ('OG:Type', 'website'),
        ('OG:Title', 'Persoonlijk leiderschap coach | Vastlopen doorbreken'),
        ('OG:Image', 'Aanwezig (1080x1080 JPEG)'),
        ('Article:Publisher', 'Facebook page'),
        ('Twitter:Card', 'summary_large_image'),
        ('Twitter:Title/Desc', 'Niet ingesteld (gebruikt OG)'),
        ('OG:Site Name', 'Onvolledig: "Ron Meijering -"'),
    ])
    pdf.warn('Voeg specifieke Twitter Card tags toe. Vul OG:Site Name aan. '
             'Voeg LinkedIn OG tag toe voor B2B doelgroep.', 'warning')

    # ===== 5. ZOEKWOORD ANALYSE =====
    pdf.add_page()
    pdf.st('5. Zoekwoord Analyse (Keyword Research)', 1)
    pdf.st('5.1 Huidige Rankings - Domein Overzicht', 2)
    pdf.kvt([
        ('Totaal Organische Zoekwoorden', '48'),
        ('Top 4-10 Posities', '5'),
        ('Positie 11-20', '5'),
        ('Positie 21-30', '6'),
        ('Positie 31-40', '6'),
        ('Positie 41-50', '7'),
        ('Positie 51-100', '19'),
        ('Estimated Traffic Value', '43.995'),
        ('Estimated Paid Traffic Cost', 'EUR 42.28/maand'),
        ('Nieuwe Zoekwoorden', '20 (42% - sterke groei)'),
        ('Gestegen', '12 (25%)'),
        ('Gedaald', '16 (33%)'),
        ('Verloren', '33 (40% - zorgwekkend)'),
    ])
    pdf.warn('40% van zoekwoorden verloren in laatste update. Zorgwekkend signaal. '
             'Stabilisatie van rankings is nodig.', 'error')

    pdf.st('Top Ranking Zoekwoorden', 2)
    pdf.tbl(['Zoekwoord', 'Pos', 'Volume', 'Intentie', 'Trend'],
            [('minnesota experiment', '6', '90/maand', 'Informatief', 'Nieuw'),
             ('starvation experiment', '6', '90/maand', 'Informatief', 'Nieuw'),
             ('stop met snoepen', '7-10', '90/maand', 'Informatief', 'Stabiel'),
             ('hoe gezond afvallen', 'var.', '70/maand', 'Informatief', 'Daling'),
             ('gezond afvallen tips', 'var.', '90/maand', 'Informatief', 'Stijging'),
             ('hoe begin ik met afvallen', 'var.', '70/maand', 'Informatief', 'Stabiel'),
             ('hoe begin je met afvallen', 'var.', '50/maand', 'Informatief', 'Stijging'),
             ('afvallen met hypnotherapie', '73', '170/maand', 'Informatief', 'Nieuw')],
            [50, 20, 30, 35, 30])
    pdf.warn('Top-rankings zijn voornamelijk voor afvallen/eetstoornissen - NIET voor kernservices '
             '(persoonlijk leiderschap, burn-out coaching). Strategische mismatch.', 'error')

    pdf.add_page()
    pdf.st('5.2 Zoekwoord Prestaties per Pagina', 2)
    pdf.tbl(['Pagina URL', 'KW', 'ETV', 'Positie'],
            [('/hoe-eetstoornissen-ontstaan/', '2', '10.15', 'Top 10'),
             ('/7-simpele-tips-om-het-snoepen...', '3', '7.70', 'Top 10'),
             ('/anorexia-is-absoluut-geen-meisjesziekte/', '3', '2.69', 'Top 10-30'),
             ('/anorexia-nervosa/', '5', '2.98', 'Top 60-90'),
             ('/volkoren-brood-gezond/', '4', '1.28', 'Top 30-60'),
             ('/hoeveel-liter-water-drink...', '4', '0.71', 'Top 40-70'),
             ('/orthorexia-nervosa/', '3', '4.37', 'Top 50-80'),
             ('/collageen-wat-is-het...', '3', '1.28', 'Top 30-50'),
             ('/afvallen/afvallen-met-de-virtuele-maagband/', '2', '3.02', 'Top 30-70'),
             ('/later-is-nu-het-leven-is-te-kort...', '2', '2.02', 'Top 11-30'),
             ('/afvallen/afvallen-door-hypnose/', '1', '0.36', 'Top 21-30'),
             ('/leer-hoe-je-eenvoudig-nee-kan-zeggen/', '1', '0.55', 'Top 41-50')],
            [70, 20, 30, 40])
    pdf.warn('Best presterende pagina: /hoe-eetstoornissen-ontstaan/ (#6 voor "minnesota experiment"). '
             'Homepage rangschikt niet voor kernzoekwoorden. Blogartikelen genereren meeste verkeer.', 'info')

    pdf.add_page()
    pdf.st('5.3 Zoekwoord Mogelijkheden', 2)
    pdf.txt('Relevante zoekwoorden die ronmeijering.nl NIET rangschikt maar zou moeten targeten:')
    pdf.tbl(['Zoekwoord', 'Volume', 'Conc.', 'CPC', 'Intentie', 'Status'],
            [('persoonlijk leiderschap coach', '50/maand', 'HOOG', 'EUR 7.39', 'Commercieel', 'Niet top 100'),
             ('coach persoonlijk leiderschap', '50/maand', 'MED', 'EUR 5.32', 'Commercieel', 'Niet top 100'),
             ('burn-out coach nederland', 'var.', 'HOOG', 'n.v.t.', 'Commercieel', 'Niet top 100'),
             ('burn-out coach kosten', 'var.', 'MED', 'n.v.t.', 'Commercieel', 'Niet top 100'),
             ('burn-out coaching', 'var.', 'HOOG', 'n.v.t.', 'Commercieel', 'Niet top 100'),
             ('stress coach nederland', 'var.', 'MED', 'n.v.t.', 'Commercieel', 'Niet top 100'),
             ('mental coach nederland', 'var.', 'MED', 'n.v.t.', 'Commercieel', 'Niet top 100'),
             ('ondernemer coaching', 'var.', 'MED', 'n.v.t.', 'Commercieel', 'Niet top 100'),
             ('team coaching', 'var.', 'HOOG', 'n.v.t.', 'Commercieel', 'Niet top 100')],
            [55, 25, 20, 25, 30, 25])
    pdf.warn('"persoonlijk leiderschap coach": 50 zoekopdrachten/maand, CPC EUR 7.39. '
             'Belangrijkste zoekwoord om op te optimaliseren. Site rangschikt hier NIET voor.', 'error')
    pdf.warn('"Burn-out coach" zoekwoorden hebben aanzienlijk zoekvolume. Met de expertise '
             'van Ron Meijering is dit een grote gemiste kans. Creer landingspagina\'s.', 'error')

    pdf.add_page()
    pdf.st('5.4 Concurrenten Analyse', 2)
    pdf.tbl(['Domein', 'Intersectie', 'Totaal KW', 'Gem. Pos.', 'Omschrijving'],
            [('infonu.nl', '20', '132.648', '75.65', 'Info platform'),
             ('proud2bme.nl', '16', '4.853', '24.25', 'Eetstoornis platform'),
             ('voedingscentrum.nl', '16', '38.975', '20.94', 'Voedingsinfo'),
             ('gezondheidenwetenschap.be', '15', '37.007', '26.80', 'Gezondheid/wetenschap'),
             ('gezondheid.be', '15', '42.550', '24.73', 'Gezondheidsplatform BE'),
             ('thuisarts.nl', '15', '58.906', '10.67', 'Medisch info platform'),
             ('psyq.nl', '15', '2.627', '19.00', 'Psychiatrie/hulp'),
             ('wijzijnmind.nl', '14', '4.275', '25.00', 'Mental health'),
             ('imanitreatment.nl', '14', '108', '39.93', 'Eetstoornis behandeling')],
            [40, 20, 30, 25, 55])
    pdf.warn('Concurrenten zijn voornamelijk grote gezondheidsplatforms. Directe concurrenten '
             '(coaching/therapie) hebben minder intersectie maar rangschikken beter voor '
             'relevante zoekwoorden. Veel onbenutte zoekwoordruimte.', 'info')
    pdf.warn('KANS: Directe concurrenten hebben weinig intersectie. Door content te maken '
             'gericht op "persoonlijk leiderschap coach" en "burn-out coaching" kan '
             'ronmeijering.nl deze ruimte claimen.', 'success')

    # ===== 6. SERP ANALYSE =====
    pdf.add_page()
    pdf.st('6. SERP Analyse', 1)
    pdf.st('6.1 SERP voor "persoonlijk leiderschap coach"', 2)
    pdf.warn('ronmeijering.nl staat NIET in de top 20. Belangrijkste zoekwoord - vereist onmiddellijke actie.', 'error')
    pdf.txt('Top 10 in SERP:', bold=True)
    for p, d, desc in [('1','persoonlijkeeffectiviteit.nl','Coaching persoonlijk leiderschap'),
                       ('2','per4mance.nl','Training Persoonlijk leiderschap'),
                       ('3','desteven.nl','Training en coaching Amersfoort'),
                       ('4-6','Local Pack','3 lokale coaches'),
                       ('7','sn.nl','Schouten & Nelissen EUR 1445'),
                       ('8','careercrafters.nl','Training & Coaching'),
                       ('9','gitp.nl','Training EUR 1610'),
                       ('10','krachtigpersoonlijkleiderschap.nl','Loopbaancoach')]:
        pdf.bul(f'[{p}] {d} - {desc}', size=8)
    pdf.txt('People Also Ask:', bold=True)
    for q in ['Hoeveel kost 1 op 1 coaching?','Wat zijn de 7 eigenschappen van persoonlijk leiderschap?','Wat zijn de 5 meest gebruikte coachingstechnieken?']:
        pdf.bul(q)
    pdf.warn('CONTENT KANS: Creer content die PAA-vragen beantwoordt voor featured snippets en AI Overviews.', 'success')

    pdf.add_page()
    pdf.st('6.2 SERP voor "burn-out coach Nederland"', 2)
    pdf.warn('ronmeijering.nl staat NIET in de top 20. Burn-out coaching is een kernservice.', 'error')
    pdf.txt('Top resultaten:', bold=True)
    for p, d, desc in [('1-3','Local Pack','Pieter Wijtenburg, Liberi, Burn-out Specialist'),
                       ('5','kirstennelis.nl','Burn-Out Coach 12 coaches'),
                       ('6','csrcentrum.nl','CSR Expertisecentrum'),
                       ('7','gortcoaching.nl','GORTcoaching'),
                       ('8','burnoutpreventienederland.nl','Burnout Preventie'),
                       ('9','balansgroep.nl','Coachopleiding'),
                       ('10','stressburnoutcoachhoorn.nl','Re-integratie Coach')]:
        pdf.bul(f'[{p}] {d} - {desc}', size=8)
    pdf.txt('People Also Ask:', bold=True)
    for q in ['Hoeveel kost een burn-out coach?','Kan coaching helpen bij een burn-out?','Wat doet een burn-out coach?','Wat is de beste therapie bij burn-out?']:
        pdf.bul(q)
    pdf.txt('Gerelateerde zoekopdrachten:', bold=True)
    for q in ['Burn-out coach opleiding','Burn-out coach vergoeding','Burn-out coach kosten','Burn-out coaching']:
        pdf.bul(q)
    pdf.warn('STRATEGIE: Creer landingspagina voor "burn-out coach" met PAA-antwoorden, prijstransparantie en CTA. Schrijf in bij Google Bedrijfsprofiel voor Local Pack.', 'error')

    # ===== 7. TECHNOLOGIE =====
    pdf.add_page()
    pdf.st('7. Technologie Stack', 1)
    pdf.kvt([
        ('CMS','WordPress'),('Page Builder','Elementor 4.1.4'),
        ('Web Server','Apache'),('Database','MySQL'),
        ('Programmeertaal','PHP'),('JavaScript','jQuery'),
        ('WordPress Plugins','Elementor'),('Hosting Land','Nederland'),
        ('Domein Rank','127 (DataForSEO 0-1000)'),
    ])
    pdf.warn('Elementor 4.1.4 is oud. Update naar nieuwste versie voor prestaties en beveiliging.', 'warning')
    pdf.warn('jQuery laden kost laadtijd. Overweeg vanilla JS of verwijder als niet nodig.', 'info')
    pdf.warn('30 scripts op homepage = JavaScript bloat. Audit plugins, verwijder onnodige scripts. Gebruik defer/async.', 'warning')

    # ===== 8. STRUCTURED DATA =====
    pdf.add_page()
    pdf.st('8. Structured Data en Schema.org', 1)
    pdf.warn('KRITIEK: GEEN Schema.org structured data gevonden. Grote gemiste kans voor SEO en AI-zichtbaarheid.', 'error')
    pdf.st('Aanbevolen Schema.org types:', 2)
    pdf.st('Person Schema', 3)
    pdf.txt('Voeg toe voor Ron Meijering: naam, beroep, organisatie, telefoon, social media, locatie.')
    pdf.st('Service Schema', 3)
    for s in ['Strategische Reset (1-daagse coaching)','Burn-out coaching','Persoonlijk leiderschap coaching','Teamcoaching']:
        pdf.bul(s)
    pdf.st('FAQPage Schema', 3)
    for q in ['Hoeveel kost een burn-out coach?','Wat doet een burn-out coach?','Wat is persoonlijk leiderschap?','Hoe werkt de Strategische Reset?']:
        pdf.bul(q)
    pdf.st('Organization en BreadcrumbList Schema', 3)
    pdf.txt('Voeg Organization schema toe met bedrijfsgegevens, logo, contact. Implementeer BreadcrumbList voor alle pagina\'s.')
    pdf.warn('IMPLEMENTATIE: Gebruik Yoast SEO, RankMath of All in One SEO plugin voor Schema.org configuratie.', 'info')

    # ===== 9. AI VISIBILITY =====
    pdf.add_page()
    pdf.st('9. AI Visibility (GEO/AEO)', 1)
    pdf.txt('AI Visibility analyseert hoe goed een website geoptimaliseerd is voor citatie door AI-systemen zoals ChatGPT, Perplexity, Google AI Overviews en Gemini.')
    pdf.st('AI Visibility Score: 30/100 (Slecht)', 2)
    pdf.kvt([
        ('Structured Data','Afwezig (kritiek)'),
        ('FAQ Sectie','Niet aanwezig op homepage'),
        ('Q&A Formatting','Niet gedetecteerd'),
        ('Entity Clarity','Beperkt - geen Person/Org schema'),
        ('Content Liftability','Laag - geen duidelijke antwoorden'),
        ('Citation Markers','Afwezig'),
        ('AI Crawler Access','Niet geconfigureerd'),
        ('llms.txt Bestand','Niet aanwezig'),
    ])
    pdf.warn('Met de opkomst van Google AI Overviews, ChatGPT en Perplexity is AI-optimalisatie essentieel.', 'error')
    pdf.st('Actieplan AI Visibility', 2)
    for a in ['Implementeer FAQPage schema met PAA-vragen','Herschrijf content in antwoord-eerst formaat','Voeg "Over Ron Meijering" sectie toe met entity info','Creer llms.txt bestand voor AI crawlers','Voeg citatie-waardige statistieken toe','Implementeer Article schema voor blogposts','Definieer "Strategische Reset" als unique entity']:
        pdf.bul(a)

    # ===== 10. VERBETERPLAN =====
    pdf.add_page()
    pdf.st('10. Verbeterplan - Actiepunten per Prioriteit', 1)
    pdf.st('10.1 Kritieke Acties (Direct - Week 1)', 2)
    pdf.action('1','Meta description inkorten','Kort in tot max 160 karakters. Voorstel: "Ron Meijering helpt ondernemers, werknemers en leidinggevenden persoonlijk leiderschap te nemen. Een dag. Direct resultaat." (125 karakters)',(185,28,28))
    pdf.action('2','Server responstijd verbeteren','TTFB 1016ms (doel <600ms). Neem contact op met hosting provider. Overweeg CDN (Cloudflare).',(185,28,28))
    pdf.action('3','Google Bedrijfsprofiel aanmaken','Schrijf in bij Google Bedrijfsprofiel voor Local Pack zichtbaarheid. Essentieel voor "burn-out coach" en "persoonlijk leiderschap coach".',(185,28,28))
    pdf.action('4','Duplicate meta tags verwijderen','Verwijder gedupliceerde description en generator tags. Controleer theme en SEO plugin.',(185,28,28))
    pdf.action('5','GZIP compressie activeren','Activeer GZIP/Brotli op Apache om bestandsgrootte 60-80% te verkleinen.',(185,28,28))

    pdf.add_page()
    pdf.st('10.2 Hoge Prioriteit (1-2 weken)', 2)
    pdf.action('6','Specifieke landingspagina\'s maken','Creer SEO-landingspagina\'s voor: "persoonlijk leiderschap coach", "burn-out coach", "stress coaching ondernemers", "team coaching". Minimaal 1500 woorden met FAQ.',(161,98,7))
    pdf.action('7','Schema.org structured data implementeren','Installeer Yoast SEO of RankMath. Configureer Person, Service, Organization, FAQPage, BreadcrumbList schema.',(161,98,7))
    pdf.action('8','FAQ sectie toevoegen aan homepage','Voeg FAQ toe met PAA-vragen. Implementeer met FAQPage schema.',(161,98,7))
    pdf.action('9','Render-blocking resources oplossen','Verplaats CSS/JS naar deferred loading. Gebruik critical CSS inline.',(161,98,7))
    pdf.action('10','Content uitbreiden homepage','Breid uit van 1102 naar 1500-2000 woorden. Voeg methodiek, resultaten, case studies, FAQ toe.',(161,98,7))
    pdf.action('11','Interne linkstructuur verbeteren','Verhoog van 18 naar 40-50 interne links. Link naar blog, diensten, contact. Relevante anchor texts.',(161,98,7))
    pdf.action('12','Beveiligingsheaders toevoegen','Voeg HSTS, X-Content-Type-Options, X-Frame-Options, CSP toe via .htaccess.',(161,98,7))

    pdf.add_page()
    pdf.st('10.3 Medium Prioriteit (1 maand)', 2)
    pdf.action('13','Blog content strategie herzien','Verschuif van afvallen/eetstoornissen naar leiderschap, burn-out preventie, stress management voor ondernemers, team dynamics.',(30,58,138))
    pdf.action('14','Twitter Card tags instellen','Voeg twitter:title, twitter:description, twitter:image toe.',(30,58,138))
    pdf.action('15','OG:Site Name corrigeren','Vul "Ron Meijering -" aan tot "Ron Meijering - Persoonlijk Leiderschap Coaching".',(30,58,138))
    pdf.action('16','Elementor updaten','Update van 4.1.4 naar nieuwste versie voor prestaties en beveiliging.',(30,58,138))
    pdf.action('17','Image optimalisatie','Converteer alle afbeeldingen naar WebP. Implementeer lazy loading.',(30,58,138))
    pdf.action('18','JavaScript audit','Audit alle 30 scripts. Verwijder onnodige plugins. Gebruik defer/async.',(30,58,138))
    pdf.action('19','XML Sitemap optimaliseren','Zorg voor actuele sitemap met alle belangrijke pagina\'s. Dien in bij Google Search Console.',(30,58,138))
    pdf.action('20','robots.txt optimaliseren','Zorg dat belangrijke pagina\'s toegankelijk zijn voor crawlers.',(30,58,138))

    pdf.add_page()
    pdf.st('10.4 Lange Termijn Strategie (3-6 maanden)', 2)
    pdf.action('21','Content cluster strategie','Bouw topic clusters: (1) Persoonlijk Leiderschap, (2) Burn-out Preventie, (3) Stress Management Ondernemers, (4) Team Coaching. Elke cluster: 1 pillar + 5-10 blogartikelen.',(22,101,52))
    pdf.action('22','Backlink strategie','Domein rank 127 = linkbuilding essentieel. Focus op gastblogs op coaching/HR platforms, directories (KVK, coaching.nl), PR.',(22,101,52))
    pdf.action('23','Google Ads campagne','Met CPC EUR 7.39 voor "persoonlijk leiderschap coach" is Ads een snelle manier om zichtbaarheid te krijgen terwijl SEO wordt opgebouwd.',(22,101,52))
    pdf.action('24','Video content','Creer korte video\'s (1-3 min) over coaching onderwerpen. Plaats op YouTube en embed op website. Video in SERP verbetert AI-zichtbaarheid.',(22,101,52))
    pdf.action('25','E-mail marketing funnel','Implementeer nieuwsbrief met coaching tips. Bouwt audience op, genereert terugkerend verkeer.',(22,101,52))
    pdf.action('26','Online reviews strategie','Vraag klanten om Google Bedrijfsprofiel reviews. Verbetert Local SEO en conversie.',(22,101,52))
    pdf.action('27','Website herontwerp overwegen','Op lange termijn kan migratie van Elementor/WordPress naar lichter framework (Astro, Next.js) prestaties aanzienlijk verbeteren. LCP < 2.5s haalbaar.',(22,101,52))
    pdf.action('28','AI content optimalisatie','Optimaliseer alle content voor AI-citatie: antwoord-eerst formatting, entity definities, citatie-waardige statistieken, llms.txt.',(22,101,52))

    # ===== 11. CONCLUSIE =====
    pdf.add_page()
    pdf.st('11. Conclusie en Aanbevelingen', 1)
    pdf.st('Algemene Beoordeling', 2)
    pdf.txt('ronmeijering.nl is een website met een sterke on-page basis (score 96.34/100) maar met '
            'significante tekortkomingen in zoekwoordzichtbaarheid, prestaties en AI-optimalisatie. '
            'De website rangschikt voor 48 organische zoekwoorden, maar deze zijn voornamelijk '
            'gerelateerd aan afvallen en eetstoornissen in plaats van de kernservices: persoonlijk '
            'leiderschap coaching en burn-out coaching.')
    pdf.st('Top 5 Prioriteiten', 2)
    pdf.txt('1. Zoekwoord strategie herzien', bold=True, size=10)
    pdf.txt('De website rangschikt NIET voor de belangrijkste zoekwoorden. Creer specifieke '
            'landingspagina\'s voor "persoonlijk leiderschap coach" en "burn-out coach" met '
            'geoptimaliseerde content, FAQ secties en structured data.')
    pdf.txt('2. Pagina snelheid verbeteren', bold=True, size=10)
    pdf.txt('LCP van 3.8s is 52% boven het doel van 2.5s. Verbeter server-responstijd, activeer '
            'compressie, en los render-blocking issues op.')
    pdf.txt('3. Structured data implementeren', bold=True, size=10)
    pdf.txt('Geen Schema.org aanwezig. Implementeer Person, Service, Organization, FAQPage en '
            'BreadcrumbList schema via een SEO plugin.')
    pdf.txt('4. Google Bedrijfsprofiel en Local SEO', bold=True, size=10)
    pdf.txt('De SERP toont Local Pack resultaten voor beide kernzoekwoorden. Zonder Google '
            'Bedrijfsprofiel inschrijving mist ronmeijering.nl deze zichtbaarheid volledig.')
    pdf.txt('5. Content strategie herorienteren', bold=True, size=10)
    pdf.txt('Verschuif de content focus van afvallen/eetstoornissen naar leiderschap, burn-out en '
            'stress management. Behoud bestaande blogartikelen voor organisch verkeer, maar voeg '
            'nieuwe content toe die de kernservices ondersteunt.')
    pdf.ln(2)
    pdf.st('Verwachte Resultaten', 2)
    pdf.txt('Bij implementatie van alle aanbevelingen verwacht het QuasarAISEO team:')
    for r in ['Verdubbeling van organische zoekwoorden binnen 3 maanden (48 naar 100+)',
              'Top 10 ranking voor "persoonlijk leiderschap coach" binnen 6 maanden',
              'Top 10 ranking voor "burn-out coach" zoekwoorden binnen 6 maanden',
              'LCP verbetering van 3.8s naar < 2.5s binnen 1 maand',
              'AI Overviews citaties binnen 3 maanden na structured data implementatie',
              'Local Pack zichtbaarheid binnen 2 weken na Google Bedrijfsprofiel aanmaak',
              'Verhoging totale SEO score van 45/100 naar 75+/100 binnen 6 maanden']:
        pdf.bul(r)
    pdf.ln(5)
    pdf.set_fill_color(15, 23, 42)
    pdf.rect(15, pdf.get_y(), 180, 25, 'F')
    pdf.set_xy(20, pdf.get_y() + 3)
    pdf.set_text_color(99, 102, 241)
    pdf.set_font(pdf.ff, 'B', 11)
    pdf.cell(0, 7, 'QuasarAISEO Audit Team', 0, 1, 'L')
    pdf.set_text_color(148, 163, 184)
    pdf.set_font(pdf.ff, '', 8)
    pdf.cell(0, 5, 'Dit rapport is gegenereerd op 26 juni 2026 met DataForSEO, Google Lighthouse, en On-Page API data.', 0, 1, 'L')
    pdf.cell(0, 5, 'Voor vragen of implementatie-ondersteuning: contact@quasaraiseo.com', 0, 1, 'L')

    # ===== SAVE =====
    output_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'SEO_Audit_Rapport_RonMeijering.pdf')
    pdf.output(output_path)
    print(f'PDF rapport gegenereerd: {output_path}')
    print(f'Totaal aantal pagina\'s: {pdf.page_no()}')


if __name__ == '__main__':
    build_report()
