package groups

// Hardening proofs for P2. These drive the least-privilege pamoja_app role
// directly (never the owner) so the row-level-security and SD-06 results are
// meaningful.

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/yopsa/pamoja/backend/internal/platform/db"
	"github.com/yopsa/pamoja/backend/internal/rbac"
)

// TestApplicationRoleIsLeastPrivilege confirms the integration connection is
// the application role, that it is neither the owner, a superuser nor
// BYPASSRLS, and that every registration table has ENABLE and FORCE RLS.
func TestApplicationRoleIsLeastPrivilege(t *testing.T) {
	testPools(t)
	ctx := context.Background()

	var currentUser string
	var super, bypass bool
	if err := appPool.QueryRow(ctx,
		`SELECT current_user, r.rolsuper, r.rolbypassrls
		 FROM pg_roles r WHERE r.rolname = current_user`).
		Scan(&currentUser, &super, &bypass); err != nil {
		t.Fatalf("role attributes: %v", err)
	}
	if currentUser != "pamoja_app" {
		t.Fatalf("integration tests connect as %q, want pamoja_app", currentUser)
	}
	if super || bypass {
		t.Fatalf("pamoja_app superuser=%v bypassrls=%v, want false/false", super, bypass)
	}

	tables := []string{
		"legal_entity", "branch", "group_type", "groups", "group_branch_history",
		"member", "membership", "consent_record", "authority_record",
	}
	for _, table := range tables {
		var owner string
		var enabled, forced bool
		if err := appPool.QueryRow(ctx,
			`SELECT pg_get_userbyid(c.relowner), c.relrowsecurity, c.relforcerowsecurity
			 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
			 WHERE n.nspname = 'pamoja' AND c.relname = $1`, table).
			Scan(&owner, &enabled, &forced); err != nil {
			t.Fatalf("%s attributes: %v", table, err)
		}
		if owner == currentUser {
			t.Errorf("%s is owned by pamoja_app; the app role must not own tables", table)
		}
		if !enabled || !forced {
			t.Errorf("%s rls=%v force=%v, want both true", table, enabled, forced)
		}
	}
}

