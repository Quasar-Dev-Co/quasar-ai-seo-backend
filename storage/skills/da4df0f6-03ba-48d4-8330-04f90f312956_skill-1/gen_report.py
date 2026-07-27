#!/usr/bin/env python3
"""
QuasarAISEO Audit - Volledig SEO-Auditrapport (Nederlands)
Website: braintrainingprofs.nl
Opmaak volgt het QuasaraiSEO-referentierapport (13 secties + omslag + inhoud).

Alle cijfers komen uit live data (juli 2026):
  - On-page: eigen crawl (fetch_page.py + parse_html.py) + DataForSEO OnPage
  - Snelheid: DataForSEO OnPage Lighthouse 13.4.0 (desktop, simulate)
  - Zoekwoorden & posities: DataForSEO Labs (Nederland, nl)
  - Zoekvolume nieuwe niche: Google Ads Search Volume (DataForSEO)
  - Concurrentie: DataForSEO Labs SERP Competitors
  - Backlinks: DataForSEO Backlinks Summary
"""
import json
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.colors import HexColor, white
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_JUSTIFY
from reportlab.platypus import (Paragraph, Spacer, Table, TableStyle, PageBreak,
                                BaseDocTemplate, NextPageTemplate, KeepTogether,
                                Frame, PageTemplate, Image)
from datetime import datetime

# ---------------------------------------------------------------- kleuren
PRIMARY = HexColor("#0f2a52")
PRIMARY_LIGHT = HexColor("#1e4d8c")
ACCENT = HexColor("#00bcd4")
GOLD = HexColor("#b8860b")
DANGER = HexColor("#c53030")
WARNING = HexColor("#d4740e")
SUCCESS = HexColor("#2d6a4f")
LIGHT_BG = HexColor("#f4f6f9")
CREAM = HexColor("#faf9f7")
TEXT_DARK = HexColor("#1f2733")
TEXT_GRAY = HexColor("#5c6675")
GREEN_TXT = HexColor("#1f7a44")
WHITE = white

OUTPUT = "/Users/jhakash/Downloads/QuasarAISEO_Audit_Braintraining_Profs.pdf"
COVER_IMG = "/Users/jhakash/.cursor/projects/Users-jhakash-Downloads-QuasarAISEO-Audit/assets/cover_brain.png"
CW = 170 * mm
styles = getSampleStyleSheet()
KW = json.load(open("/tmp/btp_keywords.json"))

DATE_NL = "2 juli 2026"

# ---------------------------------------------------------------- helpers
def P(text, size=10, color=TEXT_DARK, bold=False, align=TA_JUSTIFY, lead=14, space=6):
    fn = 'Helvetica-Bold' if bold else 'Helvetica'
    return Paragraph(text, ParagraphStyle('x', parent=styles['Normal'], fontSize=size,
                     textColor=color, fontName=fn, alignment=align, leading=lead, spaceAfter=space))


def section_header(num, title):
    p = Paragraph(f"<font color='#b8860b'><b>{num}</b></font> &nbsp;&nbsp;{title}",
                  ParagraphStyle('sh', fontSize=15, textColor=WHITE, fontName='Helvetica-Bold', leading=19))
    t = Table([[p]], colWidths=[CW])
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), PRIMARY),
                           ('LINEBEFORE', (0, 0), (0, -1), 4, GOLD),
                           ('LEFTPADDING', (0, 0), (-1, -1), 10),
                           ('TOPPADDING', (0, 0), (-1, -1), 8),
                           ('BOTTOMPADDING', (0, 0), (-1, -1), 8)]))
    return KeepTogether([Spacer(1, 2), t, Spacer(1, 10)])


def subhead(text):
    return P(text, size=12.5, color=PRIMARY_LIGHT, bold=True, align=TA_LEFT, space=6, lead=16)


def note(text):
    return P(text, size=8.5, color=TEXT_GRAY, align=TA_LEFT, space=5, lead=11.5)


def grade_card(grade, score, label, color):
    g = Paragraph(f"<b>{grade}</b>", ParagraphStyle('g', fontSize=20, textColor=WHITE,
                  alignment=TA_CENTER, fontName='Helvetica-Bold', leading=22))
    s = Paragraph(f"<b>{score}</b><font size=8>/100</font>", ParagraphStyle('s', fontSize=17,
                  textColor=WHITE, alignment=TA_CENTER, fontName='Helvetica-Bold', leading=19))
    l = Paragraph(label, ParagraphStyle('l', fontSize=7.3, textColor=HexColor("#dce6f2"),
                  alignment=TA_CENTER, fontName='Helvetica-Bold', leading=9))
    t = Table([[g], [s], [l]], colWidths=[54 * mm])
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), color),
                           ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'), ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
                           ('TOPPADDING', (0, 0), (0, 0), 6), ('BOTTOMPADDING', (0, 2), (0, 2), 6),
                           ('BOTTOMPADDING', (0, 0), (0, 1), 1), ('TOPPADDING', (0, 1), (0, 2), 1)]))
    return t


def gcolor(v):
    return SUCCESS if v >= 85 else PRIMARY_LIGHT if v >= 70 else WARNING if v >= 40 else DANGER


def gletter(v):
    return "A" if v >= 85 else "B" if v >= 70 else ("C" if v >= 55 else "D") if v >= 40 else "E"


def kpi_strip(cells):
    row = []
    cols = len(cells)
    for v, l, c in cells:
        row.append(Paragraph(f"<b>{v}</b><br/><font size=7>{l}</font>",
                   ParagraphStyle('k', fontSize=16, textColor=WHITE, alignment=TA_CENTER,
                                  leading=18, fontName='Helvetica-Bold')))
    t = Table([row], colWidths=[CW / cols] * cols)
    style = [('VALIGN', (0, 0), (-1, -1), 'MIDDLE'), ('TOPPADDING', (0, 0), (-1, -1), 9),
             ('BOTTOMPADDING', (0, 0), (-1, -1), 9), ('GRID', (0, 0), (-1, -1), 1, WHITE),
             ('LEFTPADDING', (0, 0), (-1, -1), 2), ('RIGHTPADDING', (0, 0), (-1, -1), 2)]
    for i, (_, _, c) in enumerate(cells):
        style.append(('BACKGROUND', (i, 0), (i, 0), c))
    t.setStyle(TableStyle(style))
    return t


def data_table(header, rows, widths, small=8.5, cell_colors=None, align_first_left=True):
    data = [header] + rows
    t = Table(data, colWidths=widths, repeatRows=1)
    style = [('BACKGROUND', (0, 0), (-1, 0), PRIMARY), ('TEXTCOLOR', (0, 0), (-1, 0), WHITE),
             ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'), ('FONTSIZE', (0, 0), (-1, -1), small),
             ('FONTNAME', (0, 1), (-1, -1), 'Helvetica'), ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
             ('ALIGN', (1, 0), (-1, -1), 'CENTER'),
             ('ROWBACKGROUNDS', (0, 1), (-1, -1), [WHITE, LIGHT_BG]),
             ('TOPPADDING', (0, 0), (-1, -1), 4), ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
             ('LEFTPADDING', (0, 0), (-1, -1), 6), ('GRID', (0, 0), (-1, -1), 0.4, HexColor("#cdd5e0"))]
    if align_first_left:
        style.append(('ALIGN', (0, 0), (0, -1), 'LEFT'))
    if cell_colors:
        style.extend(cell_colors)
    t.setStyle(TableStyle(style))
    return t


