// Package report writes what the console shows as files: PDF for reading,
// XLSX and CSV for working with it.
package report

import (
	"archive/zip"
	"bytes"
	_ "embed"
	"encoding/csv"
	"encoding/xml"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"codeberg.org/go-pdf/fpdf"
)

//go:embed assets/regular.ttf
var regular []byte

//go:embed assets/semibold.ttf
var semibold []byte

//go:embed assets/logo.png
var logo []byte

// Column of a table. Width is its share of the page.
type Column struct {
	Name  string
	Width float64
	Right bool
}

// Table is one section.
type Table struct {
	Title, Note string
	Columns     []Column
	Rows        [][]any
}

// Fact is one number at the top.
type Fact struct{ Label, Value string }

// Doc is a whole report.
type Doc struct {
	Title, About, Workspace, Scope, By string
	At                                 time.Time
	Score                              *float64
	Band                               string
	Facts                              []Fact
	Tables                             []Table
}

// Text is a value the way a person reads it.
func Text(v any) string {
	switch v := v.(type) {
	case nil:
		return ""
	case string:
		return v
	case bool:
		if v {
			return "Yes"
		}
		return "No"
	case time.Time:
		if v.Hour()+v.Minute()+v.Second() == 0 {
			return v.Format("2 Jan 2006")
		}
		return v.UTC().Format("2 Jan 2006 15:04")
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	case []string:
		return strings.Join(v, ", ")
	}
	return fmt.Sprint(v)
}

// safe keeps a spreadsheet from running a name as a formula.
func safe(s string) string {
	if s != "" && strings.ContainsRune("=+-@\t\r", rune(s[0])) {
		return "'" + s
	}
	return s
}

// CSV writes the first table.
func CSV(d *Doc) ([]byte, error) {
	var b bytes.Buffer
	b.WriteString("\ufeff") // so that Excel reads it as UTF-8
	w := csv.NewWriter(&b)
	t := d.Tables[0]
	line := make([]string, len(t.Columns))
	for i, c := range t.Columns {
		line[i] = c.Name
	}
	if err := w.Write(line); err != nil {
		return nil, err
	}
	for _, r := range t.Rows {
		for i, v := range r {
			if t, ok := v.(time.Time); ok {
				line[i] = t.UTC().Format(time.RFC3339)
				continue
			}
			if line[i] = Text(v); !number(v) {
				line[i] = safe(line[i])
			}
		}
		if err := w.Write(line); err != nil {
			return nil, err
		}
	}
	w.Flush()
	return b.Bytes(), w.Error()
}

func number(v any) bool {
	switch v.(type) {
	case int, int16, int32, int64, float32, float64:
		return true
	}
	return false
}

// ── XLSX ────────────────────────────────────────────────────────────────

func esc(s string) string {
	s = strings.Map(func(r rune) rune { // XML 1.0 has no place for control characters
		if r < 32 && r != '\n' && r != '\t' || r == 0xFFFE || r == 0xFFFF {
			return -1
		}
		return r
	}, strings.ToValidUTF8(s, ""))
	if utf8.RuneCountInString(s) > 32_000 { // the limit of a cell is 32,767
		s = string([]rune(s)[:32_000])
	}
	var b strings.Builder
	_ = xml.EscapeText(&b, []byte(s))
	return b.String()
}

func colName(i int) string {
	s := ""
	for i++; i > 0; i = (i - 1) / 26 {
		s = string(rune('A'+(i-1)%26)) + s
	}
	return s
}

