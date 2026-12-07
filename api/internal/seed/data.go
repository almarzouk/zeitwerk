package seed

// Synthetic German master data. All persons and companies are invented; e-mail
// addresses use the reserved .example top-level domain.

var firstNamesF = []string{
	"Anna", "Lea", "Laura", "Julia", "Sarah", "Lisa", "Katharina", "Sophie", "Marie", "Hannah",
	"Jana", "Lena", "Christina", "Melanie", "Sabine", "Petra", "Nicole", "Stefanie", "Sandra", "Claudia",
	"Miriam", "Franziska", "Ayşe", "Elif", "Natalia", "Olga", "Ewa", "Carina", "Svenja", "Birgit",
	"Kerstin", "Ines", "Janina", "Vanessa", "Tanja", "Leonie", "Emily", "Mia", "Johanna", "Greta",
}

var firstNamesM = []string{
	"Lukas", "Jonas", "Felix", "Maximilian", "Leon", "Paul", "Tim", "Jan", "Niklas", "Florian",
	"Tobias", "Sebastian", "Michael", "Thomas", "Andreas", "Stefan", "Markus", "Daniel", "Christian", "Matthias",
	"Mehmet", "Emre", "Piotr", "Dmitri", "Marco", "Kevin", "Dennis", "Philipp", "Moritz", "Jannik",
	"Frank", "Uwe", "Jürgen", "Holger", "Benedikt", "Fabian", "Simon", "Elias", "Ben", "Noah",
}

var lastNames = []string{
	"Müller", "Schmidt", "Schneider", "Fischer", "Weber", "Meyer", "Wagner", "Becker", "Schulz", "Hoffmann",
	"Schäfer", "Koch", "Bauer", "Richter", "Klein", "Wolf", "Schröder", "Neumann", "Schwarz", "Zimmermann",
	"Braun", "Krüger", "Hofmann", "Hartmann", "Lange", "Schmitt", "Werner", "Schmitz", "Krause", "Meier",
	"Lehmann", "Schmid", "Schulze", "Maier", "Köhler", "Herrmann", "König", "Walter", "Mayer", "Huber",
	"Kaiser", "Fuchs", "Peters", "Lang", "Scholz", "Möller", "Weiß", "Jung", "Hahn", "Schubert",
	"Vogel", "Friedrich", "Keller", "Günther", "Frank", "Berger", "Winkler", "Roth", "Beck", "Lorenz",
	"Baumann", "Franke", "Albrecht", "Schuster", "Simon", "Ludwig", "Böhm", "Winter", "Kraus", "Martin",
	"Yılmaz", "Kaya", "Nowak", "Kowalski", "Popescu", "Rossi", "Petrović", "Ivanova", "Demir", "Şahin",
}

// streets per city for addresses.
var streets = map[string][]string{
	"Münster":  {"Hammer Straße", "Wolbecker Straße", "Warendorfer Straße", "Grevener Straße", "Weseler Straße", "Kanalstraße", "Hansaring", "Steinfurter Straße"},
	"München":  {"Leopoldstraße", "Lindwurmstraße", "Landsberger Straße", "Schleißheimer Straße", "Rosenheimer Straße", "Dachauer Straße", "Fraunhoferstraße", "Belgradstraße"},
	"Augsburg": {"Hermanstraße", "Haunstetter Straße", "Gögginger Straße", "Jakoberstraße"},
	"Lüneburg": {"Bardowicker Straße", "Uelzener Straße", "Soltauer Straße", "Dahlenburger Landstraße", "Vögelsen Weg", "Am Sande"},
}

var zips = map[string][]string{
	"Münster":  {"48143", "48145", "48147", "48149", "48151", "48153", "48155", "48163"},
	"München":  {"80331", "80335", "80337", "80469", "80634", "80798", "81369", "81541"},
	"Augsburg": {"86150", "86152", "86153", "86157"},
	"Lüneburg": {"21335", "21337", "21339"},
}

// person is a fixed key person of a tenant (leads, HR, demo logins).
type person struct {
	First, Last, Title string
	Female             bool
}

// teamSpec describes one team and its staffing.
type teamSpec struct {
	Name, Department, Location string
	Lead                       person
	Size                       int      // including the lead
	Jobs                       []string // job titles, cycled
	Pattern                    string   // schedule pattern key
	Quals                      []string // qualifications given to members
}

