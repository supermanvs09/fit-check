package assessment

import (
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/deepalgorithms/nhi/internal/web"
)

// An upload has at most 5 GB and an hour.
const (
	mostBytes  = 5 << 30
	uploadTime = time.Hour
)

// Upload passes the files (multipart: files, paths) on as they arrive, never
// holding them in memory. The service saves them and answers what became of
// each; it reads none of them before the analysis.
func (h *Handler) Upload(c *web.Ctx, cid string) (any, error) {
	if err := notInExample(c); err != nil {
		return nil, err
	}
	kind := c.R.Header.Get("Content-Type")
	if !strings.HasPrefix(strings.ToLower(kind), "multipart/form-data") {
		return nil, web.Bad("Choose the files again and repeat the upload")
	}
	if c.R.ContentLength > mostBytes {
		return nil, failure(413, "UPLOAD_TOO_LARGE", tooLarge)
	}
	c.Extend(uploadTime)
	path := forCase(cid) + "/upload"
	resp, err := h.send(c, "POST", path, nil, http.MaxBytesReader(c.W, c.R.Body, mostBytes), kind, c.R.ContentLength)
	if err != nil {
		return nil, err
	}
	out, err := answer(path, resp)
	if err == nil {
		h.did(c, "logs_added", cid, h.caseName(c, cid), nil)
	}
	return out, err
}

// A big file goes from the browser straight to S3 in pieces, to addresses the
// service signs. What passes through here is the plan, a word per piece, and
// the end.

// UploadWays says whether the service offers that: {"direct", "part_size"}.
func (h *Handler) UploadWays(c *web.Ctx) (any, error) {
	if h.service == "" || c.InExample() {
		return obj{"direct": false}, nil
	}
	return h.call(c, "GET", "/api/upload-config", nil, nil, 15*time.Second)
}

type directRef struct {
	Upload string `json:"upload_id"`
	Key    string `json:"key"`
}

func (d directRef) ok() bool {
	return d.Upload != "" && len(d.Upload) <= 1024 && d.Key != "" && len(d.Key) <= 1024
}

var badDirect = web.Bad("Choose the file again and repeat the upload")

// DirectStart plans the upload of one file: {"path", "size"}. The answer has an address per piece.
func (h *Handler) DirectStart(c *web.Ctx, cid string) (any, error) {
	var in struct {
		Path string `json:"path"`
		Size int64  `json:"size"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	if in.Path = strings.TrimSpace(in.Path); in.Path == "" || len(in.Path) > 1000 || in.Size <= 0 {
		return nil, badDirect
	}
	if in.Size > mostBytes {
		return nil, failure(413, "UPLOAD_TOO_LARGE", tooLarge)
	}
	if err := notInExample(c); err != nil {
		return nil, err
	}
	return h.call(c, "POST", forCase(cid)+"/uploads", nil, in, time.Minute)
}

// DirectAck says that a piece has arrived: {"upload_id", "key", "n", "etag"}. The service asks S3 itself.
func (h *Handler) DirectAck(c *web.Ctx, cid string) (any, error) {
	var in struct {
		directRef
		N    int    `json:"n"`
		ETag string `json:"etag"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	if !in.ok() || in.N < 1 || in.N > 10000 || len(in.ETag) > 200 {
		return nil, badDirect
	}
	return h.call(c, "POST", forCase(cid)+"/uploads/ack", nil, in, 30*time.Second)
}

// DirectParts lists the pieces S3 has and new addresses for the others (?upload_id=&key=).
func (h *Handler) DirectParts(c *web.Ctx, cid string) (any, error) {
	q := c.R.URL.Query()
	ref := directRef{q.Get("upload_id"), q.Get("key")}
	if !ref.ok() {
		return nil, badDirect
	}
	return h.call(c, "GET", forCase(cid)+"/uploads/parts", url.Values{"upload_id": {ref.Upload}, "key": {ref.Key}}, nil, 30*time.Second)
}

// DirectFinish joins the pieces: {"upload_id", "key", "path"}. A very big file
// takes S3 longer than a browser waits: 504 then means "ask again", and 409
// names the pieces that have to be sent again.
func (h *Handler) DirectFinish(c *web.Ctx, cid string) (any, error) {
	var in struct {
		directRef
		Path string `json:"path,omitempty"`
	}
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	if !in.ok() || len(in.Path) > 1000 {
		return nil, badDirect
	}
	out, err := h.call(c, "POST", forCase(cid)+"/uploads/complete", nil, in, 25*time.Second)
	if err == nil {
		h.did(c, "logs_added", cid, h.caseName(c, cid), obj{"file": in.Path})
	}
	return out, err
}

// DirectStop cancels such an upload: {"upload_id", "key"}.
func (h *Handler) DirectStop(c *web.Ctx, cid string) (any, error) {
	var in directRef
	if err := web.Body(c.W, c.R, &in); err != nil {
		return nil, err
	}
	if !in.ok() {
		return nil, badDirect
	}
	return h.call(c, "POST", forCase(cid)+"/uploads/abort", nil, in, 30*time.Second)
}
