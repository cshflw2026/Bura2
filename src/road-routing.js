/**
 * Pure Dijkstra shortest-path routing and node lookup over the coastal road graph.
 * Zero DOM, zero WebGL, zero Math.random().
 */

export function findClosestNode(graph, x, z) {
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < graph.nodes.length; i++) {
    const n = graph.nodes[i];
    const d = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  return best;
}

export function findMatchingEdge(graph, x, z, dirZ = 0) {
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < graph.edges.length; i++) {
    const e = graph.edges[i];
    if (dirZ !== 0 && e.axis === 'z' && e.dir !== dirZ) continue;
    const dx = e.endX - e.startX;
    const dz = e.endZ - e.startZ;
    const lenSq = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - e.startX) * dx + (z - e.startZ) * dz) / lenSq));
    const px = e.startX + dx * t;
    const pz = e.startZ + dz * t;
    const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (dSq < bestD) {
      bestD = dSq;
      best = { edge: e, s: t * e.travelLength };
    }
  }
  return best;
}

export function findShortestPath(graph, fromNodeId, toNodeId) {
  if (!graph.nodeById.has(fromNodeId) || !graph.nodeById.has(toNodeId)) {
    return null;
  }
  if (fromNodeId === toNodeId) {
    const n = graph.nodeById.get(fromNodeId);
    return {
      distance: 0,
      nodeIds: [n.id],
      edgeIds: [],
      waypoints: [{ x: n.x, z: n.z, nodeId: n.id }],
    };
  }

  const dist = new Map();
  const prevNode = new Map();
  const prevEdge = new Map();
  const visited = new Set();

  for (let i = 0; i < graph.nodes.length; i++) {
    dist.set(graph.nodes[i].id, Infinity);
  }
  dist.set(fromNodeId, 0);

  while (visited.size < graph.nodes.length) {
    let uId = null;
    let bestD = Infinity;
    for (let i = 0; i < graph.nodes.length; i++) {
      const id = graph.nodes[i].id;
      if (!visited.has(id) && dist.get(id) < bestD) {
        bestD = dist.get(id);
        uId = id;
      }
    }
    if (uId === null || bestD === Infinity || uId === toNodeId) break;
    visited.add(uId);

    const u = graph.nodeById.get(uId);
    for (let i = 0; i < u.outEdgeIds.length; i++) {
      const e = graph.edgeById.get(u.outEdgeIds[i]);
      if (visited.has(e.to)) continue;
      const alt = bestD + e.length;
      if (alt < dist.get(e.to)) {
        dist.set(e.to, alt);
        prevNode.set(e.to, uId);
        prevEdge.set(e.to, e.id);
      }
    }
  }

  const totalDist = dist.get(toNodeId);
  if (!Number.isFinite(totalDist)) return null;

  const nodeIds = [];
  const edgeIds = [];
  let cur = toNodeId;
  while (cur !== undefined) {
    nodeIds.push(cur);
    const pe = prevEdge.get(cur);
    if (pe) edgeIds.push(pe);
    cur = prevNode.get(cur);
  }
  nodeIds.reverse();
  edgeIds.reverse();

  const waypoints = nodeIds.map((id) => {
    const n = graph.nodeById.get(id);
    return { x: n.x, z: n.z, nodeId: id };
  });

  return { distance: Math.round(totalDist), nodeIds, edgeIds, waypoints };
}
