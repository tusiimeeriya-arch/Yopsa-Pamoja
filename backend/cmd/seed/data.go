package main

// Demo dataset for the P2 registration model.
//
// Every record is keyed by a stable string. The seeder derives each row's UUID
// from that key, so re-running it is idempotent and the same person or group
// keeps the same identity across runs.

const (
	legalEntityCode = "YOPSA"
	legalEntityName = "Yopsa Microfinance Uganda"

	// demoPassword is the shared password for every seeded login. It is a
	// development credential only; the seeder refuses to run in production.
	demoPassword = "Pamoja#2026"
)

type branchSpec struct {
	Key      string
	Code     string
	Name     string
	District string
}

type userSpec struct {
	Key         string
	Name        string
	Phone       string
	Gender      string
	DateOfBirth string
	IsStaff     bool
}

type grantSpec struct {
	UserKey   string
	Role      string
	Scope     string // "le", "branch" or "group"
	BranchKey string
	GroupKey  string
}

type groupSpec struct {
	Key                string
	Name               string
	TypeCode           string
	RegistrationStatus string
	OperationalStatus  string
	BranchKey          string
	FormedOn           string
	ClosedOn           string
	Members            int
	LinkedUsers        map[int]string // member index -> user key
	ReviewNote         string
}

type memberSpec struct {
	Key         string
	FullName    string
	Phone       string
	Gender      string
	DateOfBirth string
}

var demoBranches = []branchSpec{
	{Key: "rwimi", Code: "RWM", Name: "Rwimi Branch", District: "Bunyangabu"},
	{Key: "kasese", Code: "KSE", Name: "Kasese Town Branch", District: "Kasese"},
	{Key: "fortportal", Code: "FPT", Name: "Fort Portal Branch", District: "Kabarole"},
}

// demoUsers are the logins a tester can use. Staff accounts carry an
// organisation or branch role; the three Twezimbe officers and the two plain
// members are ordinary members with a group-scoped role.
var demoUsers = []userSpec{
	{Key: "management", Name: "Grace Namusoke", Phone: "+256700000001", Gender: "female", DateOfBirth: "1982-04-12", IsStaff: true},
	{Key: "field-rwimi", Name: "Daniel Kato", Phone: "+256700000002", Gender: "male", DateOfBirth: "1988-09-03", IsStaff: true},
	{Key: "verifier", Name: "Sarah Auma", Phone: "+256700000003", Gender: "female", DateOfBirth: "1985-06-21", IsStaff: true},
	{Key: "credit-approver", Name: "Robert Mugisha", Phone: "+256700000004", Gender: "male", DateOfBirth: "1980-11-08", IsStaff: true},
	{Key: "treasurer", Name: "Esther Nabirye", Phone: "+256700000005", Gender: "female", DateOfBirth: "1990-02-17"},
	{Key: "it-admin", Name: "Moses Okello", Phone: "+256700000006", Gender: "male", DateOfBirth: "1986-07-30", IsStaff: true},
	{Key: "auditor", Name: "Patricia Atim", Phone: "+256700000007", Gender: "female", DateOfBirth: "1983-12-05", IsStaff: true},
	{Key: "secretary", Name: "Joan Kembabazi", Phone: "+256700000008", Gender: "female", DateOfBirth: "1991-05-14"},
	{Key: "chairperson", Name: "Peter Byaruhanga", Phone: "+256700000009", Gender: "male", DateOfBirth: "1979-08-26"},
	{Key: "member-twezimbe", Name: "Mary Nakato", Phone: "+256700000010", Gender: "female", DateOfBirth: "1994-03-09"},
	{Key: "member-kyabazinga", Name: "John Ssemakula", Phone: "+256700000011", Gender: "male", DateOfBirth: "1987-10-19"},
	{Key: "field-kasese", Name: "Alice Achieng", Phone: "+256700000012", Gender: "female", DateOfBirth: "1989-01-23", IsStaff: true},
	{Key: "field-fortportal", Name: "Brian Tumusiime", Phone: "+256700000013", Gender: "male", DateOfBirth: "1992-06-11", IsStaff: true},
}

var demoGrants = []grantSpec{
	{UserKey: "management", Role: "management", Scope: "le"},
	{UserKey: "it-admin", Role: "it_admin", Scope: "le"},
	{UserKey: "auditor", Role: "auditor", Scope: "le"},
	{UserKey: "verifier", Role: "verifier", Scope: "le"},
	{UserKey: "credit-approver", Role: "credit_approver", Scope: "branch", BranchKey: "rwimi"},
	{UserKey: "field-rwimi", Role: "field_officer", Scope: "branch", BranchKey: "rwimi"},
	{UserKey: "field-kasese", Role: "field_officer", Scope: "branch", BranchKey: "kasese"},
	{UserKey: "field-fortportal", Role: "field_officer", Scope: "branch", BranchKey: "fortportal"},
	{UserKey: "chairperson", Role: "chairperson", Scope: "group", GroupKey: "twezimbe"},
	{UserKey: "secretary", Role: "secretary", Scope: "group", GroupKey: "twezimbe"},
	{UserKey: "treasurer", Role: "treasurer", Scope: "group", GroupKey: "twezimbe"},
	{UserKey: "member-twezimbe", Role: "member", Scope: "group", GroupKey: "twezimbe"},
	{UserKey: "member-kyabazinga", Role: "member", Scope: "group", GroupKey: "kyabazinga"},
}

