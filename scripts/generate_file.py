#!/usr/bin/env python3
"""File generation script for Quasar AI agent.
Usage: python3 generate_file.py <type> <output_path> [json_args]

Types:
  pdf   - Convert AI-provided HTML to PDF (via WeasyPrint)
  docx  - Convert AI-provided HTML to DOCX (via python-docx)
  xlsx  - Create spreadsheet from 2D data array
  csv   - Create CSV from 2D data array
"""
import sys
import json
import os
import csv as csv_module
from datetime import datetime


PDF_TEMPLATE = """<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
@page {{
  size: A4;
  margin: 2cm 1.8cm;
  @bottom-center {{
    content: "Page " counter(page) " of " counter(pages);
    font-size: 9px;
    color: #999;
  }}
}}
body {{
  font-family: -apple-system, "Segoe UI", Arial, sans-serif;
  font-size: 13px;
  line-height: 1.6;
  color: #1a1a1a;
  margin: 0;
  padding: 0;
}}
</style>
</head>
<body>
{content}
</body>
</html>"""


def generate_pdf(path, args):
    try:
        from weasyprint import HTML
    except ImportError:
        return {"ok": False, "error": "WeasyPrint is not installed. Run: pip install weasyprint"}

    html_content = args.get("html", "")
    if not html_content.strip():
        return {"ok": False, "error": "No HTML content provided"}

    full_html = PDF_TEMPLATE.format(content=html_content)
    HTML(string=full_html).write_pdf(path)
    size = os.path.getsize(path)
    return {"ok": True, "path": path, "size": size, "size_human": format_size(size), "type": "pdf"}


def generate_docx(path, args):
    try:
        from docx import Document
    except ImportError:
        return {"ok": False, "error": "python-docx is not installed. Run: pip install python-docx"}

    import re
    doc = Document()
    html_content = args.get("html", "")
    if not html_content.strip():
        return {"ok": False, "error": "No HTML content provided"}

    lines = html_content.split("\n")
    i = 0
    while i < len(lines):
        line = lines[i].strip()
        if not line:
            i += 1
            continue

        h1 = re.match(r"<h1[^>]*>(.*?)</h1>", line, re.DOTALL | re.IGNORECASE)
        h2 = re.match(r"<h2[^>]*>(.*?)</h2>", line, re.DOTALL | re.IGNORECASE)
        h3 = re.match(r"<h3[^>]*>(.*?)</h3>", line, re.DOTALL | re.IGNORECASE)
        h4 = re.match(r"<h[4-6][^>]*>(.*?)</h[4-6]>", line, re.DOTALL | re.IGNORECASE)

        if h1:
            doc.add_heading(strip_tags(h1.group(1)), level=0)
        elif h2:
            doc.add_heading(strip_tags(h2.group(1)), level=1)
        elif h3:
            doc.add_heading(strip_tags(h3.group(1)), level=2)
        elif h4:
            doc.add_heading(strip_tags(h4.group(1)), level=3)
        elif line.startswith("<table"):
            table_html = line
            while i + 1 < len(lines) and "</table>" not in table_html:
                i += 1
                table_html += lines[i]
            parse_html_table(doc, table_html)
        elif line.startswith("<ul") or line.startswith("<ol"):
            list_html = line
            while i + 1 < len(lines) and ("</ul>" not in list_html and "</ol>" not in list_html):
                i += 1
                list_html += lines[i]
            parse_html_list(doc, list_html)
        elif line.startswith("<p") or line.startswith("<div"):
            text = strip_tags(line)
            if text.strip():
                doc.add_paragraph(text.strip())
        elif line.startswith("<hr"):
            doc.add_paragraph("-" * 50)
        elif not line.startswith("<"):
            text = strip_tags(line)
            if text.strip():
                doc.add_paragraph(text.strip())
        i += 1

    doc.save(path)
    size = os.path.getsize(path)
    return {"ok": True, "path": path, "size": size, "size_human": format_size(size), "type": "docx"}