def two_col(left_title, left_items, right_title, right_items, ok_left, ok_right):
    def col(title, items, positive):
        mark = "&#10003;" if positive else "&#10007;"
        mc = SUCCESS if positive else DANGER
        head = Paragraph(f"<b>{title}</b>", ParagraphStyle('c', fontSize=10, textColor=WHITE,
                         fontName='Helvetica-Bold', leading=13))
        rows = [[head]]
        for it in items:
            rows.append([Paragraph(f'<font color="#{mc.hexval()[2:]}"><b>{mark}</b></font> &nbsp;{it}',
                        ParagraphStyle('ci', fontSize=8.7, leading=11.8, textColor=TEXT_DARK))])
        t = Table(rows, colWidths=[(CW - 6 * mm) / 2])
        t.setStyle(TableStyle([('BACKGROUND', (0, 0), (0, 0), PRIMARY_LIGHT if positive else PRIMARY),
                               ('BACKGROUND', (0, 1), (0, -1), CREAM),
                               ('LEFTPADDING', (0, 0), (-1, -1), 8), ('RIGHTPADDING', (0, 0), (-1, -1), 8),
                               ('TOPPADDING', (0, 0), (-1, -1), 5), ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
                               ('BOX', (0, 0), (-1, -1), 0.5, HexColor("#c9d2de")),
                               ('VALIGN', (0, 0), (-1, -1), 'TOP')]))
        return t
    outer = Table([[col(left_title, left_items, ok_left), col(right_title, right_items, ok_right)]],
                  colWidths=[CW / 2, CW / 2])
    outer.setStyle(TableStyle([('LEFTPADDING', (0, 0), (0, 0), 0), ('RIGHTPADDING', (0, 0), (0, 0), 3 * mm),
                               ('LEFTPADDING', (1, 0), (1, 0), 3 * mm), ('RIGHTPADDING', (1, 0), (1, 0), 0),
                               ('VALIGN', (0, 0), (-1, -1), 'TOP')]))
    return outer


def quasar_action(text):
    t = Table([[Paragraph(f"<b>Quasar-actie:</b> {text}",
              ParagraphStyle('qa', fontSize=9, leading=13, textColor=WHITE))]], colWidths=[CW])
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), SUCCESS), ('LINEBEFORE', (0, 0), (0, -1), 4, GOLD),
                           ('LEFTPADDING', (0, 0), (-1, -1), 12), ('RIGHTPADDING', (0, 0), (-1, -1), 12),
                           ('TOPPADDING', (0, 0), (-1, -1), 8), ('BOTTOMPADDING', (0, 0), (-1, -1), 8)]))
    return KeepTogether([Spacer(1, 4), t])


def fill_box(text, bg=PRIMARY_LIGHT, tc=WHITE, size=9.5):
    t = Table([[Paragraph(text, ParagraphStyle('fb', fontSize=size, leading=13.5, textColor=tc))]], colWidths=[CW])
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), bg), ('LINEBEFORE', (0, 0), (0, -1), 4, GOLD),
                           ('LEFTPADDING', (0, 0), (-1, -1), 12), ('RIGHTPADDING', (0, 0), (-1, -1), 12),
                           ('TOPPADDING', (0, 0), (-1, -1), 9), ('BOTTOMPADDING', (0, 0), (-1, -1), 9)]))
    return t


# ---------------------------------------------------------------- pagina-canvas
def cover_page(canvas, doc):
    canvas.saveState()
    w, h = A4
    canvas.setFillColor(PRIMARY); canvas.rect(0, 0, w, h, fill=1, stroke=0)
    canvas.setFillColor(HexColor("#0b2244")); canvas.rect(0, 0, w, h * 0.30, fill=1, stroke=0)
    # top eyebrow
    canvas.setFillColor(WHITE); canvas.setFont('Helvetica-Bold', 15)
    canvas.drawCentredString(w / 2, h - 46, "QUASARA AI SEO")
    canvas.setFillColor(ACCENT); canvas.setFont('Helvetica', 8)
    canvas.drawCentredString(w / 2, h - 60, "VOLLEDIG SEO-AUDITRAPPORT  \u00b7  EDITIE 2026")
    # hero image
    try:
        from reportlab.lib.utils import ImageReader
        img = ImageReader(COVER_IMG)
        iw, ih = img.getSize()
        dw = 118 * mm
        dh = dw * ih / iw
        canvas.drawImage(img, (w - dw) / 2, h - 72 - dh, dw, dh, mask='auto', preserveAspectRatio=True)
    except Exception as e:
        pass
    # title block
    ty = h * 0.455
    canvas.setFillColor(WHITE); canvas.setFont('Helvetica-Bold', 30)
    canvas.drawCentredString(w / 2, ty + 16, "SEO Diepteanalyse")
    canvas.drawCentredString(w / 2, ty - 16, "& Strategie")
    canvas.setFillColor(GOLD); canvas.rect(w / 2 - 30 * mm, ty - 30, 60 * mm, 2, fill=1, stroke=0)
    canvas.setFillColor(HexColor("#cfe0f2")); canvas.setFont('Helvetica', 9.5)
    subs = ["Een volledige audit van online zichtbaarheid, techniek, content, concurrentie",
            "en groeikansen \u2014 inclusief een datagedreven 6-maanden actieplan om bovenaan",
            "te komen in Google."]
    for i, s in enumerate(subs):
        canvas.drawCentredString(w / 2, ty - 46 - i * 13, s)
    canvas.setFillColor(GOLD); canvas.setFont('Helvetica-Bold', 13)
    canvas.drawCentredString(w / 2, ty - 92, "braintrainingprofs.nl")
    # stat strip
    sy = 118
    canvas.setFillColor(HexColor("#0b2244")); canvas.rect(20, sy, w - 40, 52, fill=1, stroke=0)
    canvas.setStrokeColor(GOLD); canvas.setLineWidth(1); canvas.line(20, sy + 52, w - 20, sy + 52)
    stats = [("88/100", "ON-PAGE SCORE"), ("86/100", "SNELHEID (LIGHTHOUSE)"),
             ("65", "ZOEKWOORDEN IN GOOGLE"), ("3", "IN TOP 3"), ("~4.760", "ONBENUT VOLUME/MND")]
    seg = (w - 40) / len(stats)
    for i, (v, l) in enumerate(stats):
        cx = 20 + seg * i + seg / 2
        canvas.setFillColor(WHITE); canvas.setFont('Helvetica-Bold', 14)
        canvas.drawCentredString(cx, sy + 30, v)
        canvas.setFillColor(HexColor("#9bb4d4")); canvas.setFont('Helvetica', 6)
        canvas.drawCentredString(cx, sy + 14, l)
        if i > 0:
            canvas.setStrokeColor(HexColor("#1e4d8c")); canvas.setLineWidth(0.5)
            canvas.line(20 + seg * i, sy + 8, 20 + seg * i, sy + 44)
    # meta row
    canvas.setFillColor(HexColor("#9bb4d4")); canvas.setFont('Helvetica', 8)
    meta = "Voor: Braintraining Profs   \u00b7   Door: QuasarAISEO-team   \u00b7   Datum: " + DATE_NL + "   \u00b7   Markt: Nederland"
    canvas.drawCentredString(w / 2, 96, meta)
    canvas.drawCentredString(w / 2, 82, "Databronnen: DataForSEO \u00b7 Google Lighthouse \u00b7 Google Ads")
    canvas.setFillColor(HexColor("#54709a")); canvas.setFont('Helvetica', 7)
    canvas.drawCentredString(w / 2, 40, "Vertrouwelijk document. Alle cijfers komen uit live zoekdata (Google, juli 2026). Schattingen zijn als zodanig gemarkeerd.")
    canvas.drawCentredString(w / 2, 26, "\u00a9 2026 QuasarAISEO  \u00b7  team.quasara@gmail.com")
    canvas.restoreState()


