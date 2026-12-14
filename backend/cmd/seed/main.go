// Command seed populates a development database with demo data for the P2
// registration model: the Yopsa legal entity, its branches, staff and
// group-officer logins, role grants, groups across the registration lifecycle,
// members, memberships, consent records and authority records.
//
// It is idempotent. Every row has a deterministic id derived from a stable key,
// so running it again inserts only what is missing and never duplicates a
// record.
//
// It connects with the owner role, because the API role is subject to
// row-level security and cannot write identity or organisation rows directly.
// Set SEED_DATABASE_URL (or ADMIN_DATABASE_URL) to the owner connection
// string. The command refuses to run when APP_ENV=production unless
// ALLOW_PRODUCTION_SEED=1 is set.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/yopsa/pamoja/backend/internal/auth"
	"github.com/yopsa/pamoja/backend/internal/groups"
	"github.com/yopsa/pamoja/backend/internal/platform/keyring"
	"github.com/yopsa/pamoja/backend/internal/platform/phone"
)

// seedNamespace makes every derived id stable across runs and machines.
var seedNamespace = uuid.NewSHA1(uuid.NameSpaceURL, []byte("yopsa-pamoja/seed/v1"))

func seedID(kind, key string) string {
	return uuid.NewSHA1(seedNamespace, []byte(kind+"/"+key)).String()
}

func main() {
	if err := run(); err != nil {
		log.Fatalf("seed: %v", err)
	}
}

func run() error {
	if os.Getenv("APP_ENV") == "production" && os.Getenv("ALLOW_PRODUCTION_SEED") != "1" {
		return errors.New("refusing to seed demo data with APP_ENV=production; set ALLOW_PRODUCTION_SEED=1 to override")
	}

	dsn := firstNonEmpty(
		os.Getenv("SEED_DATABASE_URL"),
		os.Getenv("ADMIN_DATABASE_URL"),
		os.Getenv("DATABASE_URL"),
	)
	if dsn == "" {
		return errors.New("SEED_DATABASE_URL or ADMIN_DATABASE_URL is required (the owner connection string)")
	}

	keys, err := keyring.NewLocal(os.Getenv("PAMOJA_MASTER_KEY"), os.Getenv("PAMOJA_LOOKUP_KEY"))
	if err != nil {
		return err
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()

	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		return fmt.Errorf("connect database: %w", err)
	}
	defer pool.Close()

	if err := preflight(ctx, pool); err != nil {
		return err
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if err := seed(ctx, tx, keys); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit seed: %w", err)
	}
	return report(ctx, pool)
}

