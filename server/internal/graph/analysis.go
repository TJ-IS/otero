// Package graph contains the deterministic co-authorship network metrics used
// by the author graph endpoint.
package graph

import (
	"math"
	"sort"
)

// InputNode is one node before analysis.
type InputNode struct {
	ID         int
	Name       string
	PaperCount int
}

// InputEdge is one undirected weighted edge before analysis.
type InputEdge struct {
	Source int
	Target int
	Weight int
}

// Metrics describes one displayed node.
type Metrics struct {
	Degree         int     `json:"degree"`
	WeightedDegree float64 `json:"weightedDegree"`
	Betweenness    float64 `json:"betweenness"`
	Core           int     `json:"core"`
}

// Node is one analyzed node.
type Node struct {
	ID         int     `json:"id"`
	Name       string  `json:"name"`
	PaperCount int     `json:"paperCount"`
	Community  int     `json:"community"`
	Component  int     `json:"component"`
	Metrics    Metrics `json:"metrics"`
}

// Community is the aggregate size of one detected community.
type Community struct {
	ID         int `json:"id"`
	NodeCount  int `json:"nodeCount"`
	PaperCount int `json:"paperCount"`
}

// Stats describes the displayed induced network.
type Stats struct {
	NodeCount            int     `json:"nodeCount"`
	EdgeCount            int     `json:"edgeCount"`
	CommunityCount       int     `json:"communityCount"`
	ComponentCount       int     `json:"componentCount"`
	LargestComponentSize int     `json:"largestComponentSize"`
	IsolatedNodeCount    int     `json:"isolatedNodeCount"`
	Density              float64 `json:"density"`
	Modularity           float64 `json:"modularity"`
}

// Result is the analyzed graph.
type Result struct {
	Nodes       []Node
	Communities []Community
	Stats       Stats
}

type weightedNeighbor struct {
	index  int
	weight float64
}

type normalizedGraph struct {
	nodes     []InputNode
	adjacency [][]weightedNeighbor
	edgeCount int
}

// Analyze adds deterministic topology metrics and communities to the graph.
func Analyze(nodes []InputNode, edges []InputEdge) Result {
	normalized := normalize(nodes, edges)
	componentByIndex, componentSizes := connectedComponents(normalized.adjacency)
	communities, modularity := detectCommunities(normalized.adjacency)

	connectedCommunityIDs := make([]int, 0)
	seenCommunity := make(map[int]bool)
	for index, community := range communities {
		if len(normalized.adjacency[index]) == 0 || seenCommunity[community] {
			continue
		}
		seenCommunity[community] = true
		connectedCommunityIDs = append(connectedCommunityIDs, community)
	}
	sort.Ints(connectedCommunityIDs)
	stableCommunity := make(map[int]int, len(connectedCommunityIDs))
	for index, id := range connectedCommunityIDs {
		stableCommunity[id] = index
	}

	betweenness := betweennessCentrality(normalized.adjacency)
	core := coreNumbers(normalized.adjacency)
	analyzed := make([]Node, len(normalized.nodes))
	for index, input := range normalized.nodes {
		community := -1
		if len(normalized.adjacency[index]) > 0 {
			community = stableCommunity[communities[index]]
		}
		weightedDegree := 0.0
		for _, neighbor := range normalized.adjacency[index] {
			weightedDegree += neighbor.weight
		}
		analyzed[index] = Node{
			ID:         input.ID,
			Name:       input.Name,
			PaperCount: input.PaperCount,
			Community:  community,
			Component:  componentByIndex[index],
			Metrics: Metrics{
				Degree:         len(normalized.adjacency[index]),
				WeightedDegree: roundMetric(weightedDegree),
				Betweenness:    betweenness[index],
				Core:           core[index],
			},
		}
	}

	summaries := make([]Community, len(connectedCommunityIDs))
	for id := range summaries {
		summaries[id].ID = id
	}
	isolated := 0
	for index, node := range analyzed {
		if len(normalized.adjacency[index]) == 0 {
			isolated++
		}
		if node.Community < 0 {
			continue
		}
		summaries[node.Community].NodeCount++
		summaries[node.Community].PaperCount += node.PaperCount
	}

	n := len(analyzed)
	density := 0.0
	if n > 1 {
		density = roundMetric(float64(2*normalized.edgeCount) / float64(n*(n-1)))
	}
	stats := Stats{
		NodeCount:            n,
		EdgeCount:            normalized.edgeCount,
		CommunityCount:       len(connectedCommunityIDs),
		ComponentCount:       len(componentSizes),
		LargestComponentSize: firstOrZero(componentSizes),
		IsolatedNodeCount:    isolated,
		Density:              density,
		Modularity:           modularity,
	}
	return Result{Nodes: analyzed, Communities: summaries, Stats: stats}
}

func firstOrZero(values []int) int {
	if len(values) == 0 {
		return 0
	}
	return values[0]
}

