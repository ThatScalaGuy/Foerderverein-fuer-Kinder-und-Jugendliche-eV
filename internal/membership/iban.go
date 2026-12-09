package membership

import (
	"math/big"
	"strings"
)

// NormalizeIBAN removes spaces and uppercases.
func NormalizeIBAN(s string) string {
	return strings.ToUpper(strings.Join(strings.Fields(s), ""))
}

// IBANValid checks shape and the mod-97 check digits (ISO 13616). Country specific lengths are not checked.
func IBANValid(iban string) bool {
	if len(iban) < 15 || len(iban) > 34 {
		return false
	}
	for i, c := range iban {
		letter := c >= 'A' && c <= 'Z'
		digit := c >= '0' && c <= '9'
		if (i < 2 && !letter) || (i >= 2 && i < 4 && !digit) || (!letter && !digit) {
			return false
		}
	}
	var b strings.Builder
	for _, c := range iban[4:] + iban[:4] {
		if c >= 'A' {
			b.WriteString(big.NewInt(int64(c - 'A' + 10)).String())
		} else {
			b.WriteRune(c)
		}
	}
	n, ok := new(big.Int).SetString(b.String(), 10)
	return ok && new(big.Int).Mod(n, big.NewInt(97)).Int64() == 1
}