// preflight fails before any write when the connection cannot bypass row-level
// security or the schema is not ready.
func preflight(ctx context.Context, pool *pgxpool.Pool) error {
	var privileged bool
	if err := pool.QueryRow(ctx,
		`SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user`).Scan(&privileged); err != nil {
		return fmt.Errorf("check database role: %w", err)
	}
	if !privileged {
		return errors.New("seed requires a superuser or BYPASSRLS role; set SEED_DATABASE_URL to the owner connection string (the API role is subject to row-level security)")
	}

	var version int64
	if err := pool.QueryRow(ctx,
		`SELECT COALESCE(max(version), 0) FROM public.schema_migrations WHERE dirty = false`).Scan(&version); err != nil {
		return fmt.Errorf("read schema version: %w", err)
	}
	if version < 4 {
		return fmt.Errorf("schema is at version %d; apply the migrations first (need 4)", version)
	}

	var groupTypes int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM pamoja.group_type`).Scan(&groupTypes); err != nil {
		return fmt.Errorf("read group types: %w", err)
	}
	if groupTypes == 0 {
		return errors.New("group_type reference data is empty; apply migration 000003")
	}
	return nil
}

func seed(ctx context.Context, tx pgx.Tx, keys keyring.Provider) error {
	entityID, err := ensureLegalEntity(ctx, tx, legalEntityCode, legalEntityName)
	if err != nil {
		return err
	}

	branchIDs := make(map[string]string, len(demoBranches))
	for _, branch := range demoBranches {
		id, err := ensureBranch(ctx, tx, entityID, branch)
		if err != nil {
			return err
		}
		branchIDs[branch.Key] = id
	}

	userIDs := make(map[string]string, len(demoUsers))
	usersByKey := make(map[string]userSpec, len(demoUsers))
	for _, user := range demoUsers {
		id, err := ensureUser(ctx, tx, keys, user)
		if err != nil {
			return fmt.Errorf("user %s: %w", user.Key, err)
		}
		userIDs[user.Key] = id
		usersByKey[user.Key] = user
	}

	// The credit approver is the role the RBAC matrix lets review a
	// registration, so it is the recorded reviewer on every reviewed group.
	reviewerID := userIDs["credit-approver"]
	adminID := userIDs["it-admin"]
	managerID := userIDs["management"]

	groupIDs := make(map[string]string, len(demoGroups))
	for _, group := range demoGroups {
		creatorID, ok := userIDs[branchOfficerKey(group.BranchKey)]
		if !ok {
			return fmt.Errorf("group %s: no field officer for branch %q", group.Key, group.BranchKey)
		}
		id, err := ensureGroup(ctx, tx, group, entityID, branchIDs[group.BranchKey], creatorID, reviewerID)
		if err != nil {
			return fmt.Errorf("group %s: %w", group.Key, err)
		}
		groupIDs[group.Key] = id

		if err := ensureBranchHistory(ctx, tx, group, id, branchIDs[group.BranchKey]); err != nil {
			return fmt.Errorf("group %s: %w", group.Key, err)
		}
	}

	for _, grant := range demoGrants {
		if err := ensureGrant(ctx, tx, grant, entityID, userIDs, branchIDs, groupIDs, adminID, managerID); err != nil {
			return fmt.Errorf("grant %s/%s: %w", grant.UserKey, grant.Role, err)
		}
	}

	for gi, group := range demoGroups {
		captureID := userIDs[branchOfficerKey(group.BranchKey)]
		memberIDs, err := seedMembers(ctx, tx, keys, group, gi, groupIDs[group.Key], usersByKey, captureID)
		if err != nil {
			return fmt.Errorf("members of %s: %w", group.Key, err)
		}
		if err := seedAuthorities(ctx, tx, group, groupIDs[group.Key], memberIDs, captureID); err != nil {
			return fmt.Errorf("authorities of %s: %w", group.Key, err)
		}
	}

	return nil
}

func ensureLegalEntity(ctx context.Context, tx pgx.Tx, code, name string) (string, error) {
	id := seedID("legal_entity", code)
	if _, err := tx.Exec(ctx,
		`INSERT INTO pamoja.legal_entity (id, code, name)
		 VALUES ($1::uuid, $2, $3)
		 ON CONFLICT DO NOTHING`, id, code, name); err != nil {
		return "", fmt.Errorf("insert legal entity: %w", err)
	}
	var got string
	if err := tx.QueryRow(ctx,
		`SELECT id::text FROM pamoja.legal_entity WHERE code = $1`, code).Scan(&got); err != nil {
		return "", fmt.Errorf("read legal entity: %w", err)
	}
	return got, nil
}

func ensureBranch(ctx context.Context, tx pgx.Tx, entityID string, branch branchSpec) (string, error) {
	id := seedID("branch", branch.Key)
	if _, err := tx.Exec(ctx,
		`INSERT INTO pamoja.branch (id, legal_entity_id, code, name, district)
		 VALUES ($1::uuid, $2::uuid, $3, $4, $5)
		 ON CONFLICT DO NOTHING`, id, entityID, branch.Code, branch.Name, branch.District); err != nil {
		return "", fmt.Errorf("insert branch %s: %w", branch.Key, err)
	}
	var got string
	if err := tx.QueryRow(ctx,
		`SELECT id::text FROM pamoja.branch WHERE legal_entity_id = $1::uuid AND code = $2`,
		entityID, branch.Code).Scan(&got); err != nil {
		return "", fmt.Errorf("read branch %s: %w", branch.Key, err)
	}
	return got, nil
}

func ensureUser(ctx context.Context, tx pgx.Tx, keys keyring.Provider, user userSpec) (string, error) {
	normalized := phone.Normalize(user.Phone)
	phoneHash := keys.LookupHash(normalized)

	var id string
	err := tx.QueryRow(ctx, `SELECT id::text FROM pamoja.app_user WHERE phone_hash = $1`, phoneHash).Scan(&id)
	switch {
	case err == nil:
		return id, ensureCredential(ctx, tx, id)
	case !errors.Is(err, pgx.ErrNoRows):
		return "", fmt.Errorf("read user: %w", err)
	}

	sealed, err := keys.Encrypt([]byte(normalized))
	if err != nil {
		return "", fmt.Errorf("encrypt phone: %w", err)
	}
	id = seedID("app_user", user.Key)
	if _, err := tx.Exec(ctx,
		`INSERT INTO pamoja.app_user (id, full_name, phone_hash, phone_enc, is_staff, mfa_required, status)
		 VALUES ($1::uuid, $2, $3, $4, $5, false, 'active')
		 ON CONFLICT DO NOTHING`, id, user.Name, phoneHash, sealed, user.IsStaff); err != nil {
		return "", fmt.Errorf("insert user: %w", err)
	}
	if err := ensureCredential(ctx, tx, id); err != nil {
		return "", err
	}
	return id, nil
}

func ensureCredential(ctx context.Context, tx pgx.Tx, userID string) error {
	var exists bool
	if err := tx.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM pamoja.user_credential WHERE user_id = $1::uuid)`,
		userID).Scan(&exists); err != nil {
		return fmt.Errorf("check credential: %w", err)
	}
	if exists {
		return nil
	}

	hash, params, err := auth.HashPassword(demoPassword)
	if err != nil {
		return fmt.Errorf("hash demo password: %w", err)
	}
	encoded, err := json.Marshal(params)
	if err != nil {
		return fmt.Errorf("encode argon2 params: %w", err)
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO pamoja.user_credential (user_id, password_hash, argon2_params)
		 VALUES ($1::uuid, $2, $3::jsonb)
		 ON CONFLICT (user_id) DO NOTHING`, userID, hash, string(encoded)); err != nil {
		return fmt.Errorf("insert credential: %w", err)
	}
	return nil
}

func ensureGroup(ctx context.Context, tx pgx.Tx, group groupSpec, entityID, branchID, createdBy, reviewerID string) (string, error) {
	var existing string
	err := tx.QueryRow(ctx,
		`SELECT id::text FROM pamoja.groups WHERE branch_id = $1::uuid AND name = $2`,
		branchID, group.Name).Scan(&existing)
	if err == nil {
		return existing, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return "", fmt.Errorf("read group: %w", err)
	}

	formed, err := time.Parse("2006-01-02", group.FormedOn)
	if err != nil {
		return "", fmt.Errorf("formed_on: %w", err)
	}

	var evidence any
	if group.RegistrationStatus != "draft" {
		evidence = seedID("registration_evidence", group.Key)
	}
	var closedOn any
	if group.ClosedOn != "" {
		closedOn = group.ClosedOn
	}
	var reviewedBy, reviewedAt any
	if hasReview(group.RegistrationStatus) {
		reviewedBy = reviewerID
		reviewedAt = formed.AddDate(0, 0, 45)
	}

	id := seedID("group", group.Key)
	if _, err := tx.Exec(ctx,
		`INSERT INTO pamoja.groups
		    (id, legal_entity_id, branch_id, type_code, name, registration_status, status,
		     registration_evidence_id, formed_on, closed_on, created_by, reviewed_by,
		     reviewed_at, review_note, version)
		 VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7,
		         $8::uuid, $9::date, $10::date, $11::uuid, $12::uuid, $13, $14, 1)
		 ON CONFLICT DO NOTHING`,
		id, entityID, branchID, group.TypeCode, group.Name, group.RegistrationStatus,
		group.OperationalStatus, evidence, group.FormedOn, closedOn, createdBy,
		reviewedBy, reviewedAt, group.ReviewNote); err != nil {
		return "", fmt.Errorf("insert group: %w", err)
	}
	return id, nil
}

func ensureBranchHistory(ctx context.Context, tx pgx.Tx, group groupSpec, groupID, branchID string) error {
	var effectiveTo any
	if group.ClosedOn != "" {
		effectiveTo = group.ClosedOn
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO pamoja.group_branch_history
		    (id, group_id, branch_id, effective_from, effective_to)
		 VALUES ($1::uuid, $2::uuid, $3::uuid, $4::date, $5::date)
		 ON CONFLICT DO NOTHING`,
		seedID("group_branch_history", group.Key), groupID, branchID,
		group.FormedOn, effectiveTo); err != nil {
		return fmt.Errorf("insert branch history: %w", err)
	}
	return nil
}

