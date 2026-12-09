package documents

import (
	"bytes"
	"errors"
	"image"
	_ "image/gif" // decoders for previews
	"image/jpeg"
	_ "image/png"
	"io"

	"golang.org/x/image/draw"
)

// previewWidth is the width of a preview image in pixels.
const previewWidth = 480

// maxPixels limits decoding, so a small file that claims a huge image cannot fill the memory.
const maxPixels = 40_000_000

var errNoPreview = errors.New("no preview")

// preview makes a JPEG preview of a JPEG, PNG or GIF image. Other files have no preview.
// The decoders read only the image data, so a file never runs as code.
func preview(r io.ReadSeeker) ([]byte, error) {
	cfg, format, err := image.DecodeConfig(r)
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width*cfg.Height > maxPixels {
		return nil, errNoPreview
	}
	if format != "jpeg" && format != "png" && format != "gif" {
		return nil, errNoPreview
	}
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}
	src, _, err := image.Decode(r)
	if err != nil {
		return nil, errNoPreview
	}
	w, h := cfg.Width, cfg.Height
	if w > previewWidth {
		w, h = previewWidth, max(1, h*previewWidth/w)
	}
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(dst, dst.Bounds(), image.White, image.Point{}, draw.Src) // transparent areas on white
	draw.CatmullRom.Scale(dst, dst.Bounds(), src, src.Bounds(), draw.Over, nil)
	var buf bytes.Buffer
	err = jpeg.Encode(&buf, dst, &jpeg.Options{Quality: 80})
	return buf.Bytes(), err
}
