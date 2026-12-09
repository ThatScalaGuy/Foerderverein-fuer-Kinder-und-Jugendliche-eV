package membership

import "testing"

func TestIBAN(t *testing.T) {
	for in, want := range map[string]bool{
		"DE89 3704 0044 0532 0130 00": true,
		"de89370400440532013000":      true,
		"DE88370400440532013000":      false,
		"GB82WEST12345698765432":      true,
		"DE8937040044":                false,
		"1E89370400440532013000":      false,
	} {
		if got := IBANValid(NormalizeIBAN(in)); got != want {
			t.Errorf("%s: %v", in, got)
		}
	}
}