// demoGroups span the registration lifecycle so every screen has something to
// show: active groups, one awaiting review, a draft, a returned application, a
// rejection, a suspension and a closed group.
var demoGroups = []groupSpec{
	{
		Key: "twezimbe", Name: "Twezimbe Women's Group", TypeCode: "vsla",
		RegistrationStatus: "active", OperationalStatus: "active",
		BranchKey: "rwimi", FormedOn: "2023-02-12", Members: 14,
		ReviewNote: "Constitution, executive list and bank letter verified.",
		LinkedUsers: map[int]string{
			0: "chairperson", 1: "secretary", 2: "treasurer", 3: "member-twezimbe",
		},
	},
	{
		Key: "kyabazinga", Name: "Kyabazinga Investment Club", TypeCode: "investment_club",
		RegistrationStatus: "active", OperationalStatus: "active",
		BranchKey: "rwimi", FormedOn: "2022-08-06", Members: 12,
		ReviewNote:  "Members' resolution and bank letter verified.",
		LinkedUsers: map[int]string{0: "member-kyabazinga"},
	},
	{
		Key: "bwera", Name: "Bwera Boda Riders SACCO", TypeCode: "sacco",
		RegistrationStatus: "active", OperationalStatus: "active",
		BranchKey: "kasese", FormedOn: "2021-11-15", Members: 16,
		ReviewNote: "SACCO by-laws and registration certificate verified.",
	},
	{
		Key: "nyakato", Name: "Nyakato Market Vendors", TypeCode: "association",
		RegistrationStatus: "active", OperationalStatus: "active",
		BranchKey: "fortportal", FormedOn: "2024-01-24", Members: 11,
		ReviewNote: "Constitution and executive list verified.",
	},
	{
		Key: "bunyonyi", Name: "Bunyonyi Savings Group", TypeCode: "vsla",
		RegistrationStatus: "active", OperationalStatus: "active",
		BranchKey: "fortportal", FormedOn: "2023-06-18", Members: 10,
		ReviewNote: "Group visited and savings records checked.",
	},
	{
		Key: "kigarama", Name: "Kigarama Coffee Cooperative", TypeCode: "cooperative",
		RegistrationStatus: "submitted", OperationalStatus: "pending",
		BranchKey: "rwimi", FormedOn: "2026-10-08", Members: 9,
	},
	{
		Key: "rwenzori-youth", Name: "Rwenzori Youth Association", TypeCode: "association",
		RegistrationStatus: "draft", OperationalStatus: "pending",
		BranchKey: "kasese", FormedOn: "2026-11-20", Members: 6,
	},
	{
		Key: "mukono-market", Name: "Mukono Market SACCO", TypeCode: "sacco",
		RegistrationStatus: "returned", OperationalStatus: "pending",
		BranchKey: "fortportal", FormedOn: "2025-09-02", Members: 8,
		ReviewNote: "Attach the bank letter and the signed members' resolution, then resubmit.",
	},
	{
		Key: "kasese-transporters", Name: "Kasese Transporters SACCO", TypeCode: "sacco",
		RegistrationStatus: "suspended", OperationalStatus: "suspended",
		BranchKey: "kasese", FormedOn: "2020-05-10", Members: 12,
		ReviewNote: "Suspended pending an audit of the savings register.",
	},
	{
		Key: "ntoroko-fisheries", Name: "Ntoroko Fisheries Association", TypeCode: "association",
		RegistrationStatus: "rejected", OperationalStatus: "pending",
		BranchKey: "fortportal", FormedOn: "2025-04-14", Members: 7,
		ReviewNote: "No bank letter or members' resolution was provided.",
	},
	{
		Key: "fort-portal-produce", Name: "Fort Portal Produce Cooperative", TypeCode: "cooperative",
		RegistrationStatus: "closed", OperationalStatus: "closed",
		BranchKey: "fortportal", FormedOn: "2019-03-01", ClosedOn: "2026-06-30", Members: 10,
		ReviewNote: "Closed after the members voted to dissolve.",
	},
}

var demoFirstNames = []string{
	"Aisha", "Brian", "Christine", "David", "Esther", "Francis", "Grace", "Hakim",
	"Irene", "Joseph", "Kevin", "Lydia", "Moses", "Naomi", "Patrick", "Rehema",
	"Samuel", "Teddy", "Violet", "Wilson", "Yasmin", "Zawadi", "Annet", "Bosco",
	"Consolate", "Doreen", "Edwin", "Faith",
}

var demoLastNames = []string{
	"Nabirye", "Okello", "Mugisha", "Auma", "Kato", "Namusoke", "Byaruhanga", "Atim",
	"Kembabazi", "Tumusiime", "Kobusingye", "Wasswa", "Nakato", "Ssemakula", "Achieng",
	"Baluku", "Kyomuhendo", "Ochieng", "Ninsiima", "Mwesigwa",
}
