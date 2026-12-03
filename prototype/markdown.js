(function (root) {
  'use strict';

  var ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, function (c) {
      return ESCAPES[c];
    });
  }

  var FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)/;
  var HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
  var RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
  var QUOTE = /^ {0,3}> ?/;
  var LIST_ITEM = /^( *)([-*+]|\d{1,9}[.)])([ \t]+|$)/;

  function indentOf(line) {
    return line.length - line.trimStart().length;
  }

  function isBlank(line) {
    return line === undefined || line.trim() === '';
  }

  function isTableRow(line) {
    if (!line) return false;
    var trimmed = line.trim();
    return trimmed.indexOf('|') !== -1 && /^\|?.+\|.+\|?$/.test(trimmed);
  }

  function isTableDivider(line) {
    if (!line) return false;
    var trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    var cells = trimmed.split('|');
    if (cells.length < 2) return false;
    for (var i = 0; i < cells.length; i++) {
      if (!/^\s*:?-{3,}:?\s*$/.test(cells[i])) return false;
    }
    return true;
  }

  function splitTableCells(line) {
    var trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    return trimmed.split('|').map(function (c) {
      return c.trim();
    });
  }

  function tableAlignments(dividerLine) {
    return splitTableCells(dividerLine).map(function (cell) {
      var left = cell.startsWith(':');
      var right = cell.endsWith(':');
      if (left && right) return 'center';
      if (right) return 'right';
      return 'left';
    });
  }

  function startsBlock(line) {
    return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || LIST_ITEM.test(line);
  }

  function renderTable(lines, start) {
    var headers = splitTableCells(lines[start]);
    var aligns = tableAlignments(lines[start + 1]);
    var i = start + 2;
    var rows = [];
    while (i < lines.length && !isBlank(lines[i]) && isTableRow(lines[i])) {
      rows.push(splitTableCells(lines[i]));
      i++;
    }
    var thead =
      '<thead><tr>' +
      headers
        .map(function (h, idx) {
          var align = aligns[idx] || 'left';
          return '<th style="text-align:' + align + '">' + renderInline(h) + '</th>';
        })
        .join('') +
      '</tr></thead>';
    var tbody =
      '<tbody>' +
      rows
        .map(function (row) {
          return (
            '<tr>' +
            headers
              .map(function (_h, idx) {
                var align = aligns[idx] || 'left';
                var val = row[idx] !== undefined ? row[idx] : '';
                return '<td style="text-align:' + align + '">' + renderInline(val) + '</td>';
              })
              .join('') +
            '</tr>'
          );
        })
        .join('') +
      '</tbody>';
    return ['<div class="md-table-wrap"><table class="md-table">' + thead + tbody + '</table></div>', i];
  }

  function renderBlocks(lines, offset) {
    var out = [];
    var i = 0;
    while (i < lines.length) {
      var line = lines[i];
      if (isBlank(line)) {
        i++;
        continue;
      }

      var fence = FENCE.exec(line);
      if (fence) {
        var marker = fence[1];
        var indent = indentOf(line);
        var body = [];
        i++;
        while (i < lines.length) {
          var l = lines[i];
          var close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(l);
          if (close && close[1][0] === marker[0] && close[1].length >= marker.length) {
            i++;
            break;
          }
          body.push(l.slice(Math.min(indent, indentOf(l))));
          i++;
        }
        var lang = fence[2] ? ' data-lang="' + escapeHtml(fence[2]) + '"' : '';
        out.push('<pre class="md-code"' + lang + '><code>' + escapeHtml(body.join('\n')) + '</code></pre>');
        continue;
      }

      var heading = HEADING.exec(line);
      if (heading) {
        var level = Math.min(6, heading[1].length + offset);
        out.push('<h' + level + '>' + renderInline(heading[2]) + '</h' + level + '>');
        i++;
        continue;
      }

      if (RULE.test(line)) {
        out.push('<hr>');
        i++;
        continue;
      }

      if (isTableRow(line) && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
        var tableRes = renderTable(lines, i);
        out.push(tableRes[0]);
        i = tableRes[1];
        continue;
      }

      if (QUOTE.test(line)) {
        var qBody = [];
        while (i < lines.length && QUOTE.test(lines[i])) {
          qBody.push(lines[i++].replace(QUOTE, ''));
        }
        out.push('<blockquote>' + renderBlocks(qBody, offset) + '</blockquote>');
        continue;
      }

      if (LIST_ITEM.test(line)) {
        var listRes = renderList(lines, i, offset);
        out.push(listRes[0]);
        i = listRes[1];
        continue;
      }

      var paragraph = [];
      while (
        i < lines.length &&
        !isBlank(lines[i]) &&
        !startsBlock(lines[i]) &&
        !(isTableRow(lines[i]) && i + 1 < lines.length && isTableDivider(lines[i + 1]))
      ) {
        paragraph.push(lines[i++].trim());
      }
      out.push('<p>' + renderInline(paragraph.join('\n')).replace(/\n/g, ' ') + '</p>');
    }
    return out.join('\n');
  }

  function renderList(lines, start, offset) {
    var first = LIST_ITEM.exec(lines[start]);
    var baseIndent = first[1].length;
    var ordered = /\d/.test(first[2]);
    var startNumber = ordered ? parseInt(first[2], 10) : 1;
    var items = [];
    var loose = false;
    var i = start;

    while (i < lines.length) {
      var m = LIST_ITEM.exec(lines[i]);
      if (!m || m[1].length !== baseIndent || /\d/.test(m[2]) !== ordered) break;
      var contentIndent = baseIndent + m[2].length + Math.max(1, m[3].length);
      var body = [lines[i].slice(m[0].length)];
      i++;
      while (i < lines.length) {
        var l = lines[i];
        if (isBlank(l)) {
          var j = i;
          while (j < lines.length && isBlank(lines[j])) j++;
          if (j < lines.length && indentOf(lines[j]) > baseIndent) {
            for (var k = i; k < j; k++) body.push('');
            i = j;
            continue;
          }
          break;
        }
        if (indentOf(l) > baseIndent) {
          body.push(l.slice(Math.min(contentIndent, indentOf(l))));
          i++;
          continue;
        }
        if (!startsBlock(l) && !isBlank(body[body.length - 1])) {
          body.push(l.trim());
          i++;
          continue;
        }
        break;
      }
      for (var b = 1; b < body.length; b++) {
        if (isBlank(body[b]) && body.slice(b + 1).some(function (x) { return !isBlank(x); })) {
          loose = true;
          break;
        }
      }
      items.push(itemHtml(body, offset));

      var n = i;
      while (n < lines.length && isBlank(lines[n])) n++;
      var nextItem = n < lines.length ? LIST_ITEM.exec(lines[n]) : null;
      if (n > i && nextItem && nextItem[1].length === baseIndent && /\d/.test(nextItem[2]) === ordered) {
        loose = true;
        i = n;
      }
    }

    var tag = ordered ? 'ol' : 'ul';
    var startAttr = ordered && startNumber !== 1 ? ' start="' + startNumber + '"' : '';
    var cls = loose ? ' class="md-loose"' : '';
    return ['<' + tag + startAttr + cls + '>' + items.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</' + tag + '>', i];
  }

  function itemHtml(body, offset) {
    body[0] = body[0].replace(/^\[[ xX]\][ \t]+/, '');
    var html = renderBlocks(body, offset);
    var pMatches = html.match(/<p>/g) || [];
    if (pMatches.length === 1 && html.indexOf('<p>') === 0) {
      return html.replace(/^<p>([\s\S]*?)<\/p>\n?/, '$1');
    }
    return html;
  }

  function slot(n) {
    return '\0' + n + '\0';
  }
  var SLOT = /\0(\d+)\0/g;

  function renderInline(text) {
    var slots = [];
    function keep(html) {
      return slot(slots.push(html) - 1);
    }

    var s = String(text).replace(/\0/g, '');
    s = s.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, function (_all, _ticks, code) {
      var trimmed = /^ .* $/.test(code) && code.trim() ? code.slice(1, -1) : code;
      return keep('<code>' + escapeHtml(trimmed) + '</code>');
    });
    s = s.replace(/!\[([^\]\n]*)\]\(\s*((?:[^()\s]|\([^()\s]*\))*)(?:\s+"[^"]*")?\s*\)/g, function (_all, alt) {
      return keep(emphasis(alt));
    });
    s = s.replace(/\[([^\]\n]+)\]\(\s*((?:[^()\s]|\([^()\s]*\))*)(?:\s+"[^"]*")?\s*\)/g, function (_all, label, href) {
      return keep(linkHtml(emphasis(label), href));
    });
    return restore(emphasis(s), slots);
  }

  function emphasis(text) {
    var s = escapeHtml(text);
    s = s.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^\w])__(?=\S)([\s\S]*?\S)__(?!\w)/g, '$1<strong>$2</strong>');
    s = s.replace(/(^|[^*\w])\*(?=[^\s*])([^*]*?[^\s*])\*(?!\*)/g, '$1<em>$2</em>');
    s = s.replace(/(^|[^\w])_(?=[^\s_])([^_]*?[^\s_])_(?!\w)/g, '$1<em>$2</em>');
    return s;
  }

  function restore(s, slots) {
    var out = s;
    for (var n = 0; n < 5 && out.indexOf('\0') !== -1; n++) {
      out = out.replace(SLOT, function (_all, k) {
        return slots[Number(k)] !== undefined ? slots[Number(k)] : '';
      });
    }
    return out;
  }

  function linkKind(href) {
    var compact = href.replace(/[\s\u0000-\u001f]/g, '');
    if (/^https?:\/\//i.test(compact)) return 'externo';
    if (!compact || compact.startsWith('#') || compact.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(compact)) return 'texto';
    return 'arquivo';
  }

  function linkHtml(label, href) {
    switch (linkKind(href)) {
      case 'externo':
        return '<a href="' + escapeHtml(href.trim()) + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
      case 'arquivo': {
        var path = '<code class="md-ref__path">' + escapeHtml(href.trim()) + '</code>';
        var plain = label.replace(/<[^>]*>/g, '').trim().toLowerCase();
        if (plain && href.toLowerCase().indexOf(plain) !== -1) return '<span class="md-ref">' + path + '</span>';
        return '<span class="md-ref">' + label + ' ' + path + '</span>';
      }
      default:
        return label;
    }
  }

  function renderMarkdown(source, headingOffset) {
    var text = String(source || '')
      .replace(/\r\n?/g, '\n')
      .replace(/\0/g, '')
      .replace(/<!--[\s\S]*?-->/g, '');
    return renderBlocks(text.split('\n'), headingOffset !== undefined ? headingOffset : 3);
  }

  function plainInline(text) {
    return String(text || '')
      .replace(/!?\[([^\]\n]*)\]\([^)]*\)/g, '$1')
      .replace(/`+([^`]*)`+/g, '$1')
      .replace(/\*\*|__|[*_]/g, '')
      .trim();
  }

  root.BDProto = root.BDProto || {};
  root.BDProto.markdown = {
    renderMarkdown: renderMarkdown,
    plainInline: plainInline,
    escapeHtml: escapeHtml,
  };
})(window);
