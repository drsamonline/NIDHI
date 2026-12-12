/* nidhi — reading a document into a record.
 *
 * A vault is only as useful as what you can put in it, and until now the way in was
 * typing, or a bank statement (src/statement.js). This is the general door: choose a
 * file, and the text it contains becomes a record's body.
 *
 * WHAT IT READS, AND WHAT IT REFUSES. Text-shaped formats, converted with the same
 * rules markdown-kit uses in the browser, so a page read here and a page read by
 * knowledge's ingest_file.py come out the same shape:
 *
 *   .md .markdown .txt   copied verbatim
 *   .html .htm .xhtml    converted to markdown (script, style, nav and forms dropped)
 *   .csv .tsv            a markdown table
 *   .json                a fenced json block
 *
 * Everything else is refused by name, with the reason, because half a parser writes a
 * record that looks complete and is not: a PDF needs a font engine, .docx is a zip of
 * XML (tracked in ROADMAP R24), .xls has many sheets and no single reading order.
 *
 * Pure and DOM-free. PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NidhiIngest = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.1.0";

  /* ---------- ingest: HTML → Markdown ---------- */
  /* The kit owned the way OUT of markdown and not the way IN, so every consumer
     that had to read a page (knowledge's ingest, a docx-to-markdown script, a
     pasted email) grew its own half-parser. This is the way in.
     
     What it is not: a browser. There is no DOM here, so the tags are matched with
     a scanner that understands quotes, comments and raw-text elements, and a
     document it cannot parse is returned as escaped text rather than as something
     that silently loses half a page. Scripts, styles, forms and navigation are
     dropped by tag, because a note that keeps the cookie banner is not a note. */
  var DROP = /^(script|style|noscript|template|svg|iframe|object|embed|form|button|select|option|textarea|nav|footer|head|link|meta)$/i;
  var BLOCK = /^(p|div|section|article|header|main|aside|figure|figcaption|details|summary|address|dl|dt|dd|center)$/i;
  var VOIDTAG = /^(br|hr|img|input|meta|link|source|col|area|base|wbr)$/i;

  /* A URL is only a link if it cannot run code — the same rule markdown-kit uses. */
  var SAFE_URL = /^(https?:|mailto:|tel:|#|\/|\.{1,2}\/|[A-Za-z0-9_\-]+\/)/;
  function safeUrl(u) {
    return SAFE_URL.test(String(u || "").trim().replace(/^<|>$/g, ""));
  }

  function scanHtml(html) {
    var out = [], i = 0, n = html.length;
    while (i < n) {
      var lt = html.indexOf("<", i);
      if (lt < 0) { out.push({ t: "text", v: html.slice(i) }); break; }
      if (lt > i) out.push({ t: "text", v: html.slice(i, lt) });
      if (html.startsWith("<!--", lt)) {
        var endc = html.indexOf("-->", lt + 4);
        i = endc < 0 ? n : endc + 3;
        continue;
      }
      if (html[lt + 1] === "!" || html[lt + 1] === "?") {
        var endd = html.indexOf(">", lt);
        i = endd < 0 ? n : endd + 1;
        continue;
      }
      var j = lt + 1, quote = null;
      while (j < n) {
        var d = html[j];
        if (quote) { if (d === quote) quote = null; j++; continue; }
        if (d === '"' || d === "'") { quote = d; j++; continue; }
        if (d === ">") { j++; break; }
        j++;
      }
      var raw = html.slice(lt, j);
      var m = raw.match(/^<\s*(\/?)\s*([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)\/?\s*>$/);
      i = j;
      if (!m) continue;
      var name = m[2].toLowerCase();
      out.push({ t: m[1] ? "close" : "open", name: name, attrs: m[3] || "" });
      if (!m[1] && (name === "script" || name === "style")) {
        var closeAt = html.toLowerCase().indexOf("</" + name, i);
        i = closeAt < 0 ? n : closeAt;
      }
    }
    return out;
  }

  function attr(attrs, key) {
    var m = attrs.match(new RegExp("\\b" + key + "\\s*=\\s*(\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i"));
    if (!m) return "";
    return (m[2] != null ? m[2] : m[3] != null ? m[3] : m[4] || "");
  }

  function decodeEntities(s) {
    var named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”" };
    return String(s).replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, function (all, body) {
      if (body[0] === "#") {
        var code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
      }
      var v = named[body.toLowerCase()];
      return v == null ? all : v;
    });
  }

  function renderHtml(html) {
    var tokens = scanHtml(String(html == null ? "" : html));
    var out = [];            // finished lines
    var buf = "";            // inline text of the current block
    var listStack = [];      // [{ordered, index}]
    var quote = 0;
    var pre = null;          // { lang, text }
    var skip = 0;            // depth inside a dropped element
    var table = null;        // { rows: [[cell]] }
    var row = null, cell = null;
    var link = null;         // { href, text }
    var inLi = 0;

    function flushLine() {
      var line = buf.replace(/[ \t]+$/g, ""); // trailing only: leading spaces are list indent
      buf = "";
      if (!line) return;
      var prefix = "> ".repeat(quote);
      out.push((prefix + line).replace(/\s+$/g, ""));
    }
    function blank() {
      flushLine();
      if (out.length && out[out.length - 1] !== "") out.push("");
    }

    for (var i = 0; i < tokens.length; i++) {
      var tk = tokens[i];
      if (pre) {
        if (tk.t === "close" && tk.name === "pre") {
          var body = pre.text.replace(/^\n/, "").replace(/\n$/, "");
          out.push("```" + pre.lang);
          if (body) out.push(body);
          out.push("```");
          out.push("");
          pre = null;
          continue;
        }
        if (tk.t === "text") { pre.text += decodeEntities(tk.v); continue; }
        if (tk.t === "open" && tk.name === "br") { pre.text += "\n"; continue; }
        if (tk.t === "open" && tk.name === "code") {
          var fcls = attr(tk.attrs, "class").match(/(?:language|lang)-([\w+#-]+)/);
          if (fcls) pre.lang = fcls[1];
        }
        continue;
      }
      if (skip) continue;
      if (tk.t === "text") {
        var text = decodeEntities(tk.v).replace(/\s+/g, " ");
        if (!text.trim()) { if (buf) buf += " "; continue; }
        if (!buf || /\s$/.test(buf)) text = text.replace(/^\s+/, "");
        buf += text;
        continue;
      }
      var name = tk.name;
      if (tk.t === "open" && DROP.test(name)) { skip++; continue; }
      if (tk.t === "close" && DROP.test(name)) { skip = Math.max(0, skip - 1); continue; }

      if (tk.t === "open" && name === "pre") {
        blank();
        var cls = attr(tk.attrs, "class").match(/(?:language|lang)-([\w+#-]+)/);
        pre = { lang: cls ? cls[1] : "", text: "" };
        continue;
      }
      if (pre && tk.t === "open" && name === "code") {
        var ccls = attr(tk.attrs, "class").match(/(?:language|lang)-([\w+#-]+)/);
        if (ccls) pre.lang = ccls[1];
        continue;
      }
      if (tk.t === "open" && name === "code" && !pre) { buf += "`"; continue; }
      if (tk.t === "close" && name === "code" && !pre) { buf += "`"; continue; }
      if (tk.t === "open" && (name === "strong" || name === "b")) { buf += "**"; continue; }
      if (tk.t === "close" && (name === "strong" || name === "b")) { buf += "**"; continue; }
      if (tk.t === "open" && (name === "em" || name === "i")) { buf += "_"; continue; }
      if (tk.t === "close" && (name === "em" || name === "i")) { buf += "_"; continue; }
      if (tk.t === "open" && (name === "del" || name === "s" || name === "strike")) { buf += "~~"; continue; }
      if (tk.t === "close" && (name === "del" || name === "s" || name === "strike")) { buf += "~~"; continue; }

      if (tk.t === "open" && name === "a") { link = { href: attr(tk.attrs, "href"), at: buf.length }; continue; }
      if (tk.t === "close" && name === "a") {
        if (link) {
          var label = buf.slice(link.at).trim() || link.href;
          buf = buf.slice(0, link.at);
          buf += safeUrl(link.href) ? "[" + label + "](" + link.href + ")" : label;
          link = null;
        }
        continue;
      }
      if (tk.t === "open" && name === "img") {
        var src = attr(tk.attrs, "src"), alt = attr(tk.attrs, "alt");
        if (src && safeUrl(src)) buf += "![" + alt + "](" + src + ")";
        else if (alt) buf += alt;
        continue;
      }
      if (tk.t === "open" && /^h[1-6]$/.test(name)) {
        blank();
        buf += new Array(Number(name[1]) + 1).join("#") + " ";
        continue;
      }
      if (tk.t === "close" && /^h[1-6]$/.test(name)) { flushLine(); out.push(""); continue; }
      if (tk.t === "open" && name === "br") { flushLine(); continue; }
      if (tk.t === "open" && name === "hr") { blank(); out.push("---"); out.push(""); continue; }
      if (tk.t === "open" && name === "blockquote") { blank(); quote++; continue; }
      if (tk.t === "close" && name === "blockquote") { flushLine(); quote = Math.max(0, quote - 1); out.push(""); continue; }
      if (tk.t === "open" && (name === "ul" || name === "ol")) {
        if (listStack.length) flushLine(); else blank();
        listStack.push({ ordered: name === "ol", index: 0 });
        continue;
      }
      if (tk.t === "close" && (name === "ul" || name === "ol")) {
        flushLine();
        listStack.pop();
        if (!listStack.length) out.push("");
        continue;
      }
      if (tk.t === "open" && name === "li") {
        inLi++;
        flushLine();
        var top = listStack[listStack.length - 1];
        var marker = top && top.ordered ? (++top.index) + ". " : "- ";
        var pad = "";
        for (var q = 0; q < listStack.length - 1; q++) pad += listStack[q].ordered ? "   " : "  ";
        buf += pad + marker;
        continue;
      }
      if (tk.t === "close" && name === "li") { flushLine(); inLi = Math.max(0, inLi - 1); continue; }
      if (inLi && (name === "p" || name === "div") && (tk.t === "open" || tk.t === "close")) continue;
      if (tk.t === "open" && name === "table") { blank(); table = { rows: [] }; continue; }
      if (tk.t === "close" && name === "table") {
        flushTable();
        continue;
      }
      if (table && tk.t === "open" && name === "tr") { row = []; continue; }
      if (table && tk.t === "close" && name === "tr") { if (row) { table.rows.push(row); row = null; } continue; }
      if (table && tk.t === "open" && (name === "td" || name === "th")) { buf = ""; cell = true; continue; }
      if (table && tk.t === "close" && (name === "td" || name === "th")) {
        if (row) row.push(buf.replace(/\s+/g, " ").trim());
        buf = "";
        cell = null;
        continue;
      }
      if (BLOCK.test(name) && (tk.t === "open" || tk.t === "close")) {
        if (tk.t === "open") blank(); else { flushLine(); out.push(""); }
        continue;
      }
      if (tk.t === "close" && (name === "p" || name === "div")) { flushLine(); out.push(""); continue; }
    }
    if (pre) { out.push("```"); if (pre.text.trim()) out.push(pre.text.replace(/^\n|\n$/g, "")); out.push("```"); }
    if (table) flushTable();
    flushLine();

    function flushTable() {
      var rows = table.rows.filter(function (r) { return r.length; });
      table = null;
      if (!rows.length) return;
      var width = Math.max.apply(null, rows.map(function (r) { return r.length; }));
      var lines = [];
      for (var ri = 0; ri < rows.length; ri++) {
        var cellsOut = [];
        for (var ci = 0; ci < width; ci++) cellsOut.push((rows[ri][ci] || "").replace(/\|/g, "\\|"));
        lines.push("| " + cellsOut.join(" | ") + " |");
        if (ri === 0) lines.push("|" + new Array(width + 1).join(" --- |"));
      }
      out.push(lines.join("\n"));
      out.push("");
    }

    var md = out.join("\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]+\n/g, "\n");
    return md.replace(/^\n+/, "").replace(/\s+$/, "") + "\n";
  }

  function fromHtml(html) {
    try { return renderHtml(html); }
    catch (e) {
      // A page this scanner cannot follow comes back as text, not as half a page.
      return decodeEntities(String(html == null ? "" : html).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim() + "\n";
    }
  }


  /* ---------- what a file is ---------- */
  var REFUSE = {
    pdf: "a PDF's text needs a font/CMap engine; open it, copy the text, and paste that",
    docx: "a .docx is a zip of XML — not read here yet (ROADMAP R24); paste the text, or save it as .md",
    doc: "the 1997 binary .doc format; save it as .docx or paste the text",
    xls: "the 1997 binary spreadsheet format; export the sheet as .csv",
    xlsx: "a spreadsheet has many sheets and no single reading order; export the sheet as .csv",
    odt: "OpenDocument is a zip with content.xml — not read here; save as .txt",
    rtf: "RTF is its own token format; save as .txt",
    epub: "an EPUB is a zip of XHTML; unzip it and read the chapter files",
    png: "an image has no text until OCR reads it",
    jpg: "an image has no text until OCR reads it",
    jpeg: "an image has no text until OCR reads it"
  };

  function ext(name) {
    var m = String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : "";
  }

  function csvToTable(text, delimiter) {
    var rows = [], row = [], cell = "", q = false, i;
    for (i = 0; i < text.length; i++) {
      var c = text[i], n = text[i + 1];
      if (c === '"' && q && n === '"') { cell += '"'; i++; continue; }
      if (c === '"') { q = !q; continue; }
      if ((c === delimiter || c === "\n" || c === "\r") && !q) {
        if (c === "\r" && n === "\n") i++;
        row.push(cell); cell = "";
        if (c !== delimiter) { rows.push(row); row = []; }
        continue;
      }
      cell += c;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    rows = rows.filter(function (r) { return r.some(function (x) { return String(x).trim(); }); });
    if (!rows.length) return "";
    var width = rows.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
    return rows.map(function (r, ri) {
      var cells = [];
      for (var j = 0; j < width; j++) cells.push(String(r[j] == null ? "" : r[j]).replace(/\|/g, "\\|"));
      var line = "| " + cells.join(" | ") + " |";
      return ri === 0 ? line + "\n|" + new Array(width + 1).join(" --- |") : line;
    }).join("\n") + "\n";
  }

  /* The title a person would give the record: the first heading, else the first
     line that is not a table row or a fence. */
  function titleOf(markdown, fallback) {
    var lines = String(markdown || "").split("\n");
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].trim();
      if (!l || l.indexOf("|") === 0 || l.indexOf("```") === 0) continue;
      if (l.charAt(0) === "#") return l.replace(/^#+\s*/, "").slice(0, 120);
      return l.replace(/[*_`]/g, "").slice(0, 120);
    }
    return String(fallback || "Untitled").replace(/\.[a-z0-9]+$/i, "").slice(0, 120);
  }

  /* One call the UI makes: a file's name and text in, a record draft out. */
  function read(name, text) {
    var e = ext(name);
    var body = String(text == null ? "" : text);
    if (REFUSE[e]) return { ok: false, why: REFUSE[e], format: e };
    var markdown, format;
    if (e === "html" || e === "htm" || e === "xhtml") { markdown = fromHtml(body); format = "html"; }
    else if (e === "csv") { markdown = csvToTable(body, ","); format = "csv"; }
    else if (e === "tsv") { markdown = csvToTable(body, "\t"); format = "tsv"; }
    else if (e === "json") {
      var pretty;
      try { pretty = JSON.stringify(JSON.parse(body), null, 2); }
      catch (err) { return { ok: false, why: "not valid JSON: " + err.message, format: "json" }; }
      markdown = "```json\n" + pretty + "\n```\n";
      format = "json";
    } else if (e === "md" || e === "markdown" || e === "txt" || e === "") { markdown = body; format = e || "txt"; }
    else return { ok: false, why: "no reader for ." + e + " — paste the text instead", format: e };

    if (!markdown.trim()) return { ok: false, why: "the file has no text in it", format: format };
    return {
      ok: true,
      format: format,
      markdown: markdown.replace(/\s+$/, "") + "\n",
      title: titleOf(markdown, name)
    };
  }

  return { VERSION: VERSION, read: read, fromHtml: fromHtml, csvToTable: csvToTable, titleOf: titleOf, REFUSE: REFUSE, ext: ext };
});