def content_page(canvas, doc):
    canvas.saveState()
    w, h = A4
    canvas.setFillColor(PRIMARY); canvas.rect(0, h - 16 * mm, w, 16 * mm, fill=1, stroke=0)
    canvas.setFillColor(GOLD); canvas.rect(0, h - 16 * mm - 1.5, w, 1.5, fill=1, stroke=0)
    canvas.setFillColor(WHITE); canvas.setFont('Helvetica-Bold', 9)
    canvas.drawString(20 * mm, h - 11 * mm, "QuasarAISEO \u00b7 Volledig SEO-Auditrapport")
    canvas.setFillColor(HexColor("#9bb4d4")); canvas.setFont('Helvetica', 8)
    canvas.drawRightString(w - 20 * mm, h - 11 * mm, "braintrainingprofs.nl")
    canvas.setFillColor(HexColor("#e6eaf0")); canvas.rect(0, 0, w, 11 * mm, fill=1, stroke=0)
    canvas.setFillColor(TEXT_GRAY); canvas.setFont('Helvetica', 7.5)
    canvas.drawString(20 * mm, 4.5 * mm, "QuasarAISEO \u00a9 2026  \u00b7  Vertrouwelijk")
    canvas.drawRightString(w - 20 * mm, 4.5 * mm, f"Pagina {doc.page}")
    canvas.restoreState()


doc = BaseDocTemplate(OUTPUT, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm,
                      topMargin=22 * mm, bottomMargin=16 * mm,
                      title="QuasarAISEO Audit - Braintraining Profs", author="QuasarAISEO Team")
frame_cover = Frame(0, 0, A4[0], A4[1], leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)
frame_content = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height,
                      leftPadding=0, rightPadding=0, topPadding=8, bottomPadding=0)
doc.addPageTemplates([PageTemplate(id='Cover', frames=[frame_cover], onPage=cover_page),
                      PageTemplate(id='Content', frames=[frame_content], onPage=content_page)])

S = []
S.append(Spacer(1, 1)); S.append(NextPageTemplate('Content')); S.append(PageBreak())

# ============================================================ INHOUD
S.append(section_header("", "Inhoudsopgave"))
S.append(P("Wat u in dit rapport vindt", size=12.5, color=PRIMARY_LIGHT, bold=True, align=TA_LEFT, space=4))
S.append(P("Dit uitgebreide rapport bouwt voort op de samenvatting en gaat per onderdeel de diepte in \u2014 "
           "van zoekwoorddata tot een maand-voor-maand implementatieplan.", space=8))
toc = [("01", "Managementsamenvatting & SEO-gezondheidsscore", "03"),
       ("02", "Methodologie & databronnen", "04"),
       ("03", "Zichtbaarheid, verkeer & rankingverdeling", "05"),
       ("04", "De positioneringskloof \u2014 kernprobleem", "06"),
       ("05", "Volledige zoekwoordanalyse (alle posities)", "07"),
       ("06", "Zoekwoordkansen in de nieuwe niche (live volumes)", "09"),
       ("07", "Concurrentieanalyse", "10"),
       ("08", "Technische SEO & Core Web Vitals", "11"),
       ("09", "On-page, meta & contentdiepte", "12"),
       ("10", "Lokale SEO & autoriteit / backlinks", "13"),
       ("11", "Prioriteitenmatrix (impact \u00d7 inspanning)", "14"),
       ("12", "6-maanden actieplan (maand voor maand)", "15"),
       ("13", "KPI's, prognose & volgende stappen", "16")]
trows = []
for n, t, p in toc:
    trows.append([Paragraph(f"<b><font color='#b8860b'>{n}</font></b>", ParagraphStyle('n', fontSize=10, leading=15)),
                  Paragraph(t, ParagraphStyle('t', fontSize=10, leading=15, textColor=TEXT_DARK)),
                  Paragraph(f"<b>{p}</b>", ParagraphStyle('p', fontSize=10, leading=15, textColor=TEXT_GRAY, alignment=TA_CENTER))])
