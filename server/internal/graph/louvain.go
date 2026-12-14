package graph

import (
	"math"
	"sort"
)

const tieEpsilon = 1e-10

type louvainIndex struct {
	c            int
	m            float64
	e            int
	u            int
	resolution   float64
	originalN    int
	neighborhood []int
	weights      []float64
	loops        []float64
	starts       []int
	belongings   []int
	mapping      []int
	counts       []int
	unused       []int
	totalWeights []float64
}

func detectCommunities(adjacency [][]weightedNeighbor) ([]int, float64) {
	n := len(adjacency)
	if n == 0 {
		return []int{}, 0
	}
	edgeCount := 0
	for _, neighbors := range adjacency {
		edgeCount += len(neighbors)
	}
	edgeCount /= 2
	if edgeCount == 0 {
		out := make([]int, n)
		for index := range out {
			out[index] = index
		}
		return out, 0
	}
	index := newLouvainIndex(adjacency)
	runLouvain(index)
	return index.mapping, roundMetric(index.modularity())
}

func newLouvainIndex(adjacency [][]weightedNeighbor) *louvainIndex {
	n := len(adjacency)
	edgeCount := 0
	for _, neighbors := range adjacency {
		edgeCount += len(neighbors)
	}
	edgeCount /= 2
	size := edgeCount * 2
	index := &louvainIndex{
		c:            n,
		resolution:   1,
		originalN:    n,
		neighborhood: make([]int, size),
		weights:      make([]float64, size),
		loops:        make([]float64, n),
		starts:       make([]int, n+1),
		belongings:   make([]int, n),
		mapping:      make([]int, n),
		counts:       make([]int, n),
		unused:       make([]int, n),
		totalWeights: make([]float64, n),
	}

	type edge struct {
		source, target int
		weight         float64
	}
	edges := make([]edge, 0, edgeCount)
	for source := 0; source < n; source++ {
		index.starts[source+1] = index.starts[source] + len(adjacency[source])
		for _, neighbor := range adjacency[source] {
			if source < neighbor.index {
				edges = append(edges, edge{source, neighbor.index, neighbor.weight})
			}
		}
	}
	index.e = size
	index.starts[n] = size

	// The Node index fills the neighborhood arrays by decrementing each start
	// pointer while walking edges in insertion order. Preserve that layout.
	cursor := append([]int(nil), index.starts[:n]...)
	for node := range cursor {
		cursor[node] = index.starts[node+1]
	}
	for _, edge := range edges {
		index.m += edge.weight
		index.totalWeights[edge.source] += edge.weight
		index.totalWeights[edge.target] += edge.weight
		cursor[edge.source]--
		cursor[edge.target]--
		index.neighborhood[cursor[edge.source]] = edge.target
		index.neighborhood[cursor[edge.target]] = edge.source
		index.weights[cursor[edge.source]] = edge.weight
		index.weights[cursor[edge.target]] = edge.weight
	}
	for node := 0; node < n; node++ {
		index.belongings[node] = node
		index.mapping[node] = node
		index.counts[node] = 1
	}
	return index
}

func runLouvain(index *louvainIndex) {
	moveWasMade := true
	for moveWasMade {
		limit := index.c
		moveWasMade = false

		queue := make([]int, 0, limit)
		inQueue := make([]bool, limit)
		for node := 0; node < limit; node++ {
			queue = append(queue, node)
			inQueue[node] = true
		}
		enqueue := func(node int) {
			if node < 0 || node >= limit || inQueue[node] {
				return
			}
			inQueue[node] = true
			queue = append(queue, node)
		}

		for head := 0; head < len(queue); head++ {
			node := queue[head]
			inQueue[node] = false
			degree := 0.0
			communityWeights := make([]float64, 0)
			communityByID := make(map[int]int)
			communityIDs := make([]int, 0)
			addWeight := func(community int, weight float64) {
				position, ok := communityByID[community]
				if !ok {
					position = len(communityWeights)
					communityByID[community] = position
					communityWeights = append(communityWeights, 0)
					communityIDs = append(communityIDs, community)
				}
				communityWeights[position] += weight
			}
			currentCommunity := index.belongings[node]
			for position := index.starts[node]; position < index.starts[node+1]; position++ {
				neighbor := index.neighborhood[position]
				weight := index.weights[position]
				degree += weight
				addWeight(index.belongings[neighbor], weight)
			}

			bestDelta := index.fastDeltaWithOwnCommunity(
				node,
				degree,
				communityWeight(communityIDs, communityWeights, communityByID, currentCommunity),
				currentCommunity,
			)
			bestCommunity := currentCommunity
			for position, target := range communityIDs {
				if target == currentCommunity {
					continue
				}
				delta := index.fastDelta(node, degree, communityWeights[position], target)
				if tieBreaker(bestCommunity, currentCommunity, target, delta, bestDelta) {
					bestDelta = delta
					bestCommunity = target
				}
			}

			if bestDelta < 0 {
				bestCommunity = index.isolate(node, degree)
				if bestCommunity == currentCommunity {
					continue
				}
			} else if bestCommunity == currentCommunity {
				continue
			} else {
				index.move(node, degree, bestCommunity)
			}

			moveWasMade = true
			for position := index.starts[node]; position < index.starts[node+1]; position++ {
				neighbor := index.neighborhood[position]
				if index.belongings[neighbor] != bestCommunity {
					enqueue(neighbor)
				}
			}
		}
		if moveWasMade {
			index.zoomOut()
		}
	}
}