func ensureGrant(ctx context.Context, tx pgx.Tx, grant grantSpec, entityID string,
	userIDs, branchIDs, groupIDs map[string]string, grantedBy, approvedBy string) error {
	userID, ok := userIDs[grant.UserKey]
	if !ok {
		return fmt.Errorf("unknown user %q", grant.UserKey)
	}

	var legalEntity, branch, group any
	switch grant.Scope {
	case "le":
		legalEntity = entityID
	case "branch":
		id, ok := branchIDs[grant.BranchKey]
		if !ok {
			return fmt.Errorf("unknown branch %q", grant.BranchKey)
		}
		legalEntity = entityID
		branch = id
	case "group":
		id, ok := groupIDs[grant.GroupKey]
		if !ok {
			return fmt.Errorf("unknown group %q", grant.GroupKey)
		}
		group = id
	default:
		return fmt.Errorf("unknown scope %q", grant.Scope)
	}

	var exists bool
	if err := tx.QueryRow(ctx,
		`SELECT EXISTS (
		    SELECT 1 FROM pamoja.role_grant
		    WHERE user_id = $1::uuid AND role = $2 AND status = 'active'
		      AND legal_entity_id IS NOT DISTINCT FROM $3::uuid
		      AND branch_id IS NOT DISTINCT FROM $4::uuid
		      AND group_id IS NOT DISTINCT FROM $5::uuid)`,
		userID, grant.Role, legalEntity, branch, group).Scan(&exists); err != nil {
		return fmt.Errorf("check role grant: %w", err)
	}
	if exists {
		return nil
	}

	id := seedID("role_grant", grant.UserKey+"/"+grant.Role+"/"+grant.Scope+"/"+grant.BranchKey+"/"+grant.GroupKey)
	if _, err := tx.Exec(ctx,
		`INSERT INTO pamoja.role_grant
		    (id, user_id, role, legal_entity_id, branch_id, group_id,
		     effective_from, granted_by, approved_by, status)
		 VALUES ($1::uuid, $2::uuid, $3, $4::uuid, $5::uuid, $6::uuid,
		         current_date - 60, $7::uuid, $8::uuid, 'active')`,
		id, userID, grant.Role, legalEntity, branch, group, grantedBy, approvedBy); err != nil {
		return fmt.Errorf("insert role grant: %w", err)
	}
	return nil
}