func normalize(nodes []InputNode, edges []InputEdge) normalizedGraph {
	sortedNodes := append([]InputNode(nil), nodes...)
	sort.SliceStable(sortedNodes, func(i, j int) bool {
		return sortedNodes[i].ID < sortedNodes[j].ID
	})
	indexByID := make(map[int]int, len(sortedNodes))
	for index, node := range sortedNodes {
		indexByID[node.ID] = index
	}

	type edgeKey struct{ source, target int }
	weights := make(map[edgeKey]float64)
	for _, edge := range edges {
		source, sourceOK := indexByID[edge.Source]
		target, targetOK := indexByID[edge.Target]
		weight := float64(edge.Weight)
		if !sourceOK || !targetOK || source == target || math.IsNaN(weight) || math.IsInf(weight, 0) || weight <= 0 {
			continue
		}
		if source > target {
			source, target = target, source
		}
		weights[edgeKey{source, target}] += weight
	}

	type stableEdge struct {
		source, target int
		weight         float64
	}
	stable := make([]stableEdge, 0, len(weights))
	for key, weight := range weights {
		stable = append(stable, stableEdge{key.source, key.target, weight})
	}
	sort.Slice(stable, func(i, j int) bool {
		if stable[i].source != stable[j].source {
			return stable[i].source < stable[j].source
		}
		return stable[i].target < stable[j].target
	})

	adjacency := make([][]weightedNeighbor, len(sortedNodes))
	for _, edge := range stable {
		adjacency[edge.source] = append(adjacency[edge.source], weightedNeighbor{edge.target, edge.weight})
		adjacency[edge.target] = append(adjacency[edge.target], weightedNeighbor{edge.source, edge.weight})
	}
	return normalizedGraph{nodes: sortedNodes, adjacency: adjacency, edgeCount: len(stable)}
}

func connectedComponents(adjacency [][]weightedNeighbor) ([]int, []int) {
	componentByIndex := make([]int, len(adjacency))
	for index := range componentByIndex {
		componentByIndex[index] = -1
	}
	type component struct {
		oldID   int
		members []int
	}
	components := make([]component, 0)
	for start := range adjacency {
		if componentByIndex[start] != -1 {
			continue
		}
		id := len(components)
		members := make([]int, 0)
		stack := []int{start}
		componentByIndex[start] = id
		for len(stack) > 0 {
			node := stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			members = append(members, node)
			for _, neighbor := range adjacency[node] {
				if componentByIndex[neighbor.index] != -1 {
					continue
				}
				componentByIndex[neighbor.index] = id
				stack = append(stack, neighbor.index)
			}
		}
		components = append(components, component{oldID: id, members: members})
	}

	sort.SliceStable(components, func(i, j int) bool {
		if len(components[i].members) != len(components[j].members) {
			return len(components[i].members) > len(components[j].members)
		}
		return components[i].members[0] < components[j].members[0]
	})
	stableID := make(map[int]int, len(components))
	sizes := make([]int, len(components))
	for index, item := range components {
		stableID[item.oldID] = index
		sizes[index] = len(item.members)
	}
	for index := range componentByIndex {
		componentByIndex[index] = stableID[componentByIndex[index]]
	}
	return componentByIndex, sizes
}

func betweennessCentrality(adjacency [][]weightedNeighbor) []float64 {
	n := len(adjacency)
	centrality := make([]float64, n)
	if n < 3 {
		return centrality
	}
	for source := 0; source < n; source++ {
		stack := make([]int, 0, n)
		predecessors := make([][]int, n)
		paths := make([]float64, n)
		distance := make([]int, n)
		for index := range distance {
			distance[index] = -1
		}
		queue := make([]int, 0, n)
		paths[source] = 1
		distance[source] = 0
		queue = append(queue, source)

		for head := 0; head < len(queue); head++ {
			node := queue[head]
			stack = append(stack, node)
			for _, neighbor := range adjacency[node] {
				if distance[neighbor.index] < 0 {
					distance[neighbor.index] = distance[node] + 1
					queue = append(queue, neighbor.index)
				}
				if distance[neighbor.index] == distance[node]+1 {
					paths[neighbor.index] += paths[node]
					predecessors[neighbor.index] = append(predecessors[neighbor.index], node)
				}
			}
		}

		dependency := make([]float64, n)
		for len(stack) > 0 {
			node := stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			for _, predecessor := range predecessors[node] {
				if paths[node] > 0 {
					dependency[predecessor] += (paths[predecessor] / paths[node]) * (1 + dependency[node])
				}
			}
			if node != source {
				centrality[node] += dependency[node]
			}
		}
	}

	denominator := float64((n - 1) * (n - 2))
	for index := range centrality {
		centrality[index] = roundMetric(centrality[index] / denominator)
	}
	return centrality
}

func coreNumbers(adjacency [][]weightedNeighbor) []int {
	n := len(adjacency)
	degrees := make([]int, n)
	for index := range adjacency {
		degrees[index] = len(adjacency[index])
	}
	active := make([]bool, n)
	core := make([]int, n)
	for index := range active {
		active[index] = true
	}
	for removed := 0; removed < n; removed++ {
		candidate := -1
		for index := 0; index < n; index++ {
			if !active[index] {
				continue
			}
			if candidate == -1 || degrees[index] < degrees[candidate] {
				candidate = index
			}
		}
		if candidate == -1 {
			break
		}
		active[candidate] = false
		core[candidate] = degrees[candidate]
		for _, neighbor := range adjacency[candidate] {
			if active[neighbor.index] && degrees[neighbor.index] > degrees[candidate] {
				degrees[neighbor.index]--
			}
		}
	}
	return core
}

func roundMetric(value float64) float64 {
	if math.IsNaN(value) || math.IsInf(value, 0) {
		return 0
	}
	return math.Round(value*1e6) / 1e6
}