func communityWeight(ids []int, weights []float64, positions map[int]int, community int) float64 {
	position, ok := positions[community]
	if !ok {
		return 0
	}
	return weights[position]
}

func tieBreaker(bestCommunity, currentCommunity, targetCommunity int, delta, bestDelta float64) bool {
	if math.Abs(delta-bestDelta) < tieEpsilon {
		if bestCommunity == currentCommunity {
			return false
		}
		return targetCommunity > bestCommunity
	}
	return delta > bestDelta
}

func (index *louvainIndex) isolate(node int, degree float64) int {
	current := index.belongings[node]
	if index.counts[current] == 1 {
		return current
	}
	index.u--
	newCommunity := index.unused[index.u]
	loops := index.loops[node]
	index.totalWeights[current] -= degree + loops
	index.totalWeights[newCommunity] += degree + loops
	index.belongings[node] = newCommunity
	index.counts[current]--
	index.counts[newCommunity]++
	return newCommunity
}

func (index *louvainIndex) move(node int, degree float64, target int) {
	current := index.belongings[node]
	loops := index.loops[node]
	index.totalWeights[current] -= degree + loops
	index.totalWeights[target] += degree + loops
	index.belongings[node] = target
	index.counts[current]--
	index.counts[target]++
	if index.counts[current] == 0 {
		index.unused[index.u] = current
		index.u++
	}
}

func (index *louvainIndex) fastDelta(node int, degree, targetCommunityDegree float64, target int) float64 {
	degree += index.loops[node]
	return targetCommunityDegree -
		(degree*index.totalWeights[target]*index.resolution)/(2*index.m)
}

func (index *louvainIndex) fastDeltaWithOwnCommunity(node int, degree, targetCommunityDegree float64, target int) float64 {
	degree += index.loops[node]
	return targetCommunityDegree -
		(degree*(index.totalWeights[target]-degree)*index.resolution)/(2*index.m)
}

func (index *louvainIndex) zoomOut() {
	type induced struct {
		neighbors      map[int]float64
		totalWeight    float64
		internalWeight float64
	}
	inducedGraph := make([]induced, 0, index.c)
	newLabels := make(map[int]int, index.c)
	for node := 0; node < index.c; node++ {
		community := index.belongings[node]
		if _, ok := newLabels[community]; !ok {
			newLabels[community] = len(inducedGraph)
			inducedGraph = append(inducedGraph, induced{
				neighbors:   map[int]float64{},
				totalWeight: index.totalWeights[community],
			})
		}
		index.belongings[node] = newLabels[community]
	}

	for node := 0; node < index.originalN; node++ {
		index.mapping[node] = index.belongings[index.mapping[node]]
	}

	for node := 0; node < index.c; node++ {
		community := index.belongings[node]
		item := &inducedGraph[community]
		item.internalWeight += index.loops[node]
		for position := index.starts[node]; position < index.starts[node+1]; position++ {
			neighbor := index.neighborhood[position]
			neighborCommunity := index.belongings[neighbor]
			if community == neighborCommunity {
				item.internalWeight += index.weights[position]
				continue
			}
			item.neighbors[neighborCommunity] += index.weights[position]
		}
	}

	index.c = len(inducedGraph)
	cursor := 0
	for community := 0; community < index.c; community++ {
		item := inducedGraph[community]
		index.totalWeights[community] = item.totalWeight
		index.loops[community] = item.internalWeight
		index.counts[community] = 1
		index.starts[community] = cursor
		index.belongings[community] = community

		neighbors := make([]int, 0, len(item.neighbors))
		for neighbor := range item.neighbors {
			neighbors = append(neighbors, neighbor)
		}
		sort.Ints(neighbors)
		for _, neighbor := range neighbors {
			index.neighborhood[cursor] = neighbor
			index.weights[cursor] = item.neighbors[neighbor]
			cursor++
		}
	}
	index.starts[index.c] = cursor
	index.e = cursor
	index.u = 0
}

func (index *louvainIndex) modularity() float64 {
	internalWeights := make([]float64, index.c)
	for node := 0; node < index.c; node++ {
		community := index.belongings[node]
		internalWeights[community] += index.loops[node]
		for position := index.starts[node]; position < index.starts[node+1]; position++ {
			neighbor := index.neighborhood[position]
			if index.belongings[neighbor] == community {
				internalWeights[community] += index.weights[position]
			}
		}
	}
	total := 0.0
	twoM := 2 * index.m
	for community := 0; community < index.c; community++ {
		total += internalWeights[community]/twoM -
			math.Pow(index.totalWeights[community]/twoM, 2)*index.resolution
	}
	return total
}