func seedMembers(ctx context.Context, tx pgx.Tx, keys keyring.Provider, group groupSpec,
	gi int, groupID string, usersByKey map[string]userSpec, capturedBy string) ([]string, error) {
	formed, err := time.Parse("2006-01-02", group.FormedOn)
	if err != nil {
		return nil, fmt.Errorf("formed_on: %w", err)
	}

	memberIDs := make([]string, 0, group.Members)
	for i := 0; i < group.Members; i++ {
		spec := memberSpecForKey(group, gi, i, usersByKey)
		memberID, err := ensureMember(ctx, tx, keys, spec)
		if err != nil {
			return nil, err
		}
		memberIDs = append(memberIDs, memberID)

		joinedOn := formed.AddDate(0, 0, i)
		status := "active"
		leftOn := ""
		switch {
		case group.OperationalStatus == "closed":
			status = "left"
			leftOn = group.ClosedOn
		case group.Key == "twezimbe" && i == 12:
			// One former member, so the membership history has an ended row.
			status = "left"
			leftOn = "2026-06-30"
		}
		if err := ensureMembership(ctx, tx, group.Key, i, memberID, groupID, joinedOn, leftOn, status); err != nil {
			return nil, err
		}
		if err := ensureConsent(ctx, tx, group.Key, i, memberID, capturedBy); err != nil {
			return nil, err
		}
	}
	return memberIDs, nil
}

