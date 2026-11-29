'use strict';

/* Zero-dependency offline Mermaid -> SVG renderer for G0DC0D3 Live Artifact Canvas.
 * Supports: flowchart / graph (TD, TB, LR, RL), sequenceDiagram, stateDiagram / stateDiagram-v2. */
(function initMermaidLite() {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let markerSeq = 0;

  function parseNodeToken(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    const patterns = [
      { re: /^([A-Za-z0-9_.-]+)\(\[([^\]]+)\]\)$/, shape: 'stadium' },
      { re: /^([A-Za-z0-9_.-]+)\[\(([^)]+)\)\]$/, shape: 'cylinder' },
      { re: /^([A-Za-z0-9_.-]+)\(\(([^)]+)\)\)$/, shape: 'circle' },
      { re: /^([A-Za-z0-9_.-]+)\{([^}]+)\}$/, shape: 'diamond' },
      { re: /^([A-Za-z0-9_.-]+)\[([^\]]+)\]$/, shape: 'rect' },
      { re: /^([A-Za-z0-9_.-]+)\(([^)]+)\)$/, shape: 'round' },
      { re: /^([A-Za-z0-9_.-]+)$/, shape: 'rect' }
    ];
    for (const p of patterns) {
      const m = p.re.exec(s);
      if (m) {
        const id = m[1];
        const label = (m[2] || id).trim().replace(/^["']|["']$/g, '');
        return { id, label, shape: p.shape };
      }
    }
    return null;
  }

  function paletteFor(theme) {
    const isLight = theme === 'light' || (theme !== 'dark' && typeof document !== 'undefined' && document.documentElement?.dataset?.theme === 'light');
    return isLight
      ? {
          bg: '#faf9f7',
          edge: '#2563eb',
          edgeLblBg: '#ffffff',
          edgeLblBorder: '#cbd5e1',
          edgeLblText: '#334155',
          nodeRectBg: '#f1f5f9',
          nodeRectBorder: '#4f46e5',
          nodeRoundBg: '#ecfdf5',
          nodeRoundBorder: '#059669',
          nodeCircleBg: '#eff6ff',
          nodeCircleBorder: '#0284c7',
          nodeDiamondBg: '#faf5ff',
          nodeDiamondBorder: '#9333ea',
          text: '#0f172a',
          lifeline: '#94a3b8',
          actorBg: '#eef2ff',
          actorBorder: '#6366f1',
          actorText: '#1e1b4b',
          noteBg: '#fefce8',
          noteBorder: '#ca8a04',
          noteText: '#713f12',
          msgText: '#1e293b',
        }
      : {
          bg: '#0b0f1a',
          edge: '#38bdf8',
          edgeLblBg: '#0f172a',
          edgeLblBorder: '#475569',
          edgeLblText: '#cbd5e1',
          nodeRectBg: '#181c2e',
          nodeRectBorder: '#818cf8',
          nodeRoundBg: '#12263a',
          nodeRoundBorder: '#34d399',
          nodeCircleBg: '#172554',
          nodeCircleBorder: '#38bdf8',
          nodeDiamondBg: '#2b1742',
          nodeDiamondBorder: '#c084fc',
          text: '#f8fafc',
          lifeline: '#334155',
          actorBg: '#1e1b4b',
          actorBorder: '#8b5cf6',
          actorText: '#f5f3ff',
          noteBg: '#1e293b',
          noteBorder: '#eab308',
          noteText: '#fef08a',
          msgText: '#e2e8f0',
        };
  }

  function renderFlowchart(lines, dirRaw, pal) {
    const dir = /^(LR|RL)$/i.test(dirRaw) ? dirRaw.toUpperCase() : 'TD';
    const horiz = dir === 'LR' || dir === 'RL';
    const nodes = new Map();
    const edges = [];

    const ensureNode = tok => {
      const parsed = parseNodeToken(tok);
      if (!parsed) return null;
      const existing = nodes.get(parsed.id);
      if (!existing) {
        nodes.set(parsed.id, { ...parsed, inDeg: 0, out: [] });
      } else if (parsed.label !== parsed.id && existing.label === existing.id) {
        existing.label = parsed.label;
        existing.shape = parsed.shape;
      }
      return parsed.id;
    };

    for (const rawLine of lines) {
      const line = rawLine.replace(/%%.*$/, '').trim();
      if (!line || /^(?:subgraph|end|classDef|class|style|linkStyle|click)\b/i.test(line)) continue;
      // Split chained arrows: A --> B -->|ok| C
      const edgeRe = /\s*(-->|-.->|==>|---)\s*(?:\|([^|]+)\|)?\s*/g;
      const parts = [];
      const ops = [];
      let last = 0, m;
      while ((m = edgeRe.exec(line)) !== null) {
        parts.push(line.slice(last, m.index).trim());
        ops.push({ style: m[1], label: (m[2] || '').trim() });
        last = m.index + m[0].length;
      }
      if (!ops.length) {
        ensureNode(line);
        continue;
      }
      parts.push(line.slice(last).trim());
      for (let i = 0; i < ops.length; i++) {
        const fromId = ensureNode(parts[i]);
        const toId = ensureNode(parts[i + 1]);
        if (fromId && toId) {
          edges.push({ from: fromId, to: toId, style: ops[i].style, label: ops[i].label });
          nodes.get(fromId).out.push(toId);
          nodes.get(toId).inDeg += 1;
        }
      }
    }
    if (!nodes.size) return null;

    // Assign topological layers (handles cycles safely)
    const layer = new Map();
    const queue = [...nodes.values()].filter(n => n.inDeg === 0).map(n => n.id);
    if (!queue.length) queue.push([...nodes.keys()][0]);
    for (const id of queue) layer.set(id, 0);
    const seenEdge = new Set();
    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      const lu = layer.get(u) || 0;
      for (const v of nodes.get(u)?.out || []) {
        const ek = `${u}->${v}`;
        if (seenEdge.has(ek)) continue;
        seenEdge.add(ek);
        const nextL = Math.min(lu + 1, nodes.size);
        if (!layer.has(v) || layer.get(v) < nextL) {
          layer.set(v, nextL);
          queue.push(v);
        }
      }
    }
    for (const id of nodes.keys()) {
      if (!layer.has(id)) layer.set(id, 0);
    }

    const groups = new Map();
    for (const [id, l] of layer.entries()) {
      if (!groups.has(l)) groups.set(l, []);
      groups.get(l).push(nodes.get(id));
    }
    const maxLayer = Math.max(...groups.keys());
    const minBoxW = 148, maxBoxW = 248, boxH = 52, gapX = 96, gapY = 74, pad = 42;
    const displayLabelFor = lbl => {
      const s = String(lbl || '').trim();
      return s.length > 26 ? `${s.slice(0, 25)}…` : s;
    };
    const widthForNode = node => {
      const dl = displayLabelFor(node.label);
      const base = Math.max(minBoxW, Math.min(maxBoxW, Math.round(dl.length * 8.6 + 38)));
      return node.shape === 'diamond' ? Math.min(maxBoxW, base + 22) : base;
    };

    // Compute per-layer max column widths so wide nodes never collide with edge labels
    const layerWidths = [];
    for (let l = 0; l <= maxLayer; l++) {
      const list = groups.get(l) || [];
      layerWidths[l] = list.reduce((m, n) => Math.max(m, widthForNode(n)), minBoxW);
    }
    const colOffsets = [];
    let accX = pad;
    for (let rank = 0; rank <= maxLayer; rank++) {
      const l = dir === 'RL' ? (maxLayer - rank) : rank;
      colOffsets[rank] = accX;
      accX += (layerWidths[l] || minBoxW) + gapX;
    }

    const coords = new Map();
    let maxW = 0, maxH = 0;
    for (let l = 0; l <= maxLayer; l++) {
      const list = groups.get(l) || [];
      const rank = dir === 'RL' ? (maxLayer - l) : l;
      let vertRowX = pad;
      list.forEach((node, idx) => {
        const w = widthForNode(node);
        const h = node.shape === 'diamond' ? 66 : (node.shape === 'circle' ? 56 : boxH);
        const cx = horiz ? colOffsets[rank] + (layerWidths[l] || w) / 2 : vertRowX + w / 2;
        const cy = horiz ? pad + idx * (boxH + gapY) + h / 2 : pad + rank * (boxH + gapY) + h / 2;
        if (!horiz) vertRowX += w + gapX;
        coords.set(node.id, { x: cx - w / 2, y: cy - h / 2, w, h, cx, cy, node, displayLabel: displayLabelFor(node.label) });
        maxW = Math.max(maxW, cx + w / 2 + pad);
        maxH = Math.max(maxH, cy + h / 2 + pad);
      });
    }

    const svgW = Math.max(520, Math.round(maxW));
    const svgH = Math.max(260, Math.round(maxH));
    const arrowId = `m-arrow-${++markerSeq}`;

    const edgeSvg = edges.map(e => {
      const a = coords.get(e.from), b = coords.get(e.to);
      if (!a || !b) return '';
      const x1 = horiz ? (a.cx <= b.cx ? a.x + a.w : a.x) : a.cx;
      const y1 = horiz ? a.cy : (a.cy <= b.cy ? a.y + a.h : a.y);
      const x2 = horiz ? (a.cx <= b.cx ? b.x : b.x + b.w) : b.cx;
      const y2 = horiz ? b.cy : (a.cy <= b.cy ? b.y : b.y + b.h);
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      const d = horiz
        ? `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`
        : `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`;
      const dash = e.style === '-.->' ? ' stroke-dasharray="6 5"' : '';
      const sw = e.style === '==>' ? '3.2' : '2';
      const marker = e.style === '---' ? '' : ` marker-end="url(#${arrowId})"`;
      const lbl = e.label
        ? `<rect x="${mx - e.label.length * 4 - 8}" y="${my - 11}" width="${e.label.length * 8 + 16}" height="22" rx="6" fill="${pal.edgeLblBg}" stroke="${pal.edgeLblBorder}" stroke-width="1"/><text x="${mx}" y="${my + 4}" text-anchor="middle" fill="${pal.edgeLblText}" font-size="11" font-family="system-ui, sans-serif">${esc(e.label)}</text>`
        : '';
      return `<path d="${d}" fill="none" stroke="${pal.edge}" stroke-width="${sw}"${dash}${marker}/>${lbl}`;
    }).join('');

    const nodeSvg = [...coords.values()].map(({ x, y, w, h, cx, cy, node, displayLabel }) => {
      let shapeEl;
      if (node.shape === 'diamond') {
        shapeEl = `<polygon points="${cx},${y} ${x + w},${cy} ${cx},${y + h} ${x},${cy}" fill="${pal.nodeDiamondBg}" stroke="${pal.nodeDiamondBorder}" stroke-width="2.2"/>`;
      } else if (node.shape === 'circle') {
        shapeEl = `<ellipse cx="${cx}" cy="${cy}" rx="${Math.round(w / 2)}" ry="${Math.round(h / 2)}" fill="${pal.nodeCircleBg}" stroke="${pal.nodeCircleBorder}" stroke-width="2.2"/>`;
      } else if (node.shape === 'stadium' || node.shape === 'round') {
        shapeEl = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${node.shape === 'stadium' ? h / 2 : 12}" fill="${pal.nodeRoundBg}" stroke="${pal.nodeRoundBorder}" stroke-width="2.2"/>`;
      } else {
        shapeEl = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${pal.nodeRectBg}" stroke="${pal.nodeRectBorder}" stroke-width="2.2"/>`;
      }
      return `<g><title>${esc(node.label)}</title>${shapeEl}<text x="${cx}" y="${cy + 5}" text-anchor="middle" fill="${pal.text}" font-size="13" font-weight="600" font-family="system-ui, -apple-system, sans-serif">${esc(displayLabel || node.label)}</text></g>`;
    }).join('');

    return `<svg viewBox="0 0 ${svgW} ${svgH}" xmlns="http://www.w3.org/2000/svg"><title>Mermaid Flowchart</title><defs><marker id="${arrowId}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${pal.edge}"/></marker></defs><rect width="${svgW}" height="${svgH}" rx="16" fill="${pal.bg}"/>${edgeSvg}${nodeSvg}</svg>`;
  }

  function renderSequence(lines, pal) {
    const actors = [];
    const actorIndex = new Map();
    const actorLabels = new Map();
    const items = [];
    const addActor = (id, label) => {
      const cleanId = String(id || '').trim();
      const cleanLabel = String(label || cleanId).trim();
      if (!cleanId) return;
      if (!actorIndex.has(cleanId)) {
        actorIndex.set(cleanId, actors.length);
        actors.push(cleanId);
      }
      if (label || !actorLabels.has(cleanId)) actorLabels.set(cleanId, cleanLabel);
    };

    for (const rawLine of lines) {
      const line = rawLine.replace(/%%.*$/, '').trim();
      if (!line) continue;
      const p = /^(?:participant|actor)\s+([^\s]+)(?:\s+as\s+(.+))?$/i.exec(line);
      if (p) { addActor(p[1], p[2] || p[1]); continue; }
      const note = /^Note\s+(over|left\s+of|right\s+of)\s+([^:]+?)\s*:\s*(.*)$/i.exec(line);
      if (note) {
        const targets = note[2].split(',').map(s => s.trim()).filter(Boolean);
        targets.forEach(t => addActor(t));
        if (targets.length) items.push({ kind: 'note', pos: note[1].toLowerCase(), targets, text: note[3].trim() });
        continue;
      }
      const m = /^([^:\-]+?)\s*(-->>|->>|-->|->)\s*([^:]+?)\s*:\s*(.*)$/.exec(line);
      if (m) {
        const from = m[1].trim();
        const to = m[3].trim();
        if (from && to) {
          addActor(from); addActor(to);
          items.push({ kind: 'msg', from, arrow: m[2], to, text: m[4].trim() });
        }
      }
    }
    if (!actors.length) return null;

    const colW = 190, padX = 50, topY = 34, boxW = 136, boxH = 40, stepY = 56;
    const svgW = Math.max(520, padX * 2 + (actors.length - 1) * colW + boxW);
    const svgH = Math.max(240, topY + boxH + (items.length + 1) * stepY + 34);
    const xOf = name => padX + boxW / 2 + actorIndex.get(name) * colW;

    const lifelines = actors.map(a => {
      const cx = xOf(a);
      const label = actorLabels.get(a) || a;
      return `<line x1="${cx}" y1="${topY + boxH}" x2="${cx}" y2="${svgH - 28}" stroke="${pal.lifeline}" stroke-width="2" stroke-dasharray="6 5"/><rect x="${cx - boxW / 2}" y="${topY}" width="${boxW}" height="${boxH}" rx="10" fill="${pal.actorBg}" stroke="${pal.actorBorder}" stroke-width="2"/><text x="${cx}" y="${topY + 25}" text-anchor="middle" fill="${pal.actorText}" font-size="13.5" font-weight="600" font-family="system-ui, sans-serif">${esc(label)}</text>`;
    }).join('');

    const seqArrowId = `s-arrow-${++markerSeq}`;
    const bodySvg = items.map((m, i) => {
      const y = topY + boxH + 38 + i * stepY;
      if (m.kind === 'note') {
        const xs = m.targets.map(t => xOf(t));
        const minX = Math.min(...xs), maxX = Math.max(...xs);
        const cx = m.pos.startsWith('left') ? minX - 78 : m.pos.startsWith('right') ? maxX + 78 : (minX + maxX) / 2;
        const w = Math.max(150, Math.min(340, m.text.length * 7.2 + 28));
        const x = Math.max(14, Math.min(svgW - w - 14, cx - w / 2));
        return `<rect x="${x}" y="${y - 16}" width="${w}" height="30" rx="8" fill="${pal.noteBg}" stroke="${pal.noteBorder}" stroke-width="1.5"/><text x="${x + w / 2}" y="${y + 4}" text-anchor="middle" fill="${pal.noteText}" font-size="12" font-weight="500" font-family="system-ui, sans-serif">${esc(m.text)}</text>`;
      }
      const x1 = xOf(m.from), x2 = xOf(m.to);
      const dash = m.arrow.startsWith('--') ? ' stroke-dasharray="6 4"' : '';
      if (m.from === m.to) {
        const loopW = 46, loopH = 22;
        return `<path d="M ${x1} ${y - 8} H ${x1 + loopW} V ${y + loopH - 8} H ${x1 + 4}" fill="none" stroke="${pal.edge}" stroke-width="2.2"${dash} marker-end="url(#${seqArrowId})"/><text x="${x1 + loopW + 8}" y="${y + 6}" text-anchor="start" fill="${pal.msgText}" font-size="12.5" font-family="system-ui, sans-serif">${esc(m.text)}</text>`;
      }
      const mx = (x1 + x2) / 2;
      return `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${pal.edge}" stroke-width="2.2"${dash} marker-end="url(#${seqArrowId})"/><text x="${mx}" y="${y - 9}" text-anchor="middle" fill="${pal.msgText}" font-size="12.5" font-family="system-ui, sans-serif">${esc(m.text)}</text>`;
    }).join('');

    return `<svg viewBox="0 0 ${svgW} ${svgH}" xmlns="http://www.w3.org/2000/svg"><title>Mermaid Sequence Diagram</title><defs><marker id="${seqArrowId}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${pal.edge}"/></marker></defs><rect width="${svgW}" height="${svgH}" rx="16" fill="${pal.bg}"/>${lifelines}${bodySvg}</svg>`;
  }

  function renderStateDiagram(lines, pal) {
    const converted = [];
    for (const raw of lines) {
      const line = raw.replace(/%%.*$/, '').trim();
      const m = /^(\[\*\]|[A-Za-z0-9_.-]+)\s*-->\s*(\[\*\]|[A-Za-z0-9_.-]+)(?:\s*:\s*(.*))?$/.exec(line);
      if (m) {
        const a = m[1] === '[*]' ? 'Start((Start))' : `${m[1]}(${m[1]})`;
        const b = m[2] === '[*]' ? 'End((End))' : `${m[2]}(${m[2]})`;
        converted.push(m[3] ? `${a} -->|${m[3].trim()}| ${b}` : `${a} --> ${b}`);
      }
    }
    return converted.length ? renderFlowchart(converted, 'LR', pal) : null;
  }

  function renderMermaidToSvg(code, opts = {}) {
    const lines = String(code || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) return null;
    const pal = paletteFor(opts.theme);
    const head = lines[0];
    const body = lines.slice(1);
    const flow = /^(?:flowchart|graph)\s+(TD|TB|LR|RL|BT)?/i.exec(head);
    if (flow) return renderFlowchart(body, flow[1] || 'TD', pal);
    if (/^sequenceDiagram\b/i.test(head)) return renderSequence(body, pal);
    if (/^stateDiagram(?:-v2)?\b/i.test(head)) return renderStateDiagram(body, pal);
    return renderFlowchart(lines, 'TD', pal);
  }

  window.renderMermaidToSvg = renderMermaidToSvg;
})();