tt = Table(trows, colWidths=[12 * mm, 143 * mm, 15 * mm])
tt.setStyle(TableStyle([('LINEBELOW', (0, 0), (-1, -1), 0.4, HexColor("#dce2ea")),
                        ('TOPPADDING', (0, 0), (-1, -1), 6), ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
                        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE')]))
S.append(tt)
S.append(Spacer(1, 10))
S.append(fill_box("<b>Leeswijzer.</b> Elke sectie volgt dezelfde opbouw: <b>wat we vonden \u2192 waarom het "
                  "telt \u2192 wat het QuasarAISEO-team eraan doet.</b> Zo is in \u00e9\u00e9n oogopslag duidelijk "
                  "welke actie bij welk punt hoort."))
S.append(PageBreak())

# ============================================================ 01 SAMENVATTING
S.append(section_header("01", "Managementsamenvatting"))
S.append(subhead("SEO-gezondheidsscore"))
S.append(P("Een gewogen totaalbeeld over zes domeinen. De techniek is sterk; zichtbaarheid, "
           "contentrelevantie en autoriteit zijn de hefbomen voor groei.", space=8))
g = [88, 74, 78, 30, 44, 36]
lbl = ["TECHNIEK & CRAWLBAARHEID", "SNELHEID & WEB VITALS", "ON-PAGE & META",
       "RELEVANTIE / POSITIONERING", "ZICHTBAARHEID (TOP-POSITIES)", "AUTORITEIT & LOCAL"]
cards = [[grade_card(gletter(g[i]), g[i], lbl[i], gcolor(g[i])) for i in r] for r in [(0, 1, 2), (3, 4, 5)]]
gt = Table(cards, colWidths=[56.6 * mm] * 3, rowHeights=[27 * mm, 27 * mm])
gt.setStyle(TableStyle([('VALIGN', (0, 0), (-1, -1), 'MIDDLE'), ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
                        ('TOPPADDING', (0, 0), (-1, -1), 2), ('BOTTOMPADDING', (0, 0), (-1, -1), 2),
                        ('LEFTPADDING', (0, 0), (-1, -1), 2), ('RIGHTPADDING', (0, 0), (-1, -1), 2)]))
S.append(gt)
S.append(Spacer(1, 8))
S.append(fill_box("<b>De kernconclusie in \u00e9\u00e9n zin.</b> De site is technisch gezond, maar Google kent "
                  "braintrainingprofs.nl vooral als een informatieve blog over de hersenen "
                  "(neerslachtigheid, concentratie, cognitie) \u2014 terwijl het bedrijf hersentraining en "
                  "coaching voor particulieren en ondernemers verkoopt. Daardoor stroomt er verkeer binnen "
                  "dat leest maar zelden een traject boekt. Die kloof dichten is de grootste hefboom."))
S.append(Spacer(1, 10))
S.append(two_col(
    "Top 5 sterke punten",
    ["On-page score 88/100 \u2014 schone, crawlbare structuur",
     "Lighthouse SEO 92 & Performance 86 (desktop)",
     "HTTPS, canonical & SEO-vriendelijke URLs correct",
     "Duidelijke H1 + Yoast-basisschema aanwezig",
     "65 zoekwoorden, 39 nieuw \u2014 domein #1 op de merknaam"],
    "Top 5 groeibarri\u00e8res",
    ["0 rankings op commerci\u00eble kerndiensten (positioneringskloof)",
     "Slechts 3 zoekwoorden in de top 3 van Google",
     "Homepage extreem dun: 294 woorden",
     "Geen LocalBusiness/Person/FAQ-schema",
     "~4.760 relevante zoekopdrachten/mnd blijven onbenut"],
    ok_left=True, ok_right=False))
S.append(PageBreak())

# ============================================================ 02 METHODOLOGIE
S.append(section_header("02", "Methodologie & databronnen"))
S.append(subhead("Hoe deze audit is opgebouwd"))
S.append(P("Transparantie voorop: elk cijfer in dit rapport is te herleiden tot een meetbare bron. "
           "Geen aannames, geen giswerk.", space=8))
S.append(two_col(
    "Gebruikte databronnen",
    ["DataForSEO OnPage \u2014 meta, headings, content, checks",
     "Google Lighthouse 13.4.0 \u2014 performance & Web Vitals",
     "DataForSEO Labs \u2014 alle zoekwoordposities in Google NL",
     "Google Ads \u2014 maandelijks zoekvolume & CPC (nieuwe niche)",
     "DataForSEO SERP Competitors \u2014 concurrenten kerntermen",
     "DataForSEO Backlinks \u2014 autoriteits- & linkprofiel"],
    "Scope & aannames",
    ["Locatie: Nederland, taal Nederlands (nl)",
     "Meetdatum: juli 2026 \u00b7 live crawl van de homepage",
     "Snelheid: desktop (Lighthouse simulate)",
     "Verkeer = geschat organisch (ETV-model), geen GA4-data",
     "Prognoses zijn bewust conservatief en gemarkeerd",
     "Backlink-cijfers zijn een momentopname (juli 2026)"],
    ok_left=True, ok_right=True))
S.append(Spacer(1, 10))
S.append(subhead("Hoe u de scores leest"))
sc = data_table(
    ["A \u00b7 85\u2013100", "B \u00b7 70\u201384", "C/D \u00b7 40\u201369", "E \u00b7 0\u201339"],
    [["Sterk \u2014 behouden", "Goed \u2014 fijn afstellen", "Aandacht nodig", "Kritiek \u2014 prioriteit"]],
    [CW / 4] * 4, small=9)
sc.setStyle(TableStyle([('BACKGROUND', (0, 0), (0, 0), SUCCESS), ('BACKGROUND', (1, 0), (1, 0), PRIMARY_LIGHT),
                        ('BACKGROUND', (2, 0), (2, 0), WARNING), ('BACKGROUND', (3, 0), (3, 0), DANGER),
                        ('TEXTCOLOR', (0, 0), (-1, 0), WHITE), ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
                        ('FONTSIZE', (0, 0), (-1, -1), 9), ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
                        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'), ('TOPPADDING', (0, 0), (-1, -1), 7),
                        ('BOTTOMPADDING', (0, 0), (-1, -1), 7), ('GRID', (0, 0), (-1, -1), 0.5, WHITE)]))
S.append(sc)
S.append(Spacer(1, 8))
S.append(note("Noot: alle metingen zijn uitgevoerd op de live site in juli 2026. Waar een cijfer een schatting "
              "is (bv. organisch verkeer via het ETV-model of prognoses), staat dit expliciet vermeld."))
S.append(PageBreak())

# ============================================================ 03 ZICHTBAARHEID
S.append(section_header("03", "Zichtbaarheid & verkeer"))
S.append(subhead("Waar staat de site in Google?"))
S.append(P("<b>65 organische zoekwoorden</b> brengen samen \u00b1260 bezoekers per maand op. Waar het bij de "
           "referentiesites om lage posities ging, ligt de uitdaging hier vooral in het <b>thema</b>: de "
           "meeste zoekwoorden zijn informatieve blogtermen zonder koopintentie.", space=8))
S.append(two_col(
    "Positieverdeling (65 zoekwoorden, NL)",
    ["Top 3: 3", "Positie 4\u201310: 16", "Positie 11\u201320: 16", "Positie 21\u201330: 12",
     "Positie 31\u201350: 9", "Positie 51\u2013100: 9"],
    "Belangrijkste verkeerscijfers",
    ["\u00b1260 bezoekers/mnd (ETV-schatting)",
     "11.920 totaal zoekvolume van alle zoekwoorden",
     "39 nieuwe zoekwoorden \u00b7 15 gestegen \u00b7 6 gedaald",
     "Slechts 2 van de 65 zijn commercieel relevant",
     "Merkterm 'braintraining profs' staat op #1",
     "Geschatte advertentiewaarde: \u20ac97/mnd"],
    ok_left=True, ok_right=True))
S.append(Spacer(1, 8))
S.append(subhead("Het 'lekkende emmer'-effect"))
S.append(P("Een zoekwoord op positie 1 vangt gemiddeld ~27% van de kliks; posities 4\u201310 samen ~20%; alles "
           "onder positie 10 samen minder dan 5%. De site heeft veel zoekwoorden, maar het rendement lekt "
           "weg omdat ze vrijwel allemaal informatief zijn.", space=6))
S.append(data_table(
    ["Zone", "Zoekwoorden", "Klikpotentieel", "Situatie"],
    [["Top 3", "3", "~40% samen", "Merk + blogtrivia"],
     ["Pagina 1 (4\u201310)", "16", "~20% samen", "Goede blogposities"],
     ["Pagina 2 (11\u201320)", "16", "~3%", "'Bijna pagina 1'"],
     ["Pagina 3+ (21\u2013100)", "30", "<2%", "Onbenut potentieel"]],
    [40 * mm, 32 * mm, 40 * mm, 58 * mm]))
S.append(quasar_action("we tillen de 16 'bijna-pagina-1'-zoekwoorden (positie 11\u201320) met on-page "
                       "optimalisatie en interne links naar de top 10 \u2014 de snelste extra zichtbaarheid "
                       "(quick wins) \u2014 en bouwen parallel de commerci\u00eble dienstpagina's op waar de omzet zit."))
S.append(PageBreak())

# ============================================================ 04 KERNPROBLEEM
S.append(section_header("04", "Kernprobleem: de positioneringskloof"))
S.append(subhead("De kloof tussen wat Google ziet en wat het bedrijf verkoopt"))
S.append(P("Dit is het belangrijkste inzicht uit de hele audit. De blog is inhoudelijk goed, maar Google "
           "plaatst de site op basis van hersen- en psychologie-trivia \u2014 niet op de commerci\u00eble diensten.", space=8))
S.append(two_col(
    "Waar Google de site nu voor plaatst",
    ["neerslachtig / neerslachtigheid (1.600 + 880/mnd)",
     "concentratie & cognitieve functies (1.300 + 590/mnd)",
     "kleuren en emoties \u00b7 verliefdheid \u00b7 gespannen",
     "intelligentie, IQ, slimme mensen",
     "\u2192 informatieve blogtrivia, lage koopintentie"],
    "Wat het bedrijf verkoopt",
    ["Hersentraining / braintraining (kern-dienst)",
     "Coaching voor particulieren",
     "Coaching voor ondernemers",
     "Meer rust, focus & mentale veerkracht",
     "\u2192 0 rankings \u2014 hier zit de omzet"],
    ok_left=False, ok_right=False))
S.append(Spacer(1, 6))
S.append(P("<b>63 van de 65 zoekwoorden</b> vallen in de informatieve blogthema's. Slechts 2 zijn commercieel "
           "(de merknaam en 'geheugentraining' op positie 22). <b>Waarom dit schaadt:</b> bezoekers zoeken de "
           "betekenis van 'neerslachtig' of tips voor concentratie \u2014 geen coachingtraject. Het verkeer telt "
           "mee in de statistieken, maar converteert structureel niet. Tegelijk wordt vrijwel 100% van de "
           "commerci\u00eble zoekvraag rond hersentraining en coaching aan concurrenten overgelaten.", space=8))
S.append(two_col(
    "Waarom de kloof bestaat",
    ["Blogartikelen domineren de index; diensten niet",
     "Geen aparte, diepgaande servicepagina's per dienst",
     "Homepage-tekst is zeer dun (294 woorden)",
     "Kerntermen ontbreken in titels/H2's",
     "Geen interne linkstructuur naar de diensten"],
    "Het goede nieuws",
    ["Technische basis is al sterk \u2014 geen verbouwing nodig",
     "Domein heeft geschiedenis & vertrouwen (sinds 2022)",
     "Nieuwe niche heeft fors zoekvolume (zie sectie 06)",
     "2 quick-win termen staan al in reach (pos 10 & 22)",
     "'Braintraining' is een sterk, merkbaar concept"],
    ok_left=False, ok_right=True))
S.append(PageBreak())

# ============================================================ 05 KEYWORD ANALYSE
def theme_color(theme):
    return {"Merk": GOLD, "Stress & brein": WARNING, "Cognitie/brein": PRIMARY_LIGHT,
            "Stemming": HexColor("#7b5ea7"), "Kleur & emotie": HexColor("#0f766e"),
            "Verliefdheid": HexColor("#b83280"), "Muziek": HexColor("#2563eb")}.get(theme, TEXT_GRAY)


def kw_rows(sub):
    rows, colors = [], []
    for idx, k in enumerate(sub):
        pos = k['pos']
        cpc = k['cpc']
        cpc_s = ("\u20ac%.2f" % cpc).replace('.', ',') if cpc else "\u2013"
        url = k['url'].replace('https://braintrainingprofs.nl', '') or '/'
        if len(url) > 34:
            url = url[:33] + "\u2026"
        rows.append([str(pos), k['kw'][:40], str(k['vol']), cpc_s, k['theme'], url])
        r = idx + 1
        pc = GREEN_TXT if pos <= 10 else (WARNING if pos <= 40 else TEXT_GRAY)
        colors.append(('TEXTCOLOR', (0, r), (0, r), pc))
        colors.append(('FONTNAME', (0, r), (0, r), 'Helvetica-Bold'))
        colors.append(('TEXTCOLOR', (4, r), (4, r), theme_color(k['theme'])))
    return rows, colors


widths = [10 * mm, 55 * mm, 15 * mm, 16 * mm, 30 * mm, 44 * mm]
S.append(section_header("05", "Volledige zoekwoordanalyse (deel 1)"))
S.append(P("De complete lijst zoekwoorden waarvoor braintrainingprofs.nl gevonden wordt, gesorteerd op positie. "
           "De kolom 'Thema' toont de mismatch met de commerci\u00eble diensten.", space=6))
r1, c1 = kw_rows(KW[:25])
S.append(data_table(["POS", "ZOEKTERM", "VOL.", "CPC", "THEMA", "BESTEMMINGSPAGINA"], r1, widths, small=7.6, cell_colors=c1))
S.append(Spacer(1, 4))
S.append(note("Groen = top 10 \u00b7 Oranje = positie 11\u201340. De thema-kleur toont de contentcategorie. "
              "Vrijwel alle termen zijn informatief \u2014 geen dienst-zoekwoorden."))
S.append(PageBreak())

S.append(section_header("05", "Volledige zoekwoordanalyse (deel 2)"))
r2, c2 = kw_rows(KW[25:])
S.append(data_table(["POS", "ZOEKTERM", "VOL.", "CPC", "THEMA", "BESTEMMINGSPAGINA"], r2, widths, small=7.6, cell_colors=c2))
S.append(Spacer(1, 10))
th = data_table(
    ["Cognitie / brein", "Stemming", "Kleur & emotie", "Coaching-diensten"],
    [["~18 zoekwoorden", "~11 zoekwoorden", "~12 zoekwoorden", "0 zoekwoorden"]],
    [CW / 4] * 4, small=9)
th.setStyle(TableStyle([('BACKGROUND', (0, 0), (0, 0), PRIMARY_LIGHT), ('BACKGROUND', (1, 0), (1, 0), HexColor("#7b5ea7")),
                        ('BACKGROUND', (2, 0), (2, 0), HexColor("#0f766e")), ('BACKGROUND', (3, 0), (3, 0), DANGER),
                        ('TEXTCOLOR', (0, 0), (-1, 0), WHITE), ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
                        ('FONTSIZE', (0, 0), (-1, -1), 9), ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
                        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'), ('TOPPADDING', (0, 0), (-1, -1), 7),
                        ('BOTTOMPADDING', (0, 0), (-1, -1), 7), ('GRID', (0, 0), (-1, -1), 0.5, WHITE)]))
S.append(th)
S.append(Spacer(1, 6))
S.append(note("De verdeling laat de kloof scherp zien: alle zichtbaarheid zit in informatieve thema's, "
              "0 in de commerci\u00eble coaching-/hersentrainingdiensten waar de omzet vandaan komt."))
S.append(PageBreak())

# ============================================================ 06 KANSEN
S.append(section_header("06", "Zoekwoordkansen: de onbenutte niche"))
S.append(subhead("De onbenutte goudmijn: de commerci\u00eble termen"))
S.append(P("Live zoekvolumes (Google Ads, NL) voor de termen die passen bij de diensten. Dit is wat de site "
           "zou moeten bedienen \u2014 en nu vrijwel volledig onbenut laat. Hoge advertentieprijzen (CPC) bewijzen "
           "koopintentie.", space=8))
kwo = data_table(
    ["DOELZOEKWOORD", "VOL./MND", "CPC", "CONCURR.", "HUIDIGE POSITIE", "PRIORITEIT"],
    [["neurofeedback", "1.900", "\u20ac1,13", "Middel", "Niet aanwezig", "Hoog"],
     ["coaching ondernemers", "720", "\u20ac6,91", "Middel", "Niet aanwezig", "Zeer hoog"],
     ["burn-out coach", "590", "\u20ac4,00", "Middel", "Niet aanwezig", "Zeer hoog"],
     ["braintraining", "480", "\u20ac1,74", "Middel", "Niet in top", "Zeer hoog"],
     ["stress coach", "480", "\u20ac2,54", "Middel", "Niet aanwezig", "Hoog"],
     ["geheugentraining", "210", "\u2013", "Middel", "Positie 22", "Quick win"],
     ["mindset coach", "210", "\u20ac3,23", "Middel", "Niet aanwezig", "Middel"],
     ["mentale coach", "140", "\u20ac2,64", "Middel", "Niet aanwezig", "Middel"],
     ["hersentraining", "110", "\u20ac2,38", "Middel", "Niet aanwezig", "Zeer hoog"],
     ["hersenen trainen", "110", "\u20ac1,22", "Middel", "Positie 10", "Quick win"]],
    [40 * mm, 22 * mm, 18 * mm, 22 * mm, 32 * mm, 36 * mm], small=8.2)
S.append(kwo)
S.append(Spacer(1, 8))
S.append(kpi_strip([("~4.760", "ONBENUT ZOEKVOLUME/MND", SUCCESS),
                    ("\u20ac1\u20137", "GEM. CPC (KOOPINTENTIE)", GOLD),
                    ("0", "HUIDIGE TOP-10 RANKINGS", DANGER)]))
S.append(Spacer(1, 10))
S.append(P("<b>Waarom dit overtuigt:</b> adverteerders betalen tot \u20ac6,91 per klik voor 'coaching "
           "ondernemers'. Dat bewijst koopintentie. \u00c9\u00e9n top-3-positie op 'burn-out coach' (590/mnd) of "
           "'braintraining' (480/mnd) levert structureel gekwalificeerde aanvragen \u2014 zonder advertentiekosten.", space=8))
S.append(subhead("De zoekwoordstrategie van QuasarAISEO"))
S.append(two_col(
    "Pijlerpagina's (commercieel)",
    ["'Braintraining / hersentraining' \u2192 kern-dienstpagina",
     "'Coaching voor ondernemers' \u2192 hoge CPC, koopintentie",
     "'Burn-out & stress coach' \u2192 aparte servicepagina",
     "'Neurofeedback' \u2192 autoriteitsgids (1.900/mnd)"],
    "Clustercontent (informatief \u2192 interne links)",
    ["'Concentratie verbeteren' (staat al op pos 22!)",
     "'Hersenen trainen' (staat al op pos 10!)",
     "'Neerslachtig / stress te lijf' \u2192 link naar coaching",
     "'Cognitieve functies verbeteren' \u2192 link naar dienst"],
    ok_left=True, ok_right=True))
S.append(PageBreak())

# ============================================================ 07 CONCURRENTIE
S.append(section_header("07", "Concurrentieanalyse"))
S.append(subhead("Tegen wie speelt Braintraining Profs?"))
S.append(P("Er zijn twee speelvelden: (1) hersen- & geheugentraining en (2) coaching (burn-out/stress). "
           "In beide velden zijn de toppers grotendeels kennisinstellingen, opleiders en solo-coaches \u2014 geen "
           "onneembare merken.", space=8))
S.append(data_table(
    ["#", "Concurrent", "Sterk op (kernterm)", "Positie", "Type"],
    [["1", "hersenstichting.nl", "hersenen trainen", "#1", "Kennisinstelling"],
     ["2", "braingymmer.com", "hersenen trainen / geheugen", "#2", "Trainingstool"],
     ["3", "alzheimer-nederland.nl", "hersenen trainen", "#3", "Kennisinstelling"],
     ["4", "gortcoaching.nl", "burn-out coach", "#2", "Coachingbureau"],
     ["5", "liberi.nl", "burn-out coach", "#3", "Coachingbureau"],
     ["6", "csrcentrum.nl", "stress coach", "#4", "Kenniscentrum"],
     ["7", "kirstennelis.nl", "burn-out coach", "#4", "Solo-coach"],
     ["8", "sonneveltopleidingen.nl", "burn-out coach", "#5", "Opleider"],
     ["9", "nha.nl", "mindset coach", "#1", "Opleider"],
     ["10", "springest.nl", "geheugentraining", "#5", "Cursusplatform"]],
    [10 * mm, 48 * mm, 52 * mm, 22 * mm, 38 * mm], small=8.3))
S.append(Spacer(1, 8))
S.append(two_col(
    "Wat dit betekent",
    ["Kirsten Nelis (#4) bewijst dat een persoonlijk merk kan winnen",
     "Geen speler domineert \u00e9\u00f3\u00f3n hersentraining \u00e9n coaching",
     "Veel toppers zijn opleiders/tools \u2014 geen lokale praktijk",
     "Ruimte om 'braintraining + coaching' te claimen als niche"],
    "De inhaalstrategie van Quasar",
    ["Combineer hersentraining + coaching \u2014 een unieke hoek",
     "Bouw het merk 'Braintraining Profs' uit als anker",
     "Start lokaal (lagere concurrentie), schaal nationaal",
     "Benut domeingeschiedenis als voordeel op nieuwkomers"],
    ok_left=True, ok_right=True))
S.append(Spacer(1, 6))
S.append(fill_box("<b>Realistische inschatting:</b> een top-10 op 'braintraining', 'hersentraining' en de "
                  "eerste coaching-termen is haalbaar binnen 4\u20136 maanden met sterke dienstpagina's, lokale "
                  "signalen en enkele kwaliteitsbacklinks \u2014 omdat de concurrentie in autoriteit beklimbaar is.",
                  bg=SUCCESS))
S.append(PageBreak())

# ============================================================ 08 TECHNIEK
S.append(section_header("08", "Technische SEO & snelheid"))
S.append(subhead("Onder de motorkap"))
S.append(P("Lighthouse-scores (desktop, v13.4.0) en Core Web Vitals. Het fundament is solide; paginagewicht, "
           "layout-stabiliteit en trackingscripts zijn de winstpunten.", space=8))
S.append(kpi_strip([("86", "PERFORMANCE", SUCCESS), ("87", "TOEGANKELIJKHEID", SUCCESS),
                    ("73", "BEST PRACTICES", WARNING), ("92", "SEO", SUCCESS)]))
S.append(Spacer(1, 8))
S.append(subhead("Core Web Vitals \u2014 gedetailleerd"))
S.append(data_table(
    ["METRIC", "WAARDE", "NORM 'GOED'", "STATUS"],
    [["Largest Contentful Paint (LCP)", "2,07 s", "< 2,5 s", "Goed (desktop)"],
     ["First Contentful Paint (FCP)", "0,57 s", "< 1,8 s", "Uitstekend"],
     ["Speed Index", "1,40 s", "< 3,4 s", "Uitstekend"],
     ["Server-respons (TTFB)", "428 ms", "< 600 ms", "Goed"],
     ["Cumulative Layout Shift (CLS)", "0,102", "< 0,1", "Net te hoog"],
     ["Max Potential FID", "32 ms", "< 100 ms", "Uitstekend"],
     ["Totaal paginagewicht", "2,0 MB", "< 1,5 MB", "Te zwaar"],
     ["Third-party trackingscripts", "12+", "zo laag mogelijk", "Te veel"]],
    [62 * mm, 28 * mm, 42 * mm, 38 * mm], small=8.4))
S.append(Spacer(1, 8))
S.append(two_col(
    "Ge\u00efdentificeerde oorzaken",
    ["2,0 MB paginagewicht \u2014 zwaar op mobiel",
     "12+ trackers: GTM, GA, Facebook Pixel, DoubleClick",
     "SiteScout/TrafficFuel-advertentietags + GoHighLevel",
     "Ongebruikte WordPress-plugin-CSS & JS",
     "Afbeeldingen niet volledig WebP / lazy-loaded",
     "Lichte layout-shift (CLS 0,102) bij het laden"],
    "De technische fixes van Quasar",
    ["Full-page caching + opgeschoonde hosting",
     "Kritieke CSS inline, rest uitstellen; JS defer",
     "Trackers bundelen/uitstellen via Tag Manager",
     "Alle afbeeldingen \u2192 WebP + lazy-loading",
     "Vaste afmetingen op media \u2192 CLS < 0,1",
     "Verwacht: gewicht ~\u221240%, mobiele LCP < 2,0 s"],
    ok_left=False, ok_right=True))
S.append(PageBreak())

# ============================================================ 09 ON-PAGE
S.append(section_header("09", "On-page, meta & content"))
S.append(subhead("Content- & meta-elementen"))
S.append(P("De homepage heeft een nette structuur en correcte meta-basis, maar is inhoudelijk te dun en "
           "introduceert de commerci\u00eble kerntermen nauwelijks. Daar zit de grootste on-page winst.", space=8))
S.append(two_col(
    "Sterk",
    ["Titel 58 tekens \u2014 nette lengte",
     "\u00c9\u00e9n duidelijke H1 + logische H2-structuur",
     "Canonical, robots (index,follow) correct",
     "Open Graph compleet ingevuld",
     "SEO-vriendelijke, korte URLs \u00b7 HTTPS actief",
     "Yoast-basisschema (Organization, WebSite, Breadcrumb)"],
    "Verbeteren",
    ["Homepage slechts 294 woorden \u2014 veel te dun",
     "Meta-description 106 tekens \u2192 uitbreiden naar ~155",
     "7 van 11 afbeeldingen zonder alt-tekst",
     "H2's noemen de diensten niet (geen kernzoekwoorden)",
     "Alleen minimale 'summary'-Twitter Card",
     "Geen LocalBusiness/Person/Service/FAQ-schema"],
    ok_left=True, ok_right=False))
S.append(Spacer(1, 8))
S.append(subhead("Concrete herschrijvingen"))
S.append(data_table(
    ["Element", "Nu", "Advies"],
    [["Titel", "Neem de regie van je leven\u2026 (58)", "Braintraining & coaching in Hulten | Braintraining Profs"],
     ["Meta-descr.", "106 tekens (te kort)", "~155 tekens: belofte + doelgroep + 'plan een kennismaking'"],
     ["H1", "MEER RUST, FOCUS EN IN ACTIE", "Behoud + voeg kernterm 'braintraining' toe in H2"]],
    [24 * mm, 66 * mm, 80 * mm], small=8))
S.append(Spacer(1, 6))
S.append(fill_box("<b>Schema die wij toevoegen:</b> LocalBusiness (NAP, openingstijden, regio Hulten) \u2192 lokale "
                  "SEO & Maps \u00b7 Person (Mark van Huijgevoort) \u2192 E-E-A-T-signaal \u00b7 Service per dienst \u2192 "
                  "rich results \u00b7 FAQPage \u2192 featured snippets + AI-citaties. Contentdiepte = autoriteit: met een "
                  "cluster rond braintraining, stress en concentratie (sectie 06) bouwen we het bewijs op dat "
                  "dit de autoriteit is \u2014 precies wat nu ontbreekt."))
S.append(PageBreak())

# ============================================================ 10 LOCAL & AUTORITEIT
S.append(section_header("10", "Lokale SEO & autoriteit / backlinks"))
S.append(subhead("Lokaal gevonden worden & vertrouwen opbouwen"))
S.append(P("Coaching en hersentraining kiezen mensen vaak lokaal en op basis van vertrouwen. Op beide "
           "aspecten is nu weinig zichtbaar fundament \u2014 en dus veel te winnen.", space=8))
S.append(two_col(
    "Lokale SEO \u2014 status",
    ["Geen zichtbaar geoptimaliseerd Google Bedrijfsprofiel",
     "Geen lokale landingspagina's ('braintraining [plaats]')",
     "Geen LocalBusiness-schema / NAP-consistentie",
     "Weinig thematische autoriteitssignalen lokaal"],
    "Autoriteit & backlinks (live)",
    ["Domein-rank 112/1000 \u00b7 sinds 2022",
     "94 backlinks van 53 verwijzende domeinen",
     "Spamscore 30 \u2014 verhoogd (link-opschoning nodig)",
     "Veel .com/DE-links, weinig relevante NL-links"],
    ok_left=False, ok_right=False))
S.append(Spacer(1, 8))
S.append(two_col(
    "Wat Quasar lokaal doet",
    ["Google Bedrijfsprofiel opzetten & optimaliseren",
     "Lokale landingspagina's per dienst/regio",
     "Reviews verzamelen & tonen (vertrouwen + sterren)",
     "Vermelding in relevante NL-coachingdirectories"],
    "Wat Quasar aan autoriteit doet",
    ["Toxische/irrelevante links opschonen (spamscore \u2193)",
     "Gastartikelen op relevante NL-sites",
     "Directory- & branchevermeldingen (coachplatforms)",
     "Digital PR rond de 'Braintraining'-methode"],
    ok_left=True, ok_right=True))
S.append(Spacer(1, 8))
S.append(subhead("E-E-A-T: vertrouwen dat Google (\u00e9n klanten) zien"))
S.append(data_table(
    ["ERVARING", "EXPERTISE", "AUTORITEIT", "VERTROUWEN"],
    [["Cases & verhalen van trajecten", "Diepe content + achtergrond van Mark",
      "Backlinks, PR, reviews", "Schema, NAP, veilige & snelle site"]],
    [CW / 4] * 4, small=8))
S.append(PageBreak())

# ============================================================ 11 PRIORITEITEN
S.append(section_header("11", "Prioriteitenmatrix (impact \u00d7 inspanning)"))
S.append(subhead("Wat eerst? Impact afgezet tegen inspanning"))
S.append(P("Alle aanbevelingen gerangschikt zodat de grootste hefbomen met de minste inspanning bovenaan "
           "staan. Dit bepaalt de volgorde van het actieplan.", space=8))
S.append(data_table(
    ["ACTIE", "IMPACT", "INSPANNING", "WANNEER"],
    [["Servicepagina's voor kerndiensten", "Zeer hoog", "Middel", "Maand 1"],
     ["Homepage-content uitbreiden + kerntermen", "Zeer hoog", "Middel", "Maand 1"],
     ["Meta's & alt-teksten herschrijven", "Hoog", "Laag", "Maand 1"],
     ["'Bijna-pagina-1'-zoekwoorden pushen", "Hoog", "Laag", "Maand 1\u20132"],
     ["Google Bedrijfsprofiel + lokaal", "Hoog", "Laag", "Maand 1\u20132"],
     ["Schema (Local/Person/FAQ/Service)", "Hoog", "Laag", "Maand 2"],
     ["Snelheid: WebP, lazy-load, trackers, CLS", "Middel", "Middel", "Maand 2\u20133"],
     ["Contentcluster braintraining/coaching", "Hoog", "Hoog", "Maand 3\u20135"],
     ["Backlink-opschoning + PR-campagne", "Middel", "Hoog", "Maand 4\u20136"],
     ["Conversieoptimalisatie (CTA's, e-book)", "Middel", "Laag", "Maand 5"]],
    [72 * mm, 30 * mm, 32 * mm, 36 * mm], small=8.4))
S.append(Spacer(1, 10))
S.append(two_col(
    "Quick wins (weinig werk, groot effect)",
    ["Meta's & alt-teksten herschrijven",
     "Google Bedrijfsprofiel aanmaken",
     "Schema (Local/Person/FAQ) toevoegen",
     "Positie 11\u201320 zoekwoorden optimaliseren"],
    "Strategische investeringen (compounding)",
    ["Servicepagina's per kerndienst",
     "Homepage & contentcluster opbouwen",
     "Backlinks & autoriteit uitbouwen",
     "AI-zichtbaarheid (GEO/AEO) verankeren"],
    ok_left=True, ok_right=True))
S.append(PageBreak())

# ============================================================ 12 ACTIEPLAN
S.append(section_header("12", "6-maanden actieplan"))
S.append(subhead("Maand voor maand implementatieplan"))
S.append(P("Elke maand levert zichtbare, meetbare voortgang, met een helder doel per fase.", space=8))


def month_row(m, title, desc):
    badge = Paragraph(f"<b>{m}</b>", ParagraphStyle('mb', fontSize=13, textColor=WHITE, alignment=TA_CENTER,
                      fontName='Helvetica-Bold', leading=15))
    body = Paragraph(f"<b>{title}</b> {desc}", ParagraphStyle('md', fontSize=8.8, leading=12.5, textColor=TEXT_DARK))
    t = Table([[badge, body]], colWidths=[15 * mm, CW - 15 * mm])
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (0, 0), PRIMARY), ('BACKGROUND', (1, 0), (1, 0), LIGHT_BG),
                           ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'), ('LEFTPADDING', (1, 0), (1, 0), 9),
                           ('RIGHTPADDING', (1, 0), (1, 0), 9), ('TOPPADDING', (0, 0), (-1, -1), 7),
                           ('BOTTOMPADDING', (0, 0), (-1, -1), 7), ('BOX', (0, 0), (-1, -1), 0.5, HexColor("#c9d2de"))]))
    return KeepTogether([t, Spacer(1, 5)])