func memberSpecForKey(group groupSpec, gi, i int, usersByKey map[string]userSpec) memberSpec {
	key := fmt.Sprintf("%s-%02d", group.Key, i)
	if userKey, ok := group.LinkedUsers[i]; ok {
		user := usersByKey[userKey]
		return memberSpec{
			Key: key, FullName: user.Name, Phone: user.Phone,
			Gender: user.Gender, DateOfBirth: user.DateOfBirth,
		}
	}
	return memberSpec{
		Key:      key,
		FullName: fmt.Sprintf("%s %s", demoFirstNames[(gi*5+i)%len(demoFirstNames)], demoLastNames[(gi*7+i)%len(demoLastNames)]),
		Phone:    fmt.Sprintf("+2567%08d", 10000000+gi*1000+i),
		Gender:   []string{"female", "male"}[(gi+i)%2],
		DateOfBirth: fmt.Sprintf("%d-%02d-%02d",
			1978+(i%18), 1+(i%12), 1+(i%27)),
	}
}

func ensureMember(ctx context.Context, tx pgx.Tx, keys keyring.Provider, member memberSpec) (string, error) {
	normalized := phone.Normalize(member.Phone)
	phoneHash := keys.LookupHash(normalized)

	var id string
	err := tx.QueryRow(ctx,
		`SELECT id::text FROM pamoja.member WHERE phone_hash = $1 ORDER BY created_at LIMIT 1`,
		phoneHash).Scan(&id)
	switch {
	case err == nil:
		return id, nil
	case !errors.Is(err, pgx.ErrNoRows):
		return "", fmt.Errorf("read member: %w", err)
	}

	sealed, err := keys.Encrypt([]byte(normalized))
	if err != nil {
		return "", fmt.Errorf("encrypt phone: %w", err)
	}
	id = seedID("member", member.Key)
	if _, err := tx.Exec(ctx,
		`INSERT INTO pamoja.member
		    (id, full_name, phone_enc, phone_hash, gender, date_of_birth, status)
		 VALUES ($1::uuid, $2, $3, $4, $5, $6::date, 'active')
		 ON CONFLICT DO NOTHING`,
		id, member.FullName, sealed, phoneHash, member.Gender, member.DateOfBirth); err != nil {
		return "", fmt.Errorf("insert member: %w", err)
	}
	return id, nil
}

func ensureMembership(ctx context.Context, tx pgx.Tx, groupKey string, i int,
	memberID, groupID string, joinedOn time.Time, leftOn, status string) error {
	var left any
	if leftOn != "" {
		left = leftOn
	}
	if _, err := tx.Exec(ctx,
		`INSERT INTO pamoja.membership
		    (id, member_id, group_id, member_no, joined_on, left_on, status)
		 VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5::date, $6::date, $7)
		 ON CONFLICT DO NOTHING`,
		seedID("membership", fmt.Sprintf("%s/%02d", groupKey, i)), memberID, groupID,
		fmt.Sprintf("M-%03d", i+1), joinedOn.Format("2006-01-02"), left, status); err != nil {
		return fmt.Errorf("insert membership: %w", err)
	}
	return nil
}