// tenantSpec describes a demo company.
type tenantSpec struct {
	Name, Slug, Industry, Street, Zip, City, State string
	Plan                                           string
	Domain                                         string
	PersonnelPrefix                                string
	Locations                                      []locationSpec
	Departments                                    []deptSpec
	Teams                                          []teamSpec
	Admin, HR                                      person
	AdminTeam                                      string
	Model                                          modelSpec
	Templates                                      []templateSpec
	Qualifications                                 []string
	Projects                                       bool
	BaseWageCents                                  int32
}

type locationSpec struct{ Name, Street, Zip, City, State string }
type deptSpec struct{ Name, CostCenter string }

type modelSpec struct {
	Name, Kind   string
	Days         [7]int32 // for a 40 h week
	CoreStart    int      // minutes, flex only
	CoreEnd      int
	OvertimeCap  int32
	UndertimeCap int32
	PartTimeName string
	PartTimeDays [7]int32
	MinijobName  string
	MinijobDays  [7]int32
}

type templateSpec struct {
	Code, Name, Color string
	Start, End, Break int // minutes from midnight; End < Start crosses midnight
}

var tenants = []tenantSpec{
	{
		Name: "Bäckerei Sonnenkorn GmbH", Slug: "sonnenkorn", Plan: "business", Industry: "Handwerk / Bäckerei",
		Street: "Nordstraße 12", Zip: "48149", City: "Münster", State: "NW", Domain: "sonnenkorn.example", PersonnelPrefix: "B",
		Locations: []locationSpec{
			{"Backstube & Filiale Kreuzviertel", "Nordstraße 12", "48149", "Münster", "NW"},
			{"Filiale Hiltrup", "Marktallee 40", "48165", "Münster", "NW"},
			{"Filiale Gievenbeck", "Rüschhausweg 5", "48161", "Münster", "NW"},
		},
		Departments: []deptSpec{{"Produktion", "100"}, {"Verkauf", "200"}, {"Verwaltung", "900"}},
		Admin:       person{"Heinrich", "Sonnenberg", "Geschäftsführer", false},
		HR:          person{"Martina", "Kröger", "Personal & Lohn", true},
		AdminTeam:   "Verwaltung & Logistik",
		Teams: []teamSpec{
			{Name: "Backstube", Department: "Produktion", Location: "Backstube & Filiale Kreuzviertel", Lead: person{"Bernd", "Overbeck", "Bäckermeister", false}, Size: 12,
				Jobs: []string{"Bäcker", "Bäcker", "Konditorin", "Bäcker", "Auszubildender Bäcker", "Produktionshelfer"}, Pattern: "bakery", Quals: []string{"Hygieneschulung (IfSG § 43)"}},
			{Name: "Verkauf Kreuzviertel", Department: "Verkauf", Location: "Backstube & Filiale Kreuzviertel", Lead: person{"Sandra", "Bergmann", "Filialleiterin", true}, Size: 10,
				Jobs: []string{"Bäckereifachverkäuferin", "Verkäufer", "Bäckereifachverkäuferin", "Aushilfe Verkauf"}, Pattern: "retail", Quals: []string{"Hygieneschulung (IfSG § 43)", "Kassenberechtigung"}},
			{Name: "Verkauf Hiltrup", Department: "Verkauf", Location: "Filiale Hiltrup", Lead: person{"Daniela", "Wessels", "Filialleiterin", true}, Size: 9,
				Jobs: []string{"Bäckereifachverkäuferin", "Verkäufer", "Aushilfe Verkauf"}, Pattern: "retail", Quals: []string{"Hygieneschulung (IfSG § 43)", "Kassenberechtigung"}},
			{Name: "Verkauf Gievenbeck", Department: "Verkauf", Location: "Filiale Gievenbeck", Lead: person{"Tobias", "Kemper", "Filialleiter", false}, Size: 9,
				Jobs: []string{"Bäckereifachverkäuferin", "Verkäufer", "Aushilfe Verkauf"}, Pattern: "retail", Quals: []string{"Hygieneschulung (IfSG § 43)", "Kassenberechtigung"}},
			{Name: "Verwaltung & Logistik", Department: "Verwaltung", Location: "Backstube & Filiale Kreuzviertel", Lead: person{"Heinrich", "Sonnenberg", "Geschäftsführer", false}, Size: 5,
				Jobs: []string{"Personal & Lohn", "Buchhaltung", "Fahrer Auslieferung", "Fahrer Auslieferung"}, Pattern: "office_early", Quals: []string{"Führerschein Klasse B"}},
		},
		Model: modelSpec{Name: "Schichtbetrieb Mo–Sa", Kind: "shift", Days: [7]int32{400, 400, 400, 400, 400, 400, 0},
			PartTimeName: "Teilzeit Mo–Sa", PartTimeDays: [7]int32{240, 240, 240, 240, 240, 240, 0}, MinijobName: "Minijob Wochenende", MinijobDays: [7]int32{0, 0, 0, 0, 0, 300, 300}},
		Templates: []templateSpec{
			{"BS", "Backstube", "#b45309", 2 * 60, 10*60 + 30, 30},
			{"F", "Verkauf Früh", "#2563eb", 5*60 + 45, 14*60 + 15, 30},
			{"S", "Verkauf Spät", "#7c3aed", 11*60 + 30, 20 * 60, 30},
			{"SO", "Sonntagsverkauf", "#dc2626", 7*60 + 30, 12 * 60, 0},
			{"V", "Verwaltung", "#0f766e", 7 * 60, 15*60 + 30, 30},
		},
		Qualifications: []string{"Hygieneschulung (IfSG § 43)", "Meisterbrief Bäckerhandwerk", "Kassenberechtigung", "Führerschein Klasse B", "Ersthelfer"},
		BaseWageCents:  1450,
	},
	{
		Name: "Ingenieurbüro Albrecht GmbH", Slug: "albrecht", Plan: "starter", Industry: "Ingenieurdienstleistungen",
		Street: "Landsberger Straße 110", Zip: "80339", City: "München", State: "BY", Domain: "ib-albrecht.example", PersonnelPrefix: "A",
		Locations: []locationSpec{
			{"Büro München", "Landsberger Straße 110", "80339", "München", "BY"},
			{"Büro Augsburg", "Hermanstraße 21", "86150", "Augsburg", "BY"},
		},
		Departments: []deptSpec{{"Tragwerksplanung", "310"}, {"Technische Gebäudeausrüstung", "320"}, {"Verwaltung", "900"}},
		Admin:       person{"Katrin", "Albrecht", "Geschäftsführerin", true},
		HR:          person{"Florian", "Reiter", "Personal & Office", false},
		AdminTeam:   "Verwaltung",
		Teams: []teamSpec{
			{Name: "Tragwerksplanung", Department: "Tragwerksplanung", Location: "Büro München", Lead: person{"Johannes", "Brandl", "Teamleiter Tragwerk", false}, Size: 10,
				Jobs: []string{"Bauingenieurin", "Bauingenieur", "Technischer Zeichner", "Werkstudentin Bauingenieurwesen"}, Pattern: "flex", Quals: []string{"Nachweisberechtigung"}},
			{Name: "TGA", Department: "Technische Gebäudeausrüstung", Location: "Büro Augsburg", Lead: person{"Veronika", "Huber", "Teamleiterin TGA", true}, Size: 9,
				Jobs: []string{"Ingenieur Versorgungstechnik", "Ingenieurin Elektrotechnik", "Technische Systemplanerin", "Werkstudent TGA"}, Pattern: "flex", Quals: []string{"BIM-Koordination"}},
			{Name: "Verwaltung", Department: "Verwaltung", Location: "Büro München", Lead: person{"Katrin", "Albrecht", "Geschäftsführerin", true}, Size: 6,
				Jobs: []string{"Personal & Office", "Projektassistenz", "Buchhaltung", "Sekretariat"}, Pattern: "flex", Quals: []string{"Ersthelfer"}},
		},
		Model: modelSpec{Name: "Gleitzeit Mo–Fr", Kind: "flex", Days: [7]int32{480, 480, 480, 480, 480, 0, 0}, CoreStart: 10 * 60, CoreEnd: 15 * 60,
			OvertimeCap: 40 * 60, UndertimeCap: 10 * 60, PartTimeName: "Teilzeit Gleitzeit", PartTimeDays: [7]int32{300, 300, 300, 300, 0, 0, 0},
			MinijobName: "Werkstudierende", MinijobDays: [7]int32{0, 480, 240, 480, 0, 0, 0}},
		Qualifications: []string{"Nachweisberechtigung", "BIM-Koordination", "Brandschutzbeauftragte", "Ersthelfer", "SiGeKo"},
		Projects:       true,
		BaseWageCents:  2850,
	},
	{
		Name: "Hotel Alte Post Lüneburg", Slug: "altepost", Plan: "enterprise", Industry: "Hotellerie & Gastronomie",
		Street: "Am Sande 8", Zip: "21335", City: "Lüneburg", State: "NI", Domain: "altepost-lueneburg.example", PersonnelPrefix: "H",
		Locations:   []locationSpec{{"Hotel Alte Post", "Am Sande 8", "21335", "Lüneburg", "NI"}},
		Departments: []deptSpec{{"Empfang", "410"}, {"Housekeeping", "420"}, {"Küche", "430"}, {"Service", "440"}, {"Verwaltung", "900"}},
		Admin:       person{"Christoph", "Wendland", "Hoteldirektor", false},
		HR:          person{"Nadine", "Petersen", "Personalreferentin", true},
		AdminTeam:   "Verwaltung",
		Teams: []teamSpec{
			{Name: "Rezeption", Department: "Empfang", Location: "Hotel Alte Post", Lead: person{"Melanie", "Thiele", "Empfangschefin", true}, Size: 7,
				Jobs: []string{"Rezeptionist", "Rezeptionistin", "Nachtportier", "Hotelfachfrau"}, Pattern: "reception", Quals: []string{"Kassenberechtigung"}},
			{Name: "Housekeeping", Department: "Housekeeping", Location: "Hotel Alte Post", Lead: person{"Agnieszka", "Nowak", "Hausdame", true}, Size: 8,
				Jobs: []string{"Zimmerfrau", "Roomboy", "Zimmerfrau", "Aushilfe Housekeeping"}, Pattern: "housekeeping", Quals: []string{}},
			{Name: "Küche", Department: "Küche", Location: "Hotel Alte Post", Lead: person{"Ralf", "Ehlers", "Küchenchef", false}, Size: 7,
				Jobs: []string{"Koch", "Köchin", "Jungkoch", "Küchenhilfe"}, Pattern: "kitchen", Quals: []string{"Hygieneschulung (IfSG § 43)"}},
			{Name: "Service", Department: "Service", Location: "Hotel Alte Post", Lead: person{"Jens", "Burmester", "Restaurantleiter", false}, Size: 5,
				Jobs: []string{"Servicekraft", "Restaurantfachfrau", "Aushilfe Service"}, Pattern: "service", Quals: []string{"Kassenberechtigung"}},
			{Name: "Verwaltung", Department: "Verwaltung", Location: "Hotel Alte Post", Lead: person{"Christoph", "Wendland", "Hoteldirektor", false}, Size: 3,
				Jobs: []string{"Personalreferentin", "Buchhaltung"}, Pattern: "office", Quals: []string{"Ersthelfer"}},
		},
		Model: modelSpec{Name: "Schichtdienst 7 Tage", Kind: "shift", Days: [7]int32{343, 343, 343, 343, 343, 343, 342},
			PartTimeName: "Teilzeit 7 Tage", PartTimeDays: [7]int32{206, 206, 206, 206, 206, 205, 205}, MinijobName: "Minijob Gastronomie", MinijobDays: [7]int32{0, 0, 0, 0, 300, 300, 0}},
		Templates: []templateSpec{
			{"RF", "Rezeption Früh", "#2563eb", 6*60 + 30, 15 * 60, 30},
			{"RS", "Rezeption Spät", "#7c3aed", 14*60 + 30, 23 * 60, 30},
			{"N", "Nachtdienst", "#1e293b", 22*60 + 30, 7*60 + 15, 45},
			{"HK", "Housekeeping", "#0d9488", 7*60 + 30, 16 * 60, 30},
			{"KF", "Küche Früh", "#ea580c", 6 * 60, 14*60 + 30, 30},
			{"KS", "Küche Spät", "#c2410c", 14*60 + 45, 23*60 + 15, 30},
			{"SV", "Service Abend", "#db2777", 15 * 60, 23*60 + 30, 30},
			{"SF", "Service Frühstück", "#f59e0b", 6*60 + 30, 12 * 60, 0},
		},
		Qualifications: []string{"Hygieneschulung (IfSG § 43)", "Kassenberechtigung", "Ersthelfer", "Barista-Zertifikat"},
		BaseWageCents:  1390,
	},
}