// XLSX writes one sheet for each table.
func XLSX(d *Doc) ([]byte, error) {
	var out bytes.Buffer
	z := zip.NewWriter(&out)
	put := func(name, body string) error {
		w, err := z.Create(name)
		if err == nil {
			_, err = w.Write([]byte(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n" + body))
		}
		return err
	}
	var types, sheets, rels strings.Builder
	used := map[string]bool{}
	for i, t := range d.Tables {
		n := i + 1
		name := t.Title
		if name == "" {
			name = d.Title
		}
		name = strings.Map(func(r rune) rune {
			if strings.ContainsRune(`[]:*?/\'`, r) {
				return ' '
			}
			return r
		}, name)
		if r := []rune(name); len(r) > 28 {
			name = string(r[:28])
		}
		for base, k := name, 2; used[strings.ToLower(name)]; k++ {
			name = base + " " + strconv.Itoa(k)
		}
		used[strings.ToLower(name)] = true
		fmt.Fprintf(&types, `<Override PartName="/xl/worksheets/sheet%d.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`, n)
		fmt.Fprintf(&sheets, `<sheet name="%s" sheetId="%d" r:id="rId%d"/>`, esc(name), n, n)
		fmt.Fprintf(&rels, `<Relationship Id="rId%d" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet%d.xml"/>`, n, n)

		var s strings.Builder
		s.WriteString(`<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>`)
		for c, col := range t.Columns {
			fmt.Fprintf(&s, `<col min="%d" max="%d" width="%.1f" customWidth="1"/>`, c+1, c+1, math.Max(10, math.Min(60, col.Width*1.6)))
		}
		s.WriteString(`</cols><sheetData><row r="1">`)
		for c, col := range t.Columns {
			fmt.Fprintf(&s, `<c r="%s1" s="1" t="inlineStr"><is><t>%s</t></is></c>`, colName(c), esc(col.Name))
		}
		s.WriteString(`</row>`)
		for r, row := range t.Rows {
			fmt.Fprintf(&s, `<row r="%d">`, r+2)
			for c, v := range row {
				at := colName(c) + strconv.Itoa(r+2)
				switch x := v.(type) {
				case nil:
				case time.Time: // days since 30 December 1899
					fmt.Fprintf(&s, `<c r="%s" s="2"><v>%.6f</v></c>`, at, x.UTC().Sub(time.Date(1899, 12, 30, 0, 0, 0, 0, time.UTC)).Hours()/24)
				default:
					if number(v) {
						fmt.Fprintf(&s, `<c r="%s"><v>%v</v></c>`, at, v)
					} else {
						fmt.Fprintf(&s, `<c r="%s" t="inlineStr"><is><t xml:space="preserve">%s</t></is></c>`, at, esc(Text(v)))
					}
				}
			}
			s.WriteString(`</row>`)
		}
		s.WriteString(`</sheetData>`)
		if len(t.Columns) > 0 {
			fmt.Fprintf(&s, `<autoFilter ref="A1:%s%d"/>`, colName(len(t.Columns)-1), len(t.Rows)+1)
		}
		s.WriteString(`</worksheet>`)
		if err := put(fmt.Sprintf("xl/worksheets/sheet%d.xml", n), s.String()); err != nil {
			return nil, err
		}
	}
	const ns = `http://schemas.openxmlformats.org/`
	for _, f := range [][2]string{
		{"[Content_Types].xml", `<Types xmlns="` + ns + `package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` + types.String() + `</Types>`},
		{"_rels/.rels", `<Relationships xmlns="` + ns + `package/2006/relationships"><Relationship Id="rId1" Type="` + ns + `officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`},
		{"xl/workbook.xml", `<workbook xmlns="` + ns + `spreadsheetml/2006/main" xmlns:r="` + ns + `officeDocument/2006/relationships"><sheets>` + sheets.String() + `</sheets></workbook>`},
		{"xl/_rels/workbook.xml.rels", `<Relationships xmlns="` + ns + `package/2006/relationships">` + rels.String() + `<Relationship Id="rIdS" Type="` + ns + `officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`},
		{"xl/styles.xml", `<styleSheet xmlns="` + ns + `spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\-mm\-dd\ hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF1F1F1"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>`},
	} {
		if err := put(f[0], f[1]); err != nil {
			return nil, err
		}
	}
	if err := z.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// ── PDF ─────────────────────────────────────────────────────────────────

type rgb [3]int

var (
	ink    = rgb{0x17, 0x17, 0x17}
	ink2   = rgb{0x56, 0x56, 0x54}
	ink3   = rgb{0x6c, 0x6c, 0x6a}
	line   = rgb{0xeb, 0xeb, 0xeb}
	soft   = rgb{0xf7, 0xf7, 0xf7}
	track  = rgb{0xe7, 0xe7, 0xe7}
	colors = map[string]rgb{"healthy": {0x35, 0xa4, 0x68}, "fair": {0x2f, 0x6f, 0xe0}, "poor": {0xeb, 0xb3, 0x2a}, "critical": {0xe6, 0x50, 0x22}}
)

const margin = 14.0

// PDF lays the report out on A4.
func PDF(d *Doc) ([]byte, error) {
	wide, bottom, turn := 210-2*margin, 280.0, "P"
	for _, t := range d.Tables {
		if len(t.Columns) > 7 { // many columns need the wide side of the paper
			wide, bottom, turn = 297-2*margin, 193, "L"
		}
	}
	p := fpdf.New(turn, "mm", "A4", "")
	p.SetCellMargin(0)
	p.SetMargins(margin, margin, margin)
	p.SetAutoPageBreak(false, 0)
	p.AddUTF8FontFromBytes("wix", "", regular)
	p.AddUTF8FontFromBytes("wix", "B", semibold)
	p.SetTitle(d.Title, true)
	p.SetCreator("Deep Algorithms", true)
	p.SetCreationDate(d.At)
	p.SetModificationDate(d.At)
	p.RegisterImageOptionsReader("logo", fpdf.ImageOptions{ImageType: "PNG"}, bytes.NewReader(logo))
	color := func(c rgb) { p.SetTextColor(c[0], c[1], c[2]) }
	fill := func(c rgb) { p.SetFillColor(c[0], c[1], c[2]) }
	font := func(style string, size float64, c rgb) { p.SetFont("wix", style, size); color(c) }
	p.AliasNbPages("{pages}")
	p.SetFooterFunc(func() {
		font("", 7.5, ink3)
		p.SetXY(margin, bottom+6)
		p.CellFormat(wide/2, 4, d.Workspace+" · "+d.At.UTC().Format("2 January 2006 15:04")+" UTC", "", 0, "L", false, 0, "")
		p.CellFormat(wide/2, 4, fmt.Sprintf("Page %d of {pages}", p.PageNo()), "", 0, "R", false, 0, "")
	})
	p.AddPage()
	p.ImageOptions("logo", margin, margin, 0, 9, false, fpdf.ImageOptions{ImageType: "PNG"}, 0, "")
	font("B", 20, ink)
	p.SetXY(margin, 32)
	p.MultiCell(wide, 8.5, d.Title, "", "L", false)
	font("", 10, ink2)
	p.SetX(margin)
	p.MultiCell(wide, 5, d.About, "", "L", false)
	font("", 8.5, ink3)
	p.SetXY(margin, p.GetY()+1.5)
	p.CellFormat(wide, 5, d.Workspace+"  ·  "+d.Scope+"  ·  made by "+d.By, "", 1, "L", false, 0, "")
	y := p.GetY() + 5

	if d.Score != nil {
		gauge(p, y, *d.Score, colors[d.Band], fill, font)
		x := margin + 72.0
		for i, f := range d.Facts {
			fx, fy := x+float64(i%2)*55, y+4+float64(i/2)*13
			font("B", 14, ink)
			p.SetXY(fx, fy)
			p.CellFormat(53, 6, f.Value, "", 0, "L", false, 0, "")
			font("", 8.5, ink3)
			p.SetXY(fx, fy+5.8)
			p.CellFormat(53, 4, strings.Join(wrap(p, f.Label, 53, 1), ""), "", 0, "L", false, 0, "")
		}
		y += math.Max(46, 8+float64((len(d.Facts)+1)/2)*13)
	} else if len(d.Facts) > 0 {
		w := wide / float64(len(d.Facts))
		for i, f := range d.Facts {
			font("B", 14, ink)
			p.SetXY(margin+float64(i)*w, y)
			p.CellFormat(w, 6, f.Value, "", 0, "L", false, 0, "")
			font("", 8.5, ink3)
			p.SetXY(margin+float64(i)*w, y+5.8)
			p.CellFormat(w, 4, f.Label, "", 0, "L", false, 0, "")
		}
		y += 16
	}

	for _, t := range d.Tables {
		widths := columns(p, &t, wide)
		head := func() {
			fill(soft)
			p.Rect(margin, y, wide, 7, "F")
			font("B", 7.5, ink2)
			x := margin
			for i, c := range t.Columns {
				p.SetXY(x+1, y)
				p.CellFormat(widths[i]-2, 7, c.Name, "", 0, align(c), false, 0, "")
				x += widths[i]
			}
			y += 7
		}
		if y > bottom-32 {
			p.AddPage()
			y = margin
		}
		if t.Title != "" {
			font("B", 12, ink)
			p.SetXY(margin, y)
			p.CellFormat(wide, 7, t.Title, "", 0, "L", false, 0, "")
			y += 8
		}
		if t.Note != "" {
			font("", 8.5, ink3)
			p.SetXY(margin, y)
			p.MultiCell(wide, 4.2, t.Note, "", "L", false)
			y = p.GetY() + 2
		}
		if len(t.Rows) == 0 {
			font("", 9, ink3)
			p.SetXY(margin, y)
			p.CellFormat(wide, 7, "Nothing to show.", "", 0, "L", false, 0, "")
			y += 12
			continue
		}
		head()
		for _, r := range t.Rows {
			font("", 8, ink)
			cells, h := make([][]string, len(r)), 1
			for i, v := range r {
				cells[i] = wrap(p, short(v), widths[i]-2, 4)
				h = max(h, len(cells[i]))
			}
			high := float64(h)*3.9 + 2.6
			if y+high > bottom {
				p.AddPage()
				y = margin
				head()
				font("", 8, ink)
			}
			x := margin
			for i, l := range cells {
				for k, s := range l {
					p.SetXY(x+1, y+1.3+float64(k)*3.9)
					p.CellFormat(widths[i]-2, 3.9, s, "", 0, align(t.Columns[i]), false, 0, "")
				}
				x += widths[i]
			}
			y += high
			p.SetDrawColor(line[0], line[1], line[2])
			p.SetLineWidth(.2)
			p.Line(margin, y, margin+wide, y)
		}
		y += 9
	}
	var out bytes.Buffer
	if err := p.Output(&out); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

// short is Text without the time of day, which nobody needs on paper.
func short(v any) string {
	if t, ok := v.(time.Time); ok {
		return t.UTC().Format("2 Jan 2006")
	}
	return Text(v)
}

// columns gives every column room for its longest word, and shares out the
// rest by the widths that were asked for.
func columns(p *fpdf.Fpdf, t *Table, wide float64) []float64 {
	least, out := make([]float64, len(t.Columns)), make([]float64, len(t.Columns))
	p.SetFont("wix", "B", 7.5)
	for i, c := range t.Columns {
		least[i] = p.GetStringWidth(c.Name)
	}
	p.SetFont("wix", "", 8)
	for _, r := range t.Rows[:min(len(t.Rows), 400)] {
		for i, v := range r {
			for _, w := range strings.Fields(short(v)) {
				if n := p.GetStringWidth(w); n > least[i] {
					least[i] = min(n, 38)
				}
			}
		}
	}
	free, sum := wide, 0.0
	for i, c := range t.Columns {
		least[i] += 3
		free -= least[i]
		sum += c.Width
	}
	for i, c := range t.Columns {
		if free < 0 { // too much for the page: everybody gives a little
			out[i] = least[i] / (wide - free) * wide
		} else {
			out[i] = least[i] + free*c.Width/sum
		}
	}
	return out
}

func align(c Column) string {
	if c.Right {
		return "R"
	}
	return "L"
}

// wrap breaks a text into at most n lines, also inside long identifiers.
func wrap(p *fpdf.Fpdf, s string, w float64, n int) []string {
	var out []string
	s = strings.Join(strings.Fields(s), " ")
	for s != "" {
		r := []rune(s)
		width, cut, space := 0.0, len(r), 0
		for i, c := range r {
			width += p.GetStringWidth(string(c))
			if width > w {
				cut = max(i, 1)
				break
			}
			if strings.ContainsRune(" /-:._@", c) {
				space = i + 1
			}
		}
		if cut < len(r) && space > cut/2 {
			cut = space
		}
		if len(out) == n-1 && cut < len(r) {
			return append(out, string(r[:max(cut-1, 1)])+"…")
		}
		out = append(out, strings.TrimSpace(string(r[:cut])))
		s = strings.TrimSpace(string(r[cut:]))
	}
	return out
}

// gauge is the half circle of the console.
func gauge(p *fpdf.Fpdf, y, score float64, c rgb, fill func(rgb), font func(string, float64, rgb)) {
	const cx, r = margin + 30.0, 27.0
	cy := y + r + 3
	ring := func(to float64, col rgb) {
		var pts []fpdf.PointType
		const steps = 90
		for i := 0; i <= steps; i++ {
			a := math.Pi * (1 - to*float64(i)/steps)
			pts = append(pts, fpdf.PointType{X: cx + r*math.Cos(a), Y: cy - r*math.Sin(a)})
		}
		for i := steps; i >= 0; i-- {
			a := math.Pi * (1 - to*float64(i)/steps)
			pts = append(pts, fpdf.PointType{X: cx + (r-7)*math.Cos(a), Y: cy - (r-7)*math.Sin(a)})
		}
		fill(col)
		p.Polygon(pts, "F")
	}
	ring(1, track)
	ring(math.Max(0, math.Min(1, score/100)), c)
	font("B", 24, ink)
	p.SetXY(cx-20, cy-11)
	p.CellFormat(40, 9, strconv.FormatFloat(score, 'f', -1, 64), "", 0, "C", false, 0, "")
	font("", 8.5, ink3)
	p.SetXY(cx-20, cy-1)
	p.CellFormat(40, 4, "of 100", "", 0, "C", false, 0, "")
}
