// Package crypt encrypts single fields with AES-256-GCM. The value carries the key id for later rotation.
package crypt

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
)

// Keys holds the current key and older keys for decryption.
type Keys struct {
	current string
	all     map[string]cipher.AEAD
}

// Load reads "k2:BASE64,k1:BASE64". The first entry encrypts, all entries decrypt.
func Load(value string) (*Keys, error) {
	k := &Keys{all: map[string]cipher.AEAD{}}
	for _, part := range strings.Split(value, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		id, b64, ok := strings.Cut(part, ":")
		if !ok || id == "" || strings.Contains(id, ".") {
			return nil, errors.New("field key: expected id:base64")
		}
		raw, err := base64.StdEncoding.DecodeString(b64)
		if err != nil || len(raw) != 32 {
			return nil, fmt.Errorf("field key %s: expected 32 bytes base64", id)
		}
		block, err := aes.NewCipher(raw)
		if err != nil {
			return nil, err
		}
		aead, err := cipher.NewGCM(block)
		if err != nil {
			return nil, err
		}
		if k.current == "" {
			k.current = id
		}
		k.all[id] = aead
	}
	if k.current == "" {
		return nil, errors.New("field key missing")
	}
	return k, nil
}

// NewKey returns a random key in the format of Load.
func NewKey(id string) string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return id + ":" + base64.StdEncoding.EncodeToString(b)
}

// Encrypt returns "id.base64(nonce|ciphertext)".
func (k *Keys) Encrypt(plain string) (string, error) {
	aead := k.all[k.current]
	nonce := make([]byte, aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	ct := aead.Seal(nonce, nonce, []byte(plain), []byte(k.current))
	return k.current + "." + base64.RawStdEncoding.EncodeToString(ct), nil
}

// Decrypt reverses Encrypt.
func (k *Keys) Decrypt(value string) (string, error) {
	id, b64, ok := strings.Cut(value, ".")
	if !ok {
		return "", errors.New("encrypted value without key id")
	}
	aead, ok := k.all[id]
	if !ok {
		return "", fmt.Errorf("key %s not loaded", id)
	}
	ct, err := base64.RawStdEncoding.DecodeString(b64)
	if err != nil || len(ct) < aead.NonceSize() {
		return "", errors.New("encrypted value damaged")
	}
	plain, err := aead.Open(nil, ct[:aead.NonceSize()], ct[aead.NonceSize():], []byte(id))
	if err != nil {
		return "", errors.New("decryption failed")
	}
	return string(plain), nil
}
