// Package xlsx builds .xlsx exports. Exports are sent, never stored.
package xlsx

import (
	"bytes"
	"fmt"
	"net/url"

	"github.com/pocketbase/pocketbase/core"
	"github.com/xuri/excelize/v2"
)

// Build creates a workbook with one sheet.
func Build(sheet string, header []string, rows [][]any) ([]byte, error) {
	f := excelize.NewFile()
	defer f.Close()
	if sheet == "" {
		sheet = "Liste"
	}
	if err := f.SetSheetName("Sheet1", sheet); err != nil {
		return nil, err
	}
	sw, err := f.NewStreamWriter(sheet)
	if err != nil {
		return nil, err
	}
	bold, _ := f.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true}})
	h := make([]any, len(header))
	for i, v := range header {
		h[i] = excelize.Cell{StyleID: bold, Value: v}
	}
	if err := sw.SetRow("A1", h); err != nil {
		return nil, err
	}
	for i, row := range rows {
		cell, _ := excelize.CoordinatesToCellName(1, i+2)
		if err := sw.SetRow(cell, row); err != nil {
			return nil, err
		}
	}
	if err := sw.Flush(); err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// Send writes the workbook as an attachment.
func Send(e *core.RequestEvent, filename, sheet string, header []string, rows [][]any) error {
	b, err := Build(sheet, header, rows)
	if err != nil {
		return err
	}
	e.Response.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename*=UTF-8''%s", url.PathEscape(filename)))
	return e.Blob(200, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", b)
}
