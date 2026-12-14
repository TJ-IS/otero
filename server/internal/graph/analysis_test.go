package graph

import "testing"

func nodeByID(result Result, id int) Node {
	for _, node := range result.Nodes {
		if node.ID == id {
			return node
		}
	}
	return Node{}
}

func TestAnalyzeHandlesEmptyAndIsolatedGraphs(t *testing.T) {
	empty := Analyze(nil, nil)
	if len(empty.Nodes) != 0 || empty.Stats.NodeCount != 0 || empty.Stats.Density != 0 {
		t.Fatalf("unexpected empty result: %+v", empty)
	}

	singleton := Analyze([]InputNode{{ID: 1, PaperCount: 2}}, nil)
	if singleton.Stats.ComponentCount != 1 || singleton.Stats.IsolatedNodeCount != 1 {
		t.Fatalf("unexpected singleton stats: %+v", singleton.Stats)
	}
	if singleton.Nodes[0].Metrics != (Metrics{}) {
		t.Fatalf("unexpected singleton metrics: %+v", singleton.Nodes[0].Metrics)
	}
}

func TestAnalyzeCalculatesMetrics(t *testing.T) {
	nodes := []InputNode{{ID: 1, PaperCount: 1}, {ID: 2, PaperCount: 2}, {ID: 3, PaperCount: 3}, {ID: 4, PaperCount: 4}}
	edges := []InputEdge{
		{Source: 1, Target: 2, Weight: 2},
		{Source: 2, Target: 3, Weight: 1},
		{Source: 3, Target: 1, Weight: 1},
		{Source: 3, Target: 4, Weight: 1},
	}
	result := Analyze(nodes, edges)
	if got := nodeByID(result, 1).Metrics; got.Degree != 2 || got.WeightedDegree != 3 || got.Core != 2 {
		t.Fatalf("node 1 metrics = %+v", got)
	}
	if got := nodeByID(result, 4).Metrics; got.Degree != 1 || got.Core != 1 {
		t.Fatalf("node 4 metrics = %+v", got)
	}
	if nodeByID(result, 3).Metrics.Betweenness <= nodeByID(result, 1).Metrics.Betweenness {
		t.Fatal("bridge node should have higher betweenness")
	}
}

func TestAnalyzeFindsTwoCommunities(t *testing.T) {
	nodes := []InputNode{{ID: 1}, {ID: 2}, {ID: 3}, {ID: 4}, {ID: 5}, {ID: 6}}
	edges := []InputEdge{
		{Source: 1, Target: 2, Weight: 3},
		{Source: 1, Target: 3, Weight: 3},
		{Source: 2, Target: 3, Weight: 3},
		{Source: 4, Target: 5, Weight: 3},
		{Source: 4, Target: 6, Weight: 3},
		{Source: 5, Target: 6, Weight: 3},
		{Source: 3, Target: 4, Weight: 1},
	}
	result := Analyze(nodes, edges)
	if result.Stats.CommunityCount != 2 {
		t.Fatalf("communityCount = %d", result.Stats.CommunityCount)
	}
	if nodeByID(result, 1).Community != nodeByID(result, 3).Community {
		t.Fatal("nodes 1 and 3 should share a community")
	}
	if nodeByID(result, 4).Community != nodeByID(result, 6).Community {
		t.Fatal("nodes 4 and 6 should share a community")
	}
	if nodeByID(result, 3).Community == nodeByID(result, 4).Community {
		t.Fatal("bridge nodes should be in different communities")
	}
}

func TestAnalyzeAggregatesMultiLevelCommunities(t *testing.T) {
	nodes := make([]InputNode, 200)
	edges := make([]InputEdge, 0, 199)
	for index := range nodes {
		nodes[index] = InputNode{ID: index}
		if index > 0 {
			edges = append(edges, InputEdge{Source: index - 1, Target: index, Weight: 1})
		}
	}
	result := Analyze(nodes, edges)
	if result.Stats.CommunityCount >= 40 {
		t.Fatalf("communityCount = %d", result.Stats.CommunityCount)
	}
	if result.Stats.Modularity <= 0.8 {
		t.Fatalf("modularity = %f", result.Stats.Modularity)
	}
}