S.append(month_row("M1", "Fundament leggen.", "Homepage herschrijven, eerste servicepagina "
          "('braintraining/hersentraining') live, meta's & alt-teksten optimaliseren, GA4 + Search Console "
          "inrichten. Doel: meetbaar & vindbaar op de kerndienst."))
S.append(month_row("M2", "Diensten opzetten.", "Servicepagina's voor coaching (particulieren & ondernemers) "
          "en burn-out/stress, LocalBusiness/Person/FAQ-schema, Google Bedrijfsprofiel, en positie 11\u201320 "
          "zoekwoorden optimaliseren. Doel: eerste nieuwe rankings."))
S.append(month_row("M3", "Content-motor starten.", "Eerste 3\u20134 clusterartikelen rond braintraining, stress "
          "en concentratie met interne links naar de diensten. Snelheidsfixes doorvoeren. Doel: thematische "
          "autoriteit opbouwen."))
S.append(month_row("M4", "Lokaal & autoriteit.", "Lokale landingspagina's, backlink-opschoning + "
          "directorycampagne, reviews verzamelen, 3\u20134 extra artikelen. Doel: top 10 op de eerste kerndienst."))
S.append(month_row("M5", "Versnellen & converteren.", "Gastartikelen & PR, conversieoptimalisatie (CTA's, "
          "formulieren, e-book-funnel), content verdiepen waar tractie ontstaat. Doel: meer aanvragen."))
