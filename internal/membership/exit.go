package membership

import (
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"

	"github.com/thatscalaguy/foerderverein/internal/platform/audit"
)

// ExitRun moves members after their last day to the reduced former list (B18).
// One transaction per member. Running it again creates no second record.
func ExitRun(app core.App, today string) (int, error) {
	var due []*core.Record
	if err := app.RecordQuery("members").AndWhere(dbx.NewExp("exit_on != '' AND exit_on < {:t}", dbx.Params{"t": today})).All(&due); err != nil {
		return 0, err
	}
	n := 0
	for _, mem := range due {
		err := app.RunInTransaction(func(tx core.App) error {
			if c, _ := tx.CountRecords("former_members", dbx.HashExp{"member_number": mem.GetInt("member_number")}); c == 0 {
				col, err := tx.FindCachedCollectionByNameOrId("former_members")
				if err != nil {
					return err
				}
				f := core.NewRecord(col)
				for _, k := range []string{"member_number", "first_name", "last_name", "joined_on", "exit_on"} {
					f.Set(k, mem.Get(k))
				}
				if err := tx.Save(f); err != nil {
					return err
				}
			}
			if _, err := tx.DB().NewQuery("UPDATE mandates SET status = CASE WHEN status = 'active' THEN 'ended' ELSE status END, ended_on = CASE WHEN status = 'active' THEN {:d} ELSE ended_on END, member = '' WHERE member = {:m}").
				Bind(dbx.Params{"m": mem.Id, "d": mem.GetString("exit_on")}).Execute(); err != nil {
				return err
			}
			if err := tx.Delete(mem); err != nil {
				return err
			}
			return audit.Log(tx, nil, "austritt", "former_members", mem.GetString("member_number"))
		})
		if err != nil {
			return n, err
		}
		n++
	}
	return n, nil
}
