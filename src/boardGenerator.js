// Board generator for 3-4 player (19 hexes) and 5-6 player (30 hexes) island boards

export const RESOURCE_LABELS = {
  holz: 'Holz (Wald)',
  schaf: 'Wolle (Weide)',
  weizen: 'Weizen (Acker)',
  lehm: 'Lehm (Hügelland)',
  erz: 'Erz (Gebirge)',
  wueste: 'Wüste',
};

const DECKS = {
  '3-4': {
    resources: [
      ...Array(4).fill('holz'),
      ...Array(4).fill('schaf'),
      ...Array(4).fill('weizen'),
      ...Array(3).fill('lehm'),
      ...Array(3).fill('erz'),
      'wueste',
    ],
    tokens: [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12],
  },
  '5-6': {
    resources: [
      ...Array(6).fill('holz'),
      ...Array(6).fill('schaf'),
      ...Array(6).fill('weizen'),
      ...Array(5).fill('lehm'),
      ...Array(5).fill('erz'),
      'wueste',
      'wueste',
    ],
    tokens: [
      2, 2,
      3, 3, 3,
      4, 4, 4,
      5, 5, 5,
      6, 6, 6,
      8, 8, 8,
      9, 9, 9,
      10, 10, 10,
      11, 11, 11,
      12, 12,
    ],
  },
};

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildHexAdjacency(hexSlots) {
  const byAxial = new Map();
  for (const h of hexSlots) {
    byAxial.set(`${h.q},${h.r}`, h.id);
  }
  const dirs = [
    [1, 0], [1, -1], [0, -1],
    [-1, 0], [-1, 1], [0, 1],
  ];
  const adj = new Map();
  for (const h of hexSlots) {
    const neighbors = [];
    for (const [dq, dr] of dirs) {
      const nid = byAxial.get(`${h.q + dq},${h.r + dr}`);
      if (nid !== undefined) neighbors.push(nid);
    }
    adj.set(h.id, neighbors);
  }
  return adj;
}

function hasAdjacentRedTokens(hexSlots, adj, tokensByHexId) {
  for (const h of hexSlots) {
    const t = tokensByHexId.get(h.id);
    if (t !== 6 && t !== 8) continue;
    for (const nid of adj.get(h.id) || []) {
      const nt = tokensByHexId.get(nid);
      if (nt === 6 || nt === 8) return true;
    }
  }
  return false;
}

function countSameResourceConflicts(hexSlots, adj, resByIndex) {
  let conflicts = 0;
  for (let i = 0; i < hexSlots.length; i++) {
    const id = hexSlots[i].id;
    for (const nid of adj.get(id) || []) {
      if (nid > id && resByIndex[i] === resByIndex[nid]) conflicts++;
    }
  }
  return conflicts;
}

function generateBalancedResources(deckResources, hexSlots, adj) {
  let bestOverall = shuffleArray(deckResources);
  let bestConflicts = countSameResourceConflicts(hexSlots, adj, bestOverall);
  if (bestConflicts === 0) return bestOverall;

  // Swap-Repair über bis zu 12 Neustarts -> löst gleiche Nachbarfelder zuverlässig in < 1ms
  for (let restart = 0; restart < 12; restart++) {
    const cur = shuffleArray(deckResources);
    let conflicts = countSameResourceConflicts(hexSlots, adj, cur);

    for (let step = 0; step < 500 && conflicts > 0; step++) {
      // Sammle Indizes mit mindestens einem gleichen Nachbarn
      const badIndices = [];
      for (let i = 0; i < hexSlots.length; i++) {
        const id = hexSlots[i].id;
        if ((adj.get(id) || []).some((nid) => cur[nid] === cur[i])) {
          badIndices.push(i);
        }
      }
      if (badIndices.length === 0) break;

      const u = badIndices[Math.floor(Math.random() * badIndices.length)];
      let bestSwap = -1;
      let bestDelta = 1e9;

      for (let v = 0; v < cur.length; v++) {
        if (u === v || cur[u] === cur[v]) continue;
        [cur[u], cur[v]] = [cur[v], cur[u]];
        const nextC = countSameResourceConflicts(hexSlots, adj, cur);
        const delta = nextC - conflicts + Math.random() * 0.05;
        if (delta < bestDelta) {
          bestDelta = delta;
          bestSwap = v;
        }
        [cur[u], cur[v]] = [cur[v], cur[u]];
      }

      if (bestSwap >= 0 && (bestDelta <= 0.05 || Math.random() < 0.25)) {
        [cur[u], cur[bestSwap]] = [cur[bestSwap], cur[u]];
        conflicts = countSameResourceConflicts(hexSlots, adj, cur);
      } else {
        const randV = Math.floor(Math.random() * cur.length);
        [cur[u], cur[randV]] = [cur[randV], cur[u]];
        conflicts = countSameResourceConflicts(hexSlots, adj, cur);
      }
    }

    if (conflicts < bestConflicts) {
      bestConflicts = conflicts;
      bestOverall = [...cur];
    }
    if (bestConflicts === 0) return bestOverall;
  }
  return bestOverall;
}

export function generateShuffledBoard(modeKey, hexSlots, { avoidAdjacentSameResource = true } = {}) {
  const deck = DECKS[modeKey];
  const adj = buildHexAdjacency(hexSlots);
  const resources = avoidAdjacentSameResource
    ? generateBalancedResources(deck.resources, hexSlots, adj)
    : shuffleArray(deck.resources);

  const nonDesertIds = [];
  let desertHexId = null;
  hexSlots.forEach((slot, idx) => {
    if (resources[idx] === 'wueste') {
      if (desertHexId === null) desertHexId = slot.id;
    } else {
      nonDesertIds.push(slot.id);
    }
  });

  // Try up to 400 shuffles so no two 6/8 red tokens touch
  let bestTokens = null;
  for (let attempt = 0; attempt < 400; attempt++) {
    const candidate = shuffleArray(deck.tokens);
    const map = new Map();
    nonDesertIds.forEach((hid, idx) => map.set(hid, candidate[idx]));
    if (!hasAdjacentRedTokens(hexSlots, adj, map)) {
      bestTokens = map;
      break;
    }
    if (attempt === 399) {
      bestTokens = map;
    }
  }

  return {
    robberHexId: desertHexId,
    tiles: hexSlots.map((slot, idx) => {
      const resource = resources[idx];
      const token = resource === 'wueste' ? null : bestTokens.get(slot.id);
      const rotationStep = Math.floor(Math.random() * 4); // 0..3 -> 0, 90, 180, 270 deg
      return {
        hexId: slot.id,
        resource,
        token,
        rotationY: (rotationStep * Math.PI) / 2,
      };
    }),
  };
}

export function getTokenPips(num) {
  if (!num) return 0;
  return 6 - Math.abs(7 - num);
}