def generate_xlsx(path, args):
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from openpyxl.utils import get_column_letter

    wb = Workbook()
    ws = wb.active
    ws.title = args.get("sheet_name", "Sheet1")

    header_font = Font(bold=True, color="FFFFFF", size=11)
    header_fill = PatternFill(start_color="1A1A2E", end_color="1A1A2E", fill_type="solid")
    thin_border = Border(
        left=Side(style="thin"), right=Side(style="thin"),
        top=Side(style="thin"), bottom=Side(style="thin")
    )

    data = args.get("data", [])
    if data:
        headers = data[0]
        for col, header in enumerate(headers, 1):
            cell = ws.cell(row=1, column=col, value=str(header))
            cell.font = header_font
            cell.fill = header_fill
            cell.alignment = Alignment(horizontal="left", vertical="center")
            cell.border = thin_border

        for row_idx, row in enumerate(data[1:], 2):
            for col_idx, value in enumerate(row, 1):
                cell = ws.cell(row=row_idx, column=col_idx, value=value)
                cell.border = thin_border
                cell.alignment = Alignment(horizontal="left")

        for col in range(1, len(headers) + 1):
            max_len = max(
                len(str(ws.cell(row=r, column=col).value or ""))
                for r in range(1, len(data) + 1)
            )
            ws.column_dimensions[get_column_letter(col)].width = min(max_len + 4, 50)

    wb.save(path)
    size = os.path.getsize(path)
    return {"ok": True, "path": path, "size": size, "size_human": format_size(size), "type": "xlsx"}


def generate_csv(path, args):
    data = args.get("data", [])
    with open(path, "w", newline="", encoding="utf-8") as f:
        writer = csv_module.writer(f)
        for row in data:
            writer.writerow(row)
    size = os.path.getsize(path)
    return {"ok": True, "path": path, "size": size, "size_human": format_size(size), "type": "csv"}


def strip_tags(html):
    import re
    html = re.sub(r"<br\s*/?>", "\n", html, flags=re.IGNORECASE)
    html = re.sub(r"</td>\s*<td", " | ", html, flags=re.IGNORECASE)
    html = re.sub(r"</tr>", "\n", html, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", html)
    text = text.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
    text = text.replace("&nbsp;", " ").replace("&quot;", '"').replace("&#39;", "'")
    return text.strip()


def parse_html_table(doc, html):
    import re
    rows = re.findall(r"<tr[^>]*>(.*?)</tr>", html, re.DOTALL | re.IGNORECASE)
    if not rows:
        return
    first_row_cells = re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", rows[0], re.DOTALL | re.IGNORECASE)
    num_cols = len(first_row_cells)
    if num_cols == 0:
        return
    table = doc.add_table(rows=len(rows), cols=num_cols)
    table.style = "Table Grid"
    for i, row_html in enumerate(rows):
        cells = re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", row_html, re.DOTALL | re.IGNORECASE)
        for j, cell_html in enumerate(cells):
            if j < num_cols:
                text = strip_tags(cell_html)
                table.rows[i].cells[j].text = text
                if i == 0:
                    for paragraph in table.rows[i].cells[j].paragraphs:
                        for run in paragraph.runs:
                            run.bold = True


def parse_html_list(doc, html):
    import re
    is_ordered = "<ol" in html.lower()
    items = re.findall(r"<li[^>]*>(.*?)</li>", html, re.DOTALL | re.IGNORECASE)
    for item in items:
        text = strip_tags(item)
        if text:
            if is_ordered:
                doc.add_paragraph(text, style="List Number")
            else:
                doc.add_paragraph(text, style="List Bullet")


def format_size(size):
    if size < 1024:
        return f"{size} B"
    elif size < 1024 * 1024:
        return f"{size / 1024:.1f} KB"
    else:
        return f"{size / 1024 / 1024:.1f} MB"


def main():
    if len(sys.argv) < 3:
        print(json.dumps({"ok": False, "error": "Usage: generate_file.py <type> <output_path> [json_args]"}))
        sys.exit(1)

    file_type = sys.argv[1]
    output_path = sys.argv[2]
    args = json.loads(sys.argv[3]) if len(sys.argv) > 3 else {}

    os.makedirs(os.path.dirname(output_path), exist_ok=True)

    handlers = {"pdf": generate_pdf, "docx": generate_docx, "xlsx": generate_xlsx, "csv": generate_csv}
    handler = handlers.get(file_type)
    if not handler:
        print(json.dumps({"ok": False, "error": f"Unknown type: {file_type}"}))
        sys.exit(1)

    try:
        result = handler(output_path, args)
        print(json.dumps(result))
    except Exception as e:
        print(json.dumps({"ok": False, "error": str(e)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
