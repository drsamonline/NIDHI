/* nidhi — the shape of the vault.
 *
 * Records and the [[links]] between them, laid out so the structure is visible:
 * what clusters, what links to what, and what nothing points at and points nowhere.
 * An orphan is not a defect — a vault of loose notes is a legitimate way to keep
 * one — but it is worth seeing.
 *
 * The layout is a small force simulation, deterministic on purpose: the same vault
 * draws the same picture every time, so a change on screen means a change in the
 * records rather than a change in the random seed.
 *
 * PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NidhiGraph = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.1.0";

  /* Nodes and edges from live records. A link to a title nobody has is not an edge
     and not an error — it is how you write a note about something you have not
     written yet — so it is counted separately and drawn as nothing. */
  /**
   * Records as nodes and [[links]] as edges. A link to a title nobody has is reported as dangling, not drawn.
   */
 function build(records, opts) {
    opts = opts || {};
    var parseLinks = opts.parseLinks || function (body) {
      var out = [], re = /\[\[([^\[\]\n]{1,200})\]\]/g, m;
      var s = String(body || "");
      while ((m = re.exec(s)) !== null) {
        var t = m[1].trim();
        if (t && out.indexOf(t) === -1) out.push(t);
      }
      return out;
    };

    var live = (records || []).filter(function (r) { return r && !r.deleted && !r.purged && r.id; });
    var byTitle = {};
    live.forEach(function (r) { byTitle[String(r.title || "").trim().toLowerCase()] = r; });

    var nodes = {}, edges = [], dangling = [];
    live.forEach(function (r) {
      nodes[r.id] = { id: r.id, title: r.title || "", folder: r.folder || "", out: 0, in: 0 };
    });

    var seen = {};
    live.forEach(function (r) {
      parseLinks(r.body).forEach(function (t) {
        var target = byTitle[t.toLowerCase()];
        if (!target) { dangling.push({ from: r.id, title: t }); return; }
        if (target.id === r.id) return;
        var key = r.id + "\u0000" + target.id;
        if (seen[key]) return;
        seen[key] = 1;
        edges.push({ from: r.id, to: target.id });
        nodes[r.id].out++;
        nodes[target.id].in++;
      });
    });

    var list = Object.keys(nodes).map(function (k) {
      var n = nodes[k];
      n.degree = n.in + n.out;
      n.orphan = n.degree === 0;
      return n;
    }).sort(function (a, b) { return b.degree - a.degree || a.title.localeCompare(b.title); });

    return {
      nodes: list,
      edges: edges,
      dangling: dangling,
      orphans: list.filter(function (n) { return n.orphan; }).length
    };
  }

  /* Where to put the dots.
   *
   * Not a force simulation. I tried one: at this size the repulsion pushes every
   * unlinked note to a corner, which draws a border with a few lines across the
   * middle — a layout, and no use to anyone. What actually reads well is the
   * structure itself:
   *
   *   - a connected group occupies one arc of the circle, so its links are short
   *     chords and its members sit together;
   *   - inside the group, the busiest note is nearest the centre;
   *   - a note with one link sits further out, and a note with none sits on the
   *     outer ring, where it belongs.
   *
   * It is deterministic, which a force layout with any jitter is not: the same
   * vault draws the same picture, so a change on screen means a change in the
   * records.
   */
  /**
   * Where to put the dots: a connected group on one arc, the busiest note nearest the centre, the unlinked on the outer ring. Deterministic, so the same vault draws the same picture.
   */
 function layout(graph) {
    var nodes = graph.nodes.slice();
    var n = nodes.length;
    if (!n) return [];
    if (n === 1) return [{ id: nodes[0].id, x: 0.5, y: 0.5, degree: nodes[0].degree, orphan: nodes[0].orphan }];

    var index = {}, adj = {};
    nodes.forEach(function (node) { index[node.id] = node; adj[node.id] = []; });
    graph.edges.forEach(function (e) {
      if (!index[e.from] || !index[e.to]) return;
      adj[e.from].push(e.to);
      adj[e.to].push(e.from);
    });

    /* connected groups, biggest first */
    var seen = {}, groups = [];
    nodes.forEach(function (node) {
      if (seen[node.id]) return;
      var group = [], queue = [node.id];
      seen[node.id] = true;
      while (queue.length) {
        var id = queue.shift();
        group.push(id);
        adj[id].forEach(function (next) {
          if (!seen[next]) { seen[next] = true; queue.push(next); }
        });
      }
      groups.push(group);
    });
    groups.sort(function (a, b) {
      if (a.length !== b.length) return b.length - a.length;
      return String(index[a[0]].title).localeCompare(String(index[b[0]].title));
    });

    var out = [], cursor = 0;
    groups.forEach(function (group) {
      group.sort(function (a, b) {
        var da = index[a].degree, db = index[b].degree;
        if (da !== db) return db - da;
        return String(index[a].title).localeCompare(String(index[b].title));
      });
      group.forEach(function (id) {
        var node = index[id];
        var angle = (cursor / n) * Math.PI * 2 - Math.PI / 2;
        cursor++;
        /* orphans live on the outer ring; the more connected, the closer in */
        var radius = node.orphan ? 0.42 : (node.degree === 1 ? 0.30 : 0.18);
        out.push({
          id: id,
          x: 0.5 + Math.cos(angle) * radius,
          y: 0.5 + Math.sin(angle) * radius,
          degree: node.degree,
          orphan: node.orphan
        });
      });
    });

    return out;
  }

  /* A colour per folder, stable across sessions, so the same folder is the same
     colour in every picture. */
  var FOLDER_ORDER = ["notes", "books", "health", "finance", "learning", "case", "journal"];
  /**
   * A stable colour index per folder, so the same folder is the same colour in every picture.
   */
 function folderIndex(folder) {
    var i = FOLDER_ORDER.indexOf(folder);
    if (i !== -1) return i;
    var h = 0, s = String(folder || "");
    for (var j = 0; j < s.length; j++) h = (h * 31 + s.charCodeAt(j)) % 997;
    return FOLDER_ORDER.length + (h % 4);
  }

  return {
    VERSION: VERSION,
    build: build,
    layout: layout,
    folderIndex: folderIndex
  };
});
