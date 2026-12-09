// Package app starts a service: configuration from the environment, PocketBase setup, routes and jobs.
package app

import (
	"fmt"
	"os"
	"strconv"
	"strings"
)

// Config is read from the environment (one file per service below /etc/fv/).
type Config struct {
	BaseURL      string // FV_BASE_URL, e.g. https://betreuung.verein.example
	OIDCIssuer   string // FV_OIDC_ISSUER
	OIDCClient   string // FV_OIDC_CLIENT_ID
	OIDCSecret   string // FV_OIDC_CLIENT_SECRET
	MailFrom     string // FV_MAIL_FROM
	MailFromName string // FV_MAIL_FROM_NAME, default "Förderverein"
	SMTPHost     string // FV_SMTP_HOST
	SMTPPort     int    // FV_SMTP_PORT
	SMTPUser     string // FV_SMTP_USER
	SMTPPassword string // FV_SMTP_PASSWORD
	SMTPTLS      bool   // FV_SMTP_TLS
	Notify       string // FV_NOTIFY: mailbox of the board or the care lead for notices
	FieldKey     string // FV_FIELD_KEY: only membership
	ProxyHeader  string // FV_PROXY_HEADER: e.g. X-Forwarded-For when behind Caddy
}

// LoadConfig reads the environment. In dev builds sign-in and SMTP may be missing.
func LoadConfig(needFieldKey, dev bool) (Config, error) {
	c := Config{
		BaseURL: os.Getenv("FV_BASE_URL"), OIDCIssuer: os.Getenv("FV_OIDC_ISSUER"),
		OIDCClient: os.Getenv("FV_OIDC_CLIENT_ID"), OIDCSecret: os.Getenv("FV_OIDC_CLIENT_SECRET"),
		MailFrom: os.Getenv("FV_MAIL_FROM"), MailFromName: os.Getenv("FV_MAIL_FROM_NAME"),
		SMTPHost: os.Getenv("FV_SMTP_HOST"), SMTPUser: os.Getenv("FV_SMTP_USER"),
		SMTPPassword: os.Getenv("FV_SMTP_PASSWORD"), Notify: os.Getenv("FV_NOTIFY"),
		FieldKey: os.Getenv("FV_FIELD_KEY"), ProxyHeader: os.Getenv("FV_PROXY_HEADER"),
	}
	c.SMTPPort, _ = strconv.Atoi(os.Getenv("FV_SMTP_PORT"))
	if c.SMTPPort == 0 {
		c.SMTPPort = 587
	}
	c.SMTPTLS = os.Getenv("FV_SMTP_TLS") == "true"
	if c.MailFromName == "" {
		c.MailFromName = "Förderverein" // PocketBase refuses an empty sender name
	}
	c.BaseURL = strings.TrimRight(c.BaseURL, "/")

	var missing []string
	need := func(name, v string) {
		if v == "" {
			missing = append(missing, name)
		}
	}
	need("FV_BASE_URL", c.BaseURL)
	need("FV_MAIL_FROM", c.MailFrom)
	need("FV_NOTIFY", c.Notify)
	if !dev {
		need("FV_OIDC_ISSUER", c.OIDCIssuer)
		need("FV_OIDC_CLIENT_ID", c.OIDCClient)
		need("FV_OIDC_CLIENT_SECRET", c.OIDCSecret)
		need("FV_SMTP_HOST", c.SMTPHost)
	}
	if needFieldKey {
		need("FV_FIELD_KEY", c.FieldKey)
	}
	if len(missing) > 0 {
		return c, fmt.Errorf("missing settings: %s", strings.Join(missing, ", "))
	}
	return c, nil
}
