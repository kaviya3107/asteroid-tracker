import os
from flask import Flask, render_template, jsonify, make_response
from datetime import datetime
import csv
import io
from fpdf import FPDF
from nasa_api import fetch_asteroids

app = Flask(__name__)

class AsteroidPDF(FPDF):
    def header(self):
        # Background Space Theme Border
        self.set_draw_color(0, 200, 255) # Cyan border
        self.set_line_width(0.5)
        self.line(10, 10, 200, 10)
        self.line(10, 10, 10, 287)
        self.line(200, 10, 200, 287)
        self.line(10, 287, 200, 287)

        # Title
        self.set_font('helvetica', 'B', 16)
        self.set_text_color(10, 10, 26) # Dark theme blue
        self.cell(0, 10, 'Asteroid Tracker & Risk Dashboard', border=0, align='C')
        self.ln(6)
        
        # Subtitle
        self.set_font('helvetica', 'I', 10)
        self.set_text_color(100, 100, 100)
        self.cell(0, 10, 'Near-Earth Object (NEO) Activity Report - NASA API Feed', border=0, align='C')
        self.ln(12)

    def footer(self):
        self.set_y(-15)
        self.set_font('helvetica', 'I', 8)
        self.set_text_color(120, 120, 120)
        self.cell(0, 10, f'Page {self.page_no()}/{{nb}} | Confidential & Automated Space Telemetry', border=0, align='C')

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/asteroids')
def api_asteroids():
    try:
        asteroids = fetch_asteroids()
        return jsonify(asteroids)
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/export/csv')
def export_csv():
    try:
        asteroids = fetch_asteroids()
    except Exception as e:
        return make_response(f"Error fetching asteroid data: {e}", 500)
        
    output = io.StringIO()
    writer = csv.writer(output)
    
    # Header
    writer.writerow([
        "Name", "Date", "Diameter (km)", "Speed (km/h)", 
        "Distance (km)", "Potentially Hazardous", "Visibility"
    ])
    
    for a in asteroids:
        writer.writerow([
            a['name'],
            a['date'],
            a['diameter_km'],
            a['speed_kmh'],
            a['distance_km'],
            "TRUE" if a['hazardous'] else "FALSE",
            a['visibility']
        ])
        
    response = make_response(output.getvalue())
    response.headers["Content-Disposition"] = f"attachment; filename=asteroids_report_{datetime.now().strftime('%Y%m%d')}.csv"
    response.headers["Content-type"] = "text/csv"
    return response

