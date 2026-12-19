package catalog

import "testing"

func TestBundledCatalog(t *testing.T) {
	c, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	counts := c.Counts()
	if counts["AIS"] != 11 || counts["UTD24"] != 24 || counts["FT50"] != 50 || counts["all"] != 59 {
		t.Fatal(counts)
	}
	for name, mutate := range map[string]func(*Catalog){
		"duplicate alias":  func(c *Catalog) { c.Journals[0].Aliases = append(c.Journals[0].Aliases, c.Journals[1].Title) },
		"invalid ISSN":     func(c *Catalog) { c.Journals[0].ISSNs[0].ISSN = "1234-0000" },
		"reserved code":    func(c *Catalog) { c.Versions[0].Code = "ALL" },
		"duplicate member": func(c *Catalog) { v := &c.Versions[0]; v.Members = append(v.Members, v.Members[0]) },
		"unknown title":    func(c *Catalog) { c.Versions[0].Members[0] = "?" },
		"overlap":          func(c *Catalog) { v := c.Versions[0]; v.Version = "other"; c.Versions = append(c.Versions, v) },
	} {
		t.Run(name, func(t *testing.T) {
			c, err := Load()
			if err != nil {
				t.Fatal(err)
			}
			mutate(c)
			if c.validate() == nil {
				t.Fatal("accepted invalid catalog")
			}
		})
	}
}
