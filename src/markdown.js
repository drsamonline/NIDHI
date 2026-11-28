/* nidhi — a small markdown renderer, for the preview in the editor.
 *
 * A record's text is markdown-ish: headings, bold, italics, inline code, fenced
 * code, lists, quotes, and [[links]] to other records. This renders exactly that
 * and nothing else — no tables, no images, no HTML pass-through.
 *
 * Everything is escaped before anything is added. There is no path here by which
 * a record's text can become markup, which is the only property that matters in
 * a file that renders what a person typed.
 *
 * Pure and DOM-free. PolyForm Noncommercial 1.0.0. (c) 2026 Dr Sohil Momin.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NidhiMarkdown = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var VERSION = "0.1.0";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* Inline rules run on text that has already been escaped, so the only angle
     brackets in the output are the ones this function writes. */
  function inline(escaped, opts) {
    var out = escaped;
    /* inline code first: its contents must not be touched by the other rules */
    var codes = [];
    out = out.replace(/`([^`\n]+)`/g, function (_, code) {
      codes.push(code);
      return "\u0000C" + (codes.length - 1) + "\u0000";
    });

    out = out.replace(/\[\[([^\[\]\n]{1,200})\]\]/g, function (_, title) {
      return '<span class="md-link">' + title + "</span>";
    });
    out = out.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    out = out.replace(/(^|[\s(])_([^_\n]+)_/g, "$1<em>$2</em>");
    out = out.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");

    out = out.replace(/\u0000C(\d+)\u0000/g, function (_, i) {
      return "<code>" + codes[Number(i)] + "</code>";
    });
    return out;
  }

  function render(text, opts) {
    opts = opts || {};
    var lines = String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n");
    var html = [];
    var para = [];
    var list = null;          /* { tag: "ul" | "ol", items: [] } */
    var inCode = false;
    var code = [];

    function flushPara() {
      if (!para.length) return;
      html.push("<p>" + para.map(function (l) { return inline(esc(l), opts); }).join("<br>") + "</p>");
      para = [];
    }
    function flushList() {
      if (!list) return;
      html.push("<" + list.tag + ">" + list.items.map(function (i) {
        return "<li>" + inline(esc(i), opts) + "</li>";
      }).join("") + "</" + list.tag + ">");
      list = null;
    }
    function flushAll() { flushPara(); flushList(); }

    lines.forEach(function (line) {
      if (/^```/.test(line)) {
        if (inCode) {
          html.push("<pre><code>" + esc(code.join("\n")) + "</code></pre>");
          code = []; inCode = false;
        } else {
          flushAll(); inCode = true;
        }
        return;
      }
      if (inCode) { code.push(line); return; }

      if (!line.trim()) { flushAll(); return; }

      var heading = /^(#{1,6})\s+(.*)$/.exec(line);
      if (heading) {
        flushAll();
        var level = heading[1].length;
        html.push("<h" + level + ">" + inline(esc(heading[2]), opts) + "</h" + level + ">");
        return;
      }

      if (/^>\s?/.test(line)) {
        flushAll();
        html.push("<blockquote>" + inline(esc(line.replace(/^>\s?/, "")), opts) + "</blockquote>");
        return;
      }

      var bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
      if (bullet) {
        flushPara();
        if (!list || list.tag !== "ul") { flushList(); list = { tag: "ul", items: [] }; }
        list.items.push(bullet[1]);
        return;
      }
      var numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
      if (numbered) {
        flushPara();
        if (!list || list.tag !== "ol") { flushList(); list = { tag: "ol", items: [] }; }
        list.items.push(numbered[1]);
        return;
      }
      if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flushAll(); html.push("<hr>"); return; }

      flushList();
      para.push(line);
    });

    if (inCode && code.length) html.push("<pre><code>" + esc(code.join("\n")) + "</code></pre>");
    flushAll();
    return html.join("\n");
  }

  /* What the preview needs from a record's text, without the HTML: the words. */
  function wordCount(text) {
    var t = String(text == null ? "" : text).trim();
    if (!t) return 0;
    return t.split(/\s+/).length;
  }

  return { VERSION: VERSION, esc: esc, inline: inline, render: render, wordCount: wordCount };
});