// TestOutsiderIsBlockedByRLS shows that an actor whose scopes exclude a group
// reads zero rows and cannot insert, update or delete it.
func TestOutsiderIsBlockedByRLS(t *testing.T) {
	f := newFixture(t)
	service := newTestService(t)
	ctx := context.Background()

	officer := f.user("field officer")
	outsider := f.user("outsider")
	secondBranch := f.addBranch("B2-" + strings.ToUpper(strings.ReplaceAll(uuid.NewString(), "-", "")[:5]))

	officerActor := f.actor(officer, rbac.Binding{
		Role: rbac.RoleFieldOfficer, Scope: rbac.ScopeBranch, ScopeIDs: []string{f.branchID}})
	group, err := service.CreateGroup(ctx, officerActor, CreateGroupInput{
		BranchID: f.branchID, TypeCode: "vsla", Name: "Scoped Savings Group", FormedOn: "2026-01-05",
	}, "req-create")
	if err != nil {
		t.Fatalf("CreateGroup: %v", err)
	}

	actor := db.Actor{UserID: outsider, Scopes: []string{secondBranch}}

	var visible int
	if err := db.WithActor(ctx, appPool, actor, "req-rls-read", func(ctx context.Context, tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT count(*) FROM pamoja.groups WHERE id = $1::uuid`, group.ID).Scan(&visible)
	}); err != nil {
		t.Fatalf("outsider read: %v", err)
	}
	if visible != 0 {
		t.Fatalf("outside the scope sees %d row(s), want 0", visible)
	}

	insertErr := db.WithActor(ctx, appPool, actor, "req-rls-insert", func(ctx context.Context, tx pgx.Tx) error {
		_, execErr := tx.Exec(ctx,
			`INSERT INTO pamoja.groups (legal_entity_id, branch_id, type_code, name, created_by)
			 VALUES ($1::uuid, $2::uuid, 'vsla', 'Outside Group', $3::uuid)`,
			f.entityID, f.branchID, outsider)
		return execErr
	})
	if insertErr == nil {
		t.Fatal("outsider inserted a group outside its scope")
	}
	if !strings.Contains(insertErr.Error(), "row-level security") {
		t.Fatalf("insert error = %v, want a row-level-security rejection", insertErr)
	}

	var updated int64
	if err := db.WithActor(ctx, appPool, actor, "req-rls-update", func(ctx context.Context, tx pgx.Tx) error {
		tag, err := tx.Exec(ctx,
			`UPDATE pamoja.groups SET name = 'Hijacked' WHERE id = $1::uuid`, group.ID)
		updated = tag.RowsAffected()
		return err
	}); err != nil {
		t.Fatalf("outsider update: %v", err)
	}
	if updated != 0 {
		t.Fatalf("outsider updated %d row(s), want 0", updated)
	}

	var deleteErr error
	_ = db.WithActor(ctx, appPool, actor, "req-rls-delete", func(ctx context.Context, tx pgx.Tx) error {
		_, deleteErr = tx.Exec(ctx, `DELETE FROM pamoja.groups WHERE id = $1::uuid`, group.ID)
		return deleteErr
	})
	if deleteErr == nil {
		t.Fatal("outsider deleted a group")
	}
	if !strings.Contains(deleteErr.Error(), "permission denied") {
		t.Fatalf("delete error = %v, want a permission-denied rejection", deleteErr)
	}
}

// TestSD06TriggerRejectsForgedReviewer proves the trigger identifies the actor
// from the transaction, not from a column the caller controls.
func TestSD06TriggerRejectsForgedReviewer(t *testing.T) {
	f := newFixture(t)
	service := newTestService(t)
	ctx := context.Background()

	creator := f.user("field officer")
	approver := f.user("credit approver")
	creatorActor := f.actor(creator, rbac.Binding{
		Role: rbac.RoleFieldOfficer, Scope: rbac.ScopeBranch, ScopeIDs: []string{f.branchID}})
	approverActor := f.actor(approver, rbac.Binding{
		Role: rbac.RoleCreditApprover, Scope: rbac.ScopeBranch, ScopeIDs: []string{f.branchID}})

	group, err := service.CreateGroup(ctx, creatorActor, CreateGroupInput{
		BranchID: f.branchID, TypeCode: "sacco", Name: "Guarded SACCO", FormedOn: "2026-01-05",
		RegistrationEvidenceID: uuid.NewString(),
	}, "req-create")
	if err != nil {
		t.Fatalf("CreateGroup: %v", err)
	}
	membership, err := service.AddMembership(ctx, creatorActor, group.ID, AddMembershipInput{
		FullName: "John Okoro", Phone: testPhone(), MemberNo: "M-001", JoinedOn: "2026-01-06",
	}, "req-member")
	if err != nil {
		t.Fatalf("AddMembership: %v", err)
	}
	if _, err := service.RecordConsent(ctx, creatorActor, membership.MemberID, RecordConsentInput{
		Purpose: "membership", Granted: true,
	}, "req-consent"); err != nil {
		t.Fatalf("RecordConsent: %v", err)
	}
	group, err = service.SubmitGroup(ctx, creatorActor, group.ID, group.Version, "req-submit")
	if err != nil {
		t.Fatalf("SubmitGroup: %v", err)
	}
	f.mustExec(`UPDATE pamoja.groups SET registration_status = 'under_review' WHERE id = $1::uuid`, group.ID)

	// Each attempt activates as pamoja_app with the creator as the authenticated
	// actor, forging only the reviewer column.
	attempt := func(label, reviewer string, args ...any) {
		t.Helper()
		statement := `UPDATE pamoja.groups
		              SET registration_status = 'active', status = 'active', reviewed_by = ` + reviewer + `
		              WHERE id = $1::uuid`
		err := db.WithActor(ctx, appPool,
			db.Actor{UserID: creator, Scopes: []string{f.branchID}}, "req-"+label,
			func(ctx context.Context, tx pgx.Tx) error {
				_, execErr := tx.Exec(ctx, statement, args...)
				return execErr
			})
		if err == nil {
			t.Fatalf("%s: activation was accepted", label)
		}
		if !strings.Contains(err.Error(), "SD-06") {
			t.Fatalf("%s: error = %v, want an SD-06 rejection", label, err)
		}
	}
	attempt("no-reviewer", "NULL", group.ID)
	attempt("third-party-reviewer", "$2::uuid", group.ID, approver)
	attempt("creator-as-reviewer", "$2::uuid", group.ID, creator)

	// The genuine reviewer, with the actor set to themselves, is accepted.
	activated, err := service.ReviewGroup(ctx, approverActor, group.ID, ReviewInput{
		Decision: "activate", Version: group.Version,
	}, "req-review")
	if err != nil {
		t.Fatalf("legitimate review: %v", err)
	}
	if activated.RegistrationStatus != "active" {
		t.Fatalf("status = %s, want active", activated.RegistrationStatus)
	}
}

// TestAuditCarriesNoPersonalData walks the membership steps and reads the
// append-only audit rows: no phone number, member name or roster code appears
// in the before/after snapshots.
func TestAuditSnapshotsCarryNoPersonalData(t *testing.T) {
	f := newFixture(t)
	service := newTestService(t)
	ctx := context.Background()

	officer := f.user("field officer")
	officerActor := f.actor(officer, rbac.Binding{
		Role: rbac.RoleFieldOfficer, Scope: rbac.ScopeBranch, ScopeIDs: []string{f.branchID}})

	group, err := service.CreateGroup(ctx, officerActor, CreateGroupInput{
		BranchID: f.branchID, TypeCode: "vsla", Name: "Audited VSLA", FormedOn: "2026-01-05",
	}, "req-create")
	if err != nil {
		t.Fatalf("CreateGroup: %v", err)
	}
	memberName := "Amina Nakato"
	number := testPhone()
	memberNo := "M-778"
	membership, err := service.AddMembership(ctx, officerActor, group.ID, AddMembershipInput{
		FullName: memberName, Phone: number, MemberNo: memberNo, JoinedOn: "2026-01-06",
	}, "req-member")
	if err != nil {
		t.Fatalf("AddMembership: %v", err)
	}
	if _, err := service.RecordConsent(ctx, officerActor, membership.MemberID, RecordConsentInput{
		Purpose: "membership", Granted: true,
	}, "req-consent"); err != nil {
		t.Fatalf("RecordConsent: %v", err)
	}
	if _, err := service.AppointAuthority(ctx, officerActor, group.ID, AppointAuthorityInput{
		MemberID: membership.MemberID, Office: "chairperson", EffectiveFrom: "2026-01-07",
	}, "req-appoint"); err != nil {
		t.Fatalf("AppointAuthority: %v", err)
	}

	var payload strings.Builder
	rows, err := f.owner.Query(ctx,
		`SELECT coalesce(before_redacted::text, '') || coalesce(after_redacted::text, '')
		 FROM pamoja.audit_log WHERE actor_user_id = $1::uuid`, officer)
	if err != nil {
		t.Fatalf("audit query: %v", err)
	}
	defer rows.Close()
	for rows.Next() {
		var part string
		if err := rows.Scan(&part); err != nil {
			t.Fatalf("audit scan: %v", err)
		}
		payload.WriteString(part)
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("audit rows: %v", err)
	}
	for _, forbidden := range []string{number, memberName, memberNo} {
		if strings.Contains(payload.String(), forbidden) {
			t.Errorf("audit snapshot contains %q", forbidden)
		}
	}
}