@app.route('/export/pdf')
def export_pdf():
    try:
        asteroids = fetch_asteroids()
    except Exception as e:
        return make_response(f"Error fetching asteroid data: {e}", 500)

    pdf = AsteroidPDF()
    pdf.alias_nb_pages()
    pdf.add_page()
    
    # Section: Summary Metrics Card
    pdf.set_fill_color(240, 248, 255) # Light Alice Blue background
    pdf.rect(15, 32, 180, 28, 'F')
    
    total_count = len(asteroids)
    hazard_count = sum(1 for a in asteroids if a['hazardous'])
    closest = asteroids[0] if asteroids else None
    closest_str = f"{closest['name']} ({closest['distance_km']:,} km)" if closest else "N/A"
    
    pdf.set_xy(18, 34)
    pdf.set_font('helvetica', 'B', 10)
    pdf.set_text_color(10, 10, 50)
    pdf.cell(0, 5, "SUMMARY REPORT METRICS", ln=1)
    
    pdf.set_xy(18, 42)
    pdf.set_font('helvetica', '', 9)
    pdf.set_text_color(50, 50, 50)
    pdf.cell(60, 5, f"Total Tracked Asteroids: {total_count}")
    pdf.cell(60, 5, f"Potentially Hazardous: {hazard_count}")
    
    pdf.set_xy(18, 49)
    pdf.cell(170, 5, f"Closest Approach Asteroid: {closest_str}")
    pdf.ln(12)
    
    # Table Header
    pdf.set_fill_color(10, 10, 26) # Dark Space Navy
    pdf.set_text_color(255, 255, 255) # White
    pdf.set_font('helvetica', 'B', 8)
    
    # Total A4 width: 210mm. Margin: 15mm each side -> Table width: 180mm.
    # Columns distribution: 
    # Name: 45mm, Date: 20mm, Diameter: 23mm, Speed: 25mm, Distance: 30mm, Hazard: 17mm, Visibility: 20mm
    # Sum: 45+20+23+25+30+17+20 = 180mm.
    cols = [
        ("Name", 45),
        ("Date", 20),
        ("Diameter (km)", 23),
        ("Speed (km/h)", 25),
        ("Distance (km)", 30),
        ("Hazard Status", 17),
        ("Visibility", 20)
    ]
    
    pdf.set_x(15)
    for col_name, width in cols:
        pdf.cell(width, 8, col_name, border=1, align='C', fill=True)
    pdf.ln(8)
    
    # Table Rows
    pdf.set_text_color(0, 0, 0)
    pdf.set_font('helvetica', '', 8)
    
    fill = False
    for a in asteroids:
        # Check if table would overflow the page and add new page if needed
        # Threshold: if current Y + row height > page height - footer margin
        if pdf.get_y() > 265:
            pdf.add_page()
            # Redraw Table Header
            pdf.set_fill_color(10, 10, 26)
            pdf.set_text_color(255, 255, 255)
            pdf.set_font('helvetica', 'B', 8)
            pdf.set_x(15)
            for col_name, width in cols:
                pdf.cell(width, 8, col_name, border=1, align='C', fill=True)
            pdf.ln(8)
            pdf.set_text_color(0, 0, 0)
            pdf.set_font('helvetica', '', 8)
            
        pdf.set_x(15)
        
        # Zebra striping
        if fill:
            pdf.set_fill_color(245, 247, 250)
        else:
            pdf.set_fill_color(255, 255, 255)
            
        # Draw cells
        # Name (Encoded defensively to latin-1 to prevent UnicodeEncodeError in fpdf2)
        safe_name = str(a['name']).encode('latin-1', 'replace').decode('latin-1')
        pdf.cell(cols[0][1], 7, safe_name, border=1, fill=True)
        # Date
        pdf.cell(cols[1][1], 7, str(a['date']), border=1, align='C', fill=True)
        # Diameter
        pdf.cell(cols[2][1], 7, f"{a['diameter_km']:.4f}", border=1, align='R', fill=True)
        # Speed
        pdf.cell(cols[3][1], 7, f"{a['speed_kmh']:,}", border=1, align='R', fill=True)
        # Distance
        pdf.cell(cols[4][1], 7, f"{a['distance_km']:,}", border=1, align='R', fill=True)
        
        # Hazard status (with red/green colors)
        if a['hazardous']:
            pdf.set_text_color(220, 20, 60) # Crimson Red
            pdf.set_font('helvetica', 'B', 8)
            hazard_txt = "HAZARDOUS"
        else:
            pdf.set_text_color(34, 139, 34) # Forest Green
            pdf.set_font('helvetica', '', 8)
            hazard_txt = "Safe"
            
        pdf.cell(cols[5][1], 7, hazard_txt, border=1, align='C', fill=True)
        
        # Reset color and font for next cells
        pdf.set_text_color(0, 0, 0)
        pdf.set_font('helvetica', '', 8)
        
        # Visibility
        pdf.cell(cols[6][1], 7, str(a['visibility']), border=1, align='C', fill=True)
        
        pdf.ln(7)
        fill = not fill
        
    pdf_bytes = bytes(pdf.output())
    
    response = make_response(pdf_bytes)
    response.headers["Content-Disposition"] = f"attachment; filename=asteroids_report_{datetime.now().strftime('%Y%m%d')}.pdf"
    response.headers["Content-type"] = "application/pdf"
    return response

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    debug = os.environ.get('FLASK_DEBUG', '0') == '1'
    app.run(host='0.0.0.0', port=port, debug=debug)
