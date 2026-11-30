/* nidhi — getting the records back out.
 *
 * JSON is the backup: it round-trips, tombstones included, and it is what Import
 * reads. Markdown and CSV are for leaving — a folder of files another editor can
 * open, and a table a spreadsheet can read. Neither of those comes back in.
 *
 * The zip is written here rather than pulled from a library: stored (not
 * deflated) entries, a CRC32 per file, and the three structures the format needs.
 * About 60 lines, no dependency, and `unzip -t` is the judge.
 *
 * Pure and DOM-free. PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NidhiExport = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.1.0";

  function Loom() {
    if (typeof window !== "undefined" && window.Loom) return window.Loom;
    try { return require("../kits/web-kit.js"); } catch (e) { return null; }
  }

  /* A filename that survives Windows, macOS, Linux and a zip listing. */
  /**
   * A filename-safe version of a title, falling back to the id when there is nothing left.
   */
 function slug(text, id) {
    var base = String(text || "")
      .normalize ? String(text || "").normalize("NFKD") : String(text || "");
    base = base.replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .toLowerCase()
      .slice(0, 60);
    if (!base) base = "record";
    return id ? base + "--" + String(id).replace(/[^\w-]/g, "") : base;
  }

  function pad(n, w) { return String(n).padStart(w || 2, "0"); }

  /**
   * A timestamp for a file name, in a form that sorts.
   */
 function stamp(iso) {
    var d = new Date(String(iso || ""));
    if (isNaN(d.getTime())) return "";
    return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()) +
      " " + pad(d.getUTCHours()) + ":" + pad(d.getUTCMinutes());
  }

  /* ---------- markdown ---------- */

  /**
   * The YAML block at the top of an exported note.
   */
 function frontmatter(rec) {
    var tags = (rec.tags || []).map(function (t) { return JSON.stringify(t); }).join(", ");
    var lines = [
      "---",
      "id: " + JSON.stringify(rec.id),
      "title: " + JSON.stringify(rec.title || ""),
      "folder: " + JSON.stringify(rec.folder || "inbox"),
      "tags: [" + tags + "]",
      "created: " + JSON.stringify(rec.created || ""),
      "updated: " + JSON.stringify(rec.updated || "")
    ];
    if (rec.sealed) lines.push("sealed: true");
    if (rec.deleted) lines.push("deleted: " + JSON.stringify(rec.deletedAt || ""));
    if (rec.severity != null) lines.push("severity: " + Number(rec.severity));
    if (rec.tx) lines.push("transaction: " + JSON.stringify(rec.tx));
    lines.push("---", "");
    return lines.join("\n");
  }

  /**
   * The vault as Markdown files, one per record, with its frontmatter and links intact.
   */
 function markdownBundle(records, opts) {
    opts = opts || {};
    var used = {};
    return (records || []).map(function (rec) {
      var name = slug(rec.title, rec.id) + ".md";
      if (used[name]) { used[name]++; name = name.replace(/\.md$/, "-" + used[name] + ".md"); }
      used[name] = used[name] || 1;

      var head = "# " + (rec.title || "(untitled)") + "\n\n";
      var body;
      if (rec.sealed) {
        body = "> This record is sealed. The ciphertext is below; the plaintext is\n" +
               "> not in this export and Nidhi cannot produce it without the passphrase.\n\n" +
               "```\n" + (rec.cipher || "") + "\n```\n";
      } else {
        body = (rec.body || "") + "\n";
      }
      return { path: (opts.folder ? opts.folder + "/" : "") + name, text: frontmatter(rec) + head + body };
    });
  }

  /* ---------- csv ---------- */

  /**
   * The vault as CSV, through web-kit's escaping and its formula guard.
   */
 function csv(records, opts) {
    opts = opts || {};
    var L = opts.Loom || Loom();
    var rows = (records || []).map(function (rec) {
      return {
        id: rec.id,
        title: rec.title || "",
        folder: rec.folder || "",
        tags: (rec.tags || []).join(" "),
        created: stamp(rec.created),
        updated: stamp(rec.updated),
        sealed: rec.sealed ? "yes" : "",
        deleted: rec.deleted ? "yes" : "",
        body: rec.sealed ? "" : (rec.body || "")
      };
    });
    if (!rows.length) return "";
    if (L && L.csv && L.csv.toCSV) return L.csv.toCSV(rows);
    /* Fallback: same escaping and the same formula guard web-kit applies. */
    var cols = Object.keys(rows[0]);
    function esc(v) {
      v = v == null ? "" : String(v);
      if (/^[=+\-@\t\r]/.test(v) && !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(v)) v = "'" + v;
      return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    }
    return cols.join(",") + "\n" + rows.map(function (r) {
      return cols.map(function (c) { return esc(r[c]); }).join(",");
    }).join("\n") + "\n";
  }

  /* ---------- zip (stored) ---------- */

  var CRC_TABLE = (function () {
    var t = new Int32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c;
    }
    return t;
  })();

  /**
   * The checksum a zip needs, written by hand because the zip is.
   */
 function crc32(bytes) {
    var c = 0 ^ -1;
    for (var i = 0; i < bytes.length; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ bytes[i]) & 0xFF];
    return (c ^ -1) >>> 0;
  }

  function utf8(text) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text);
    var out = [];
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
      else out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return new Uint8Array(out);
  }

  /* files: [{path, text}] or [{path, bytes}] -> Uint8Array of a valid .zip */
  /**
   * A zip archive from a list of {path, text} or {path, bytes}, written by hand so there is no dependency.
   */
 function zip(files, opts) {
    opts = opts || {};
    var now = new Date(opts.now == null ? Date.now() : opts.now);
    var dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
    var dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

    var chunks = [];
    var central = [];
    var offset = 0;

    (files || []).forEach(function (f) {
      var name = utf8(f.path);
      var data = f.bytes ? new Uint8Array(f.bytes) : utf8(f.text || "");
      var crc = crc32(data);

      var local = new Uint8Array(30 + name.length);
      var lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);       /* local file header */
      lv.setUint16(4, 20, true);               /* version needed */
      lv.setUint16(6, 0x0800, true);           /* UTF-8 names */
      lv.setUint16(8, 0, true);                /* stored */
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, name.length, true);
      lv.setUint16(28, 0, true);
      local.set(name, 30);

      chunks.push(local, data);

      var cd = new Uint8Array(46 + name.length);
      var cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);       /* central directory header */
      cv.setUint16(4, 20, true);               /* version made by */
      cv.setUint16(6, 20, true);               /* version needed */
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true);
      cv.setUint16(30, 0, true);               /* extra */
      cv.setUint16(32, 0, true);               /* comment */
      cv.setUint16(34, 0, true);               /* disk */
      cv.setUint16(36, 0, true);               /* internal attrs */
      cv.setUint32(38, 0, true);               /* external attrs */
      cv.setUint32(42, offset, true);          /* offset of local header */
      cd.set(name, 46);
      central.push(cd);

      offset += local.length + data.length;
    });

    var centralSize = central.reduce(function (a, c) { return a + c.length; }, 0);
    var end = new Uint8Array(22);
    var ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);         /* end of central directory */
    ev.setUint16(8, (files || []).length, true);
    ev.setUint16(10, (files || []).length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);

    var total = offset + centralSize + end.length;
    var out = new Uint8Array(total);
    var at = 0;
    chunks.forEach(function (c) { out.set(c, at); at += c.length; });
    central.forEach(function (c) { out.set(c, at); at += c.length; });
    out.set(end, at);
    return out;
  }

  /* Where an attachment belongs in the bundle: beside its record, in a folder
     named after it, so a photograph is never orphaned from the note it belongs to. */
  /**
   * Where an attachment goes in the Markdown bundle: beside its record, in a folder named after it.
   */
 function attachmentPath(rec, file) {
    var dir = slug(rec.title, rec.id);
    var name = String(file.name || file.id || "file").replace(/[^\w.\- ]/g, "_").slice(0, 80);
    return "attachments/" + dir + "/" + name;
  }

  return {
    VERSION: VERSION,
    attachmentPath: attachmentPath,
    slug: slug,
    stamp: stamp,
    frontmatter: frontmatter,
    markdownBundle: markdownBundle,
    csv: csv,
    crc32: crc32,
    zip: zip
  };
});