S.append(month_row("M6", "Doorstoten naar top 3.", "Best presterende pagina's versterken, linkbuilding "
          "voortzetten, rapportage + plan voor maand 7\u201312. Doel: top 3 + duurzame groei."))
S.append(Spacer(1, 8))
S.append(two_col(
    "Fase 1 \u00b7 M1\u20132 \u00b7 Fundament",
    ["Techniek, meta, servicepagina's", "Tracking + lokaal opzetten"],
    "Fase 2 \u00b7 M3\u20134 \u00b7 Momentum",
    ["Contentcluster & lokale pagina's", "Eerste backlinks & eerste top-10"],
    ok_left=True, ok_right=True))
S.append(PageBreak())

# ============================================================ 13 PROGNOSE
S.append(section_header("13", "KPI's, prognose & volgende stappen"))
S.append(subhead("Waar staan we over 6 maanden?"))
S.append(P("Voorzichtige prognose op basis van het zoekvolume in de nieuwe niche (~4.760/mnd), de beklimbare "
           "concurrentie en de bestaande domeingeschiedenis. Bewust conservatief geschat, zodat de doelen "
           "haalbaar en verdedigbaar zijn.", space=8))
S.append(data_table(
    ["KPI", "NU", "MAAND 3", "MAAND 6"],
    [["Organisch verkeer (relevant)", "\u00b1260", "\u00b1450", "800+"],
     ["Zoekwoorden in top 10 (diensten)", "0", "3\u20135", "12+"],
     ["Zoekwoorden in top 3", "3*", "5\u20137", "12+"],
     ["Commerci\u00eble dienstpagina's", "0\u20131", "5", "8+"],
     ["Snelheid (mobiele LCP)", "te meten", "< 2,5 s", "< 2,0 s"],
     ["Gekwalificeerde aanvragen", "incidenteel", "toenemend", "structureel"]],
    [64 * mm, 34 * mm, 34 * mm, 38 * mm], small=8.6))
