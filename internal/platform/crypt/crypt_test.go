package crypt

import "testing"

func TestRoundTripAndRotation(t *testing.T) {
	old := NewKey("k1")
	k1, err := Load(old)
	if err != nil {
		t.Fatal(err)
	}
	c, err := k1.Encrypt("DE02120300000000202051")
	if err != nil {
		t.Fatal(err)
	}
	k2, _ := Load(NewKey("k2") + "," + old)
	if p, err := k2.Decrypt(c); err != nil || p != "DE02120300000000202051" {
		t.Fatalf("%q %v", p, err)
	}
	c2, _ := k2.Encrypt("x")
	if _, err := k1.Decrypt(c2); err == nil {
		t.Fatal("decrypted with missing key")
	}
	if _, err := k1.Decrypt(c[:len(c)-2] + "AA"); err == nil {
		t.Fatal("tampered value accepted")
	}
}