func ensureConsent(ctx context.Context, tx pgx.Tx, groupKey string, i int, memberID, capturedBy string) error {
	purposes := []struct {
		name    string
		granted bool
	}{
		{name: "membership", granted: true},
		{name: "data_processing", granted: true},
		{name: "notifications", granted: i%4 != 0},
	}
	for _, purpose := range purposes {
		id := seedID("consent", fmt.Sprintf("%s/%02d/%s", groupKey, i, purpose.name))
		if _, err := tx.Exec(ctx,
			`INSERT INTO pamoja.consent_record
			    (id, member_id, purpose, granted, notice_version, captured_by)
			 VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6::uuid)
			 ON CONFLICT (member_id, purpose, notice_version) DO NOTHING`,
			id, memberID, purpose.name, purpose.granted,
			groups.ConsentNoticeVersion, capturedBy); err != nil {
			return fmt.Errorf("insert consent: %w", err)
		}
	}
	return nil
}

func seedAuthorities(ctx context.Context, tx pgx.Tx, group groupSpec, groupID string,
	memberIDs []string, recordedBy string) error {
	switch group.OperationalStatus {
	case "active", "suspended", "closed":
	default:
		return nil
	}

	formed, err := time.Parse("2006-01-02", group.FormedOn)
	if err != nil {
		return fmt.Errorf("formed_on: %w", err)
	}
	effectiveFrom := formed.AddDate(0, 0, 30).Format("2006-01-02")
	var effectiveTo any
	if group.OperationalStatus == "closed" {
		effectiveTo = group.ClosedOn
	}

	offices := []string{"chairperson", "secretary", "treasurer"}
	for i, office := range offices {
		if i >= len(memberIDs) {
			break
		}
		if _, err := tx.Exec(ctx,
			`INSERT INTO pamoja.authority_record
			    (id, group_id, member_id, office, effective_from, effective_to, recorded_by)
			 VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5::date, $6::date, $7::uuid)
			 ON CONFLICT DO NOTHING`,
			seedID("authority", group.Key+"/"+office), groupID, memberIDs[i],
			office, effectiveFrom, effectiveTo, recordedBy); err != nil {
			return fmt.Errorf("insert authority %s: %w", office, err)
		}
	}
	return nil
}

func report(ctx context.Context, pool *pgxpool.Pool) error {
	var entities, branches, users, grants, groupCount, members, memberships, consents, authorities int
	if err := pool.QueryRow(ctx,
		`SELECT
		    (SELECT count(*) FROM pamoja.legal_entity),
		    (SELECT count(*) FROM pamoja.branch),
		    (SELECT count(*) FROM pamoja.app_user),
		    (SELECT count(*) FROM pamoja.role_grant WHERE status = 'active'),
		    (SELECT count(*) FROM pamoja.groups),
		    (SELECT count(*) FROM pamoja.member),
		    (SELECT count(*) FROM pamoja.membership),
		    (SELECT count(*) FROM pamoja.consent_record),
		    (SELECT count(*) FROM pamoja.authority_record)`).
		Scan(&entities, &branches, &users, &grants, &groupCount, &members,
			&memberships, &consents, &authorities); err != nil {
		return fmt.Errorf("read seed totals: %w", err)
	}

	log.Printf("seed: %d legal entity, %d branches, %d users, %d active role grants",
		entities, branches, users, grants)
	log.Printf("seed: %d groups, %d members, %d memberships, %d consent records, %d authority records",
		groupCount, members, memberships, consents, authorities)
	log.Printf("seed: demo sign-in (password %s, development only)", demoPassword)
	for _, user := range demoUsers {
		log.Printf("seed:   %-18s %s  %s", user.Key, user.Phone, user.Name)
	}
	return nil
}

func branchOfficerKey(branchKey string) string {
	switch branchKey {
	case "rwimi":
		return "field-rwimi"
	case "kasese":
		return "field-kasese"
	case "fortportal":
		return "field-fortportal"
	default:
		return "management"
	}
}

func hasReview(registrationStatus string) bool {
	switch registrationStatus {
	case "active", "suspended", "closed", "returned", "rejected":
		return true
	default:
		return false
	}
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if value != "" {
			return value
		}
	}
	return ""
}