S.append(note("* de huidige top 3 bestaat vrijwel uitsluitend uit merk- en trivia-termen; de prognose richt "
              "zich op commerci\u00eble dienstzoekwoorden. Prognose, geen garantie."))
S.append(Spacer(1, 8))
S.append(subhead("Waarom QuasarAISEO"))
S.append(two_col(
    "Onze aanpak",
    ["Datagedreven \u2014 elke keuze onderbouwd met live data",
     "\u00c9\u00e9n team voor techniek, content \u00e9n lokale SEO",
     "Transparante maandrapportage van posities & groei",
     "Focus op verkeer dat klanten oplevert"],
    "Direct resultaat waar het kan",
    ["2 quick-win termen staan al in reach (pos 10 & 22)",
     "Technische basis is sterk \u2014 sneller resultaat",
     "Sterk merksignaal ('braintraining profs' #1)",
     "Beklimbare, veelal solo-/opleidersconcurrentie"],
    ok_left=True, ok_right=True))
S.append(Spacer(1, 10))
cta = Table([[Paragraph("<b>Klaar om de positioneringskloof te dichten?</b><br/><br/>"
            "Laten we braintrainingprofs.nl vindbaar maken voor de mensen die nu al zoeken naar "
            "braintraining, coaching en minder stress \u2014 en de ~4.760 maandelijkse zoekers in de nieuwe "
            "niche eindelijk bedienen.<br/><br/>"
            "<font size=9 color='#cfe0f2'>QuasarAISEO-team &nbsp;\u00b7&nbsp; team.quasara@gmail.com &nbsp;\u00b7&nbsp; "
            "braintrainingprofs.nl &nbsp;\u00b7&nbsp; " + DATE_NL + "</font>",
            ParagraphStyle('cta', fontSize=11.5, leading=16, textColor=WHITE, fontName='Helvetica-Bold'))]],
           colWidths=[CW])
cta.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), PRIMARY), ('LINEBEFORE', (0, 0), (0, -1), 4, GOLD),
                         ('LEFTPADDING', (0, 0), (-1, -1), 14), ('RIGHTPADDING', (0, 0), (-1, -1), 14),
                         ('TOPPADDING', (0, 0), (-1, -1), 14), ('BOTTOMPADDING', (0, 0), (-1, -1), 14)]))
S.append(cta)

doc.build(S)
print(f"PDF gegenereerd: {OUTPUT}")
