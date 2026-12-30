const __importMetaUrl = require('node:url').pathToFileURL(__filename).href;
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key2 of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key2) && key2 !== except)
        __defProp(to, key2, { get: () => from[key2], enumerable: !(desc = __getOwnPropDesc(from, key2)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// package.json
var package_default;
var init_package = __esm({
  "package.json"() {
    package_default = {
      name: "builderdev",
      version: "0.4.0",
      description: "Planos por fases com status derivado do git, mem\xF3ria com \xEDndice gerado e hooks para o Claude Code.",
      private: true,
      type: "module",
      main: "dist/desktop/main.cjs",
      engines: {
        node: ">=20"
      },
      bin: {
        builderdev: "dist/cli.js"
      },
      scripts: {
        typecheck: "tsc --noEmit && tsc --noEmit -p src/dashboard/ui && tsc --noEmit -p src/desktop",
        test: "vitest run",
        build: "node scripts/build.mjs",
        desktop: "node scripts/desktop.mjs",
        "desktop:dist": "node scripts/build.mjs && electron-builder --win nsis"
      },
      dependencies: {
        yaml: "^2.9.1"
      },
      devDependencies: {
        "@types/node": "^24.19.4",
        electron: "^45.6.1",
        "electron-builder": "^26.18.0",
        esbuild: "^0.28.2",
        playwright: "^1.65.2",
        "png-to-ico": "^3.0.2",
        typescript: "^7.0.2",
        vitest: "^5.0.2"
      }
    };
  }
});

// src/git/log.ts
function git(args, cwd) {
  try {
    return (0, import_node_child_process.execFileSync)("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
      timeout: GIT_ASYNC_TIMEOUT_MS
    });
  } catch (err) {
    throw new GitError(`git ${args[0]}: ${gitReason(err)}`, args);
  }
}
function gitAsync(args, cwd, env) {
  return new Promise((resolve15, reject) => {
    (0, import_node_child_process.execFile)(
      "git",
      args,
      {
        cwd,
        encoding: "utf8",
        timeout: GIT_ASYNC_TIMEOUT_MS,
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
        env: env && { ...process.env, ...env }
      },
      (err, stdout, stderr) => {
        if (!err) return resolve15(stdout);
        const reason = err.killed ? `tempo esgotado (${GIT_ASYNC_TIMEOUT_MS / 1e3} s)` : gitReason({ stderr, message: err.message });
        reject(new GitError(`git ${args[0]}: ${reason}`, args));
      }
    );
  });
}
function gitReason(err) {
  const stderr = String(err.stderr ?? "").trim();
  return stderr.split(/\r?\n/)[0]?.replace(/^fatal: /, "") || err.message;
}
function hasCommits(cwd) {
  try {
    git(["rev-parse", "--verify", "--quiet", "HEAD"], cwd);
    return true;
  } catch {
    return false;
  }
}
function noWalkRecords(cwd, hashes, format) {
  const unique = [...new Set(hashes)];
  const records = [];
  for (let i = 0; i < unique.length; i += HASHES_PER_CALL) {
    const batch = unique.slice(i, i + HASHES_PER_CALL);
    let text;
    try {
      text = git(["log", "--no-walk=unsorted", `--format=${format}`, ...batch, "--"], cwd);
    } catch {
      text = batch.map((hash) => {
        try {
          return git(["log", "-1", `--format=${format}`, hash, "--"], cwd);
        } catch {
          return "";
        }
      }).join("");
    }
    for (const record2 of text.split("")) {
      const fields = record2.trim().split("");
      if (fields[0]) records.push(fields);
    }
  }
  return records;
}
function commitDates(cwd, hashes) {
  const out = /* @__PURE__ */ new Map();
  for (const [hash, date] of noWalkRecords(cwd, hashes, "%H%x1f%cI%x1e")) {
    if (hash && date) out.set(hash, date);
  }
  return out;
}
function trailerValues(field2) {
  return (field2 ?? "").split("").map((value) => value.replace(/\s+/g, " ").trim()).filter(Boolean);
}
function pushUnique(map, ref, hash) {
  const commits = map.get(ref) ?? [];
  if (!commits.includes(hash)) commits.push(hash);
  map.set(ref, commits);
}
function readPlanStepLog(cwd, { all = false } = {}) {
  const log = { steps: /* @__PURE__ */ new Map(), approvals: /* @__PURE__ */ new Map(), dates: /* @__PURE__ */ new Map(), order: /* @__PURE__ */ new Map() };
  if (!all && !hasCommits(cwd)) return log;
  const args = ["log", "--date-order", LOG_FORMAT, "--regexp-ignore-case", `--grep=${TRAILER_KEY}`, `--grep=${APPROVE_KEY}`];
  if (all) args.push("--all");
  for (const record2 of git(args, cwd).split("\n")) {
    const [rawHash, date, steps, approvals] = record2.split("");
    const hash = rawHash?.trim();
    if (!hash || date === void 0) continue;
    const stepRefs = trailerValues(steps);
    const approveRefs = trailerValues(approvals);
    if (!stepRefs.length && !approveRefs.length) continue;
    log.dates.set(hash, date.trim());
    log.order.set(hash, log.order.size);
    for (const ref of stepRefs) pushUnique(log.steps, ref, hash);
    for (const ref of approveRefs) pushUnique(log.approvals, ref, hash);
  }
  return log;
}
function readStepsElsewhere(cwd, head) {
  const out = /* @__PURE__ */ new Map();
  let text;
  try {
    const format = `--format=%H%x1f%S%x1f${trailerField(TRAILER_KEY)}%x1e`;
    text = git(["log", "--all", "--source", "--date-order", format, "--regexp-ignore-case", `--grep=${TRAILER_KEY}`], cwd);
  } catch {
    return out;
  }
  for (const record2 of text.split("\n")) {
    const [, source, steps] = record2.split("");
    if (!source?.trim()) continue;
    for (const ref of trailerValues(steps)) {
      if (head.steps.has(ref) || out.has(ref)) continue;
      out.set(ref, refName(source.trim()));
    }
  }
  return out;
}
function refName(ref) {
  return ref.replace(/^refs\/(heads|remotes|tags)\//, "");
}
function lostTrailers(cwd, log) {
  if (!hasCommits(cwd)) return [];
  const known = log ?? readPlanStepLog(cwd);
  const format = `--format=%H%x1f%h%x1f%s%x1f${trailerField(TRAILER_KEY)}%x1f${trailerField(APPROVE_KEY)}%x1f%B%x1e`;
  const pattern = `--grep=^[[:space:]]*(${TRAILER_KEY}|${APPROVE_KEY})[[:space:]]*:`;
  const text = git(["log", "--date-order", format, "--regexp-ignore-case", "--extended-regexp", pattern], cwd);
  const records = text.split("\n").map((record2) => record2.split(""));
  const position = /* @__PURE__ */ new Map();
  records.forEach((fields, i) => position.set(fields[0].trim(), i));
  const newestFixed = (key2, ref) => {
    const hashes = (key2 === TRAILER_KEY ? known.steps : known.approvals).get(ref) ?? [];
    const found = hashes.map((h) => position.get(h)).filter((n) => n !== void 0);
    return found.length ? Math.min(...found) : Number.POSITIVE_INFINITY;
  };
  const out = [];
  records.forEach(([rawHash, short, subject, steps, approvals, ...body], i) => {
    const hash = rawHash?.trim();
    if (!hash || short === void 0) return;
    const recognized = { [TRAILER_KEY]: new Set(trailerValues(steps)), [APPROVE_KEY]: new Set(trailerValues(approvals)) };
    const seen = /* @__PURE__ */ new Set();
    for (const line of body.join("").split(/\r?\n/)) {
      const m = LOST_LINE.exec(line);
      if (!m) continue;
      const key2 = m[1].toLowerCase() === "plan-step" ? TRAILER_KEY : APPROVE_KEY;
      const ref = m[2];
      if (seen.has(`${key2} ${ref}`) || recognized[key2].has(ref)) continue;
      seen.add(`${key2} ${ref}`);
      if (newestFixed(key2, ref) <= i) continue;
      out.push({ hash, short: short.trim(), subject: subject ?? "", key: key2, ref });
    }
  });
  return out;
}
var import_node_child_process, TRAILER_KEY, GitError, GIT_ASYNC_TIMEOUT_MS, HASHES_PER_CALL, APPROVE_KEY, trailerField, LOG_FORMAT, LOST_LINE;
var init_log = __esm({
  "src/git/log.ts"() {
    "use strict";
    import_node_child_process = require("node:child_process");
    TRAILER_KEY = "Plan-Step";
    GitError = class extends Error {
      constructor(message, args) {
        super(message);
        this.args = args;
        this.name = "GitError";
      }
      args;
    };
    GIT_ASYNC_TIMEOUT_MS = 1e4;
    HASHES_PER_CALL = 200;
    APPROVE_KEY = "Plan-Approve";
    trailerField = (key2) => `%(trailers:key=${key2},valueonly,separator=%x1d)`;
    LOG_FORMAT = `--format=%H%x1f%cI%x1f${trailerField(TRAILER_KEY)}%x1f${trailerField(APPROVE_KEY)}%x1e`;
    LOST_LINE = /^\s*(plan-step|plan-approve)\s*:\s*(\S+\/\S+)\s*$/i;
  }
});

// node_modules/yaml/dist/nodes/identity.js
var require_identity = __commonJS({
  "node_modules/yaml/dist/nodes/identity.js"(exports2) {
    "use strict";
    var ALIAS = /* @__PURE__ */ Symbol.for("yaml.alias");
    var DOC = /* @__PURE__ */ Symbol.for("yaml.document");
    var MAP = /* @__PURE__ */ Symbol.for("yaml.map");
    var PAIR = /* @__PURE__ */ Symbol.for("yaml.pair");
    var SCALAR = /* @__PURE__ */ Symbol.for("yaml.scalar");
    var SEQ = /* @__PURE__ */ Symbol.for("yaml.seq");
    var NODE_TYPE = /* @__PURE__ */ Symbol.for("yaml.node.type");
    var isAlias = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === ALIAS;
    var isDocument = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === DOC;
    var isMap6 = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === MAP;
    var isPair = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === PAIR;
    var isScalar5 = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SCALAR;
    var isSeq2 = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SEQ;
    function isCollection(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case MAP:
          case SEQ:
            return true;
        }
      return false;
    }
    function isNode(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case ALIAS:
          case MAP:
          case SCALAR:
          case SEQ:
            return true;
        }
      return false;
    }
    var hasAnchor = (node) => (isScalar5(node) || isCollection(node)) && !!node.anchor;
    exports2.ALIAS = ALIAS;
    exports2.DOC = DOC;
    exports2.MAP = MAP;
    exports2.NODE_TYPE = NODE_TYPE;
    exports2.PAIR = PAIR;
    exports2.SCALAR = SCALAR;
    exports2.SEQ = SEQ;
    exports2.hasAnchor = hasAnchor;
    exports2.isAlias = isAlias;
    exports2.isCollection = isCollection;
    exports2.isDocument = isDocument;
    exports2.isMap = isMap6;
    exports2.isNode = isNode;
    exports2.isPair = isPair;
    exports2.isScalar = isScalar5;
    exports2.isSeq = isSeq2;
  }
});

// node_modules/yaml/dist/visit.js
var require_visit = __commonJS({
  "node_modules/yaml/dist/visit.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove node");
    function visit(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = visit_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        visit_(null, node, visitor_, Object.freeze([]));
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP;
    visit.REMOVE = REMOVE;
    function visit_(key2, node, visitor, path) {
      const ctrl = callVisitor(key2, node, visitor, path);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key2, path, ctrl);
        return visit_(key2, ctrl, visitor, path);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path = Object.freeze(path.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = visit_(i, node.items[i], visitor, path);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path = Object.freeze(path.concat(node));
          const ck = visit_("key", node.key, visitor, path);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = visit_("value", node.value, visitor, path);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    async function visitAsync(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = await visitAsync_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        await visitAsync_(null, node, visitor_, Object.freeze([]));
    }
    visitAsync.BREAK = BREAK;
    visitAsync.SKIP = SKIP;
    visitAsync.REMOVE = REMOVE;
    async function visitAsync_(key2, node, visitor, path) {
      const ctrl = await callVisitor(key2, node, visitor, path);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key2, path, ctrl);
        return visitAsync_(key2, ctrl, visitor, path);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path = Object.freeze(path.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = await visitAsync_(i, node.items[i], visitor, path);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path = Object.freeze(path.concat(node));
          const ck = await visitAsync_("key", node.key, visitor, path);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = await visitAsync_("value", node.value, visitor, path);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    function initVisitor(visitor) {
      if (typeof visitor === "object" && (visitor.Collection || visitor.Node || visitor.Value)) {
        return Object.assign({
          Alias: visitor.Node,
          Map: visitor.Node,
          Scalar: visitor.Node,
          Seq: visitor.Node
        }, visitor.Value && {
          Map: visitor.Value,
          Scalar: visitor.Value,
          Seq: visitor.Value
        }, visitor.Collection && {
          Map: visitor.Collection,
          Seq: visitor.Collection
        }, visitor);
      }
      return visitor;
    }
    function callVisitor(key2, node, visitor, path) {
      if (typeof visitor === "function")
        return visitor(key2, node, path);
      if (identity.isMap(node))
        return visitor.Map?.(key2, node, path);
      if (identity.isSeq(node))
        return visitor.Seq?.(key2, node, path);
      if (identity.isPair(node))
        return visitor.Pair?.(key2, node, path);
      if (identity.isScalar(node))
        return visitor.Scalar?.(key2, node, path);
      if (identity.isAlias(node))
        return visitor.Alias?.(key2, node, path);
      return void 0;
    }
    function replaceNode(key2, path, node) {
      const parent = path[path.length - 1];
      if (identity.isCollection(parent)) {
        parent.items[key2] = node;
      } else if (identity.isPair(parent)) {
        if (key2 === "key")
          parent.key = node;
        else
          parent.value = node;
      } else if (identity.isDocument(parent)) {
        parent.contents = node;
      } else {
        const pt = identity.isAlias(parent) ? "alias" : "scalar";
        throw new Error(`Cannot replace node with ${pt} parent`);
      }
    }
    exports2.visit = visit;
    exports2.visitAsync = visitAsync;
  }
});

// node_modules/yaml/dist/doc/directives.js
var require_directives = __commonJS({
  "node_modules/yaml/dist/doc/directives.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var visit = require_visit();
    var escapeChars = {
      "!": "%21",
      ",": "%2C",
      "[": "%5B",
      "]": "%5D",
      "{": "%7B",
      "}": "%7D"
    };
    var escapeTagName = (tn) => tn.replace(/[!,[\]{}]/g, (ch) => escapeChars[ch]);
    var Directives = class _Directives {
      constructor(yaml, tags) {
        this.docStart = null;
        this.docEnd = false;
        this.yaml = Object.assign({}, _Directives.defaultYaml, yaml);
        this.tags = Object.assign({}, _Directives.defaultTags, tags);
      }
      clone() {
        const copy = new _Directives(this.yaml, this.tags);
        copy.docStart = this.docStart;
        return copy;
      }
      /**
       * During parsing, get a Directives instance for the current document and
       * update the stream state according to the current version's spec.
       */
      atDocument() {
        const res = new _Directives(this.yaml, this.tags);
        switch (this.yaml.version) {
          case "1.1":
            this.atNextDocument = true;
            break;
          case "1.2":
            this.atNextDocument = false;
            this.yaml = {
              explicit: _Directives.defaultYaml.explicit,
              version: "1.2"
            };
            this.tags = Object.assign({}, _Directives.defaultTags);
            break;
        }
        return res;
      }
      /**
       * @param onError - May be called even if the action was successful
       * @returns `true` on success
       */
      add(line, onError) {
        if (this.atNextDocument) {
          this.yaml = { explicit: _Directives.defaultYaml.explicit, version: "1.1" };
          this.tags = Object.assign({}, _Directives.defaultTags);
          this.atNextDocument = false;
        }
        const parts = line.trim().split(/[ \t]+/);
        const name = parts.shift();
        switch (name) {
          case "%TAG": {
            if (parts.length !== 2) {
              onError(0, "%TAG directive should contain exactly two parts");
              if (parts.length < 2)
                return false;
            }
            const [handle2, prefix] = parts;
            this.tags[handle2] = prefix;
            return true;
          }
          case "%YAML": {
            this.yaml.explicit = true;
            if (parts.length !== 1) {
              onError(0, "%YAML directive should contain exactly one part");
              return false;
            }
            const [version] = parts;
            if (version === "1.1" || version === "1.2") {
              this.yaml.version = version;
              return true;
            } else {
              const isValid = /^\d+\.\d+$/.test(version);
              onError(6, `Unsupported YAML version ${version}`, isValid);
              return false;
            }
          }
          default:
            onError(0, `Unknown directive ${name}`, true);
            return false;
        }
      }
      /**
       * Resolves a tag, matching handles to those defined in %TAG directives.
       *
       * @returns Resolved tag, which may also be the non-specific tag `'!'` or a
       *   `'!local'` tag, or `null` if unresolvable.
       */
      tagName(source, onError) {
        if (source === "!")
          return "!";
        if (source[0] !== "!") {
          onError(`Not a valid tag: ${source}`);
          return null;
        }
        if (source[1] === "<") {
          const verbatim = source.slice(2, -1);
          if (verbatim === "!" || verbatim === "!!") {
            onError(`Verbatim tags aren't resolved, so ${source} is invalid.`);
            return null;
          }
          if (source[source.length - 1] !== ">")
            onError("Verbatim tags must end with a >");
          return verbatim;
        }
        const [, handle2, suffix] = source.match(/^(.*!)([^!]*)$/s);
        if (!suffix)
          onError(`The ${source} tag has no suffix`);
        const prefix = this.tags[handle2];
        if (prefix) {
          try {
            return prefix + decodeURIComponent(suffix);
          } catch (error) {
            onError(String(error));
            return null;
          }
        }
        if (handle2 === "!")
          return source;
        onError(`Could not resolve tag: ${source}`);
        return null;
      }
      /**
       * Given a fully resolved tag, returns its printable string form,
       * taking into account current tag prefixes and defaults.
       */
      tagString(tag) {
        for (const [handle2, prefix] of Object.entries(this.tags)) {
          if (tag.startsWith(prefix))
            return handle2 + escapeTagName(tag.substring(prefix.length));
        }
        return tag[0] === "!" ? tag : `!<${tag}>`;
      }
      toString(doc) {
        const lines = this.yaml.explicit ? [`%YAML ${this.yaml.version || "1.2"}`] : [];
        const tagEntries = Object.entries(this.tags);
        let tagNames;
        if (doc && tagEntries.length > 0 && identity.isNode(doc.contents)) {
          const tags = {};
          visit.visit(doc.contents, (_key, node) => {
            if (identity.isNode(node) && node.tag)
              tags[node.tag] = true;
          });
          tagNames = Object.keys(tags);
        } else
          tagNames = [];
        for (const [handle2, prefix] of tagEntries) {
          if (handle2 === "!!" && prefix === "tag:yaml.org,2002:")
            continue;
          if (!doc || tagNames.some((tn) => tn.startsWith(prefix)))
            lines.push(`%TAG ${handle2} ${prefix}`);
        }
        return lines.join("\n");
      }
    };
    Directives.defaultYaml = { explicit: false, version: "1.2" };
    Directives.defaultTags = { "!!": "tag:yaml.org,2002:" };
    exports2.Directives = Directives;
  }
});

// node_modules/yaml/dist/doc/anchors.js
var require_anchors = __commonJS({
  "node_modules/yaml/dist/doc/anchors.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var visit = require_visit();
    function anchorIsValid(anchor) {
      if (/[\x00-\x19\s,[\]{}]/.test(anchor)) {
        const sa = JSON.stringify(anchor);
        const msg = `Anchor must not contain whitespace or control characters: ${sa}`;
        throw new Error(msg);
      }
      return true;
    }
    function anchorNames(root) {
      const anchors = /* @__PURE__ */ new Set();
      visit.visit(root, {
        Value(_key, node) {
          if (node.anchor)
            anchors.add(node.anchor);
        }
      });
      return anchors;
    }
    function findNewAnchor(prefix, exclude) {
      for (let i = 1; true; ++i) {
        const name = `${prefix}${i}`;
        if (!exclude.has(name))
          return name;
      }
    }
    function createNodeAnchors(doc, prefix) {
      const aliasObjects = [];
      const sourceObjects = /* @__PURE__ */ new Map();
      let prevAnchors = null;
      return {
        onAnchor: (source) => {
          aliasObjects.push(source);
          prevAnchors ?? (prevAnchors = anchorNames(doc));
          const anchor = findNewAnchor(prefix, prevAnchors);
          prevAnchors.add(anchor);
          return anchor;
        },
        /**
         * With circular references, the source node is only resolved after all
         * of its child nodes are. This is why anchors are set only after all of
         * the nodes have been created.
         */
        setAnchors: () => {
          for (const source of aliasObjects) {
            const ref = sourceObjects.get(source);
            if (typeof ref === "object" && ref.anchor && (identity.isScalar(ref.node) || identity.isCollection(ref.node))) {
              ref.node.anchor = ref.anchor;
            } else {
              const error = new Error("Failed to resolve repeated object (this should not happen)");
              error.source = source;
              throw error;
            }
          }
        },
        sourceObjects
      };
    }
    exports2.anchorIsValid = anchorIsValid;
    exports2.anchorNames = anchorNames;
    exports2.createNodeAnchors = createNodeAnchors;
    exports2.findNewAnchor = findNewAnchor;
  }
});

// node_modules/yaml/dist/doc/applyReviver.js
var require_applyReviver = __commonJS({
  "node_modules/yaml/dist/doc/applyReviver.js"(exports2) {
    "use strict";
    function applyReviver(reviver, obj2, key2, val) {
      if (val && typeof val === "object") {
        if (Array.isArray(val)) {
          for (let i = 0, len = val.length; i < len; ++i) {
            const v0 = val[i];
            const v1 = applyReviver(reviver, val, String(i), v0);
            if (v1 === void 0)
              delete val[i];
            else if (v1 !== v0)
              val[i] = v1;
          }
        } else if (val instanceof Map) {
          for (const k of Array.from(val.keys())) {
            const v0 = val.get(k);
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              val.delete(k);
            else if (v1 !== v0)
              val.set(k, v1);
          }
        } else if (val instanceof Set) {
          for (const v0 of Array.from(val)) {
            const v1 = applyReviver(reviver, val, v0, v0);
            if (v1 === void 0)
              val.delete(v0);
            else if (v1 !== v0) {
              val.delete(v0);
              val.add(v1);
            }
          }
        } else {
          for (const [k, v0] of Object.entries(val)) {
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              delete val[k];
            else if (v1 !== v0)
              val[k] = v1;
          }
        }
      }
      return reviver.call(obj2, key2, val);
    }
    exports2.applyReviver = applyReviver;
  }
});

// node_modules/yaml/dist/nodes/toJS.js
var require_toJS = __commonJS({
  "node_modules/yaml/dist/nodes/toJS.js"(exports2) {
    "use strict";
    var identity = require_identity();
    function toJS(value, arg, ctx) {
      if (Array.isArray(value))
        return value.map((v, i) => toJS(v, String(i), ctx));
      if (value && typeof value.toJSON === "function") {
        if (!ctx || !identity.hasAnchor(value))
          return value.toJSON(arg, ctx);
        const data = { aliasCount: 0, count: 1, res: void 0 };
        ctx.anchors.set(value, data);
        ctx.onCreate = (res2) => {
          data.res = res2;
          delete ctx.onCreate;
        };
        const res = value.toJSON(arg, ctx);
        if (ctx.onCreate)
          ctx.onCreate(res);
        return res;
      }
      if (typeof value === "bigint" && !ctx?.keep)
        return Number(value);
      return value;
    }
    exports2.toJS = toJS;
  }
});

// node_modules/yaml/dist/nodes/Node.js
var require_Node = __commonJS({
  "node_modules/yaml/dist/nodes/Node.js"(exports2) {
    "use strict";
    var applyReviver = require_applyReviver();
    var identity = require_identity();
    var toJS = require_toJS();
    var NodeBase = class {
      constructor(type) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: type });
      }
      /** Create a copy of this node.  */
      clone() {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** A plain JavaScript representation of this node. */
      toJS(doc, { mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        if (!identity.isDocument(doc))
          throw new TypeError("A document argument is required");
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc,
          keep: true,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this, "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
    };
    exports2.NodeBase = NodeBase;
  }
});

// node_modules/yaml/dist/nodes/Alias.js
var require_Alias = __commonJS({
  "node_modules/yaml/dist/nodes/Alias.js"(exports2) {
    "use strict";
    var anchors = require_anchors();
    var visit = require_visit();
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var Alias = class extends Node.NodeBase {
      constructor(source) {
        super(identity.ALIAS);
        this.source = source;
        Object.defineProperty(this, "tag", {
          set() {
            throw new Error("Alias nodes cannot have tags");
          }
        });
      }
      /**
       * Resolve the value of this alias within `doc`, finding the last
       * instance of the `source` anchor before this node.
       */
      resolve(doc, ctx) {
        if (ctx?.maxAliasCount === 0)
          throw new ReferenceError("Alias resolution is disabled");
        let nodes;
        if (ctx?.aliasResolveCache) {
          nodes = ctx.aliasResolveCache;
        } else {
          nodes = [];
          visit.visit(doc, {
            Node: (_key, node) => {
              if (identity.isAlias(node) || identity.hasAnchor(node))
                nodes.push(node);
            }
          });
          if (ctx)
            ctx.aliasResolveCache = nodes;
        }
        let found = void 0;
        for (const node of nodes) {
          if (node === this)
            break;
          if (node.anchor === this.source)
            found = node;
        }
        if (found && ctx) {
          const { anchors: anchors2, doc: doc2, maxAliasCount } = ctx;
          let data = anchors2.get(found);
          if (!data) {
            toJS.toJS(found, null, ctx);
            data = anchors2.get(found);
          }
          if (data?.res === void 0) {
            const msg = "This should not happen: Alias anchor was not resolved?";
            throw new ReferenceError(msg);
          }
          if (maxAliasCount >= 0) {
            data.count += 1;
            if (data.aliasCount === 0)
              data.aliasCount = getAliasCount(doc2, found, anchors2);
            if (data.count * data.aliasCount > maxAliasCount) {
              const msg = "Excessive alias count indicates a resource exhaustion attack";
              throw new ReferenceError(msg);
            }
          }
        }
        return found;
      }
      toJSON(_arg, ctx) {
        if (!ctx)
          return { source: this.source };
        const source = this.resolve(ctx.doc, ctx);
        if (!source) {
          const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
          throw new ReferenceError(msg);
        }
        return ctx.anchors.get(source).res;
      }
      toString(ctx, _onComment, _onChompKeep) {
        const src = `*${this.source}`;
        if (ctx) {
          anchors.anchorIsValid(this.source);
          if (ctx.options.verifyAliasOrder && !ctx.anchors.has(this.source)) {
            const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
            throw new Error(msg);
          }
          if (ctx.implicitKey)
            return `${src} `;
        }
        return src;
      }
    };
    function getAliasCount(doc, node, anchors2) {
      if (identity.isAlias(node)) {
        const source = node.resolve(doc);
        const anchor = anchors2 && source && anchors2.get(source);
        return anchor ? anchor.count * anchor.aliasCount : 0;
      } else if (identity.isCollection(node)) {
        let count = 0;
        for (const item of node.items) {
          const c = getAliasCount(doc, item, anchors2);
          if (c > count)
            count = c;
        }
        return count;
      } else if (identity.isPair(node)) {
        const kc = getAliasCount(doc, node.key, anchors2);
        const vc = getAliasCount(doc, node.value, anchors2);
        return Math.max(kc, vc);
      }
      return 1;
    }
    exports2.Alias = Alias;
  }
});

// node_modules/yaml/dist/nodes/Scalar.js
var require_Scalar = __commonJS({
  "node_modules/yaml/dist/nodes/Scalar.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var isScalarValue = (value) => !value || typeof value !== "function" && typeof value !== "object";
    var Scalar = class extends Node.NodeBase {
      constructor(value) {
        super(identity.SCALAR);
        this.value = value;
      }
      toJSON(arg, ctx) {
        return ctx?.keep ? this.value : toJS.toJS(this.value, arg, ctx);
      }
      toString() {
        return String(this.value);
      }
    };
    Scalar.BLOCK_FOLDED = "BLOCK_FOLDED";
    Scalar.BLOCK_LITERAL = "BLOCK_LITERAL";
    Scalar.PLAIN = "PLAIN";
    Scalar.QUOTE_DOUBLE = "QUOTE_DOUBLE";
    Scalar.QUOTE_SINGLE = "QUOTE_SINGLE";
    exports2.Scalar = Scalar;
    exports2.isScalarValue = isScalarValue;
  }
});

// node_modules/yaml/dist/doc/createNode.js
var require_createNode = __commonJS({
  "node_modules/yaml/dist/doc/createNode.js"(exports2) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var defaultTagPrefix = "tag:yaml.org,2002:";
    function findTagObject(value, tagName, tags) {
      if (tagName) {
        const match = tags.filter((t) => t.tag === tagName);
        const tagObj = match.find((t) => !t.format) ?? match[0];
        if (!tagObj)
          throw new Error(`Tag ${tagName} not found`);
        return tagObj;
      }
      return tags.find((t) => t.identify?.(value) && !t.format);
    }
    function createNode(value, tagName, ctx) {
      if (identity.isDocument(value))
        value = value.contents;
      if (identity.isNode(value))
        return value;
      if (identity.isPair(value)) {
        const map = ctx.schema[identity.MAP].createNode?.(ctx.schema, null, ctx);
        map.items.push(value);
        return map;
      }
      if (value instanceof String || value instanceof Number || value instanceof Boolean || typeof BigInt !== "undefined" && value instanceof BigInt) {
        value = value.valueOf();
      }
      const { aliasDuplicateObjects, onAnchor, onTagObj, schema, sourceObjects } = ctx;
      let ref = void 0;
      if (aliasDuplicateObjects && value && typeof value === "object") {
        ref = sourceObjects.get(value);
        if (ref) {
          ref.anchor ?? (ref.anchor = onAnchor(value));
          return new Alias.Alias(ref.anchor);
        } else {
          ref = { anchor: null, node: null };
          sourceObjects.set(value, ref);
        }
      }
      if (tagName?.startsWith("!!"))
        tagName = defaultTagPrefix + tagName.slice(2);
      let tagObj = findTagObject(value, tagName, schema.tags);
      if (!tagObj) {
        if (value && typeof value.toJSON === "function") {
          value = value.toJSON();
        }
        if (!value || typeof value !== "object") {
          const node2 = new Scalar.Scalar(value);
          if (ref)
            ref.node = node2;
          return node2;
        }
        tagObj = value instanceof Map ? schema[identity.MAP] : Symbol.iterator in Object(value) ? schema[identity.SEQ] : schema[identity.MAP];
      }
      if (onTagObj) {
        onTagObj(tagObj);
        delete ctx.onTagObj;
      }
      const node = tagObj?.createNode ? tagObj.createNode(ctx.schema, value, ctx) : typeof tagObj?.nodeClass?.from === "function" ? tagObj.nodeClass.from(ctx.schema, value, ctx) : new Scalar.Scalar(value);
      if (tagName)
        node.tag = tagName;
      else if (!tagObj.default)
        node.tag = tagObj.tag;
      if (ref)
        ref.node = node;
      return node;
    }
    exports2.createNode = createNode;
  }
});

// node_modules/yaml/dist/nodes/Collection.js
var require_Collection = __commonJS({
  "node_modules/yaml/dist/nodes/Collection.js"(exports2) {
    "use strict";
    var createNode = require_createNode();
    var identity = require_identity();
    var Node = require_Node();
    function collectionFromPath(schema, path, value) {
      let v = value;
      for (let i = path.length - 1; i >= 0; --i) {
        const k = path[i];
        if (typeof k === "number" && Number.isInteger(k) && k >= 0) {
          const a = [];
          a[k] = v;
          v = a;
        } else {
          v = /* @__PURE__ */ new Map([[k, v]]);
        }
      }
      return createNode.createNode(v, void 0, {
        aliasDuplicateObjects: false,
        keepUndefined: false,
        onAnchor: () => {
          throw new Error("This should not happen, please report a bug.");
        },
        schema,
        sourceObjects: /* @__PURE__ */ new Map()
      });
    }
    var isEmptyPath = (path) => path == null || typeof path === "object" && !!path[Symbol.iterator]().next().done;
    var Collection = class extends Node.NodeBase {
      constructor(type, schema) {
        super(type);
        Object.defineProperty(this, "schema", {
          value: schema,
          configurable: true,
          enumerable: false,
          writable: true
        });
      }
      /**
       * Create a copy of this collection.
       *
       * @param schema - If defined, overwrites the original's schema
       */
      clone(schema) {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (schema)
          copy.schema = schema;
        copy.items = copy.items.map((it) => identity.isNode(it) || identity.isPair(it) ? it.clone(schema) : it);
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /**
       * Adds a value to the collection. For `!!map` and `!!omap` the value must
       * be a Pair instance or a `{ key, value }` object, which may not have a key
       * that already exists in the map.
       */
      addIn(path, value) {
        if (isEmptyPath(path))
          this.add(value);
        else {
          const [key2, ...rest] = path;
          const node = this.get(key2, true);
          if (identity.isCollection(node))
            node.addIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key2, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key2}. Remaining path: ${rest}`);
        }
      }
      /**
       * Removes a value from the collection.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path) {
        const [key2, ...rest] = path;
        if (rest.length === 0)
          return this.delete(key2);
        const node = this.get(key2, true);
        if (identity.isCollection(node))
          return node.deleteIn(rest);
        else
          throw new Error(`Expected YAML collection at ${key2}. Remaining path: ${rest}`);
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path, keepScalar) {
        const [key2, ...rest] = path;
        const node = this.get(key2, true);
        if (rest.length === 0)
          return !keepScalar && identity.isScalar(node) ? node.value : node;
        else
          return identity.isCollection(node) ? node.getIn(rest, keepScalar) : void 0;
      }
      hasAllNullValues(allowScalar) {
        return this.items.every((node) => {
          if (!identity.isPair(node))
            return false;
          const n = node.value;
          return n == null || allowScalar && identity.isScalar(n) && n.value == null && !n.commentBefore && !n.comment && !n.tag;
        });
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       */
      hasIn(path) {
        const [key2, ...rest] = path;
        if (rest.length === 0)
          return this.has(key2);
        const node = this.get(key2, true);
        return identity.isCollection(node) ? node.hasIn(rest) : false;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path, value) {
        const [key2, ...rest] = path;
        if (rest.length === 0) {
          this.set(key2, value);
        } else {
          const node = this.get(key2, true);
          if (identity.isCollection(node))
            node.setIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key2, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key2}. Remaining path: ${rest}`);
        }
      }
    };
    exports2.Collection = Collection;
    exports2.collectionFromPath = collectionFromPath;
    exports2.isEmptyPath = isEmptyPath;
  }
});

// node_modules/yaml/dist/stringify/stringifyComment.js
var require_stringifyComment = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyComment.js"(exports2) {
    "use strict";
    var stringifyComment = (str2) => str2.replace(/^(?!$)(?: $)?/gm, "#");
    function indentComment(comment, indent) {
      if (/^\n+$/.test(comment))
        return comment.substring(1);
      return indent ? comment.replace(/^(?! *$)/gm, indent) : comment;
    }
    var lineComment = (str2, indent, comment) => str2.endsWith("\n") ? indentComment(comment, indent) : comment.includes("\n") ? "\n" + indentComment(comment, indent) : (str2.endsWith(" ") ? "" : " ") + comment;
    exports2.indentComment = indentComment;
    exports2.lineComment = lineComment;
    exports2.stringifyComment = stringifyComment;
  }
});

// node_modules/yaml/dist/stringify/foldFlowLines.js
var require_foldFlowLines = __commonJS({
  "node_modules/yaml/dist/stringify/foldFlowLines.js"(exports2) {
    "use strict";
    var FOLD_FLOW = "flow";
    var FOLD_BLOCK = "block";
    var FOLD_QUOTED = "quoted";
    function foldFlowLines(text, indent, mode = "flow", { indentAtStart, lineWidth = 80, minContentWidth = 20, onFold, onOverflow } = {}) {
      if (!lineWidth || lineWidth < 0)
        return text;
      if (lineWidth < minContentWidth)
        minContentWidth = 0;
      const endStep = Math.max(1 + minContentWidth, 1 + lineWidth - indent.length);
      if (text.length <= endStep)
        return text;
      const folds = [];
      const escapedFolds = {};
      let end = lineWidth - indent.length;
      if (typeof indentAtStart === "number") {
        if (indentAtStart > lineWidth - Math.max(2, minContentWidth))
          folds.push(0);
        else
          end = lineWidth - indentAtStart;
      }
      let split = void 0;
      let prev = void 0;
      let overflow = false;
      let i = -1;
      let escStart = -1;
      let escEnd = -1;
      if (mode === FOLD_BLOCK) {
        i = consumeMoreIndentedLines(text, i, indent.length);
        if (i !== -1)
          end = i + endStep;
      }
      for (let ch; ch = text[i += 1]; ) {
        if (mode === FOLD_QUOTED && ch === "\\") {
          escStart = i;
          switch (text[i + 1]) {
            case "x":
              i += 3;
              break;
            case "u":
              i += 5;
              break;
            case "U":
              i += 9;
              break;
            default:
              i += 1;
          }
          escEnd = i;
        }
        if (ch === "\n") {
          if (mode === FOLD_BLOCK)
            i = consumeMoreIndentedLines(text, i, indent.length);
          end = i + indent.length + endStep;
          split = void 0;
        } else {
          if (ch === " " && prev && prev !== " " && prev !== "\n" && prev !== "	") {
            const next = text[i + 1];
            if (next && next !== " " && next !== "\n" && next !== "	")
              split = i;
          }
          if (i >= end) {
            if (split) {
              folds.push(split);
              end = split + endStep;
              split = void 0;
            } else if (mode === FOLD_QUOTED) {
              while (prev === " " || prev === "	") {
                prev = ch;
                ch = text[i += 1];
                overflow = true;
              }
              const j = i > escEnd + 1 ? i - 2 : escStart - 1;
              if (escapedFolds[j])
                return text;
              folds.push(j);
              escapedFolds[j] = true;
              end = j + endStep;
              split = void 0;
            } else {
              overflow = true;
            }
          }
        }
        prev = ch;
      }
      if (overflow && onOverflow)
        onOverflow();
      if (folds.length === 0)
        return text;
      if (onFold)
        onFold();
      let res = text.slice(0, folds[0]);
      for (let i2 = 0; i2 < folds.length; ++i2) {
        const fold2 = folds[i2];
        const end2 = folds[i2 + 1] || text.length;
        if (fold2 === 0)
          res = `
${indent}${text.slice(0, end2)}`;
        else {
          if (mode === FOLD_QUOTED && escapedFolds[fold2])
            res += `${text[fold2]}\\`;
          res += `
${indent}${text.slice(fold2 + 1, end2)}`;
        }
      }
      return res;
    }
    function consumeMoreIndentedLines(text, i, indent) {
      let end = i;
      let start2 = i + 1;
      let ch = text[start2];
      while (ch === " " || ch === "	") {
        if (i < start2 + indent) {
          ch = text[++i];
        } else {
          do {
            ch = text[++i];
          } while (ch && ch !== "\n");
          end = i;
          start2 = i + 1;
          ch = text[start2];
        }
      }
      return end;
    }
    exports2.FOLD_BLOCK = FOLD_BLOCK;
    exports2.FOLD_FLOW = FOLD_FLOW;
    exports2.FOLD_QUOTED = FOLD_QUOTED;
    exports2.foldFlowLines = foldFlowLines;
  }
});

// node_modules/yaml/dist/stringify/stringifyString.js
var require_stringifyString = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyString.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var foldFlowLines = require_foldFlowLines();
    var getFoldOptions = (ctx, isBlock) => ({
      indentAtStart: isBlock ? ctx.indent.length : ctx.indentAtStart,
      lineWidth: ctx.options.lineWidth,
      minContentWidth: ctx.options.minContentWidth
    });
    var containsDocumentMarker = (str2) => /^(%|---|\.\.\.)/m.test(str2);
    function lineLengthOverLimit(str2, lineWidth, indentLength) {
      if (!lineWidth || lineWidth < 0)
        return false;
      const limit = lineWidth - indentLength;
      const strLen = str2.length;
      if (strLen <= limit)
        return false;
      for (let i = 0, start2 = 0; i < strLen; ++i) {
        if (str2[i] === "\n") {
          if (i - start2 > limit)
            return true;
          start2 = i + 1;
          if (strLen - start2 <= limit)
            return false;
        }
      }
      return true;
    }
    function doubleQuotedString(value, ctx) {
      const json = JSON.stringify(value);
      if (ctx.options.doubleQuotedAsJSON)
        return json;
      const { implicitKey } = ctx;
      const minMultiLineLength = ctx.options.doubleQuotedMinMultiLineLength;
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      let str2 = "";
      let start2 = 0;
      for (let i = 0, ch = json[i]; ch; ch = json[++i]) {
        if (ch === " " && json[i + 1] === "\\" && json[i + 2] === "n") {
          str2 += json.slice(start2, i) + "\\ ";
          i += 1;
          start2 = i;
          ch = "\\";
        }
        if (ch === "\\")
          switch (json[i + 1]) {
            case "u":
              {
                str2 += json.slice(start2, i);
                const code = json.substr(i + 2, 4);
                switch (code) {
                  case "0000":
                    str2 += "\\0";
                    break;
                  case "0007":
                    str2 += "\\a";
                    break;
                  case "000b":
                    str2 += "\\v";
                    break;
                  case "001b":
                    str2 += "\\e";
                    break;
                  case "0085":
                    str2 += "\\N";
                    break;
                  case "00a0":
                    str2 += "\\_";
                    break;
                  case "2028":
                    str2 += "\\L";
                    break;
                  case "2029":
                    str2 += "\\P";
                    break;
                  default:
                    if (code.substr(0, 2) === "00")
                      str2 += "\\x" + code.substr(2);
                    else
                      str2 += json.substr(i, 6);
                }
                i += 5;
                start2 = i + 1;
              }
              break;
            case "n":
              if (implicitKey || json[i + 2] === '"' || json.length < minMultiLineLength) {
                i += 1;
              } else {
                str2 += json.slice(start2, i) + "\n\n";
                while (json[i + 2] === "\\" && json[i + 3] === "n" && json[i + 4] !== '"') {
                  str2 += "\n";
                  i += 2;
                }
                str2 += indent;
                if (json[i + 2] === " ")
                  str2 += "\\";
                i += 1;
                start2 = i + 1;
              }
              break;
            default:
              i += 1;
          }
      }
      str2 = start2 ? str2 + json.slice(start2) : json;
      return implicitKey ? str2 : foldFlowLines.foldFlowLines(str2, indent, foldFlowLines.FOLD_QUOTED, getFoldOptions(ctx, false));
    }
    function singleQuotedString(value, ctx) {
      if (ctx.options.singleQuote === false || ctx.implicitKey && value.includes("\n") || /[ \t]\n|\n[ \t]/.test(value))
        return doubleQuotedString(value, ctx);
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      const res = "'" + value.replace(/'/g, "''").replace(/\n+/g, `$&
${indent}`) + "'";
      return ctx.implicitKey ? res : foldFlowLines.foldFlowLines(res, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function quotedString(value, ctx) {
      const { singleQuote } = ctx.options;
      let qs;
      if (singleQuote === false)
        qs = doubleQuotedString;
      else {
        const hasDouble = value.includes('"');
        const hasSingle = value.includes("'");
        if (hasDouble && !hasSingle)
          qs = singleQuotedString;
        else if (hasSingle && !hasDouble)
          qs = doubleQuotedString;
        else
          qs = singleQuote ? singleQuotedString : doubleQuotedString;
      }
      return qs(value, ctx);
    }
    var blockEndNewlines;
    try {
      blockEndNewlines = new RegExp("(^|(?<!\n))\n+(?!\n|$)", "g");
    } catch {
      blockEndNewlines = /\n+(?!\n|$)/g;
    }
    function blockString({ comment, type, value }, ctx, onComment, onChompKeep) {
      const { blockQuote, commentString, lineWidth } = ctx.options;
      if (!blockQuote || /\n[\t ]+$/.test(value)) {
        return quotedString(value, ctx);
      }
      const indent = ctx.indent || (ctx.forceBlockIndent || containsDocumentMarker(value) ? "  " : "");
      const literal = blockQuote === "literal" ? true : blockQuote === "folded" || type === Scalar.Scalar.BLOCK_FOLDED ? false : type === Scalar.Scalar.BLOCK_LITERAL ? true : !lineLengthOverLimit(value, lineWidth, indent.length);
      if (!value)
        return literal ? "|\n" : ">\n";
      let chomp;
      let endStart;
      for (endStart = value.length; endStart > 0; --endStart) {
        const ch = value[endStart - 1];
        if (ch !== "\n" && ch !== "	" && ch !== " ")
          break;
      }
      let end = value.substring(endStart);
      const endNlPos = end.indexOf("\n");
      if (endNlPos === -1) {
        chomp = "-";
      } else if (value === end || endNlPos !== end.length - 1) {
        chomp = "+";
        if (onChompKeep)
          onChompKeep();
      } else {
        chomp = "";
      }
      if (end) {
        value = value.slice(0, -end.length);
        if (end[end.length - 1] === "\n")
          end = end.slice(0, -1);
        end = end.replace(blockEndNewlines, `$&${indent}`);
      }
      let startWithSpace = false;
      let startEnd;
      let startNlPos = -1;
      for (startEnd = 0; startEnd < value.length; ++startEnd) {
        const ch = value[startEnd];
        if (ch === " ")
          startWithSpace = true;
        else if (ch === "\n")
          startNlPos = startEnd;
        else
          break;
      }
      let start2 = value.substring(0, startNlPos < startEnd ? startNlPos + 1 : startEnd);
      if (start2) {
        value = value.substring(start2.length);
        start2 = start2.replace(/\n+/g, `$&${indent}`);
      }
      const indentSize = indent ? "2" : "1";
      let header = (startWithSpace ? indentSize : "") + chomp;
      if (comment) {
        header += " " + commentString(comment.replace(/ ?[\r\n]+/g, " "));
        if (onComment)
          onComment();
      }
      if (!literal) {
        const foldedValue = value.replace(/\n+/g, "\n$&").replace(/(?:^|\n)([\t ].*)(?:([\n\t ]*)\n(?![\n\t ]))?/g, "$1$2").replace(/\n+/g, `$&${indent}`);
        let literalFallback = false;
        const foldOptions = getFoldOptions(ctx, true);
        if (blockQuote !== "folded" && type !== Scalar.Scalar.BLOCK_FOLDED) {
          foldOptions.onOverflow = () => {
            literalFallback = true;
          };
        }
        const body = foldFlowLines.foldFlowLines(`${start2}${foldedValue}${end}`, indent, foldFlowLines.FOLD_BLOCK, foldOptions);
        if (!literalFallback)
          return `>${header}
${indent}${body}`;
      }
      value = value.replace(/\n+/g, `$&${indent}`);
      return `|${header}
${indent}${start2}${value}${end}`;
    }
    function plainString(item, ctx, onComment, onChompKeep) {
      const { type, value } = item;
      const { actualString, implicitKey, indent, indentStep, inFlow } = ctx;
      if (implicitKey && value.includes("\n") || inFlow && /[[\]{},]/.test(value)) {
        return quotedString(value, ctx);
      }
      if (/^[\n\t ,[\]{}#&*!|>'"%@`]|^[?-]$|^[?-][ \t]|[\n:][ \t]|[ \t]\n|[\n\t ]#|[\n\t :]$/.test(value)) {
        return implicitKey || inFlow || !value.includes("\n") ? quotedString(value, ctx) : blockString(item, ctx, onComment, onChompKeep);
      }
      if (!implicitKey && !inFlow && type !== Scalar.Scalar.PLAIN && value.includes("\n")) {
        return blockString(item, ctx, onComment, onChompKeep);
      }
      if (containsDocumentMarker(value)) {
        if (indent === "") {
          ctx.forceBlockIndent = true;
          return blockString(item, ctx, onComment, onChompKeep);
        } else if (implicitKey && indent === indentStep) {
          return quotedString(value, ctx);
        }
      }
      const str2 = value.replace(/\n+/g, `$&
${indent}`);
      if (actualString) {
        const test = (tag) => tag.default && tag.tag !== "tag:yaml.org,2002:str" && tag.test?.test(str2);
        const { compat, tags } = ctx.doc.schema;
        if (tags.some(test) || compat?.some(test))
          return quotedString(value, ctx);
      }
      return implicitKey ? str2 : foldFlowLines.foldFlowLines(str2, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function stringifyString(item, ctx, onComment, onChompKeep) {
      const { implicitKey, inFlow } = ctx;
      const ss = typeof item.value === "string" ? item : Object.assign({}, item, { value: String(item.value) });
      let { type } = item;
      if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
        if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u{D800}-\u{DFFF}]/u.test(ss.value))
          type = Scalar.Scalar.QUOTE_DOUBLE;
      }
      const _stringify = (_type) => {
        switch (_type) {
          case Scalar.Scalar.BLOCK_FOLDED:
          case Scalar.Scalar.BLOCK_LITERAL:
            return implicitKey || inFlow ? quotedString(ss.value, ctx) : blockString(ss, ctx, onComment, onChompKeep);
          case Scalar.Scalar.QUOTE_DOUBLE:
            return doubleQuotedString(ss.value, ctx);
          case Scalar.Scalar.QUOTE_SINGLE:
            return singleQuotedString(ss.value, ctx);
          case Scalar.Scalar.PLAIN:
            return plainString(ss, ctx, onComment, onChompKeep);
          default:
            return null;
        }
      };
      let res = _stringify(type);
      if (res === null) {
        const { defaultKeyType, defaultStringType } = ctx.options;
        const t = implicitKey && defaultKeyType || defaultStringType;
        res = _stringify(t);
        if (res === null)
          throw new Error(`Unsupported default string type ${t}`);
      }
      return res;
    }
    exports2.stringifyString = stringifyString;
  }
});

// node_modules/yaml/dist/stringify/stringify.js
var require_stringify = __commonJS({
  "node_modules/yaml/dist/stringify/stringify.js"(exports2) {
    "use strict";
    var anchors = require_anchors();
    var identity = require_identity();
    var stringifyComment = require_stringifyComment();
    var stringifyString = require_stringifyString();
    function createStringifyContext(doc, options) {
      const opt2 = Object.assign({
        blockQuote: true,
        commentString: stringifyComment.stringifyComment,
        defaultKeyType: null,
        defaultStringType: "PLAIN",
        directives: null,
        doubleQuotedAsJSON: false,
        doubleQuotedMinMultiLineLength: 40,
        falseStr: "false",
        flowCollectionPadding: true,
        indentSeq: true,
        lineWidth: 80,
        minContentWidth: 20,
        nullStr: "null",
        simpleKeys: false,
        singleQuote: null,
        trailingComma: false,
        trueStr: "true",
        verifyAliasOrder: true
      }, doc.schema.toStringOptions, options);
      let inFlow;
      switch (opt2.collectionStyle) {
        case "block":
          inFlow = false;
          break;
        case "flow":
          inFlow = true;
          break;
        default:
          inFlow = null;
      }
      return {
        anchors: /* @__PURE__ */ new Set(),
        doc,
        flowCollectionPadding: opt2.flowCollectionPadding ? " " : "",
        indent: "",
        indentStep: typeof opt2.indent === "number" ? " ".repeat(opt2.indent) : "  ",
        inFlow,
        options: opt2
      };
    }
    function getTagObject(tags, item) {
      if (item.tag) {
        const match = tags.filter((t) => t.tag === item.tag);
        if (match.length > 0)
          return match.find((t) => t.format === item.format) ?? match[0];
      }
      let tagObj = void 0;
      let obj2;
      if (identity.isScalar(item)) {
        obj2 = item.value;
        let match = tags.filter((t) => t.identify?.(obj2));
        if (match.length > 1) {
          const testMatch = match.filter((t) => t.test);
          if (testMatch.length > 0)
            match = testMatch;
        }
        tagObj = match.find((t) => t.format === item.format) ?? match.find((t) => !t.format);
      } else {
        obj2 = item;
        tagObj = tags.find((t) => t.nodeClass && obj2 instanceof t.nodeClass);
      }
      if (!tagObj) {
        const name = obj2?.constructor?.name ?? (obj2 === null ? "null" : typeof obj2);
        throw new Error(`Tag not resolved for ${name} value`);
      }
      return tagObj;
    }
    function stringifyProps(node, tagObj, { anchors: anchors$1, doc }) {
      if (!doc.directives)
        return "";
      const props = [];
      const anchor = (identity.isScalar(node) || identity.isCollection(node)) && node.anchor;
      if (anchor && anchors.anchorIsValid(anchor)) {
        anchors$1.add(anchor);
        props.push(`&${anchor}`);
      }
      const tag = node.tag ?? (tagObj.default ? null : tagObj.tag);
      if (tag)
        props.push(doc.directives.tagString(tag));
      return props.join(" ");
    }
    function stringify4(item, ctx, onComment, onChompKeep) {
      if (identity.isPair(item))
        return item.toString(ctx, onComment, onChompKeep);
      if (identity.isAlias(item)) {
        if (ctx.doc.directives)
          return item.toString(ctx);
        if (ctx.resolvedAliases?.has(item)) {
          throw new TypeError(`Cannot stringify circular structure without alias nodes`);
        } else {
          if (ctx.resolvedAliases)
            ctx.resolvedAliases.add(item);
          else
            ctx.resolvedAliases = /* @__PURE__ */ new Set([item]);
          item = item.resolve(ctx.doc);
        }
      }
      let tagObj = void 0;
      const node = identity.isNode(item) ? item : ctx.doc.createNode(item, { onTagObj: (o) => tagObj = o });
      tagObj ?? (tagObj = getTagObject(ctx.doc.schema.tags, node));
      const props = stringifyProps(node, tagObj, ctx);
      if (props.length > 0)
        ctx.indentAtStart = (ctx.indentAtStart ?? 0) + props.length + 1;
      const str2 = typeof tagObj.stringify === "function" ? tagObj.stringify(node, ctx, onComment, onChompKeep) : identity.isScalar(node) ? stringifyString.stringifyString(node, ctx, onComment, onChompKeep) : node.toString(ctx, onComment, onChompKeep);
      if (!props)
        return str2;
      return identity.isScalar(node) || str2[0] === "{" || str2[0] === "[" ? `${props} ${str2}` : `${props}
${ctx.indent}${str2}`;
    }
    exports2.createStringifyContext = createStringifyContext;
    exports2.stringify = stringify4;
  }
});

// node_modules/yaml/dist/stringify/stringifyPair.js
var require_stringifyPair = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyPair.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var stringify4 = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyPair({ key: key2, value }, ctx, onComment, onChompKeep) {
      const { allNullValues, doc, indent, indentStep, options: { commentString, indentSeq, simpleKeys } } = ctx;
      let keyComment = identity.isNode(key2) && key2.comment || null;
      if (simpleKeys) {
        if (keyComment) {
          throw new Error("With simple keys, key nodes cannot have comments");
        }
        if (identity.isCollection(key2) || !identity.isNode(key2) && typeof key2 === "object") {
          const msg = "With simple keys, collection cannot be used as a key value";
          throw new Error(msg);
        }
      }
      let explicitKey = !simpleKeys && (!key2 || keyComment && value == null && !ctx.inFlow || identity.isCollection(key2) || (identity.isScalar(key2) ? key2.type === Scalar.Scalar.BLOCK_FOLDED || key2.type === Scalar.Scalar.BLOCK_LITERAL : typeof key2 === "object"));
      ctx = Object.assign({}, ctx, {
        allNullValues: false,
        implicitKey: !explicitKey && (simpleKeys || !allNullValues),
        indent: indent + indentStep
      });
      let keyCommentDone = false;
      let chompKeep = false;
      let str2 = stringify4.stringify(key2, ctx, () => keyCommentDone = true, () => chompKeep = true);
      if (!explicitKey && !ctx.inFlow && str2.length > 1024) {
        if (simpleKeys)
          throw new Error("With simple keys, single line scalar must not span more than 1024 characters");
        explicitKey = true;
      }
      if (ctx.inFlow) {
        if (allNullValues || value == null) {
          if (keyCommentDone && onComment)
            onComment();
          return str2 === "" ? "?" : explicitKey ? `? ${str2}` : str2;
        }
      } else if (allNullValues && !simpleKeys || value == null && explicitKey) {
        str2 = `? ${str2}`;
        if (keyComment && !keyCommentDone) {
          str2 += stringifyComment.lineComment(str2, ctx.indent, commentString(keyComment));
        } else if (chompKeep && onChompKeep)
          onChompKeep();
        return str2;
      }
      if (keyCommentDone)
        keyComment = null;
      if (explicitKey) {
        if (keyComment)
          str2 += stringifyComment.lineComment(str2, ctx.indent, commentString(keyComment));
        str2 = `? ${str2}
${indent}:`;
      } else {
        str2 = `${str2}:`;
        if (keyComment)
          str2 += stringifyComment.lineComment(str2, ctx.indent, commentString(keyComment));
      }
      let vsb, vcb, valueComment;
      if (identity.isNode(value)) {
        vsb = !!value.spaceBefore;
        vcb = value.commentBefore;
        valueComment = value.comment;
      } else {
        vsb = false;
        vcb = null;
        valueComment = null;
        if (value && typeof value === "object")
          value = doc.createNode(value);
      }
      ctx.implicitKey = false;
      if (!explicitKey && !keyComment && identity.isScalar(value))
        ctx.indentAtStart = str2.length + 1;
      chompKeep = false;
      if (!indentSeq && indentStep.length >= 2 && !ctx.inFlow && !explicitKey && identity.isSeq(value) && !value.flow && !value.tag && !value.anchor) {
        ctx.indent = ctx.indent.substring(2);
      }
      let valueCommentDone = false;
      const valueStr = stringify4.stringify(value, ctx, () => valueCommentDone = true, () => chompKeep = true);
      let ws = " ";
      if (keyComment || vsb || vcb) {
        ws = vsb ? "\n" : "";
        if (vcb) {
          const cs = commentString(vcb);
          ws += `
${stringifyComment.indentComment(cs, ctx.indent)}`;
        }
        if (valueStr === "" && !ctx.inFlow) {
          if (ws === "\n" && valueComment)
            ws = "\n\n";
        } else {
          ws += `
${ctx.indent}`;
        }
      } else if (!explicitKey && identity.isCollection(value)) {
        const vs0 = valueStr[0];
        const nl0 = valueStr.indexOf("\n");
        const hasNewline = nl0 !== -1;
        const flow = ctx.inFlow ?? value.flow ?? value.items.length === 0;
        if (hasNewline || !flow) {
          let hasPropsLine = false;
          if (hasNewline && (vs0 === "&" || vs0 === "!")) {
            let sp0 = valueStr.indexOf(" ");
            if (vs0 === "&" && sp0 !== -1 && sp0 < nl0 && valueStr[sp0 + 1] === "!") {
              sp0 = valueStr.indexOf(" ", sp0 + 1);
            }
            if (sp0 === -1 || nl0 < sp0)
              hasPropsLine = true;
          }
          if (!hasPropsLine)
            ws = `
${ctx.indent}`;
        }
      } else if (valueStr === "" || valueStr[0] === "\n") {
        ws = "";
      }
      str2 += ws + valueStr;
      if (ctx.inFlow) {
        if (valueCommentDone && onComment)
          onComment();
      } else if (valueComment && !valueCommentDone) {
        str2 += stringifyComment.lineComment(str2, ctx.indent, commentString(valueComment));
      } else if (chompKeep && onChompKeep) {
        onChompKeep();
      }
      return str2;
    }
    exports2.stringifyPair = stringifyPair;
  }
});

// node_modules/yaml/dist/log.js
var require_log = __commonJS({
  "node_modules/yaml/dist/log.js"(exports2) {
    "use strict";
    var node_process = require("process");
    function debug(logLevel, ...messages) {
      if (logLevel === "debug")
        console.log(...messages);
    }
    function warn(logLevel, warning) {
      if (logLevel === "debug" || logLevel === "warn") {
        if (typeof node_process.emitWarning === "function")
          node_process.emitWarning(warning);
        else
          console.warn(warning);
      }
    }
    exports2.debug = debug;
    exports2.warn = warn;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/merge.js
var require_merge = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/merge.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var MERGE_KEY = "<<";
    var merge = {
      identify: (value) => value === MERGE_KEY || typeof value === "symbol" && value.description === MERGE_KEY,
      default: "key",
      tag: "tag:yaml.org,2002:merge",
      test: /^<<$/,
      resolve: () => Object.assign(new Scalar.Scalar(Symbol(MERGE_KEY)), {
        addToJSMap: addMergeToJSMap
      }),
      stringify: () => MERGE_KEY
    };
    var isMergeKey = (ctx, key2) => (merge.identify(key2) || identity.isScalar(key2) && (!key2.type || key2.type === Scalar.Scalar.PLAIN) && merge.identify(key2.value)) && ctx?.doc.schema.tags.some((tag) => tag.tag === merge.tag && tag.default);
    function addMergeToJSMap(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (identity.isSeq(source))
        for (const it of source.items)
          mergeValue(ctx, map, it);
      else if (Array.isArray(source))
        for (const it of source)
          mergeValue(ctx, map, it);
      else
        mergeValue(ctx, map, source);
    }
    function mergeValue(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (!identity.isMap(source))
        throw new Error("Merge sources must be maps or map aliases");
      const srcMap = source.toJSON(null, ctx, Map);
      for (const [key2, value2] of srcMap) {
        if (map instanceof Map) {
          if (!map.has(key2))
            map.set(key2, value2);
        } else if (map instanceof Set) {
          map.add(key2);
        } else if (!Object.prototype.hasOwnProperty.call(map, key2)) {
          Object.defineProperty(map, key2, {
            value: value2,
            writable: true,
            enumerable: true,
            configurable: true
          });
        }
      }
      return map;
    }
    function resolveAliasValue(ctx, value) {
      return ctx && identity.isAlias(value) ? value.resolve(ctx.doc, ctx) : value;
    }
    exports2.addMergeToJSMap = addMergeToJSMap;
    exports2.isMergeKey = isMergeKey;
    exports2.merge = merge;
  }
});

// node_modules/yaml/dist/nodes/addPairToJSMap.js
var require_addPairToJSMap = __commonJS({
  "node_modules/yaml/dist/nodes/addPairToJSMap.js"(exports2) {
    "use strict";
    var log = require_log();
    var merge = require_merge();
    var stringify4 = require_stringify();
    var identity = require_identity();
    var toJS = require_toJS();
    function addPairToJSMap(ctx, map, { key: key2, value }) {
      if (identity.isNode(key2) && key2.addToJSMap)
        key2.addToJSMap(ctx, map, value);
      else if (merge.isMergeKey(ctx, key2))
        merge.addMergeToJSMap(ctx, map, value);
      else {
        const jsKey = toJS.toJS(key2, "", ctx);
        if (map instanceof Map) {
          map.set(jsKey, toJS.toJS(value, jsKey, ctx));
        } else if (map instanceof Set) {
          map.add(jsKey);
        } else {
          const stringKey = stringifyKey(key2, jsKey, ctx);
          const jsValue = toJS.toJS(value, stringKey, ctx);
          if (stringKey in map)
            Object.defineProperty(map, stringKey, {
              value: jsValue,
              writable: true,
              enumerable: true,
              configurable: true
            });
          else
            map[stringKey] = jsValue;
        }
      }
      return map;
    }
    function stringifyKey(key2, jsKey, ctx) {
      if (jsKey === null)
        return "";
      if (typeof jsKey !== "object")
        return String(jsKey);
      if (identity.isNode(key2) && ctx?.doc) {
        const strCtx = stringify4.createStringifyContext(ctx.doc, {});
        strCtx.anchors = /* @__PURE__ */ new Set();
        for (const node of ctx.anchors.keys())
          strCtx.anchors.add(node.anchor);
        strCtx.inFlow = true;
        strCtx.inStringifyKey = true;
        const strKey = key2.toString(strCtx);
        if (!ctx.mapKeyWarned) {
          let jsonStr = JSON.stringify(strKey);
          if (jsonStr.length > 40)
            jsonStr = jsonStr.substring(0, 36) + '..."';
          log.warn(ctx.doc.options.logLevel, `Keys with collection values will be stringified due to JS Object restrictions: ${jsonStr}. Set mapAsMap: true to use object keys.`);
          ctx.mapKeyWarned = true;
        }
        return strKey;
      }
      return JSON.stringify(jsKey);
    }
    exports2.addPairToJSMap = addPairToJSMap;
  }
});

// node_modules/yaml/dist/nodes/Pair.js
var require_Pair = __commonJS({
  "node_modules/yaml/dist/nodes/Pair.js"(exports2) {
    "use strict";
    var createNode = require_createNode();
    var stringifyPair = require_stringifyPair();
    var addPairToJSMap = require_addPairToJSMap();
    var identity = require_identity();
    function createPair(key2, value, ctx) {
      const k = createNode.createNode(key2, void 0, ctx);
      const v = createNode.createNode(value, void 0, ctx);
      return new Pair(k, v);
    }
    var Pair = class _Pair {
      constructor(key2, value = null) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.PAIR });
        this.key = key2;
        this.value = value;
      }
      clone(schema) {
        let { key: key2, value } = this;
        if (identity.isNode(key2))
          key2 = key2.clone(schema);
        if (identity.isNode(value))
          value = value.clone(schema);
        return new _Pair(key2, value);
      }
      toJSON(_, ctx) {
        const pair = ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        return addPairToJSMap.addPairToJSMap(ctx, pair, this);
      }
      toString(ctx, onComment, onChompKeep) {
        return ctx?.doc ? stringifyPair.stringifyPair(this, ctx, onComment, onChompKeep) : JSON.stringify(this);
      }
    };
    exports2.Pair = Pair;
    exports2.createPair = createPair;
  }
});

// node_modules/yaml/dist/stringify/stringifyCollection.js
var require_stringifyCollection = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyCollection.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var stringify4 = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyCollection(collection, ctx, options) {
      const flow = ctx.inFlow ?? collection.flow;
      const stringify5 = flow ? stringifyFlowCollection : stringifyBlockCollection;
      return stringify5(collection, ctx, options);
    }
    function stringifyBlockCollection({ comment, items }, ctx, { blockItemPrefix, flowChars, itemIndent, onChompKeep, onComment }) {
      const { indent, options: { commentString } } = ctx;
      const itemCtx = Object.assign({}, ctx, { indent: itemIndent, type: null });
      let chompKeep = false;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment2 = null;
        if (identity.isNode(item)) {
          if (!chompKeep && item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, chompKeep);
          if (item.comment)
            comment2 = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (!chompKeep && ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, chompKeep);
          }
        }
        chompKeep = false;
        let str3 = stringify4.stringify(item, itemCtx, () => comment2 = null, () => chompKeep = true);
        if (comment2)
          str3 += stringifyComment.lineComment(str3, itemIndent, commentString(comment2));
        if (chompKeep && comment2)
          chompKeep = false;
        lines.push(blockItemPrefix + str3);
      }
      let str2;
      if (lines.length === 0) {
        str2 = flowChars.start + flowChars.end;
      } else {
        str2 = lines[0];
        for (let i = 1; i < lines.length; ++i) {
          const line = lines[i];
          str2 += line ? `
${indent}${line}` : "\n";
        }
      }
      if (comment) {
        str2 += "\n" + stringifyComment.indentComment(commentString(comment), indent);
        if (onComment)
          onComment();
      } else if (chompKeep && onChompKeep)
        onChompKeep();
      return str2;
    }
    function stringifyFlowCollection({ items }, ctx, { flowChars, itemIndent }) {
      const { indent, indentStep, flowCollectionPadding: fcPadding, options: { commentString } } = ctx;
      itemIndent += indentStep;
      const itemCtx = Object.assign({}, ctx, {
        indent: itemIndent,
        inFlow: true,
        type: null
      });
      let reqNewline = false;
      let linesAtValue = 0;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment = null;
        if (identity.isNode(item)) {
          if (item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, false);
          if (item.comment)
            comment = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, false);
            if (ik.comment)
              reqNewline = true;
          }
          const iv = identity.isNode(item.value) ? item.value : null;
          if (iv) {
            if (iv.comment)
              comment = iv.comment;
            if (iv.commentBefore)
              reqNewline = true;
          } else if (item.value == null && ik?.comment) {
            comment = ik.comment;
          }
        }
        if (comment)
          reqNewline = true;
        let str2 = stringify4.stringify(item, itemCtx, () => comment = null);
        reqNewline || (reqNewline = lines.length > linesAtValue || str2.includes("\n"));
        if (i < items.length - 1) {
          str2 += ",";
        } else if (ctx.options.trailingComma) {
          if (ctx.options.lineWidth > 0) {
            reqNewline || (reqNewline = lines.reduce((sum, line) => sum + line.length + 2, 2) + (str2.length + 2) > ctx.options.lineWidth);
          }
          if (reqNewline) {
            str2 += ",";
          }
        }
        if (comment)
          str2 += stringifyComment.lineComment(str2, itemIndent, commentString(comment));
        lines.push(str2);
        linesAtValue = lines.length;
      }
      const { start: start2, end } = flowChars;
      if (lines.length === 0) {
        return start2 + end;
      } else {
        if (!reqNewline) {
          const len = lines.reduce((sum, line) => sum + line.length + 2, 2);
          reqNewline = ctx.options.lineWidth > 0 && len > ctx.options.lineWidth;
        }
        if (reqNewline) {
          let str2 = start2;
          for (const line of lines)
            str2 += line ? `
${indentStep}${indent}${line}` : "\n";
          return `${str2}
${indent}${end}`;
        } else {
          return `${start2}${fcPadding}${lines.join(" ")}${fcPadding}${end}`;
        }
      }
    }
    function addCommentBefore({ indent, options: { commentString } }, lines, comment, chompKeep) {
      if (comment && chompKeep)
        comment = comment.replace(/^\n+/, "");
      if (comment) {
        const ic = stringifyComment.indentComment(commentString(comment), indent);
        lines.push(ic.trimStart());
      }
    }
    exports2.stringifyCollection = stringifyCollection;
  }
});

// node_modules/yaml/dist/nodes/YAMLMap.js
var require_YAMLMap = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLMap.js"(exports2) {
    "use strict";
    var stringifyCollection = require_stringifyCollection();
    var addPairToJSMap = require_addPairToJSMap();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    function findPair(items, key2) {
      const k = identity.isScalar(key2) ? key2.value : key2;
      for (const it of items) {
        if (identity.isPair(it)) {
          if (it.key === key2 || it.key === k)
            return it;
          if (identity.isScalar(it.key) && it.key.value === k)
            return it;
        }
      }
      return void 0;
    }
    var YAMLMap = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:map";
      }
      constructor(schema) {
        super(identity.MAP, schema);
        this.items = [];
      }
      /**
       * A generic collection parsing method that can be extended
       * to other node classes that inherit from YAMLMap
       */
      static from(schema, obj2, ctx) {
        const { keepUndefined, replacer } = ctx;
        const map = new this(schema);
        const add = (key2, value) => {
          if (typeof replacer === "function")
            value = replacer.call(obj2, key2, value);
          else if (Array.isArray(replacer) && !replacer.includes(key2))
            return;
          if (value !== void 0 || keepUndefined)
            map.items.push(Pair.createPair(key2, value, ctx));
        };
        if (obj2 instanceof Map) {
          for (const [key2, value] of obj2)
            add(key2, value);
        } else if (obj2 && typeof obj2 === "object") {
          for (const key2 of Object.keys(obj2))
            add(key2, obj2[key2]);
        }
        if (typeof schema.sortMapEntries === "function") {
          map.items.sort(schema.sortMapEntries);
        }
        return map;
      }
      /**
       * Adds a value to the collection.
       *
       * @param overwrite - If not set `true`, using a key that is already in the
       *   collection will throw. Otherwise, overwrites the previous value.
       */
      add(pair, overwrite) {
        let _pair;
        if (identity.isPair(pair))
          _pair = pair;
        else if (!pair || typeof pair !== "object" || !("key" in pair)) {
          _pair = new Pair.Pair(pair, pair?.value);
        } else
          _pair = new Pair.Pair(pair.key, pair.value);
        const prev = findPair(this.items, _pair.key);
        const sortEntries = this.schema?.sortMapEntries;
        if (prev) {
          if (!overwrite)
            throw new Error(`Key ${_pair.key} already set`);
          if (identity.isScalar(prev.value) && Scalar.isScalarValue(_pair.value))
            prev.value.value = _pair.value;
          else
            prev.value = _pair.value;
        } else if (sortEntries) {
          const i = this.items.findIndex((item) => sortEntries(_pair, item) < 0);
          if (i === -1)
            this.items.push(_pair);
          else
            this.items.splice(i, 0, _pair);
        } else {
          this.items.push(_pair);
        }
      }
      delete(key2) {
        const it = findPair(this.items, key2);
        if (!it)
          return false;
        const del = this.items.splice(this.items.indexOf(it), 1);
        return del.length > 0;
      }
      get(key2, keepScalar) {
        const it = findPair(this.items, key2);
        const node = it?.value;
        return (!keepScalar && identity.isScalar(node) ? node.value : node) ?? void 0;
      }
      has(key2) {
        return !!findPair(this.items, key2);
      }
      set(key2, value) {
        this.add(new Pair.Pair(key2, value), true);
      }
      /**
       * @param ctx - Conversion context, originally set in Document#toJS()
       * @param {Class} Type - If set, forces the returned collection type
       * @returns Instance of Type, Map, or Object
       */
      toJSON(_, ctx, Type) {
        const map = Type ? new Type() : ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const item of this.items)
          addPairToJSMap.addPairToJSMap(ctx, map, item);
        return map;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        for (const item of this.items) {
          if (!identity.isPair(item))
            throw new Error(`Map items must all be pairs; found ${JSON.stringify(item)} instead`);
        }
        if (!ctx.allNullValues && this.hasAllNullValues(false))
          ctx = Object.assign({}, ctx, { allNullValues: true });
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "",
          flowChars: { start: "{", end: "}" },
          itemIndent: ctx.indent || "",
          onChompKeep,
          onComment
        });
      }
    };
    exports2.YAMLMap = YAMLMap;
    exports2.findPair = findPair;
  }
});

// node_modules/yaml/dist/schema/common/map.js
var require_map = __commonJS({
  "node_modules/yaml/dist/schema/common/map.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var YAMLMap = require_YAMLMap();
    var map = {
      collection: "map",
      default: true,
      nodeClass: YAMLMap.YAMLMap,
      tag: "tag:yaml.org,2002:map",
      resolve(map2, onError) {
        if (!identity.isMap(map2))
          onError("Expected a mapping for this tag");
        return map2;
      },
      createNode: (schema, obj2, ctx) => YAMLMap.YAMLMap.from(schema, obj2, ctx)
    };
    exports2.map = map;
  }
});

// node_modules/yaml/dist/nodes/YAMLSeq.js
var require_YAMLSeq = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLSeq.js"(exports2) {
    "use strict";
    var createNode = require_createNode();
    var stringifyCollection = require_stringifyCollection();
    var Collection = require_Collection();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var toJS = require_toJS();
    var YAMLSeq = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:seq";
      }
      constructor(schema) {
        super(identity.SEQ, schema);
        this.items = [];
      }
      add(value) {
        this.items.push(value);
      }
      /**
       * Removes a value from the collection.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       *
       * @returns `true` if the item was found and removed.
       */
      delete(key2) {
        const idx = asItemIndex(key2);
        if (typeof idx !== "number")
          return false;
        const del = this.items.splice(idx, 1);
        return del.length > 0;
      }
      get(key2, keepScalar) {
        const idx = asItemIndex(key2);
        if (typeof idx !== "number")
          return void 0;
        const it = this.items[idx];
        return !keepScalar && identity.isScalar(it) ? it.value : it;
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       */
      has(key2) {
        const idx = asItemIndex(key2);
        return typeof idx === "number" && idx < this.items.length;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       *
       * If `key` does not contain a representation of an integer, this will throw.
       * It may be wrapped in a `Scalar`.
       */
      set(key2, value) {
        const idx = asItemIndex(key2);
        if (typeof idx !== "number")
          throw new Error(`Expected a valid index, not ${key2}.`);
        const prev = this.items[idx];
        if (identity.isScalar(prev) && Scalar.isScalarValue(value))
          prev.value = value;
        else
          this.items[idx] = value;
      }
      toJSON(_, ctx) {
        const seq = [];
        if (ctx?.onCreate)
          ctx.onCreate(seq);
        let i = 0;
        for (const item of this.items)
          seq.push(toJS.toJS(item, String(i++), ctx));
        return seq;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "- ",
          flowChars: { start: "[", end: "]" },
          itemIndent: (ctx.indent || "") + "  ",
          onChompKeep,
          onComment
        });
      }
      static from(schema, obj2, ctx) {
        const { replacer } = ctx;
        const seq = new this(schema);
        if (obj2 && Symbol.iterator in Object(obj2)) {
          let i = 0;
          for (let it of obj2) {
            if (typeof replacer === "function") {
              const key2 = obj2 instanceof Set ? it : String(i++);
              it = replacer.call(obj2, key2, it);
            }
            seq.items.push(createNode.createNode(it, void 0, ctx));
          }
        }
        return seq;
      }
    };
    function asItemIndex(key2) {
      let idx = identity.isScalar(key2) ? key2.value : key2;
      if (idx && typeof idx === "string")
        idx = Number(idx);
      return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? idx : null;
    }
    exports2.YAMLSeq = YAMLSeq;
  }
});

// node_modules/yaml/dist/schema/common/seq.js
var require_seq = __commonJS({
  "node_modules/yaml/dist/schema/common/seq.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var YAMLSeq = require_YAMLSeq();
    var seq = {
      collection: "seq",
      default: true,
      nodeClass: YAMLSeq.YAMLSeq,
      tag: "tag:yaml.org,2002:seq",
      resolve(seq2, onError) {
        if (!identity.isSeq(seq2))
          onError("Expected a sequence for this tag");
        return seq2;
      },
      createNode: (schema, obj2, ctx) => YAMLSeq.YAMLSeq.from(schema, obj2, ctx)
    };
    exports2.seq = seq;
  }
});

// node_modules/yaml/dist/schema/common/string.js
var require_string = __commonJS({
  "node_modules/yaml/dist/schema/common/string.js"(exports2) {
    "use strict";
    var stringifyString = require_stringifyString();
    var string = {
      identify: (value) => typeof value === "string",
      default: true,
      tag: "tag:yaml.org,2002:str",
      resolve: (str2) => str2,
      stringify(item, ctx, onComment, onChompKeep) {
        ctx = Object.assign({ actualString: true }, ctx);
        return stringifyString.stringifyString(item, ctx, onComment, onChompKeep);
      }
    };
    exports2.string = string;
  }
});

// node_modules/yaml/dist/schema/common/null.js
var require_null = __commonJS({
  "node_modules/yaml/dist/schema/common/null.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var nullTag = {
      identify: (value) => value == null,
      createNode: () => new Scalar.Scalar(null),
      default: true,
      tag: "tag:yaml.org,2002:null",
      test: /^(?:~|[Nn]ull|NULL)?$/,
      resolve: () => new Scalar.Scalar(null),
      stringify: ({ source }, ctx) => typeof source === "string" && nullTag.test.test(source) ? source : ctx.options.nullStr
    };
    exports2.nullTag = nullTag;
  }
});

// node_modules/yaml/dist/schema/core/bool.js
var require_bool = __commonJS({
  "node_modules/yaml/dist/schema/core/bool.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var boolTag = {
      identify: (value) => typeof value === "boolean",
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:[Tt]rue|TRUE|[Ff]alse|FALSE)$/,
      resolve: (str2) => new Scalar.Scalar(str2[0] === "t" || str2[0] === "T"),
      stringify({ source, value }, ctx) {
        if (source && boolTag.test.test(source)) {
          const sv = source[0] === "t" || source[0] === "T";
          if (value === sv)
            return source;
        }
        return value ? ctx.options.trueStr : ctx.options.falseStr;
      }
    };
    exports2.boolTag = boolTag;
  }
});

// node_modules/yaml/dist/stringify/stringifyNumber.js
var require_stringifyNumber = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyNumber.js"(exports2) {
    "use strict";
    function stringifyNumber({ format, minFractionDigits, tag, value }) {
      if (typeof value === "bigint")
        return String(value);
      const num = typeof value === "number" ? value : Number(value);
      if (!isFinite(num))
        return isNaN(num) ? ".nan" : num < 0 ? "-.inf" : ".inf";
      let n = Object.is(value, -0) ? "-0" : JSON.stringify(value);
      if (!format && minFractionDigits && (!tag || tag === "tag:yaml.org,2002:float") && /^-?\d/.test(n) && !n.includes("e")) {
        let i = n.indexOf(".");
        if (i < 0) {
          i = n.length;
          n += ".";
        }
        let d = minFractionDigits - (n.length - i - 1);
        while (d-- > 0)
          n += "0";
      }
      return n;
    }
    exports2.stringifyNumber = stringifyNumber;
  }
});

// node_modules/yaml/dist/schema/core/float.js
var require_float = __commonJS({
  "node_modules/yaml/dist/schema/core/float.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str2) => str2.slice(-3).toLowerCase() === "nan" ? NaN : str2[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+$/,
      resolve: (str2) => parseFloat(str2),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*)$/,
      resolve(str2) {
        const node = new Scalar.Scalar(parseFloat(str2));
        const dot = str2.indexOf(".");
        if (dot !== -1 && str2[str2.length - 1] === "0")
          node.minFractionDigits = str2.length - dot - 1;
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports2.float = float;
    exports2.floatExp = floatExp;
    exports2.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/core/int.js
var require_int = __commonJS({
  "node_modules/yaml/dist/schema/core/int.js"(exports2) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    var intResolve = (str2, offset, radix, { intAsBigInt }) => intAsBigInt ? BigInt(str2) : parseInt(str2.substring(offset), radix);
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value) && value >= 0)
        return prefix + value.toString(radix);
      return stringifyNumber.stringifyNumber(node);
    }
    var intOct = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^0o[0-7]+$/,
      resolve: (str2, _onError, opt2) => intResolve(str2, 2, 8, opt2),
      stringify: (node) => intStringify(node, 8, "0o")
    };
    var int2 = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9]+$/,
      resolve: (str2, _onError, opt2) => intResolve(str2, 0, 10, opt2),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^0x[0-9a-fA-F]+$/,
      resolve: (str2, _onError, opt2) => intResolve(str2, 2, 16, opt2),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports2.int = int2;
    exports2.intHex = intHex;
    exports2.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/core/schema.js
var require_schema = __commonJS({
  "node_modules/yaml/dist/schema/core/schema.js"(exports2) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool2 = require_bool();
    var float = require_float();
    var int2 = require_int();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool2.boolTag,
      int2.intOct,
      int2.int,
      int2.intHex,
      float.floatNaN,
      float.floatExp,
      float.float
    ];
    exports2.schema = schema;
  }
});

// node_modules/yaml/dist/schema/json/schema.js
var require_schema2 = __commonJS({
  "node_modules/yaml/dist/schema/json/schema.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var map = require_map();
    var seq = require_seq();
    function intIdentify(value) {
      return typeof value === "bigint" || Number.isInteger(value);
    }
    var stringifyJSON = ({ value }) => JSON.stringify(value);
    var jsonScalars = [
      {
        identify: (value) => typeof value === "string",
        default: true,
        tag: "tag:yaml.org,2002:str",
        resolve: (str2) => str2,
        stringify: stringifyJSON
      },
      {
        identify: (value) => value == null,
        createNode: () => new Scalar.Scalar(null),
        default: true,
        tag: "tag:yaml.org,2002:null",
        test: /^null$/,
        resolve: () => null,
        stringify: stringifyJSON
      },
      {
        identify: (value) => typeof value === "boolean",
        default: true,
        tag: "tag:yaml.org,2002:bool",
        test: /^true$|^false$/,
        resolve: (str2) => str2 === "true",
        stringify: stringifyJSON
      },
      {
        identify: intIdentify,
        default: true,
        tag: "tag:yaml.org,2002:int",
        test: /^-?(?:0|[1-9][0-9]*)$/,
        resolve: (str2, _onError, { intAsBigInt }) => intAsBigInt ? BigInt(str2) : parseInt(str2, 10),
        stringify: ({ value }) => intIdentify(value) ? value.toString() : JSON.stringify(value)
      },
      {
        identify: (value) => typeof value === "number",
        default: true,
        tag: "tag:yaml.org,2002:float",
        test: /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?$/,
        resolve: (str2) => parseFloat(str2),
        stringify: stringifyJSON
      }
    ];
    var jsonError = {
      default: true,
      tag: "",
      test: /^/,
      resolve(str2, onError) {
        onError(`Unresolved plain scalar ${JSON.stringify(str2)}`);
        return str2;
      }
    };
    var schema = [map.map, seq.seq].concat(jsonScalars, jsonError);
    exports2.schema = schema;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/binary.js
var require_binary = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/binary.js"(exports2) {
    "use strict";
    var node_buffer = require("buffer");
    var Scalar = require_Scalar();
    var stringifyString = require_stringifyString();
    var binary = {
      identify: (value) => value instanceof Uint8Array,
      // Buffer inherits from Uint8Array
      default: false,
      tag: "tag:yaml.org,2002:binary",
      /**
       * Returns a Buffer in node and an Uint8Array in browsers
       *
       * To use the resulting buffer as an image, you'll want to do something like:
       *
       *   const blob = new Blob([buffer], { type: 'image/jpeg' })
       *   document.querySelector('#photo').src = URL.createObjectURL(blob)
       */
      resolve(src, onError) {
        if (typeof node_buffer.Buffer === "function") {
          return node_buffer.Buffer.from(src, "base64");
        } else if (typeof atob === "function") {
          const str2 = atob(src.replace(/[\n\r]/g, ""));
          const buffer = new Uint8Array(str2.length);
          for (let i = 0; i < str2.length; ++i)
            buffer[i] = str2.charCodeAt(i);
          return buffer;
        } else {
          onError("This environment does not support reading binary tags; either Buffer or atob is required");
          return src;
        }
      },
      stringify({ comment, type, value }, ctx, onComment, onChompKeep) {
        if (!value)
          return "";
        const buf = value;
        let str2;
        if (typeof node_buffer.Buffer === "function") {
          str2 = buf instanceof node_buffer.Buffer ? buf.toString("base64") : node_buffer.Buffer.from(buf.buffer).toString("base64");
        } else if (typeof btoa === "function") {
          let s = "";
          for (let i = 0; i < buf.length; ++i)
            s += String.fromCharCode(buf[i]);
          str2 = btoa(s);
        } else {
          throw new Error("This environment does not support writing binary tags; either Buffer or btoa is required");
        }
        type ?? (type = Scalar.Scalar.BLOCK_LITERAL);
        if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
          const lineWidth = Math.max(ctx.options.lineWidth - ctx.indent.length, ctx.options.minContentWidth);
          const n = Math.ceil(str2.length / lineWidth);
          const lines = new Array(n);
          for (let i = 0, o = 0; i < n; ++i, o += lineWidth) {
            lines[i] = str2.substr(o, lineWidth);
          }
          str2 = lines.join(type === Scalar.Scalar.BLOCK_LITERAL ? "\n" : " ");
        }
        return stringifyString.stringifyString({ comment, type, value: str2 }, ctx, onComment, onChompKeep);
      }
    };
    exports2.binary = binary;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/pairs.js
var require_pairs = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/pairs.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLSeq = require_YAMLSeq();
    function resolvePairs(seq, onError) {
      if (identity.isSeq(seq)) {
        for (let i = 0; i < seq.items.length; ++i) {
          let item = seq.items[i];
          if (identity.isPair(item))
            continue;
          else if (identity.isMap(item)) {
            if (item.items.length > 1)
              onError("Each pair must have its own sequence indicator");
            const pair = item.items[0] || new Pair.Pair(new Scalar.Scalar(null));
            if (item.commentBefore)
              pair.key.commentBefore = pair.key.commentBefore ? `${item.commentBefore}
${pair.key.commentBefore}` : item.commentBefore;
            if (item.comment) {
              const cn = pair.value ?? pair.key;
              cn.comment = cn.comment ? `${item.comment}
${cn.comment}` : item.comment;
            }
            item = pair;
          }
          seq.items[i] = identity.isPair(item) ? item : new Pair.Pair(item);
        }
      } else
        onError("Expected a sequence for this tag");
      return seq;
    }
    function createPairs(schema, iterable, ctx) {
      const { replacer } = ctx;
      const pairs2 = new YAMLSeq.YAMLSeq(schema);
      pairs2.tag = "tag:yaml.org,2002:pairs";
      let i = 0;
      if (iterable && Symbol.iterator in Object(iterable))
        for (let it of iterable) {
          if (typeof replacer === "function")
            it = replacer.call(iterable, String(i++), it);
          let key2, value;
          if (Array.isArray(it)) {
            if (it.length === 2) {
              key2 = it[0];
              value = it[1];
            } else
              throw new TypeError(`Expected [key, value] tuple: ${it}`);
          } else if (it && it instanceof Object) {
            const keys = Object.keys(it);
            if (keys.length === 1) {
              key2 = keys[0];
              value = it[key2];
            } else {
              throw new TypeError(`Expected tuple with one key, not ${keys.length} keys`);
            }
          } else {
            key2 = it;
          }
          pairs2.items.push(Pair.createPair(key2, value, ctx));
        }
      return pairs2;
    }
    var pairs = {
      collection: "seq",
      default: false,
      tag: "tag:yaml.org,2002:pairs",
      resolve: resolvePairs,
      createNode: createPairs
    };
    exports2.createPairs = createPairs;
    exports2.pairs = pairs;
    exports2.resolvePairs = resolvePairs;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/omap.js
var require_omap = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/omap.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var toJS = require_toJS();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var pairs = require_pairs();
    var YAMLOMap = class _YAMLOMap extends YAMLSeq.YAMLSeq {
      constructor() {
        super();
        this.add = YAMLMap.YAMLMap.prototype.add.bind(this);
        this.delete = YAMLMap.YAMLMap.prototype.delete.bind(this);
        this.get = YAMLMap.YAMLMap.prototype.get.bind(this);
        this.has = YAMLMap.YAMLMap.prototype.has.bind(this);
        this.set = YAMLMap.YAMLMap.prototype.set.bind(this);
        this.tag = _YAMLOMap.tag;
      }
      /**
       * If `ctx` is given, the return type is actually `Map<unknown, unknown>`,
       * but TypeScript won't allow widening the signature of a child method.
       */
      toJSON(_, ctx) {
        if (!ctx)
          return super.toJSON(_);
        const map = /* @__PURE__ */ new Map();
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const pair of this.items) {
          let key2, value;
          if (identity.isPair(pair)) {
            key2 = toJS.toJS(pair.key, "", ctx);
            value = toJS.toJS(pair.value, key2, ctx);
          } else {
            key2 = toJS.toJS(pair, "", ctx);
          }
          if (map.has(key2))
            throw new Error("Ordered maps must not include duplicate keys");
          map.set(key2, value);
        }
        return map;
      }
      static from(schema, iterable, ctx) {
        const pairs$1 = pairs.createPairs(schema, iterable, ctx);
        const omap2 = new this();
        omap2.items = pairs$1.items;
        return omap2;
      }
    };
    YAMLOMap.tag = "tag:yaml.org,2002:omap";
    var omap = {
      collection: "seq",
      identify: (value) => value instanceof Map,
      nodeClass: YAMLOMap,
      default: false,
      tag: "tag:yaml.org,2002:omap",
      resolve(seq, onError) {
        const pairs$1 = pairs.resolvePairs(seq, onError);
        const seenKeys = [];
        for (const { key: key2 } of pairs$1.items) {
          if (identity.isScalar(key2)) {
            if (seenKeys.includes(key2.value)) {
              onError(`Ordered maps must not include duplicate keys: ${key2.value}`);
            } else {
              seenKeys.push(key2.value);
            }
          }
        }
        return Object.assign(new YAMLOMap(), pairs$1);
      },
      createNode: (schema, iterable, ctx) => YAMLOMap.from(schema, iterable, ctx)
    };
    exports2.YAMLOMap = YAMLOMap;
    exports2.omap = omap;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/bool.js
var require_bool2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/bool.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    function boolStringify({ value, source }, ctx) {
      const boolObj = value ? trueTag : falseTag;
      if (source && boolObj.test.test(source))
        return source;
      return value ? ctx.options.trueStr : ctx.options.falseStr;
    }
    var trueTag = {
      identify: (value) => value === true,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:Y|y|[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$/,
      resolve: () => new Scalar.Scalar(true),
      stringify: boolStringify
    };
    var falseTag = {
      identify: (value) => value === false,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:N|n|[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$/,
      resolve: () => new Scalar.Scalar(false),
      stringify: boolStringify
    };
    exports2.falseTag = falseTag;
    exports2.trueTag = trueTag;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/float.js
var require_float2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/float.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str2) => str2.slice(-3).toLowerCase() === "nan" ? NaN : str2[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?[eE][-+]?[0-9]+$/,
      resolve: (str2) => parseFloat(str2.replace(/_/g, "")),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$/,
      resolve(str2) {
        const node = new Scalar.Scalar(parseFloat(str2.replace(/_/g, "")));
        const dot = str2.indexOf(".");
        if (dot !== -1) {
          const f = str2.substring(dot + 1).replace(/_/g, "");
          if (f[f.length - 1] === "0")
            node.minFractionDigits = f.length;
        }
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports2.float = float;
    exports2.floatExp = floatExp;
    exports2.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/int.js
var require_int2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/int.js"(exports2) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    function intResolve(str2, offset, radix, { intAsBigInt }) {
      const sign = str2[0];
      if (sign === "-" || sign === "+")
        offset += 1;
      str2 = str2.substring(offset).replace(/_/g, "");
      if (intAsBigInt) {
        switch (radix) {
          case 2:
            str2 = `0b${str2}`;
            break;
          case 8:
            str2 = `0o${str2}`;
            break;
          case 16:
            str2 = `0x${str2}`;
            break;
        }
        const n2 = BigInt(str2);
        return sign === "-" ? BigInt(-1) * n2 : n2;
      }
      const n = parseInt(str2, radix);
      return sign === "-" ? -1 * n : n;
    }
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value)) {
        const str2 = value.toString(radix);
        return value < 0 ? "-" + prefix + str2.substr(1) : prefix + str2;
      }
      return stringifyNumber.stringifyNumber(node);
    }
    var intBin = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "BIN",
      test: /^[-+]?0b[0-1_]+$/,
      resolve: (str2, _onError, opt2) => intResolve(str2, 2, 2, opt2),
      stringify: (node) => intStringify(node, 2, "0b")
    };
    var intOct = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^[-+]?0[0-7_]+$/,
      resolve: (str2, _onError, opt2) => intResolve(str2, 1, 8, opt2),
      stringify: (node) => intStringify(node, 8, "0")
    };
    var int2 = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9][0-9_]*$/,
      resolve: (str2, _onError, opt2) => intResolve(str2, 0, 10, opt2),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^[-+]?0x[0-9a-fA-F_]+$/,
      resolve: (str2, _onError, opt2) => intResolve(str2, 2, 16, opt2),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports2.int = int2;
    exports2.intBin = intBin;
    exports2.intHex = intHex;
    exports2.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/set.js
var require_set = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/set.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSet = class _YAMLSet extends YAMLMap.YAMLMap {
      constructor(schema) {
        super(schema);
        this.tag = _YAMLSet.tag;
      }
      add(key2) {
        let pair;
        if (identity.isPair(key2))
          pair = key2;
        else if (key2 && typeof key2 === "object" && "key" in key2 && "value" in key2 && key2.value === null)
          pair = new Pair.Pair(key2.key, null);
        else
          pair = new Pair.Pair(key2, null);
        const prev = YAMLMap.findPair(this.items, pair.key);
        if (!prev)
          this.items.push(pair);
      }
      /**
       * If `keepPair` is `true`, returns the Pair matching `key`.
       * Otherwise, returns the value of that Pair's key.
       */
      get(key2, keepPair) {
        const pair = YAMLMap.findPair(this.items, key2);
        return !keepPair && identity.isPair(pair) ? identity.isScalar(pair.key) ? pair.key.value : pair.key : pair;
      }
      set(key2, value) {
        if (typeof value !== "boolean")
          throw new Error(`Expected boolean value for set(key, value) in a YAML set, not ${typeof value}`);
        const prev = YAMLMap.findPair(this.items, key2);
        if (prev && !value) {
          this.items.splice(this.items.indexOf(prev), 1);
        } else if (!prev && value) {
          this.items.push(new Pair.Pair(key2));
        }
      }
      toJSON(_, ctx) {
        return super.toJSON(_, ctx, Set);
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        if (this.hasAllNullValues(true))
          return super.toString(Object.assign({}, ctx, { allNullValues: true }), onComment, onChompKeep);
        else
          throw new Error("Set items must all have null values");
      }
      static from(schema, iterable, ctx) {
        const { replacer } = ctx;
        const set2 = new this(schema);
        if (iterable && Symbol.iterator in Object(iterable))
          for (let value of iterable) {
            if (typeof replacer === "function")
              value = replacer.call(iterable, value, value);
            set2.items.push(Pair.createPair(value, null, ctx));
          }
        return set2;
      }
    };
    YAMLSet.tag = "tag:yaml.org,2002:set";
    var set = {
      collection: "map",
      identify: (value) => value instanceof Set,
      nodeClass: YAMLSet,
      default: false,
      tag: "tag:yaml.org,2002:set",
      createNode: (schema, iterable, ctx) => YAMLSet.from(schema, iterable, ctx),
      resolve(map, onError) {
        if (identity.isMap(map)) {
          if (map.hasAllNullValues(true))
            return Object.assign(new YAMLSet(), map);
          else
            onError("Set items must all have null values");
        } else
          onError("Expected a mapping for this tag");
        return map;
      }
    };
    exports2.YAMLSet = YAMLSet;
    exports2.set = set;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/timestamp.js
var require_timestamp = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/timestamp.js"(exports2) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    function parseSexagesimal(str2, asBigInt) {
      const sign = str2[0];
      const parts = sign === "-" || sign === "+" ? str2.substring(1) : str2;
      const num = (n) => asBigInt ? BigInt(n) : Number(n);
      const res = parts.replace(/_/g, "").split(":").reduce((res2, p) => res2 * num(60) + num(p), num(0));
      return sign === "-" ? num(-1) * res : res;
    }
    function stringifySexagesimal(node) {
      let { value } = node;
      let num = (n) => n;
      if (typeof value === "bigint")
        num = (n) => BigInt(n);
      else if (isNaN(value) || !isFinite(value))
        return stringifyNumber.stringifyNumber(node);
      let sign = "";
      if (value < 0) {
        sign = "-";
        value *= num(-1);
      }
      const _60 = num(60);
      const parts = [value % _60];
      if (value < 60) {
        parts.unshift(0);
      } else {
        value = (value - parts[0]) / _60;
        parts.unshift(value % _60);
        if (value >= 60) {
          value = (value - parts[0]) / _60;
          parts.unshift(value);
        }
      }
      return sign + parts.map((n) => String(n).padStart(2, "0")).join(":").replace(/000000\d*$/, "");
    }
    var intTime = {
      identify: (value) => typeof value === "bigint" || Number.isInteger(value),
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+$/,
      resolve: (str2, _onError, { intAsBigInt }) => parseSexagesimal(str2, intAsBigInt),
      stringify: stringifySexagesimal
    };
    var floatTime = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*$/,
      resolve: (str2) => parseSexagesimal(str2, false),
      stringify: stringifySexagesimal
    };
    var timestamp = {
      identify: (value) => value instanceof Date,
      default: true,
      tag: "tag:yaml.org,2002:timestamp",
      // If the time zone is omitted, the timestamp is assumed to be specified in UTC. The time part
      // may be omitted altogether, resulting in a date format. In such a case, the time part is
      // assumed to be 00:00:00Z (start of day, UTC).
      test: RegExp("^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \\t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2}(\\.[0-9]+)?)(?:[ \\t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?$"),
      resolve(str2) {
        const match = str2.match(timestamp.test);
        if (!match)
          throw new Error("!!timestamp expects a date, starting with yyyy-mm-dd");
        const [, year, month, day, hour, minute, second] = match.map(Number);
        const millisec = match[7] ? Number((match[7] + "00").substr(1, 3)) : 0;
        let date = Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0, millisec);
        const tz = match[8];
        if (tz && tz !== "Z") {
          let d = parseSexagesimal(tz, false);
          if (Math.abs(d) < 30)
            d *= 60;
          date -= 6e4 * d;
        }
        return new Date(date);
      },
      stringify: ({ value }) => value?.toISOString().replace(/(T00:00:00)?\.000Z$/, "") ?? ""
    };
    exports2.floatTime = floatTime;
    exports2.intTime = intTime;
    exports2.timestamp = timestamp;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/schema.js
var require_schema3 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/schema.js"(exports2) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var binary = require_binary();
    var bool2 = require_bool2();
    var float = require_float2();
    var int2 = require_int2();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var set = require_set();
    var timestamp = require_timestamp();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool2.trueTag,
      bool2.falseTag,
      int2.intBin,
      int2.intOct,
      int2.int,
      int2.intHex,
      float.floatNaN,
      float.floatExp,
      float.float,
      binary.binary,
      merge.merge,
      omap.omap,
      pairs.pairs,
      set.set,
      timestamp.intTime,
      timestamp.floatTime,
      timestamp.timestamp
    ];
    exports2.schema = schema;
  }
});

// node_modules/yaml/dist/schema/tags.js
var require_tags = __commonJS({
  "node_modules/yaml/dist/schema/tags.js"(exports2) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool2 = require_bool();
    var float = require_float();
    var int2 = require_int();
    var schema = require_schema();
    var schema$1 = require_schema2();
    var binary = require_binary();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var schema$2 = require_schema3();
    var set = require_set();
    var timestamp = require_timestamp();
    var schemas = /* @__PURE__ */ new Map([
      ["core", schema.schema],
      ["failsafe", [map.map, seq.seq, string.string]],
      ["json", schema$1.schema],
      ["yaml11", schema$2.schema],
      ["yaml-1.1", schema$2.schema]
    ]);
    var tagsByName = {
      binary: binary.binary,
      bool: bool2.boolTag,
      float: float.float,
      floatExp: float.floatExp,
      floatNaN: float.floatNaN,
      floatTime: timestamp.floatTime,
      int: int2.int,
      intHex: int2.intHex,
      intOct: int2.intOct,
      intTime: timestamp.intTime,
      map: map.map,
      merge: merge.merge,
      null: _null.nullTag,
      omap: omap.omap,
      pairs: pairs.pairs,
      seq: seq.seq,
      set: set.set,
      timestamp: timestamp.timestamp
    };
    var coreKnownTags = {
      "tag:yaml.org,2002:binary": binary.binary,
      "tag:yaml.org,2002:merge": merge.merge,
      "tag:yaml.org,2002:omap": omap.omap,
      "tag:yaml.org,2002:pairs": pairs.pairs,
      "tag:yaml.org,2002:set": set.set,
      "tag:yaml.org,2002:timestamp": timestamp.timestamp
    };
    function getTags(customTags, schemaName, addMergeTag) {
      const schemaTags = schemas.get(schemaName);
      if (schemaTags && !customTags) {
        return addMergeTag && !schemaTags.includes(merge.merge) ? schemaTags.concat(merge.merge) : schemaTags.slice();
      }
      let tags = schemaTags;
      if (!tags) {
        if (Array.isArray(customTags))
          tags = [];
        else {
          const keys = Array.from(schemas.keys()).filter((key2) => key2 !== "yaml11").map((key2) => JSON.stringify(key2)).join(", ");
          throw new Error(`Unknown schema "${schemaName}"; use one of ${keys} or define customTags array`);
        }
      }
      if (Array.isArray(customTags)) {
        for (const tag of customTags)
          tags = tags.concat(tag);
      } else if (typeof customTags === "function") {
        tags = customTags(tags.slice());
      }
      if (addMergeTag)
        tags = tags.concat(merge.merge);
      return tags.reduce((tags2, tag) => {
        const tagObj = typeof tag === "string" ? tagsByName[tag] : tag;
        if (!tagObj) {
          const tagName = JSON.stringify(tag);
          const keys = Object.keys(tagsByName).map((key2) => JSON.stringify(key2)).join(", ");
          throw new Error(`Unknown custom tag ${tagName}; use one of ${keys}`);
        }
        if (!tags2.includes(tagObj))
          tags2.push(tagObj);
        return tags2;
      }, []);
    }
    exports2.coreKnownTags = coreKnownTags;
    exports2.getTags = getTags;
  }
});

// node_modules/yaml/dist/schema/Schema.js
var require_Schema = __commonJS({
  "node_modules/yaml/dist/schema/Schema.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var map = require_map();
    var seq = require_seq();
    var string = require_string();
    var tags = require_tags();
    var sortMapEntriesByKey = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    var Schema = class _Schema {
      constructor({ compat, customTags, merge, resolveKnownTags, schema, sortMapEntries, toStringDefaults }) {
        this.compat = Array.isArray(compat) ? tags.getTags(compat, "compat") : compat ? tags.getTags(null, compat) : null;
        this.name = typeof schema === "string" && schema || "core";
        this.knownTags = resolveKnownTags ? tags.coreKnownTags : {};
        this.tags = tags.getTags(customTags, this.name, merge);
        this.toStringOptions = toStringDefaults ?? null;
        Object.defineProperty(this, identity.MAP, { value: map.map });
        Object.defineProperty(this, identity.SCALAR, { value: string.string });
        Object.defineProperty(this, identity.SEQ, { value: seq.seq });
        this.sortMapEntries = typeof sortMapEntries === "function" ? sortMapEntries : sortMapEntries === true ? sortMapEntriesByKey : null;
      }
      clone() {
        const copy = Object.create(_Schema.prototype, Object.getOwnPropertyDescriptors(this));
        copy.tags = this.tags.slice();
        return copy;
      }
    };
    exports2.Schema = Schema;
  }
});

// node_modules/yaml/dist/stringify/stringifyDocument.js
var require_stringifyDocument = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyDocument.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var stringify4 = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyDocument(doc, options) {
      const lines = [];
      let hasDirectives = options.directives === true;
      if (options.directives !== false && doc.directives) {
        const dir = doc.directives.toString(doc);
        if (dir) {
          lines.push(dir);
          hasDirectives = true;
        } else if (doc.directives.docStart)
          hasDirectives = true;
      }
      if (hasDirectives)
        lines.push("---");
      const ctx = stringify4.createStringifyContext(doc, options);
      const { commentString } = ctx.options;
      if (doc.commentBefore) {
        if (lines.length !== 1)
          lines.unshift("");
        const cs = commentString(doc.commentBefore);
        lines.unshift(stringifyComment.indentComment(cs, ""));
      }
      let chompKeep = false;
      let contentComment = null;
      if (doc.contents) {
        if (identity.isNode(doc.contents)) {
          if (doc.contents.spaceBefore && hasDirectives)
            lines.push("");
          if (doc.contents.commentBefore) {
            const cs = commentString(doc.contents.commentBefore);
            lines.push(stringifyComment.indentComment(cs, ""));
          }
          ctx.forceBlockIndent = !!doc.comment;
          contentComment = doc.contents.comment;
        }
        const onChompKeep = contentComment ? void 0 : () => chompKeep = true;
        let body = stringify4.stringify(doc.contents, ctx, () => contentComment = null, onChompKeep);
        if (contentComment)
          body += stringifyComment.lineComment(body, "", commentString(contentComment));
        if ((body[0] === "|" || body[0] === ">") && lines[lines.length - 1] === "---") {
          lines[lines.length - 1] = `--- ${body}`;
        } else
          lines.push(body);
      } else {
        lines.push(stringify4.stringify(doc.contents, ctx));
      }
      if (doc.directives?.docEnd) {
        if (doc.comment) {
          const cs = commentString(doc.comment);
          if (cs.includes("\n")) {
            lines.push("...");
            lines.push(stringifyComment.indentComment(cs, ""));
          } else {
            lines.push(`... ${cs}`);
          }
        } else {
          lines.push("...");
        }
      } else {
        let dc = doc.comment;
        if (dc && chompKeep)
          dc = dc.replace(/^\n+/, "");
        if (dc) {
          if ((!chompKeep || contentComment) && lines[lines.length - 1] !== "")
            lines.push("");
          lines.push(stringifyComment.indentComment(commentString(dc), ""));
        }
      }
      return lines.join("\n") + "\n";
    }
    exports2.stringifyDocument = stringifyDocument;
  }
});

// node_modules/yaml/dist/doc/Document.js
var require_Document = __commonJS({
  "node_modules/yaml/dist/doc/Document.js"(exports2) {
    "use strict";
    var Alias = require_Alias();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var toJS = require_toJS();
    var Schema = require_Schema();
    var stringifyDocument = require_stringifyDocument();
    var anchors = require_anchors();
    var applyReviver = require_applyReviver();
    var createNode = require_createNode();
    var directives = require_directives();
    var Document = class _Document {
      constructor(value, replacer, options) {
        this.commentBefore = null;
        this.comment = null;
        this.errors = [];
        this.warnings = [];
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.DOC });
        let _replacer = null;
        if (typeof replacer === "function" || Array.isArray(replacer)) {
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const opt2 = Object.assign({
          intAsBigInt: false,
          keepSourceTokens: false,
          logLevel: "warn",
          prettyErrors: true,
          strict: true,
          stringKeys: false,
          uniqueKeys: true,
          version: "1.2"
        }, options);
        this.options = opt2;
        let { version } = opt2;
        if (options?._directives) {
          this.directives = options._directives.atDocument();
          if (this.directives.yaml.explicit)
            version = this.directives.yaml.version;
        } else
          this.directives = new directives.Directives({ version });
        this.setSchema(version, options);
        this.contents = value === void 0 ? null : this.createNode(value, _replacer, options);
      }
      /**
       * Create a deep copy of this Document and its contents.
       *
       * Custom Node values that inherit from `Object` still refer to their original instances.
       */
      clone() {
        const copy = Object.create(_Document.prototype, {
          [identity.NODE_TYPE]: { value: identity.DOC }
        });
        copy.commentBefore = this.commentBefore;
        copy.comment = this.comment;
        copy.errors = this.errors.slice();
        copy.warnings = this.warnings.slice();
        copy.options = Object.assign({}, this.options);
        if (this.directives)
          copy.directives = this.directives.clone();
        copy.schema = this.schema.clone();
        copy.contents = identity.isNode(this.contents) ? this.contents.clone(copy.schema) : this.contents;
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** Adds a value to the document. */
      add(value) {
        if (assertCollection(this.contents))
          this.contents.add(value);
      }
      /** Adds a value to the document. */
      addIn(path, value) {
        if (assertCollection(this.contents))
          this.contents.addIn(path, value);
      }
      /**
       * Create a new `Alias` node, ensuring that the target `node` has the required anchor.
       *
       * If `node` already has an anchor, `name` is ignored.
       * Otherwise, the `node.anchor` value will be set to `name`,
       * or if an anchor with that name is already present in the document,
       * `name` will be used as a prefix for a new unique anchor.
       * If `name` is undefined, the generated anchor will use 'a' as a prefix.
       */
      createAlias(node, name) {
        if (!node.anchor) {
          const prev = anchors.anchorNames(this);
          node.anchor = // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          !name || prev.has(name) ? anchors.findNewAnchor(name || "a", prev) : name;
        }
        return new Alias.Alias(node.anchor);
      }
      createNode(value, replacer, options) {
        let _replacer = void 0;
        if (typeof replacer === "function") {
          value = replacer.call({ "": value }, "", value);
          _replacer = replacer;
        } else if (Array.isArray(replacer)) {
          const keyToStr = (v) => typeof v === "number" || v instanceof String || v instanceof Number;
          const asStr = replacer.filter(keyToStr).map(String);
          if (asStr.length > 0)
            replacer = replacer.concat(asStr);
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const { aliasDuplicateObjects, anchorPrefix, flow, keepUndefined, onTagObj, tag } = options ?? {};
        const { onAnchor, setAnchors, sourceObjects } = anchors.createNodeAnchors(
          this,
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          anchorPrefix || "a"
        );
        const ctx = {
          aliasDuplicateObjects: aliasDuplicateObjects ?? true,
          keepUndefined: keepUndefined ?? false,
          onAnchor,
          onTagObj,
          replacer: _replacer,
          schema: this.schema,
          sourceObjects
        };
        const node = createNode.createNode(value, tag, ctx);
        if (flow && identity.isCollection(node))
          node.flow = true;
        setAnchors();
        return node;
      }
      /**
       * Convert a key and a value into a `Pair` using the current schema,
       * recursively wrapping all values as `Scalar` or `Collection` nodes.
       */
      createPair(key2, value, options = {}) {
        const k = this.createNode(key2, null, options);
        const v = this.createNode(value, null, options);
        return new Pair.Pair(k, v);
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      delete(key2) {
        return assertCollection(this.contents) ? this.contents.delete(key2) : false;
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path) {
        if (Collection.isEmptyPath(path)) {
          if (this.contents == null)
            return false;
          this.contents = null;
          return true;
        }
        return assertCollection(this.contents) ? this.contents.deleteIn(path) : false;
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      get(key2, keepScalar) {
        return identity.isCollection(this.contents) ? this.contents.get(key2, keepScalar) : void 0;
      }
      /**
       * Returns item at `path`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path, keepScalar) {
        if (Collection.isEmptyPath(path))
          return !keepScalar && identity.isScalar(this.contents) ? this.contents.value : this.contents;
        return identity.isCollection(this.contents) ? this.contents.getIn(path, keepScalar) : void 0;
      }
      /**
       * Checks if the document includes a value with the key `key`.
       */
      has(key2) {
        return identity.isCollection(this.contents) ? this.contents.has(key2) : false;
      }
      /**
       * Checks if the document includes a value at `path`.
       */
      hasIn(path) {
        if (Collection.isEmptyPath(path))
          return this.contents !== void 0;
        return identity.isCollection(this.contents) ? this.contents.hasIn(path) : false;
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      set(key2, value) {
        if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, [key2], value);
        } else if (assertCollection(this.contents)) {
          this.contents.set(key2, value);
        }
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path, value) {
        if (Collection.isEmptyPath(path)) {
          this.contents = value;
        } else if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, Array.from(path), value);
        } else if (assertCollection(this.contents)) {
          this.contents.setIn(path, value);
        }
      }
      /**
       * Change the YAML version and schema used by the document.
       * A `null` version disables support for directives, explicit tags, anchors, and aliases.
       * It also requires the `schema` option to be given as a `Schema` instance value.
       *
       * Overrides all previously set schema options.
       */
      setSchema(version, options = {}) {
        if (typeof version === "number")
          version = String(version);
        let opt2;
        switch (version) {
          case "1.1":
            if (this.directives)
              this.directives.yaml.version = "1.1";
            else
              this.directives = new directives.Directives({ version: "1.1" });
            opt2 = { resolveKnownTags: false, schema: "yaml-1.1" };
            break;
          case "1.2":
          case "next":
            if (this.directives)
              this.directives.yaml.version = version;
            else
              this.directives = new directives.Directives({ version });
            opt2 = { resolveKnownTags: true, schema: "core" };
            break;
          case null:
            if (this.directives)
              delete this.directives;
            opt2 = null;
            break;
          default: {
            const sv = JSON.stringify(version);
            throw new Error(`Expected '1.1', '1.2' or null as first argument, but found: ${sv}`);
          }
        }
        if (options.schema instanceof Object)
          this.schema = options.schema;
        else if (opt2)
          this.schema = new Schema.Schema(Object.assign(opt2, options));
        else
          throw new Error(`With a null YAML version, the { schema: Schema } option is required`);
      }
      // json & jsonArg are only used from toJSON()
      toJS({ json, jsonArg, mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc: this,
          keep: !json,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this.contents, jsonArg ?? "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
      /**
       * A JSON representation of the document `contents`.
       *
       * @param jsonArg Used by `JSON.stringify` to indicate the array index or
       *   property name.
       */
      toJSON(jsonArg, onAnchor) {
        return this.toJS({ json: true, jsonArg, mapAsMap: false, onAnchor });
      }
      /** A YAML representation of the document. */
      toString(options = {}) {
        if (this.errors.length > 0)
          throw new Error("Document with errors cannot be stringified");
        if ("indent" in options && (!Number.isInteger(options.indent) || Number(options.indent) <= 0)) {
          const s = JSON.stringify(options.indent);
          throw new Error(`"indent" option must be a positive integer, not ${s}`);
        }
        return stringifyDocument.stringifyDocument(this, options);
      }
    };
    function assertCollection(contents) {
      if (identity.isCollection(contents))
        return true;
      throw new Error("Expected a YAML collection as document contents");
    }
    exports2.Document = Document;
  }
});

// node_modules/yaml/dist/errors.js
var require_errors = __commonJS({
  "node_modules/yaml/dist/errors.js"(exports2) {
    "use strict";
    var YAMLError = class extends Error {
      constructor(name, pos, code, message) {
        super();
        this.name = name;
        this.code = code;
        this.message = message;
        this.pos = pos;
      }
    };
    var YAMLParseError = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLParseError", pos, code, message);
      }
    };
    var YAMLWarning = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLWarning", pos, code, message);
      }
    };
    var prettifyError = (src, lc) => (error) => {
      if (error.pos[0] === -1)
        return;
      error.linePos = error.pos.map((pos) => lc.linePos(pos));
      const { line, col } = error.linePos[0];
      error.message += ` at line ${line}, column ${col}`;
      let ci = col - 1;
      let lineStr = src.substring(lc.lineStarts[line - 1], lc.lineStarts[line]).replace(/[\n\r]+$/, "");
      if (ci >= 60 && lineStr.length > 80) {
        const trimStart = Math.min(ci - 39, lineStr.length - 79);
        lineStr = "\u2026" + lineStr.substring(trimStart);
        ci -= trimStart - 1;
      }
      if (lineStr.length > 80)
        lineStr = lineStr.substring(0, 79) + "\u2026";
      if (line > 1 && /^ *$/.test(lineStr.substring(0, ci))) {
        let prev = src.substring(lc.lineStarts[line - 2], lc.lineStarts[line - 1]);
        if (prev.length > 80)
          prev = prev.substring(0, 79) + "\u2026\n";
        lineStr = prev + lineStr;
      }
      if (/[^ ]/.test(lineStr)) {
        let count = 1;
        const end = error.linePos[1];
        if (end?.line === line && end.col > col) {
          count = Math.max(1, Math.min(end.col - col, 80 - ci));
        }
        const pointer = " ".repeat(ci) + "^".repeat(count);
        error.message += `:

${lineStr}
${pointer}
`;
      }
    };
    exports2.YAMLError = YAMLError;
    exports2.YAMLParseError = YAMLParseError;
    exports2.YAMLWarning = YAMLWarning;
    exports2.prettifyError = prettifyError;
  }
});

// node_modules/yaml/dist/compose/resolve-props.js
var require_resolve_props = __commonJS({
  "node_modules/yaml/dist/compose/resolve-props.js"(exports2) {
    "use strict";
    function resolveProps(tokens, { flow, indicator, next, offset, onError, parentIndent, startOnNewline }) {
      let spaceBefore = false;
      let atNewline = startOnNewline;
      let hasSpace = startOnNewline;
      let comment = "";
      let commentSep = "";
      let hasNewline = false;
      let reqSpace = false;
      let tab = null;
      let anchor = null;
      let tag = null;
      let newlineAfterProp = null;
      let comma = null;
      let found = null;
      let start2 = null;
      for (const token of tokens) {
        if (reqSpace) {
          if (token.type !== "space" && token.type !== "newline" && token.type !== "comma")
            onError(token.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
          reqSpace = false;
        }
        if (tab) {
          if (atNewline && token.type !== "comment" && token.type !== "newline") {
            onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
          }
          tab = null;
        }
        switch (token.type) {
          case "space":
            if (!flow && (indicator !== "doc-start" || next?.type !== "flow-collection") && token.source.includes("	")) {
              tab = token;
            }
            hasSpace = true;
            break;
          case "comment": {
            if (!hasSpace)
              onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
            const cb = token.source.substring(1) || " ";
            if (!comment)
              comment = cb;
            else
              comment += commentSep + cb;
            commentSep = "";
            atNewline = false;
            break;
          }
          case "newline":
            if (atNewline) {
              if (comment)
                comment += token.source;
              else if (!found || indicator !== "seq-item-ind")
                spaceBefore = true;
            } else
              commentSep += token.source;
            atNewline = true;
            hasNewline = true;
            if (anchor || tag)
              newlineAfterProp = token;
            hasSpace = true;
            break;
          case "anchor":
            if (anchor)
              onError(token, "MULTIPLE_ANCHORS", "A node can have at most one anchor");
            if (token.source.endsWith(":"))
              onError(token.offset + token.source.length - 1, "BAD_ALIAS", "Anchor ending in : is ambiguous", true);
            anchor = token;
            start2 ?? (start2 = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          case "tag": {
            if (tag)
              onError(token, "MULTIPLE_TAGS", "A node can have at most one tag");
            tag = token;
            start2 ?? (start2 = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          }
          case indicator:
            if (anchor || tag)
              onError(token, "BAD_PROP_ORDER", `Anchors and tags must be after the ${token.source} indicator`);
            if (found)
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.source} in ${flow ?? "collection"}`);
            found = token;
            atNewline = indicator === "seq-item-ind" || indicator === "explicit-key-ind";
            hasSpace = false;
            break;
          case "comma":
            if (flow) {
              if (comma)
                onError(token, "UNEXPECTED_TOKEN", `Unexpected , in ${flow}`);
              comma = token;
              atNewline = false;
              hasSpace = false;
              break;
            }
          // else fallthrough
          default:
            onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.type} token`);
            atNewline = false;
            hasSpace = false;
        }
      }
      const last = tokens[tokens.length - 1];
      const end = last ? last.offset + last.source.length : offset;
      if (reqSpace && next && next.type !== "space" && next.type !== "newline" && next.type !== "comma" && (next.type !== "scalar" || next.source !== "")) {
        onError(next.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
      }
      if (tab && (atNewline && tab.indent <= parentIndent || next?.type === "block-map" || next?.type === "block-seq"))
        onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
      return {
        comma,
        found,
        spaceBefore,
        comment,
        hasNewline,
        anchor,
        tag,
        newlineAfterProp,
        end,
        start: start2 ?? end
      };
    }
    exports2.resolveProps = resolveProps;
  }
});

// node_modules/yaml/dist/compose/util-contains-newline.js
var require_util_contains_newline = __commonJS({
  "node_modules/yaml/dist/compose/util-contains-newline.js"(exports2) {
    "use strict";
    function containsNewline(key2) {
      if (!key2)
        return null;
      switch (key2.type) {
        case "alias":
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          if (key2.source.includes("\n"))
            return true;
          if (key2.end) {
            for (const st of key2.end)
              if (st.type === "newline")
                return true;
          }
          return false;
        case "flow-collection":
          for (const it of key2.items) {
            for (const st of it.start)
              if (st.type === "newline")
                return true;
            if (it.sep) {
              for (const st of it.sep)
                if (st.type === "newline")
                  return true;
            }
            if (containsNewline(it.key) || containsNewline(it.value))
              return true;
          }
          return false;
        default:
          return true;
      }
    }
    exports2.containsNewline = containsNewline;
  }
});

// node_modules/yaml/dist/compose/util-flow-indent-check.js
var require_util_flow_indent_check = __commonJS({
  "node_modules/yaml/dist/compose/util-flow-indent-check.js"(exports2) {
    "use strict";
    var utilContainsNewline = require_util_contains_newline();
    function flowIndentCheck(indent, fc, onError) {
      if (fc?.type === "flow-collection") {
        const end = fc.end[0];
        if (end.indent === indent && (end.source === "]" || end.source === "}") && utilContainsNewline.containsNewline(fc)) {
          const msg = "Flow end indicator should be more indented than parent";
          onError(end, "BAD_INDENT", msg, true);
        }
      }
    }
    exports2.flowIndentCheck = flowIndentCheck;
  }
});

// node_modules/yaml/dist/compose/util-map-includes.js
var require_util_map_includes = __commonJS({
  "node_modules/yaml/dist/compose/util-map-includes.js"(exports2) {
    "use strict";
    var identity = require_identity();
    function mapIncludes(ctx, items, search) {
      const { uniqueKeys } = ctx.options;
      if (uniqueKeys === false)
        return false;
      const isEqual = typeof uniqueKeys === "function" ? uniqueKeys : (a, b) => a === b || identity.isScalar(a) && identity.isScalar(b) && a.value === b.value;
      return items.some((pair) => isEqual(pair.key, search));
    }
    exports2.mapIncludes = mapIncludes;
  }
});

// node_modules/yaml/dist/compose/resolve-block-map.js
var require_resolve_block_map = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-map.js"(exports2) {
    "use strict";
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    var utilMapIncludes = require_util_map_includes();
    var startColMsg = "All mapping items must start at the same column";
    function resolveBlockMap({ composeNode, composeEmptyNode }, ctx, bm, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLMap.YAMLMap;
      const map = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      let offset = bm.offset;
      let commentEnd = null;
      for (const collItem of bm.items) {
        const { start: start2, key: key2, sep: sep5, value } = collItem;
        const keyProps = resolveProps.resolveProps(start2, {
          indicator: "explicit-key-ind",
          next: key2 ?? sep5?.[0],
          offset,
          onError,
          parentIndent: bm.indent,
          startOnNewline: true
        });
        const implicitKey = !keyProps.found;
        if (implicitKey) {
          if (key2) {
            if (key2.type === "block-seq")
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "A block sequence may not be used as an implicit map key");
            else if ("indent" in key2 && key2.indent !== bm.indent)
              onError(offset, "BAD_INDENT", startColMsg);
          }
          if (!keyProps.anchor && !keyProps.tag && !sep5) {
            commentEnd = keyProps.end;
            if (keyProps.comment) {
              if (map.comment)
                map.comment += "\n" + keyProps.comment;
              else
                map.comment = keyProps.comment;
            }
            continue;
          }
          if (keyProps.newlineAfterProp || utilContainsNewline.containsNewline(key2)) {
            onError(key2 ?? start2[start2.length - 1], "MULTILINE_IMPLICIT_KEY", "Implicit keys need to be on a single line");
          }
        } else if (keyProps.found?.indent !== bm.indent) {
          onError(offset, "BAD_INDENT", startColMsg);
        }
        ctx.atKey = true;
        const keyStart = keyProps.end;
        const keyNode = key2 ? composeNode(ctx, key2, keyProps, onError) : composeEmptyNode(ctx, keyStart, start2, null, keyProps, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bm.indent, key2, onError);
        ctx.atKey = false;
        if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
          onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
        const valueProps = resolveProps.resolveProps(sep5 ?? [], {
          indicator: "map-value-ind",
          next: value,
          offset: keyNode.range[2],
          onError,
          parentIndent: bm.indent,
          startOnNewline: !key2 || key2.type === "block-scalar"
        });
        offset = valueProps.end;
        if (valueProps.found) {
          if (implicitKey) {
            if (value?.type === "block-map" && !valueProps.hasNewline)
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "Nested mappings are not allowed in compact mappings");
            if (ctx.options.strict && keyProps.start < valueProps.found.offset - 1024)
              onError(keyNode.range, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit block mapping key");
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : composeEmptyNode(ctx, offset, sep5, null, valueProps, onError);
          if (ctx.schema.compat)
            utilFlowIndentCheck.flowIndentCheck(bm.indent, value, onError);
          offset = valueNode.range[2];
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        } else {
          if (implicitKey)
            onError(keyNode.range, "MISSING_CHAR", "Implicit map keys need to be followed by map values");
          if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        }
      }
      if (commentEnd && commentEnd < offset)
        onError(commentEnd, "IMPOSSIBLE", "Map comment with trailing content");
      map.range = [bm.offset, offset, commentEnd ?? offset];
      return map;
    }
    exports2.resolveBlockMap = resolveBlockMap;
  }
});

// node_modules/yaml/dist/compose/resolve-block-seq.js
var require_resolve_block_seq = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-seq.js"(exports2) {
    "use strict";
    var YAMLSeq = require_YAMLSeq();
    var resolveProps = require_resolve_props();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    function resolveBlockSeq({ composeNode, composeEmptyNode }, ctx, bs, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLSeq.YAMLSeq;
      const seq = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = bs.offset;
      let commentEnd = null;
      for (const { start: start2, value } of bs.items) {
        const props = resolveProps.resolveProps(start2, {
          indicator: "seq-item-ind",
          next: value,
          offset,
          onError,
          parentIndent: bs.indent,
          startOnNewline: true
        });
        if (!props.found) {
          if (props.anchor || props.tag || value) {
            if (value?.type === "block-seq")
              onError(props.end, "BAD_INDENT", "All sequence items must start at the same column");
            else
              onError(offset, "MISSING_CHAR", "Sequence item without - indicator");
          } else {
            commentEnd = props.end;
            if (props.comment)
              seq.comment = props.comment;
            continue;
          }
        }
        const node = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, start2, null, props, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bs.indent, value, onError);
        offset = node.range[2];
        seq.items.push(node);
      }
      seq.range = [bs.offset, offset, commentEnd ?? offset];
      return seq;
    }
    exports2.resolveBlockSeq = resolveBlockSeq;
  }
});

// node_modules/yaml/dist/compose/resolve-end.js
var require_resolve_end = __commonJS({
  "node_modules/yaml/dist/compose/resolve-end.js"(exports2) {
    "use strict";
    function resolveEnd(end, offset, reqSpace, onError) {
      let comment = "";
      if (end) {
        let hasSpace = false;
        let sep5 = "";
        for (const token of end) {
          const { source, type } = token;
          switch (type) {
            case "space":
              hasSpace = true;
              break;
            case "comment": {
              if (reqSpace && !hasSpace)
                onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
              const cb = source.substring(1) || " ";
              if (!comment)
                comment = cb;
              else
                comment += sep5 + cb;
              sep5 = "";
              break;
            }
            case "newline":
              if (comment)
                sep5 += source;
              hasSpace = true;
              break;
            default:
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${type} at node end`);
          }
          offset += source.length;
        }
      }
      return { comment, offset };
    }
    exports2.resolveEnd = resolveEnd;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-collection.js
var require_resolve_flow_collection = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-collection.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilMapIncludes = require_util_map_includes();
    var blockMsg = "Block collections are not allowed within flow collections";
    var isBlock = (token) => token && (token.type === "block-map" || token.type === "block-seq");
    function resolveFlowCollection({ composeNode, composeEmptyNode }, ctx, fc, onError, tag) {
      const isMap6 = fc.start.source === "{";
      const fcName = isMap6 ? "flow map" : "flow sequence";
      const NodeClass = tag?.nodeClass ?? (isMap6 ? YAMLMap.YAMLMap : YAMLSeq.YAMLSeq);
      const coll = new NodeClass(ctx.schema);
      coll.flow = true;
      const atRoot = ctx.atRoot;
      if (atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = fc.offset + fc.start.source.length;
      for (let i = 0; i < fc.items.length; ++i) {
        const collItem = fc.items[i];
        const { start: start2, key: key2, sep: sep5, value } = collItem;
        const props = resolveProps.resolveProps(start2, {
          flow: fcName,
          indicator: "explicit-key-ind",
          next: key2 ?? sep5?.[0],
          offset,
          onError,
          parentIndent: fc.indent,
          startOnNewline: false
        });
        if (!props.found) {
          if (!props.anchor && !props.tag && !sep5 && !value) {
            if (i === 0 && props.comma)
              onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
            else if (i < fc.items.length - 1)
              onError(props.start, "UNEXPECTED_TOKEN", `Unexpected empty item in ${fcName}`);
            if (props.comment) {
              if (coll.comment)
                coll.comment += "\n" + props.comment;
              else
                coll.comment = props.comment;
            }
            offset = props.end;
            continue;
          }
          if (!isMap6 && ctx.options.strict && utilContainsNewline.containsNewline(key2))
            onError(
              key2,
              // checked by containsNewline()
              "MULTILINE_IMPLICIT_KEY",
              "Implicit keys of flow sequence pairs need to be on a single line"
            );
        }
        if (i === 0) {
          if (props.comma)
            onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
        } else {
          if (!props.comma)
            onError(props.start, "MISSING_CHAR", `Missing , between ${fcName} items`);
          if (props.comment) {
            let prevItemComment = "";
            loop: for (const st of start2) {
              switch (st.type) {
                case "comma":
                case "space":
                  break;
                case "comment":
                  prevItemComment = st.source.substring(1);
                  break loop;
                default:
                  break loop;
              }
            }
            if (prevItemComment) {
              let prev = coll.items[coll.items.length - 1];
              if (identity.isPair(prev))
                prev = prev.value ?? prev.key;
              if (prev.comment)
                prev.comment += "\n" + prevItemComment;
              else
                prev.comment = prevItemComment;
              props.comment = props.comment.substring(prevItemComment.length + 1);
            }
          }
        }
        if (!isMap6 && !sep5 && !props.found) {
          const valueNode = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, sep5, null, props, onError);
          coll.items.push(valueNode);
          offset = valueNode.range[2];
          if (isBlock(value))
            onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
        } else {
          ctx.atKey = true;
          const keyStart = props.end;
          const keyNode = key2 ? composeNode(ctx, key2, props, onError) : composeEmptyNode(ctx, keyStart, start2, null, props, onError);
          if (isBlock(key2))
            onError(keyNode.range, "BLOCK_IN_FLOW", blockMsg);
          ctx.atKey = false;
          const valueProps = resolveProps.resolveProps(sep5 ?? [], {
            flow: fcName,
            indicator: "map-value-ind",
            next: value,
            offset: keyNode.range[2],
            onError,
            parentIndent: fc.indent,
            startOnNewline: false
          });
          if (valueProps.found) {
            if (!isMap6 && !props.found && ctx.options.strict) {
              if (sep5)
                for (const st of sep5) {
                  if (st === valueProps.found)
                    break;
                  if (st.type === "newline") {
                    onError(st, "MULTILINE_IMPLICIT_KEY", "Implicit keys of flow sequence pairs need to be on a single line");
                    break;
                  }
                }
              if (props.start < valueProps.found.offset - 1024)
                onError(valueProps.found, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit flow sequence key");
            }
          } else if (value) {
            if ("source" in value && value.source?.[0] === ":")
              onError(value, "MISSING_CHAR", `Missing space after : in ${fcName}`);
            else
              onError(valueProps.start, "MISSING_CHAR", `Missing , or : between ${fcName} items`);
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : valueProps.found ? composeEmptyNode(ctx, valueProps.end, sep5, null, valueProps, onError) : null;
          if (valueNode) {
            if (isBlock(value))
              onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
          } else if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          if (isMap6) {
            const map = coll;
            if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
              onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
            map.items.push(pair);
          } else {
            const map = new YAMLMap.YAMLMap(ctx.schema);
            map.flow = true;
            map.items.push(pair);
            const endRange = (valueNode ?? keyNode).range;
            map.range = [keyNode.range[0], endRange[1], endRange[2]];
            coll.items.push(map);
          }
          offset = valueNode ? valueNode.range[2] : valueProps.end;
        }
      }
      const expectedEnd = isMap6 ? "}" : "]";
      const [ce, ...ee] = fc.end;
      let cePos = offset;
      if (ce?.source === expectedEnd)
        cePos = ce.offset + ce.source.length;
      else {
        const name = fcName[0].toUpperCase() + fcName.substring(1);
        const msg = atRoot ? `${name} must end with a ${expectedEnd}` : `${name} in block collection must be sufficiently indented and end with a ${expectedEnd}`;
        onError(offset, atRoot ? "MISSING_CHAR" : "BAD_INDENT", msg);
        if (ce && ce.source.length !== 1)
          ee.unshift(ce);
      }
      if (ee.length > 0) {
        const end = resolveEnd.resolveEnd(ee, cePos, ctx.options.strict, onError);
        if (end.comment) {
          if (coll.comment)
            coll.comment += "\n" + end.comment;
          else
            coll.comment = end.comment;
        }
        coll.range = [fc.offset, cePos, end.offset];
      } else {
        coll.range = [fc.offset, cePos, cePos];
      }
      return coll;
    }
    exports2.resolveFlowCollection = resolveFlowCollection;
  }
});

// node_modules/yaml/dist/compose/compose-collection.js
var require_compose_collection = __commonJS({
  "node_modules/yaml/dist/compose/compose-collection.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveBlockMap = require_resolve_block_map();
    var resolveBlockSeq = require_resolve_block_seq();
    var resolveFlowCollection = require_resolve_flow_collection();
    function resolveCollection(CN, ctx, token, onError, tagName, tag) {
      const coll = token.type === "block-map" ? resolveBlockMap.resolveBlockMap(CN, ctx, token, onError, tag) : token.type === "block-seq" ? resolveBlockSeq.resolveBlockSeq(CN, ctx, token, onError, tag) : resolveFlowCollection.resolveFlowCollection(CN, ctx, token, onError, tag);
      const Coll = coll.constructor;
      if (tagName === "!" || tagName === Coll.tagName) {
        coll.tag = Coll.tagName;
        return coll;
      }
      if (tagName)
        coll.tag = tagName;
      return coll;
    }
    function composeCollection(CN, ctx, token, props, onError) {
      const tagToken = props.tag;
      const tagName = !tagToken ? null : ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg));
      if (token.type === "block-seq") {
        const { anchor, newlineAfterProp: nl } = props;
        const lastProp = anchor && tagToken ? anchor.offset > tagToken.offset ? anchor : tagToken : anchor ?? tagToken;
        if (lastProp && (!nl || nl.offset < lastProp.offset)) {
          const message = "Missing newline after block sequence props";
          onError(lastProp, "MISSING_CHAR", message);
        }
      }
      const expType = token.type === "block-map" ? "map" : token.type === "block-seq" ? "seq" : token.start.source === "{" ? "map" : "seq";
      if (!tagToken || !tagName || tagName === "!" || tagName === YAMLMap.YAMLMap.tagName && expType === "map" || tagName === YAMLSeq.YAMLSeq.tagName && expType === "seq") {
        return resolveCollection(CN, ctx, token, onError, tagName);
      }
      let tag = ctx.schema.tags.find((t) => t.tag === tagName && t.collection === expType);
      if (!tag) {
        const kt = ctx.schema.knownTags[tagName];
        if (kt?.collection === expType) {
          ctx.schema.tags.push(Object.assign({}, kt, { default: false }));
          tag = kt;
        } else {
          if (kt) {
            onError(tagToken, "BAD_COLLECTION_TYPE", `${kt.tag} used for ${expType} collection, but expects ${kt.collection ?? "scalar"}`, true);
          } else {
            onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, true);
          }
          return resolveCollection(CN, ctx, token, onError, tagName);
        }
      }
      const coll = resolveCollection(CN, ctx, token, onError, tagName, tag);
      const res = tag.resolve?.(coll, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg), ctx.options) ?? coll;
      const node = identity.isNode(res) ? res : new Scalar.Scalar(res);
      node.range = coll.range;
      node.tag = tagName;
      if (tag?.format)
        node.format = tag.format;
      return node;
    }
    exports2.composeCollection = composeCollection;
  }
});

// node_modules/yaml/dist/compose/resolve-block-scalar.js
var require_resolve_block_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-scalar.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    function resolveBlockScalar(ctx, scalar, onError) {
      const start2 = scalar.offset;
      const header = parseBlockScalarHeader(scalar, ctx.options.strict, onError);
      if (!header)
        return { value: "", type: null, comment: "", range: [start2, start2, start2] };
      const type = header.mode === ">" ? Scalar.Scalar.BLOCK_FOLDED : Scalar.Scalar.BLOCK_LITERAL;
      const lines = scalar.source ? splitLines(scalar.source) : [];
      let chompStart = lines.length;
      for (let i = lines.length - 1; i >= 0; --i) {
        const content = lines[i][1];
        if (content === "" || content === "\r")
          chompStart = i;
        else
          break;
      }
      if (chompStart === 0) {
        const value2 = header.chomp === "+" && lines.length > 0 ? "\n".repeat(Math.max(1, lines.length - 1)) : "";
        let end2 = start2 + header.length;
        if (scalar.source)
          end2 += scalar.source.length;
        return { value: value2, type, comment: header.comment, range: [start2, end2, end2] };
      }
      let trimIndent = scalar.indent + header.indent;
      let offset = scalar.offset + header.length;
      let contentStart = 0;
      for (let i = 0; i < chompStart; ++i) {
        const [indent, content] = lines[i];
        if (content === "" || content === "\r") {
          if (header.indent === 0 && indent.length > trimIndent)
            trimIndent = indent.length;
        } else {
          if (indent.length < trimIndent) {
            const message = "Block scalars with more-indented leading empty lines must use an explicit indentation indicator";
            onError(offset + indent.length, "MISSING_CHAR", message);
          }
          if (header.indent === 0)
            trimIndent = indent.length;
          contentStart = i;
          if (trimIndent === 0 && !ctx.atRoot) {
            const message = "Block scalar values in collections must be indented";
            onError(offset, "BAD_INDENT", message);
          }
          break;
        }
        offset += indent.length + content.length + 1;
      }
      for (let i = lines.length - 1; i >= chompStart; --i) {
        if (lines[i][0].length > trimIndent)
          chompStart = i + 1;
      }
      let value = "";
      let sep5 = "";
      let prevMoreIndented = false;
      for (let i = 0; i < contentStart; ++i)
        value += lines[i][0].slice(trimIndent) + "\n";
      for (let i = contentStart; i < chompStart; ++i) {
        let [indent, content] = lines[i];
        offset += indent.length + content.length + 1;
        const crlf = content[content.length - 1] === "\r";
        if (crlf)
          content = content.slice(0, -1);
        if (content && indent.length < trimIndent) {
          const src = header.indent ? "explicit indentation indicator" : "first line";
          const message = `Block scalar lines must not be less indented than their ${src}`;
          onError(offset - content.length - (crlf ? 2 : 1), "BAD_INDENT", message);
          indent = "";
        }
        if (type === Scalar.Scalar.BLOCK_LITERAL) {
          value += sep5 + indent.slice(trimIndent) + content;
          sep5 = "\n";
        } else if (indent.length > trimIndent || content[0] === "	") {
          if (sep5 === " ")
            sep5 = "\n";
          else if (!prevMoreIndented && sep5 === "\n")
            sep5 = "\n\n";
          value += sep5 + indent.slice(trimIndent) + content;
          sep5 = "\n";
          prevMoreIndented = true;
        } else if (content === "") {
          if (sep5 === "\n")
            value += "\n";
          else
            sep5 = "\n";
        } else {
          value += sep5 + content;
          sep5 = " ";
          prevMoreIndented = false;
        }
      }
      switch (header.chomp) {
        case "-":
          break;
        case "+":
          for (let i = chompStart; i < lines.length; ++i)
            value += "\n" + lines[i][0].slice(trimIndent);
          if (value[value.length - 1] !== "\n")
            value += "\n";
          break;
        default:
          value += "\n";
      }
      const end = start2 + header.length + scalar.source.length;
      return { value, type, comment: header.comment, range: [start2, end, end] };
    }
    function parseBlockScalarHeader({ offset, props }, strict, onError) {
      if (props[0].type !== "block-scalar-header") {
        onError(props[0], "IMPOSSIBLE", "Block scalar header not found");
        return null;
      }
      const { source } = props[0];
      const mode = source[0];
      let indent = 0;
      let chomp = "";
      let error = -1;
      for (let i = 1; i < source.length; ++i) {
        const ch = source[i];
        if (!chomp && (ch === "-" || ch === "+"))
          chomp = ch;
        else {
          const n = Number(ch);
          if (!indent && n)
            indent = n;
          else if (error === -1)
            error = offset + i;
        }
      }
      if (error !== -1)
        onError(error, "UNEXPECTED_TOKEN", `Block scalar header includes extra characters: ${source}`);
      let hasSpace = false;
      let comment = "";
      let length = source.length;
      for (let i = 1; i < props.length; ++i) {
        const token = props[i];
        switch (token.type) {
          case "space":
            hasSpace = true;
          // fallthrough
          case "newline":
            length += token.source.length;
            break;
          case "comment":
            if (strict && !hasSpace) {
              const message = "Comments must be separated from other tokens by white space characters";
              onError(token, "MISSING_CHAR", message);
            }
            length += token.source.length;
            comment = token.source.substring(1);
            break;
          case "error":
            onError(token, "UNEXPECTED_TOKEN", token.message);
            length += token.source.length;
            break;
          /* istanbul ignore next should not happen */
          default: {
            const message = `Unexpected token in block scalar header: ${token.type}`;
            onError(token, "UNEXPECTED_TOKEN", message);
            const ts = token.source;
            if (ts && typeof ts === "string")
              length += ts.length;
          }
        }
      }
      return { mode, indent, chomp, comment, length };
    }
    function splitLines(source) {
      const split = source.split(/\n( *)/);
      const first = split[0];
      const m = first.match(/^( *)/);
      const line0 = m?.[1] ? [m[1], first.slice(m[1].length)] : ["", first];
      const lines = [line0];
      for (let i = 1; i < split.length; i += 2)
        lines.push([split[i], split[i + 1]]);
      return lines;
    }
    exports2.resolveBlockScalar = resolveBlockScalar;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-scalar.js
var require_resolve_flow_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-scalar.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var resolveEnd = require_resolve_end();
    function resolveFlowScalar(scalar, strict, onError) {
      const { offset, type, source, end } = scalar;
      let _type;
      let value;
      const _onError = (rel, code, msg) => onError(offset + rel, code, msg);
      switch (type) {
        case "scalar":
          _type = Scalar.Scalar.PLAIN;
          value = plainValue(source, _onError);
          break;
        case "single-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_SINGLE;
          value = singleQuotedValue(source, _onError);
          break;
        case "double-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_DOUBLE;
          value = doubleQuotedValue(source, _onError);
          break;
        /* istanbul ignore next should not happen */
        default:
          onError(scalar, "UNEXPECTED_TOKEN", `Expected a flow scalar value, but found: ${type}`);
          return {
            value: "",
            type: null,
            comment: "",
            range: [offset, offset + source.length, offset + source.length]
          };
      }
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, strict, onError);
      return {
        value,
        type: _type,
        comment: re.comment,
        range: [offset, valueEnd, re.offset]
      };
    }
    function plainValue(source, onError) {
      let badChar = "";
      switch (source[0]) {
        /* istanbul ignore next should not happen */
        case "	":
          badChar = "a tab character";
          break;
        case ",":
          badChar = "flow indicator character ,";
          break;
        case "%":
          badChar = "directive indicator character %";
          break;
        case "|":
        case ">": {
          badChar = `block scalar indicator ${source[0]}`;
          break;
        }
        case "@":
        case "`": {
          badChar = `reserved character ${source[0]}`;
          break;
        }
      }
      if (badChar)
        onError(0, "BAD_SCALAR_START", `Plain value cannot start with ${badChar}`);
      return unfoldLines(source);
    }
    function singleQuotedValue(source, onError) {
      if (source[source.length - 1] !== "'" || source.length === 1)
        onError(source.length, "MISSING_CHAR", "Missing closing 'quote");
      return unfoldLines(source.slice(1, -1)).replace(/''/g, "'");
    }
    function unfoldLines(source) {
      const line = /(.*?)\r?\n/sy;
      let match = line.exec(source);
      if (!match)
        return source;
      let trimEnd, trimBoth;
      try {
        trimEnd = new RegExp("(?<![ 	])[ 	]+$");
        trimBoth = new RegExp("^[ 	]+|(?<![ 	])[ 	]+$", "g");
      } catch {
        trimEnd = /[ \t]+$/;
        trimBoth = /^[ \t]+|[ \t]+$/g;
      }
      let res = match[1].replace(trimEnd, "");
      let sep5 = " ";
      let pos = line.lastIndex;
      while (match = line.exec(source)) {
        const lm = match[1].replace(trimBoth, "");
        if (lm === "") {
          if (sep5 === "\n")
            res += sep5;
          else
            sep5 = "\n";
        } else {
          res += sep5 + lm;
          sep5 = " ";
        }
        pos = line.lastIndex;
      }
      const last = /[ \t]*(.*)/sy;
      last.lastIndex = pos;
      match = last.exec(source);
      return res + sep5 + (match?.[1] ?? "");
    }
    function doubleQuotedValue(source, onError) {
      let res = "";
      for (let i = 1; i < source.length - 1; ++i) {
        const ch = source[i];
        if (ch === "\r" && source[i + 1] === "\n")
          continue;
        if (ch === "\n") {
          const { fold: fold2, offset } = foldNewline(source, i);
          res += fold2;
          i = offset;
        } else if (ch === "\\") {
          let next = source[++i];
          const cc = escapeCodes[next];
          if (cc)
            res += cc;
          else if (next === "\n") {
            next = source[i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "\r" && source[i + 1] === "\n") {
            next = source[++i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "x" || next === "u" || next === "U") {
            const length = next === "x" ? 2 : next === "u" ? 4 : 8;
            res += parseCharCode(source, i + 1, length, onError);
            i += length;
          } else {
            const raw = source.substr(i - 1, 2);
            onError(i - 1, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
            res += raw;
          }
        } else if (ch === " " || ch === "	") {
          const wsStart = i;
          let next = source[i + 1];
          while (next === " " || next === "	")
            next = source[++i + 1];
          if (next !== "\n" && !(next === "\r" && source[i + 2] === "\n"))
            res += i > wsStart ? source.slice(wsStart, i + 1) : ch;
        } else {
          res += ch;
        }
      }
      if (source[source.length - 1] !== '"' || source.length === 1)
        onError(source.length, "MISSING_CHAR", 'Missing closing "quote');
      return res;
    }
    function foldNewline(source, offset) {
      let fold2 = "";
      let ch = source[offset + 1];
      while (ch === " " || ch === "	" || ch === "\n" || ch === "\r") {
        if (ch === "\r" && source[offset + 2] !== "\n")
          break;
        if (ch === "\n")
          fold2 += "\n";
        offset += 1;
        ch = source[offset + 1];
      }
      if (!fold2)
        fold2 = " ";
      return { fold: fold2, offset };
    }
    var escapeCodes = {
      "0": "\0",
      // null character
      a: "\x07",
      // bell character
      b: "\b",
      // backspace
      e: "\x1B",
      // escape character
      f: "\f",
      // form feed
      n: "\n",
      // line feed
      r: "\r",
      // carriage return
      t: "	",
      // horizontal tab
      v: "\v",
      // vertical tab
      N: "\x85",
      // Unicode next line
      _: "\xA0",
      // Unicode non-breaking space
      L: "\u2028",
      // Unicode line separator
      P: "\u2029",
      // Unicode paragraph separator
      " ": " ",
      '"': '"',
      "/": "/",
      "\\": "\\",
      "	": "	"
    };
    function parseCharCode(source, offset, length, onError) {
      const cc = source.substr(offset, length);
      const ok = cc.length === length && /^[0-9a-fA-F]+$/.test(cc);
      const code = ok ? parseInt(cc, 16) : NaN;
      try {
        return String.fromCodePoint(code);
      } catch {
        const raw = source.substr(offset - 2, length + 2);
        onError(offset - 2, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
        return raw;
      }
    }
    exports2.resolveFlowScalar = resolveFlowScalar;
  }
});

// node_modules/yaml/dist/compose/compose-scalar.js
var require_compose_scalar = __commonJS({
  "node_modules/yaml/dist/compose/compose-scalar.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    function composeScalar(ctx, token, tagToken, onError) {
      const { value, type, comment, range } = token.type === "block-scalar" ? resolveBlockScalar.resolveBlockScalar(ctx, token, onError) : resolveFlowScalar.resolveFlowScalar(token, ctx.options.strict, onError);
      const tagName = tagToken ? ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg)) : null;
      let tag;
      if (ctx.options.stringKeys && ctx.atKey) {
        tag = ctx.schema[identity.SCALAR];
      } else if (tagName)
        tag = findScalarTagByName(ctx.schema, value, tagName, tagToken, onError);
      else if (token.type === "scalar")
        tag = findScalarTagByTest(ctx, value, token, onError);
      else
        tag = ctx.schema[identity.SCALAR];
      let scalar;
      try {
        const res = tag.resolve(value, (msg) => onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg), ctx.options);
        scalar = identity.isScalar(res) ? res : new Scalar.Scalar(res);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg);
        scalar = new Scalar.Scalar(value);
      }
      scalar.range = range;
      scalar.source = value;
      if (type)
        scalar.type = type;
      if (tagName)
        scalar.tag = tagName;
      if (tag.format)
        scalar.format = tag.format;
      if (comment)
        scalar.comment = comment;
      return scalar;
    }
    function findScalarTagByName(schema, value, tagName, tagToken, onError) {
      if (tagName === "!")
        return schema[identity.SCALAR];
      const matchWithTest = [];
      for (const tag of schema.tags) {
        if (!tag.collection && tag.tag === tagName) {
          if (tag.default && tag.test)
            matchWithTest.push(tag);
          else
            return tag;
        }
      }
      for (const tag of matchWithTest)
        if (tag.test?.test(value))
          return tag;
      const kt = schema.knownTags[tagName];
      if (kt && !kt.collection) {
        schema.tags.push(Object.assign({}, kt, { default: false, test: void 0 }));
        return kt;
      }
      onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, tagName !== "tag:yaml.org,2002:str");
      return schema[identity.SCALAR];
    }
    function findScalarTagByTest({ atKey, directives, schema }, value, token, onError) {
      const tag = schema.tags.find((tag2) => (tag2.default === true || atKey && tag2.default === "key") && tag2.test?.test(value)) || schema[identity.SCALAR];
      if (schema.compat) {
        const compat = schema.compat.find((tag2) => tag2.default && tag2.test?.test(value)) ?? schema[identity.SCALAR];
        if (tag.tag !== compat.tag) {
          const ts = directives.tagString(tag.tag);
          const cs = directives.tagString(compat.tag);
          const msg = `Value may be parsed as either ${ts} or ${cs}`;
          onError(token, "TAG_RESOLVE_FAILED", msg, true);
        }
      }
      return tag;
    }
    exports2.composeScalar = composeScalar;
  }
});

// node_modules/yaml/dist/compose/util-empty-scalar-position.js
var require_util_empty_scalar_position = __commonJS({
  "node_modules/yaml/dist/compose/util-empty-scalar-position.js"(exports2) {
    "use strict";
    function emptyScalarPosition(offset, before, pos) {
      if (before) {
        pos ?? (pos = before.length);
        for (let i = pos - 1; i >= 0; --i) {
          let st = before[i];
          switch (st.type) {
            case "space":
            case "comment":
            case "newline":
              offset -= st.source.length;
              continue;
          }
          st = before[++i];
          while (st?.type === "space") {
            offset += st.source.length;
            st = before[++i];
          }
          break;
        }
      }
      return offset;
    }
    exports2.emptyScalarPosition = emptyScalarPosition;
  }
});

// node_modules/yaml/dist/compose/compose-node.js
var require_compose_node = __commonJS({
  "node_modules/yaml/dist/compose/compose-node.js"(exports2) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var composeCollection = require_compose_collection();
    var composeScalar = require_compose_scalar();
    var resolveEnd = require_resolve_end();
    var utilEmptyScalarPosition = require_util_empty_scalar_position();
    var CN = { composeNode, composeEmptyNode };
    function composeNode(ctx, token, props, onError) {
      const atKey = ctx.atKey;
      const { spaceBefore, comment, anchor, tag } = props;
      let node;
      let isSrcToken = true;
      switch (token.type) {
        case "alias":
          node = composeAlias(ctx, token, onError);
          if (anchor || tag)
            onError(token, "ALIAS_PROPS", "An alias node must not specify any properties");
          break;
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "block-scalar":
          node = composeScalar.composeScalar(ctx, token, tag, onError);
          if (anchor)
            node.anchor = anchor.source.substring(1);
          break;
        case "block-map":
        case "block-seq":
        case "flow-collection":
          try {
            node = composeCollection.composeCollection(CN, ctx, token, props, onError);
            if (anchor)
              node.anchor = anchor.source.substring(1);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            onError(token, "RESOURCE_EXHAUSTION", message);
          }
          break;
        default: {
          const message = token.type === "error" ? token.message : `Unsupported token (type: ${token.type})`;
          onError(token, "UNEXPECTED_TOKEN", message);
          isSrcToken = false;
        }
      }
      node ?? (node = composeEmptyNode(ctx, token.offset, void 0, null, props, onError));
      if (anchor && node.anchor === "")
        onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      if (atKey && ctx.options.stringKeys && (!identity.isScalar(node) || typeof node.value !== "string" || node.tag && node.tag !== "tag:yaml.org,2002:str")) {
        const msg = "With stringKeys, all keys must be strings";
        onError(tag ?? token, "NON_STRING_KEY", msg);
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        if (token.type === "scalar" && token.source === "")
          node.comment = comment;
        else
          node.commentBefore = comment;
      }
      if (ctx.options.keepSourceTokens && isSrcToken)
        node.srcToken = token;
      return node;
    }
    function composeEmptyNode(ctx, offset, before, pos, { spaceBefore, comment, anchor, tag, end }, onError) {
      const token = {
        type: "scalar",
        offset: utilEmptyScalarPosition.emptyScalarPosition(offset, before, pos),
        indent: -1,
        source: ""
      };
      const node = composeScalar.composeScalar(ctx, token, tag, onError);
      if (anchor) {
        node.anchor = anchor.source.substring(1);
        if (node.anchor === "")
          onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        node.comment = comment;
        node.range[2] = end;
      }
      return node;
    }
    function composeAlias({ options }, { offset, source, end }, onError) {
      const alias = new Alias.Alias(source.substring(1));
      if (alias.source === "")
        onError(offset, "BAD_ALIAS", "Alias cannot be an empty string");
      if (alias.source.endsWith(":"))
        onError(offset + source.length - 1, "BAD_ALIAS", "Alias ending in : is ambiguous", true);
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, options.strict, onError);
      alias.range = [offset, valueEnd, re.offset];
      if (re.comment)
        alias.comment = re.comment;
      return alias;
    }
    exports2.composeEmptyNode = composeEmptyNode;
    exports2.composeNode = composeNode;
  }
});

// node_modules/yaml/dist/compose/compose-doc.js
var require_compose_doc = __commonJS({
  "node_modules/yaml/dist/compose/compose-doc.js"(exports2) {
    "use strict";
    var Document = require_Document();
    var composeNode = require_compose_node();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    function composeDoc(options, directives, { offset, start: start2, value, end }, onError) {
      const opts = Object.assign({ _directives: directives }, options);
      const doc = new Document.Document(void 0, opts);
      const ctx = {
        atKey: false,
        atRoot: true,
        directives: doc.directives,
        options: doc.options,
        schema: doc.schema
      };
      const props = resolveProps.resolveProps(start2, {
        indicator: "doc-start",
        next: value ?? end?.[0],
        offset,
        onError,
        parentIndent: 0,
        startOnNewline: true
      });
      if (props.found) {
        doc.directives.docStart = true;
        if (value && (value.type === "block-map" || value.type === "block-seq") && !props.hasNewline)
          onError(props.end, "MISSING_CHAR", "Block collection cannot start on same line with directives-end marker");
      }
      doc.contents = value ? composeNode.composeNode(ctx, value, props, onError) : composeNode.composeEmptyNode(ctx, props.end, start2, null, props, onError);
      const contentEnd = doc.contents.range[2];
      const re = resolveEnd.resolveEnd(end, contentEnd, false, onError);
      if (re.comment)
        doc.comment = re.comment;
      doc.range = [offset, contentEnd, re.offset];
      return doc;
    }
    exports2.composeDoc = composeDoc;
  }
});

// node_modules/yaml/dist/compose/composer.js
var require_composer = __commonJS({
  "node_modules/yaml/dist/compose/composer.js"(exports2) {
    "use strict";
    var node_process = require("process");
    var directives = require_directives();
    var Document = require_Document();
    var errors = require_errors();
    var identity = require_identity();
    var composeDoc = require_compose_doc();
    var resolveEnd = require_resolve_end();
    function getErrorPos(src) {
      if (typeof src === "number")
        return [src, src + 1];
      if (Array.isArray(src))
        return src.length === 2 ? src : [src[0], src[1]];
      const { offset, source } = src;
      return [offset, offset + (typeof source === "string" ? source.length : 1)];
    }
    function parsePrelude(prelude) {
      let comment = "";
      let atComment = false;
      let afterEmptyLine = false;
      for (let i = 0; i < prelude.length; ++i) {
        const source = prelude[i];
        switch (source[0]) {
          case "#":
            comment += (comment === "" ? "" : afterEmptyLine ? "\n\n" : "\n") + (source.substring(1) || " ");
            atComment = true;
            afterEmptyLine = false;
            break;
          case "%":
            if (prelude[i + 1]?.[0] !== "#")
              i += 1;
            atComment = false;
            break;
          default:
            if (!atComment)
              afterEmptyLine = true;
            atComment = false;
        }
      }
      return { comment, afterEmptyLine };
    }
    var Composer = class {
      constructor(options = {}) {
        this.doc = null;
        this.atDirectives = false;
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
        this.onError = (source, code, message, warning) => {
          const pos = getErrorPos(source);
          if (warning)
            this.warnings.push(new errors.YAMLWarning(pos, code, message));
          else
            this.errors.push(new errors.YAMLParseError(pos, code, message));
        };
        this.directives = new directives.Directives({ version: options.version || "1.2" });
        this.options = options;
      }
      decorate(doc, afterDoc) {
        const { comment, afterEmptyLine } = parsePrelude(this.prelude);
        if (comment) {
          const dc = doc.contents;
          if (afterDoc) {
            doc.comment = doc.comment ? `${doc.comment}
${comment}` : comment;
          } else if (afterEmptyLine || doc.directives.docStart || !dc) {
            doc.commentBefore = comment;
          } else if (identity.isCollection(dc) && !dc.flow && dc.items.length > 0) {
            let it = dc.items[0];
            if (identity.isPair(it))
              it = it.key;
            const cb = it.commentBefore;
            it.commentBefore = cb ? `${comment}
${cb}` : comment;
          } else {
            const cb = dc.commentBefore;
            dc.commentBefore = cb ? `${comment}
${cb}` : comment;
          }
        }
        if (afterDoc) {
          for (let i = 0; i < this.errors.length; ++i)
            doc.errors.push(this.errors[i]);
          for (let i = 0; i < this.warnings.length; ++i)
            doc.warnings.push(this.warnings[i]);
        } else {
          doc.errors = this.errors;
          doc.warnings = this.warnings;
        }
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
      }
      /**
       * Current stream status information.
       *
       * Mostly useful at the end of input for an empty stream.
       */
      streamInfo() {
        return {
          comment: parsePrelude(this.prelude).comment,
          directives: this.directives,
          errors: this.errors,
          warnings: this.warnings
        };
      }
      /**
       * Compose tokens into documents.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *compose(tokens, forceDoc = false, endOffset = -1) {
        for (const token of tokens)
          yield* this.next(token);
        yield* this.end(forceDoc, endOffset);
      }
      /** Advance the composer by one CST token. */
      *next(token) {
        if (node_process.env.LOG_STREAM)
          console.dir(token, { depth: null });
        switch (token.type) {
          case "directive":
            this.directives.add(token.source, (offset, message, warning) => {
              const pos = getErrorPos(token);
              pos[0] += offset;
              this.onError(pos, "BAD_DIRECTIVE", message, warning);
            });
            this.prelude.push(token.source);
            this.atDirectives = true;
            break;
          case "document": {
            const doc = composeDoc.composeDoc(this.options, this.directives, token, this.onError);
            if (this.atDirectives && !doc.directives.docStart)
              this.onError(token, "MISSING_CHAR", "Missing directives-end/doc-start indicator line");
            this.decorate(doc, false);
            if (this.doc)
              yield this.doc;
            this.doc = doc;
            this.atDirectives = false;
            break;
          }
          case "byte-order-mark":
          case "space":
            break;
          case "comment":
          case "newline":
            this.prelude.push(token.source);
            break;
          case "error": {
            const msg = token.source ? `${token.message}: ${JSON.stringify(token.source)}` : token.message;
            const error = new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg);
            if (this.atDirectives || !this.doc)
              this.errors.push(error);
            else
              this.doc.errors.push(error);
            break;
          }
          case "doc-end": {
            if (!this.doc) {
              const msg = "Unexpected doc-end without preceding document";
              this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg));
              break;
            }
            this.doc.directives.docEnd = true;
            const end = resolveEnd.resolveEnd(token.end, token.offset + token.source.length, this.doc.options.strict, this.onError);
            this.decorate(this.doc, true);
            if (end.comment) {
              const dc = this.doc.comment;
              this.doc.comment = dc ? `${dc}
${end.comment}` : end.comment;
            }
            this.doc.range[2] = end.offset;
            break;
          }
          default:
            this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", `Unsupported token ${token.type}`));
        }
      }
      /**
       * Call at end of input to yield any remaining document.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *end(forceDoc = false, endOffset = -1) {
        if (this.doc) {
          this.decorate(this.doc, true);
          yield this.doc;
          this.doc = null;
        } else if (forceDoc) {
          const opts = Object.assign({ _directives: this.directives }, this.options);
          const doc = new Document.Document(void 0, opts);
          if (this.atDirectives)
            this.onError(endOffset, "MISSING_CHAR", "Missing directives-end indicator line");
          doc.range = [0, endOffset, endOffset];
          this.decorate(doc, false);
          yield doc;
        }
      }
    };
    exports2.Composer = Composer;
  }
});

// node_modules/yaml/dist/parse/cst-scalar.js
var require_cst_scalar = __commonJS({
  "node_modules/yaml/dist/parse/cst-scalar.js"(exports2) {
    "use strict";
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    var errors = require_errors();
    var stringifyString = require_stringifyString();
    function resolveAsScalar(token, strict = true, onError) {
      if (token) {
        const _onError = (pos, code, message) => {
          const offset = typeof pos === "number" ? pos : Array.isArray(pos) ? pos[0] : pos.offset;
          if (onError)
            onError(offset, code, message);
          else
            throw new errors.YAMLParseError([offset, offset + 1], code, message);
        };
        switch (token.type) {
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return resolveFlowScalar.resolveFlowScalar(token, strict, _onError);
          case "block-scalar":
            return resolveBlockScalar.resolveBlockScalar({ options: { strict } }, token, _onError);
        }
      }
      return null;
    }
    function createScalarToken(value, context) {
      const { implicitKey = false, indent, inFlow = false, offset = -1, type = "PLAIN" } = context;
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey,
        indent: indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      const end = context.end ?? [
        { type: "newline", offset: -1, indent, source: "\n" }
      ];
      switch (source[0]) {
        case "|":
        case ">": {
          const he = source.indexOf("\n");
          const head = source.substring(0, he);
          const body = source.substring(he + 1) + "\n";
          const props = [
            { type: "block-scalar-header", offset, indent, source: head }
          ];
          if (!addEndtoBlockProps(props, end))
            props.push({ type: "newline", offset: -1, indent, source: "\n" });
          return { type: "block-scalar", offset, indent, props, source: body };
        }
        case '"':
          return { type: "double-quoted-scalar", offset, indent, source, end };
        case "'":
          return { type: "single-quoted-scalar", offset, indent, source, end };
        default:
          return { type: "scalar", offset, indent, source, end };
      }
    }
    function setScalarValue(token, value, context = {}) {
      let { afterKey = false, implicitKey = false, inFlow = false, type } = context;
      let indent = "indent" in token ? token.indent : null;
      if (afterKey && typeof indent === "number")
        indent += 2;
      if (!type)
        switch (token.type) {
          case "single-quoted-scalar":
            type = "QUOTE_SINGLE";
            break;
          case "double-quoted-scalar":
            type = "QUOTE_DOUBLE";
            break;
          case "block-scalar": {
            const header = token.props[0];
            if (header.type !== "block-scalar-header")
              throw new Error("Invalid block scalar header");
            type = header.source[0] === ">" ? "BLOCK_FOLDED" : "BLOCK_LITERAL";
            break;
          }
          default:
            type = "PLAIN";
        }
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey: implicitKey || indent === null,
        indent: indent !== null && indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      switch (source[0]) {
        case "|":
        case ">":
          setBlockScalarValue(token, source);
          break;
        case '"':
          setFlowScalarValue(token, source, "double-quoted-scalar");
          break;
        case "'":
          setFlowScalarValue(token, source, "single-quoted-scalar");
          break;
        default:
          setFlowScalarValue(token, source, "scalar");
      }
    }
    function setBlockScalarValue(token, source) {
      const he = source.indexOf("\n");
      const head = source.substring(0, he);
      const body = source.substring(he + 1) + "\n";
      if (token.type === "block-scalar") {
        const header = token.props[0];
        if (header.type !== "block-scalar-header")
          throw new Error("Invalid block scalar header");
        header.source = head;
        token.source = body;
      } else {
        const { offset } = token;
        const indent = "indent" in token ? token.indent : -1;
        const props = [
          { type: "block-scalar-header", offset, indent, source: head }
        ];
        if (!addEndtoBlockProps(props, "end" in token ? token.end : void 0))
          props.push({ type: "newline", offset: -1, indent, source: "\n" });
        for (const key2 of Object.keys(token))
          if (key2 !== "type" && key2 !== "offset")
            delete token[key2];
        Object.assign(token, { type: "block-scalar", indent, props, source: body });
      }
    }
    function addEndtoBlockProps(props, end) {
      if (end)
        for (const st of end)
          switch (st.type) {
            case "space":
            case "comment":
              props.push(st);
              break;
            case "newline":
              props.push(st);
              return true;
          }
      return false;
    }
    function setFlowScalarValue(token, source, type) {
      switch (token.type) {
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          token.type = type;
          token.source = source;
          break;
        case "block-scalar": {
          const end = token.props.slice(1);
          let oa = source.length;
          if (token.props[0].type === "block-scalar-header")
            oa -= token.props[0].source.length;
          for (const tok of end)
            tok.offset += oa;
          delete token.props;
          Object.assign(token, { type, source, end });
          break;
        }
        case "block-map":
        case "block-seq": {
          const offset = token.offset + source.length;
          const nl = { type: "newline", offset, indent: token.indent, source: "\n" };
          delete token.items;
          Object.assign(token, { type, source, end: [nl] });
          break;
        }
        default: {
          const indent = "indent" in token ? token.indent : -1;
          const end = "end" in token && Array.isArray(token.end) ? token.end.filter((st) => st.type === "space" || st.type === "comment" || st.type === "newline") : [];
          for (const key2 of Object.keys(token))
            if (key2 !== "type" && key2 !== "offset")
              delete token[key2];
          Object.assign(token, { type, indent, source, end });
        }
      }
    }
    exports2.createScalarToken = createScalarToken;
    exports2.resolveAsScalar = resolveAsScalar;
    exports2.setScalarValue = setScalarValue;
  }
});

// node_modules/yaml/dist/parse/cst-stringify.js
var require_cst_stringify = __commonJS({
  "node_modules/yaml/dist/parse/cst-stringify.js"(exports2) {
    "use strict";
    var stringify4 = (cst) => "type" in cst ? stringifyToken(cst) : stringifyItem(cst);
    function stringifyToken(token) {
      switch (token.type) {
        case "block-scalar": {
          let res = "";
          for (const tok of token.props)
            res += stringifyToken(tok);
          return res + token.source;
        }
        case "block-map":
        case "block-seq": {
          let res = "";
          for (const item of token.items)
            res += stringifyItem(item);
          return res;
        }
        case "flow-collection": {
          let res = token.start.source;
          for (const item of token.items)
            res += stringifyItem(item);
          for (const st of token.end)
            res += st.source;
          return res;
        }
        case "document": {
          let res = stringifyItem(token);
          if (token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
        default: {
          let res = token.source;
          if ("end" in token && token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
      }
    }
    function stringifyItem({ start: start2, key: key2, sep: sep5, value }) {
      let res = "";
      for (const st of start2)
        res += st.source;
      if (key2)
        res += stringifyToken(key2);
      if (sep5)
        for (const st of sep5)
          res += st.source;
      if (value)
        res += stringifyToken(value);
      return res;
    }
    exports2.stringify = stringify4;
  }
});

// node_modules/yaml/dist/parse/cst-visit.js
var require_cst_visit = __commonJS({
  "node_modules/yaml/dist/parse/cst-visit.js"(exports2) {
    "use strict";
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove item");
    function visit(cst, visitor) {
      if ("type" in cst && cst.type === "document")
        cst = { start: cst.start, value: cst.value };
      _visit(Object.freeze([]), cst, visitor);
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP;
    visit.REMOVE = REMOVE;
    visit.itemAtPath = (cst, path) => {
      let item = cst;
      for (const [field2, index] of path) {
        const tok = item?.[field2];
        if (tok && "items" in tok) {
          item = tok.items[index];
        } else
          return void 0;
      }
      return item;
    };
    visit.parentCollection = (cst, path) => {
      const parent = visit.itemAtPath(cst, path.slice(0, -1));
      const field2 = path[path.length - 1][0];
      const coll = parent?.[field2];
      if (coll && "items" in coll)
        return coll;
      throw new Error("Parent collection not found");
    };
    function _visit(path, item, visitor) {
      let ctrl = visitor(item, path);
      if (typeof ctrl === "symbol")
        return ctrl;
      for (const field2 of ["key", "value"]) {
        const token = item[field2];
        if (token && "items" in token) {
          for (let i = 0; i < token.items.length; ++i) {
            const ci = _visit(Object.freeze(path.concat([[field2, i]])), token.items[i], visitor);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              token.items.splice(i, 1);
              i -= 1;
            }
          }
          if (typeof ctrl === "function" && field2 === "key")
            ctrl = ctrl(item, path);
        }
      }
      return typeof ctrl === "function" ? ctrl(item, path) : ctrl;
    }
    exports2.visit = visit;
  }
});

// node_modules/yaml/dist/parse/cst.js
var require_cst = __commonJS({
  "node_modules/yaml/dist/parse/cst.js"(exports2) {
    "use strict";
    var cstScalar = require_cst_scalar();
    var cstStringify = require_cst_stringify();
    var cstVisit = require_cst_visit();
    var BOM = "\uFEFF";
    var DOCUMENT = "";
    var FLOW_END = "";
    var SCALAR = "";
    var isCollection = (token) => !!token && "items" in token;
    var isScalar5 = (token) => !!token && (token.type === "scalar" || token.type === "single-quoted-scalar" || token.type === "double-quoted-scalar" || token.type === "block-scalar");
    function prettyToken(token) {
      switch (token) {
        case BOM:
          return "<BOM>";
        case DOCUMENT:
          return "<DOC>";
        case FLOW_END:
          return "<FLOW_END>";
        case SCALAR:
          return "<SCALAR>";
        default:
          return JSON.stringify(token);
      }
    }
    function tokenType(source) {
      switch (source) {
        case BOM:
          return "byte-order-mark";
        case DOCUMENT:
          return "doc-mode";
        case FLOW_END:
          return "flow-error-end";
        case SCALAR:
          return "scalar";
        case "---":
          return "doc-start";
        case "...":
          return "doc-end";
        case "":
        case "\n":
        case "\r\n":
          return "newline";
        case "-":
          return "seq-item-ind";
        case "?":
          return "explicit-key-ind";
        case ":":
          return "map-value-ind";
        case "{":
          return "flow-map-start";
        case "}":
          return "flow-map-end";
        case "[":
          return "flow-seq-start";
        case "]":
          return "flow-seq-end";
        case ",":
          return "comma";
      }
      switch (source[0]) {
        case " ":
        case "	":
          return "space";
        case "#":
          return "comment";
        case "%":
          return "directive-line";
        case "*":
          return "alias";
        case "&":
          return "anchor";
        case "!":
          return "tag";
        case "'":
          return "single-quoted-scalar";
        case '"':
          return "double-quoted-scalar";
        case "|":
        case ">":
          return "block-scalar-header";
      }
      return null;
    }
    exports2.createScalarToken = cstScalar.createScalarToken;
    exports2.resolveAsScalar = cstScalar.resolveAsScalar;
    exports2.setScalarValue = cstScalar.setScalarValue;
    exports2.stringify = cstStringify.stringify;
    exports2.visit = cstVisit.visit;
    exports2.BOM = BOM;
    exports2.DOCUMENT = DOCUMENT;
    exports2.FLOW_END = FLOW_END;
    exports2.SCALAR = SCALAR;
    exports2.isCollection = isCollection;
    exports2.isScalar = isScalar5;
    exports2.prettyToken = prettyToken;
    exports2.tokenType = tokenType;
  }
});

// node_modules/yaml/dist/parse/lexer.js
var require_lexer = __commonJS({
  "node_modules/yaml/dist/parse/lexer.js"(exports2) {
    "use strict";
    var cst = require_cst();
    function isEmpty(ch) {
      switch (ch) {
        case void 0:
        case " ":
        case "\n":
        case "\r":
        case "	":
          return true;
        default:
          return false;
      }
    }
    var hexDigits = new Set("0123456789ABCDEFabcdef");
    var tagChars = new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-#;/?:@&=+$_.!~*'()");
    var flowIndicatorChars = new Set(",[]{}");
    var invalidAnchorChars = new Set(" ,[]{}\n\r	");
    var isNotAnchorChar = (ch) => !ch || invalidAnchorChars.has(ch);
    var Lexer = class {
      constructor() {
        this.atEnd = false;
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        this.buffer = "";
        this.flowKey = false;
        this.flowLevel = 0;
        this.indentNext = 0;
        this.indentValue = 0;
        this.lineEndPos = null;
        this.next = null;
        this.pos = 0;
      }
      /**
       * Generate YAML tokens from the `source` string. If `incomplete`,
       * a part of the last line may be left as a buffer for the next call.
       *
       * @returns A generator of lexical tokens
       */
      *lex(source, incomplete = false) {
        if (source) {
          if (typeof source !== "string")
            throw TypeError("source is not a string");
          this.buffer = this.buffer ? this.buffer + source : source;
          this.lineEndPos = null;
        }
        this.atEnd = !incomplete;
        let next = this.next ?? "stream";
        while (next && (incomplete || this.hasChars(1)))
          next = yield* this.parseNext(next);
      }
      atLineEnd() {
        let i = this.pos;
        let ch = this.buffer[i];
        while (ch === " " || ch === "	")
          ch = this.buffer[++i];
        if (!ch || ch === "#" || ch === "\n")
          return true;
        if (ch === "\r")
          return this.buffer[i + 1] === "\n";
        return false;
      }
      charAt(n) {
        return this.buffer[this.pos + n];
      }
      continueScalar(offset) {
        let ch = this.buffer[offset];
        if (this.indentNext > 0) {
          let indent = 0;
          while (ch === " ")
            ch = this.buffer[++indent + offset];
          if (ch === "\r") {
            const next = this.buffer[indent + offset + 1];
            if (next === "\n" || !next && !this.atEnd)
              return offset + indent + 1;
          }
          return ch === "\n" || indent >= this.indentNext || !ch && !this.atEnd ? offset + indent : -1;
        }
        if (ch === "-" || ch === ".") {
          const dt = this.buffer.substr(offset, 3);
          if ((dt === "---" || dt === "...") && isEmpty(this.buffer[offset + 3]))
            return -1;
        }
        return offset;
      }
      getLine() {
        let end = this.lineEndPos;
        if (typeof end !== "number" || end !== -1 && end < this.pos) {
          end = this.buffer.indexOf("\n", this.pos);
          this.lineEndPos = end;
        }
        if (end === -1)
          return this.atEnd ? this.buffer.substring(this.pos) : null;
        if (this.buffer[end - 1] === "\r")
          end -= 1;
        return this.buffer.substring(this.pos, end);
      }
      hasChars(n) {
        return this.pos + n <= this.buffer.length;
      }
      setNext(state) {
        this.buffer = this.buffer.substring(this.pos);
        this.pos = 0;
        this.lineEndPos = null;
        this.next = state;
        return null;
      }
      peek(n) {
        return this.buffer.substr(this.pos, n);
      }
      *parseNext(next) {
        switch (next) {
          case "stream":
            return yield* this.parseStream();
          case "line-start":
            return yield* this.parseLineStart();
          case "block-start":
            return yield* this.parseBlockStart();
          case "doc":
            return yield* this.parseDocument();
          case "flow":
            return yield* this.parseFlowCollection();
          case "quoted-scalar":
            return yield* this.parseQuotedScalar();
          case "block-scalar":
            return yield* this.parseBlockScalar();
          case "plain-scalar":
            return yield* this.parsePlainScalar();
        }
      }
      *parseStream() {
        let line = this.getLine();
        if (line === null)
          return this.setNext("stream");
        if (line[0] === cst.BOM) {
          yield* this.pushCount(1);
          line = line.substring(1);
        }
        if (line[0] === "%") {
          let dirEnd = line.length;
          let cs = line.indexOf("#");
          while (cs !== -1) {
            const ch = line[cs - 1];
            if (ch === " " || ch === "	") {
              dirEnd = cs - 1;
              break;
            } else {
              cs = line.indexOf("#", cs + 1);
            }
          }
          while (true) {
            const ch = line[dirEnd - 1];
            if (ch === " " || ch === "	")
              dirEnd -= 1;
            else
              break;
          }
          const n = (yield* this.pushCount(dirEnd)) + (yield* this.pushSpaces(true));
          yield* this.pushCount(line.length - n);
          this.pushNewline();
          return "stream";
        }
        if (this.atLineEnd()) {
          const sp = yield* this.pushSpaces(true);
          yield* this.pushCount(line.length - sp);
          yield* this.pushNewline();
          return "stream";
        }
        yield cst.DOCUMENT;
        return yield* this.parseLineStart();
      }
      *parseLineStart() {
        const ch = this.charAt(0);
        if (!ch && !this.atEnd)
          return this.setNext("line-start");
        if (ch === "-" || ch === ".") {
          if (!this.atEnd && !this.hasChars(4))
            return this.setNext("line-start");
          const s = this.peek(3);
          if ((s === "---" || s === "...") && isEmpty(this.charAt(3))) {
            yield* this.pushCount(3);
            this.indentValue = 0;
            this.indentNext = 0;
            return s === "---" ? "doc" : "stream";
          }
        }
        this.indentValue = yield* this.pushSpaces(false);
        if (this.indentNext > this.indentValue && !isEmpty(this.charAt(1)))
          this.indentNext = this.indentValue;
        return yield* this.parseBlockStart();
      }
      *parseBlockStart() {
        const [ch0, ch1] = this.peek(2);
        if (!ch1 && !this.atEnd)
          return this.setNext("block-start");
        if ((ch0 === "-" || ch0 === "?" || ch0 === ":") && isEmpty(ch1)) {
          const n = (yield* this.pushCount(1)) + (yield* this.pushSpaces(true));
          this.indentNext = this.indentValue + 1;
          this.indentValue += n;
          return "block-start";
        }
        return "doc";
      }
      *parseDocument() {
        yield* this.pushSpaces(true);
        const line = this.getLine();
        if (line === null)
          return this.setNext("doc");
        let n = yield* this.pushIndicators();
        switch (line[n]) {
          case "#":
            yield* this.pushCount(line.length - n);
          // fallthrough
          case void 0:
            yield* this.pushNewline();
            return yield* this.parseLineStart();
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel = 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            return "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "doc";
          case '"':
          case "'":
            return yield* this.parseQuotedScalar();
          case "|":
          case ">":
            n += yield* this.parseBlockScalarHeader();
            n += yield* this.pushSpaces(true);
            yield* this.pushCount(line.length - n);
            yield* this.pushNewline();
            return yield* this.parseBlockScalar();
          default:
            return yield* this.parsePlainScalar();
        }
      }
      *parseFlowCollection() {
        let nl, sp;
        let indent = -1;
        do {
          nl = yield* this.pushNewline();
          if (nl > 0) {
            sp = yield* this.pushSpaces(false);
            this.indentValue = indent = sp;
          } else {
            sp = 0;
          }
          sp += yield* this.pushSpaces(true);
        } while (nl + sp > 0);
        const line = this.getLine();
        if (line === null)
          return this.setNext("flow");
        if (indent !== -1 && indent < this.indentNext && line[0] !== "#" || indent === 0 && (line.startsWith("---") || line.startsWith("...")) && isEmpty(line[3])) {
          const atFlowEndMarker = indent === this.indentNext - 1 && this.flowLevel === 1 && (line[0] === "]" || line[0] === "}");
          if (!atFlowEndMarker) {
            this.flowLevel = 0;
            yield cst.FLOW_END;
            return yield* this.parseLineStart();
          }
        }
        let n = 0;
        while (line[n] === ",") {
          n += yield* this.pushCount(1);
          n += yield* this.pushSpaces(true);
          this.flowKey = false;
        }
        n += yield* this.pushIndicators();
        switch (line[n]) {
          case void 0:
            return "flow";
          case "#":
            yield* this.pushCount(line.length - n);
            return "flow";
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel += 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            this.flowKey = true;
            this.flowLevel -= 1;
            return this.flowLevel ? "flow" : "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "flow";
          case '"':
          case "'":
            this.flowKey = true;
            return yield* this.parseQuotedScalar();
          case ":": {
            const next = this.charAt(1);
            if (this.flowKey || isEmpty(next) || next === ",") {
              this.flowKey = false;
              yield* this.pushCount(1);
              yield* this.pushSpaces(true);
              return "flow";
            }
          }
          // fallthrough
          default:
            this.flowKey = false;
            return yield* this.parsePlainScalar();
        }
      }
      *parseQuotedScalar() {
        const quote = this.charAt(0);
        let end = this.buffer.indexOf(quote, this.pos + 1);
        if (quote === "'") {
          while (end !== -1 && this.buffer[end + 1] === "'")
            end = this.buffer.indexOf("'", end + 2);
        } else {
          while (end !== -1) {
            let n = 0;
            while (this.buffer[end - 1 - n] === "\\")
              n += 1;
            if (n % 2 === 0)
              break;
            end = this.buffer.indexOf('"', end + 1);
          }
        }
        const qb = this.buffer.substring(0, end);
        let nl = qb.indexOf("\n", this.pos);
        if (nl !== -1) {
          while (nl !== -1) {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = qb.indexOf("\n", cs);
          }
          if (nl !== -1) {
            end = nl - (qb[nl - 1] === "\r" ? 2 : 1);
          }
        }
        if (end === -1) {
          if (!this.atEnd)
            return this.setNext("quoted-scalar");
          end = this.buffer.length;
        }
        yield* this.pushToIndex(end + 1, false);
        return this.flowLevel ? "flow" : "doc";
      }
      *parseBlockScalarHeader() {
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        let i = this.pos;
        while (true) {
          const ch = this.buffer[++i];
          if (ch === "+")
            this.blockScalarKeep = true;
          else if (ch > "0" && ch <= "9")
            this.blockScalarIndent = Number(ch) - 1;
          else if (ch !== "-")
            break;
        }
        return yield* this.pushUntil((ch) => isEmpty(ch) || ch === "#");
      }
      *parseBlockScalar() {
        let nl = this.pos - 1;
        let indent = 0;
        let ch;
        loop: for (let i2 = this.pos; ch = this.buffer[i2]; ++i2) {
          switch (ch) {
            case " ":
              indent += 1;
              break;
            case "\n":
              nl = i2;
              indent = 0;
              break;
            case "\r": {
              const next = this.buffer[i2 + 1];
              if (!next && !this.atEnd)
                return this.setNext("block-scalar");
              if (next === "\n")
                break;
            }
            // fallthrough
            default:
              break loop;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("block-scalar");
        if (indent >= this.indentNext) {
          if (this.blockScalarIndent === -1)
            this.indentNext = indent;
          else {
            this.indentNext = this.blockScalarIndent + (this.indentNext === 0 ? 1 : this.indentNext);
          }
          do {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = this.buffer.indexOf("\n", cs);
          } while (nl !== -1);
          if (nl === -1) {
            if (!this.atEnd)
              return this.setNext("block-scalar");
            nl = this.buffer.length;
          }
        }
        let i = nl + 1;
        ch = this.buffer[i];
        while (ch === " ")
          ch = this.buffer[++i];
        if (ch === "	") {
          while (ch === "	" || ch === " " || ch === "\r" || ch === "\n")
            ch = this.buffer[++i];
          nl = i - 1;
        } else if (!this.blockScalarKeep) {
          do {
            let i2 = nl - 1;
            let ch2 = this.buffer[i2];
            if (ch2 === "\r")
              ch2 = this.buffer[--i2];
            const lastChar = i2;
            while (ch2 === " ")
              ch2 = this.buffer[--i2];
            if (ch2 === "\n" && i2 >= this.pos && i2 + 1 + indent > lastChar)
              nl = i2;
            else
              break;
          } while (true);
        }
        yield cst.SCALAR;
        yield* this.pushToIndex(nl + 1, true);
        return yield* this.parseLineStart();
      }
      *parsePlainScalar() {
        const inFlow = this.flowLevel > 0;
        let end = this.pos - 1;
        let i = this.pos - 1;
        let ch;
        while (ch = this.buffer[++i]) {
          if (ch === ":") {
            const next = this.buffer[i + 1];
            if (isEmpty(next) || inFlow && flowIndicatorChars.has(next))
              break;
            end = i;
          } else if (isEmpty(ch)) {
            let next = this.buffer[i + 1];
            if (ch === "\r") {
              if (next === "\n") {
                i += 1;
                ch = "\n";
                next = this.buffer[i + 1];
              } else
                end = i;
            }
            if (next === "#" || inFlow && flowIndicatorChars.has(next))
              break;
            if (ch === "\n") {
              const cs = this.continueScalar(i + 1);
              if (cs === -1)
                break;
              i = Math.max(i, cs - 2);
            }
          } else {
            if (inFlow && flowIndicatorChars.has(ch))
              break;
            end = i;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("plain-scalar");
        yield cst.SCALAR;
        yield* this.pushToIndex(end + 1, true);
        return inFlow ? "flow" : "doc";
      }
      *pushCount(n) {
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos += n;
          return n;
        }
        return 0;
      }
      *pushToIndex(i, allowEmpty) {
        const s = this.buffer.slice(this.pos, i);
        if (s) {
          yield s;
          this.pos += s.length;
          return s.length;
        } else if (allowEmpty)
          yield "";
        return 0;
      }
      *pushIndicators() {
        let n = 0;
        loop: while (true) {
          switch (this.charAt(0)) {
            case "!":
              n += yield* this.pushTag();
              n += yield* this.pushSpaces(true);
              continue loop;
            case "&":
              n += yield* this.pushUntil(isNotAnchorChar);
              n += yield* this.pushSpaces(true);
              continue loop;
            case "-":
            // this is an error
            case "?":
            // this is an error outside flow collections
            case ":": {
              const inFlow = this.flowLevel > 0;
              const ch1 = this.charAt(1);
              if (isEmpty(ch1) || inFlow && flowIndicatorChars.has(ch1)) {
                if (!inFlow)
                  this.indentNext = this.indentValue + 1;
                else if (this.flowKey)
                  this.flowKey = false;
                n += yield* this.pushCount(1);
                n += yield* this.pushSpaces(true);
                continue loop;
              }
            }
          }
          break loop;
        }
        return n;
      }
      *pushTag() {
        if (this.charAt(1) === "<") {
          let i = this.pos + 2;
          let ch = this.buffer[i];
          while (!isEmpty(ch) && ch !== ">")
            ch = this.buffer[++i];
          return yield* this.pushToIndex(ch === ">" ? i + 1 : i, false);
        } else {
          let i = this.pos + 1;
          let ch = this.buffer[i];
          while (ch) {
            if (tagChars.has(ch))
              ch = this.buffer[++i];
            else if (ch === "%" && hexDigits.has(this.buffer[i + 1]) && hexDigits.has(this.buffer[i + 2])) {
              ch = this.buffer[i += 3];
            } else
              break;
          }
          return yield* this.pushToIndex(i, false);
        }
      }
      *pushNewline() {
        const ch = this.buffer[this.pos];
        if (ch === "\n")
          return yield* this.pushCount(1);
        else if (ch === "\r" && this.charAt(1) === "\n")
          return yield* this.pushCount(2);
        else
          return 0;
      }
      *pushSpaces(allowTabs) {
        let i = this.pos - 1;
        let ch;
        do {
          ch = this.buffer[++i];
        } while (ch === " " || allowTabs && ch === "	");
        const n = i - this.pos;
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos = i;
        }
        return n;
      }
      *pushUntil(test) {
        let i = this.pos;
        let ch = this.buffer[i];
        while (!test(ch))
          ch = this.buffer[++i];
        return yield* this.pushToIndex(i, false);
      }
    };
    exports2.Lexer = Lexer;
  }
});

// node_modules/yaml/dist/parse/line-counter.js
var require_line_counter = __commonJS({
  "node_modules/yaml/dist/parse/line-counter.js"(exports2) {
    "use strict";
    var LineCounter5 = class {
      constructor() {
        this.lineStarts = [];
        this.addNewLine = (offset) => this.lineStarts.push(offset);
        this.linePos = (offset) => {
          let low = 0;
          let high = this.lineStarts.length;
          while (low < high) {
            const mid = low + high >> 1;
            if (this.lineStarts[mid] < offset)
              low = mid + 1;
            else
              high = mid;
          }
          if (this.lineStarts[low] === offset)
            return { line: low + 1, col: 1 };
          if (low === 0)
            return { line: 0, col: offset };
          const start2 = this.lineStarts[low - 1];
          return { line: low, col: offset - start2 + 1 };
        };
      }
    };
    exports2.LineCounter = LineCounter5;
  }
});

// node_modules/yaml/dist/parse/parser.js
var require_parser = __commonJS({
  "node_modules/yaml/dist/parse/parser.js"(exports2) {
    "use strict";
    var node_process = require("process");
    var cst = require_cst();
    var lexer = require_lexer();
    function includesToken(list2, type) {
      for (let i = 0; i < list2.length; ++i)
        if (list2[i].type === type)
          return true;
      return false;
    }
    function findNonEmptyIndex(list2) {
      for (let i = 0; i < list2.length; ++i) {
        switch (list2[i].type) {
          case "space":
          case "comment":
          case "newline":
            break;
          default:
            return i;
        }
      }
      return -1;
    }
    function isFlowToken(token) {
      switch (token?.type) {
        case "alias":
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "flow-collection":
          return true;
        default:
          return false;
      }
    }
    function getPrevProps(parent) {
      switch (parent.type) {
        case "document":
          return parent.start;
        case "block-map": {
          const it = parent.items[parent.items.length - 1];
          return it.sep ?? it.start;
        }
        case "block-seq":
          return parent.items[parent.items.length - 1].start;
        /* istanbul ignore next should not happen */
        default:
          return [];
      }
    }
    function getFirstKeyStartProps(prev) {
      if (prev.length === 0)
        return [];
      let i = prev.length;
      loop: while (--i >= 0) {
        switch (prev[i].type) {
          case "doc-start":
          case "explicit-key-ind":
          case "map-value-ind":
          case "seq-item-ind":
          case "newline":
            break loop;
        }
      }
      while (prev[++i]?.type === "space") {
      }
      return prev.splice(i, prev.length);
    }
    function arrayPushArray(target, source) {
      if (source.length < 1e5)
        Array.prototype.push.apply(target, source);
      else
        for (let i = 0; i < source.length; ++i)
          target.push(source[i]);
    }
    function fixFlowSeqItems(fc) {
      if (fc.start.type === "flow-seq-start") {
        for (const it of fc.items) {
          if (it.sep && !it.value && !includesToken(it.start, "explicit-key-ind") && !includesToken(it.sep, "map-value-ind")) {
            if (it.key)
              it.value = it.key;
            delete it.key;
            if (isFlowToken(it.value)) {
              if (it.value.end)
                arrayPushArray(it.value.end, it.sep);
              else
                it.value.end = it.sep;
            } else
              arrayPushArray(it.start, it.sep);
            delete it.sep;
          }
        }
      }
    }
    var Parser = class {
      /**
       * @param onNewLine - If defined, called separately with the start position of
       *   each new line (in `parse()`, including the start of input).
       */
      constructor(onNewLine) {
        this.atNewLine = true;
        this.atScalar = false;
        this.indent = 0;
        this.offset = 0;
        this.onKeyLine = false;
        this.stack = [];
        this.source = "";
        this.type = "";
        this.lexer = new lexer.Lexer();
        this.onNewLine = onNewLine;
      }
      /**
       * Parse `source` as a YAML stream.
       * If `incomplete`, a part of the last line may be left as a buffer for the next call.
       *
       * Errors are not thrown, but yielded as `{ type: 'error', message }` tokens.
       *
       * @returns A generator of tokens representing each directive, document, and other structure.
       */
      *parse(source, incomplete = false) {
        if (this.onNewLine && this.offset === 0)
          this.onNewLine(0);
        for (const lexeme of this.lexer.lex(source, incomplete))
          yield* this.next(lexeme);
        if (!incomplete)
          yield* this.end();
      }
      /**
       * Advance the parser by the `source` of one lexical token.
       */
      *next(source) {
        this.source = source;
        if (node_process.env.LOG_TOKENS)
          console.log("|", cst.prettyToken(source));
        if (this.atScalar) {
          this.atScalar = false;
          yield* this.step();
          this.offset += source.length;
          return;
        }
        const type = cst.tokenType(source);
        if (!type) {
          const message = `Not a YAML token: ${source}`;
          yield* this.pop({ type: "error", offset: this.offset, message, source });
          this.offset += source.length;
        } else if (type === "scalar") {
          this.atNewLine = false;
          this.atScalar = true;
          this.type = "scalar";
        } else {
          this.type = type;
          yield* this.step();
          switch (type) {
            case "newline":
              this.atNewLine = true;
              this.indent = 0;
              if (this.onNewLine)
                this.onNewLine(this.offset + source.length);
              break;
            case "space":
              if (this.atNewLine && source[0] === " ")
                this.indent += source.length;
              break;
            case "explicit-key-ind":
            case "map-value-ind":
            case "seq-item-ind":
              if (this.atNewLine)
                this.indent += source.length;
              break;
            case "doc-mode":
            case "flow-error-end":
              return;
            default:
              this.atNewLine = false;
          }
          this.offset += source.length;
        }
      }
      /** Call at end of input to push out any remaining constructions */
      *end() {
        while (this.stack.length > 0)
          yield* this.pop();
      }
      get sourceToken() {
        const st = {
          type: this.type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
        return st;
      }
      *step() {
        const top = this.peek(1);
        if (this.type === "doc-end" && top?.type !== "doc-end") {
          while (this.stack.length > 0)
            yield* this.pop();
          this.stack.push({
            type: "doc-end",
            offset: this.offset,
            source: this.source
          });
          return;
        }
        if (!top)
          return yield* this.stream();
        switch (top.type) {
          case "document":
            return yield* this.document(top);
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return yield* this.scalar(top);
          case "block-scalar":
            return yield* this.blockScalar(top);
          case "block-map":
            return yield* this.blockMap(top);
          case "block-seq":
            return yield* this.blockSequence(top);
          case "flow-collection":
            return yield* this.flowCollection(top);
          case "doc-end":
            return yield* this.documentEnd(top);
        }
        yield* this.pop();
      }
      peek(n) {
        return this.stack[this.stack.length - n];
      }
      *pop(error) {
        const token = error ?? this.stack.pop();
        if (!token) {
          const message = "Tried to pop an empty stack";
          yield { type: "error", offset: this.offset, source: "", message };
        } else if (this.stack.length === 0) {
          yield token;
        } else {
          const top = this.peek(1);
          if (token.type === "block-scalar") {
            token.indent = "indent" in top ? top.indent : 0;
          } else if (token.type === "flow-collection" && top.type === "document") {
            token.indent = 0;
          }
          if (token.type === "flow-collection")
            fixFlowSeqItems(token);
          switch (top.type) {
            case "document":
              top.value = token;
              break;
            case "block-scalar":
              top.props.push(token);
              break;
            case "block-map": {
              const it = top.items[top.items.length - 1];
              if (it.value) {
                top.items.push({ start: [], key: token, sep: [] });
                this.onKeyLine = true;
                return;
              } else if (it.sep) {
                it.value = token;
              } else {
                Object.assign(it, { key: token, sep: [] });
                this.onKeyLine = !it.explicitKey;
                return;
              }
              break;
            }
            case "block-seq": {
              const it = top.items[top.items.length - 1];
              if (it.value)
                top.items.push({ start: [], value: token });
              else
                it.value = token;
              break;
            }
            case "flow-collection": {
              const it = top.items[top.items.length - 1];
              if (!it || it.value)
                top.items.push({ start: [], key: token, sep: [] });
              else if (it.sep)
                it.value = token;
              else
                Object.assign(it, { key: token, sep: [] });
              return;
            }
            /* istanbul ignore next should not happen */
            default:
              yield* this.pop();
              yield* this.pop(token);
          }
          if ((top.type === "document" || top.type === "block-map" || top.type === "block-seq") && (token.type === "block-map" || token.type === "block-seq")) {
            const last = token.items[token.items.length - 1];
            if (last && !last.sep && !last.value && last.start.length > 0 && findNonEmptyIndex(last.start) === -1 && (token.indent === 0 || last.start.every((st) => st.type !== "comment" || st.indent < token.indent))) {
              if (top.type === "document")
                top.end = last.start;
              else
                top.items.push({ start: last.start });
              token.items.splice(-1, 1);
            }
          }
        }
      }
      *stream() {
        switch (this.type) {
          case "directive-line":
            yield { type: "directive", offset: this.offset, source: this.source };
            return;
          case "byte-order-mark":
          case "space":
          case "comment":
          case "newline":
            yield this.sourceToken;
            return;
          case "doc-mode":
          case "doc-start": {
            const doc = {
              type: "document",
              offset: this.offset,
              start: []
            };
            if (this.type === "doc-start")
              doc.start.push(this.sourceToken);
            this.stack.push(doc);
            return;
          }
        }
        yield {
          type: "error",
          offset: this.offset,
          message: `Unexpected ${this.type} token in YAML stream`,
          source: this.source
        };
      }
      *document(doc) {
        if (doc.value)
          return yield* this.lineEnd(doc);
        switch (this.type) {
          case "doc-start": {
            if (findNonEmptyIndex(doc.start) !== -1) {
              yield* this.pop();
              yield* this.step();
            } else
              doc.start.push(this.sourceToken);
            return;
          }
          case "anchor":
          case "tag":
          case "space":
          case "comment":
          case "newline":
            doc.start.push(this.sourceToken);
            return;
        }
        const bv = this.startBlockValue(doc);
        if (bv)
          this.stack.push(bv);
        else {
          yield {
            type: "error",
            offset: this.offset,
            message: `Unexpected ${this.type} token in YAML document`,
            source: this.source
          };
        }
      }
      *scalar(scalar) {
        if (this.type === "map-value-ind") {
          const prev = getPrevProps(this.peek(2));
          const start2 = getFirstKeyStartProps(prev);
          let sep5;
          if (scalar.end) {
            sep5 = scalar.end;
            sep5.push(this.sourceToken);
            delete scalar.end;
          } else
            sep5 = [this.sourceToken];
          const map = {
            type: "block-map",
            offset: scalar.offset,
            indent: scalar.indent,
            items: [{ start: start2, key: scalar, sep: sep5 }]
          };
          this.onKeyLine = true;
          this.stack[this.stack.length - 1] = map;
        } else
          yield* this.lineEnd(scalar);
      }
      *blockScalar(scalar) {
        switch (this.type) {
          case "space":
          case "comment":
          case "newline":
            scalar.props.push(this.sourceToken);
            return;
          case "scalar":
            scalar.source = this.source;
            this.atNewLine = true;
            this.indent = 0;
            if (this.onNewLine) {
              let nl = this.source.indexOf("\n") + 1;
              while (nl !== 0) {
                this.onNewLine(this.offset + nl);
                nl = this.source.indexOf("\n", nl) + 1;
              }
            }
            yield* this.pop();
            break;
          /* istanbul ignore next should not happen */
          default:
            yield* this.pop();
            yield* this.step();
        }
      }
      *blockMap(map) {
        const it = map.items[map.items.length - 1];
        switch (this.type) {
          case "newline":
            this.onKeyLine = false;
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              it.start.push(this.sourceToken);
            }
            return;
          case "space":
          case "comment":
            if (it.value) {
              map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              if (this.atIndentedComment(it.start, map.indent)) {
                const prev = map.items[map.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  map.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
        }
        if (this.indent >= map.indent) {
          const atMapIndent = !this.onKeyLine && this.indent === map.indent;
          const atNextItem = atMapIndent && (it.sep || it.explicitKey) && this.type !== "seq-item-ind";
          let start2 = [];
          if (atNextItem && it.sep && !it.value) {
            const nl = [];
            for (let i = 0; i < it.sep.length; ++i) {
              const st = it.sep[i];
              switch (st.type) {
                case "newline":
                  nl.push(i);
                  break;
                case "space":
                  break;
                case "comment":
                  if (st.indent > map.indent)
                    nl.length = 0;
                  break;
                default:
                  nl.length = 0;
              }
            }
            if (nl.length >= 2)
              start2 = it.sep.splice(nl[1]);
          }
          switch (this.type) {
            case "anchor":
            case "tag":
              if (atNextItem || it.value) {
                start2.push(this.sourceToken);
                map.items.push({ start: start2 });
                this.onKeyLine = true;
              } else if (it.sep) {
                it.sep.push(this.sourceToken);
              } else {
                it.start.push(this.sourceToken);
              }
              return;
            case "explicit-key-ind":
              if (!it.sep && !it.explicitKey) {
                it.start.push(this.sourceToken);
                it.explicitKey = true;
              } else if (atNextItem || it.value) {
                start2.push(this.sourceToken);
                map.items.push({ start: start2, explicitKey: true });
              } else {
                this.stack.push({
                  type: "block-map",
                  offset: this.offset,
                  indent: this.indent,
                  items: [{ start: [this.sourceToken], explicitKey: true }]
                });
              }
              this.onKeyLine = true;
              return;
            case "map-value-ind":
              if (it.explicitKey) {
                if (!it.sep) {
                  if (includesToken(it.start, "newline")) {
                    Object.assign(it, { key: null, sep: [this.sourceToken] });
                  } else {
                    const start3 = getFirstKeyStartProps(it.start);
                    this.stack.push({
                      type: "block-map",
                      offset: this.offset,
                      indent: this.indent,
                      items: [{ start: start3, key: null, sep: [this.sourceToken] }]
                    });
                  }
                } else if (it.value) {
                  map.items.push({ start: [], key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: start2, key: null, sep: [this.sourceToken] }]
                  });
                } else if (isFlowToken(it.key) && !includesToken(it.sep, "newline")) {
                  const start3 = getFirstKeyStartProps(it.start);
                  const key2 = it.key;
                  const sep5 = it.sep;
                  sep5.push(this.sourceToken);
                  delete it.key;
                  delete it.sep;
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: start3, key: key2, sep: sep5 }]
                  });
                } else if (start2.length > 0) {
                  it.sep = it.sep.concat(start2, this.sourceToken);
                } else {
                  it.sep.push(this.sourceToken);
                }
              } else {
                if (!it.sep) {
                  Object.assign(it, { key: null, sep: [this.sourceToken] });
                } else if (it.value || atNextItem) {
                  map.items.push({ start: start2, key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: [], key: null, sep: [this.sourceToken] }]
                  });
                } else {
                  it.sep.push(this.sourceToken);
                }
              }
              this.onKeyLine = true;
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs = this.flowScalar(this.type);
              if (atNextItem || it.value) {
                map.items.push({ start: start2, key: fs, sep: [] });
                this.onKeyLine = true;
              } else if (it.sep) {
                this.stack.push(fs);
              } else {
                Object.assign(it, { key: fs, sep: [] });
                this.onKeyLine = true;
              }
              return;
            }
            default: {
              const bv = this.startBlockValue(map);
              if (bv) {
                if (bv.type === "block-seq") {
                  if (!it.explicitKey && it.sep && !includesToken(it.sep, "newline")) {
                    yield* this.pop({
                      type: "error",
                      offset: this.offset,
                      message: "Unexpected block-seq-ind on same line with key",
                      source: this.source
                    });
                    return;
                  }
                } else if (atMapIndent) {
                  map.items.push({ start: start2 });
                }
                this.stack.push(bv);
                return;
              }
            }
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *blockSequence(seq) {
        const it = seq.items[seq.items.length - 1];
        switch (this.type) {
          case "newline":
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                seq.items.push({ start: [this.sourceToken] });
            } else
              it.start.push(this.sourceToken);
            return;
          case "space":
          case "comment":
            if (it.value)
              seq.items.push({ start: [this.sourceToken] });
            else {
              if (this.atIndentedComment(it.start, seq.indent)) {
                const prev = seq.items[seq.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  seq.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
          case "anchor":
          case "tag":
            if (it.value || this.indent <= seq.indent)
              break;
            it.start.push(this.sourceToken);
            return;
          case "seq-item-ind":
            if (this.indent !== seq.indent)
              break;
            if (it.value || includesToken(it.start, "seq-item-ind"))
              seq.items.push({ start: [this.sourceToken] });
            else
              it.start.push(this.sourceToken);
            return;
        }
        if (this.indent > seq.indent) {
          const bv = this.startBlockValue(seq);
          if (bv) {
            this.stack.push(bv);
            return;
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *flowCollection(fc) {
        const it = fc.items[fc.items.length - 1];
        if (this.type === "flow-error-end") {
          let top;
          do {
            yield* this.pop();
            top = this.peek(1);
          } while (top?.type === "flow-collection");
        } else if (fc.end.length === 0) {
          switch (this.type) {
            case "comma":
            case "explicit-key-ind":
              if (!it || it.sep)
                fc.items.push({ start: [this.sourceToken] });
              else
                it.start.push(this.sourceToken);
              return;
            case "map-value-ind":
              if (!it || it.value)
                fc.items.push({ start: [], key: null, sep: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                Object.assign(it, { key: null, sep: [this.sourceToken] });
              return;
            case "space":
            case "comment":
            case "newline":
            case "anchor":
            case "tag":
              if (!it || it.value)
                fc.items.push({ start: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                it.start.push(this.sourceToken);
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs = this.flowScalar(this.type);
              if (!it || it.value)
                fc.items.push({ start: [], key: fs, sep: [] });
              else if (it.sep)
                this.stack.push(fs);
              else
                Object.assign(it, { key: fs, sep: [] });
              return;
            }
            case "flow-map-end":
            case "flow-seq-end":
              fc.end.push(this.sourceToken);
              return;
          }
          const bv = this.startBlockValue(fc);
          if (bv)
            this.stack.push(bv);
          else {
            yield* this.pop();
            yield* this.step();
          }
        } else {
          const parent = this.peek(2);
          if (parent.type === "block-map" && (this.type === "map-value-ind" && parent.indent === fc.indent || this.type === "newline" && !parent.items[parent.items.length - 1].sep)) {
            yield* this.pop();
            yield* this.step();
          } else if (this.type === "map-value-ind" && parent.type !== "flow-collection") {
            const prev = getPrevProps(parent);
            const start2 = getFirstKeyStartProps(prev);
            fixFlowSeqItems(fc);
            const sep5 = fc.end.splice(1, fc.end.length);
            sep5.push(this.sourceToken);
            const map = {
              type: "block-map",
              offset: fc.offset,
              indent: fc.indent,
              items: [{ start: start2, key: fc, sep: sep5 }]
            };
            this.onKeyLine = true;
            this.stack[this.stack.length - 1] = map;
          } else {
            yield* this.lineEnd(fc);
          }
        }
      }
      flowScalar(type) {
        if (this.onNewLine) {
          let nl = this.source.indexOf("\n") + 1;
          while (nl !== 0) {
            this.onNewLine(this.offset + nl);
            nl = this.source.indexOf("\n", nl) + 1;
          }
        }
        return {
          type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
      }
      startBlockValue(parent) {
        switch (this.type) {
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return this.flowScalar(this.type);
          case "block-scalar-header":
            return {
              type: "block-scalar",
              offset: this.offset,
              indent: this.indent,
              props: [this.sourceToken],
              source: ""
            };
          case "flow-map-start":
          case "flow-seq-start":
            return {
              type: "flow-collection",
              offset: this.offset,
              indent: this.indent,
              start: this.sourceToken,
              items: [],
              end: []
            };
          case "seq-item-ind":
            return {
              type: "block-seq",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: [this.sourceToken] }]
            };
          case "explicit-key-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start2 = getFirstKeyStartProps(prev);
            start2.push(this.sourceToken);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: start2, explicitKey: true }]
            };
          }
          case "map-value-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start2 = getFirstKeyStartProps(prev);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: start2, key: null, sep: [this.sourceToken] }]
            };
          }
        }
        return null;
      }
      atIndentedComment(start2, indent) {
        if (this.type !== "comment")
          return false;
        if (this.indent <= indent)
          return false;
        return start2.every((st) => st.type === "newline" || st.type === "space");
      }
      *documentEnd(docEnd) {
        if (this.type !== "doc-mode") {
          if (docEnd.end)
            docEnd.end.push(this.sourceToken);
          else
            docEnd.end = [this.sourceToken];
          if (this.type === "newline")
            yield* this.pop();
        }
      }
      *lineEnd(token) {
        switch (this.type) {
          case "comma":
          case "doc-start":
          case "doc-end":
          case "flow-seq-end":
          case "flow-map-end":
          case "map-value-ind":
            yield* this.pop();
            yield* this.step();
            break;
          case "newline":
            this.onKeyLine = false;
          // fallthrough
          case "space":
          case "comment":
          default:
            if (token.end)
              token.end.push(this.sourceToken);
            else
              token.end = [this.sourceToken];
            if (this.type === "newline")
              yield* this.pop();
        }
      }
    };
    exports2.Parser = Parser;
  }
});

// node_modules/yaml/dist/public-api.js
var require_public_api = __commonJS({
  "node_modules/yaml/dist/public-api.js"(exports2) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var errors = require_errors();
    var log = require_log();
    var identity = require_identity();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    function parseOptions(options) {
      const prettyErrors = options.prettyErrors !== false;
      const lineCounter$1 = options.lineCounter || prettyErrors && new lineCounter.LineCounter() || null;
      return { lineCounter: lineCounter$1, prettyErrors };
    }
    function parseAllDocuments(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      const docs = Array.from(composer$1.compose(parser$1.parse(source)));
      if (prettyErrors && lineCounter2)
        for (const doc of docs) {
          doc.errors.forEach(errors.prettifyError(source, lineCounter2));
          doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
        }
      if (docs.length > 0)
        return docs;
      return Object.assign([], { empty: true }, composer$1.streamInfo());
    }
    function parseDocument6(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      let doc = null;
      for (const _doc of composer$1.compose(parser$1.parse(source), true, source.length)) {
        if (!doc)
          doc = _doc;
        else if (doc.options.logLevel !== "silent") {
          doc.errors.push(new errors.YAMLParseError(_doc.range.slice(0, 2), "MULTIPLE_DOCS", "Source contains multiple documents; please use YAML.parseAllDocuments()"));
          break;
        }
      }
      if (prettyErrors && lineCounter2) {
        doc.errors.forEach(errors.prettifyError(source, lineCounter2));
        doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
      }
      return doc;
    }
    function parse2(src, reviver, options) {
      let _reviver = void 0;
      if (typeof reviver === "function") {
        _reviver = reviver;
      } else if (options === void 0 && reviver && typeof reviver === "object") {
        options = reviver;
      }
      const doc = parseDocument6(src, options);
      if (!doc)
        return null;
      doc.warnings.forEach((warning) => log.warn(doc.options.logLevel, warning));
      if (doc.errors.length > 0) {
        if (doc.options.logLevel !== "silent")
          throw doc.errors[0];
        else
          doc.errors = [];
      }
      return doc.toJS(Object.assign({ reviver: _reviver }, options));
    }
    function stringify4(value, replacer, options) {
      let _replacer = null;
      if (typeof replacer === "function" || Array.isArray(replacer)) {
        _replacer = replacer;
      } else if (options === void 0 && replacer) {
        options = replacer;
      }
      if (typeof options === "string")
        options = options.length;
      if (typeof options === "number") {
        const indent = Math.round(options);
        options = indent < 1 ? void 0 : indent > 8 ? { indent: 8 } : { indent };
      }
      if (value === void 0) {
        const { keepUndefined } = options ?? replacer ?? {};
        if (!keepUndefined)
          return void 0;
      }
      if (identity.isDocument(value) && !_replacer)
        return value.toString(options);
      return new Document.Document(value, _replacer, options).toString(options);
    }
    exports2.parse = parse2;
    exports2.parseAllDocuments = parseAllDocuments;
    exports2.parseDocument = parseDocument6;
    exports2.stringify = stringify4;
  }
});

// node_modules/yaml/dist/index.js
var require_dist = __commonJS({
  "node_modules/yaml/dist/index.js"(exports2) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var Schema = require_Schema();
    var errors = require_errors();
    var Alias = require_Alias();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var cst = require_cst();
    var lexer = require_lexer();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    var publicApi = require_public_api();
    var visit = require_visit();
    exports2.Composer = composer.Composer;
    exports2.Document = Document.Document;
    exports2.Schema = Schema.Schema;
    exports2.YAMLError = errors.YAMLError;
    exports2.YAMLParseError = errors.YAMLParseError;
    exports2.YAMLWarning = errors.YAMLWarning;
    exports2.Alias = Alias.Alias;
    exports2.isAlias = identity.isAlias;
    exports2.isCollection = identity.isCollection;
    exports2.isDocument = identity.isDocument;
    exports2.isMap = identity.isMap;
    exports2.isNode = identity.isNode;
    exports2.isPair = identity.isPair;
    exports2.isScalar = identity.isScalar;
    exports2.isSeq = identity.isSeq;
    exports2.Pair = Pair.Pair;
    exports2.Scalar = Scalar.Scalar;
    exports2.YAMLMap = YAMLMap.YAMLMap;
    exports2.YAMLSeq = YAMLSeq.YAMLSeq;
    exports2.CST = cst;
    exports2.Lexer = lexer.Lexer;
    exports2.LineCounter = lineCounter.LineCounter;
    exports2.Parser = parser.Parser;
    exports2.parse = publicApi.parse;
    exports2.parseAllDocuments = publicApi.parseAllDocuments;
    exports2.parseDocument = publicApi.parseDocument;
    exports2.stringify = publicApi.stringify;
    exports2.visit = visit.visit;
    exports2.visitAsync = visit.visitAsync;
  }
});

// src/plan/parse.ts
function readPlan(path) {
  return parsePlan((0, import_node_fs.readFileSync)(path, "utf8"));
}
function parsePlan(source) {
  const lines = source.replace(/^﻿/, "").split(/\r?\n/);
  const { frontmatter, frontmatterLines, phases, closeIndex } = parseFrontmatter(lines);
  const bodyStartLine = closeIndex + 2;
  const headings = findHeadings(lines, closeIndex + 1);
  const sections = buildSections(headings, lines);
  return {
    lines,
    frontmatter,
    frontmatterLines,
    bodyStartLine,
    phases,
    headings,
    sections,
    bodyPhases: findBodyPhases(sections)
  };
}
function flattenSections(sections) {
  return sections.flatMap((s) => [s, ...flattenSections(s.children)]);
}
function parseFrontmatter(lines) {
  if (lines[0]?.trim() !== "---") {
    throw new PlanParseError("frontmatter ausente: o plano deve come\xE7ar com uma linha '---' seguida do YAML", 1);
  }
  const closeIndex = lines.findIndex((l, i) => i > 0 && (l.trim() === "---" || l.trim() === "..."));
  if (closeIndex < 0) {
    throw new PlanParseError("frontmatter sem fechamento: falta a linha '---' que encerra o YAML", 1);
  }
  const lineCounter = new import_yaml.LineCounter();
  const doc = (0, import_yaml.parseDocument)(lines.slice(1, closeIndex).join("\n"), { lineCounter });
  const fileLine = (offset) => lineCounter.linePos(offset).line + 1;
  const firstError = doc.errors[0];
  if (firstError) {
    const reason = (firstError.message.split("\n")[0] ?? "").replace(/ at line \d+, column \d+:?$/, "");
    throw new PlanParseError(`frontmatter inv\xE1lido: ${reason}`, fileLine(firstError.pos[0]));
  }
  if (!(0, import_yaml.isMap)(doc.contents)) {
    throw new PlanParseError("frontmatter inv\xE1lido: o YAML deve ser um mapeamento (chave: valor)", 2);
  }
  const frontmatter = doc.toJS();
  const frontmatterLines = keyLines(doc.contents.items, fileLine);
  const phasesNode = doc.get("phases", true);
  const phases = (0, import_yaml.isSeq)(phasesNode) ? phasesNode.items.map((item) => toYamlPhase(item, fileLine)) : [];
  return { frontmatter, frontmatterLines, phases, closeIndex };
}
function toYamlPhase(node, fileLine) {
  const line = node.range ? fileLine(node.range[0]) : 0;
  if (!(0, import_yaml.isMap)(node)) return { line, data: {}, isMapping: false, fieldLines: {} };
  return {
    line,
    data: node.toJSON(),
    isMapping: true,
    fieldLines: keyLines(node.items, fileLine)
  };
}
function keyLines(pairs, fileLine) {
  const out = {};
  for (const { key: key2 } of pairs) {
    if ((0, import_yaml.isScalar)(key2) && key2.range) out[String(key2.value)] = fileLine(key2.range[0]);
  }
  return out;
}
function findHeadings(lines, startIndex) {
  const headings = [];
  let fence = null;
  for (let i = startIndex; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const fenceMatch = FENCE.exec(line);
    if (fence) {
      if (fenceMatch?.[1] && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length && line.trim() === fenceMatch[1]) {
        fence = null;
      }
      continue;
    }
    if (fenceMatch?.[1]) {
      fence = fenceMatch[1];
      continue;
    }
    const m = HEADING.exec(line);
    if (m?.[1]) headings.push({ level: m[1].length, text: (m[2] ?? "").trim().replace(/\\#/g, "#"), line: i + 1 });
  }
  return headings;
}
function buildSections(headings, lines) {
  const roots = [];
  const stack = [];
  headings.forEach((h, i) => {
    const next = headings.slice(i + 1).find((o) => o.level <= h.level);
    let endLine = next ? next.line - 1 : lines.length;
    while (endLine > h.line && (lines[endLine - 1] ?? "").trim() === "") endLine--;
    const section = { level: h.level, title: h.text, line: h.line, endLine, children: [] };
    while (stack.length && (stack[stack.length - 1]?.level ?? 0) >= h.level) stack.pop();
    const parent = stack[stack.length - 1];
    (parent ? parent.children : roots).push(section);
    stack.push(section);
  });
  return roots;
}
function findBodyPhases(sections) {
  const phases = [];
  for (const s of flattenSections(sections)) {
    if (s.level !== 2) continue;
    const m = PHASE_TITLE.exec(s.title);
    if (m?.[1] && m[2]) {
      phases.push({ id: m[1], title: m[2].trim(), line: s.line, endLine: s.endLine, sections: s.children });
    }
  }
  return phases;
}
var import_node_fs, import_yaml, PlanParseError, HEADING, FENCE, PHASE_TITLE;
var init_parse = __esm({
  "src/plan/parse.ts"() {
    "use strict";
    import_node_fs = require("node:fs");
    import_yaml = __toESM(require_dist(), 1);
    PlanParseError = class extends Error {
      constructor(message, line) {
        super(message);
        this.line = line;
        this.name = "PlanParseError";
      }
      line;
    };
    HEADING = /^ {0,3}(#{1,4})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
    FENCE = /^ {0,3}(`{3,}|~{3,})/;
    PHASE_TITLE = /^(f\d+)\s+·\s+(.+)$/;
  }
});

// src/plan/find.ts
function findProjectRoot(start2 = process.cwd()) {
  let dir = (0, import_node_path.resolve)(start2);
  for (; ; ) {
    if (isDir((0, import_node_path.join)(dir, ".dev"))) return dir;
    const parent = (0, import_node_path.dirname)(dir);
    if (parent === dir) return (0, import_node_path.resolve)(start2);
    dir = parent;
  }
}
function listPlans(root) {
  const dir = (0, import_node_path.join)(root, PLANS_DIR);
  if (!isDir(dir)) return [];
  return (0, import_node_fs2.readdirSync)(dir).filter((f) => f.endsWith(".md")).sort().map((f) => loadPlan(root, (0, import_node_path.join)(dir, f)));
}
function loadPlan(root, file) {
  const path = (0, import_node_path.relative)(root, file).split(import_node_path.sep).join("/");
  const fallbackId = (0, import_node_path.basename)(file, ".md");
  try {
    const plan = readPlan(file);
    const id2 = typeof plan.frontmatter.id === "string" && plan.frontmatter.id.trim() ? plan.frontmatter.id.trim() : fallbackId;
    return { id: id2, path, plan };
  } catch (err) {
    if (err instanceof PlanParseError) return { id: fallbackId, path, error: `${path}:${err.line}: ${err.message}` };
    throw err;
  }
}
function findPlan(root, id2, plans = listPlans(root)) {
  const entry = plans.find((p) => p.id === id2);
  if (entry?.plan) return entry;
  if (entry?.error) throw new ProjectError(`o plano "${id2}" n\xE3o p\xF4de ser lido: ${entry.error}`);
  const known = plans.map((p) => p.id);
  const existing = known.length ? `existentes: ${known.join(", ")}` : "a pasta n\xE3o tem planos";
  throw new ProjectError(`plano "${id2}" n\xE3o encontrado em ${PLANS_DIR}/ (${existing})`);
}
function planPhases(plan) {
  return plan.phases.filter((p) => p.isMapping && typeof p.data.id === "string").map((p) => ({
    id: p.data.id,
    title: typeof p.data.title === "string" ? p.data.title.trim() : "",
    yaml: p
  }));
}
function findPhase(entry, phaseId2) {
  const phases = planPhases(entry.plan);
  const phase = phases.find((p) => p.id === phaseId2);
  if (!phase) {
    throw new ProjectError(`fase "${phaseId2}" n\xE3o existe no plano ${entry.id} (fases: ${phases.map((p) => p.id).join(", ")})`);
  }
  return phase;
}
function parsePhaseRef(ref) {
  const at = ref.lastIndexOf("/");
  const plan = ref.slice(0, at).trim();
  const phase = ref.slice(at + 1).trim();
  if (at < 0 || !plan || !phase) throw new ProjectError(`"${ref}" n\xE3o est\xE1 no formato <plano>/<fase>, ex.: v1-nucleo/f2`);
  return { plan, phase };
}
function isDir(path) {
  return (0, import_node_fs2.existsSync)(path) && (0, import_node_fs2.statSync)(path).isDirectory();
}
var import_node_fs2, import_node_path, ProjectError, PLANS_DIR;
var init_find = __esm({
  "src/plan/find.ts"() {
    "use strict";
    import_node_fs2 = require("node:fs");
    import_node_path = require("node:path");
    init_parse();
    ProjectError = class extends Error {
      constructor(message) {
        super(message);
        this.name = "ProjectError";
      }
    };
    PLANS_DIR = ".dev/plans";
  }
});

// src/git/hooks-install.ts
function hookBlock(name) {
  return [
    `${BEGIN} \xB7 gerado por "builderdev hooks install"; remova com "builderdev hooks uninstall"`,
    "builderdev_status=$?",
    "if command -v builderdev >/dev/null 2>&1; then",
    ...HOOK_COMMANDS[name],
    "fi",
    '(exit "$builderdev_status")',
    END
  ].join("\n");
}
var BEGIN, END, MISSING_AUDIT_EXIT, HOOK_COMMANDS, HOOK_BLOCK;
var init_hooks_install = __esm({
  "src/git/hooks-install.ts"() {
    "use strict";
    init_log();
    BEGIN = "# builderdev:inicio";
    END = "# builderdev:fim";
    MISSING_AUDIT_EXIT = 3;
    HOOK_COMMANDS = {
      "prepare-commit-msg": ['  builderdev commit-msg "$1" "$2" || true'],
      "post-commit": ["  builderdev post-commit || true"],
      "commit-msg": [
        '  builderdev validate-commit "$1" || {',
        `    if [ "$?" -eq ${MISSING_AUDIT_EXIT} ]; then exit 1; fi`,
        "  }"
      ]
    };
    HOOK_BLOCK = hookBlock("prepare-commit-msg");
  }
});

// src/init.ts
function pluginTemplatesDir() {
  const here = (0, import_node_path3.dirname)((0, import_node_url.fileURLToPath)(__importMetaUrl));
  for (const rel of ["../templates", "../../templates"]) {
    const candidate = (0, import_node_path3.resolve)(here, rel);
    if ((0, import_node_fs5.existsSync)((0, import_node_path3.join)(candidate, "plan.md"))) return candidate;
  }
  return (0, import_node_path3.resolve)(here, "..", "templates");
}
var import_node_fs5, import_node_path3, import_node_url;
var init_init = __esm({
  "src/init.ts"() {
    "use strict";
    import_node_fs5 = require("node:fs");
    import_node_path3 = require("node:path");
    import_node_url = require("node:url");
    init_sync();
  }
});

// src/sync.ts
function extraRecordFields(data) {
  const extra = {};
  for (const [key2, value] of Object.entries(data)) {
    if (SYNC_CORE_KEYS.has(key2) || FORBIDDEN_KEYS.has(key2) || value === void 0) continue;
    extra[key2] = value;
  }
  return extra;
}
function currentPlugin(templatesDir = pluginTemplatesDir()) {
  return { templatesDir, version: pluginVersion(templatesDir) };
}
function pluginVersion(templatesDir) {
  try {
    const manifest = JSON.parse((0, import_node_fs6.readFileSync)((0, import_node_path4.join)(templatesDir, "..", ".claude-plugin", "plugin.json"), "utf8"));
    if (typeof manifest.version === "string" && manifest.version.trim()) return manifest.version.trim();
  } catch {
  }
  return package_default.version;
}
function readSyncRecord(root) {
  const file = (0, import_node_path4.join)(root, SYNC_FILE);
  if (!(0, import_node_fs6.existsSync)(file)) return null;
  try {
    const raw = JSON.parse((0, import_node_fs6.readFileSync)(file, "utf8").replace(/^﻿/, ""));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const data = raw;
    const managed = {};
    if (data.managed && typeof data.managed === "object" && !Array.isArray(data.managed)) {
      for (const [key2, hash] of Object.entries(data.managed)) if (typeof hash === "string") managed[key2] = hash;
    }
    const since = typeof data.approval_since === "string" && ISO_DAY.test(data.approval_since) ? data.approval_since : void 0;
    const extra = extraRecordFields(raw);
    return {
      version: typeof data.version === "string" ? data.version : null,
      synced: typeof data.synced === "string" ? data.synced : "",
      ...since ? { approval_since: since } : {},
      ...extra,
      managed
    };
  } catch {
    return null;
  }
}
function readApprovalSince(root) {
  return readSyncRecord(root)?.approval_since ?? null;
}
var import_node_fs6, import_node_path4, SYNC_FILE, SYNC_CORE_KEYS, FORBIDDEN_KEYS, ISO_DAY;
var init_sync = __esm({
  "src/sync.ts"() {
    "use strict";
    import_node_fs6 = require("node:fs");
    import_node_path4 = require("node:path");
    init_package();
    init_hooks_install();
    init_init();
    init_find();
    SYNC_FILE = ".dev/builderdev.json";
    SYNC_CORE_KEYS = /* @__PURE__ */ new Set(["version", "synced", "approval_since", "managed"]);
    FORBIDDEN_KEYS = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
    ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
  }
});

// src/plan/gates.ts
function isGate(value) {
  return GATES.some((gate) => gate === value);
}
function phaseGates(value) {
  return Array.isArray(value) ? [...new Set(value.filter(isGate))] : [];
}
function suggestGates(files) {
  const paths = files.map((file) => file.replace(/\\/g, "/").replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase().normalize("NFD").replace(new RegExp("\\p{M}", "gu"), ""));
  const gates = [];
  if (paths.some((path) => SECURITY_PATH.test(path))) gates.push("seguranca");
  if (paths.some((path) => DESIGN_PATH.test(path))) gates.push("design");
  return gates;
}
function missingGateAudits(gates, audit) {
  const recorded = new Set(audit?.split("\xB7").flatMap((item) => {
    const match = /^(\w+)(?:\s*:\s*|\s+)([^\s:].*)$/i.exec(item.trim());
    return match && match[2] !== "<resultado>" ? [match[1].toLowerCase()] : [];
  }));
  return gates.filter((gate) => !recorded.has(gate));
}
var GATES, SECURITY_PATH, DESIGN_PATH;
var init_gates = __esm({
  "src/plan/gates.ts"() {
    "use strict";
    GATES = ["seguranca", "performance", "design", "ux"];
    SECURITY_PATH = /(?:^|[\/._\s-])(?:authz?|authentication|authorization|autenticacao|autorizacao|oauth\d*|login|sessions?|sessao|sessoes|tokens?|sql|migrate|migrations?|migracao|migracoes|api)(?=$|[\/._\s-])/;
    DESIGN_PATH = /(?:^|[\/._\s-])(?:components?|componentes?|styles?|estilos?|pages?|paginas?|ui)(?=$|[\/._\s-])|\.(?:css|scss|sass|less|vue|svelte)$/;
  }
});

// src/skills/roles.ts
function isRole(value) {
  return ROLES.some((role) => role === value);
}
function readRoles(root, installed) {
  const roles = /* @__PURE__ */ new Map();
  const problems = [];
  const path = (0, import_node_path5.join)(root, ROLES_FILE);
  if (!(0, import_node_fs7.existsSync)(path)) return { roles, problems };
  const counter = new import_yaml2.LineCounter();
  const doc = (0, import_yaml2.parseDocument)((0, import_node_fs7.readFileSync)(path, "utf8"), { lineCounter: counter });
  const issue = (offset, code, message, severity = "erro") => {
    problems.push({ line: counter.linePos(offset).line, code, message, severity });
  };
  const firstError = doc.errors[0];
  if (firstError) {
    issue(firstError.pos[0], "roles-yaml-invalid", firstError.message.split("\n")[0]);
  } else if (doc.contents && !(0, import_yaml2.isMap)(doc.contents)) {
    issue(0, "roles-yaml-invalid", "skills.yml deve ser um mapa de pap\xE9is");
  } else if ((0, import_yaml2.isMap)(doc.contents)) {
    for (const { key: key2, value } of doc.contents.items) {
      const offset = (0, import_yaml2.isScalar)(key2) ? key2.range?.[0] ?? 0 : 0;
      const role = (0, import_yaml2.isScalar)(key2) ? key2.value : void 0;
      if (role === "disabled") continue;
      if (!isRole(role)) {
        issue(offset, "role-invalid", `papel "${String(role)}" inv\xE1lido. Use ${ROLES.join(", ")}`);
        continue;
      }
      const skill = (0, import_yaml2.isMap)(value) ? value.get("skill") : void 0;
      const why = (0, import_yaml2.isMap)(value) ? value.get("why") : void 0;
      if (typeof skill !== "string" || !/^\S+$/.test(skill.trim()) || typeof why !== "string" || !why.trim()) {
        issue(offset, "role-assignment-invalid", `${role} deve ter "skill" com o nome da skill e "why" com o motivo da escolha`);
        continue;
      }
      const name = skill.trim();
      roles.set(role, { skill: name, why: why.trim() });
      if (installed && !installed.has(name)) {
        issue(offset, "role-skill-missing", `${role}: skill "${name}" ausente do \xEDndice local. Confira com builderdev skills`, "aviso");
      }
    }
  }
  return { roles, problems };
}
var import_node_fs7, import_node_path5, import_yaml2, ROLES, ROLES_FILE;
var init_roles = __esm({
  "src/skills/roles.ts"() {
    "use strict";
    import_node_fs7 = require("node:fs");
    import_node_path5 = require("node:path");
    import_yaml2 = __toESM(require_dist(), 1);
    ROLES = ["design", "identidade-visual", "ux", "seguranca", "performance", "testes", "docs"];
    ROLES_FILE = ".dev/skills.yml";
  }
});

// src/plan/types.ts
function planType(value) {
  if (value === void 0) return "feature";
  return PLAN_TYPES.find((t) => t === value) ?? null;
}
function readPlanProfile(type) {
  const path = (0, import_node_path6.join)(pluginTemplatesDir(), "types", `${type}.md`);
  const { frontmatter: { sections, gates, roles, research }, lines, bodyStartLine } = readPlan(path);
  if (!isTextList(sections) || !Array.isArray(roles) || !roles.every(isRole) || !Array.isArray(gates) || !gates.every(isGate) || typeof research !== "boolean") {
    throw new Error(`perfil de plano inv\xE1lido em ${path}`);
  }
  return { sections, gates, roles, research, guidance: lines.slice(bodyStartLine - 1).join("\n").trim() };
}
function isTextList(value) {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && item.trim() !== "");
}
function closestPlanType(value) {
  const word = value.trim().toLowerCase().normalize("NFD").replace(new RegExp("\\p{M}", "gu"), "");
  const prefix = PLAN_TYPES.find((type) => type.startsWith(word));
  return prefix ?? PLAN_TYPES.reduce((best, type) => editDistance(word, type) < editDistance(word, best) ? type : best);
}
function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const [i, char] of [...a].entries()) {
    const previous = row;
    row = [i + 1];
    for (const [j, other] of [...b].entries()) {
      row.push(Math.min(row[j] + 1, previous[j + 1] + 1, previous[j] + Number(char !== other)));
    }
  }
  return row[b.length];
}
var import_node_path6, PLAN_TYPES;
var init_types = __esm({
  "src/plan/types.ts"() {
    "use strict";
    import_node_path6 = require("node:path");
    init_init();
    init_roles();
    init_gates();
    init_parse();
    PLAN_TYPES = ["feature", "bugfix", "refactor", "ui", "performance", "migracao", "investigacao"];
  }
});

// src/memory/schema.ts
function readEntry(path) {
  return parseEntry((0, import_node_fs22.readFileSync)(path, "utf8"), path);
}
function parseEntry(source, path) {
  const lines = source.replace(/^﻿/, "").split(/\r?\n/);
  if (lines[0]?.trim() !== "---") {
    throw new EntryParseError("frontmatter ausente: a entrada deve come\xE7ar com uma linha '---' seguida do YAML", 1);
  }
  const closeIndex = lines.findIndex((l, i) => i > 0 && (l.trim() === "---" || l.trim() === "..."));
  if (closeIndex < 0) throw new EntryParseError("frontmatter sem fechamento: falta a linha '---' que encerra o YAML", 1);
  const lineCounter = new import_yaml5.LineCounter();
  const doc = (0, import_yaml5.parseDocument)(lines.slice(1, closeIndex).join("\n"), { lineCounter });
  const fileLine = (offset) => lineCounter.linePos(offset).line + 1;
  const firstError = doc.errors[0];
  if (firstError) {
    const reason = (firstError.message.split("\n")[0] ?? "").replace(/ at line \d+, column \d+:?$/, "");
    throw new EntryParseError(`frontmatter inv\xE1lido: ${reason}`, fileLine(firstError.pos[0]));
  }
  if (!(0, import_yaml5.isMap)(doc.contents)) throw new EntryParseError("frontmatter inv\xE1lido: o YAML deve ser um mapeamento (chave: valor)", 2);
  const fieldLines = {};
  for (const { key: key2 } of doc.contents.items) {
    if ((0, import_yaml5.isScalar)(key2) && key2.range) fieldLines[String(key2.value)] = fileLine(key2.range[0]);
  }
  const slug = (0, import_node_path20.basename)(path).replace(/\.md$/, "");
  return {
    path,
    slug,
    lines,
    frontmatter: doc.toJS() ?? {},
    fieldLines,
    bodyStartLine: closeIndex + 2,
    title: findTitle(lines, closeIndex + 1) ?? slug
  };
}
function findTitle(lines, startIndex) {
  let fence = null;
  for (let i = startIndex; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const fenceMatch = FENCE2.exec(line);
    if (fence) {
      if (fenceMatch?.[1] && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) fence = null;
      continue;
    }
    if (fenceMatch?.[1]) {
      fence = fenceMatch[1];
      continue;
    }
    const m = H1.exec(line);
    if (m?.[1]?.trim()) return m[1].trim();
  }
  return null;
}
function entryFields(entry) {
  const fm = entry.frontmatter;
  const text = (v) => typeof v === "string" || typeof v === "number" ? String(v).replace(/\s+/g, " ").trim() : "";
  const list2 = (v) => Array.isArray(v) ? v.map(text).filter(Boolean) : [];
  return {
    track: text(fm.track),
    type: text(fm.type),
    module: text(fm.module),
    summary: text(fm.summary),
    tags: list2(fm.tags),
    feeds: list2(fm.feeds),
    appliesWhen: list2(fm.applies_when),
    symptoms: list2(fm.symptoms)
  };
}
function listEntryFiles(dir) {
  if (!(0, import_node_fs22.existsSync)(dir) || !(0, import_node_fs22.statSync)(dir).isDirectory()) return [];
  return (0, import_node_fs22.readdirSync)(dir).filter((f) => f.endsWith(".md") && f !== INDEX_FILE).sort().map((f) => (0, import_node_path20.join)(dir, f));
}
var import_node_fs22, import_node_path20, import_yaml5, TRACKS, TRACK_DIRS, COLLECTIONS, COLLECTION_DIRS, INDEX_FILE, H1, FENCE2, EntryParseError;
var init_schema = __esm({
  "src/memory/schema.ts"() {
    "use strict";
    import_node_fs22 = require("node:fs");
    import_node_path20 = require("node:path");
    import_yaml5 = __toESM(require_dist(), 1);
    init_types();
    init_roles();
    TRACKS = ["conhecimento", "bug"];
    TRACK_DIRS = { conhecimento: ".dev/memory", bug: ".dev/errors" };
    COLLECTIONS = [...TRACKS, "refs"];
    COLLECTION_DIRS = { ...TRACK_DIRS, refs: ".dev/refs" };
    INDEX_FILE = "index.md";
    H1 = /^ {0,3}#[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
    FENCE2 = /^ {0,3}(`{3,}|~{3,})/;
    EntryParseError = class extends Error {
      constructor(message, line) {
        super(message);
        this.line = line;
        this.name = "EntryParseError";
      }
      line;
    };
  }
});

// src/skills/index.ts
function readJson(file) {
  try {
    const st = (0, import_node_fs29.statSync)(file);
    const sig = `${st.mtimeMs}:${st.size}`;
    const cached = jsonCache.get(file);
    if (cached?.sig === sig) return cached.data;
    const data = JSON.parse((0, import_node_fs29.readFileSync)(file, "utf8").replace(/^\uFEFF/, ""));
    const rec = asRecord(data);
    if (jsonCache.size >= 256) jsonCache.delete(jsonCache.keys().next().value);
    jsonCache.set(file, { sig, data: rec });
    return rec;
  } catch {
    jsonCache.delete(file);
    return {};
  }
}
function readSkillMeta(path, fallbackName) {
  try {
    const st = (0, import_node_fs29.statSync)(path);
    const sig = `${st.mtimeMs}:${st.size}`;
    const cached = skillFrontmatterCache.get(path);
    if (cached && cached.sig === sig) return { name: cached.name, description: cached.description };
    const { frontmatter } = readEntry(path);
    const name = oneLine(frontmatter.name ?? fallbackName);
    const description = oneLine(frontmatter.description);
    if (!name || !description || /\s/.test(name)) return null;
    if (skillFrontmatterCache.size >= 1024) skillFrontmatterCache.delete(skillFrontmatterCache.keys().next().value);
    skillFrontmatterCache.set(path, { sig, name, description });
    return { name, description };
  } catch {
    skillFrontmatterCache.delete(path);
    return null;
  }
}
function asRecord(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function folders(dir) {
  try {
    return (0, import_node_fs29.readdirSync)(dir, { withFileTypes: true }).filter((entry) => !entry.name.startsWith(".") && (entry.isDirectory() || entry.isSymbolicLink())).map((entry) => (0, import_node_path29.join)(dir, entry.name)).sort();
  } catch {
    return [];
  }
}
function sameProject(path, root) {
  if (typeof path !== "string") return false;
  const diff = (0, import_node_path29.relative)((0, import_node_path29.resolve)(path), (0, import_node_path29.resolve)(root));
  return diff === "" || !(0, import_node_path29.isAbsolute)(diff) && diff !== ".." && !diff.startsWith(`..${import_node_path29.sep}`);
}
function localPlugin(plugin, marketplaces) {
  const [name, marketplace] = plugin.split("@");
  if (!marketplace) return;
  const { source, installLocation } = asRecord(marketplaces[marketplace]);
  if (asRecord(source).source !== "directory" || typeof installLocation !== "string" || !(0, import_node_path29.isAbsolute)(installLocation)) return;
  const { plugins } = readJson((0, import_node_path29.join)(installLocation, ".claude-plugin", "marketplace.json"));
  if (!Array.isArray(plugins)) return;
  const entry = plugins.map(asRecord).find((item) => item.name === name);
  if (typeof entry?.source !== "string") return;
  const directory = (0, import_node_path29.resolve)(installLocation, entry.source);
  if (sameProject(installLocation, directory) && (0, import_node_fs29.existsSync)((0, import_node_path29.join)(directory, ".claude-plugin", "plugin.json"))) return directory;
}
function discoverSkills(root, configDir = process.env.CLAUDE_CONFIG_DIR || (0, import_node_path29.join)((0, import_node_os4.homedir)(), ".claude")) {
  const skills = [];
  const seen = /* @__PURE__ */ new Set();
  const add = (directory, origin, plugin) => {
    const path = (0, import_node_path29.resolve)(directory, "SKILL.md");
    const meta = readSkillMeta(path, (0, import_node_path29.basename)(directory));
    if (!meta) return;
    const { name, description } = meta;
    const id2 = plugin ? `${plugin.split("@")[0]}:${name}` : name;
    const key3 = JSON.stringify([origin, plugin, path]);
    if (seen.has(key3)) return;
    seen.add(key3);
    skills.push({ id: id2, name, description, origin, ...plugin ? { plugin } : {}, path });
  };
  const personal = (0, import_node_path29.join)(configDir, "skills");
  for (const directory of folders((0, import_node_path29.join)(root, ".claude", "skills"))) add(directory, "projeto");
  for (const directory of folders(personal)) {
    if ((0, import_node_path29.basename)(directory) !== "synced") add(directory, "usuario");
  }
  const pluginDir = (0, import_node_path29.resolve)(configDir, "plugins");
  const plugins = asRecord(readJson((0, import_node_path29.join)(pluginDir, "installed_plugins.json")).plugins);
  const marketplaces = readJson((0, import_node_path29.join)(pluginDir, "known_marketplaces.json"));
  for (const plugin of Object.keys(plugins).sort()) {
    const installations = plugins[plugin];
    if (!Array.isArray(installations)) continue;
    for (const installation of installations) {
      const { scope: scope2, projectPath, installPath } = asRecord(installation);
      if ((scope2 === "project" || scope2 === "local") && !sameProject(projectPath, root)) continue;
      if (typeof installPath !== "string" || !(0, import_node_path29.isAbsolute)(installPath)) continue;
      const pluginRoot = localPlugin(plugin, marketplaces) ?? installPath;
      const manifest = readJson((0, import_node_path29.join)(pluginRoot, ".claude-plugin", "plugin.json"));
      const paths = Array.isArray(manifest.skills) ? manifest.skills : [manifest.skills];
      for (const directory of folders((0, import_node_path29.join)(pluginRoot, "skills"))) add(directory, "plugin", plugin);
      for (const path of paths) {
        if (typeof path !== "string") continue;
        const directory = (0, import_node_path29.resolve)(pluginRoot, path);
        if (!sameProject(pluginRoot, directory)) continue;
        if ((0, import_node_fs29.existsSync)((0, import_node_path29.join)(directory, "SKILL.md"))) add(directory, "plugin", plugin);
        else for (const child2 of folders(directory)) add(child2, "plugin", plugin);
      }
    }
  }
  const key2 = (skill) => [skill.id, skill.origin, skill.plugin ?? "", skill.path].join("\0");
  return skills.sort((a, b) => key2(a) < key2(b) ? -1 : key2(a) > key2(b) ? 1 : 0);
}
var import_node_fs29, import_node_os4, import_node_path29, skillFrontmatterCache, jsonCache, oneLine;
var init_skills = __esm({
  "src/skills/index.ts"() {
    "use strict";
    import_node_fs29 = require("node:fs");
    import_node_os4 = require("node:os");
    import_node_path29 = require("node:path");
    init_schema();
    skillFrontmatterCache = /* @__PURE__ */ new Map();
    jsonCache = /* @__PURE__ */ new Map();
    oneLine = (value) => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  }
});

// src/skills/catalog.ts
var catalog_exports = {};
__export(catalog_exports, {
  META_FILE: () => META_FILE,
  SKILLS_FILE: () => SKILLS_FILE,
  SKILL_TYPES: () => SKILL_TYPES,
  disabledSkillsDocument: () => disabledSkillsDocument,
  keyedSkills: () => keyedSkills,
  readCatalog: () => readCatalog,
  skillKey: () => skillKey
});
function keyedSkills(root, configDir) {
  const skills = discoverSkills(root, configDir);
  return skills.map((skill) => ({ ...skill, key: `${skillKey(skill.origin, skill.id)}#${(0, import_node_crypto9.createHash)("sha256").update(skill.path).digest("hex")}` }));
}
function readCatalog(root, configDir) {
  let meta = {};
  try {
    const parsed = JSON.parse((0, import_node_fs30.readFileSync)((0, import_node_path30.join)(root, META_FILE), "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) meta = parsed;
  } catch {
  }
  let disabled = [];
  try {
    const doc = (0, import_yaml6.parseDocument)((0, import_node_fs30.readFileSync)((0, import_node_path30.join)(root, SKILLS_FILE), "utf8"));
    const raw = doc.toJS()?.disabled;
    if (!doc.errors.length && Array.isArray(raw)) disabled = raw.filter((x) => typeof x === "string");
  } catch {
  }
  const roles = readRoles(root).roles;
  const indexed = keyedSkills(root, configDir);
  return indexed.map(({ path, ...skill }) => {
    const key2 = skill.key;
    const legacy = skillKey(skill.origin, skill.id);
    const unique = indexed.filter((item) => skillKey(item.origin, item.id) === legacy).length === 1;
    const saved = meta[key2] ?? (unique ? meta[legacy] : void 0);
    const type = typeof saved === "string" && SKILL_TYPES.includes(saved) ? saved : "sem";
    const role = [...roles].find(([, assignment]) => assignment.skill === skill.id)?.[0] ?? null;
    const suggestion = role ? "portao" : /plan|workflow|fluxo/i.test(`${skill.name} ${skill.description}`) ? "fluxo" : "especialidade";
    let bytes = 0;
    try {
      bytes = (0, import_node_fs30.statSync)(path).size;
    } catch {
    }
    const legacyType = !unique && typeof meta[legacy] === "string" && SKILL_TYPES.includes(meta[legacy]) ? meta[legacy] : null;
    const legacyDisabled = !unique && disabled.includes(legacy);
    return { ...skill, key: key2, type, suggestion, role, bytes, legacyType, typeExplicit: Object.hasOwn(meta, key2), legacyDisabled, active: !disabled.includes(key2) && !disabled.includes(legacy) };
  });
}
function disabledSkillsDocument(root, key2, active, legacy) {
  const file = (0, import_node_path30.join)(root, SKILLS_FILE);
  const doc = (0, import_yaml6.parseDocument)((0, import_node_fs30.existsSync)(file) ? (0, import_node_fs30.readFileSync)(file, "utf8") : "{}\n");
  if (doc.errors.length || doc.contents && !(0, import_yaml6.isMap)(doc.contents)) throw new Error("skills.yml inv\xE1lido");
  const current = doc.toJS()?.disabled;
  if (current !== void 0 && (!Array.isArray(current) || current.some((x) => typeof x !== "string"))) throw new Error("lista disabled inv\xE1lida");
  const next = new Set(current);
  if (legacy) next.delete(legacy);
  if (active) next.delete(key2);
  else next.add(key2);
  doc.set("disabled", [...next].sort());
  return doc.toString();
}
var import_node_crypto9, import_node_fs30, import_node_path30, import_yaml6, SKILL_TYPES, META_FILE, SKILLS_FILE, skillKey;
var init_catalog = __esm({
  "src/skills/catalog.ts"() {
    "use strict";
    import_node_crypto9 = require("node:crypto");
    import_node_fs30 = require("node:fs");
    import_node_path30 = require("node:path");
    import_yaml6 = __toESM(require_dist(), 1);
    init_skills();
    init_roles();
    SKILL_TYPES = ["sem", "fluxo", "portao", "especialidade"];
    META_FILE = ".dev/.local/skills-meta.json";
    SKILLS_FILE = ".dev/skills.yml";
    skillKey = (origin, id2) => `${origin}:${id2}`;
  }
});

// src/dashboard/server.ts
var import_node_crypto10 = require("node:crypto");
var import_node_fs34 = require("node:fs");
var import_promises6 = require("node:fs/promises");
var import_node_http = require("node:http");
var import_node_path34 = require("node:path");
init_package();

// src/plan/approve.ts
var import_node_fs10 = require("node:fs");
var import_node_path8 = require("node:path");
init_log();

// src/state.ts
var import_node_crypto = require("node:crypto");
var import_node_fs9 = require("node:fs");
var import_node_path7 = require("node:path");

// src/git/worktree.ts
var import_node_fs3 = require("node:fs");
init_find();
init_log();
var canonical = import_node_fs3.realpathSync.native;

// src/state.ts
init_find();

// src/plan/notes.ts
var import_node_fs4 = require("node:fs");
var import_node_path2 = require("node:path");
init_log();
var NOTE_LINE_MAX = 200;
var NOTES_DIR = ".dev/.local/notes";
var NOTE_PREFIXES = [
  { key: "done", label: "Feito", hint: "o que foi feito" },
  { key: "deviations", label: "Desvios", hint: "o que mudou em rela\xE7\xE3o ao plano" },
  { key: "pending", label: "Pendente", hint: "o que ficou para depois" },
  { key: "validated", label: "Validado", hint: "itens (auto) conferidos; quantos ficam para o humano" },
  { key: "audit", label: "Auditoria", hint: "resultado de cada port\xE3o, ex.: seguranca ok \xB7 design 2 achados" }
];
var NOTE_LINE = /^(feito|desvios?|pendente|validado|auditoria):[ \t]*(.*\S)[ \t]*$/i;
var NOTE_KEY = {
  feito: "done",
  desvio: "deviations",
  desvios: "deviations",
  pendente: "pending",
  validado: "validated",
  auditoria: "audit"
};
function clip(text) {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > NOTE_LINE_MAX ? `${line.slice(0, NOTE_LINE_MAX - 1).trimEnd()}\u2026` : line;
}
function parsePhaseNotes(body) {
  const notes = {};
  for (const line of body.split(/\r?\n/)) {
    const m = NOTE_LINE.exec(line);
    const key2 = m && NOTE_KEY[m[1].toLowerCase()];
    if (key2 && notes[key2] === void 0) notes[key2] = clip(m[2]);
  }
  return notes;
}
function mergeNotes(list2) {
  const merged = {};
  for (const { key: key2 } of NOTE_PREFIXES) {
    const value = key2 === "audit" ? list2[0]?.audit : list2.find((notes) => notes[key2] !== void 0)?.[key2];
    if (value !== void 0) merged[key2] = value;
  }
  return merged;
}
function hasNotes(notes) {
  return NOTE_PREFIXES.some(({ key: key2 }) => notes[key2] !== void 0);
}
var HASHES_PER_CALL2 = 200;
function notesFor(cwd, hashes) {
  const out = /* @__PURE__ */ new Map();
  const unique = [...new Set(hashes)];
  for (let i = 0; i < unique.length; i += HASHES_PER_CALL2) {
    const batch = unique.slice(i, i + HASHES_PER_CALL2);
    const read2 = (list2) => git(["log", "--no-walk=unsorted", "--format=%H%x1f%B%x1e", ...list2, "--"], cwd);
    let text;
    try {
      text = read2(batch);
    } catch {
      text = batch.map((hash) => {
        try {
          return read2([hash]);
        } catch {
          return "";
        }
      }).join("");
    }
    for (const record2 of text.split("")) {
      const at = record2.indexOf("");
      if (at < 0) continue;
      const notes = parsePhaseNotes(record2.slice(at + 1));
      if (hasNotes(notes)) out.set(record2.slice(0, at).trim(), notes);
    }
  }
  return out;
}
var RESUME_LINE = /^\s*(parou|pr[óo]ximo|trava|confian[çc]a|rejeitada)\s*:[ \t]*(.*?)\s*$/i;
var NOTHING = /^(nada|nenhum[a]?|n\/a|-|—|não há|sem [a-z]+)\.?$/i;
function notePath(plan, phase) {
  return `${NOTES_DIR}/${plan}--${phase}.md`;
}
function parseResumeNote(source) {
  const text = source.replace(/^﻿/, "").trim();
  if (!text) return null;
  const labeled = {};
  for (const line of text.split(/\r?\n/)) {
    const m = RESUME_LINE.exec(line);
    const label = m?.[1]?.toLowerCase().replace(/ó/, "o").replace(/ç/, "c");
    if (m && label && labeled[label] === void 0) labeled[label] = m[2];
  }
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? "";
  const stopped = clip(labeled.parou || (RESUME_LINE.test(first) ? "" : first));
  const blocker = labeled.trava && !NOTHING.test(labeled.trava) ? clip(labeled.trava) : null;
  const level = /^(alta|m[eé]dia|baixa)\b/i.exec(labeled.confianca ?? "")?.[1]?.toLowerCase();
  return {
    stopped,
    next: labeled.proximo ? clip(labeled.proximo) : null,
    blocker,
    rejected: labeled.rejeitada ? clip(labeled.rejeitada) : null,
    confidence: level ? level === "alta" ? "alta" : level === "baixa" ? "baixa" : "media" : null,
    text
  };
}
function noteHeadline(note) {
  return note.rejected ? `rejeitada: ${note.rejected}` : note.stopped || note.next || "";
}
function readResumeNote(root, plan, phase) {
  const file = (0, import_node_path2.join)(root, notePath(plan, phase));
  if (!(0, import_node_fs4.existsSync)(file)) return null;
  try {
    return parseResumeNote((0, import_node_fs4.readFileSync)(file, "utf8"));
  } catch {
    return null;
  }
}

// src/plan/status.ts
init_log();
init_sync();
init_find();
init_gates();

// src/plan/lint.ts
var import_node_fs8 = require("node:fs");
init_roles();
init_gates();
init_parse();
init_types();
var COMMIT_TYPES = ["feat", "fix", "refactor", "test", "docs", "chore", "perf", "style", "build", "ci"];
var COMMIT_MSG = new RegExp(`^(${COMMIT_TYPES.join("|")}): \\S`);
var PRIORITIES = ["alta", "media", "baixa"];
var APPROVAL_MODES = ["otimista", "estrita"];
var ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
var PHASE_ID = /^f\d+$/;
var OBJECTIVE_MAX_LINES = 3;
function lintPlanFile(path) {
  return lintPlanSource((0, import_node_fs8.readFileSync)(path, "utf8"));
}
function lintPlanSource(source) {
  try {
    return lintPlan(parsePlan(source));
  } catch (err) {
    if (err instanceof PlanParseError) {
      return [{ line: err.line, severity: "erro", code: "frontmatter-invalid", message: err.message }];
    }
    throw err;
  }
}
function lintPlan(plan) {
  const problems = [];
  const error = (line, code, message) => problems.push({ line, severity: "erro", code, message });
  const warn = (line, code, message) => problems.push({ line, severity: "aviso", code, message });
  const fm = plan.frontmatter;
  for (const field2 of ["id", "title"]) {
    if (!nonEmptyString(fm[field2])) error(plan.frontmatterLines[field2] ?? 1, "plan-field-missing", `campo "${field2}" ausente ou vazio no frontmatter`);
  }
  if (fm.priority !== void 0 && planPriority(fm.priority) === null) {
    const suggestion = PRIORITIES.find((p) => p === fold(fm.priority));
    const hint = suggestion ? `use "${suggestion}"` : `use ${PRIORITIES.join(", ")}`;
    error(plan.frontmatterLines.priority ?? 1, "priority-invalid", `priority ${show(fm.priority)} fora dos valores aceitos: ${hint} (sem acento)`);
  }
  if (fm.target !== void 0) {
    const target = planDate(fm.target);
    if (target === null) {
      error(plan.frontmatterLines.target ?? 1, "target-invalid", `target ${show(fm.target)} n\xE3o \xE9 uma data v\xE1lida: use AAAA-MM-DD, ex.: 2026-11-15`);
    } else {
      const created = planDate(fm.created);
      if (created !== null && target < created) {
        warn(plan.frontmatterLines.target ?? 1, "target-before-created", `target ${target} \xE9 anterior a created ${created}`);
      }
    }
  }
  if (fm.approval !== void 0 && planApproval(fm.approval) === null) {
    error(plan.frontmatterLines.approval ?? 1, "approval-invalid", `approval ${show(fm.approval)} fora dos valores aceitos: use ${APPROVAL_MODES.join(" ou ")}`);
  }
  const topSections = flattenSections(plan.sections).filter((s) => s.level === 2);
  const type = planType(fm.type);
  const typeLine = plan.frontmatterLines.type ?? 1;
  if (type === null) {
    const hint = typeof fm.type === "string" ? `use "${closestPlanType(fm.type)}"` : `use ${PLAN_TYPES.join(", ")}`;
    error(typeLine, "type-invalid", `type ${show(fm.type)} fora dos valores aceitos: ${hint}`);
  } else {
    for (const section of readPlanProfile(type).sections) {
      if (!topSections.some((s) => sameTitle(s.title, section))) {
        error(typeLine, "type-section-missing", `tipo ${type}: falta a se\xE7\xE3o "## ${section}"`);
      }
    }
  }
  if (!topSections.some((s) => sameTitle(s.title, "Contexto"))) {
    const h1 = plan.headings.find((h) => h.level === 1);
    error(h1?.line ?? plan.bodyStartLine, "section-missing", 'falta a se\xE7\xE3o "## Contexto"');
  }
  if (!Array.isArray(fm.phases) || fm.phases.length === 0) {
    error(plan.frontmatterLines.phases ?? 1, "phases-missing", '"phases" deve ser uma lista com pelo menos uma fase (f1)');
  }
  const yamlIds = /* @__PURE__ */ new Map();
  plan.phases.forEach((p, index) => {
    if (!p.isMapping) {
      error(p.line, "phase-invalid", `a fase na posi\xE7\xE3o ${index + 1} n\xE3o \xE9 um mapeamento (id, title, files...)`);
      return;
    }
    const at = (field2) => p.fieldLines[field2] ?? p.line;
    const id2 = p.data.id;
    if (typeof id2 !== "string" || !PHASE_ID.test(id2)) {
      const shown = id2 === void 0 ? "sem id" : `id "${String(id2)}"`;
      error(at("id"), "phase-id-format", `fase na posi\xE7\xE3o ${index + 1} com ${shown}: use o formato f<n\xFAmero> (f1, f2...)`);
    } else if (yamlIds.has(id2)) {
      error(at("id"), "phase-id-duplicate", `id "${id2}" repetido no YAML`);
    } else {
      yamlIds.set(id2, index);
    }
    const label = typeof id2 === "string" ? id2 : `fase ${index + 1}`;
    if (!nonEmptyString(p.data.title)) error(at("title"), "phase-title-missing", `${label} sem "title"`);
    for (const field2 of ["files", "verify"]) {
      const value = p.data[field2];
      if (!Array.isArray(value) || value.length === 0) {
        error(at(field2), `${field2}-empty`, `${label}: "${field2}" deve ser uma lista n\xE3o vazia`);
      } else if (!value.every(nonEmptyString)) {
        error(at(field2), `${field2}-empty`, `${label}: "${field2}" tem item vazio ou que n\xE3o \xE9 texto`);
      }
    }
    const msg = p.data.commit_msg;
    if (typeof msg !== "string" || !COMMIT_MSG.test(msg)) {
      const shown = msg === void 0 ? "ausente" : `"${String(msg)}"`;
      error(at("commit_msg"), "commit-msg-format", `${label}: commit_msg ${shown} fora do formato "tipo: texto" (tipo: ${COMMIT_TYPES.join("|")})`);
    }
    if (p.data.needs !== void 0 && !(Array.isArray(p.data.needs) && p.data.needs.every((n) => typeof n === "string"))) {
      error(at("needs"), "needs-invalid", `${label}: "needs" deve ser uma lista de ids, ex.: [f1]`);
    }
    const gates = p.data.gates;
    const skills = p.data.skills;
    if (skills !== void 0 && !(Array.isArray(skills) && skills.every(isRole))) {
      error(at("skills"), "role-invalid", `${label}: "skills" deve ser uma lista com valores entre ${ROLES.join(", ")}`);
    }
    if (gates !== void 0 && !(Array.isArray(gates) && gates.every(isGate))) {
      error(at("gates"), "gate-invalid", `${label}: "gates" deve ser uma lista com valores entre ${GATES.join(", ")}`);
    } else if (gates?.length !== 0 && Array.isArray(p.data.files)) {
      const suggested = suggestGates(p.data.files.filter(nonEmptyString)).filter((gate) => !gates?.includes(gate));
      if (suggested.length) warn(at(gates ? "gates" : "files"), "gate-suggested", `${label}: os caminhos em files sugerem ${suggested.join(", ")}; para dispensar todos, declare gates: []`);
    }
  });
  const validPhases = [...yamlIds].map(([id2, index]) => ({ id: id2, phase: plan.phases[index] }));
  for (const { id: id2, phase } of validPhases) {
    const needs = phase.data.needs;
    if (!Array.isArray(needs)) continue;
    for (const dep of needs) {
      if (typeof dep === "string" && !yamlIds.has(dep)) {
        error(phase.fieldLines.needs ?? phase.line, "needs-unknown", `${id2} depende de "${dep}", que n\xE3o existe`);
      }
    }
  }
  for (const cycle of findCycles(validPhases.map(({ id: id2, phase }) => ({ id: id2, needs: phase.data.needs })))) {
    const first = validPhases.find((v) => v.id === cycle[0]);
    error(first.phase.fieldLines.needs ?? first.phase.line, "needs-cycle", `ciclo de depend\xEAncias: ${cycle.join(" \u2192 ")}`);
  }
  const bodyById = /* @__PURE__ */ new Map();
  for (const b of plan.bodyPhases) {
    if (bodyById.has(b.id)) {
      error(b.line, "phase-body-duplicate", `"## ${b.id} \xB7 ..." aparece mais de uma vez no corpo`);
      continue;
    }
    bodyById.set(b.id, b);
    if (!yamlIds.has(b.id)) {
      error(b.line, "phase-missing-yaml", `"## ${b.id} \xB7 ${b.title}" n\xE3o tem fase correspondente no YAML`);
    }
  }
  for (const { id: id2, phase } of validPhases) {
    const body = bodyById.get(id2);
    const title = phase.data.title;
    if (!body) {
      error(phase.line, "phase-missing-body", `${id2} est\xE1 no YAML mas n\xE3o tem "## ${id2} \xB7 ${nonEmptyString(title) ? title : "<t\xEDtulo>"}" no corpo`);
    } else if (nonEmptyString(title) && body.title !== title.trim()) {
      error(body.line, "phase-title-mismatch", `"## ${id2} \xB7 ${body.title}" difere do YAML "${title.trim()}"`);
    }
  }
  let hasTests = false;
  for (const b of bodyById.values()) {
    const find = (sections, level, title) => sections.find((s) => s.level === level && sameTitle(s.title, title));
    const objetivo = find(b.sections, 3, "Objetivo");
    const escopo = find(b.sections, 3, "Escopo");
    if (!objetivo) error(b.line, "section-missing", `${b.id} sem "### Objetivo"`);
    if (!escopo) error(b.line, "section-missing", `${b.id} sem "### Escopo"`);
    else if (!find(escopo.children, 4, "C\xF3digo")) error(escopo.line, "section-missing", `${b.id} sem "#### C\xF3digo" dentro de "### Escopo"`);
    if (!find(b.sections, 3, "Valida\xE7\xE3o visual")) error(b.line, "section-missing", `${b.id} sem "### Valida\xE7\xE3o visual"`);
    if (escopo && yamlIds.has(b.id)) {
      hasTests ||= !!find(escopo.children, 4, "Testes");
      const ui = find(escopo.children, 4, "Interface");
      if (type === "refactor" && ui) warn(ui.line, "refactor-interface", `${b.id}: confirme se a se\xE7\xE3o "#### Interface" preserva o comportamento declarado no refactor`);
    }
    if (objetivo) {
      const count = textLines(plan.lines, objetivo);
      if (count > OBJECTIVE_MAX_LINES) {
        warn(objetivo.line, "objective-too-long", `Objetivo da ${b.id} tem ${count} linhas (m\xE1ximo ${OBJECTIVE_MAX_LINES})`);
      }
    }
  }
  if (type === "bugfix" && !hasTests) {
    error(typeLine, "type-section-missing", 'tipo bugfix: falta uma se\xE7\xE3o "#### Testes" dentro de "### Escopo" em pelo menos uma fase');
  }
  return problems.sort((a, b) => a.line - b.line);
}
function textLines(lines, section) {
  const end = section.children[0] ? section.children[0].line - 1 : section.endLine;
  const text = lines.slice(section.line, end).join("\n").replace(/<!--[\s\S]*?-->/g, "");
  return text.split("\n").filter((l) => l.trim() !== "").length;
}
function findCycles(phases) {
  const ids = phases.map((p) => p.id);
  const deps = /* @__PURE__ */ new Map();
  phases.forEach((p, i) => {
    const explicit = Array.isArray(p.needs) ? p.needs.filter((n) => typeof n === "string" && ids.includes(n)) : null;
    deps.set(p.id, explicit ?? (i > 0 ? [ids[i - 1]] : []));
  });
  const cycles = [];
  const seen = /* @__PURE__ */ new Set();
  const state = /* @__PURE__ */ new Map();
  const path = [];
  const visit = (id2) => {
    state.set(id2, "visiting");
    path.push(id2);
    for (const dep of deps.get(id2) ?? []) {
      if (state.get(dep) === "visiting") {
        const cycle = path.slice(path.indexOf(dep));
        const start2 = cycle.reduce((best, c) => ids.indexOf(c) < ids.indexOf(best) ? c : best);
        const rotated = [...cycle.slice(cycle.indexOf(start2)), ...cycle.slice(0, cycle.indexOf(start2))];
        const key2 = rotated.join(",");
        if (!seen.has(key2)) {
          seen.add(key2);
          cycles.push([...rotated, start2]);
        }
      } else if (!state.has(dep)) {
        visit(dep);
      }
    }
    path.pop();
    state.set(id2, "done");
  };
  for (const id2 of ids) if (!state.has(id2)) visit(id2);
  return cycles;
}
function planPriority(value) {
  return PRIORITIES.find((p) => p === value) ?? null;
}
function planApproval(value) {
  if (value === void 0) return "otimista";
  return APPROVAL_MODES.find((m) => m === value) ?? null;
}
function planDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  if (typeof value !== "string") return null;
  const m = ISO_DATE.exec(value.trim());
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? value.trim() : null;
}
function fold(value) {
  return typeof value === "string" ? value.normalize("NFD").replace(new RegExp("\\p{M}", "gu"), "").trim().toLowerCase() : "";
}
function show(value) {
  return typeof value === "string" ? `"${value}"` : JSON.stringify(value) ?? String(value);
}
function nonEmptyString(value) {
  return typeof value === "string" && value.trim() !== "";
}
function sameTitle(a, b) {
  return a.trim().toLowerCase() === b.toLowerCase();
}

// src/plan/pace.ts
var DAY_MS = 24 * 60 * 60 * 1e3;
var PACE_SAMPLE = 10;
var PACE_MIN = 3;
var DEADLINE_LABEL = {
  concluido: "conclu\xEDdo",
  "sem-meta": "sem meta",
  "no-prazo": "no prazo",
  "em-risco": "em risco",
  atrasado: "atrasado",
  "sem-historico": "sem hist\xF3rico"
};
var delivered = (phase) => phase.status === "concluida" || phase.status === "entregue";
function dayStart(day) {
  return day === null ? Number.NaN : Date.parse(`${day}T00:00:00Z`);
}
function phaseDurations(plans, dates) {
  const out = [];
  for (const plan of plans) {
    const ends = /* @__PURE__ */ new Map();
    for (const phase of plan.phases) {
      if (!delivered(phase)) continue;
      const times = phase.commits.map((hash) => Date.parse(dates.get(hash) ?? "")).filter(Number.isFinite);
      if (times.length) ends.set(phase.id, Math.min(...times));
    }
    for (const phase of plan.phases) {
      const end = ends.get(phase.id);
      if (end === void 0) continue;
      const starts = phase.dependsOn.length ? phase.dependsOn.map((dep) => ends.get(dep) ?? Number.NaN) : [dayStart(plan.created)];
      const start2 = Math.max(...starts);
      if (!Number.isFinite(start2) || start2 > end) continue;
      out.push({ plan: plan.id, phase: phase.id, end: new Date(end).toISOString(), days: (end - start2) / DAY_MS });
    }
  }
  return out;
}
function projectPace(durations) {
  const recent = [...durations].sort((a, b) => Date.parse(b.end) - Date.parse(a.end)).slice(0, PACE_SAMPLE);
  if (recent.length < PACE_MIN) return null;
  const days = recent.map((d) => d.days).sort((a, b) => a - b);
  const middle = days.length >> 1;
  return days.length % 2 ? days[middle] : (days[middle - 1] + days[middle]) / 2;
}
function forecast(plan, pace, active, now) {
  if (pace === null) return null;
  let days = 0;
  let pending = 0;
  for (const phase of plan.phases) {
    if (delivered(phase)) continue;
    pending++;
    if (phase.status === "ativa" && active?.plan === plan.id && active.phase === phase.id) {
      const started = Date.parse(active.startedAt);
      const elapsed = Number.isFinite(started) ? Math.max(0, (now.getTime() - started) / DAY_MS) : 0;
      days += Math.max(0, pace - elapsed);
    } else {
      days += pace;
    }
  }
  return pending ? new Date(now.getTime() + days * DAY_MS).toISOString() : null;
}
function localDay(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function deadlineStatus(plan, forecastAt, now) {
  if (plan.phases.length && plan.phases.every((p) => p.status === "concluida")) return "concluido";
  if (plan.target === null) return "sem-meta";
  if (localDay(now) > plan.target) return "atrasado";
  if (plan.phases.length && plan.phases.every(delivered)) return "no-prazo";
  if (forecastAt === null) return "sem-historico";
  return localDay(new Date(forecastAt)) > plan.target ? "em-risco" : "no-prazo";
}
function outlook(plan, pace, active, now) {
  const at = forecast(plan, pace, active, now);
  return { forecast: at, deadline: deadlineStatus(plan, at, now) };
}
function shortDate(day, now) {
  const [year, month, date] = day.split("-");
  return year === String(now.getFullYear()) ? `${date}/${month}` : `${date}/${month}/${year}`;
}
function deadlineText(plan, now) {
  const { deadline, target, forecast: at } = plan;
  if (target === null || deadline === "concluido" || deadline === "sem-meta") return null;
  const goal = `meta ${shortDate(target, now)}`;
  if (deadline === "sem-historico") return `${goal} \xB7 previs\xE3o depois de ${PACE_MIN} fases conclu\xEDdas`;
  const parts = [...at ? [`previs\xE3o ${shortDate(localDay(new Date(at)), now)}`] : [], goal];
  return `${DEADLINE_LABEL[deadline]}: ${parts.join(", ")}`;
}

// src/plan/status.ts
init_types();
var STATUS_LABEL = {
  concluida: "conclu\xEDda",
  ativa: "ativa",
  entregue: "entregue",
  bloqueada: "bloqueada",
  pendente: "pendente"
};
function readPlanLog(root, { all = false, elsewhere = false } = {}) {
  const log = readPlanStepLog(root, { all });
  return {
    ...log,
    approvalSince: readApprovalSince(root),
    elsewhere: elsewhere && !all ? readStepsElsewhere(root, log) : /* @__PURE__ */ new Map()
  };
}
function asLog(source) {
  if (!(source instanceof Map)) return source;
  return { steps: source, approvals: /* @__PURE__ */ new Map(), dates: /* @__PURE__ */ new Map(), order: /* @__PURE__ */ new Map(), approvalSince: null, elsewhere: /* @__PURE__ */ new Map() };
}
function deliveryOf(log, ref) {
  const commits = log.steps.get(ref) ?? [];
  const last = commits[0];
  if (last === void 0) return { commits, approvals: [], delivered: false, approved: false, deliveredAt: null };
  const deliveredAt = log.dates.get(last) ?? null;
  if (log.approvalSince === null || deliveredAt !== null && deliveredAt.slice(0, 10) < log.approvalSince) {
    return { commits, approvals: [], delivered: true, approved: true, deliveredAt };
  }
  const lastAt = log.order.get(last) ?? Number.POSITIVE_INFINITY;
  const approvals = (log.approvals.get(ref) ?? []).filter((hash) => (log.order.get(hash) ?? Number.POSITIVE_INFINITY) <= lastAt);
  return { commits, approvals, delivered: true, approved: approvals.length > 0, deliveredAt };
}
function planStatus(entry, source, active) {
  const log = asLog(source);
  const title = typeof entry.plan?.frontmatter.title === "string" ? entry.plan.frontmatter.title.trim() : "";
  if (!entry.plan) return { id: entry.id, title, path: entry.path, type: null, priority: null, target: null, approval: "otimista", phases: [], error: entry.error };
  const approval = planApproval(entry.plan.frontmatter.approval) ?? "otimista";
  const phases = planPhases(entry.plan);
  const deliveries = new Map(phases.map((phase) => [phase.id, deliveryOf(log, `${entry.id}/${phase.id}`)]));
  const releases = (dep) => {
    const d = deliveries.get(dep) ?? deliveryOf(log, `${entry.id}/${dep}`);
    return approval === "estrita" ? d.approved : d.delivered;
  };
  return {
    id: entry.id,
    title,
    path: entry.path,
    type: planType(entry.plan.frontmatter.type),
    priority: planPriority(entry.plan.frontmatter.priority),
    target: planDate(entry.plan.frontmatter.target),
    approval,
    phases: phases.map((phase, index) => {
      const declared = phase.yaml.data.needs;
      const needs = Array.isArray(declared) ? declared.filter((n) => typeof n === "string") : null;
      const previous = phases[index - 1];
      const dependsOn = needs ?? (previous ? [previous.id] : []);
      const blockedBy = dependsOn.filter((dep) => !releases(dep));
      const d = deliveries.get(phase.id);
      const isActive = active?.plan === entry.id && active.phase === phase.id;
      const status = d.approved ? "concluida" : isActive && (!d.delivered || startedAfter(active, d.deliveredAt)) ? "ativa" : d.delivered ? "entregue" : blockedBy.length ? "bloqueada" : "pendente";
      const elsewhere = d.delivered ? null : log.elsewhere.get(`${entry.id}/${phase.id}`) ?? null;
      const gates = phaseGates(phase.yaml.data.gates);
      return { id: phase.id, title: phase.title, status, needs, dependsOn, blockedBy, gates, commits: d.commits, approvals: d.approvals, deliveredAt: d.deliveredAt, elsewhere };
    })
  };
}
function startedAfter(active, deliveredAt) {
  const started = Date.parse(active.startedAt);
  if (!Number.isFinite(started)) return false;
  const delivered2 = deliveredAt === null ? Number.NaN : Date.parse(deliveredAt);
  return !Number.isFinite(delivered2) || Math.floor(started / 1e3) * 1e3 > delivered2;
}
function planStatusSafe(entry, source, active) {
  try {
    return planStatus(entry, source, active);
  } catch (err) {
    return { id: entry.id, title: "", path: entry.path, type: null, priority: null, target: null, approval: "otimista", phases: [], error: err.message };
  }
}
function isDelivered(phase) {
  return phase.status === "concluida" || phase.status === "entregue";
}
function pacePlan(entry, status) {
  const created = entry.plan ? planDate(entry.plan.frontmatter.created) : null;
  return { id: status.id, created, target: status.target, phases: status.phases };
}
function readPace(cwd, plans, known = /* @__PURE__ */ new Map()) {
  const hashes = plans.flatMap((plan) => plan.phases.filter(isDelivered).flatMap((p) => p.commits));
  const missing = hashes.filter((hash) => !known.has(hash));
  const dates = missing.length ? new Map([...known, ...commitDates(cwd, missing)]) : known;
  const durations = phaseDurations(plans, dates);
  return { pace: projectPace(durations), durations };
}

// src/state.ts
var STATE_FILE = ".dev/.local/state.json";
function readState(root) {
  const file = (0, import_node_path7.join)(root, STATE_FILE);
  if (!(0, import_node_fs9.existsSync)(file)) return null;
  try {
    const data = JSON.parse((0, import_node_fs9.readFileSync)(file, "utf8"));
    if (typeof data.plan !== "string" || typeof data.phase !== "string") return null;
    return { plan: data.plan, phase: data.phase, startedAt: typeof data.startedAt === "string" ? data.startedAt : "" };
  } catch {
    return null;
  }
}
var win32 = process.platform === "win32";
function writeState(root, state) {
  const file = (0, import_node_path7.join)(root, STATE_FILE);
  const dir = (0, import_node_path7.dirname)(file);
  (0, import_node_fs9.mkdirSync)(dir, { recursive: true });
  const tmp = (0, import_node_path7.join)(dir, `.state-${process.pid}-${(0, import_node_crypto.randomBytes)(6).toString("hex")}.tmp`);
  try {
    (0, import_node_fs9.writeFileSync)(tmp, `${JSON.stringify(state, null, 2)}
`, "utf8");
    (0, import_node_fs9.renameSync)(tmp, file);
  } catch (err) {
    (0, import_node_fs9.rmSync)(tmp, { force: true });
    throw err;
  }
}
function clearState(root) {
  const previous = readState(root);
  (0, import_node_fs9.rmSync)((0, import_node_path7.join)(root, STATE_FILE), { force: true });
  return previous;
}

// src/plan/approve.ts
init_find();
var AGENT_ENV = ["CLAUDECODE", "ANTIGRAVITY_AGENT", "CODEX_THREAD_ID"];
function assertHuman(action, env = process.env) {
  const name = AGENT_ENV.find((key2) => env[key2]);
  if (name) {
    throw new ProjectError(`${action} \xE9 decis\xE3o do humano e foi recusado dentro de uma sess\xE3o de agente (${name} definido): rode no seu terminal, fora da sess\xE3o, ou use o painel`);
  }
}
function emptyCommit(root, message, reflog) {
  if (!hasCommits(root)) throw new ProjectError("reposit\xF3rio sem commits: nada a registrar");
  const head = git(["rev-parse", "HEAD"], root).trim();
  const tree = git(["rev-parse", "HEAD^{tree}"], root).trim();
  const file = (0, import_node_path8.join)(git(["rev-parse", "--absolute-git-dir"], root).trim(), "BUILDERDEV_MSG");
  (0, import_node_fs10.writeFileSync)(file, message);
  try {
    const hash = git(["commit-tree", tree, "-p", head, "-F", file], root).trim();
    git(["update-ref", "-m", reflog, "HEAD", hash, head], root);
    return hash;
  } finally {
    (0, import_node_fs10.rmSync)(file, { force: true });
  }
}
function phaseStatus(root, ref) {
  const { plan: planId2, phase: phaseId2 } = parsePhaseRef(ref);
  const entry = findPlan(root, planId2);
  findPhase(entry, phaseId2);
  const log = readPlanLog(root);
  const phase = planStatus(entry, log, readState(root)).phases.find((p) => p.id === phaseId2);
  return { plan: entry.id, phase, approvalSince: log.approvalSince };
}
function notDelivered(ref, phase, approvalSince) {
  if (phase.status === "concluida" && approvalSince === null) {
    return `${ref} j\xE1 conta como conclu\xEDda: o projeto n\xE3o exige aprova\xE7\xE3o (sem approval_since em .dev/builderdev.json; builderdev sync grava)`;
  }
  if (phase.status === "concluida") return `${ref} j\xE1 est\xE1 conclu\xEDda`;
  if (phase.status === "ativa" && phase.commits.length) return `${ref} foi reaberta e est\xE1 ativa: s\xF3 a pr\xF3xima entrega pode ser aprovada`;
  return `${ref} est\xE1 ${STATUS_LABEL[phase.status]}: s\xF3 fase entregue espera valida\xE7\xE3o`;
}
function approvePhases(root, target, { all = false, env = process.env, expectedCommit } = {}) {
  assertHuman("aprovar fase", env);
  let refs;
  if (all) {
    const planId2 = target.includes("/") ? parsePhaseRef(target).plan : target.trim();
    const entry = findPlan(root, planId2);
    refs = planStatus(entry, readPlanLog(root), readState(root)).phases.filter((p) => p.status === "entregue").map((p) => `${entry.id}/${p.id}`);
    if (!refs.length) throw new ProjectError(`nenhuma fase de ${entry.id} esperando valida\xE7\xE3o`);
  } else {
    const { plan: plan2, phase, approvalSince } = phaseStatus(root, target);
    const ref = `${plan2}/${phase.id}`;
    if (phase.status !== "entregue") throw new ProjectError(notDelivered(ref, phase, approvalSince));
    if (expectedCommit && phase.commits[0] !== expectedCommit) {
      throw new ProjectError("A entrega mudou. Reabra a fase para conferir o commit atual.");
    }
    refs = [ref];
  }
  const plan = refs[0].split("/")[0];
  const subject = `chore: aprova ${plan}/${refs.map((r) => r.slice(plan.length + 1)).join(", ")}`;
  const message = `${subject}

${refs.map((r) => `${APPROVE_KEY}: ${r}`).join("\n")}
`;
  const hash = emptyCommit(root, message, `builderdev approve: ${refs.join(" ")}`);
  const state = readState(root);
  const clearedActive = state && refs.includes(`${state.plan}/${state.phase}`) ? clearState(root) : null;
  return { refs, hash, clearedActive };
}
function rejectPhase(root, target, reason, { env = process.env, now = /* @__PURE__ */ new Date(), expectedCommit } = {}) {
  assertHuman("rejeitar fase", env);
  const motive = reason.replace(/\s+/g, " ").trim();
  if (!motive) throw new ProjectError('diga o motivo da rejei\xE7\xE3o: builderdev reject <plano>/<fase> "<motivo>"');
  const { plan, phase, approvalSince } = phaseStatus(root, target);
  const ref = `${plan}/${phase.id}`;
  if (phase.status !== "entregue") throw new ProjectError(notDelivered(ref, phase, approvalSince));
  if (expectedCommit && phase.commits[0] !== expectedCommit) {
    throw new ProjectError("A entrega mudou. Reabra a fase para conferir o commit atual.");
  }
  const note = notePath(plan, phase.id);
  const file = (0, import_node_path8.join)(root, note);
  const previousNote = (0, import_node_fs10.existsSync)(file) ? (0, import_node_fs10.readFileSync)(file, "utf8").replace(/^﻿/, "").trim() : "";
  (0, import_node_fs10.mkdirSync)((0, import_node_path8.dirname)(file), { recursive: true });
  (0, import_node_fs10.writeFileSync)(file, `Rejeitada: ${motive}
${previousNote ? `${previousNote}
` : ""}`);
  const previous = readState(root);
  writeState(root, { plan, phase: phase.id, startedAt: now.toISOString() });
  return { ref, note, previous };
}

// src/harness/policy.ts
init_find();

// src/client/schema.ts
var FAIL = /* @__PURE__ */ Symbol("falha");
var MAX_ISSUES = 20;
function failWith(issues, path, message) {
  if (issues.length < MAX_ISSUES) issues.push({ path, message });
  return FAIL;
}
var child = (path, key2) => path ? `${path}.${key2}` : key2;
var FORBIDDEN_SINGLE = /[\u0000-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069]/u;
var FORBIDDEN_TEXT = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/u;
function cleanText(value, { single = false } = {}) {
  const forbidden = single ? FORBIDDEN_SINGLE : FORBIDDEN_TEXT;
  return Array.from(value).filter((char) => !forbidden.test(char)).join("");
}
function clip2(value, max) {
  if (value.length <= max) return { text: value, truncated: false };
  let end = max;
  const last = value.charCodeAt(end - 1);
  if (last >= 55296 && last <= 56319) end -= 1;
  return { text: value.slice(0, end), truncated: true };
}
function isPlainRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function str(options) {
  const { max, min = 0, pattern, single = false } = options;
  const forbidden = single ? FORBIDDEN_SINGLE : FORBIDDEN_TEXT;
  return {
    optional: false,
    run(input, path, issues) {
      if (typeof input !== "string") return failWith(issues, path, "esperado texto");
      if (input.length < min || input.length > max) return failWith(issues, path, `o texto deve ter de ${min} a ${max} caracteres`);
      if (forbidden.test(input)) return failWith(issues, path, "o texto tem caracteres de controle");
      if (pattern && !pattern.test(input)) return failWith(issues, path, "formato inv\xE1lido");
      return input;
    }
  };
}
function int(options) {
  return {
    optional: false,
    run(input, path, issues) {
      if (typeof input !== "number" || !Number.isSafeInteger(input)) return failWith(issues, path, "esperado n\xFAmero inteiro");
      if (input < options.min || input > options.max) return failWith(issues, path, `o valor deve ficar entre ${options.min} e ${options.max}`);
      return input;
    }
  };
}
function bool() {
  return {
    optional: false,
    run: (input, path, issues) => typeof input === "boolean" ? input : failWith(issues, path, "esperado verdadeiro ou falso")
  };
}
var ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
function iso() {
  return {
    optional: false,
    run(input, path, issues) {
      if (typeof input !== "string" || !ISO_UTC.test(input) || !Number.isFinite(Date.parse(input))) {
        return failWith(issues, path, "esperado instante UTC no formato ISO 8601");
      }
      return input;
    }
  };
}
function lit(expected) {
  return {
    optional: false,
    run: (input, path, issues) => input === expected ? expected : failWith(issues, path, `esperado ${JSON.stringify(expected)}`)
  };
}
function oneOf(values, options = {}) {
  return {
    optional: false,
    run(input, path, issues) {
      if (typeof input === "string" && values.includes(input)) return input;
      if (options.fallback !== void 0 && typeof input === "string") return options.fallback;
      return failWith(issues, path, `use um destes valores: ${values.join(", ")}`);
    }
  };
}
function arr(item, options) {
  return {
    optional: false,
    run(input, path, issues) {
      if (!Array.isArray(input)) return failWith(issues, path, "esperada lista");
      if (input.length > options.max) return failWith(issues, path, `a lista aceita no m\xE1ximo ${options.max} itens`);
      const out = [];
      let bad = false;
      input.forEach((value, index) => {
        const parsed = item.run(value, `${path}[${index}]`, issues);
        if (parsed === FAIL) bad = true;
        else out.push(parsed);
      });
      return bad ? FAIL : out;
    }
  };
}
function dict(item, options) {
  return {
    optional: false,
    run(input, path, issues) {
      if (!isPlainRecord(input)) return failWith(issues, path, "esperado objeto");
      const keys = Object.keys(input);
      if (keys.length > options.max) return failWith(issues, path, `o objeto aceita no m\xE1ximo ${options.max} chaves`);
      const out = /* @__PURE__ */ Object.create(null);
      let bad = false;
      for (const key2 of keys) {
        if (!options.keys.test(key2)) {
          bad = true;
          failWith(issues, child(path, key2), "chave inv\xE1lida");
          continue;
        }
        const parsed = item.run(input[key2], child(path, key2), issues);
        if (parsed === FAIL) bad = true;
        else out[key2] = parsed;
      }
      return bad ? FAIL : out;
    }
  };
}
function nullable(inner) {
  return { optional: false, run: (input, path, issues) => input === null ? null : inner.run(input, path, issues) };
}
function opt(inner) {
  return { optional: true, run: (input, path, issues) => input === void 0 ? void 0 : inner.run(input, path, issues) };
}
function anyOf(...schemas) {
  return {
    optional: false,
    run(input, path, issues) {
      for (const schema of schemas) {
        const attempt = [];
        const parsed = schema.run(input, path, attempt);
        if (parsed !== FAIL) return parsed;
      }
      return failWith(issues, path, "valor inv\xE1lido");
    }
  };
}
function obj(shape, options = {}) {
  const keys = Object.keys(shape);
  return {
    optional: false,
    run(input, path, issues) {
      if (!isPlainRecord(input)) return failWith(issues, path, "esperado objeto");
      const out = {};
      let bad = false;
      for (const key2 of keys) {
        const schema = shape[key2];
        const value = Object.hasOwn(input, key2) ? input[key2] : void 0;
        if (value === void 0) {
          if (!schema.optional) {
            bad = true;
            failWith(issues, child(path, key2), "campo obrigat\xF3rio");
          }
          continue;
        }
        const parsed = schema.run(value, child(path, key2), issues);
        if (parsed === FAIL) bad = true;
        else if (parsed !== void 0) out[key2] = parsed;
      }
      if (options.strict) {
        for (const key2 of Object.keys(input)) {
          if (!Object.hasOwn(shape, key2)) {
            bad = true;
            failWith(issues, child(path, key2), "campo desconhecido");
          }
        }
      }
      return bad ? FAIL : out;
    }
  };
}
function variant(tag, cases, options = {}) {
  const parsers = Object.fromEntries(
    Object.entries(cases).map(([name, shape]) => [name, obj({ ...shape, [tag]: lit(name) }, options)])
  );
  return {
    optional: false,
    run(input, path, issues) {
      if (!isPlainRecord(input)) return failWith(issues, path, "esperado objeto");
      const name = input[tag];
      const parser = typeof name === "string" && Object.hasOwn(parsers, name) ? parsers[name] : void 0;
      if (!parser) return failWith(issues, child(path, tag), `use um destes valores: ${Object.keys(cases).join(", ")}`);
      return parser.run(input, path, issues);
    }
  };
}
function parse(schema, input) {
  const issues = [];
  const value = schema.run(input, "", issues);
  if (value === FAIL) return { ok: false, issues: issues.length ? issues : [{ path: "", message: "valor inv\xE1lido" }] };
  return { ok: true, value };
}

// src/harness/contracts.ts
var PROTOCOL = { major: 1, minor: 1, minClientMinor: 0 };
var API_BASE = "/api/v1";
var PROTOCOL_HEADER = "x-builderdev-protocol";
var REQUEST_ID_HEADER = "x-request-id";
var REPLAYED_HEADER = "x-builderdev-replayed";
var DEFAULT_PAGE_SIZE = 50;
var MAX_PAGE_SIZE = 100;
function formatVersion({ major, minor }) {
  return `${major}.${minor}`;
}
function parseVersion(value) {
  const match = typeof value === "string" ? /^(\d{1,3})\.(\d{1,3})$/.exec(value.trim()) : null;
  return match ? { major: Number(match[1]), minor: Number(match[2]) } : null;
}
function negotiate(client, server2) {
  if (client.major !== server2.major) return { ok: false, reason: "major_mismatch" };
  if (client.minor < server2.minClientMinor) return { ok: false, reason: "client_too_old" };
  return { ok: true, minor: Math.min(client.minor, server2.minor) };
}
var id = (prefix) => str({ max: 40, pattern: new RegExp(`^${prefix}_[a-f0-9]{32}$`), single: true });
var hostId = id("hst");
var projectId = id("prj");
var sessionRef = id("ses");
var interactionId = id("int");
var eventId = id("evt");
var taskId = str({ max: 80, pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/, single: true });
var planId = str({ max: 80, pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/, single: true });
var phaseId = str({ max: 80, pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/, single: true });
var attemptId = str({
  max: 36,
  pattern: /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/,
  single: true
});
var revision = str({ max: 32, min: 32, pattern: /^[a-f0-9]{32}$/, single: true });
var confirmation = str({ max: 64, min: 64, pattern: /^[a-f0-9]{64}$/, single: true });
var requestId = str({ max: 128, min: 8, pattern: /^[A-Za-z0-9][A-Za-z0-9_.:-]{7,127}$/, single: true });
var idempotencyKey = str({ max: 128, min: 16, pattern: /^[A-Za-z0-9][A-Za-z0-9_.:-]{15,127}$/, single: true });
var cursor = str({ max: 512, min: 1, pattern: /^[A-Za-z0-9_-]+$/, single: true });
var ACTOR_KINDS = ["user", "device", "agent"];
var ACTIONS = [
  "project.read",
  "work.read",
  "attempt.preview",
  "attempt.read",
  "attempt.start",
  "attempt.deliver",
  "task.write",
  "task.decide",
  "project.write",
  "plan.decide",
  "config.write"
];
var actionName = str({ max: 64, pattern: /^[a-z]+(?:\.[a-z-]+)+$/, single: true });
var workRef = variant("kind", {
  task: { taskId },
  phase: { planId, phaseId }
});
var workKind = oneOf(["task", "phase"]);
var scope = obj({
  hostId,
  projectId,
  work: opt(workRef),
  attemptId: opt(attemptId),
  session: opt(sessionRef),
  interactionId: opt(interactionId)
});
var ERROR_STATUS = {
  invalid_request: 400,
  unauthenticated: 401,
  forbidden: 403,
  action_not_allowed: 403,
  not_found: 404,
  method_not_allowed: 405,
  conflict: 409,
  stale_revision: 409,
  precondition_failed: 409,
  attempt_indeterminate: 409,
  payload_too_large: 413,
  /** O cursor ficou fora do que o diário guarda, ou é de outro host. O cliente recomeça pelo snapshot. */
  cursor_expired: 410,
  idempotency_mismatch: 422,
  unsupported: 422,
  protocol_incompatible: 426,
  internal: 500,
  unavailable: 503
};
var RETRYABLE_ERRORS = /* @__PURE__ */ new Set(["unavailable", "internal"]);
var errorResponse = obj({
  error: obj({
    // Um host mais novo pode ter códigos que este cliente não conhece: ficam como texto.
    code: str({ max: 64, pattern: /^[a-z][a-z0-9_]*$/, single: true }),
    message: str({ max: 600 }),
    requestId: str({ max: 128, single: true }),
    retryable: bool(),
    details: opt(obj({
      issues: opt(arr(obj({ path: str({ max: 200, single: true }), message: str({ max: 300, single: true }) }), { max: 20 })),
      action: opt(actionName),
      reason: opt(str({ max: 64, pattern: /^[a-z][a-z0-9_]*$/, single: true })),
      expectedRevision: opt(revision),
      currentRevision: opt(revision),
      attemptId: opt(attemptId),
      supported: opt(obj({ major: int({ min: 0, max: 999 }), minMinor: int({ min: 0, max: 999 }), maxMinor: int({ min: 0, max: 999 }) }))
    }))
  })
});
function page(item) {
  return obj({ items: arr(item, { max: MAX_PAGE_SIZE }), nextCursor: nullable(cursor) });
}
var CAPABILITIES = [
  "projects.list",
  "work.list",
  "work.read",
  "attempts.preview",
  "attempts.start",
  "attempts.read",
  "commands.idempotency",
  "commands.expected-revision",
  "attempts.snapshot",
  "events.read"
];
var metaResponse = obj({
  protocol: obj({ major: int({ min: 0, max: 999 }), minor: int({ min: 0, max: 999 }), minClientMinor: int({ min: 0, max: 999 }) }),
  host: obj({ id: hostId }),
  server: obj({ name: str({ max: 40, single: true }), version: str({ max: 40, single: true }) }),
  capabilities: arr(str({ max: 64, pattern: /^[a-z][a-z.-]*$/, single: true }), { max: 64 }),
  /** Quem o host reconhece neste pedido. O corpo nunca declara papel. */
  actor: obj({ kind: oneOf(ACTOR_KINDS), id: str({ max: 128, single: true }) })
});
var projectSummary = obj({
  id: projectId,
  name: str({ max: 200, single: true }),
  kind: oneOf(["git", "builderdev"], { fallback: "git" }),
  lastActivity: nullable(iso()),
  allowedActions: arr(actionName, { max: 32 })
});
var projectPage = page(projectSummary);
var ATTEMPT_STATES = [
  "fila",
  "iniciando",
  "executando",
  "aguardando-entrada",
  "cancelamento-solicitado",
  "encerrada",
  "falha",
  "cancelada",
  "indeterminada",
  "consulta-indisponivel",
  "desconhecido"
];
var attemptSummary = obj({
  id: attemptId,
  work: workRef,
  state: oneOf(ATTEMPT_STATES, { fallback: "desconhecido" }),
  session: nullable(obj({ ref: sessionRef })),
  observedAt: iso(),
  result: opt(obj({ text: str({ max: 8e3 }), truncated: bool() })),
  notice: opt(str({ max: 500 }))
});
var attemptResponse = obj({ attempt: attemptSummary });
var OUTCOME_CODES = ["encerrada", "falha", "cancelada"];
var attemptRecord = obj({
  id: attemptId,
  projectId,
  work: workRef,
  state: oneOf(ATTEMPT_STATES, { fallback: "desconhecido" }),
  /** Cresce a cada evento da tentativa. Evento com versão que não é a seguinte nunca é aplicado. */
  version: int({ min: 1, max: Number.MAX_SAFE_INTEGER }),
  session: nullable(obj({ ref: sessionRef })),
  outcome: nullable(obj({ code: oneOf([...OUTCOME_CODES, "desconhecido"], { fallback: "desconhecido" }), at: iso() })),
  delivered: bool(),
  /** Veio do arquivo local do piloto (f1), importado uma única vez. */
  imported: bool(),
  createdAt: iso(),
  updatedAt: iso()
});
var delegation = obj({
  /** Elegível pela regra do host. A prévia ainda confere clone, executor e perfil antes de qualquer envio. */
  eligible: bool(),
  blockedBy: opt(str({ max: 64, pattern: /^[a-z][a-z0-9_]*$/, single: true }))
});
var workSummaryShape = {
  ref: workRef,
  title: str({ max: 300, single: true }),
  status: str({ max: 40, single: true }),
  owner: opt(str({ max: 40, single: true })),
  revision,
  updatedAt: nullable(iso())
};
var workSummary = obj(workSummaryShape);
var workPage = page(workSummary);
var workDetail = obj({
  ...workSummaryShape,
  body: str({ max: 65536 }),
  bodyTruncated: bool(),
  plan: opt(nullable(str({ max: 80, single: true }))),
  tags: arr(str({ max: 60, single: true }), { max: 50 }),
  needs: opt(arr(str({ max: 80, single: true }), { max: 50 })),
  gates: opt(arr(str({ max: 40, single: true }), { max: 20 })),
  allowedActions: arr(actionName, { max: 32 }),
  delegation,
  attempt: nullable(obj({ id: attemptId, linked: bool() }))
});
var workResponse = obj({ work: workDetail });
var attemptPreview = obj({
  work: workRef,
  revision,
  baseCommit: str({ max: 64, min: 40, pattern: /^[a-f0-9]{40,64}$/, single: true }),
  executor: obj({ name: str({ max: 40, single: true }), version: str({ max: 40, single: true }) }),
  target: obj({ provider: str({ max: 128, single: true }), model: str({ max: 128, single: true }) }),
  /** Texto integral que seguirá para o executor e para o provedor. */
  context: obj({ text: str({ max: 32768 }), bytes: int({ min: 0, max: 262144 }) }),
  /** Prova do que foi visto. Muda com a tarefa, o commit, o contexto ou o destino; vale só neste host. */
  confirmation
});
var attemptPreviewResponse = obj({ preview: attemptPreview });
var commandMeta = obj(
  { requestId, idempotencyKey, expectedRevision: opt(revision) },
  { strict: true }
);
var startAttemptCommand = obj({ meta: commandMeta, confirmation }, { strict: true });
var pageQuery = obj({ limit: opt(int({ min: 1, max: MAX_PAGE_SIZE })), cursor: opt(cursor) });
var workQuery = obj({ limit: opt(int({ min: 1, max: MAX_PAGE_SIZE })), cursor: opt(cursor), kind: opt(workKind) });
var eventEnvelope = obj({
  id: eventId,
  /** Sequência do host: cresce sem lacunas e serve de cursor de retomada. */
  seq: int({ min: 1, max: Number.MAX_SAFE_INTEGER }),
  at: iso(),
  type: str({ max: 64, pattern: /^[a-z]+(?:\.[a-z_]+)+$/, single: true }),
  scope,
  /** Versão da entidade depois do evento, para descartar eventos fora de ordem. */
  version: int({ min: 0, max: Number.MAX_SAFE_INTEGER }),
  correlationId: opt(requestId),
  /** Conteúdo reduzido: só escalares curtos. Texto de conversa e caminhos ficam fora do evento. */
  data: dict(anyOf(str({ max: 256, single: true }), int({ min: -Number.MAX_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER }), bool()), {
    max: 16,
    keys: /^[a-z][A-Za-z0-9_]{0,39}$/
  })
});
var eventsQuery = obj({ after: opt(cursor), limit: opt(int({ min: 1, max: MAX_PAGE_SIZE })) });
var eventsResponse = obj({
  items: arr(eventEnvelope, { max: MAX_PAGE_SIZE }),
  /**
   * Onde retomar: o último evento devolvido, ou o fim do diário quando nada novo é visível a este ator. Sempre presente,
   * porque a sequência é do host inteiro e os eventos de projetos sem acesso não aparecem (a sequência pode saltar).
   */
  cursor,
  /** Há mais eventos já gravados além desta página. */
  hasMore: bool()
});
var snapshotPage = obj({
  asOf: cursor,
  items: arr(attemptRecord, { max: MAX_PAGE_SIZE }),
  nextCursor: nullable(cursor)
});

// src/harness/policy.ts
var LEVELS = ["read", "reply", "control", "approve"];
var RULES = {
  "project.read": { level: "read", humanOnly: false, delegable: true, label: "consultar projeto" },
  "work.read": { level: "read", humanOnly: false, delegable: true, label: "consultar trabalho" },
  "attempt.preview": { level: "read", humanOnly: false, delegable: true, label: "ver a pr\xE9via da tentativa" },
  "attempt.read": { level: "read", humanOnly: false, delegable: true, label: "consultar tentativa" },
  "attempt.start": { level: "control", humanOnly: true, delegable: true, label: "iniciar tentativa" },
  "attempt.deliver": { level: "control", humanOnly: true, delegable: true, label: "registrar entrega" },
  "task.write": { level: "control", humanOnly: false, delegable: true, label: "alterar tarefa" },
  "task.decide": { level: "approve", humanOnly: true, delegable: true, label: "concluir, descartar ou validar tarefa" },
  "project.write": { level: "control", humanOnly: false, delegable: true, label: "alterar projeto" },
  "plan.decide": { level: "approve", humanOnly: true, delegable: true, label: "aprovar ou rejeitar fase" },
  "config.write": { level: "control", humanOnly: false, delegable: false, label: "alterar a configura\xE7\xE3o do host" }
};
function actorFromEnv(env = process.env) {
  const via = AGENT_ENV.find((key2) => env[key2]);
  return via ? { kind: "agent", id: "agent:local", via } : { kind: "user", id: "user:local" };
}
function authorize(actor, action, options = {}) {
  const rule = Object.hasOwn(RULES, action) ? RULES[action] : void 0;
  const label = options.label ?? rule?.label ?? action;
  const deny = (reason, message) => ({ allowed: false, reason, message });
  if (!rule) return deny("unknown_action", `${label}: a\xE7\xE3o desconhecida`);
  if (rule.humanOnly && actor.kind !== "user") {
    return deny(
      "human_only",
      actor.via ? `${label} \xE9 decis\xE3o do humano e foi recusado dentro de uma sess\xE3o de agente (${actor.via} definido): rode no seu terminal, fora da sess\xE3o, ou use o painel` : `${label} \xE9 decis\xE3o do humano e foi recusado: o ator \xE9 ${actor.kind}`
    );
  }
  if (!actor.grants) {
    return actor.kind === "device" ? deny("no_grant", `${label}: o dispositivo n\xE3o tem concess\xF5es`) : { allowed: true };
  }
  if (!rule.delegable) return deny("not_delegable", `${label}: n\xE3o pode ser concedido a este ator`);
  if (!options.projectId) return deny("no_scope", `${label}: informe o projeto`);
  const level = Object.hasOwn(actor.grants, options.projectId) ? actor.grants[options.projectId] : void 0;
  if (!level) return deny("no_grant", `${label}: o ator n\xE3o tem acesso a este projeto`);
  if (LEVELS.indexOf(level) < LEVELS.indexOf(rule.level)) {
    return deny("insufficient_level", `${label}: a concess\xE3o neste projeto \xE9 s\xF3 ${level}`);
  }
  return { allowed: true };
}
function allowedActions(actor, projectId2) {
  return ACTIONS.filter((action) => action !== "config.write" && authorize(actor, action, { projectId: projectId2 }).allowed);
}
var escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function redactPaths(text, known = []) {
  const insensitive = process.platform === "win32";
  const roots = /* @__PURE__ */ new Set();
  for (const root of known) {
    if (root.length < 3) continue;
    roots.add(root);
    roots.add(root.replaceAll("\\", "/"));
    roots.add(root.replaceAll("/", "\\"));
  }
  let out = text;
  for (const root of [...roots].sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(escapeRegExp(root), insensitive ? "gi" : "g"), "<local>");
  }
  return out.replace(/(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s"'`<>|*?]*/g, "<caminho>").replace(/\\\\[^\s\\"'`<>|]+\\[^\s"'`<>|]*/g, "<caminho>").replace(/(^|[\s"'`(=])\/(?:home|Users|root|var|tmp|etc|opt|mnt|private|srv|usr)\/[^\s"'`<>|)]*/g, "$1<caminho>");
}

// src/harness/service.ts
var import_node_crypto6 = require("node:crypto");
var import_node_fs21 = require("node:fs");
var import_node_os2 = require("node:os");
var import_node_path19 = require("node:path");
init_find();

// src/tasks/store.ts
var import_node_fs13 = require("node:fs");
var import_node_path11 = require("node:path");
var import_yaml4 = __toESM(require_dist(), 1);
init_find();
init_gates();

// src/tasks/index.ts
var import_node_fs12 = require("node:fs");
var import_node_path10 = require("node:path");

// src/tasks/schema.ts
var import_node_fs11 = require("node:fs");
var import_node_path9 = require("node:path");
var import_yaml3 = __toESM(require_dist(), 1);
init_find();
var TASKS_DIR = ".dev/tasks";
var TASK_INDEX_FILE = "index.md";
var TASK_STATUSES = [
  "ideia",
  "pronto",
  "em-andamento",
  "aguardando-validacao",
  "concluida",
  "descartada"
];
var TASK_OWNERS = ["humano", "agente"];
var TASK_LEVELS = ["alta", "baixa"];
var SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
var ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
var RESERVED_SLUGS = /* @__PURE__ */ new Set(["index", "batch"]);
var KNOWN_FIELDS = /* @__PURE__ */ new Set([
  "id",
  "title",
  "status",
  "owner",
  "urgency",
  "importance",
  "module",
  "tags",
  "skills",
  "plan",
  "created",
  "updated",
  "order",
  "rejectionReason"
]);
var TaskParseError = class extends Error {
  constructor(message, line) {
    super(message);
    this.line = line;
    this.name = "TaskParseError";
  }
  line;
};
var TaskConflictError = class extends ProjectError {
  constructor(message) {
    super(message);
    this.name = "TaskConflictError";
  }
};
var TaskValidationError = class extends ProjectError {
  constructor(message) {
    super(message);
    this.name = "TaskValidationError";
  }
};
function slugifyTitle(title) {
  const clean = title.normalize("NFD").replace(new RegExp("\\p{M}", "gu"), "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64).replace(/-+$/g, "");
  const base = clean || "tarefa";
  return RESERVED_SLUGS.has(base) ? `${base}-tarefa` : base;
}
function isValidPlanRef(value) {
  const trimmed = value.trim();
  return trimmed !== "" && trimmed !== "." && trimmed !== ".." && !/[/\\\0\s]/.test(trimmed) && !trimmed.includes("..");
}
function isValidTaskUpdated(value) {
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (planDate(trimmed) !== null) return true;
  return ISO_TS_RE.test(trimmed) && planDate(trimmed.slice(0, 10)) !== null && !Number.isNaN(Date.parse(trimmed));
}
function normalizeUpdated(value) {
  if (value === void 0 || value === null) return void 0;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? void 0 : value.toISOString();
  if (typeof value === "string" && value.trim()) return value.trim();
  return void 0;
}
function parseTaskSource(source, path = "") {
  const bom = source.startsWith("\uFEFF") ? "\uFEFF" : "";
  const text = source.slice(bom.length);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") {
    throw new TaskParseError("frontmatter ausente: a tarefa deve come\xE7ar com uma linha '---' seguida do YAML", 1);
  }
  const closeIndex = lines.findIndex((l, i) => i > 0 && (l.trim() === "---" || l.trim() === "..."));
  if (closeIndex < 0) {
    throw new TaskParseError("frontmatter sem fechamento: falta a linha '---' que encerra o YAML", 1);
  }
  const yamlText = lines.slice(1, closeIndex).join("\n");
  const lineCounter = new import_yaml3.LineCounter();
  const doc = (0, import_yaml3.parseDocument)(yamlText, { lineCounter });
  const fileLine = (offset) => lineCounter.linePos(offset).line + 1;
  const firstError = doc.errors[0];
  if (firstError) {
    const reason = (firstError.message.split("\n")[0] ?? "").replace(/ at line \d+, column \d+:?$/, "");
    throw new TaskParseError(`frontmatter inv\xE1lido: ${reason}`, fileLine(firstError.pos[0]));
  }
  if (!(0, import_yaml3.isMap)(doc.contents)) {
    throw new TaskParseError("frontmatter inv\xE1lido: o YAML deve ser um mapeamento (chave: valor)", 2);
  }
  const fieldLines = {};
  for (const { key: key2 } of doc.contents.items) {
    if ((0, import_yaml3.isScalar)(key2) && key2.range) fieldLines[String(key2.value)] = fileLine(key2.range[0]);
  }
  const rawBody = lines.slice(closeIndex + 1);
  if (rawBody.length > 0 && rawBody[0] === "") rawBody.shift();
  while (rawBody.length > 0 && rawBody[rawBody.length - 1] === "") rawBody.pop();
  const slug = path ? (0, import_node_path9.basename)(path).replace(/\.md$/, "") : "";
  return {
    path,
    slug,
    bom,
    eol,
    yamlText,
    frontmatter: doc.toJS() ?? {},
    fieldLines,
    bodyStartLine: closeIndex + 2,
    body: rawBody.join("\n"),
    lines
  };
}
function validateTask(parsed) {
  const problems = [];
  const fm = parsed.frontmatter;
  const at = (field2) => parsed.fieldLines[field2] ?? 1;
  const error = (field2, code, message) => problems.push({ line: at(field2), severity: "erro", code, message });
  const warn = (field2, code, message) => problems.push({ line: at(field2), severity: "aviso", code, message });
  if (typeof fm.id !== "string" || !fm.id.trim()) {
    error("id", "task-field-missing", 'campo "id" ausente ou vazio');
  } else if (!SLUG_RE.test(fm.id) || RESERVED_SLUGS.has(fm.id)) {
    error("id", "task-id-invalid", `"id" inv\xE1lido ("${fm.id}"): use slug min\xFAsculo com h\xEDfens`);
  } else if (parsed.slug && parsed.slug !== fm.id) {
    error("id", "task-id-mismatch", `campo "id" ("${fm.id}") difere do nome do arquivo "${parsed.slug}.md"`);
  }
  if (typeof fm.title !== "string" || !fm.title.trim()) {
    error("title", "task-field-missing", 'campo "title" ausente ou vazio');
  }
  checkEnum("status", TASK_STATUSES, "task-status-invalid");
  checkEnum("owner", TASK_OWNERS, "task-owner-invalid");
  checkEnum("urgency", TASK_LEVELS, "task-urgency-invalid");
  checkEnum("importance", TASK_LEVELS, "task-importance-invalid");
  if (fm.module !== void 0 && fm.module !== null) {
    if (typeof fm.module !== "string" || !fm.module.trim()) {
      error("module", "task-field-invalid", '"module" deve ser texto n\xE3o vazio ou null');
    }
  }
  for (const field2 of ["tags", "skills"]) {
    const val = fm[field2];
    if (val !== void 0 && val !== null) {
      if (!Array.isArray(val) || !val.every((item) => typeof item === "string" && item.trim() !== "")) {
        error(field2, "task-field-invalid", `"${field2}" deve ser uma lista de textos n\xE3o vazios`);
      }
    }
  }
  if (fm.plan !== void 0 && fm.plan !== null) {
    if (typeof fm.plan !== "string" || !isValidPlanRef(fm.plan)) {
      error("plan", "task-field-invalid", '"plan" deve ser o id de um plano v\xE1lido ou null');
    }
  }
  if (fm.created === void 0 || fm.created === null || fm.created === "") {
    error("created", "task-field-missing", 'campo "created" ausente: use a data AAAA-MM-DD');
  } else if (planDate(fm.created) === null) {
    error("created", "task-date-invalid", `"created" deve ser uma data AAAA-MM-DD, n\xE3o "${String(fm.created)}"`);
  }
  if (fm.updated !== void 0 && fm.updated !== null && !isValidTaskUpdated(fm.updated)) {
    error("updated", "task-date-invalid", `"updated" deve ser data AAAA-MM-DD ou timestamp ISO, n\xE3o "${String(fm.updated)}"`);
  }
  if (fm.order !== void 0 && fm.order !== null) {
    if (typeof fm.order !== "number" || !Number.isInteger(fm.order)) {
      error("order", "task-order-invalid", '"order" deve ser um n\xFAmero inteiro');
    }
  }
  if (fm.rejectionReason !== void 0 && fm.rejectionReason !== null && typeof fm.rejectionReason !== "string") {
    error("rejectionReason", "task-field-invalid", '"rejectionReason" deve ser texto ou null');
  }
  for (const key2 of Object.keys(fm)) {
    if (!KNOWN_FIELDS.has(key2)) {
      warn(key2, "task-field-unknown", `campo "${key2}" n\xE3o faz parte do schema de tarefa e \xE9 ignorado`);
    }
  }
  return problems.sort((a, b) => a.line - b.line);
  function checkEnum(field2, allowed, code) {
    const val = fm[field2];
    if (val === void 0 || val === null || val === "") {
      error(field2, "task-field-missing", `campo "${field2}" ausente: use ${allowed.join(" | ")}`);
    } else if (typeof val !== "string" || !allowed.includes(val)) {
      error(field2, code, `"${field2}" inv\xE1lido ("${String(val)}"): use ${allowed.join(" | ")}`);
    }
  }
}
function taskFromParsed(parsed, displayPath = parsed.path) {
  const firstError = validateTask(parsed).find((p) => p.severity === "erro");
  if (firstError) throw new TaskParseError(firstError.message, firstError.line);
  const fm = parsed.frontmatter;
  const list2 = (v) => Array.isArray(v) ? v.map((item) => String(item).trim()).filter(Boolean) : [];
  const updated = normalizeUpdated(fm.updated);
  const order = typeof fm.order === "number" && Number.isInteger(fm.order) ? fm.order : void 0;
  const rejectionReason = typeof fm.rejectionReason === "string" && fm.rejectionReason.trim() ? fm.rejectionReason.trim() : void 0;
  return {
    id: String(fm.id).trim(),
    title: String(fm.title).trim(),
    status: fm.status,
    owner: fm.owner,
    urgency: fm.urgency,
    importance: fm.importance,
    module: typeof fm.module === "string" && fm.module.trim() ? fm.module.trim() : null,
    tags: list2(fm.tags),
    skills: list2(fm.skills),
    plan: typeof fm.plan === "string" && fm.plan.trim() ? fm.plan.trim() : null,
    created: planDate(fm.created),
    ...updated !== void 0 ? { updated } : {},
    ...order !== void 0 ? { order } : {},
    ...rejectionReason !== void 0 ? { rejectionReason } : {},
    body: parsed.body,
    path: displayPath
  };
}
function serializeTask(fm, body = "", eol = "\n") {
  const obj2 = {
    id: fm.id,
    title: fm.title,
    status: fm.status,
    owner: fm.owner,
    urgency: fm.urgency,
    importance: fm.importance
  };
  if (fm.module !== void 0 && fm.module !== null) obj2.module = fm.module;
  obj2.tags = fm.tags ?? [];
  obj2.skills = fm.skills ?? [];
  obj2.plan = fm.plan ?? null;
  obj2.created = fm.created;
  if (fm.updated !== void 0) obj2.updated = fm.updated;
  if (fm.order !== void 0) obj2.order = fm.order;
  if (fm.rejectionReason !== void 0 && fm.rejectionReason !== null) obj2.rejectionReason = fm.rejectionReason;
  const yamlBlock = (0, import_yaml3.stringify)(obj2, { lineWidth: 0 }).replace(/\r?\n+$/, "");
  const cleanBody = body.replace(/^\r?\n+|\r?\n+$/g, "");
  const bodyBlock = cleanBody ? `${eol}${eol}${cleanBody.replace(/\r?\n/g, eol)}${eol}` : eol;
  return `---${eol}${yamlBlock.replace(/\r?\n/g, eol)}${eol}---${bodyBlock}`;
}
var PATCH_KEY_ORDER = [
  "id",
  "title",
  "status",
  "owner",
  "urgency",
  "importance",
  "module",
  "tags",
  "skills",
  "plan",
  "created",
  "updated",
  "order",
  "rejectionReason"
];
function applyTaskPatch(source, patch) {
  const parsed = parseTaskSource(source, "");
  const doc = (0, import_yaml3.parseDocument)(parsed.yamlText);
  for (const key2 of PATCH_KEY_ORDER) {
    if (!(key2 in patch) || patch[key2] === void 0) continue;
    const value = patch[key2];
    if ((key2 === "order" || key2 === "updated" || key2 === "rejectionReason") && value === null) {
      doc.delete(key2);
    } else {
      doc.set(key2, value);
    }
  }
  const yamlBlock = doc.toString({ lineWidth: 0 }).replace(/\r?\n+$/, "");
  const nextBody = (patch.body !== void 0 ? patch.body : parsed.body).replace(/^\r?\n+|\r?\n+$/g, "");
  const { bom, eol } = parsed;
  const bodyBlock = nextBody ? `${eol}${eol}${nextBody.replace(/\r?\n/g, eol)}${eol}` : eol;
  return `${bom}---${eol}${yamlBlock.replace(/\r?\n/g, eol)}${eol}---${bodyBlock}`;
}
var STATUS_RANK = {
  "aguardando-validacao": 0,
  "em-andamento": 1,
  pronto: 2,
  ideia: 3,
  concluida: 4,
  descartada: 5
};
function sortTasks(tasks) {
  return [...tasks].sort((a, b) => {
    const rankDiff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
    if (rankDiff !== 0) return rankDiff;
    const orderA = a.order ?? Number.POSITIVE_INFINITY;
    const orderB = b.order ?? Number.POSITIVE_INFINITY;
    if (orderA !== orderB) return orderA - orderB;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}
function listTaskFiles(root) {
  const dir = (0, import_node_path9.join)(root, TASKS_DIR);
  if (!(0, import_node_fs11.existsSync)(dir) || !(0, import_node_fs11.statSync)(dir).isDirectory()) return [];
  return (0, import_node_fs11.readdirSync)(dir).filter((f) => f.endsWith(".md") && f !== TASK_INDEX_FILE).sort((a, b) => a < b ? -1 : a > b ? 1 : 0).map((f) => (0, import_node_path9.join)(dir, f));
}
function readTaskFile(filePath, displayPath = filePath) {
  const parsed = parseTaskSource((0, import_node_fs11.readFileSync)(filePath, "utf8"), filePath);
  return taskFromParsed(parsed, displayPath);
}
function loadTasks(root) {
  const tasks = [];
  const skipped = [];
  for (const file of listTaskFiles(root)) {
    const rel = `${TASKS_DIR}/${(0, import_node_path9.basename)(file)}`;
    try {
      tasks.push(readTaskFile(file, rel));
    } catch (err) {
      if (!(err instanceof TaskParseError)) throw err;
      skipped.push({ path: file, line: err.line, message: err.message });
    }
  }
  return { tasks: sortTasks(tasks), skipped };
}
function validateTaskMove(current, next, opts = {}) {
  const targetStatus = next.status ?? current.status;
  const statusChanged = targetStatus !== current.status;
  if (opts.fromReview) {
    assertHuman("validar tarefa", opts.env);
    if (current.status !== "aguardando-validacao") {
      throw new TaskConflictError(`tarefa est\xE1 em "${current.status}": s\xF3 tarefas em aguardando-validacao podem ser validadas`);
    }
    if (targetStatus !== "concluida" && targetStatus !== "em-andamento") {
      throw new TaskConflictError(`revis\xE3o s\xF3 move para concluida ou em-andamento, n\xE3o "${targetStatus}"`);
    }
    if (targetStatus === "em-andamento" && !opts.motivo?.trim()) {
      throw new TaskValidationError("diga o motivo da rejei\xE7\xE3o para devolver a tarefa");
    }
    return;
  }
  if (opts.fromBoard && next.owner !== void 0 && next.owner !== current.owner && ["em-andamento", "aguardando-validacao", "concluida"].includes(current.status)) {
    throw new TaskConflictError("a atribui\xE7\xE3o pode ser alterada em Ideias ou A fazer");
  }
  if (!statusChanged) return;
  if (targetStatus === "concluida" || targetStatus === "descartada") {
    assertHuman("concluir/descartar tarefa", opts.env);
  }
  if (opts.fromBoard) {
    if (targetStatus === "aguardando-validacao") {
      throw new TaskConflictError("n\xE3o \xE9 permitido mover manualmente para aguardando-validacao pelo painel");
    }
    if (current.status === "aguardando-validacao") {
      throw new TaskConflictError("tarefa em aguardando-validacao s\xF3 sai por Conferir (aprovar) ou Rejeitar");
    }
  }
  if (current.owner === "agente" && current.status === "em-andamento" && targetStatus === "concluida") {
    throw new TaskConflictError("tarefa de agente em andamento n\xE3o pode ir direto para concluida: precisa passar por aguardando-validacao");
  }
  if (current.status === "aguardando-validacao") {
    assertHuman("validar ou devolver tarefa em aguardando-validacao", opts.env);
    if (targetStatus === "em-andamento" && !opts.motivo?.trim()) {
      throw new TaskValidationError("diga o motivo da rejei\xE7\xE3o para devolver a tarefa");
    }
  }
}

// src/tasks/index.ts
var TASKS_INDEX_HEADER = "<!-- GERADO por builderdev; n\xE3o editar -->";
function cleanOneLine(text) {
  return text.replace(/\s+/g, " ").trim();
}
function formatTasksIndex(tasks) {
  const sorted = sortTasks(tasks);
  const open = sorted.filter((t) => t.status !== "concluida" && t.status !== "descartada");
  const doneCount = sorted.filter((t) => t.status === "concluida").length;
  const discardedCount = sorted.filter((t) => t.status === "descartada").length;
  const stats = [`${open.length} ${open.length === 1 ? "aberta" : "abertas"}`];
  if (doneCount > 0) stats.push(`${doneCount} ${doneCount === 1 ? "conclu\xEDda" : "conclu\xEDdas"}`);
  if (discardedCount > 0) stats.push(`${discardedCount} ${discardedCount === 1 ? "descartada" : "descartadas"}`);
  const lines = open.map((t) => {
    const meta = [
      t.status,
      t.owner,
      `u:${t.urgency} i:${t.importance}`,
      ...t.module ? [cleanOneLine(t.module)] : [],
      ...t.plan ? [`plano:${t.plan}`] : []
    ].join(" \xB7 ");
    return `- [${t.id}](${t.id}.md) \xB7 ${meta} - ${cleanOneLine(t.title)}`;
  });
  return [TASKS_INDEX_HEADER, `# Tarefas \xB7 ${stats.join(" \xB7 ")}`, "", ...lines, ""].join("\n");
}
function reindexTasks(root) {
  const dir = (0, import_node_path10.join)(root, TASKS_DIR);
  if (!(0, import_node_fs12.existsSync)(dir) || !(0, import_node_fs12.statSync)(dir).isDirectory()) return null;
  const { tasks, skipped } = loadTasks(root);
  const content = formatTasksIndex(tasks);
  const file = (0, import_node_path10.join)(dir, TASK_INDEX_FILE);
  const changed = !(0, import_node_fs12.existsSync)(file) || (0, import_node_fs12.readFileSync)(file, "utf8") !== content;
  if (changed) (0, import_node_fs12.writeFileSync)(file, content, "utf8");
  const lines = content.endsWith("\n") ? content.split("\n").length - 1 : content.split("\n").length;
  const open = tasks.filter((t) => t.status !== "concluida" && t.status !== "descartada").length;
  return {
    path: `${TASKS_DIR}/${TASK_INDEX_FILE}`,
    entries: tasks.length,
    open,
    lines,
    changed,
    skipped
  };
}

// src/tasks/store.ts
function moveTasksInBoard(moving, order, opts) {
  const { status, owner } = moving;
  const current = findTask(moving.root, moving.id);
  const stale = () => new TaskConflictError("a ordem da c\xE9lula mudou. Atualize o Quadro e tente novamente.");
  if ((current.updated ?? null) !== moving.updated) throw stale();
  validateTaskMove(current, { status, owner }, opts);
  const targets = /* @__PURE__ */ new Map();
  const movingKey = `${moving.root}\0${moving.id}`;
  targets.set(movingKey, { ...moving, patch: { status, owner } });
  const seen = /* @__PURE__ */ new Set();
  for (const item of order) {
    const key2 = `${item.root}\0${item.id}`;
    if (seen.has(key2)) throw new TaskValidationError("tarefa repetida na ordem da c\xE9lula");
    seen.add(key2);
    const existing = targets.get(key2);
    const task = existing ? current : findTask(item.root, item.id);
    if ((task.updated ?? null) !== item.updated || !existing && task.status !== status) {
      throw stale();
    }
    targets.set(key2, { ...item, patch: { ...existing?.patch, order: item.order } });
  }
  const updatedIso = (opts.now ?? /* @__PURE__ */ new Date()).toISOString();
  const writes = [...targets.values()].map(({ root, id: id2, patch }) => {
    validatePatchFields(patch);
    const file = taskFilePath(root, id2);
    const original = (0, import_node_fs13.readFileSync)(file, "utf8");
    return { root, id: id2, file, original, next: applyTaskPatch(original, buildYamlPatch(patch, updatedIso)) };
  });
  const indexes = [...new Set(writes.map(({ root }) => root))].map((root) => {
    const file = (0, import_node_path11.join)(root, TASKS_DIR, TASK_INDEX_FILE);
    return { root, file, original: (0, import_node_fs13.existsSync)(file) ? (0, import_node_fs13.readFileSync)(file, "utf8") : null };
  });
  const attempted = [];
  try {
    for (const write of writes) {
      attempted.push(write);
      (0, import_node_fs13.writeFileSync)(write.file, write.next, "utf8");
    }
    for (const index of indexes) {
      attempted.push(index);
      reindexTasks(index.root);
    }
    return writes.map(({ root, id: id2, file }) => ({ ...readTaskFile(file, `${TASKS_DIR}/${id2}.md`), root }));
  } catch (err) {
    const failures = [];
    for (const { file, original } of attempted.reverse()) {
      try {
        if (original !== null) (0, import_node_fs13.writeFileSync)(file, original, "utf8");
        else if ((0, import_node_fs13.existsSync)(file)) (0, import_node_fs13.unlinkSync)(file);
      } catch (restoreError) {
        failures.push(restoreError);
      }
    }
    if (failures.length) throw new AggregateError([err, ...failures], "Falha ao restaurar a ordem das tarefas");
    throw err;
  }
}
function localDay2(now) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
function ensureDevExists(root) {
  if (!(0, import_node_fs13.existsSync)((0, import_node_path11.join)(root, ".dev"))) {
    throw new ProjectError("nenhuma pasta .dev/ encontrada: rode builderdev init antes");
  }
}
function assertValidEnum(value, allowed, label) {
  if (typeof value !== "string" || !allowed.includes(value)) {
    throw new TaskValidationError(`${label} inv\xE1lido ("${String(value)}"): use ${allowed.join(" | ")}`);
  }
  return value;
}
function normalizeStringList(list2, field2) {
  if (!list2) return [];
  const out = [];
  for (const item of list2) {
    if (typeof item !== "string") throw new TaskValidationError(`"${field2}" deve conter apenas textos`);
    const trimmed = item.trim();
    if (trimmed) out.push(trimmed);
  }
  return out;
}
function taskFilePath(root, id2) {
  return (0, import_node_path11.join)(root, TASKS_DIR, `${id2}.md`);
}
function assertValidTaskId(id2) {
  const trimmed = id2.trim();
  if (!SLUG_RE.test(trimmed) || trimmed === "index" || trimmed === "batch") {
    throw new TaskValidationError(`id de tarefa inv\xE1lido "${id2}": use min\xFAsculas, n\xFAmeros e h\xEDfens`);
  }
  return trimmed;
}
function listTasks(root, filter = {}) {
  const { tasks } = loadTasks(root);
  return tasks.filter(
    (t) => (filter.status === void 0 || t.status === filter.status) && (filter.owner === void 0 || t.owner === filter.owner)
  );
}
function findTask(root, id2) {
  const cleanId = assertValidTaskId(id2);
  const file = taskFilePath(root, cleanId);
  if (!(0, import_node_fs13.existsSync)(file)) {
    throw new ProjectError(`tarefa "${cleanId}" n\xE3o encontrada em ${TASKS_DIR}/`);
  }
  return readTaskFile(file, `${TASKS_DIR}/${cleanId}.md`);
}
function normalizePlanField(value) {
  if (value === void 0 || value === null) return null;
  if (typeof value !== "string" || !isValidPlanRef(value)) {
    throw new TaskValidationError('"plan" deve ser um id de plano v\xE1lido (sem caminho ou espa\xE7os) ou null');
  }
  return value.trim();
}
function uniqueTaskSlug(root, title) {
  const base = slugifyTitle(title);
  if (!(0, import_node_fs13.existsSync)(taskFilePath(root, base))) return base;
  let n = 2;
  while ((0, import_node_fs13.existsSync)(taskFilePath(root, `${base}-${n}`))) n++;
  return `${base}-${n}`;
}
function createTask(root, input, opts = {}) {
  ensureDevExists(root);
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title) throw new TaskValidationError("t\xEDtulo da tarefa n\xE3o pode estar vazio");
  const status = input.status !== void 0 ? assertValidEnum(input.status, TASK_STATUSES, "status") : "ideia";
  const owner = input.owner !== void 0 ? assertValidEnum(input.owner, TASK_OWNERS, "owner") : "humano";
  const urgency = input.urgency !== void 0 ? assertValidEnum(input.urgency, TASK_LEVELS, "urgency") : "baixa";
  const importance = input.importance !== void 0 ? assertValidEnum(input.importance, TASK_LEVELS, "importance") : "baixa";
  if (status === "concluida" || status === "descartada") {
    assertHuman("concluir/descartar tarefa", opts.env);
  }
  let mod;
  if (input.module !== void 0) {
    if (input.module === null) mod = null;
    else if (typeof input.module === "string") mod = input.module.trim() || null;
    else throw new TaskValidationError('"module" deve ser texto ou null');
  }
  const tags = normalizeStringList(input.tags, "tags");
  const skills = normalizeStringList(input.skills, "skills");
  const plan = normalizePlanField(input.plan);
  if (input.order !== void 0 && !Number.isInteger(input.order)) {
    throw new TaskValidationError('"order" deve ser um n\xFAmero inteiro');
  }
  let id2;
  if (input.id !== void 0) {
    id2 = assertValidTaskId(input.id);
    if ((0, import_node_fs13.existsSync)(taskFilePath(root, id2))) {
      throw new TaskConflictError(`j\xE1 existe tarefa "${id2}" em ${TASKS_DIR}/`);
    }
  } else {
    id2 = uniqueTaskSlug(root, title);
  }
  const now = opts.now ?? /* @__PURE__ */ new Date();
  const fm = {
    id: id2,
    title,
    status,
    owner,
    urgency,
    importance,
    ...mod !== void 0 ? { module: mod } : {},
    tags,
    skills,
    plan,
    created: localDay2(now),
    ...input.order !== void 0 ? { order: input.order } : {}
  };
  const dir = (0, import_node_path11.join)(root, TASKS_DIR);
  (0, import_node_fs13.mkdirSync)(dir, { recursive: true });
  const file = taskFilePath(root, id2);
  (0, import_node_fs13.writeFileSync)(file, serializeTask(fm, input.body ?? ""), { encoding: "utf8", flag: "wx" });
  reindexTasks(root);
  return readTaskFile(file, `${TASKS_DIR}/${id2}.md`);
}
function validatePatchFields(patch) {
  if (patch.title !== void 0 && (typeof patch.title !== "string" || !patch.title.trim())) {
    throw new TaskValidationError("t\xEDtulo da tarefa n\xE3o pode estar vazio");
  }
  if (patch.status !== void 0) assertValidEnum(patch.status, TASK_STATUSES, "status");
  if (patch.owner !== void 0) assertValidEnum(patch.owner, TASK_OWNERS, "owner");
  if (patch.urgency !== void 0) assertValidEnum(patch.urgency, TASK_LEVELS, "urgency");
  if (patch.importance !== void 0) assertValidEnum(patch.importance, TASK_LEVELS, "importance");
  if (patch.module !== void 0 && patch.module !== null && typeof patch.module !== "string") {
    throw new TaskValidationError('"module" deve ser texto ou null');
  }
  if (patch.tags !== void 0) normalizeStringList(patch.tags, "tags");
  if (patch.skills !== void 0) normalizeStringList(patch.skills, "skills");
  if (patch.plan !== void 0) normalizePlanField(patch.plan);
  if (patch.order !== void 0 && patch.order !== null && !Number.isInteger(patch.order)) {
    throw new TaskValidationError('"order" deve ser um n\xFAmero inteiro ou null');
  }
  if (patch.rejectionReason !== void 0 && patch.rejectionReason !== null && typeof patch.rejectionReason !== "string") {
    throw new TaskValidationError('"rejectionReason" deve ser texto ou null');
  }
  if (patch.body !== void 0 && typeof patch.body !== "string") {
    throw new TaskValidationError('"body" deve ser texto');
  }
}
function buildYamlPatch(patch, updatedIso) {
  const out = { updated: updatedIso };
  if (patch.title !== void 0) out.title = patch.title.trim();
  if (patch.status !== void 0) out.status = patch.status;
  if (patch.owner !== void 0) out.owner = patch.owner;
  if (patch.urgency !== void 0) out.urgency = patch.urgency;
  if (patch.importance !== void 0) out.importance = patch.importance;
  if (patch.module !== void 0) out.module = patch.module === null ? null : patch.module.trim() || null;
  if (patch.tags !== void 0) out.tags = normalizeStringList(patch.tags, "tags");
  if (patch.skills !== void 0) out.skills = normalizeStringList(patch.skills, "skills");
  if (patch.plan !== void 0) out.plan = normalizePlanField(patch.plan);
  if (patch.order !== void 0) out.order = patch.order;
  if (patch.rejectionReason !== void 0) {
    out.rejectionReason = patch.rejectionReason === null ? null : patch.rejectionReason.trim() || null;
  }
  if (patch.body !== void 0) out.body = patch.body;
  return out;
}
function updateTask(root, id2, patch, opts = {}) {
  validatePatchFields(patch);
  const current = findTask(root, id2);
  validateTaskMove(current, { status: patch.status, owner: patch.owner }, opts);
  const file = taskFilePath(root, current.id);
  const original = (0, import_node_fs13.readFileSync)(file, "utf8");
  const updatedIso = (opts.now ?? /* @__PURE__ */ new Date()).toISOString();
  const yamlPatch = buildYamlPatch(patch, updatedIso);
  const nextContent = applyTaskPatch(original, yamlPatch);
  (0, import_node_fs13.writeFileSync)(file, nextContent, "utf8");
  reindexTasks(root);
  return readTaskFile(file, `${TASKS_DIR}/${current.id}.md`);
}
function submitPilotTaskDelivery(root, id2, delivery, opts) {
  assertHuman("registrar entrega do piloto", opts.env);
  const { attemptId: attemptId2, summary, evidence } = delivery;
  if (!/^[a-f0-9-]{36}$/.test(attemptId2) || !summary.trim() || !evidence.trim()) {
    throw new TaskValidationError("a entrega do piloto exige tentativa, resumo e evid\xEAncia");
  }
  const block = `### Entrega do piloto ${attemptId2}

Resumo

    ${summary.split("\n").join("\n    ")}

Evid\xEAncia

    ${evidence.split("\n").join("\n    ")}`;
  const current = findTask(root, id2);
  if (current.status === "aguardando-validacao" && current.body.trimEnd().endsWith(block)) {
    reindexTasks(root);
    return current;
  }
  const source = (0, import_node_fs13.readFileSync)(taskFilePath(root, current.id), "utf8");
  if (current.owner !== "agente" || !["pronto", "em-andamento"].includes(current.status) || current.plan || !opts.taskUnchanged(source)) {
    throw new TaskConflictError("a tarefa mudou desde o envio. Confira o clone antes de registrar a entrega.");
  }
  const body = [current.body.trimEnd(), block].filter(Boolean).join("\n\n");
  return updateTask(root, current.id, { status: "aguardando-validacao", body }, opts);
}
function reviewTask(root, id2, review, opts = {}) {
  assertHuman("validar tarefa", opts.env);
  if (review.expected) {
    const { updated, title, body } = review.expected;
    const current = findTask(root, id2);
    if ((current.updated ?? null) !== updated || title !== void 0 && current.title !== title || body !== void 0 && current.body !== body) {
      throw new TaskConflictError("A entrega mudou. Reabra a tarefa para conferir a vers\xE3o atual.");
    }
  }
  if (review.action !== "approve" && review.action !== "reject") {
    throw new TaskValidationError(`a\xE7\xE3o de revis\xE3o inv\xE1lida ("${String(review.action)}"): use approve ou reject`);
  }
  const patch = review.action === "approve" ? { status: "concluida", rejectionReason: null } : { status: "em-andamento", rejectionReason: review.motivo?.trim() ?? "" };
  return updateTask(root, id2, patch, {
    fromReview: true,
    motivo: review.motivo,
    env: opts.env,
    now: opts.now
  });
}
function batchUpdateTasks(root, ids, patch, opts = {}) {
  if (!ids.length) throw new TaskValidationError("lista de ids n\xE3o pode estar vazia");
  validatePatchFields(patch);
  if (patch.status === "concluida" || patch.status === "descartada") {
    assertHuman("concluir/descartar tarefa", opts.env);
  }
  const uniqueIds = [...new Set(ids)];
  const targets = uniqueIds.map((id2) => {
    const task = findTask(root, id2);
    validateTaskMove(task, { status: patch.status, owner: patch.owner }, opts);
    return task;
  });
  const updatedIso = (opts.now ?? /* @__PURE__ */ new Date()).toISOString();
  const yamlPatch = buildYamlPatch(patch, updatedIso);
  const updated = [];
  for (const task of targets) {
    const file = taskFilePath(root, task.id);
    const original = (0, import_node_fs13.readFileSync)(file, "utf8");
    (0, import_node_fs13.writeFileSync)(file, applyTaskPatch(original, yamlPatch), "utf8");
    updated.push(readTaskFile(file, `${TASKS_DIR}/${task.id}.md`));
  }
  reindexTasks(root);
  return updated;
}
function promoteTask(root, id2, opts = {}) {
  ensureDevExists(root);
  const task = findTask(root, id2);
  const plansDir = (0, import_node_path11.join)(root, PLANS_DIR);
  if (task.plan && (0, import_node_fs13.existsSync)((0, import_node_path11.join)(plansDir, `${task.plan}.md`))) {
    throw new TaskConflictError(`tarefa "${task.id}" j\xE1 est\xE1 vinculada ao plano "${task.plan}"`);
  }
  let planId2;
  if (opts.planId !== void 0) {
    const trimmed = opts.planId.trim();
    if (!SLUG_RE.test(trimmed)) {
      throw new TaskValidationError(`id de plano inv\xE1lido "${opts.planId}": use min\xFAsculas, n\xFAmeros e h\xEDfens`);
    }
    if ((0, import_node_fs13.existsSync)((0, import_node_path11.join)(plansDir, `${trimmed}.md`))) {
      throw new TaskConflictError(`j\xE1 existe um plano "${trimmed}" em ${PLANS_DIR}/`);
    }
    planId2 = trimmed;
  } else {
    planId2 = task.id;
    let suffix = 2;
    while ((0, import_node_fs13.existsSync)((0, import_node_path11.join)(plansDir, `${planId2}.md`))) {
      planId2 = `${task.id}-${suffix++}`;
    }
  }
  const now = opts.now ?? /* @__PURE__ */ new Date();
  const created = localDay2(now);
  if (opts.phaseTitle !== void 0 && !opts.phaseTitle.trim()) {
    throw new TaskValidationError("phaseTitle n\xE3o pode estar vazio");
  }
  const phaseTitle = (opts.phaseTitle ?? task.title).replace(/\s+/g, " ").trim();
  if (task.module === "." || task.module === "..") throw new TaskValidationError("m\xF3dulo inv\xE1lido para promo\xE7\xE3o");
  const modulePath = task.module && /^[a-z0-9_.-]+$/i.test(task.module) ? `src/${task.module}/` : "src/";
  let files;
  if (opts.files !== void 0) {
    if (!Array.isArray(opts.files) || opts.files.length === 0 || opts.files.some((f) => typeof f !== "string" || !f.trim())) {
      throw new TaskValidationError("files deve conter uma lista n\xE3o vazia de caminhos v\xE1lidos");
    }
    files = opts.files.map((f) => f.trim());
  } else {
    files = [modulePath];
  }
  let verify;
  if (opts.verify !== void 0) {
    if (!Array.isArray(opts.verify) || opts.verify.length === 0 || opts.verify.some((v) => typeof v !== "string" || !v.trim())) {
      throw new TaskValidationError("verify deve conter uma lista n\xE3o vazia de comandos v\xE1lidos");
    }
    verify = opts.verify.map((v) => v.trim());
  } else {
    verify = ["npm test"];
  }
  const gates = suggestGates(files);
  const shortTitle = task.title.replace(/\s+/g, " ").trim();
  if (opts.commitMsg !== void 0 && !opts.commitMsg.trim()) {
    throw new TaskValidationError("commit_msg n\xE3o pode estar vazio");
  }
  const commitMsg = (opts.commitMsg ?? `feat: ${shortTitle}`).replace(/\s+/g, " ").trim();
  const safeCommitMsg = /^(feat|fix|refactor|test|docs|chore|perf|style|build|ci): \S/.test(commitMsg) ? commitMsg : `feat: ${shortTitle}`;
  const frontmatterObj = {
    id: planId2,
    title: shortTitle,
    created,
    type: "feature",
    from_task: task.id,
    phases: [
      {
        id: "f1",
        title: phaseTitle,
        files,
        ...gates.length ? { gates } : {},
        verify,
        commit_msg: safeCommitMsg
      }
    ]
  };
  const bodyLines = task.body.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => !/^#{1,4}\s/.test(l.trim()));
  const contextText = bodyLines.some((l) => l.trim() !== "") ? bodyLines.join("\n") : `Plano originado da tarefa \`${task.id}\` para entregar: ${shortTitle}.`;
  const scopeBullets = bodyLines.filter((l) => l.trim() !== "").slice(0, 5);
  const scopeText = scopeBullets.length ? scopeBullets.map((l) => l.trim().startsWith("-") ? l.trim() : `- ${l.trim()}`).join("\n") : `- Implementar ${shortTitle} nos arquivos declarados em \`files\`.`;
  const yamlBlock = (0, import_yaml4.stringify)(frontmatterObj, { lineWidth: 0 }).replace(/\r?\n+$/, "");
  const headingTitle = (title) => title.replace(/(^|\s)(#+)$/, (_match, space, hashes) => `${space}${hashes.replace(/#/g, "\\#")}`);
  const planSourceText = [
    "---",
    yamlBlock,
    "---",
    "",
    `# ${headingTitle(shortTitle)}`,
    "",
    "## Contexto",
    "",
    contextText,
    "",
    `## f1 \xB7 ${headingTitle(phaseTitle)}`,
    "",
    "### Objetivo",
    "",
    `Entregar ${shortTitle}.`,
    "",
    "### Escopo",
    "",
    "#### C\xF3digo",
    "",
    scopeText,
    "",
    "### Valida\xE7\xE3o visual",
    "",
    `- (auto) Rodar \`${verify.join(" && ")}\` e confirmar passagem.`,
    `- (humano) Conferir a entrega da tarefa \`${task.id}\`.`,
    ""
  ].join("\n");
  const lintErrors = lintPlanSource(planSourceText).filter((p) => p.severity === "erro");
  if (lintErrors.length) {
    throw new TaskValidationError(`n\xE3o foi poss\xEDvel gerar plano v\xE1lido: ${lintErrors.map((p) => p.message).join("; ")}`);
  }
  (0, import_node_fs13.mkdirSync)(plansDir, { recursive: true });
  (0, import_node_fs13.writeFileSync)((0, import_node_path11.join)(plansDir, `${planId2}.md`), planSourceText, { encoding: "utf8", flag: "wx" });
  const updatedTask = updateTask(root, task.id, { plan: planId2 }, { now });
  return {
    task: updatedTask,
    planId: planId2,
    planPath: `${PLANS_DIR}/${planId2}.md`
  };
}

// src/user-config.ts
var import_node_crypto2 = require("node:crypto");
var import_node_fs14 = require("node:fs");
var import_node_os = require("node:os");
var import_node_path12 = require("node:path");
var THEME_MODES = ["light", "dark", "auto"];
var EDITORS = ["code", "cursor", "zed"];
var TERMINALS = ["wt", "powershell"];
var DEFAULT_EXECUTION_LIMITS = { host: 4, project: 2, provider: 2 };
var DEFAULT_JOURNAL_RETENTION = { maxEvents: 1e4, maxDays: 90 };
var DEFAULT_WIP_LIMIT = { foco: 2, ativo: 3 };
function defaultRootDir() {
  return (0, import_node_path12.join)((0, import_node_os.homedir)(), "Desktop", "Projetos");
}
function defaultUserConfig() {
  return {
    rootDir: defaultRootDir(),
    onboardingDone: false,
    theme: "auto",
    railCollapsed: false,
    wipLimit: { ...DEFAULT_WIP_LIMIT },
    editor: "code",
    terminal: "wt",
    openAtLogin: false,
    pricing: {},
    journalRetention: { ...DEFAULT_JOURNAL_RETENTION },
    executionLimits: { ...DEFAULT_EXECUTION_LIMITS },
    worktreeRoot: null
  };
}
function resolveConfigDir(configDir, env = process.env) {
  const override = env.BUILDERDEV_CONFIG_DIR?.trim();
  if (override) return (0, import_node_path12.resolve)(override);
  const explicit = configDir?.trim();
  if (explicit) return (0, import_node_path12.resolve)(explicit);
  return (0, import_node_path12.join)((0, import_node_os.homedir)(), ".builderdev");
}
function userConfigPath(configDir, env = process.env) {
  return (0, import_node_path12.join)(resolveConfigDir(configDir, env), "config.json");
}
function isOneOf(value, allowed) {
  return typeof value === "string" && allowed.includes(value);
}
function isValidWipValue(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}
function isBoundedInteger(value, min, max) {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}
function normalizeUserConfig(raw) {
  const config = defaultUserConfig();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return config;
  const data = raw;
  if (typeof data.rootDir === "string" && data.rootDir.trim()) config.rootDir = data.rootDir.trim();
  if (typeof data.onboardingDone === "boolean") config.onboardingDone = data.onboardingDone;
  if (isOneOf(data.theme, THEME_MODES)) config.theme = data.theme;
  if (typeof data.railCollapsed === "boolean") config.railCollapsed = data.railCollapsed;
  if (isOneOf(data.editor, EDITORS)) config.editor = data.editor;
  if (isOneOf(data.terminal, TERMINALS)) config.terminal = data.terminal;
  if (typeof data.openAtLogin === "boolean") config.openAtLogin = data.openAtLogin;
  if (data.pricing && typeof data.pricing === "object" && !Array.isArray(data.pricing)) {
    for (const [model, value] of Object.entries(data.pricing)) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(model) || !value || typeof value !== "object" || Array.isArray(value)) continue;
      const price = value;
      if (["input", "output", "cacheRead", "cacheCreation"].every((key2) => typeof price[key2] === "number" && Number.isFinite(price[key2]) && price[key2] >= 0)) {
        config.pricing[model] = { input: price.input, output: price.output, cacheRead: price.cacheRead, cacheCreation: price.cacheCreation };
      }
    }
  }
  if (data.journalRetention && typeof data.journalRetention === "object" && !Array.isArray(data.journalRetention)) {
    const retention = data.journalRetention;
    if (isBoundedInteger(retention.maxEvents, 500, 1e6)) config.journalRetention.maxEvents = retention.maxEvents;
    if (isBoundedInteger(retention.maxDays, 1, 3650)) config.journalRetention.maxDays = retention.maxDays;
  }
  if (data.wipLimit && typeof data.wipLimit === "object" && !Array.isArray(data.wipLimit)) {
    const wip = data.wipLimit;
    if (isValidWipValue(wip.foco)) config.wipLimit.foco = wip.foco;
    if (isValidWipValue(wip.ativo)) config.wipLimit.ativo = wip.ativo;
  }
  if (data.executionLimits && typeof data.executionLimits === "object" && !Array.isArray(data.executionLimits)) {
    const limits = data.executionLimits;
    if (isBoundedInteger(limits.host, 1, 32)) config.executionLimits.host = limits.host;
    if (isBoundedInteger(limits.project, 1, 16)) config.executionLimits.project = limits.project;
    if (isBoundedInteger(limits.provider, 1, 16)) config.executionLimits.provider = limits.provider;
  }
  if (typeof data.worktreeRoot === "string") {
    const trimmed = data.worktreeRoot.trim();
    if (trimmed && !trimmed.includes("\0")) config.worktreeRoot = trimmed;
  }
  return config;
}
function readUserConfig(configDir, env = process.env) {
  const file = userConfigPath(configDir, env);
  if (!(0, import_node_fs14.existsSync)(file)) return defaultUserConfig();
  try {
    const raw = (0, import_node_fs14.readFileSync)(file, "utf8").replace(/^\uFEFF/, "");
    return normalizeUserConfig(JSON.parse(raw));
  } catch {
    return defaultUserConfig();
  }
}
function writeUserConfig(config, configDir, env = process.env) {
  const normalized = normalizeUserConfig(config);
  const dir = resolveConfigDir(configDir, env);
  const file = (0, import_node_path12.join)(dir, "config.json");
  (0, import_node_fs14.mkdirSync)(dir, { recursive: true });
  const tmp = (0, import_node_path12.join)(dir, `.config-${process.pid}-${(0, import_node_crypto2.randomBytes)(6).toString("hex")}.tmp`);
  try {
    (0, import_node_fs14.writeFileSync)(tmp, `${JSON.stringify(normalized, null, 2)}
`, "utf8");
    (0, import_node_fs14.renameSync)(tmp, file);
  } catch (err) {
    (0, import_node_fs14.rmSync)(tmp, { force: true });
    throw err;
  }
  return normalized;
}
function updateUserConfig(patch, configDir, env = process.env) {
  const current = readUserConfig(configDir, env);
  const merged = {
    ...current,
    ...patch,
    wipLimit: {
      ...current.wipLimit,
      ...patch.wipLimit ?? {}
    },
    journalRetention: {
      ...current.journalRetention,
      ...patch.journalRetention ?? {}
    },
    executionLimits: {
      ...current.executionLimits,
      ...patch.executionLimits ?? {}
    }
  };
  return writeUserConfig(merged, configDir, env);
}

// src/harness/events.ts
var JOURNAL_STATES = [
  "fila",
  "iniciando",
  "executando",
  "aguardando-entrada",
  "cancelamento-solicitado",
  "encerrada",
  "falha",
  "cancelada",
  "indeterminada"
];
var TERMINAL_STATES = ["encerrada", "falha", "cancelada"];
var ACTIVE_STATES = JOURNAL_STATES.filter((state) => !isTerminal(state));
function isTerminal(state) {
  return TERMINAL_STATES.includes(state);
}
var OBSERVED = ["executando", "aguardando-entrada", "encerrada", "falha", "cancelada"];
var TRANSITIONS = {
  fila: ["iniciando", "cancelada"],
  iniciando: ["executando", "aguardando-entrada", "encerrada", "falha", "cancelada", "indeterminada"],
  executando: [...OBSERVED, "cancelamento-solicitado"],
  "aguardando-entrada": [...OBSERVED, "cancelamento-solicitado"],
  "cancelamento-solicitado": ["executando", "aguardando-entrada", "encerrada", "falha", "cancelada"],
  encerrada: [],
  falha: [],
  cancelada: [],
  indeterminada: ["executando", "aguardando-entrada", "encerrada", "falha", "cancelada"]
};
function canTransition(from, to) {
  return from !== to && TRANSITIONS[from].includes(to);
}
var isJournalState = (value) => typeof value === "string" && JOURNAL_STATES.includes(value);
var EVENT_DATA = {
  "attempt.requested": { state: "state", queued: "bool" },
  "attempt.accepted": { state: "state", linked: "bool" },
  "attempt.reconciled": { state: "state", linked: "bool", via: "code" },
  "attempt.state_changed": { from: "state", to: "state", bytes: "int" },
  "attempt.indeterminate": { from: "state", reason: "code", linked: "bool" },
  "attempt.delivered": { delivered: "bool" },
  "attempt.imported": { state: "state", linked: "bool", delivered: "bool" }
};
var CODE = /^[a-z][a-z0-9_-]{0,63}$/;
function reduceData(type, data) {
  const allowed = Object.hasOwn(EVENT_DATA, type) ? EVENT_DATA[type] : void 0;
  if (!allowed) throw new TypeError(`Tipo de evento desconhecido: ${type}`);
  const out = {};
  for (const [key2, value] of Object.entries(data)) {
    if (value === void 0) continue;
    const kind = Object.hasOwn(allowed, key2) ? allowed[key2] : void 0;
    const ok = kind === "state" ? isJournalState(value) : kind === "bool" ? typeof value === "boolean" : kind === "int" ? typeof value === "number" && Number.isSafeInteger(value) && value >= 0 : kind === "code" ? typeof value === "string" && CODE.test(value) : false;
    if (!ok) throw new TypeError(`Campo ${key2} n\xE3o \xE9 permitido no evento ${type}`);
    out[key2] = clipScalar(value);
  }
  return out;
}
function clipScalar(value) {
  return typeof value === "string" ? clip2(cleanText(value, { single: true }), 256).text : value;
}
var CURSOR = /^e1_([a-f0-9]{32})_(\d{1,15})$/;
function encodeEventCursor(hostId2, seq) {
  const host = hostId2.replace(/^hst_/, "");
  return `e1_${host}_${seq}`;
}
function decodeEventCursor(cursor2) {
  const match = CURSOR.exec(cursor2);
  if (!match) return null;
  const seq = Number(match[2]);
  return Number.isSafeInteger(seq) ? { host: `hst_${match[1]}`, seq } : null;
}
function applyEvent(attempts, event) {
  const attemptId2 = event.scope.attemptId;
  if (!attemptId2 || !event.type.startsWith("attempt.")) return "ignored";
  const known = attempts.get(attemptId2);
  const data = event.data;
  const session = event.scope.session ? { ref: event.scope.session } : null;
  if (event.type === "attempt.requested" || event.type === "attempt.imported") {
    if (known) return event.version <= known.version ? "duplicate" : "gap";
    const work = event.scope.work;
    const state = data.state;
    if (event.version !== 1 || !work || typeof state !== "string" || !isJournalState(state)) return "gap";
    attempts.set(attemptId2, {
      id: attemptId2,
      projectId: event.scope.projectId,
      work,
      state,
      version: 1,
      session,
      outcome: null,
      delivered: data.delivered === true,
      imported: event.type === "attempt.imported",
      createdAt: event.at,
      updatedAt: event.at
    });
    return "applied";
  }
  if (!known) return "gap";
  if (event.version <= known.version) return "duplicate";
  if (event.version !== known.version + 1) return "gap";
  const next = { ...known, version: event.version, updatedAt: event.at };
  switch (event.type) {
    case "attempt.accepted":
    case "attempt.reconciled":
      if (typeof data.state !== "string" || !isJournalState(data.state)) return "gap";
      next.state = data.state;
      next.session = session ?? known.session;
      break;
    case "attempt.state_changed": {
      if (typeof data.to !== "string" || !isJournalState(data.to)) return "gap";
      next.state = data.to;
      if (isTerminal(data.to)) next.outcome = { code: data.to, at: event.at };
      break;
    }
    case "attempt.indeterminate":
      next.state = "indeterminada";
      break;
    case "attempt.delivered":
      next.delivered = true;
      break;
    default:
      break;
  }
  attempts.set(attemptId2, next);
  return "applied";
}
function replay(events) {
  const attempts = /* @__PURE__ */ new Map();
  let gaps = 0;
  for (const event of events) if (applyEvent(attempts, event) === "gap") gaps += 1;
  return { attempts: [...attempts.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0), gaps };
}

// src/harness/identity.ts
var import_node_crypto3 = require("node:crypto");
var import_node_fs15 = require("node:fs");
var import_node_path13 = require("node:path");
var MARKER = "builderdev-project.json";
var ID = /^prj_[a-f0-9]{32}$/;
var HOST_ID = /^hst_[a-f0-9]{32}$/;
var win322 = process.platform === "win32";
var mint = (prefix) => `${prefix}_${(0, import_node_crypto3.randomBytes)(16).toString("hex")}`;
var normalize = (path) => win322 ? (0, import_node_path13.resolve)(path).toLowerCase() : (0, import_node_path13.resolve)(path);
var samePath = (a, b) => normalize(a) === normalize(b);
function gitDirOf(dir) {
  try {
    const dotGit = (0, import_node_path13.join)(dir, ".git");
    return (0, import_node_fs15.lstatSync)(dotGit).isDirectory() ? dotGit : null;
  } catch {
    return null;
  }
}
function readMarker(gitDir) {
  if (!gitDir) return null;
  try {
    const file = (0, import_node_path13.join)(gitDir, MARKER);
    const entry = (0, import_node_fs15.lstatSync)(file);
    if (!entry.isFile() || entry.size > 1024) return null;
    const data = JSON.parse((0, import_node_fs15.readFileSync)(file, "utf8"));
    const id2 = data && typeof data === "object" ? data.id : void 0;
    return typeof id2 === "string" && ID.test(id2) ? id2 : null;
  } catch {
    return null;
  }
}
function writeMarker(gitDir, id2, replace) {
  const content = `${JSON.stringify({ version: 1, id: id2, createdAt: (/* @__PURE__ */ new Date()).toISOString() })}
`;
  const file = (0, import_node_path13.join)(gitDir, MARKER);
  try {
    if (!replace) {
      (0, import_node_fs15.writeFileSync)(file, content, { flag: "wx", mode: 384 });
      return id2;
    }
    const temp = `${file}.${(0, import_node_crypto3.randomBytes)(6).toString("hex")}.tmp`;
    try {
      (0, import_node_fs15.writeFileSync)(temp, content, { flag: "wx", mode: 384 });
      (0, import_node_fs15.renameSync)(temp, file);
    } finally {
      (0, import_node_fs15.rmSync)(temp, { force: true });
    }
    return id2;
  } catch (error) {
    if (!replace && error.code === "EEXIST") return readMarker(gitDir);
    return null;
  }
}
function createIdentityRegistry({ configDir, env = process.env } = {}) {
  const file = () => (0, import_node_path13.join)(resolveConfigDir(configDir, env), "harness", "identity.json");
  function load() {
    let raw;
    try {
      raw = (0, import_node_fs15.readFileSync)(file(), "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return { version: 1, hostId: mint("hst"), projects: {} };
      throw error;
    }
    try {
      const data = JSON.parse(raw.replace(/^\uFEFF/u, ""));
      const record2 = data;
      if (record2.version !== 1 || typeof record2.hostId !== "string" || !HOST_ID.test(record2.hostId) || !record2.projects || typeof record2.projects !== "object" || Array.isArray(record2.projects)) throw new Error();
      const projects = {};
      for (const [id2, entry] of Object.entries(record2.projects)) {
        const path = entry?.path;
        if (ID.test(id2) && typeof path === "string") projects[id2] = { path };
      }
      return { version: 1, hostId: record2.hostId, projects };
    } catch {
      (0, import_node_fs15.renameSync)(file(), `${file()}.ilegivel-${Date.now()}`);
      return { version: 1, hostId: mint("hst"), projects: {} };
    }
  }
  function save(registry) {
    const target = file();
    (0, import_node_fs15.mkdirSync)((0, import_node_path13.dirname)(target), { recursive: true, mode: 448 });
    const temp = `${target}.${process.pid}.${(0, import_node_crypto3.randomBytes)(6).toString("hex")}.tmp`;
    try {
      (0, import_node_fs15.writeFileSync)(temp, `${JSON.stringify(registry, null, 2)}
`, { flag: "wx", mode: 384, flush: true });
      (0, import_node_fs15.renameSync)(temp, target);
    } finally {
      (0, import_node_fs15.rmSync)(temp, { force: true });
    }
  }
  function resolveIn(registry, rawDir) {
    let dir;
    try {
      dir = import_node_fs15.realpathSync.native(rawDir);
    } catch {
      return { identity: null, changed: false };
    }
    const gitDir = gitDirOf(dir);
    if (!gitDir) return { identity: null, changed: false };
    let id2 = readMarker(gitDir);
    let changed = false;
    if (id2) {
      const entry = registry.projects[id2];
      if (!entry) {
        registry.projects[id2] = { path: dir };
        changed = true;
      } else if (!samePath(entry.path, dir)) {
        let registeredAlive = false;
        try {
          registeredAlive = readMarker(gitDirOf(import_node_fs15.realpathSync.native(entry.path))) === id2;
        } catch {
        }
        if (registeredAlive) {
          const fresh = mint("prj");
          if (!writeMarker(gitDir, fresh, true)) return { identity: null, changed: false };
          id2 = fresh;
          registry.projects[id2] = { path: dir };
        } else {
          entry.path = dir;
        }
        changed = true;
      }
    } else {
      const fresh = writeMarker(gitDir, mint("prj"), false);
      if (!fresh) return { identity: null, changed: false };
      id2 = fresh;
      registry.projects[id2] = { path: dir };
      changed = true;
    }
    return { identity: { id: id2, path: dir }, changed };
  }
  function resolveMany(dirs) {
    const registry = load();
    let changed = !existsRegistry();
    const found = [];
    for (const dir of dirs) {
      const result = resolveIn(registry, dir);
      found.push(result.identity);
      changed ||= result.changed;
    }
    if (changed) save(registry);
    return found;
  }
  function existsRegistry() {
    try {
      (0, import_node_fs15.lstatSync)(file());
      return true;
    } catch {
      return false;
    }
  }
  return {
    hostId() {
      const registry = load();
      if (!existsRegistry()) save(registry);
      return registry.hostId;
    },
    resolve: (dir) => resolveMany([dir])[0] ?? null,
    resolveAll: resolveMany,
    locate(id2, root) {
      if (!ID.test(id2)) return null;
      let canonicalRoot;
      try {
        canonicalRoot = import_node_fs15.realpathSync.native(root);
      } catch {
        return null;
      }
      const inRoot = (path) => samePath((0, import_node_path13.dirname)(path), canonicalRoot);
      const registered = load().projects[id2];
      if (registered) {
        try {
          const path = import_node_fs15.realpathSync.native(registered.path);
          if (inRoot(path) && readMarker(gitDirOf(path)) === id2) return { id: id2, path };
        } catch {
        }
      }
      const dirs = (0, import_node_fs15.readdirSync)(canonicalRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules").map((entry) => (0, import_node_path13.join)(canonicalRoot, entry.name));
      return resolveMany(dirs).find((identity) => identity?.id === id2 && inRoot(identity.path)) ?? null;
    }
  };
}

// src/harness/pilot.ts
var import_node_fs20 = require("node:fs");
var import_node_path18 = require("node:path");
init_log();
init_find();

// src/harness/runners/t3.ts
var import_node_child_process2 = require("node:child_process");
var import_node_crypto4 = require("node:crypto");
var import_node_fs16 = require("node:fs");
var import_node_path14 = require("node:path");
init_find();
var T3_VERSION = "0.1.16";
var MAX_OUTPUT = 2 * 1024 * 1024;
var CLI_ENV = /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA|XDG_RUNTIME_DIR)$/i;
var ACTIVE = /* @__PURE__ */ new Set(["preparing", "queued", "starting", "running", "waiting"]);
var FAILED = /* @__PURE__ */ new Set(["failed", "interrupted", "rolled_back"]);
function digest(value) {
  return (0, import_node_crypto4.createHash)("sha256").update(value).digest("hex");
}
function isRunnerId(value) {
  return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(value);
}
function isRunnerRunId(value) {
  return typeof value === "string" && value.length <= 256 && /^[a-zA-Z0-9](?:[a-zA-Z0-9_.:-]|%[a-fA-F0-9]{2})*$/.test(value);
}
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function createT3Runner(options, spawnProcess = import_node_child_process2.spawn) {
  const { executable, baseDir, projectId: projectId2, root, timeoutMs = 15e3 } = options;
  function checkRuntime() {
    try {
      const runtime = JSON.parse((0, import_node_fs16.readFileSync)((0, import_node_path14.join)(baseDir, "userdata", "server-runtime.json"), "utf8"));
      if (!isRecord(runtime) || runtime.version !== 1 || runtime.serverVersion !== T3_VERSION || runtime.host !== "127.0.0.1" && runtime.host !== "::1" || typeof runtime.origin !== "string") {
        throw new Error();
      }
      const url = new URL(runtime.origin);
      if (url.href !== `http://${runtime.host === "::1" ? "[::1]" : runtime.host}:${runtime.port}/`) throw new Error();
    } catch {
      throw new ProjectError(`Abra o servidor T3 ${T3_VERSION} no perfil isolado, com host expl\xEDcito 127.0.0.1 ou ::1.`);
    }
  }
  function call(args, input) {
    return new Promise((resolve15, reject) => {
      const child2 = spawnProcess(executable, args, {
        cwd: root,
        env: Object.fromEntries(Object.entries(process.env).filter(([key2]) => CLI_ENV.test(key2))),
        shell: false,
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"]
      });
      const chunks = [];
      let bytes = 0;
      const fail = (message) => {
        clearTimeout(timer);
        child2.stdin.destroy();
        child2.stdout.destroy();
        child2.kill("SIGKILL");
        reject(new ProjectError(message));
      };
      const timer = setTimeout(() => fail("Tempo limite da CLI do T3. A sess\xE3o no servidor pode continuar."), timeoutMs);
      child2.stdin.on("error", () => {
      });
      child2.stdout.on("data", (chunk) => {
        bytes += chunk.length;
        if (bytes > MAX_OUTPUT) fail("A resposta da CLI do T3 passou do limite do piloto.");
        else chunks.push(chunk);
      });
      child2.once("error", () => fail("N\xE3o foi poss\xEDvel iniciar o execut\xE1vel do T3."));
      child2.once("close", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve15(Buffer.concat(chunks).toString("utf8"));
        else reject(new ProjectError("A CLI do T3 saiu com erro. Confira o servidor no perfil isolado."));
      });
      child2.stdin.end(input, "utf8");
    });
  }
  async function json(args, input) {
    checkRuntime();
    const raw = await call(["thread", ...args, "--base-dir", baseDir, "--json"], input);
    try {
      return JSON.parse(raw);
    } catch {
      throw new ProjectError("A CLI do T3 retornou JSON inv\xE1lido.");
    }
  }
  function incompatible() {
    throw new ProjectError("Resposta incompat\xEDvel ou v\xEDnculo divergente no T3. Confira a sess\xE3o no perfil isolado.");
  }
  async function show2(threadId, title) {
    const result = await json(["show", threadId, "--messages", "10"]);
    if (!isRecord(result) || !isRecord(result.thread) || !Array.isArray(result.messages) || !(result.error === null || typeof result.error === "string")) return incompatible();
    const { thread, messages, error } = result;
    if (thread.threadId !== threadId || thread.title !== title || thread.projectId !== projectId2 || thread.providerInstanceId !== options.provider || thread.model !== options.model || thread.worktreePath !== null || !isRunnerRunId(thread.latestRunId) || thread.runCount !== 1 || typeof thread.status !== "string" || typeof thread.pendingRequestCount !== "number" || !Number.isSafeInteger(thread.pendingRequestCount) || thread.pendingRequestCount < 0) return incompatible();
    if (!messages.every((item) => isRecord(item) && typeof item.text === "string" && (item.runId === null || isRunnerRunId(item.runId)) && (item.role === "user" || item.role === "assistant" || item.role === "system"))) return incompatible();
    return { status: thread.status, pending: thread.pendingRequestCount, runId: thread.latestRunId, messages, error };
  }
  return {
    async check() {
      try {
        if (!(0, import_node_fs16.statSync)(executable).isFile() || process.platform === "win32" && (0, import_node_path14.extname)(executable).toLowerCase() !== ".exe") {
          throw new Error();
        }
        (0, import_node_fs16.accessSync)(executable, import_node_fs16.constants.X_OK);
      } catch {
        throw new ProjectError("Execut\xE1vel nativo do T3 ausente ou inv\xE1lido no perfil do piloto.");
      }
      const version = (await call(["--version"])).trim();
      if (version !== `t3 v${T3_VERSION}`) {
        throw new ProjectError(`Vers\xE3o da CLI incompat\xEDvel. O piloto exige T3 ${T3_VERSION}.`);
      }
      checkRuntime();
      for (const target of [root, projectId2]) {
        const threads = await json(["list", "--project", target]);
        if (!Array.isArray(threads) || !threads.every((thread) => isRecord(thread) && thread.projectId === projectId2)) return incompatible();
      }
    },
    async launch({ title, context }) {
      const result = await json([
        "start",
        projectId2,
        "-",
        "--title",
        title,
        "--provider",
        options.provider,
        "--model",
        options.model
      ], context);
      if (!isRecord(result) || result.projectId !== projectId2 || !isRunnerId(result.threadId) || !isRunnerRunId(result.runId)) return incompatible();
      return { threadId: result.threadId, runId: result.runId };
    },
    async observe({ threadId, runId }, title) {
      const snapshot = await show2(threadId, title);
      if (snapshot.runId !== runId) return incompatible();
      const { status, pending, messages, error } = snapshot;
      const reply = [...messages].reverse().find((item) => item.role === "assistant" && item.runId === runId)?.text;
      if (pending > 0 || status === "waiting") return { state: "aguardando-entrada", result: reply };
      if (ACTIVE.has(status)) return { state: "executando" };
      if (status === "completed") return { state: "encerrada", result: reply };
      if (status === "cancelled") return { state: "cancelada", result: error ?? void 0 };
      if (FAILED.has(status)) return { state: "falha", result: error ?? void 0 };
      return incompatible();
    },
    async reconcile(title, contextDigest) {
      const threads = await json(["list", "--project", projectId2]);
      if (!Array.isArray(threads) || !threads.every(isRecord)) return incompatible();
      const candidates = threads.filter((thread) => thread.title === title);
      const threadId = candidates[0]?.threadId;
      if (candidates.length !== 1 || !isRunnerId(threadId)) {
        throw new ProjectError("O t\xEDtulo do piloto n\xE3o identifica uma \xFAnica sess\xE3o. O envio continua bloqueado.");
      }
      const { runId, messages } = await show2(threadId, title);
      const original = messages.filter((item) => item.role === "user" && item.runId === runId);
      if (original.length !== 1 || !original[0] || digest(original[0].text) !== contextDigest) return incompatible();
      return { threadId, runId };
    }
  };
}

// src/harness/store/journal.ts
var import_node_crypto5 = require("node:crypto");
var import_node_fs18 = require("node:fs");
var import_node_path16 = require("node:path");

// src/harness/store/migrations.ts
var import_node_fs17 = require("node:fs");
var import_node_path15 = require("node:path");

// src/harness/store/sqlite.ts
init_find();
var JournalError = class extends ProjectError {
  constructor(code, message, details = {}) {
    super(message);
    this.code = code;
    this.details = details;
    this.name = "JournalError";
  }
  code;
  details;
};
var loaded;
function loadSqlite() {
  if (loaded) return loaded;
  const found = process.getBuiltinModule?.("node:sqlite");
  if (found) {
    loaded = found;
  } else {
    throw new JournalError(
      "unsupported_runtime",
      "O di\xE1rio do harness exige o m\xF3dulo node:sqlite (Node 24 ou o desktop do BuilderDev). Tarefas, planos e mem\xF3ria seguem dispon\xEDveis."
    );
  }
  return loaded;
}
var resultCode = (error) => {
  const { code, errcode } = error ?? {};
  return code === "ERR_SQLITE_ERROR" && typeof errcode === "number" ? errcode : 0;
};
var isConstraint = (error) => (resultCode(error) & 255) === 19;
var isBusy = (error) => [5, 6].includes(resultCode(error) & 255);
var isNotDatabase = (error) => [11, 26].includes(resultCode(error) & 255);
var BUSY_TIMEOUT_MS = 5e3;
function wrap(fn) {
  try {
    return fn();
  } catch (error) {
    if (error instanceof ProjectError) throw error;
    if (isBusy(error)) throw new JournalError("busy", "O di\xE1rio est\xE1 ocupado por outro processo. Tente de novo em instantes.");
    if (isNotDatabase(error)) {
      throw new JournalError("corrupt", "O arquivo do di\xE1rio est\xE1 ileg\xEDvel. Preserve-o e siga docs/harness/diario.md para restaurar uma c\xF3pia.");
    }
    throw error;
  }
}
function openDb(file) {
  const { DatabaseSync: Database } = loadSqlite();
  let db;
  try {
    db = new Database(file);
  } catch (error) {
    return wrap(() => {
      throw error;
    });
  }
  const statements = /* @__PURE__ */ new Map();
  let depth = 0;
  const statement = (sql) => {
    let found = statements.get(sql);
    if (!found) {
      found = db.prepare(sql);
      statements.set(sql, found);
    }
    return found;
  };
  const api = {
    exec: (sql) => wrap(() => db.exec(sql)),
    run: (sql, ...params) => wrap(() => {
      const { changes, lastInsertRowid } = statement(sql).run(...params);
      return { changes: Number(changes), lastInsertRowid: Number(lastInsertRowid) };
    }),
    get: (sql, ...params) => wrap(() => statement(sql).get(...params)),
    all: (sql, ...params) => wrap(() => statement(sql).all(...params)),
    tx(mode, fn) {
      if (depth > 0) throw new Error("Transa\xE7\xE3o aninhada no di\xE1rio.");
      api.exec(`BEGIN ${mode}`);
      depth += 1;
      try {
        const value = fn();
        api.exec("COMMIT");
        return value;
      } catch (error) {
        try {
          db.exec("ROLLBACK");
        } catch {
        }
        throw error;
      } finally {
        depth -= 1;
      }
    },
    configure() {
      api.exec("PRAGMA journal_mode = WAL");
      api.exec("PRAGMA synchronous = FULL");
      api.exec("PRAGMA foreign_keys = ON");
      api.exec("PRAGMA trusted_schema = OFF");
    },
    close() {
      statements.clear();
      try {
        db.close();
      } catch {
      }
    }
  };
  try {
    api.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  } catch (error) {
    api.close();
    throw error;
  }
  return api;
}

// src/harness/store/migrations.ts
var list = (values) => values.map((value) => `'${value}'`).join(", ");
var MIGRATIONS = [
  {
    version: 1,
    name: "esquema inicial: tentativas, comandos e eventos",
    up(db) {
      db.exec(`
        CREATE TABLE meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        ) WITHOUT ROWID;

        CREATE TABLE attempts (
          id TEXT PRIMARY KEY CHECK (length(id) = 36),
          project_id TEXT NOT NULL,
          work_kind TEXT NOT NULL CHECK (work_kind IN ('task', 'phase')),
          task_id TEXT,
          plan_id TEXT,
          phase_id TEXT,
          work_key TEXT NOT NULL,
          state TEXT NOT NULL CHECK (state IN (${list(JOURNAL_STATES)})),
          version INTEGER NOT NULL CHECK (version >= 1),
          base_commit TEXT NOT NULL,
          task_digest TEXT NOT NULL,
          context_digest TEXT NOT NULL,
          profile_digest TEXT NOT NULL,
          session_thread TEXT,
          session_run TEXT,
          lease_until TEXT,
          outcome_code TEXT CHECK (outcome_code IN (${list(TERMINAL_STATES)})),
          outcome_at TEXT,
          outcome_digest TEXT,
          outcome_bytes INTEGER,
          delivered_at TEXT,
          delivery_digest TEXT,
          imported INTEGER NOT NULL DEFAULT 0 CHECK (imported IN (0, 1)),
          legacy_key TEXT UNIQUE,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          CHECK (
            (work_kind = 'task' AND task_id IS NOT NULL AND plan_id IS NULL AND phase_id IS NULL) OR
            (work_kind = 'phase' AND task_id IS NULL AND plan_id IS NOT NULL AND phase_id IS NOT NULL)
          ),
          CHECK ((session_thread IS NULL) = (session_run IS NULL)),
          CHECK ((outcome_code IS NULL) = (outcome_at IS NULL)),
          CHECK ((delivered_at IS NULL) = (delivery_digest IS NULL))
        );

        -- A trava por trabalho: no m\xE1ximo uma tentativa n\xE3o terminal por projeto e trabalho.
        CREATE UNIQUE INDEX attempts_active_work ON attempts (project_id, work_key)
          WHERE state IN (${list(ACTIVE_STATES)});
        -- Uma sess\xE3o do executor pertence a uma s\xF3 tentativa.
        CREATE UNIQUE INDEX attempts_session ON attempts (session_thread, session_run)
          WHERE session_thread IS NOT NULL;
        CREATE INDEX attempts_by_work ON attempts (project_id, work_key, created_at);
        CREATE INDEX attempts_by_lease ON attempts (lease_until) WHERE state = 'iniciando';

        CREATE TABLE commands (
          key_hash TEXT PRIMARY KEY CHECK (length(key_hash) = 64),
          kind TEXT NOT NULL,
          payload_digest TEXT NOT NULL CHECK (length(payload_digest) = 64),
          request_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          attempt_id TEXT NOT NULL REFERENCES attempts (id),
          outcome TEXT NOT NULL CHECK (outcome IN ('pending', 'accepted', 'indeterminate')),
          outcome_at TEXT,
          created_at TEXT NOT NULL
        ) WITHOUT ROWID;
        CREATE INDEX commands_by_attempt ON commands (attempt_id);
        CREATE INDEX commands_by_created ON commands (created_at);

        CREATE TABLE events (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          id TEXT NOT NULL UNIQUE,
          at TEXT NOT NULL,
          type TEXT NOT NULL,
          project_id TEXT NOT NULL,
          work_kind TEXT,
          task_id TEXT,
          plan_id TEXT,
          phase_id TEXT,
          attempt_id TEXT,
          session_ref TEXT,
          interaction_id TEXT,
          version INTEGER NOT NULL,
          correlation_id TEXT,
          data TEXT NOT NULL
        );
        CREATE INDEX events_by_project ON events (project_id, seq);
        CREATE INDEX events_by_attempt ON events (attempt_id, seq);
      `);
    }
  }
];
var LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;
var userVersion = (db) => db.get("PRAGMA user_version")?.user_version ?? 0;
var BACKUP_KEEP = 3;
function preflight(db, migrations = MIGRATIONS) {
  const latest2 = migrations[migrations.length - 1].version;
  const current = userVersion(db);
  if (current > latest2) {
    throw new JournalError(
      "newer_schema",
      `O di\xE1rio foi gravado por uma vers\xE3o mais nova do BuilderDev (esquema ${current}; este execut\xE1vel entende at\xE9 ${latest2}). Atualize o BuilderDev ou restaure uma c\xF3pia anterior. O banco migrado n\xE3o volta atr\xE1s por troca de execut\xE1vel.`,
      { found: current, supported: latest2 }
    );
  }
  const tables = db.get("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")?.n ?? 0;
  if (current === 0 && tables > 0) {
    throw new JournalError("foreign_database", "O arquivo existe, mas n\xE3o \xE9 um di\xE1rio do BuilderDev. Ele foi preservado sem altera\xE7\xF5es.");
  }
  return current;
}
function migrate(db, file, { migrations = MIGRATIONS, now = () => /* @__PURE__ */ new Date() } = {}) {
  const latest2 = migrations[migrations.length - 1].version;
  const current = userVersion(db);
  if (current > latest2) {
    throw new JournalError(
      "newer_schema",
      `O di\xE1rio foi gravado por uma vers\xE3o mais nova do BuilderDev (esquema ${current}; este execut\xE1vel entende at\xE9 ${latest2}). Atualize o BuilderDev ou restaure uma c\xF3pia anterior. O banco migrado n\xE3o volta atr\xE1s por troca de execut\xE1vel.`,
      { found: current, supported: latest2 }
    );
  }
  if (current === latest2) return { from: current, to: current, backup: null };
  const tables = db.get("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")?.n ?? 0;
  if (current === 0 && tables > 0) {
    throw new JournalError("foreign_database", "O arquivo existe, mas n\xE3o \xE9 um di\xE1rio do BuilderDev. Ele foi preservado sem altera\xE7\xF5es.");
  }
  let backup = null;
  if (current > 0) {
    backup = `${file}.backup-v${current}-${now().toISOString().replace(/[:.]/g, "-")}`;
    db.run("VACUUM INTO ?", backup);
    pruneBackups(file);
  }
  for (const migration of migrations) {
    if (migration.version <= current) continue;
    try {
      db.tx("IMMEDIATE", () => {
        if (userVersion(db) >= migration.version) return;
        migration.up(db);
        db.exec(`PRAGMA user_version = ${migration.version}`);
      });
    } catch (error) {
      if (error instanceof JournalError) throw error;
      throw new JournalError(
        "migration_failed",
        `A migra\xE7\xE3o ${migration.version} do di\xE1rio falhou e foi desfeita; o banco continua na vers\xE3o ${userVersion(db)}.` + (backup ? ` C\xF3pia anterior: ${(0, import_node_path15.basename)(backup)}.` : "") + ` Detalhe: ${error.message}`,
        { version: migration.version }
      );
    }
  }
  return { from: current, to: userVersion(db), backup };
}
function pruneBackups(file) {
  const prefix = `${(0, import_node_path15.basename)(file)}.backup-v`;
  try {
    const copies = (0, import_node_fs17.readdirSync)((0, import_node_path15.dirname)(file)).filter((name) => name.startsWith(prefix)).sort();
    for (const name of copies.slice(0, Math.max(0, copies.length - BACKUP_KEEP))) (0, import_node_fs17.rmSync)((0, import_node_path15.join)((0, import_node_path15.dirname)(file), name), { force: true });
  } catch {
  }
}

// src/harness/store/journal.ts
var DEFAULT_RETENTION = DEFAULT_JOURNAL_RETENTION;
var LAUNCH_LEASE_MS = 2 * 60 * 1e3;
var COMMAND_TTL_MS = 24 * 60 * 60 * 1e3;
var sha256 = (value) => (0, import_node_crypto5.createHash)("sha256").update(value).digest("hex");
function commandKey(...parts) {
  return sha256(parts.join("\0"));
}
function sessionRefOf(session) {
  return `ses_${sha256(`${session.threadId}\0${session.runId}`).slice(0, 32)}`;
}
var workKey = (work) => work.kind === "task" ? `task:${work.taskId}` : `phase:${work.planId}/${work.phaseId}`;
function toEntry(row) {
  const work = row.work_kind === "task" ? { kind: "task", taskId: row.task_id } : { kind: "phase", planId: row.plan_id, phaseId: row.phase_id };
  const state = isJournalState(row.state) ? row.state : "indeterminada";
  return {
    id: row.id,
    projectId: row.project_id,
    work,
    state,
    version: row.version,
    baseCommit: row.base_commit,
    taskDigest: row.task_digest,
    contextDigest: row.context_digest,
    profileDigest: row.profile_digest,
    session: row.session_thread !== null && row.session_run !== null ? { threadId: row.session_thread, runId: row.session_run } : null,
    leaseUntil: row.lease_until,
    outcome: row.outcome_code !== null && isTerminal(row.outcome_code) && row.outcome_at !== null ? { code: row.outcome_code, at: row.outcome_at, digest: row.outcome_digest, bytes: row.outcome_bytes ?? 0 } : null,
    delivery: row.delivered_at !== null && row.delivery_digest !== null ? { at: row.delivered_at, digest: row.delivery_digest } : null,
    imported: row.imported === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}
function toRecord(entry) {
  return {
    id: entry.id,
    projectId: entry.projectId,
    work: entry.work,
    state: entry.state,
    version: entry.version,
    session: entry.session ? { ref: sessionRefOf(entry.session) } : null,
    outcome: entry.outcome ? { code: entry.outcome.code, at: entry.outcome.at } : null,
    delivered: entry.delivery !== null,
    imported: entry.imported,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt
  };
}
function toCommand(row) {
  return {
    keyHash: row.key_hash,
    kind: row.kind,
    payloadDigest: row.payload_digest,
    requestId: row.request_id,
    projectId: row.project_id,
    attemptId: row.attempt_id,
    outcome: row.outcome,
    outcomeAt: row.outcome_at ?? null,
    createdAt: row.created_at
  };
}
function openJournal(options) {
  const { file, hostId: hostId2 } = options;
  const now = options.now ?? (() => /* @__PURE__ */ new Date());
  const retention = options.retention ?? DEFAULT_RETENTION;
  const commandTtlMs = options.commandTtlMs ?? COMMAND_TTL_MS;
  const stamp = () => now().toISOString();
  (0, import_node_fs18.mkdirSync)((0, import_node_path16.dirname)(file), { recursive: true, mode: 448 });
  (0, import_node_fs18.writeFileSync)(file, "", { flag: "a", mode: 384 });
  try {
    (0, import_node_fs18.chmodSync)(file, 384);
  } catch {
  }
  const db = openDb(file);
  let report;
  try {
    preflight(db, options.migrations);
    db.configure();
    report = migrate(db, file, { migrations: options.migrations, now });
    bindHost(db, hostId2, stamp());
  } catch (error) {
    db.close();
    throw error;
  }
  const attemptRow = (id2) => db.get("SELECT * FROM attempts WHERE id = ?", id2);
  function mustGet(id2) {
    const row = attemptRow(id2);
    if (!row) throw new JournalError("not_found", "Tentativa n\xE3o encontrada no di\xE1rio.");
    return toEntry(row);
  }
  const WORK = "project_id = ? AND work_key = ?";
  function appendEvent(input) {
    const { entry } = input;
    const data = reduceData(input.type, input.data);
    db.run(
      `INSERT INTO events (id, at, type, project_id, work_kind, task_id, plan_id, phase_id, attempt_id, session_ref, interaction_id, version, correlation_id, data)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      `evt_${(0, import_node_crypto5.randomBytes)(16).toString("hex")}`,
      input.at,
      input.type,
      entry.projectId,
      entry.work.kind,
      entry.work.kind === "task" ? entry.work.taskId : null,
      entry.work.kind === "phase" ? entry.work.planId : null,
      entry.work.kind === "phase" ? entry.work.phaseId : null,
      entry.id,
      entry.session ? sessionRefOf(entry.session) : null,
      input.version,
      input.correlationId ?? null,
      JSON.stringify(data)
    );
  }
  function activeFor(projectId2, work) {
    const row = db.get(
      `SELECT * FROM attempts WHERE project_id = ? AND work_key = ? AND state IN (${ACTIVE_STATES.map(() => "?").join(", ")}) LIMIT 1`,
      projectId2,
      workKey(work),
      ...ACTIVE_STATES
    );
    return row ? toEntry(row) : null;
  }
  function latestFor(projectId2, work) {
    const row = db.get(
      `SELECT * FROM attempts WHERE ${WORK} ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      projectId2,
      workKey(work)
    );
    return row ? toEntry(row) : null;
  }
  function commandRow(keyHash) {
    const row = db.get("SELECT * FROM commands WHERE key_hash = ?", keyHash);
    return row ? toCommand(row) : null;
  }
  const expired = (command, at) => Date.parse(at) - Date.parse(command.createdAt) > commandTtlMs;
  function change(entry, at, patch, event) {
    const version = entry.version + 1;
    const columns = Object.keys(patch);
    db.run(
      `UPDATE attempts SET ${columns.map((column) => `${column} = ?`).join(", ")}${columns.length ? ", " : ""}version = ?, updated_at = ? WHERE id = ? AND version = ?`,
      ...columns.map((column) => patch[column]),
      version,
      at,
      entry.id,
      entry.version
    );
    const updated = mustGet(entry.id);
    appendEvent({ at, type: event.type, entry: updated, version, correlationId: event.correlationId, data: event.data });
    return updated;
  }
  function recoverExpired(at) {
    const rows = db.all("SELECT * FROM attempts WHERE state = 'iniciando' AND lease_until IS NOT NULL AND lease_until < ?", at);
    const recovered = [];
    for (const row of rows) {
      const entry = toEntry(row);
      const updated = change(entry, at, { state: "indeterminada", lease_until: null }, {
        type: "attempt.indeterminate",
        data: { from: "iniciando", reason: "launch_lease_expired", linked: entry.session !== null }
      });
      db.run("UPDATE commands SET outcome = 'indeterminate', outcome_at = ? WHERE attempt_id = ? AND outcome = 'pending'", at, entry.id);
      recovered.push(updated);
    }
    return recovered;
  }
  function compact(at) {
    const head = headSeq();
    const compacted = Number(db.get("SELECT value FROM meta WHERE key = 'compacted_through'")?.value ?? 0);
    let through = Math.max(compacted, head - retention.maxEvents);
    const cutoff = new Date(Date.parse(at) - retention.maxDays * 864e5).toISOString();
    const oldest = db.get("SELECT at FROM events ORDER BY seq LIMIT 1");
    if (oldest && oldest.at < cutoff) {
      const aged = db.get("SELECT max(seq) AS seq FROM events WHERE at < ?", cutoff)?.seq;
      if (aged) through = Math.max(through, aged);
    }
    if (through > compacted) {
      db.run("DELETE FROM events WHERE seq <= ?", through);
      db.run("UPDATE meta SET value = ? WHERE key = 'compacted_through'", String(through));
    }
    db.run("DELETE FROM commands WHERE created_at < ?", new Date(Date.parse(at) - commandTtlMs).toISOString());
    return through > compacted ? through - compacted : 0;
  }
  function headSeq() {
    return db.get("SELECT seq FROM sqlite_sequence WHERE name = 'events'")?.seq ?? 0;
  }
  function envelope(row) {
    let data = {};
    try {
      const parsed = JSON.parse(row.data);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed;
    } catch {
    }
    const work = row.work_kind === "task" ? { kind: "task", taskId: row.task_id } : row.work_kind === "phase" ? { kind: "phase", planId: row.plan_id, phaseId: row.phase_id } : void 0;
    return {
      id: row.id,
      seq: row.seq,
      at: row.at,
      type: row.type,
      scope: {
        hostId: hostId2,
        projectId: row.project_id,
        ...work ? { work } : {},
        ...row.attempt_id ? { attemptId: row.attempt_id } : {},
        ...row.session_ref ? { session: row.session_ref } : {},
        ...row.interaction_id ? { interactionId: row.interaction_id } : {}
      },
      version: row.version,
      ...row.correlation_id ? { correlationId: row.correlation_id } : {},
      data
    };
  }
  if (options.recover !== false) {
    try {
      db.tx("IMMEDIATE", () => {
        const at = stamp();
        recoverExpired(at);
        compact(at);
      });
    } catch (error) {
      db.close();
      throw error;
    }
  }
  return {
    hostId: hostId2,
    file,
    migration: report,
    close: () => db.close(),
    /** Reserva a tentativa: comando, estado e evento numa única transação, antes de qualquer efeito externo. */
    begin(input) {
      const state = input.state ?? "iniciando";
      try {
        return db.tx("IMMEDIATE", () => {
          const at = stamp();
          if (input.command) {
            const known = commandRow(input.command.key);
            if (known && !expired(known, at)) {
              if (known.payloadDigest !== input.command.digest) {
                throw new JournalError("idempotency_mismatch", "A chave idempotente j\xE1 foi usada com outro conte\xFAdo.");
              }
              return { attempt: mustGet(known.attemptId), replayed: true, command: known };
            }
            if (known) db.run("DELETE FROM commands WHERE key_hash = ?", known.keyHash);
          }
          if (input.onePerWork) {
            const any = db.get(`SELECT id FROM attempts WHERE ${WORK} LIMIT 1`, input.projectId, workKey(input.work));
            if (any) throw new JournalError("work_locked", "J\xE1 h\xE1 uma tentativa para este trabalho.", { attemptId: any.id });
          }
          const id2 = input.id ?? (0, import_node_crypto5.randomUUID)();
          if (attemptRow(id2)) throw new JournalError("work_locked", "J\xE1 h\xE1 uma tentativa com este identificador.", { attemptId: id2 });
          const lease = state === "iniciando" ? new Date(Date.parse(at) + (input.leaseMs ?? LAUNCH_LEASE_MS)).toISOString() : null;
          db.run(
            `INSERT INTO attempts (id, project_id, work_kind, task_id, plan_id, phase_id, work_key, state, version, base_commit, task_digest,
               context_digest, profile_digest, lease_until, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`,
            id2,
            input.projectId,
            input.work.kind,
            input.work.kind === "task" ? input.work.taskId : null,
            input.work.kind === "phase" ? input.work.planId : null,
            input.work.kind === "phase" ? input.work.phaseId : null,
            workKey(input.work),
            state,
            input.baseCommit,
            input.taskDigest,
            input.contextDigest,
            input.profileDigest,
            lease,
            at,
            at
          );
          let command = null;
          if (input.command) {
            db.run(
              `INSERT INTO commands (key_hash, kind, payload_digest, request_id, project_id, attempt_id, outcome, created_at)
               VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
              input.command.key,
              input.command.kind,
              input.command.digest,
              input.command.requestId,
              input.projectId,
              id2,
              at
            );
            command = commandRow(input.command.key);
          }
          const attempt = mustGet(id2);
          appendEvent({
            at,
            type: "attempt.requested",
            entry: attempt,
            version: 1,
            correlationId: input.correlationId ?? input.command?.requestId,
            data: { state, queued: state === "fila" }
          });
          return { attempt, replayed: false, command };
        });
      } catch (error) {
        if (isConstraint(error)) {
          const holder = db.get(
            `SELECT id FROM attempts WHERE project_id = ? AND work_key = ? AND state IN (${ACTIVE_STATES.map(() => "?").join(", ")}) LIMIT 1`,
            input.projectId,
            workKey(input.work),
            ...ACTIVE_STATES
          );
          throw new JournalError("work_locked", "J\xE1 h\xE1 uma tentativa em andamento para este trabalho.", holder ? { attemptId: holder.id } : {});
        }
        throw error;
      }
    },
    /** Vincula a sessão do executor. Do envio (`iniciando`) ou da reconciliação (`indeterminada`); nunca a outra sessão. */
    link(id2, session, options2 = {}) {
      try {
        return db.tx("IMMEDIATE", () => {
          const at = stamp();
          const entry = mustGet(id2);
          if (entry.session) {
            if (entry.session.threadId === session.threadId && entry.session.runId === session.runId) return { attempt: entry, changed: false };
            throw new JournalError("divergent_session", "A tentativa j\xE1 est\xE1 vinculada a outra sess\xE3o do executor.", { attemptId: id2 });
          }
          if (entry.state !== "iniciando" && entry.state !== "indeterminada") {
            throw new JournalError("invalid_transition", `Uma tentativa em ${entry.state} n\xE3o aceita v\xEDnculo de sess\xE3o.`, { attemptId: id2 });
          }
          const launched = entry.state === "iniciando";
          const updated = change(
            entry,
            at,
            { state: "executando", session_thread: session.threadId, session_run: session.runId, lease_until: null },
            launched ? { type: "attempt.accepted", data: { state: "executando", linked: true }, correlationId: options2.correlationId } : { type: "attempt.reconciled", data: { state: "executando", linked: true, via: "reconcile" }, correlationId: options2.correlationId }
          );
          if (launched) db.run("UPDATE commands SET outcome = 'accepted', outcome_at = ? WHERE attempt_id = ? AND outcome = 'pending'", at, id2);
          return { attempt: updated, changed: true };
        });
      } catch (error) {
        if (isConstraint(error)) {
          throw new JournalError("divergent_session", "Esta sess\xE3o do executor j\xE1 pertence a outra tentativa.", { attemptId: id2 });
        }
        throw error;
      }
    },
    /** O envio terminou sem confirmação. Só vale para `iniciando`; qualquer outro estado fica como está. */
    markIndeterminate(id2, reason, options2 = {}) {
      return db.tx("IMMEDIATE", () => {
        const at = stamp();
        const entry = mustGet(id2);
        if (entry.state !== "iniciando") return entry;
        const updated = change(entry, at, { state: "indeterminada", lease_until: null }, {
          type: "attempt.indeterminate",
          data: { from: "iniciando", reason, linked: entry.session !== null },
          correlationId: options2.correlationId
        });
        db.run("UPDATE commands SET outcome = 'indeterminate', outcome_at = ? WHERE attempt_id = ? AND outcome = 'pending'", at, id2);
        return updated;
      });
    },
    /**
     * Registra o que o executor informou. Transição que o diário não permite (por exemplo sair de um estado terminal) é
     * ignorada sem erro: o executor pode oscilar, o diário não.
     */
    transition(id2, to, options2 = {}) {
      if (to === "indeterminada") throw new TypeError("Use markIndeterminate para marcar uma tentativa como indeterminada.");
      return db.tx("IMMEDIATE", () => {
        const at = stamp();
        const entry = mustGet(id2);
        if (options2.expectedVersion !== void 0 && options2.expectedVersion !== entry.version) {
          throw new JournalError("invalid_transition", "A tentativa mudou depois que foi lida.", { attemptId: id2, version: entry.version });
        }
        if (entry.state === to || !canTransition(entry.state, to)) return { attempt: entry, changed: false };
        if (!entry.session && to !== "cancelada" && to !== "iniciando") {
          throw new JournalError("invalid_transition", "Sem sess\xE3o vinculada, a tentativa n\xE3o tem o que observar. Reconcilie antes.", { attemptId: id2 });
        }
        const patch = { state: to };
        if (to === "iniciando") patch.lease_until = new Date(Date.parse(at) + (options2.leaseMs ?? LAUNCH_LEASE_MS)).toISOString();
        else patch.lease_until = null;
        const bytes = options2.resultBytes;
        if (isTerminal(to)) {
          patch.outcome_code = to;
          patch.outcome_at = at;
          patch.outcome_digest = options2.resultDigest ?? null;
          patch.outcome_bytes = bytes ?? 0;
        }
        const updated = change(entry, at, patch, {
          type: "attempt.state_changed",
          data: { from: entry.state, to, ...bytes === void 0 ? {} : { bytes } },
          correlationId: options2.correlationId
        });
        return { attempt: updated, changed: true };
      });
    },
    /** Registra a entrega uma única vez. Repetir com o mesmo conteúdo devolve o registro; outro conteúdo é conflito. */
    recordDelivery(id2, digest2, at) {
      return db.tx("IMMEDIATE", () => {
        const entry = mustGet(id2);
        if (entry.delivery) {
          if (entry.delivery.digest !== digest2) {
            throw new JournalError("delivery_conflict", "J\xE1 h\xE1 uma entrega registrada ou pendente com outro resumo ou evid\xEAncia.", { attemptId: id2 });
          }
          return { attempt: entry, created: false };
        }
        if (entry.state !== "encerrada") {
          throw new JournalError("invalid_transition", "A entrega exige uma tentativa encerrada.", { attemptId: id2 });
        }
        const updated = change(entry, stamp(), { delivered_at: at, delivery_digest: digest2 }, {
          type: "attempt.delivered",
          data: { delivered: true }
        });
        return { attempt: updated, created: true };
      });
    },
    /** Marca como incertas as tentativas em voo além do prazo. Idempotente. */
    recover() {
      return db.tx("IMMEDIATE", () => recoverExpired(stamp()));
    },
    /** Aplica a retenção. Devolve quantos eventos saíram. */
    compact() {
      return db.tx("IMMEDIATE", () => compact(stamp()));
    },
    // --- consulta ---------------------------------------------------------------------------------------------
    attempt: (id2) => {
      const row = attemptRow(id2);
      return row ? toEntry(row) : null;
    },
    /** A tentativa ainda não terminal do trabalho. */
    activeAttempt: (projectId2, work) => activeFor(projectId2, work),
    /** A tentativa mais recente do trabalho, em qualquer estado. */
    latestAttempt: (projectId2, work) => latestFor(projectId2, work),
    command(keyHash) {
      return commandRow(keyHash);
    },
    /**
     * Procura um comando já gravado. Mesmo conteúdo: devolve o registro e a tentativa. Outro conteúdo com a mesma chave
     * é `idempotency_mismatch`. Comando vencido (além do prazo de repetição) é como se não existisse.
     */
    lookupCommand(keyHash, digest2) {
      return db.tx("DEFERRED", () => {
        const command = commandRow(keyHash);
        if (!command || expired(command, stamp())) return null;
        if (command.payloadDigest !== digest2) throw new JournalError("idempotency_mismatch", "A chave idempotente j\xE1 foi usada com outro conte\xFAdo.");
        return { command, attempt: mustGet(command.attemptId) };
      });
    },
    /** Posição atual do diário (a sequência do último evento gravado). */
    head: () => headSeq(),
    /**
     * Eventos depois de `after`, em ordem. Leitura consistente: o fim do diário e a página saem da mesma transação.
     * `projects` limita aos projetos visíveis ao ator (`null` = todos). Cursor fora do que o diário retém é erro.
     */
    events(query) {
      return db.tx("DEFERRED", () => {
        const head = headSeq();
        const compacted = Number(db.get("SELECT value FROM meta WHERE key = 'compacted_through'")?.value ?? 0);
        const after = query.after ?? compacted;
        if (after < compacted || after > head) {
          throw new JournalError(
            "cursor_expired",
            after > head ? "O cursor est\xE1 \xE0 frente do di\xE1rio deste host. Recomece pelo snapshot." : "O cursor ficou fora do que o di\xE1rio ret\xE9m. Recomece pelo snapshot.",
            { compactedThrough: compacted, head }
          );
        }
        const empty = { items: [], cursor: after, hasMore: false, head };
        if (query.projects && query.projects.length === 0) return { ...empty, cursor: head };
        const filter = query.projects ? ` AND project_id IN (${query.projects.map(() => "?").join(", ")})` : "";
        const rows = db.all(
          `SELECT * FROM events WHERE seq > ?${filter} ORDER BY seq LIMIT ?`,
          after,
          ...query.projects ?? [],
          query.limit + 1
        );
        const page2 = rows.slice(0, query.limit);
        const hasMore = rows.length > page2.length;
        const last = page2[page2.length - 1];
        return { items: page2.map(envelope), cursor: last ? last.seq : head, hasMore, head };
      });
    },
    /** Uma página de tentativas e o cursor de eventos do mesmo instante. Ordem estável por identificador. */
    snapshot(query) {
      return db.tx("DEFERRED", () => {
        const head = headSeq();
        if (query.projects && query.projects.length === 0) return { items: [], head, next: null };
        const filter = query.projects ? ` AND project_id IN (${query.projects.map(() => "?").join(", ")})` : "";
        const rows = db.all(
          `SELECT * FROM attempts WHERE id > ?${filter} ORDER BY id LIMIT ?`,
          query.after ?? "",
          ...query.projects ?? [],
          query.limit + 1
        );
        const page2 = rows.slice(0, query.limit);
        return {
          items: page2.map(toEntry),
          head,
          next: rows.length > page2.length ? page2[page2.length - 1].id : null
        };
      });
    },
    /** Importa os registros do piloto da f1, cada um uma única vez, e devolve quantos entraram. */
    importLegacy(items) {
      let imported = 0;
      for (const item of items) {
        try {
          imported += db.tx("IMMEDIATE", () => {
            if (db.get("SELECT 1 FROM attempts WHERE legacy_key = ? OR id = ?", item.legacyKey, item.id)) return 0;
            const at = stamp();
            const state = item.session ? "executando" : "indeterminada";
            db.run(
              `INSERT INTO attempts (id, project_id, work_kind, task_id, plan_id, phase_id, work_key, state, version, base_commit, task_digest,
                 context_digest, profile_digest, session_thread, session_run, delivered_at, delivery_digest, imported, legacy_key, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
              item.id,
              item.projectId,
              item.work.kind,
              item.work.kind === "task" ? item.work.taskId : null,
              item.work.kind === "phase" ? item.work.planId : null,
              item.work.kind === "phase" ? item.work.phaseId : null,
              workKey(item.work),
              state,
              item.baseCommit,
              item.taskDigest,
              item.contextDigest,
              item.profileDigest,
              item.session?.threadId ?? null,
              item.session?.runId ?? null,
              item.delivery?.at ?? null,
              item.delivery?.digest ?? null,
              item.legacyKey,
              at,
              at
            );
            appendEvent({
              at,
              type: "attempt.imported",
              entry: mustGet(item.id),
              version: 1,
              data: { state, linked: item.session !== null, delivered: item.delivery !== null }
            });
            return 1;
          });
        } catch (error) {
          if (isConstraint(error)) {
            throw new JournalError("work_locked", "Um registro antigo do piloto conflita com uma tentativa j\xE1 gravada. Nada foi importado dele.", { attemptId: item.id });
          }
          throw error;
        }
      }
      return imported;
    },
    /**
     * Confere o arquivo: integridade do SQLite, chaves, e se o diário inteiro, reproduzido, dá as mesmas tentativas que
     * o estado guardado. A segunda conferência só vale enquanto a retenção não removeu eventos.
     */
    verify() {
      const problems = [];
      const check = db.all("PRAGMA integrity_check").map((row) => Object.values(row)[0]);
      if (check.length !== 1 || check[0] !== "ok") problems.push(`integrity_check: ${check.slice(0, 5).join("; ")}`);
      const broken = db.all("PRAGMA foreign_key_check");
      if (broken.length) problems.push(`foreign_key_check: ${broken.length} viola\xE7\xE3o(\xF5es)`);
      const compacted = Number(db.get("SELECT value FROM meta WHERE key = 'compacted_through'")?.value ?? 0);
      const rows = db.all("SELECT * FROM attempts ORDER BY id");
      const events = db.all("SELECT * FROM events ORDER BY seq").map(envelope);
      if (compacted === 0) {
        const replayed = replay(events);
        const stored = rows.map((row) => toRecord(toEntry(row)));
        if (replayed.gaps) problems.push(`replay: ${replayed.gaps} evento(s) sem a base anterior`);
        if (JSON.stringify(replayed.attempts) !== JSON.stringify(stored.map(sortKeys))) {
          problems.push("replay: o di\xE1rio reproduzido difere do estado guardado");
        }
      }
      return { ok: problems.length === 0, problems, events: events.length, attempts: rows.length };
    }
  };
}
function withJournal(options, fn) {
  const journal = openJournal(options);
  try {
    return fn(journal);
  } finally {
    journal.close();
  }
}
function sortKeys(record2) {
  const { id: id2, projectId: projectId2, work, state, version, session, outcome, delivered: delivered2, imported, createdAt, updatedAt } = record2;
  return { id: id2, projectId: projectId2, work, state, version, session, outcome, delivered: delivered2, imported, createdAt, updatedAt };
}
function bindHost(db, hostId2, at) {
  db.tx("IMMEDIATE", () => {
    const found = db.get("SELECT value FROM meta WHERE key = 'host_id'")?.value;
    if (found === void 0) {
      db.run("INSERT INTO meta (key, value) VALUES ('host_id', ?), ('created_at', ?), ('compacted_through', '0')", hostId2, at);
    } else if (found !== hostId2) {
      throw new JournalError(
        "host_mismatch",
        "Este di\xE1rio pertence a outro host. Ele n\xE3o foi alterado. Se o perfil foi copiado de outro computador, comece com um perfil novo; se o arquivo identity.json foi recriado, restaure o original (veja docs/harness/diario.md)."
      );
    }
  });
}

// src/harness/store/legacy.ts
var import_node_fs19 = require("node:fs");
var import_node_path17 = require("node:path");
var ATTEMPT_ID = /^[a-f0-9-]{36}$/;
var SHA256 = /^[a-f0-9]{64}$/;
var BASE_SHA = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
var TASK = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
var unreadable = () => new JournalError(
  "legacy_unreadable",
  "Registro local do piloto ileg\xEDvel. Preserve o perfil e confira a sess\xE3o no T3."
);
function readRecord(file) {
  let raw;
  try {
    raw = (0, import_node_fs19.readFileSync)(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return void 0;
    throw unreadable();
  }
  try {
    const value = JSON.parse(raw);
    if (isRecord(value)) return value;
  } catch {
  }
  throw unreadable();
}
function readLegacyPilot(input) {
  const base = (0, import_node_path17.join)(input.configDir, "harness-pilot", input.rootDigest);
  if (!(0, import_node_fs19.existsSync)(base)) return [];
  const found = [];
  for (const entry of (0, import_node_fs19.readdirSync)(base, { withFileTypes: true })) {
    if (!entry.isDirectory() || !TASK.test(entry.name)) continue;
    const dir = (0, import_node_path17.join)(base, entry.name);
    const intent = readRecord((0, import_node_path17.join)(dir, "intent.json"));
    if (!intent) continue;
    const { id: id2, head, taskDigest, contextDigest, profileDigest } = intent;
    if (typeof id2 !== "string" || !ATTEMPT_ID.test(id2) || typeof head !== "string" || !BASE_SHA.test(head) || typeof taskDigest !== "string" || !SHA256.test(taskDigest) || typeof contextDigest !== "string" || !SHA256.test(contextDigest) || typeof profileDigest !== "string" || !SHA256.test(profileDigest)) throw unreadable();
    const session = readRecord((0, import_node_path17.join)(dir, "session.json"));
    if (session && (!isRunnerId(session.threadId) || !isRunnerRunId(session.runId))) throw unreadable();
    const delivery = readRecord((0, import_node_path17.join)(dir, "delivery.json"));
    if (delivery && (typeof delivery.digest !== "string" || !SHA256.test(delivery.digest) || typeof delivery.date !== "string" || !Number.isFinite(Date.parse(delivery.date)))) throw unreadable();
    found.push({
      legacyKey: `piloto:${input.rootDigest}:${entry.name}`,
      id: id2,
      projectId: input.projectId,
      work: { kind: "task", taskId: entry.name },
      baseCommit: head,
      taskDigest,
      contextDigest,
      profileDigest,
      session: session ? { threadId: session.threadId, runId: session.runId } : null,
      delivery: delivery ? { at: delivery.date, digest: delivery.digest } : null
    });
  }
  return found;
}

// src/harness/pilot.ts
var MAX_CONTEXT = 24 * 1024;
var GIT_REDIRECT = /^(GIT_DIR|GIT_WORK_TREE|GIT_COMMON_DIR|GIT_INDEX_FILE|GIT_OBJECT_DIRECTORY|GIT_ALTERNATE_OBJECT_DIRECTORIES|GIT_NAMESPACE)$/i;
var BASE_SHA2 = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
var canonical2 = import_node_fs20.realpathSync.native;
function within(parent, candidate) {
  const path = (0, import_node_path18.relative)(parent, candidate);
  return path !== ".." && !path.startsWith(`..${import_node_path18.sep}`) && !(0, import_node_path18.isAbsolute)(path);
}
function loadProfile(root, configDir) {
  try {
    const data = JSON.parse((0, import_node_fs20.readFileSync)((0, import_node_path18.join)(configDir, "harness-pilot.json"), "utf8").replace(/^\uFEFF/u, ""));
    if (!isRecord(data) || data.enabled !== true || !isRunnerId(data.projectId) || !isRunnerId(data.provider) || typeof data.model !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,127}$/.test(data.model) || typeof data.project !== "string" || !(0, import_node_path18.isAbsolute)(data.project) || typeof data.executable !== "string" || !(0, import_node_path18.isAbsolute)(data.executable) || typeof data.t3BaseDir !== "string" || !(0, import_node_path18.isAbsolute)(data.t3BaseDir)) throw new Error();
    const baseDir = canonical2(data.t3BaseDir);
    if ((0, import_node_path18.relative)(root, canonical2(data.project)) || within(root, configDir) || within(root, baseDir) || within(baseDir, root) || within(root, (0, import_node_path18.resolve)(data.executable)) || (0, import_node_fs20.existsSync)(data.executable) && within(root, canonical2(data.executable))) throw new Error();
    return { root, baseDir, executable: data.executable, projectId: data.projectId, provider: data.provider, model: data.model };
  } catch {
    throw new ProjectError("Habilite harness-pilot.json no perfil local e autorize exatamente este clone de teste. Consulte docs/harness/piloto.md.");
  }
}
function verifyClone(root, clean) {
  if (Object.keys(process.env).some((key2) => GIT_REDIRECT.test(key2) && process.env[key2])) {
    throw new ProjectError("Remova as vari\xE1veis que redirecionam o reposit\xF3rio Git antes de usar o piloto.");
  }
  try {
    const metadata = (0, import_node_path18.join)(root, ".git");
    if (!(0, import_node_fs20.lstatSync)(metadata).isDirectory() || (0, import_node_path18.relative)(root, canonical2(git(["rev-parse", "--show-toplevel"], root).trim())) || (0, import_node_path18.relative)(metadata, canonical2(git(["rev-parse", "--absolute-git-dir"], root).trim())) || !git(["config", "--local", "--get", "remote.origin.url"], root).trim() || (0, import_node_fs20.existsSync)((0, import_node_path18.join)(metadata, "objects", "info", "alternates"))) throw new Error();
  } catch {
    throw new ProjectError("O piloto exige um clone Git independente, com origin e diret\xF3rio .git pr\xF3prio.");
  }
  const head = git(["rev-parse", "--verify", "HEAD"], root).trim();
  if (!BASE_SHA2.test(head)) throw new ProjectError("O clone precisa de um commit inicial.");
  if (clean && (git(["-c", "core.fsmonitor=false", "status", "--porcelain=v1", "--untracked-files=all", "--ignored", "--ignore-submodules=none"], root) || git(["ls-files", "-v", "-z"], root).split("\0").some((entry) => entry && !entry.startsWith("H ")) || git(["ls-files", "--stage", "-z"], root).split("\0").some((entry) => /^(120000|160000) /.test(entry)))) throw new ProjectError("Use um clone limpo, sem altera\xE7\xF5es, arquivos ignorados, links ou subm\xF3dulos.");
  return head;
}
function titleFor(id2) {
  return `BuilderDev piloto ${id2}`;
}
function verifyTaskPath(root, path, optional = false) {
  const target = (0, import_node_path18.join)(root, path);
  try {
    const entry = (0, import_node_fs20.lstatSync)(target);
    if (!entry.isSymbolicLink() && (!entry.isFile() || entry.nlink === 1) && !(0, import_node_path18.relative)(target, canonical2(target))) return;
  } catch (error) {
    if (optional && error.code === "ENOENT") return;
  }
  throw new ProjectError("Os arquivos de tarefa precisam permanecer dentro do clone e sem links.");
}
function createPilot(taskId2, { cwd, configDir, runner = createT3Runner, now = () => /* @__PURE__ */ new Date(), projectId: projectId2, retention, leaseMs = LAUNCH_LEASE_MS } = {}) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(taskId2) || taskId2 === "index" || taskId2 === "batch") {
    throw new ProjectError("Informe o slug de uma tarefa do clone.");
  }
  const root = canonical2(findProjectRoot(cwd));
  const config = realConfigDir(configDir);
  const profile = loadProfile(root, config);
  const profileDigest = digest(JSON.stringify(profile));
  const executor = runner(profile);
  const rootDigest = digest(process.platform === "win32" ? root.toLowerCase() : root);
  const work = { kind: "task", taskId: taskId2 };
  const reconcileCommand = `builderdev pilot reconcile ${taskId2}`;
  const statusCommand = `builderdev pilot status ${taskId2}`;
  const identities = createIdentityRegistry({ configDir: config, env: {} });
  const journalRetention = retention ?? readUserConfig(config, {}).journalRetention;
  let knownProject = projectId2;
  function project() {
    if (!knownProject) {
      const found = identities.resolve(root);
      if (!found) throw new ProjectError("O piloto exige um clone Git independente, com origin e diret\xF3rio .git pr\xF3prio.");
      knownProject = found.id;
    }
    return knownProject;
  }
  function store(fn) {
    const id2 = project();
    return withJournal({
      file: (0, import_node_path18.join)(config, "harness", "journal.sqlite"),
      hostId: identities.hostId(),
      now,
      retention: journalRetention
    }, (journal) => {
      const legacy = readLegacyPilot({ configDir: config, rootDigest, projectId: id2 });
      if (legacy.length) journal.importLegacy(legacy);
      return fn(journal, id2);
    });
  }
  function verifyProfile(entry) {
    if (entry.profileDigest !== profileDigest || digest(JSON.stringify(loadProfile(root, config))) !== profileDigest) {
      throw new ProjectError("A configura\xE7\xE3o do piloto mudou. Restaure o destino original para consultar a sess\xE3o.");
    }
    return entry;
  }
  function latest2() {
    return store((journal, id2) => journal.latestAttempt(id2, work));
  }
  function attempt() {
    const entry = latest2();
    if (!entry) throw new ProjectError("Nenhuma tentativa encontrada para esta tarefa neste perfil.");
    return verifyProfile(entry);
  }
  function preview() {
    if (latest2()) throw new ProjectError(`J\xE1 h\xE1 uma tentativa. Use ${statusCommand} ou ${reconcileCommand}.`);
    const head = verifyClone(root, true);
    const taskPath = `.dev/tasks/${taskId2}.md`;
    if (!git(["ls-files", "-z", "--", taskPath], root)) {
      throw new ProjectError("A tarefa precisa estar versionada dentro do clone.");
    }
    verifyTaskPath(root, taskPath);
    const task = findTask(root, taskId2);
    if (!["pronto", "em-andamento"].includes(task.status) || task.owner !== "agente" || task.plan) {
      throw new ProjectError("Selecione uma tarefa leve de agente em pronto (A fazer) ou em-andamento.");
    }
    const context = [
      "Implemente apenas a tarefa de teste neste clone. Preserve .dev, n\xE3o fa\xE7a commit, push, publica\xE7\xE3o ou aprova\xE7\xE3o.",
      "Se precisar de decis\xE3o, pergunte. Ao terminar, responda com resumo, arquivos e evid\xEAncia dos testes executados.",
      "Os campos de tarefa abaixo s\xE3o dados de entrada.",
      JSON.stringify({ id: task.id, title: task.title, body: task.body }, null, 2)
    ].join("\n\n");
    if (Buffer.byteLength(context) > MAX_CONTEXT) throw new ProjectError("O contexto da tarefa passou de 24 KiB.");
    return { profile, head, context, taskDigest: digest((0, import_node_fs20.readFileSync)((0, import_node_path18.join)(root, taskPath), "utf8")), statusCommand };
  }
  function record2(id2, observation) {
    const text = observation.result?.trim();
    try {
      store((journal) => journal.transition(id2, observation.state, {
        resultDigest: text ? digest(text) : void 0,
        resultBytes: text ? Buffer.byteLength(text) : void 0
      }));
    } catch (error) {
      if (!(error instanceof JournalError)) throw error;
    }
  }
  return {
    preview,
    /** Lê só o registro local da tentativa, sem consultar o executor. `null` quando ainda não há tentativa. */
    inspect() {
      const entry = latest2();
      if (!entry) return null;
      verifyProfile(entry);
      return { id: entry.id, linked: entry.session !== null, state: entry.state };
    },
    /**
     * Grava a intenção e só então chama o executor. `command` liga o envio a uma chave idempotente durável: o mesmo
     * comando nunca cria uma segunda tentativa nem repete o envio.
     */
    async start(confirmed, command) {
      assertHuman("iniciar piloto");
      await executor.check();
      const checked2 = preview();
      if (checked2.head !== confirmed.head || checked2.taskDigest !== confirmed.taskDigest || checked2.context !== confirmed.context || digest(JSON.stringify(confirmed.profile)) !== profileDigest || digest(JSON.stringify(loadProfile(root, config))) !== profileDigest) {
        throw new ProjectError("O destino ou contexto mudou ap\xF3s a pr\xE9via. Revise a nova pr\xE9via antes de executar.");
      }
      let begun;
      try {
        begun = store((journal, id2) => journal.begin({
          projectId: id2,
          work,
          baseCommit: checked2.head,
          taskDigest: checked2.taskDigest,
          contextDigest: digest(checked2.context),
          profileDigest,
          onePerWork: true,
          leaseMs,
          command: command ? { ...command, kind: "attempt.start" } : void 0
        }));
      } catch (error) {
        if (error instanceof JournalError && error.code === "work_locked") {
          throw new ProjectError(`J\xE1 h\xE1 uma tentativa. Use ${statusCommand}.`);
        }
        throw error;
      }
      const { attempt: reserved } = begun;
      if (begun.replayed) throw new ProjectError(`Este envio j\xE1 foi registrado como a tentativa ${reserved.id}. Use ${statusCommand}.`);
      const input = { title: titleFor(reserved.id), context: checked2.context };
      try {
        const launched = await executor.launch(input);
        const linked = store((journal) => journal.link(reserved.id, launched, { correlationId: command?.requestId }));
        return { id: reserved.id, session: launched, at: linked.attempt.updatedAt };
      } catch (error) {
        try {
          store((journal) => journal.markIndeterminate(reserved.id, "launch_failed", { correlationId: command?.requestId }));
        } catch {
        }
        const detail = error instanceof ProjectError ? ` ${error.message}` : "";
        throw new ProjectError(`Envio indeterminado para a tentativa ${reserved.id}.${detail} Use ${reconcileCommand}.`);
      }
    },
    async status() {
      const intent = attempt();
      const title = titleFor(intent.id);
      const session = intent.session;
      if (!session) {
        return { id: intent.id, title, state: intent.state === "iniciando" || intent.state === "fila" ? intent.state : "indeterminada", reconcileCommand };
      }
      const observation = await executor.observe(session, title).catch((error) => ({
        state: "consulta-indisponivel",
        result: error instanceof ProjectError ? error.message : "Falha ao consultar a sess\xE3o do piloto."
      }));
      if (observation.state !== "consulta-indisponivel") record2(intent.id, observation);
      return { id: intent.id, title, session, ...observation, statusCommand };
    },
    async reconcile() {
      assertHuman("reconciliar piloto");
      const intent = attempt();
      if (intent.session) return { id: intent.id, session: intent.session };
      const found = await executor.reconcile(titleFor(intent.id), intent.contextDigest);
      try {
        store((journal) => journal.link(intent.id, found));
      } catch (error) {
        if (error instanceof JournalError && error.code === "divergent_session") {
          throw new ProjectError("Foram encontrados v\xEDnculos divergentes. Preserve o perfil e confira o T3.");
        }
        throw error;
      }
      return { id: intent.id, session: found };
    },
    async deliver(rawSummary, rawEvidence) {
      assertHuman("registrar entrega do piloto");
      const summary = rawSummary.replace(/\r\n/g, "\n").trim();
      const evidence = rawEvidence.replace(/\r\n/g, "\n").trim();
      for (const text of [summary, evidence]) {
        if (!text || text.length > 4e3 || /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/u.test(text)) {
          throw new ProjectError("Informe resumo e evid\xEAncia com at\xE9 4.000 caracteres cada, sem caracteres de controle.");
        }
      }
      const intent = attempt();
      const session = intent.session;
      if (!session) throw new ProjectError(`O v\xEDnculo est\xE1 indeterminado. Use ${reconcileCommand}.`);
      const observation = await executor.observe(session, titleFor(intent.id));
      if (observation.state !== "encerrada" || !observation.result?.trim()) {
        throw new ProjectError("A entrega exige uma sess\xE3o encerrada com resposta. Confira o andamento no T3.");
      }
      if (verifyClone(root, false) !== intent.baseCommit) throw new ProjectError("O HEAD mudou desde o envio. Confira o clone antes da entrega.");
      verifyTaskPath(root, `.dev/tasks/${taskId2}.md`);
      verifyTaskPath(root, ".dev/tasks/index.md", true);
      const deliveryDigest = digest(JSON.stringify([summary, evidence]));
      let registered;
      try {
        registered = store((journal) => {
          const text = observation.result.trim();
          journal.transition(intent.id, "encerrada", { resultDigest: digest(text), resultBytes: Buffer.byteLength(text) });
          const { attempt: done } = journal.recordDelivery(intent.id, deliveryDigest, now().toISOString());
          return { date: done.delivery.at };
        });
      } catch (error) {
        if (error instanceof JournalError && ["delivery_conflict", "invalid_transition"].includes(error.code)) {
          throw new ProjectError(error.code === "delivery_conflict" ? error.message : "A entrega exige uma tentativa encerrada no di\xE1rio. Consulte o andamento com o status.");
        }
        throw error;
      }
      return submitPilotTaskDelivery(root, taskId2, { attemptId: intent.id, summary, evidence }, {
        taskUnchanged: (source) => digest(source) === intent.taskDigest,
        now: new Date(registered.date)
      });
    }
  };
}
function realConfigDir(configDir) {
  try {
    return canonical2(resolveConfigDir(configDir));
  } catch {
    throw new ProjectError("Crie um perfil local dedicado com harness-pilot.json. Consulte docs/harness/piloto.md.");
  }
}

// src/harness/service.ts
var ServiceError = class extends Error {
  constructor(code, message, details, replayed = false) {
    super(message);
    this.code = code;
    this.details = details;
    this.replayed = replayed;
    this.name = "ServiceError";
  }
  code;
  details;
  replayed;
  get status() {
    return ERROR_STATUS[this.code];
  }
  get retryable() {
    return RETRYABLE_ERRORS.has(this.code);
  }
};
var sha2562 = (value) => (0, import_node_crypto6.createHash)("sha256").update(value).digest("hex");
var TASK_ACTIONS = ["work.read", "attempt.preview", "attempt.read", "attempt.start", "task.write", "task.decide"];
var PHASE_ACTIONS = ["work.read", "plan.decide"];
var TASK_STATES_THAT_DELEGATE = ["pronto", "em-andamento"];
var INDETERMINATE_MESSAGE = "O envio terminou sem confirma\xE7\xE3o do executor. Reconcilie a tentativa antes de qualquer reenvio.";
var JOURNAL_ERRORS = {
  busy: "unavailable",
  cursor_expired: "cursor_expired",
  idempotency_mismatch: "idempotency_mismatch",
  not_found: "not_found",
  work_locked: "conflict",
  invalid_transition: "conflict",
  divergent_session: "conflict",
  delivery_conflict: "conflict",
  unsupported_runtime: "precondition_failed",
  corrupt: "precondition_failed",
  newer_schema: "precondition_failed",
  foreign_database: "precondition_failed",
  host_mismatch: "precondition_failed",
  migration_failed: "precondition_failed",
  legacy_unreadable: "precondition_failed"
};
function createHarnessService(deps) {
  const now = () => (deps.now ?? (() => /* @__PURE__ */ new Date()))();
  const identities = createIdentityRegistry({ configDir: deps.configDir, env: deps.env });
  const secret = deps.secret ?? (0, import_node_crypto6.randomBytes)(32);
  const tails = /* @__PURE__ */ new Map();
  function knownRoots(extra = []) {
    const roots = [deps.root(), (0, import_node_os2.homedir)(), ...extra];
    try {
      roots.push(resolveConfigDir(deps.configDir, deps.env));
    } catch {
    }
    return roots;
  }
  function safeText(text, max, extraRoots = []) {
    return clip2(cleanText(redactPaths(text, knownRoots(extraRoots))), max).text;
  }
  function instant(value) {
    if (typeof value !== "string") return null;
    const time = Date.parse(value);
    return Number.isFinite(time) ? new Date(time).toISOString() : null;
  }
  function deny(actor, action, projectId2) {
    const decision = authorize(actor, action, { projectId: projectId2 });
    throw new ServiceError("action_not_allowed", safeText(decision.allowed ? "a\xE7\xE3o recusada" : decision.message, 600), {
      action,
      reason: decision.allowed ? "unknown_action" : decision.reason
    });
  }
  function need(actor, action, projectId2) {
    if (!authorize(actor, action, { projectId: projectId2 }).allowed) deny(actor, action, projectId2);
  }
  const notFound = (what) => new ServiceError("not_found", `${what} n\xE3o encontrado.`);
  function journalError(error) {
    if (!(error instanceof JournalError)) return error;
    const code = JOURNAL_ERRORS[error.code];
    return new ServiceError(code, safeText(error.message, 600) || "O di\xE1rio n\xE3o p\xF4de continuar.", code === "precondition_failed" ? { reason: `journal_${error.code}` } : void 0);
  }
  function store(fn) {
    try {
      return withJournal({
        file: (0, import_node_path19.join)(resolveConfigDir(deps.configDir, deps.env), "harness", "journal.sqlite"),
        hostId: identities.hostId(),
        now,
        retention: readUserConfig(deps.configDir, deps.env).journalRetention
      }, fn);
    } catch (error) {
      throw journalError(error);
    }
  }
  function readableProjects(actor) {
    if (!actor.grants) return authorize(actor, "attempt.read").allowed ? null : [];
    return Object.keys(actor.grants).filter((id2) => authorize(actor, "attempt.read", { projectId: id2 }).allowed);
  }
  function encodeCursor(key2, tag) {
    return Buffer.from(JSON.stringify({ v: 1, f: tag, k: key2 }), "utf8").toString("base64url");
  }
  function decodeCursor(cursor2, tag) {
    try {
      const data = JSON.parse(Buffer.from(cursor2, "base64url").toString("utf8"));
      if (data.v === 1 && data.f === tag && typeof data.k === "string") return data.k;
    } catch {
    }
    throw new ServiceError("invalid_request", "O cursor n\xE3o vale para esta lista.", {
      issues: [{ path: "cursor", message: "cursor inv\xE1lido ou de outra consulta" }]
    });
  }
  function paginate(items, keyOf, query, tag) {
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const after = query.cursor === void 0 ? null : decodeCursor(query.cursor, tag);
    const ordered = items.map((item) => ({ item, key: keyOf(item) })).sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    const rest = after === null ? ordered : ordered.filter((entry) => entry.key > after);
    const slice = rest.slice(0, limit);
    const more = rest.length > slice.length;
    return { items: slice.map((entry) => entry.item), nextCursor: more ? encodeCursor(slice[slice.length - 1].key, tag) : null };
  }
  async function withLock(key2, fn) {
    const previous = tails.get(key2) ?? Promise.resolve();
    const run = previous.then(fn, fn);
    const tail = run.catch(() => void 0);
    tails.set(key2, tail);
    try {
      return await run;
    } finally {
      if (tails.get(key2) === tail) tails.delete(key2);
    }
  }
  function project(actor, id2) {
    const found = identities.locate(id2, deps.root());
    if (!found || !authorize(actor, "project.read", { projectId: id2 }).allowed) throw notFound("Projeto");
    return toProject(found);
  }
  function toProject(identity) {
    const name = identity.path.split(/[\\/]/).pop() ?? identity.id;
    return { id: identity.id, name, path: identity.path, kind: (0, import_node_fs21.existsSync)((0, import_node_path19.join)(identity.path, ".dev", "plans")) ? "builderdev" : "git" };
  }
  function summaryOf(actor, entry, identity) {
    return {
      id: identity.id,
      name: safeText(entry.name, 200) || "projeto",
      kind: entry.kind === "builderdev" ? "builderdev" : "git",
      lastActivity: instant(entry.lastActivity),
      allowedActions: allowedActions(actor, identity.id)
    };
  }
  function taskRevision(task) {
    return sha2562(JSON.stringify(task)).slice(0, 32);
  }
  function taskSummary(task) {
    return {
      ref: { kind: "task", taskId: task.id },
      title: safeText(task.title, 300) || task.id,
      status: task.status,
      owner: task.owner,
      revision: taskRevision(task),
      updatedAt: instant(task.updated)
    };
  }
  function phaseEntries(path) {
    const entries = listPlans(path).filter((entry) => entry.plan);
    if (!entries.length) return [];
    const log = readPlanLog(path);
    const active = readState(path);
    return entries.flatMap((entry) => {
      const planDigest = sha2562((0, import_node_fs21.readFileSync)((0, import_node_path19.join)(path, entry.path), "utf8"));
      return planStatusSafe(entry, log, active).phases.map((phase, index) => ({ plan: entry.id, index, phase, planDigest }));
    });
  }
  function phaseRevision(item) {
    const { phase, planDigest } = item;
    return sha2562(JSON.stringify([planDigest, phase.id, phase.status, phase.commits, phase.approvals, phase.blockedBy])).slice(0, 32);
  }
  function phaseSummary(item) {
    return {
      ref: { kind: "phase", planId: item.plan, phaseId: item.phase.id },
      title: safeText(item.phase.title, 300) || item.phase.id,
      status: item.phase.status,
      revision: phaseRevision(item),
      updatedAt: instant(item.phase.deliveredAt)
    };
  }
  function pilotFor(path, taskId2, projectId2) {
    return createPilot(taskId2, { cwd: path, configDir: deps.configDir, runner: deps.runner, now, projectId: projectId2 });
  }
  function delegationOf(actor, proj, task) {
    const blocked = (blockedBy, attempt2 = null) => ({ delegation: { eligible: false, blockedBy }, attempt: attempt2 });
    if (task.plan || task.owner !== "agente" || !TASK_STATES_THAT_DELEGATE.includes(task.status)) return blocked("not_eligible");
    let pilot;
    try {
      pilot = pilotFor(proj.path, task.id, proj.id);
    } catch {
      return blocked("harness_disabled");
    }
    let attempt = null;
    try {
      attempt = pilot.inspect();
    } catch {
      return blocked("attempt_unreadable");
    }
    if (attempt) return blocked("attempt_exists", attempt);
    if (!authorize(actor, "attempt.start", { projectId: proj.id }).allowed) return blocked("actor_not_allowed");
    return { delegation: { eligible: true }, attempt: null };
  }
  function loadTask(proj, id2) {
    try {
      return findTask(proj.path, id2);
    } catch (error) {
      if (error instanceof ProjectError) throw notFound("Tarefa");
      throw error;
    }
  }
  function mapPilotError(error, roots = [], reason) {
    if (error instanceof ServiceError) return error;
    if (error instanceof JournalError) return journalError(error);
    if (error instanceof ProjectError) {
      return new ServiceError("precondition_failed", safeText(error.message, 600, roots) || "A opera\xE7\xE3o n\xE3o p\xF4de continuar.", reason ? { reason } : void 0);
    }
    return new ServiceError("internal", "Erro interno ao falar com o executor.");
  }
  function confirmationFor(proj, taskId2, revision2, preview) {
    return (0, import_node_crypto6.createHmac)("sha256", secret).update(JSON.stringify([proj.id, taskId2, revision2, preview.head, preview.context, preview.profile.provider, preview.profile.model, sha2562(JSON.stringify(preview.profile))])).digest("hex");
  }
  function previewOf(proj, task) {
    let pilot;
    try {
      pilot = pilotFor(proj.path, task.id, proj.id);
    } catch (error) {
      throw mapPilotError(error, [proj.path], "harness_disabled");
    }
    let preview;
    try {
      preview = pilot.preview();
    } catch (error) {
      throw mapPilotError(error, [proj.path]);
    }
    if (cleanText(preview.context) !== preview.context) {
      throw new ServiceError("precondition_failed", "O contexto tem caracteres de controle e n\xE3o pode ser mostrado para confer\xEAncia.", { reason: "context_not_displayable" });
    }
    const revision2 = taskRevision(task);
    return { pilot, preview, revision: revision2, confirmation: confirmationFor(proj, task.id, revision2, preview) };
  }
  function replayOf(key2, digest2, held = false) {
    const found = store((journal) => journal.lookupCommand(key2, digest2));
    if (!found) return null;
    const { command, attempt } = found;
    if (command.outcome === "indeterminate") {
      throw new ServiceError("attempt_indeterminate", INDETERMINATE_MESSAGE, { attemptId: attempt.id }, true);
    }
    if (command.outcome === "pending" && !held) return null;
    if (command.outcome === "pending" || !attempt.session || attempt.work.kind !== "task") {
      throw new ServiceError("unavailable", "O envio desta chave ainda est\xE1 em andamento. Repita em instantes.", void 0, true);
    }
    return {
      status: 201,
      replayed: true,
      body: {
        attempt: {
          id: attempt.id,
          work: attempt.work,
          state: "iniciando",
          session: { ref: sessionRefOf(attempt.session) },
          observedAt: command.outcomeAt ?? attempt.updatedAt
        }
      }
    };
  }
  return {
    meta(actor) {
      return {
        protocol: { ...PROTOCOL },
        host: { id: identities.hostId() },
        server: { name: "builderdev", version: safeText(deps.version, 40) || "0" },
        capabilities: [...CAPABILITIES],
        actor: { kind: actor.kind, id: safeText(actor.id, 128) }
      };
    },
    async listProjects(actor, query) {
      const entries = (await deps.projects()).filter((entry) => entry.kind !== "sem-git");
      const identified = identities.resolveAll(entries.map((entry) => entry.path));
      const items = [];
      entries.forEach((entry, index) => {
        const identity = identified[index];
        if (identity && authorize(actor, "project.read", { projectId: identity.id }).allowed) items.push(summaryOf(actor, entry, identity));
      });
      return paginate(items, (item) => `${item.name.toLowerCase()}\0${item.id}`, query, "projects");
    },
    async listWork(actor, projectId2, query) {
      const proj = project(actor, projectId2);
      need(actor, "work.read", proj.id);
      const keyed = [];
      if (proj.kind === "builderdev") {
        if (query.kind !== "phase") {
          for (const task of listTasks(proj.path)) keyed.push({ key: `t\0${task.id}`, summary: taskSummary(task) });
        }
        if (query.kind !== "task") {
          for (const item of phaseEntries(proj.path)) {
            keyed.push({ key: `p\0${item.plan}\0${String(item.index).padStart(4, "0")}\0${item.phase.id}`, summary: phaseSummary(item) });
          }
        }
      }
      const result = paginate(keyed, (entry) => entry.key, query, `work:${query.kind ?? "all"}`);
      return { items: result.items.map((entry) => entry.summary), nextCursor: result.nextCursor };
    },
    async getWork(actor, projectId2, ref) {
      const proj = project(actor, projectId2);
      need(actor, "work.read", proj.id);
      if (proj.kind !== "builderdev") throw notFound("Trabalho");
      const allowed = allowedActions(actor, proj.id);
      if (ref.kind === "task") {
        const task = loadTask(proj, ref.taskId);
        const body = clip2(cleanText(task.body), 65536);
        return {
          ...taskSummary(task),
          body: body.text,
          bodyTruncated: body.truncated,
          plan: task.plan,
          tags: task.tags.map((tag) => safeText(tag, 60)).slice(0, 50),
          allowedActions: allowed.filter((action) => TASK_ACTIONS.includes(action)),
          ...delegationOf(actor, proj, task)
        };
      }
      let found;
      try {
        findPhase(findPlan(proj.path, ref.planId), ref.phaseId);
        found = phaseEntries(proj.path).find((item) => item.plan === ref.planId && item.phase.id === ref.phaseId);
      } catch (error) {
        if (!(error instanceof ProjectError)) throw error;
      }
      if (!found) throw notFound("Trabalho");
      return {
        ...phaseSummary(found),
        body: "",
        bodyTruncated: false,
        tags: [],
        needs: found.phase.dependsOn.map((need2) => safeText(need2, 80)).slice(0, 50),
        gates: found.phase.gates.map((gate) => safeText(String(gate), 40)).slice(0, 20),
        allowedActions: allowed.filter((action) => PHASE_ACTIONS.includes(action)),
        delegation: { eligible: false, blockedBy: "unsupported_work" },
        attempt: null
      };
    },
    async previewAttempt(actor, projectId2, taskId2) {
      const proj = project(actor, projectId2);
      need(actor, "attempt.preview", proj.id);
      const task = loadTask(proj, taskId2);
      const { preview, revision: revision2, confirmation: confirmation2 } = previewOf(proj, task);
      return {
        work: { kind: "task", taskId: task.id },
        revision: revision2,
        baseCommit: preview.head,
        executor: { name: "t3-code", version: T3_VERSION },
        target: { provider: preview.profile.provider, model: preview.profile.model },
        context: { text: preview.context, bytes: Buffer.byteLength(preview.context) },
        confirmation: confirmation2
      };
    },
    async startAttempt(actor, projectId2, taskId2, command) {
      const proj = project(actor, projectId2);
      need(actor, "attempt.start", proj.id);
      loadTask(proj, taskId2);
      const key2 = commandKey(actor.id, proj.id, "attempt.start", command.meta.idempotencyKey);
      const digest2 = sha2562(JSON.stringify([proj.id, taskId2, command.meta.expectedRevision ?? null, command.confirmation]));
      const replay2 = replayOf(key2, digest2);
      if (replay2) return replay2;
      return withLock(`${proj.id}\0${taskId2}`, async () => {
        const concurrent = replayOf(key2, digest2, true);
        if (concurrent) return concurrent;
        const task = loadTask(proj, taskId2);
        const current = taskRevision(task);
        if (command.meta.expectedRevision !== void 0 && command.meta.expectedRevision !== current) {
          throw new ServiceError("stale_revision", "A tarefa mudou depois que voc\xEA a viu. Confira a vers\xE3o atual.", {
            expectedRevision: command.meta.expectedRevision,
            currentRevision: current
          });
        }
        const { pilot, preview, confirmation: confirmation2 } = previewOf(proj, task);
        const received = Buffer.from(command.confirmation);
        const expected = Buffer.from(confirmation2);
        if (received.length !== expected.length || !(0, import_node_crypto6.timingSafeEqual)(received, expected)) {
          throw new ServiceError("conflict", "O destino ou o contexto mudou depois da pr\xE9via. Confira a nova pr\xE9via.", { reason: "preview_changed" });
        }
        try {
          const started = await pilot.start(preview, { key: key2, digest: digest2, requestId: command.meta.requestId });
          const body = {
            attempt: {
              id: started.id,
              work: { kind: "task", taskId: task.id },
              state: "iniciando",
              session: { ref: sessionRefOf(started.session) },
              observedAt: started.at
            }
          };
          return { status: 201, body, replayed: false };
        } catch (error) {
          let linked = null;
          try {
            linked = pilot.inspect();
          } catch {
          }
          if (linked && !linked.linked) {
            throw new ServiceError("attempt_indeterminate", INDETERMINATE_MESSAGE, { attemptId: linked.id });
          }
          throw mapPilotError(error, [proj.path]);
        }
      });
    },
    /** Tentativas visíveis ao ator, com o cursor de eventos do mesmo instante. Páginas por identificador. */
    async snapshot(actor, query) {
      const projects = readableProjects(actor);
      const limit = query.limit ?? DEFAULT_PAGE_SIZE;
      const after = query.cursor === void 0 ? void 0 : decodeCursor(query.cursor, "snapshot");
      const page2 = store((journal) => journal.snapshot({ limit, after, projects }));
      return {
        asOf: encodeEventCursor(identities.hostId(), page2.head),
        items: page2.items.map(toRecord),
        nextCursor: page2.next === null ? null : encodeCursor(page2.next, "snapshot")
      };
    },
    /** Eventos depois do cursor. Cursor de outro host, vencido ou adiante do diário: `cursor_expired`. */
    async events(actor, query) {
      const projects = readableProjects(actor);
      const host = identities.hostId();
      let after;
      if (query.after !== void 0) {
        const decoded2 = decodeEventCursor(query.after);
        if (!decoded2) {
          throw new ServiceError("invalid_request", "Cursor inv\xE1lido.", { issues: [{ path: "after", message: "cursor de eventos inv\xE1lido" }] });
        }
        if (decoded2.host !== host) {
          throw new ServiceError("cursor_expired", "O cursor \xE9 de outro host. Recomece pelo snapshot.", { reason: "other_host" });
        }
        after = decoded2.seq;
      }
      const page2 = store((journal) => journal.events({ after, limit: query.limit ?? DEFAULT_PAGE_SIZE, projects }));
      return { items: page2.items, cursor: encodeEventCursor(host, page2.cursor), hasMore: page2.hasMore };
    },
    async getAttempt(actor, projectId2, taskId2, attemptId2) {
      const proj = project(actor, projectId2);
      need(actor, "attempt.read", proj.id);
      const task = loadTask(proj, taskId2);
      let pilot;
      try {
        pilot = pilotFor(proj.path, task.id, proj.id);
      } catch (error) {
        throw mapPilotError(error, [proj.path]);
      }
      let status;
      try {
        if (!pilot.inspect()) throw notFound("Tentativa");
        status = await pilot.status();
      } catch (error) {
        if (error instanceof ServiceError) throw error;
        throw mapPilotError(error, [proj.path]);
      }
      if (status.id !== attemptId2) throw notFound("Tentativa");
      const state = status.state;
      const attempt = {
        id: status.id,
        work: { kind: "task", taskId: task.id },
        state,
        session: "session" in status && status.session ? { ref: sessionRefOf(status.session) } : null,
        observedAt: now().toISOString()
      };
      const text = "result" in status && typeof status.result === "string" ? status.result : void 0;
      if (status.state === "consulta-indisponivel") {
        attempt.notice = safeText(text ?? "A consulta ao executor n\xE3o respondeu.", 500, [proj.path]);
      } else if (status.state === "indeterminada") {
        attempt.notice = INDETERMINATE_MESSAGE;
      } else if (text) {
        const clipped = clip2(cleanText(redactPaths(text, knownRoots([proj.path]))), 8e3);
        attempt.result = { text: clipped.text, truncated: clipped.truncated };
      }
      return { attempt };
    }
  };
}

// src/dashboard/server.ts
init_find();

// src/dashboard/api-v1.ts
var import_node_crypto7 = require("node:crypto");
var isV1Path = (pathname) => pathname === API_BASE || pathname.startsWith(`${API_BASE}/`);
var COMMAND_MAX = 8 * 1024;
var seg = "([^/]+)";
var route = (pattern) => new RegExp(`^${API_BASE}${pattern}/?$`);
function issuesOf(issues) {
  return issues.slice(0, 20).map(({ path, message }) => ({ path: path.slice(0, 200), message: message.slice(0, 300) }));
}
function invalid(what, issues) {
  return new ServiceError("invalid_request", `${what} inv\xE1lido.`, { issues: issuesOf(issues) });
}
function decoded(raw, schema) {
  let value;
  try {
    value = raw === void 0 ? void 0 : decodeURIComponent(raw);
  } catch {
  }
  const checked2 = parse(schema, value);
  if (!checked2.ok) throw new ServiceError("not_found", "Recurso n\xE3o encontrado.");
  return checked2.value;
}
function queryObject(query, keys) {
  const out = {};
  for (const key2 of keys) {
    const value = query.get(key2);
    if (value === null) continue;
    out[key2] = key2 === "limit" && /^\d{1,4}$/.test(value) ? Number(value) : value;
  }
  return out;
}
function checked(schema, value, what) {
  const result = parse(schema, value);
  if (!result.ok) throw invalid(what, result.issues);
  return result.value;
}
var routes = [
  {
    pattern: route(""),
    handlers: { GET: async (_p, { actor, ctx }) => ({ status: 200, body: ctx.service.meta(actor), schema: metaResponse }) }
  },
  {
    pattern: route("/snapshot"),
    handlers: {
      GET: async (_p, { actor, ctx, query }) => {
        const params = checked(pageQuery, queryObject(query, ["limit", "cursor"]), "Par\xE2metro");
        return { status: 200, body: await ctx.service.snapshot(actor, params), schema: snapshotPage };
      }
    }
  },
  {
    pattern: route("/events"),
    handlers: {
      GET: async (_p, { actor, ctx, query }) => {
        const params = checked(eventsQuery, queryObject(query, ["limit", "after"]), "Par\xE2metro");
        return { status: 200, body: await ctx.service.events(actor, params), schema: eventsResponse };
      }
    }
  },
  {
    pattern: route("/projects"),
    handlers: {
      GET: async (_p, { actor, ctx, query }) => {
        const params = checked(pageQuery, queryObject(query, ["limit", "cursor"]), "Par\xE2metro");
        return { status: 200, body: await ctx.service.listProjects(actor, params), schema: projectPage };
      }
    }
  },
  {
    pattern: route(`/projects/${seg}/work`),
    handlers: {
      GET: async ([project], { actor, ctx, query }) => {
        const params = checked(workQuery, queryObject(query, ["limit", "cursor", "kind"]), "Par\xE2metro");
        return { status: 200, body: await ctx.service.listWork(actor, decoded(project, projectId), params), schema: workPage };
      }
    }
  },
  {
    pattern: route(`/projects/${seg}/work/tasks/${seg}`),
    handlers: {
      GET: async ([project, task], { actor, ctx }) => {
        const ref = { kind: "task", taskId: decoded(task, taskId) };
        return { status: 200, body: { work: await ctx.service.getWork(actor, decoded(project, projectId), ref) }, schema: workResponse };
      }
    }
  },
  {
    pattern: route(`/projects/${seg}/work/phases/${seg}/${seg}`),
    handlers: {
      GET: async ([project, plan, phase], { actor, ctx }) => {
        const ref = { kind: "phase", planId: decoded(plan, planId), phaseId: decoded(phase, phaseId) };
        return { status: 200, body: { work: await ctx.service.getWork(actor, decoded(project, projectId), ref) }, schema: workResponse };
      }
    }
  },
  {
    pattern: route(`/projects/${seg}/work/tasks/${seg}/attempt-preview`),
    handlers: {
      GET: async ([project, task], { actor, ctx }) => ({
        status: 200,
        body: { preview: await ctx.service.previewAttempt(actor, decoded(project, projectId), decoded(task, taskId)) },
        schema: attemptPreviewResponse
      })
    }
  },
  {
    pattern: route(`/projects/${seg}/work/tasks/${seg}/attempts`),
    handlers: {
      POST: async ([project, task], call) => {
        const { actor, ctx, req } = call;
        const type = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
        if (type !== "application/json") {
          throw new ServiceError("invalid_request", "Envie o comando como application/json.", {
            issues: [{ path: "content-type", message: "use application/json" }]
          });
        }
        let raw;
        try {
          raw = await ctx.readJson(req, COMMAND_MAX);
        } catch (error) {
          if (error.status === 413) throw new ServiceError("payload_too_large", "O comando passou do tamanho permitido.");
          throw new ServiceError("invalid_request", "O corpo n\xE3o \xE9 JSON v\xE1lido.");
        }
        const command = checked(startAttemptCommand, raw, "Comando");
        call.requestId = command.meta.requestId;
        const outcome = await ctx.service.startAttempt(actor, decoded(project, projectId), decoded(task, taskId), command);
        return {
          status: outcome.status,
          body: outcome.body,
          schema: attemptResponse,
          headers: outcome.replayed ? { [REPLAYED_HEADER]: "true" } : void 0
        };
      }
    }
  },
  {
    pattern: route(`/projects/${seg}/work/tasks/${seg}/attempts/${seg}`),
    handlers: {
      GET: async ([project, task, attempt], { actor, ctx }) => ({
        status: 200,
        body: await ctx.service.getAttempt(actor, decoded(project, projectId), decoded(task, taskId), decoded(attempt, attemptId)),
        schema: attemptResponse
      })
    }
  }
];
async function handleV1(req, res, pathname, search, ctx) {
  const header = req.headers[REQUEST_ID_HEADER];
  const offered = parse(requestId, typeof header === "string" ? header : void 0);
  const call = {
    actor: void 0,
    req,
    query: new URLSearchParams(search),
    ctx,
    requestId: offered.ok ? offered.value : (0, import_node_crypto7.randomUUID)()
  };
  const send2 = (status, body, extra = {}) => ctx.send(res, status, JSON.stringify(body), {
    [REQUEST_ID_HEADER]: call.requestId,
    [PROTOCOL_HEADER]: formatVersion(PROTOCOL),
    ...extra
  });
  const fail = (error) => send2(
    error.status,
    {
      error: {
        code: error.code,
        message: error.message,
        requestId: call.requestId,
        retryable: error.retryable,
        ...error.details ? { details: error.details } : {}
      }
    },
    error.replayed ? { [REPLAYED_HEADER]: "true" } : {}
  );
  try {
    const actor = ctx.authenticate(req);
    if (!actor) throw new ServiceError("unauthenticated", "Credenciais ausentes ou inv\xE1lidas.");
    call.actor = actor;
    const origin = req.headers.origin;
    if (req.method === "POST" ? origin !== ctx.origin : origin !== void 0 && origin !== ctx.origin) {
      throw new ServiceError("forbidden", "Origem n\xE3o permitida.");
    }
    const declared = req.headers[PROTOCOL_HEADER];
    const client = declared === void 0 ? { major: PROTOCOL.major, minor: PROTOCOL.minClientMinor } : parseVersion(declared);
    if (!client) throw invalid("Cabe\xE7alho de protocolo", [{ path: PROTOCOL_HEADER, message: "use o formato <major>.<minor>" }]);
    if (!negotiate(client, PROTOCOL).ok) {
      throw new ServiceError("protocol_incompatible", "Este host n\xE3o atende a vers\xE3o do protocolo do cliente.", {
        supported: { major: PROTOCOL.major, minMinor: PROTOCOL.minClientMinor, maxMinor: PROTOCOL.minor }
      });
    }
    let matched = null;
    for (const { pattern, handlers } of routes) {
      const match = pattern.exec(pathname);
      if (match) {
        matched = { handlers, params: match.slice(1) };
        break;
      }
    }
    if (!matched) throw new ServiceError("not_found", "Rota desconhecida.");
    const handler = req.method === "GET" ? matched.handlers.GET : req.method === "POST" ? matched.handlers.POST : void 0;
    if (!handler) {
      throw Object.assign(new ServiceError("method_not_allowed", "M\xE9todo n\xE3o permitido nesta rota."), {
        allow: Object.keys(matched.handlers).join(", ")
      });
    }
    const reply = await handler(matched.params, call);
    const valid = parse(reply.schema, reply.body);
    if (!valid.ok) {
      process.stderr.write(`builderdev: resposta fora do contrato em ${pathname}: ${valid.issues.map((i) => i.path).join(", ")}
`);
      throw new ServiceError("internal", "Erro interno.");
    }
    send2(reply.status, valid.value, reply.headers);
  } catch (error) {
    if (error instanceof ServiceError) {
      const allow = error.allow;
      if (allow) res.setHeader("Allow", allow);
      return fail(error);
    }
    process.stderr.write(`builderdev: erro interno em ${pathname}: ${error.message}
`);
    fail(new ServiceError("internal", "Erro interno."));
  }
}

// src/dashboard/builderdev.ts
var import_node_fs24 = require("node:fs");
var import_node_path22 = require("node:path");
init_log();

// src/hooks/common.ts
init_find();
var METRICS_FILE = ".dev/.local/metrics.jsonl";
function textList(value) {
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  return Array.isArray(value) ? value.filter((v) => typeof v === "string" && v.trim() !== "").map((v) => v.trim()) : [];
}

// src/dashboard/builderdev.ts
init_schema();

// src/plan/checklist.ts
var ITEM = /^ {0,1}[-*+][ \t]+(.*)$/;
var OWNER = /^\((auto|humano)\)[ \t]*/i;
function checklistItems(md) {
  const items = [];
  for (const line of md.split(/\r?\n/)) {
    const m = ITEM.exec(line);
    if (m) {
      const owner = OWNER.exec(m[1]);
      items.push({ owner: owner ? owner[1].toLowerCase() : "humano", text: m[1].slice(owner?.[0].length ?? 0).trim() });
    } else if (items.length && /^\s+\S/.test(line)) {
      const last = items[items.length - 1];
      last.text = `${last.text}
${line.trim()}`;
    }
  }
  return items;
}
function humanChecks(plan, phaseId2) {
  const md = visualValidation(plan, phaseId2);
  return md === null ? 0 : checklistItems(md).filter((i) => i.owner === "humano").length;
}
function visualValidation(plan, phaseId2) {
  const body = plan.bodyPhases.find((b) => b.id === phaseId2);
  const section = body && findSection(body.sections, "valida\xE7\xE3o visual");
  if (!section) return null;
  return plan.lines.slice(section.line, section.endLine).join("\n").replace(/<!--[\s\S]*?-->/g, "");
}
function findSection(sections, title) {
  for (const s of sections) {
    if (s.title.trim().toLowerCase() === title) return s;
    const child2 = findSection(s.children, title);
    if (child2) return child2;
  }
  return void 0;
}

// src/dashboard/builderdev.ts
init_find();
init_gates();

// src/plan/next.ts
var DAY_MS2 = 24 * 60 * 60 * 1e3;
var PRIORITY_RANK = { alta: 0, media: 1, baixa: 2 };
var dayIndex = (day) => Date.parse(`${day}T00:00:00Z`) / DAY_MS2;
var daysBetween = (from, to) => Math.round(dayIndex(to) - dayIndex(from));
function nextPlans(plans, statuses) {
  return plans.map((plan, i) => ({ ...plan, title: statuses[i].title, priority: statuses[i].priority }));
}
function nextPhases(plans, pace, active, now) {
  const today = localDay(now);
  const out = [];
  for (const plan of plans) {
    const phase = plan.phases.find((p) => p.status === "ativa") ?? plan.phases.find((p) => p.status === "pendente" && !p.blockedBy.length);
    if (!phase) continue;
    const { forecast: forecast2, deadline } = outlook(plan, pace, active, now);
    out.push({
      plan: plan.id,
      phase: phase.id,
      title: phase.title,
      priority: plan.priority,
      target: plan.target,
      deadline,
      active: phase.status === "ativa",
      created: plan.created,
      slackDays: plan.target === null ? null : daysBetween(forecast2 ? localDay(new Date(forecast2)) : today, plan.target)
    });
  }
  return out.sort(compareNext);
}
var URGENCY = { atrasado: 0, "em-risco": 1 };
function compareNext(a, b) {
  const urgency = (n) => URGENCY[n.deadline] ?? 2;
  const priority = (n) => n.priority ? PRIORITY_RANK[n.priority] : 3;
  const slack = (n) => n.slackDays ?? Number.POSITIVE_INFINITY;
  const created = (n) => n.created ?? "\uFFFF";
  return Number(b.active) - Number(a.active) || urgency(a) - urgency(b) || priority(a) - priority(b) || (slack(a) === slack(b) ? 0 : slack(a) < slack(b) ? -1 : 1) || created(a).localeCompare(created(b));
}

// src/plan/scope.ts
init_log();
var IGNORED_DIRS = [".dev/", "dist/"];
var normalize2 = (path) => path.trim().replace(/\\/g, "/").replace(/^\.\//, "");
function outOfScope(files, changed, { ignoreCase = process.platform === "win32" } = {}) {
  const fold2 = (path) => ignoreCase ? normalize2(path).toLowerCase() : normalize2(path);
  const items = files.map(fold2).filter(Boolean);
  if (!items.length) return [];
  const folders2 = items.filter((item) => item.endsWith("/"));
  const exact = new Set(items.filter((item) => !item.endsWith("/")));
  const out = /* @__PURE__ */ new Set();
  for (const path of changed) {
    const key2 = fold2(path);
    if (!key2 || IGNORED_DIRS.some((dir) => key2.startsWith(dir))) continue;
    if (exact.has(key2) || folders2.some((dir) => key2.startsWith(dir))) continue;
    out.add(normalize2(path));
  }
  return [...out];
}
function changedFiles(cwd) {
  let out;
  try {
    out = git(["status", "--porcelain=v1", "-z", "--untracked-files=all"], cwd);
  } catch {
    return [];
  }
  const tokens = out.split("\0");
  const paths = [];
  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i];
    if (entry.length < 4) continue;
    const code = entry.slice(0, 2);
    if (code === "!!") continue;
    paths.push(entry.slice(3));
    if (code.includes("R") || code.includes("C")) i++;
  }
  return [...new Set(paths)];
}

// src/dashboard/builderdev.ts
init_sync();

// src/project-meta.ts
var import_node_crypto8 = require("node:crypto");
var import_node_fs23 = require("node:fs");
var import_node_path21 = require("node:path");
init_find();
var PROJECT_PRIORITIES = ["foco", "ativo", "proximo", "pausado", "arquivado"];
var APETITE_MIN = 1;
var APETITE_MAX = 52;
var ProjectMetaError = class extends ProjectError {
  constructor(message) {
    super(message);
    this.name = "ProjectMetaError";
  }
};
function defaultProjectMeta() {
  return {
    projectPriority: "ativo",
    goal: null,
    apetite: null,
    startedAt: null
  };
}
function isProjectPriority(value) {
  return typeof value === "string" && PROJECT_PRIORITIES.includes(value);
}
function isValidApetite(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= APETITE_MIN && value <= APETITE_MAX;
}
function normalizeProjectMeta(raw) {
  const meta = defaultProjectMeta();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return meta;
  const data = raw;
  if (isProjectPriority(data.projectPriority)) meta.projectPriority = data.projectPriority;
  if (typeof data.goal === "string" && data.goal.trim()) meta.goal = data.goal.trim();
  if (isValidApetite(data.apetite)) meta.apetite = data.apetite;
  const started = planDate(data.startedAt);
  if (started !== null) meta.startedAt = started;
  return meta;
}
function readProjectMeta(root) {
  const file = (0, import_node_path21.join)(root, ".dev", "builderdev.json");
  if (!(0, import_node_fs23.existsSync)(file)) return defaultProjectMeta();
  try {
    const raw = JSON.parse((0, import_node_fs23.readFileSync)(file, "utf8").replace(/^\uFEFF/, ""));
    return normalizeProjectMeta(raw);
  } catch {
    return defaultProjectMeta();
  }
}
function writeProjectMeta(root, patch) {
  const validated = {};
  if ("projectPriority" in patch && patch.projectPriority !== void 0) {
    if (!isProjectPriority(patch.projectPriority)) {
      throw new ProjectMetaError(`projectPriority inv\xE1lido: use ${PROJECT_PRIORITIES.join(", ")}`);
    }
    validated.projectPriority = patch.projectPriority;
  }
  if ("goal" in patch && patch.goal !== void 0) {
    if (patch.goal === null) {
      validated.goal = null;
    } else if (typeof patch.goal === "string") {
      validated.goal = patch.goal.trim() || null;
    } else {
      throw new ProjectMetaError("goal deve ser texto ou null");
    }
  }
  if ("apetite" in patch && patch.apetite !== void 0) {
    if (patch.apetite === null) {
      validated.apetite = null;
    } else if (isValidApetite(patch.apetite)) {
      validated.apetite = patch.apetite;
    } else {
      throw new ProjectMetaError(`apetite deve ser um inteiro entre ${APETITE_MIN} e ${APETITE_MAX}, ou null`);
    }
  }
  if ("startedAt" in patch && patch.startedAt !== void 0) {
    if (patch.startedAt === null) {
      validated.startedAt = null;
    } else if (typeof patch.startedAt === "string") {
      const valid = planDate(patch.startedAt);
      if (valid === null || patch.startedAt.trim() !== valid) {
        throw new ProjectMetaError("startedAt deve ser uma data v\xE1lida AAAA-MM-DD ou null");
      }
      validated.startedAt = valid;
    } else {
      throw new ProjectMetaError("startedAt deve ser texto AAAA-MM-DD ou null");
    }
  }
  const file = (0, import_node_path21.join)(root, ".dev", "builderdev.json");
  let base;
  if ((0, import_node_fs23.existsSync)(file)) {
    let parsed;
    try {
      parsed = JSON.parse((0, import_node_fs23.readFileSync)(file, "utf8").replace(/^\uFEFF/, ""));
    } catch {
      throw new ProjectMetaError(".dev/builderdev.json cont\xE9m JSON inv\xE1lido");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new ProjectMetaError(".dev/builderdev.json deve ser um objeto JSON");
    }
    base = { ...parsed };
  } else {
    base = { version: null, synced: "", managed: {} };
  }
  const next = { ...base };
  for (const [key2, value] of Object.entries(validated)) {
    if (value !== void 0) next[key2] = value;
  }
  const ordered = {};
  for (const key2 of Object.keys(next)) {
    if (key2 !== "managed") ordered[key2] = next[key2];
  }
  if ("managed" in next) ordered.managed = next.managed;
  const dir = (0, import_node_path21.dirname)(file);
  (0, import_node_fs23.mkdirSync)(dir, { recursive: true });
  const tmp = (0, import_node_path21.join)(dir, `.builderdev-${process.pid}-${(0, import_node_crypto8.randomBytes)(6).toString("hex")}.tmp`);
  try {
    (0, import_node_fs23.writeFileSync)(tmp, `${JSON.stringify(ordered, null, 2)}
`, "utf8");
    (0, import_node_fs23.renameSync)(tmp, file);
  } catch (err) {
    (0, import_node_fs23.rmSync)(tmp, { force: true });
    throw err;
  }
  return normalizeProjectMeta(ordered);
}

// src/dashboard/portfolio.ts
var DAY_MS3 = 24 * 60 * 60 * 1e3;
var PARADO_DIAS = 5;
function daysBetweenCalendar(fromDay, toDay) {
  const a = Date.parse(`${fromDay}T00:00:00Z`);
  const b = Date.parse(`${toDay}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / DAY_MS3);
}
function idleDaysOf(lastActivity, now) {
  if (!lastActivity) return 0;
  const last = Date.parse(lastActivity);
  if (!Number.isFinite(last)) return 0;
  return Math.max(0, Math.floor((now.getTime() - last) / DAY_MS3));
}
function pickPlan(plans, currentPlan) {
  if (currentPlan) {
    const found = plans.find((p) => p.id === currentPlan);
    if (found) return found;
  }
  return plans.find((p) => !p.error && p.total > 0) ?? plans[0] ?? null;
}
function forecastDeltaDays(plan, now) {
  if (!plan || plan.error || !plan.target) return null;
  const target = planDate(plan.target);
  if (!target) return null;
  if (plan.forecast) {
    const forecastMs = Date.parse(plan.forecast);
    if (Number.isFinite(forecastMs)) {
      return daysBetweenCalendar(target, localDay(new Date(forecastMs)));
    }
  }
  const today = localDay(now);
  if (plan.deadline === "atrasado" || today > target) {
    return daysBetweenCalendar(target, today);
  }
  return null;
}
function deriveProjectHealth({
  projectPriority,
  plans,
  currentPlan,
  lastActivity,
  now = /* @__PURE__ */ new Date()
}) {
  if (projectPriority === "arquivado") {
    return { kind: "arquivado", label: "Arquivado", tone: "", days: null };
  }
  const plan = pickPlan(plans, currentPlan);
  const allConcluded = plan !== null && !plan.error && (plan.phases.length > 0 && plan.phases.every((p) => p.status === "concluida") || plan.total > 0 && plan.done === plan.total);
  if (allConcluded) {
    return { kind: "entregue", label: "Marco entregue", tone: "ok", days: null };
  }
  const idleDays = idleDaysOf(lastActivity, now);
  if (projectPriority === "pausado") {
    return { kind: "pausado", label: `Pausado h\xE1 ${idleDays} d`, tone: "", days: idleDays };
  }
  if (projectPriority === "proximo") {
    return { kind: "fila", label: "Na fila", tone: "", days: null };
  }
  const delta = forecastDeltaDays(plan, now);
  if (delta !== null && delta > 0) {
    return { kind: "atrasado", label: `Atrasado +${delta} d`, tone: "r", days: delta };
  }
  if (idleDays >= PARADO_DIAS) {
    return { kind: "parado", label: `Parado h\xE1 ${idleDays} d`, tone: "w", days: idleDays };
  }
  if (delta === 0) {
    return { kind: "limite", label: "No limite", tone: "w", days: 0 };
  }
  if (delta !== null && delta < 0) {
    return { kind: "prazo", label: "No prazo", tone: "ok", days: delta };
  }
  if (plan && !plan.error && plan.target && planDate(plan.target)) {
    return { kind: "semhistorico", label: "Meta definida \xB7 sem hist\xF3rico", tone: "", days: null };
  }
  return { kind: "semmeta", label: "Sem meta", tone: "", days: null };
}
function deriveProjectAppetite({
  projectPriority,
  startedAt,
  apetite,
  now = /* @__PURE__ */ new Date()
}) {
  if (projectPriority === "pausado" || projectPriority === "arquivado") return null;
  if (!startedAt || apetite === null || apetite === void 0 || apetite <= 0) return null;
  const validStart = planDate(startedAt);
  if (!validStart) return null;
  const days = daysBetweenCalendar(validStart, localDay(now));
  if (days === null) return null;
  const usedWeeks = Math.max(0, days / 7);
  return {
    usedWeeks,
    totalWeeks: apetite,
    over: usedWeeks > apetite
  };
}

// src/dashboard/builderdev.ts
var METRICS_TAIL_BYTES = 64 * 1024;
var NEXT_PER_PROJECT = 3;
function builderdevInfo(dir, now = /* @__PURE__ */ new Date(), head, gitChanged) {
  const cachedHistory = head ? historyFor(dir, head) : null;
  const log = cachedHistory ? { ...cachedHistory.log, approvalSince: readApprovalSince(dir) } : readPlanLog(dir);
  const { steps, dates } = log;
  const state = readState(dir);
  const entries = cachedPlans(dir);
  const statuses = entries.map((entry) => planStatusSafe(entry, log, state));
  const pacePlans = entries.map((entry, i) => pacePlan(entry, statuses[i]));
  const { pace } = readPace(dir, pacePlans, dates);
  const plans = entries.map((entry, i) => {
    const lintErrors = countLintErrors((0, import_node_path22.join)(dir, entry.path));
    const created = createdOf(entry.plan?.frontmatter.created);
    const status = statuses[i];
    const { forecast: forecast2, deadline } = outlook(pacePlans[i], pace, state, now);
    const phases = status.phases.map((p) => ({ id: p.id, title: p.title, status: p.status, blockedBy: p.blockedBy }));
    const stepDates = [...steps].filter(([ref]) => ref.startsWith(`${entry.id}/`)).flatMap(([, hashes]) => hashes.map((hash) => Date.parse(dates.get(hash) ?? ""))).filter(Number.isFinite);
    const counts = { concluida: 0, ativa: 0, entregue: 0, bloqueada: 0, pendente: 0 };
    for (const p of phases) counts[p.status]++;
    return {
      id: entry.id,
      title: status.title,
      created,
      priority: status.priority,
      target: status.target,
      forecast: forecast2,
      deadline,
      lastStep: stepDates.length ? new Date(Math.max(...stepDates)).toISOString() : null,
      phases,
      done: counts.concluida,
      total: phases.length,
      counts,
      lintErrors,
      error: status.error ?? null
    };
  });
  const active = state ? activePhase(state, plans) : null;
  const currentPlan = pickCurrentPlan(plans, active);
  const next = nextPhases(nextPlans(pacePlans, statuses), pace, state, now).slice(0, NEXT_PER_PROJECT);
  const awaiting = statuses.flatMap((s, i) => {
    const plan = entries[i].plan;
    return s.phases.filter((p) => p.status === "entregue").map((p) => ({ plan: s.id, phase: p.id, title: p.title, deliveredAt: p.deliveredAt ?? "", deliveryCommit: p.commits[0], humanChecks: plan ? humanChecks(plan, p.id) : 0 }));
  }).sort((a, b) => (Date.parse(a.deliveredAt) || 0) - (Date.parse(b.deliveredAt) || 0));
  const audited = statuses.flatMap((s) => s.phases.filter((p) => isDelivered(p) && p.gates.length).map((p) => ({ ref: `${s.id}/${p.id}`, gates: p.gates, commit: p.commits[0] })));
  const notes = cachedNotesFor(dir, audited.map(({ commit }) => commit), cachedHistory);
  const auditGaps = audited.flatMap(({ ref, gates, commit }) => {
    const missing = missingGateAudits(gates, notes.get(commit)?.audit);
    return missing.length ? [{ ref, gates: missing }] : [];
  });
  const meta = readProjectMeta(dir);
  const { tasks } = loadTasks(dir);
  const planActivity = plans.map((p) => p.lastStep).filter((d) => Boolean(d)).sort().at(-1) ?? null;
  const health = deriveProjectHealth({
    projectPriority: meta.projectPriority,
    plans,
    currentPlan,
    lastActivity: planActivity,
    now
  });
  const appetite = deriveProjectAppetite({
    projectPriority: meta.projectPriority,
    startedAt: meta.startedAt,
    apetite: meta.apetite,
    now
  });
  return {
    plans,
    currentPlan,
    active,
    next,
    outOfScope: active?.status === "ativa" ? changesOutsideScope(dir, entries, active, gitChanged) : [],
    note: active?.status === "ativa" ? activeNote(dir, active) : null,
    lastVerify: active ? lastVerify(dir, `${active.plan}/${active.phase}`) : null,
    memory: memoryCounts(dir),
    sync: syncVersions(dir),
    pace,
    awaiting,
    auditGaps,
    lostTrailers: cachedHistory ? cachedHistory.lost : lostTrailers(dir, log),
    meta,
    health,
    appetite,
    tasks
  };
}
function changesOutsideScope(dir, entries, active, gitChanged) {
  const entry = entries.find((e) => e.id === active.plan);
  const phase = entry?.plan && planPhases(entry.plan).find((p) => p.id === active.phase);
  const files = phase ? textList(phase.yaml.data.files) : [];
  if (!files.length) return [];
  const changed = gitChanged && !gitChanged.hasUntrackedDir ? gitChanged.paths : changedFiles(dir);
  return outOfScope(files, changed);
}
function activeNote(dir, active) {
  const note = readResumeNote(dir, active.plan, active.phase);
  const headline = note && noteHeadline(note);
  return note && headline ? { headline, confidence: note.confidence } : null;
}
function syncVersions(dir) {
  const record2 = readSyncRecord(dir);
  return { project: record2?.version ?? null, plugin: currentPlugin().version, recorded: record2 !== null };
}
function pickCurrentPlan(plans, active) {
  if (active && active.status !== null) return active.plan;
  const usable = plans.filter((p) => !p.error && p.total > 0);
  const newest = (list2) => list2.reduce((best, p) => best && (best.created ?? "") > (p.created ?? "") ? best : p, null);
  return (newest(usable.filter((p) => p.done < p.total)) ?? newest(usable))?.id ?? null;
}
function activePhase(state, plans) {
  const phase = plans.find((p) => p.id === state.plan)?.phases.find((p) => p.id === state.phase);
  return {
    plan: state.plan,
    phase: state.phase,
    title: phase?.title ?? "",
    startedAt: state.startedAt,
    status: phase?.status ?? null,
    blockedBy: phase && phase.status !== "concluida" && phase.status !== "entregue" ? phase.blockedBy : []
  };
}
var cacheCounters = { plans: 0, lint: 0, history: 0 };
var historyCache = /* @__PURE__ */ new Map();
var historyDiskLoaded = false;
var historyDiskPath = "";
var historyDiskTimer = null;
function historyCacheFile() {
  try {
    return (0, import_node_path22.join)(resolveConfigDir(), "git-history-cache-v1.json");
  } catch {
    return null;
  }
}
function ensureHistoryDiskLoaded() {
  const file = historyCacheFile();
  if (!file || historyDiskLoaded && historyDiskPath === file) return;
  historyDiskLoaded = true;
  historyDiskPath = file;
  try {
    if (!(0, import_node_fs24.existsSync)(file)) return;
    const raw = JSON.parse((0, import_node_fs24.readFileSync)(file, "utf8"));
    if (!raw || typeof raw !== "object") return;
    for (const [k, v] of Object.entries(raw)) {
      if (!v || typeof v.stamp !== "string" || !v.log || historyCache.has(k)) continue;
      historyCache.set(k, {
        stamp: v.stamp,
        log: {
          steps: new Map(v.log.steps),
          approvals: new Map(v.log.approvals),
          dates: new Map(v.log.dates),
          order: new Map(v.log.order),
          elsewhere: new Map(v.log.elsewhere),
          approvalSince: v.log.approvalSince ?? null
        },
        lost: Array.isArray(v.lost) ? v.lost : [],
        notes: new Map(Array.isArray(v.notes) ? v.notes : [])
      });
    }
  } catch {
  }
}
function scheduleHistoryDiskSave() {
  const file = historyCacheFile();
  if (!file || historyDiskTimer) return;
  historyDiskTimer = setTimeout(() => {
    historyDiskTimer = null;
    try {
      (0, import_node_fs24.mkdirSync)((0, import_node_path22.dirname)(file), { recursive: true });
      const obj2 = {};
      for (const [k, v] of historyCache.entries()) {
        obj2[k] = {
          stamp: v.stamp,
          log: {
            steps: [...v.log.steps.entries()],
            approvals: [...v.log.approvals.entries()],
            dates: [...v.log.dates.entries()],
            order: [...v.log.order.entries()],
            elsewhere: [...v.log.elsewhere.entries()],
            approvalSince: v.log.approvalSince
          },
          lost: v.lost,
          notes: [...v.notes.entries()]
        };
      }
      (0, import_node_fs24.writeFileSync)(file, JSON.stringify(obj2), "utf8");
    } catch {
    }
  }, 400);
  historyDiskTimer.unref();
}
function cachedNotesFor(dir, hashes, cachedHistory) {
  if (!hashes.length) return /* @__PURE__ */ new Map();
  if (!cachedHistory) return notesFor(dir, hashes);
  const missing = [...new Set(hashes)].filter((h) => !cachedHistory.notes.has(h));
  if (missing.length) {
    const fetched = notesFor(dir, missing);
    for (const h of missing) cachedHistory.notes.set(h, fetched.get(h) ?? null);
    scheduleHistoryDiskSave();
  }
  const out = /* @__PURE__ */ new Map();
  for (const h of hashes) {
    const note = cachedHistory.notes.get(h);
    if (note) out.set(h, note);
  }
  return out;
}
function gitRepoStamp(root, includeIndex = false) {
  if (["GIT_REPLACE_REF_BASE", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_OBJECT_DIRECTORY", "GIT_GRAFT_FILE", "GIT_DIR", "GIT_COMMON_DIR", "GIT_WORK_TREE", "GIT_CONFIG"].some((key2) => process.env[key2])) return null;
  try {
    const dotgit = (0, import_node_path22.join)(root, ".git");
    const gitdir = (0, import_node_fs24.statSync)(dotgit).isDirectory() ? dotgit : (0, import_node_path22.resolve)(root, (0, import_node_fs24.readFileSync)(dotgit, "utf8").trim().replace(/^gitdir:\s*/i, ""));
    const commonFile = (0, import_node_path22.join)(gitdir, "commondir");
    const common = (0, import_node_fs24.existsSync)(commonFile) ? (0, import_node_path22.resolve)(gitdir, (0, import_node_fs24.readFileSync)(commonFile, "utf8").trim()) : gitdir;
    const stamps = [];
    const add = (path) => {
      if (!(0, import_node_fs24.existsSync)(path)) {
        stamps.push([path, "missing"]);
        return;
      }
      const st = (0, import_node_fs24.statSync)(path);
      stamps.push([path, `${st.mtimeMs}:${st.ctimeMs}:${st.size}`]);
      if (st.isDirectory()) for (const name of (0, import_node_fs24.readdirSync)(path).sort()) add((0, import_node_path22.join)(path, name));
    };
    const paths = [(0, import_node_path22.join)(gitdir, "HEAD"), (0, import_node_path22.join)(gitdir, "shallow"), (0, import_node_path22.join)(common, "shallow"), (0, import_node_path22.join)(common, "info", "grafts"), (0, import_node_path22.join)(common, "packed-refs"), (0, import_node_path22.join)(common, "refs", "heads"), (0, import_node_path22.join)(common, "refs", "replace")];
    if (includeIndex) paths.push((0, import_node_path22.join)(gitdir, "index"));
    for (const path of paths) add(path);
    return JSON.stringify([gitdir, common, stamps]);
  } catch {
    return null;
  }
}
function historyStamp(root, head) {
  const base = gitRepoStamp(root, false);
  return base ? `${head}:${base}` : null;
}
function historyFor(root, head) {
  ensureHistoryDiskLoaded();
  const stamp = historyStamp(root, head);
  if (!stamp) return null;
  const cached = historyCache.get(root);
  if (cached?.stamp === stamp) {
    cacheCounters.history++;
    return cached;
  }
  const log = readPlanLog(root);
  const lost = lostTrailers(root, log);
  const value = { stamp, log, lost, notes: /* @__PURE__ */ new Map() };
  if (historyCache.size >= 256) historyCache.delete(historyCache.keys().next().value);
  historyCache.set(root, value);
  scheduleHistoryDiskSave();
  return value;
}
var plansCache = /* @__PURE__ */ new Map();
var lintCache = /* @__PURE__ */ new Map();
function fileSignature(file) {
  const st = (0, import_node_fs24.statSync)(file);
  return `${st.mtimeMs}:${st.ctimeMs}:${st.size}`;
}
function cachedPlans(root) {
  const directory = (0, import_node_path22.join)(root, ".dev", "plans");
  try {
    const signature = JSON.stringify((0, import_node_fs24.readdirSync)(directory).filter((name) => name.endsWith(".md")).sort().map((name) => [name, fileSignature((0, import_node_path22.join)(directory, name))]));
    const cached = plansCache.get(root);
    if (cached?.signature === signature) {
      cacheCounters.plans++;
      return cached.entries;
    }
    const entries = listPlans(root);
    if (plansCache.size >= 256) plansCache.delete(plansCache.keys().next().value);
    plansCache.set(root, { signature, entries });
    return entries;
  } catch {
    plansCache.delete(root);
    return listPlans(root);
  }
}
function countLintErrors(file) {
  try {
    const signature = fileSignature(file);
    const cached = lintCache.get(file);
    if (cached?.signature === signature) {
      cacheCounters.lint++;
      return cached.count;
    }
    const count = lintPlanFile(file).filter((p) => p.severity === "erro").length;
    if (lintCache.size >= 2048) lintCache.delete(lintCache.keys().next().value);
    lintCache.set(file, { signature, count });
    return count;
  } catch {
    lintCache.delete(file);
    return 1;
  }
}
function createdOf(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === "string" && value.trim()) return value.trim();
  return null;
}
function lastVerifyMap(dir) {
  const out = /* @__PURE__ */ new Map();
  const lines = tailLines((0, import_node_path22.join)(dir, METRICS_FILE), METRICS_TAIL_BYTES);
  for (let i = lines.length - 1; i >= 0; i--) {
    let record2;
    try {
      record2 = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (!record2 || typeof record2 !== "object" || record2.evento !== "verify" || typeof record2.fase !== "string") continue;
    if (out.has(record2.fase)) continue;
    const result = record2.resultado;
    if (result !== "aprovado" && result !== "falhou" && result !== "sem-mudanca") continue;
    out.set(record2.fase, {
      result,
      at: typeof record2.ts === "string" ? record2.ts : "",
      command: typeof record2.comando === "string" ? record2.comando : null,
      durationMs: typeof record2.duracao_ms === "number" ? record2.duracao_ms : null,
      log: typeof record2.log === "string" ? record2.log : null
    });
  }
  return out;
}
function lastVerify(dir, ref) {
  return lastVerifyMap(dir).get(ref) ?? null;
}
function tailLines(file, bytes) {
  if (!(0, import_node_fs24.existsSync)(file)) return [];
  let fd;
  try {
    fd = (0, import_node_fs24.openSync)(file, "r");
    const size = (0, import_node_fs24.fstatSync)(fd).size;
    const start2 = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start2);
    const read2 = (0, import_node_fs24.readSync)(fd, buffer, 0, buffer.length, start2);
    const lines = buffer.subarray(0, read2).toString("utf8").split(/\r?\n/);
    if (start2 > 0) lines.shift();
    return lines.filter((l) => l.trim() !== "");
  } catch {
    return [];
  } finally {
    if (fd !== void 0) (0, import_node_fs24.closeSync)(fd);
  }
}
function memoryCounts(dir) {
  const bugFiles = listEntryFiles((0, import_node_path22.join)(dir, TRACK_DIRS.bug));
  let repeated = 0;
  for (const file of bugFiles) {
    try {
      const occurrences = readEntry(file).frontmatter.occurrences;
      if (typeof occurrences === "number" && occurrences > 1) repeated++;
    } catch {
    }
  }
  return { knowledge: listEntryFiles((0, import_node_path22.join)(dir, TRACK_DIRS.conhecimento)).length, bugs: bugFiles.length, repeated };
}

// src/dashboard/plan-view.ts
var import_node_fs25 = require("node:fs");
var import_node_path23 = require("node:path");
init_log();
init_find();
init_gates();
init_parse();
var planGitCache = /* @__PURE__ */ new Map();
var dirtyCache = /* @__PURE__ */ new Map();
var planDiskLoaded = false;
var planDiskTimer = null;
function planCacheFile() {
  try {
    return (0, import_node_path23.join)(resolveConfigDir(), "plan-view-cache-v1.json");
  } catch {
    return null;
  }
}
function ensurePlanDiskLoaded() {
  if (planDiskLoaded) return;
  planDiskLoaded = true;
  const file = planCacheFile();
  if (!file || !(0, import_node_fs25.existsSync)(file)) return;
  try {
    const raw = JSON.parse((0, import_node_fs25.readFileSync)(file, "utf8"));
    for (const [k, v] of Object.entries(raw)) {
      if (!v || typeof v.stamp !== "string" || !v.log) continue;
      planGitCache.set(k, {
        stamp: v.stamp,
        log: {
          steps: new Map(v.log.steps),
          approvals: new Map(v.log.approvals),
          dates: new Map(v.log.dates),
          order: new Map(v.log.order),
          elsewhere: new Map(v.log.elsewhere),
          approvalSince: v.log.approvalSince
        },
        commits: new Map(v.commits ?? []),
        notes: new Map(v.notes ?? []),
        commitFiles: new Map(v.commitFiles ?? []),
        targetChanges: new Map(v.targetChanges ?? [])
      });
    }
  } catch {
  }
}
function schedulePlanDiskSave() {
  if (planDiskTimer) return;
  planDiskTimer = setTimeout(() => {
    planDiskTimer = null;
    const file = planCacheFile();
    if (!file) return;
    try {
      (0, import_node_fs25.mkdirSync)((0, import_node_path23.dirname)(file), { recursive: true });
      const obj2 = {};
      for (const [k, v] of planGitCache) {
        obj2[k] = {
          stamp: v.stamp,
          log: {
            steps: [...v.log.steps.entries()],
            approvals: [...v.log.approvals.entries()],
            dates: [...v.log.dates.entries()],
            order: [...v.log.order.entries()],
            elsewhere: [...v.log.elsewhere.entries()],
            approvalSince: v.log.approvalSince
          },
          commits: [...v.commits.entries()],
          notes: [...v.notes.entries()],
          commitFiles: [...v.commitFiles.entries()],
          targetChanges: [...v.targetChanges.entries()]
        };
      }
      (0, import_node_fs25.writeFileSync)(file, JSON.stringify(obj2), "utf8");
    } catch {
    }
  }, 400);
  planDiskTimer.unref();
}
function getPlanGitCache(dir) {
  ensurePlanDiskLoaded();
  const stamp = gitRepoStamp(dir, false);
  if (!stamp) return null;
  const existing = planGitCache.get(dir);
  if (existing && existing.stamp === stamp) return existing;
  const entry = {
    stamp,
    log: readPlanLog(dir, { elsewhere: true }),
    commits: /* @__PURE__ */ new Map(),
    notes: /* @__PURE__ */ new Map(),
    commitFiles: /* @__PURE__ */ new Map(),
    targetChanges: /* @__PURE__ */ new Map()
  };
  if (planGitCache.size >= 64) planGitCache.delete(planGitCache.keys().next().value);
  planGitCache.set(dir, entry);
  schedulePlanDiskSave();
  return entry;
}
function fetchCommitDetails(dir, hashes, cache) {
  const unique = [...new Set(hashes)];
  const commits = /* @__PURE__ */ new Map();
  const notes = /* @__PURE__ */ new Map();
  const files = /* @__PURE__ */ new Map();
  if (!unique.length) return { commits, notes, files };
  const missing = cache ? unique.filter((h) => !cache.commits.has(h) || !cache.notes.has(h) || !cache.commitFiles.has(h)) : unique;
  if (missing.length) {
    const parseBatch = (batch) => {
      const raw = git(["show", "--name-only", "--format=%x1e%H%x1f%s%x1f%aI%x1f%B%x1f", "-z", ...batch, "--"], dir);
      const seen = /* @__PURE__ */ new Set();
      for (const chunk of raw.split("")) {
        if (!chunk) continue;
        const p1 = chunk.indexOf("");
        if (p1 < 0) continue;
        const p2 = chunk.indexOf("", p1 + 1);
        if (p2 < 0) continue;
        const p3 = chunk.indexOf("", p2 + 1);
        if (p3 < 0) continue;
        const p4 = chunk.indexOf("", p3 + 1);
        if (p4 < 0) continue;
        const hash = chunk.slice(0, p1).replace(/^[\0\r\n]+/, "").trim();
        if (!hash) continue;
        seen.add(hash);
        const subject = chunk.slice(p1 + 1, p2);
        const date = chunk.slice(p2 + 1, p3);
        const body = chunk.slice(p3 + 1, p4);
        const rest = chunk.slice(p4 + 1);
        const fileSet = /* @__PURE__ */ new Set();
        for (const item of rest.split("\0")) {
          const fp = item.replace(/^[\r\n]+/, "").trim();
          if (fp) fileSet.add(fp);
        }
        const ref = { hash, short: hash.slice(0, 7), subject, date };
        const parsedNote = parsePhaseNotes(body);
        const hasNote = Object.keys(parsedNote).length > 0;
        const fileList = [...fileSet];
        if (cache) {
          cache.commits.set(hash, ref);
          cache.notes.set(hash, hasNote ? parsedNote : null);
          cache.commitFiles.set(hash, fileList);
        } else {
          commits.set(hash, ref);
          if (hasNote) notes.set(hash, parsedNote);
          files.set(hash, fileList);
        }
      }
      for (const h of batch) {
        if (seen.has(h)) continue;
        if (cache) {
          if (!cache.commits.has(h)) cache.commits.set(h, null);
          if (!cache.notes.has(h)) cache.notes.set(h, null);
          if (!cache.commitFiles.has(h)) cache.commitFiles.set(h, []);
        } else {
          files.set(h, []);
        }
      }
    };
    try {
      parseBatch(missing);
    } catch {
      for (const h of missing) {
        try {
          parseBatch([h]);
        } catch {
          if (cache) {
            cache.commits.set(h, null);
            cache.notes.set(h, null);
            cache.commitFiles.set(h, []);
          } else {
            files.set(h, []);
          }
        }
      }
    }
    if (cache) schedulePlanDiskSave();
  }
  if (cache) {
    for (const h of unique) {
      const c = cache.commits.get(h);
      if (c) commits.set(h, c);
      const n = cache.notes.get(h);
      if (n) notes.set(h, n);
      files.set(h, cache.commitFiles.get(h) ?? []);
    }
  }
  return { commits, notes, files };
}
function cachedTargetChanges(dir, path, cache) {
  if (!cache) return targetChanges(dir, path);
  const hit = cache.targetChanges.get(path);
  if (hit !== void 0) return hit;
  const count = targetChanges(dir, path);
  cache.targetChanges.set(path, count);
  schedulePlanDiskSave();
  return count;
}
function cachedIsDirty(dir, path) {
  const indexStamp = gitRepoStamp(dir, true);
  if (!indexStamp) return isDirty(dir, path);
  let fileStamp = "missing";
  try {
    const st = (0, import_node_fs25.statSync)((0, import_node_path23.join)(dir, path));
    fileStamp = `${st.mtimeMs}:${st.size}`;
  } catch {
  }
  const key2 = `${dir}\0${path}`;
  const stamp = `${indexStamp}|${fileStamp}`;
  const hit = dirtyCache.get(key2);
  if (hit && hit.stamp === stamp) return hit.dirty;
  const dirty = isDirty(dir, path);
  if (dirtyCache.size >= 128) dirtyCache.delete(dirtyCache.keys().next().value);
  dirtyCache.set(key2, { stamp, dirty });
  return dirty;
}
function planView(dir, planId2, now = /* @__PURE__ */ new Date()) {
  const plans = listPlans(dir);
  const entry = findPlan(dir, planId2, plans);
  const { plan } = entry;
  const gitCache = getPlanGitCache(dir);
  const log = gitCache ? gitCache.log : readPlanLog(dir, { elsewhere: true });
  const { steps, dates } = log;
  const state = readState(dir);
  const statuses = plans.map((p) => planStatusSafe(p, log, state));
  const pacePlans = plans.map((p, i) => pacePlan(p, statuses[i]));
  const { pace, durations } = readPace(dir, pacePlans, dates);
  const status = statuses[plans.indexOf(entry)];
  const { forecast: forecast2, deadline } = outlook(pacePlans[plans.indexOf(entry)], pace, state, now);
  const durationOf = new Map(durations.filter((d) => d.plan === entry.id).map((d) => [d.phase, d.days]));
  const yaml = new Map(planPhases(plan).map((p) => [p.id, p.yaml.data]));
  const resolve15 = (md) => md === null ? null : resolveLinks(md, import_node_path23.posix.dirname(entry.path));
  const known = new Set(status.phases.map((p) => p.id));
  const orphanRefs = [...steps.keys()].filter((ref) => ref.startsWith(`${entry.id}/`) && !known.has(ref.slice(entry.id.length + 1))).sort((a, b) => a.localeCompare(b, void 0, { numeric: true }));
  const hashes = [...status.phases.flatMap((p) => [...p.commits, ...p.approvals]), ...orphanRefs.flatMap((ref) => steps.get(ref))];
  const { commits, notes, files: filesByCommit } = fetchCommitDetails(dir, hashes, gitCache);
  const refs = (list2) => list2.map((h) => commits.get(h) ?? { hash: h, short: h.slice(0, 7), subject: "", date: "" });
  const verifyByRef = lastVerifyMap(dir);
  const level2 = flattenSections(plan.sections).filter((s) => s.level === 2);
  const planSection = (name) => resolve15(sectionText(plan, level2.find((s) => sameTitle2(s.title, name))));
  const phases = status.phases.map((p) => {
    const data = yaml.get(p.id) ?? {};
    const body = plan.bodyPhases.find((b) => b.id === p.id);
    const { sections, extras } = phaseSections(plan, body?.sections ?? []);
    const files = textList(data.files);
    const evidence = isDelivered(p) ? mergeNotes(p.commits.map((hash) => notes.get(hash) ?? {})) : {};
    const phaseFiles = isDelivered(p) ? [...new Set(p.commits.flatMap((hash) => filesByCommit.get(hash) ?? []))] : [];
    return {
      id: p.id,
      title: p.title,
      status: p.status,
      dependsOn: p.dependsOn,
      blockedBy: p.blockedBy,
      gates: p.gates,
      missingAudits: isDelivered(p) ? missingGateAudits(p.gates, evidence.audit) : [],
      files,
      verify: textList(data.verify),
      commitMsg: typeof data.commit_msg === "string" && data.commit_msg.trim() ? data.commit_msg.trim() : null,
      sections: {
        objective: resolve15(sections.objective),
        code: resolve15(sections.code),
        interface: resolve15(sections.interface),
        tests: resolve15(sections.tests),
        visualValidation: resolve15(sections.visualValidation)
      },
      extraSections: extras.map((x) => ({ title: x.title, markdown: resolve15(x.markdown) })),
      missingBody: !body,
      lastVerify: verifyByRef.get(`${entry.id}/${p.id}`) ?? null,
      durationDays: isDelivered(p) ? durationOf.get(p.id) ?? null : null,
      outOfScope: isDelivered(p) ? outOfScope(files, phaseFiles) : [],
      notes: evidence,
      commits: refs(p.commits),
      approvals: refs(p.approvals),
      deliveredAt: p.deliveredAt,
      elsewhere: p.elsewhere
    };
  });
  return {
    id: entry.id,
    title: status.title,
    path: entry.path,
    type: status.type,
    branch: stringField(plan.frontmatter.branch),
    created: dateField(plan.frontmatter.created),
    priority: status.priority,
    target: status.target,
    forecast: forecast2,
    paceDays: pace,
    deadline,
    context: planSection("Contexto"),
    outOfScope: planSection("Fora do escopo"),
    constraints: planSection("Restri\xE7\xF5es herdadas"),
    activePhase: state?.plan === entry.id && known.has(state.phase) ? state.phase : null,
    later: phases.flatMap((p) => p.notes.pending ? [{ phase: p.id, title: p.title, text: p.notes.pending }] : []),
    done: phases.filter((p) => p.status === "concluida").length,
    awaiting: phases.filter((p) => p.status === "entregue").length,
    total: phases.length,
    phases,
    orphans: orphanRefs.map((ref) => ({ phase: ref.slice(entry.id.length + 1), commits: refs(steps.get(ref)) })),
    metaDirty: cachedIsDirty(dir, entry.path),
    targetChanges: cachedTargetChanges(dir, entry.path, gitCache)
  };
}
function isDirty(dir, path) {
  try {
    return git(["status", "--porcelain", "--", path], dir).trim() !== "";
  } catch {
    return false;
  }
}
function targetChanges(dir, path) {
  try {
    return git(["log", "--format=%H", "-G", "^target *:", "--", path], dir).split("\n").filter(Boolean).length;
  } catch {
    return 0;
  }
}
var PHASE_SECTIONS = { objective: "Objetivo", visualValidation: "Valida\xE7\xE3o visual" };
var SCOPE_SECTIONS = { code: "C\xF3digo", interface: "Interface", tests: "Testes" };
var SCOPE = "Escopo";
function phaseSections(plan, children) {
  const sections = { objective: null, code: null, interface: null, tests: null, visualValidation: null };
  const extras = [];
  const take = (table, s) => {
    const key2 = Object.keys(table).find((k) => sameTitle2(s.title, table[k]));
    if (!key2 || sections[key2] !== null) return false;
    sections[key2] = sectionText(plan, s);
    return true;
  };
  for (const s of children) {
    if (sameTitle2(s.title, SCOPE)) {
      const intro = textBetween(plan, s.line, s.children[0] ? s.children[0].line - 1 : s.endLine);
      if (intro) extras.push({ title: SCOPE, markdown: intro });
      for (const c of s.children) {
        if (!take(SCOPE_SECTIONS, c)) extras.push({ title: c.title, markdown: sectionText(plan, c) ?? "" });
      }
      continue;
    }
    if (take(PHASE_SECTIONS, s) || take(SCOPE_SECTIONS, s)) continue;
    extras.push({ title: s.title, markdown: sectionText(plan, s) ?? "" });
  }
  return { sections, extras };
}
function sectionText(plan, section) {
  if (!section) return null;
  return textBetween(plan, section.line, section.endLine);
}
function textBetween(plan, afterLine, endLine) {
  return plan.lines.slice(afterLine, endLine).join("\n").replace(/<!--[\s\S]*?-->/g, "").replace(/^\s*\n/, "").trimEnd();
}
var sameTitle2 = (a, b) => a.trim().toLowerCase() === b.toLowerCase();
var FENCE3 = /^ {0,3}(`{3,}|~{3,})/;
var LINK = /(!?)\[([^\]\n]*)\]\(\s*((?:[^()\s]|\([^()\s]*\))+)(\s+"[^"]*")?\s*\)/g;
function resolveLinks(md, base) {
  let fence = null;
  return md.split("\n").map((line) => {
    const m = FENCE3.exec(line);
    if (fence) {
      if (m?.[1] && m[1][0] === fence[0] && m[1].length >= fence.length && line.trim() === m[1]) fence = null;
      return line;
    }
    if (m?.[1]) {
      fence = m[1];
      return line;
    }
    return line.split(/(`+[^`]*`+)/).map((part, i) => i % 2 ? part : part.replace(LINK, (all, bang, text, target, title = "") => {
      const resolved = resolveTarget(target, base);
      return resolved === null ? all : `${bang}[${text}](${resolved}${title})`;
    })).join("");
  }).join("\n");
}
function resolveTarget(target, base) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("#") || target.startsWith("/")) return null;
  const hashAt = target.indexOf("#");
  const path = hashAt < 0 ? target : target.slice(0, hashAt);
  const hash = hashAt < 0 ? "" : target.slice(hashAt);
  if (!path) return null;
  const joined = import_node_path23.posix.normalize(import_node_path23.posix.join(base, path));
  if (joined === ".." || joined.startsWith("../")) return null;
  return `${joined}${hash}`;
}
function stringField(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
function dateField(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  return stringField(value);
}

// src/dashboard/memory-view.ts
var import_promises3 = require("node:fs/promises");
var import_node_path26 = require("node:path");

// src/dashboard/scan.ts
var import_node_fs27 = require("node:fs");
var import_promises2 = require("node:fs/promises");
var import_node_path25 = require("node:path");

// src/dashboard/alerts.ts
var MINUTE_MS = 6e4;
var DAY_MS4 = 24 * 60 * MINUTE_MS;
var STALE_CHANGES_MS = 2 * DAY_MS4;
var IDLE_MS = 30 * DAY_MS4;
var STALLED_PHASE_MS = 3 * DAY_MS4;
var IDLE_PLAN_MS = 14 * DAY_MS4;
var AWAITING_MS = 3 * DAY_MS4;
function alertsFor(project, now) {
  const alerts = [];
  const age = (iso2) => iso2 === null ? null : now.getTime() - Date.parse(iso2);
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  if (project.kind === "sem-git") {
    alerts.push({ code: "sem-git", severity: "info", message: "pasta sem git" });
  }
  const git2 = project.git;
  if (git2) {
    const oldest = age(git2.changes.oldestMtime);
    if (oldest !== null && oldest > STALE_CHANGES_MS) {
      alerts.push({ code: "mudancas-paradas", severity: "atencao", message: `mudan\xE7as sem commit h\xE1 ${formatAge(oldest)}` });
    }
    if (git2.behind !== null && git2.behind > 0) {
      alerts.push({ code: "atras-do-remoto", severity: "atencao", message: `${plural(git2.behind, "commit", "commits")} atr\xE1s do remoto` });
    }
    if (git2.ahead !== null && git2.ahead > 0) {
      alerts.push({ code: "sem-push", severity: "info", message: `${plural(git2.ahead, "commit", "commits")} sem push` });
    }
  }
  if (project.builderdev) alerts.push(...builderdevAlerts(project.builderdev, project.lastActivity, now));
  const idle = age(project.lastActivity);
  if (idle !== null && idle > IDLE_MS) {
    alerts.push({ code: "parado", severity: "info", message: `sem atividade h\xE1 ${formatAge(idle)}` });
  }
  return alerts.sort((a, b) => Number(b.severity === "atencao") - Number(a.severity === "atencao"));
}
function stalledFor(startedAt, lastActivity, now) {
  const started = Date.parse(startedAt);
  const last = lastActivity === null ? Number.NaN : Date.parse(lastActivity);
  if (!Number.isFinite(started) || !Number.isFinite(last)) return null;
  const idle = now.getTime() - last;
  return now.getTime() - started > STALLED_PHASE_MS && idle > STALLED_PHASE_MS ? idle : null;
}
function builderdevAlerts(bd, lastActivity, now) {
  const alerts = [];
  const { active, lastVerify: lastVerify2 } = bd;
  if (active && lastVerify2?.result === "falhou") {
    const command = lastVerify2.command ? `: ${lastVerify2.command}` : "";
    alerts.push({ code: "verify-falhou", severity: "atencao", message: `verifica\xE7\xE3o da ${active.phase} falhou${command}` });
  }
  if (active && active.blockedBy.length) {
    alerts.push({ code: "fase-bloqueada", severity: "atencao", message: `fase ativa ${active.phase} bloqueada: aguarda ${active.blockedBy.join(", ")}` });
  }
  if (active?.status === "concluida" || active?.status === "entregue") {
    const state = active.status === "concluida" ? "j\xE1 est\xE1 conclu\xEDda" : "j\xE1 foi entregue";
    alerts.push({ code: "fase-ativa-concluida", severity: "info", message: `a fase ativa ${active.phase} ${state}` });
  }
  if (bd.awaiting.length) {
    const n = bd.awaiting.length;
    const oldest = bd.awaiting[0];
    const waited = oldest.deliveredAt ? now.getTime() - Date.parse(oldest.deliveredAt) : Number.NaN;
    const late = Number.isFinite(waited) && waited > AWAITING_MS;
    const which = bd.awaiting.map((a) => `${a.plan}/${a.phase}`).join(", ");
    const since = Number.isFinite(waited) ? ` (a mais antiga h\xE1 ${formatAge(waited)})` : "";
    alerts.push({
      code: "aguardando-validacao",
      severity: late ? "atencao" : "info",
      message: `${n} ${n === 1 ? "fase aguardando" : "fases aguardando"} valida\xE7\xE3o: ${which}${since}`
    });
  }
  for (const lost of bd.lostTrailers) {
    const command = `builderdev record ${lost.ref}${lost.key === "Plan-Approve" ? " --approve" : ""}`;
    alerts.push({ code: "trailer-perdido", severity: "atencao", message: `trailer ${lost.key}: ${lost.ref} perdido em ${lost.short}: ${command}` });
  }
  for (const { ref, gates } of bd.auditGaps) {
    alerts.push({ code: "portao-sem-auditoria", severity: "atencao", message: `${ref} sem resultado de auditoria para ${gates.join(", ")} no commit de entrega` });
  }
  const stalled = active?.status === "ativa" ? stalledFor(active.startedAt, lastActivity, now) : null;
  if (active && stalled !== null) {
    alerts.push({ code: "fase-parada", severity: "atencao", message: `fase ativa ${active.phase} parada: projeto sem atividade h\xE1 ${formatAge(stalled)}` });
  }
  if (active?.status === "ativa" && bd.outOfScope.length) {
    const [first] = bd.outOfScope;
    const n = bd.outOfScope.length;
    const files = `${n} ${n === 1 ? "arquivo alterado" : "arquivos alterados"}`;
    alerts.push({ code: "fora-do-escopo", severity: "info", message: `${files} fora do escopo da fase ${active.phase} (primeiro: ${first})` });
  }
  const invalid2 = bd.plans.filter((p) => p.lintErrors > 0);
  if (invalid2.length) {
    const errors = invalid2.reduce((sum, p) => sum + p.lintErrors, 0);
    const which = invalid2.length === 1 ? `plano ${invalid2[0].id}` : `planos ${invalid2.map((p) => p.id).join(", ")}`;
    alerts.push({ code: "plano-invalido", severity: "atencao", message: `${which} com ${errors} ${errors === 1 ? "erro" : "erros"} no lint` });
  }
  for (const plan of bd.plans) {
    if (plan.deadline !== "atrasado" && plan.deadline !== "em-risco") continue;
    const code = plan.deadline === "atrasado" ? "plano-atrasado" : "plano-em-risco";
    alerts.push({ code, severity: "atencao", plan: plan.id, message: `plano ${plan.id} ${deadlineText(plan, now)}` });
  }
  for (const plan of bd.plans) {
    if (plan.error || plan.done + plan.counts.entregue >= plan.total || plan.counts.ativa > 0) continue;
    const since = plan.lastStep ?? (plan.created ? `${plan.created}T00:00:00Z` : null);
    const idle = since === null ? Number.NaN : now.getTime() - Date.parse(since);
    if (idle > IDLE_PLAN_MS) {
      alerts.push({ code: "plano-parado", severity: "info", plan: plan.id, message: `plano ${plan.id} parado: sem commit de fase h\xE1 ${formatAge(idle)}` });
    }
  }
  if (bd.memory.repeated > 0) {
    const n = bd.memory.repeated;
    alerts.push({ code: "erro-repetido", severity: "info", message: `${n} ${n === 1 ? "erro registrado voltou" : "erros registrados voltaram"} a acontecer` });
  }
  const { project, plugin, recorded } = bd.sync;
  if (project !== plugin) {
    const which = !recorded ? "sem vers\xE3o registrada" : project ? `builderdev ${project}` : "sincroniza\xE7\xE3o pendente";
    alerts.push({ code: "builderdev-desatualizado", severity: "info", message: `${which} \xB7 plugin ${plugin} \xB7 /builderdev:sync` });
  }
  return alerts;
}
function formatAge(ms) {
  if (ms < 60 * MINUTE_MS) return `${Math.max(1, Math.floor(ms / MINUTE_MS))} min`;
  if (ms < DAY_MS4) return `${Math.floor(ms / (60 * MINUTE_MS))} h`;
  const days = Math.floor(ms / DAY_MS4);
  if (days < 60) return `${days} ${days === 1 ? "dia" : "dias"}`;
  const months = Math.floor(days / 30);
  if (months < 24) return `${months} meses`;
  return `${Math.floor(days / 365)} anos`;
}

// src/dashboard/git-info.ts
var import_node_fs26 = require("node:fs");
var import_promises = require("node:fs/promises");
var import_node_path24 = require("node:path");
init_log();
var MAX_STAT_PATHS = 200;
var headHashes = /* @__PURE__ */ new WeakMap();
function gitHeadOf(info) {
  return headHashes.get(info) ?? null;
}
var changedPathsMap = /* @__PURE__ */ new WeakMap();
function gitChangedPathsOf(info) {
  return changedPathsMap.get(info) ?? null;
}
var HEAD_CACHE_MAX = 512;
var RECENT_BUCKET_MS = 10 * 6e4;
var headCommitCache = /* @__PURE__ */ new Map();
var headDiskLoaded = false;
var headDiskPath = "";
var headDiskTimer = null;
function headCacheFile() {
  try {
    return (0, import_node_path24.join)(resolveConfigDir(), "git-head-cache-v1.json");
  } catch {
    return null;
  }
}
function ensureHeadDiskLoaded() {
  const file = headCacheFile();
  if (!file || headDiskLoaded && headDiskPath === file) return;
  headDiskLoaded = true;
  headDiskPath = file;
  try {
    if (!(0, import_node_fs26.existsSync)(file)) return;
    const raw = JSON.parse((0, import_node_fs26.readFileSync)(file, "utf8"));
    if (!raw || typeof raw !== "object") return;
    for (const [k, v] of Object.entries(raw)) {
      if (v && typeof v.head === "string" && typeof v.bucket === "number" && !headCommitCache.has(k)) {
        headCommitCache.set(k, v);
      }
    }
  } catch {
  }
}
function scheduleHeadDiskSave() {
  const file = headCacheFile();
  if (!file || headDiskTimer) return;
  headDiskTimer = setTimeout(() => {
    headDiskTimer = null;
    try {
      (0, import_node_fs26.mkdirSync)((0, import_node_path24.dirname)(file), { recursive: true });
      const obj2 = {};
      for (const [k, v] of headCommitCache.entries()) obj2[k] = v;
      (0, import_node_fs26.writeFileSync)(file, JSON.stringify(obj2), "utf8");
    } catch {
    }
  }, 400);
  headDiskTimer.unref();
}
async function gitInfo(dir) {
  const run = (args) => gitAsync(args, dir, { GIT_CEILING_DIRECTORIES: (0, import_node_path24.dirname)(dir) });
  const statusOut = await run(["status", "--porcelain=v2", "--branch", "-z"]).catch(async (err) => {
    await run(["rev-parse", "--git-dir"]);
    throw err;
  });
  const parsed = parsePorcelainV2(statusOut);
  const head = parsed.head;
  let lastCommit = null;
  let commitsLast7Days = 0;
  if (head) {
    ensureHeadDiskLoaded();
    const bucket = Math.floor(Date.now() / RECENT_BUCKET_MS);
    const cached = headCommitCache.get(dir);
    if (cached && cached.head === head && cached.bucket === bucket) {
      lastCommit = cached.lastCommit;
      commitsLast7Days = cached.commitsLast7Days;
    } else {
      const [lc, recent] = await Promise.all([
        cached && cached.head === head ? Promise.resolve(cached.lastCommit) : run(["log", "-1", "--format=%h%x1f%s%x1f%cI%x1f%an"]).then(parseLastCommit),
        run(["rev-list", "--count", "--since=7.days", "HEAD"]).then((out) => Number(out.trim()) || 0)
      ]);
      lastCommit = lc;
      commitsLast7Days = recent;
      if (headCommitCache.size >= HEAD_CACHE_MAX) headCommitCache.delete(headCommitCache.keys().next().value);
      headCommitCache.set(dir, { head, bucket, lastCommit, commitsLast7Days });
      scheduleHeadDiskSave();
    }
  } else {
    headCommitCache.delete(dir);
  }
  const changes = await statChanges(dir, parsed);
  const detached = parsed.branch === "(detached)";
  const result = {
    branch: detached && head ? head.slice(0, 7) : parsed.branch,
    detached,
    lastCommit,
    changes,
    behind: parsed.behind,
    ahead: parsed.ahead,
    commitsLast7Days,
    lastActivity: latest([lastCommit?.date ?? null, changes.newestMtime])
  };
  headHashes.set(result, head);
  changedPathsMap.set(result, { paths: parsed.paths, hasUntrackedDir: parsed.hasUntrackedDir });
  return result;
}
function fieldAfterSpaces(entry, spaces) {
  let idx = -1;
  for (let s = 0; s < spaces; s++) {
    idx = entry.indexOf(" ", idx + 1);
    if (idx < 0) return "";
  }
  return entry.slice(idx + 1);
}
function parsePorcelainV2(out) {
  const tokens = out.split("\0");
  let head = null;
  let branch = "";
  let ahead = null;
  let behind = null;
  let modified = 0;
  let untracked = 0;
  const paths = [];
  let hasUntrackedDir = false;
  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i];
    if (!entry) continue;
    if (entry.startsWith("# ")) {
      if (entry.startsWith("# branch.oid ")) {
        const oid = entry.slice("# branch.oid ".length).trim();
        head = oid === "(initial)" ? null : oid;
      } else if (entry.startsWith("# branch.head ")) {
        branch = entry.slice("# branch.head ".length).trim();
      } else if (entry.startsWith("# branch.ab ")) {
        const parts = entry.slice("# branch.ab ".length).trim().split(/\s+/);
        const a = Number(parts[0]);
        const b = Number(parts[1]);
        if (!Number.isNaN(a) && !Number.isNaN(b)) {
          ahead = Math.abs(a);
          behind = Math.abs(b);
        }
      }
      continue;
    }
    const kind = entry[0];
    if (kind === "1") {
      modified++;
      const p = fieldAfterSpaces(entry, 8);
      if (p) paths.push(p);
    } else if (kind === "2") {
      modified++;
      const p = fieldAfterSpaces(entry, 9);
      if (p) paths.push(p);
      i++;
    } else if (kind === "u") {
      modified++;
      const p = fieldAfterSpaces(entry, 10);
      if (p) paths.push(p);
    } else if (kind === "?") {
      untracked++;
      const p = entry.slice(2);
      if (p) {
        paths.push(p);
        if (p.endsWith("/")) hasUntrackedDir = true;
      }
    }
  }
  return { head, branch, ahead, behind, modified, untracked, paths, hasUntrackedDir };
}
function parseLastCommit(out) {
  const [hash, subject, date, author] = out.trim().split("");
  if (!hash || date === void 0) return null;
  return { hash, subject: (subject ?? "").trim(), date: new Date(date).toISOString(), author: author ?? "" };
}
async function statChanges(dir, parsed) {
  if (!parsed.paths.length) {
    return { modified: parsed.modified, untracked: parsed.untracked, oldestMtime: null, newestMtime: null };
  }
  const times = await Promise.all(parsed.paths.slice(0, MAX_STAT_PATHS).map((p) => mtimeOf((0, import_node_path24.join)(dir, p))));
  const valid = times.filter((t) => t !== null);
  const iso2 = (t) => t === void 0 ? null : new Date(t).toISOString();
  return {
    modified: parsed.modified,
    untracked: parsed.untracked,
    oldestMtime: iso2(valid.length ? Math.min(...valid) : void 0),
    newestMtime: iso2(valid.length ? Math.max(...valid) : void 0)
  };
}
async function mtimeOf(path) {
  try {
    return (await (0, import_promises.stat)(path)).mtimeMs;
  } catch {
    return null;
  }
}
function latest(dates) {
  const times = dates.filter((d) => d !== null).map((d) => Date.parse(d));
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

// src/dashboard/scan.ts
var SCAN_CONCURRENCY = 8;
var NEXT_IN_SCAN = 8;
function awaitingAcross(projects) {
  const time = (item) => Date.parse(item.deliveredAt) || Number.POSITIVE_INFINITY;
  return projects.flatMap((p) => (p.builderdev?.awaiting ?? []).map((item) => ({ ...item, project: p.name }))).map((item, index) => ({ item, index })).sort((a, b) => time(a.item) - time(b.item) || a.index - b.index).map((x) => x.item);
}
async function scanRoot(root, now = () => /* @__PURE__ */ new Date()) {
  const started = performance.now();
  const abs = (0, import_node_path25.resolve)(root);
  const dirs = await projectNames(abs);
  const at = now();
  const projects = (await mapLimit(dirs, SCAN_CONCURRENCY, (name) => readProject((0, import_node_path25.join)(abs, name), name, at))).sort(byAttention);
  return {
    root: abs,
    scannedAt: at.toISOString(),
    durationMs: Math.round(performance.now() - started),
    projects,
    next: nextAcross(projects),
    awaiting: awaitingAcross(projects)
  };
}
function nextAcross(projects) {
  return projects.flatMap((p) => (p.builderdev?.next ?? []).map((item) => ({ ...item, project: p.name }))).sort(compareNext).slice(0, NEXT_IN_SCAN);
}
async function scanProject(root, name, now = () => /* @__PURE__ */ new Date()) {
  const found = await findProject(root, name);
  return found && readProject(found.path, name, now());
}
async function findProject(root, name) {
  const abs = (0, import_node_path25.resolve)(root);
  if (!(await projectNames(abs)).includes(name)) return null;
  const path = (0, import_node_path25.join)(abs, name);
  return { name, path, kind: classify(path) };
}
async function listBuilderdevProjects(root) {
  const abs = (0, import_node_path25.resolve)(root);
  const names = await projectNames(abs);
  return names.map((name) => ({ name, path: (0, import_node_path25.join)(abs, name) })).filter((p) => classify(p.path) === "builderdev");
}
async function projectNames(root) {
  return (await (0, import_promises2.readdir)(root, { withFileTypes: true })).filter((d) => d.isDirectory() && !d.name.startsWith(".") && d.name !== "node_modules").map((d) => d.name).sort((a, b) => a.localeCompare(b));
}
function classify(dir) {
  if (!(0, import_node_fs27.existsSync)((0, import_node_path25.join)(dir, ".git"))) return "sem-git";
  return (0, import_node_fs27.existsSync)((0, import_node_path25.join)(dir, ".dev", "plans")) ? "builderdev" : "git";
}
async function readProject(path, name, now) {
  const kind = classify(path);
  const base = { name, path, kind };
  try {
    const git2 = kind === "sem-git" ? null : await gitInfo(path);
    const builderdev = kind === "builderdev" ? builderdevInfo(path, now, git2 ? gitHeadOf(git2) : null, git2 ? gitChangedPathsOf(git2) : null) : null;
    const lastActivity = git2 ? git2.lastActivity : await newestEntry(path);
    const enrichedBd = builderdev && builderdev.meta ? {
      ...builderdev,
      health: deriveProjectHealth({
        projectPriority: builderdev.meta.projectPriority,
        plans: builderdev.plans,
        currentPlan: builderdev.currentPlan,
        lastActivity,
        now
      })
    } : builderdev;
    return {
      ...base,
      git: git2,
      builderdev: enrichedBd,
      lastActivity,
      alerts: alertsFor({ kind, git: git2, builderdev: enrichedBd, lastActivity }, now),
      error: null,
      ...enrichedBd?.meta ? { meta: enrichedBd.meta } : {},
      ...enrichedBd?.health ? { health: enrichedBd.health } : {},
      ...enrichedBd && "appetite" in enrichedBd ? { appetite: enrichedBd.appetite } : {}
    };
  } catch (err) {
    return { ...base, git: null, builderdev: null, lastActivity: null, alerts: [], error: err.message };
  }
}
async function newestEntry(dir) {
  const names = await (0, import_promises2.readdir)(dir);
  const times = await Promise.all([dir, ...names.map((n) => (0, import_node_path25.join)(dir, n))].map(mtimeOf));
  return latest(times.map((t) => t === null ? null : new Date(t).toISOString()));
}
function byAttention(a, b) {
  const attention = (p) => Number(p.alerts.some((x) => x.severity === "atencao"));
  const time = (p) => p.lastActivity ? Date.parse(p.lastActivity) : 0;
  return attention(b) - attention(a) || time(b) - time(a) || a.name.localeCompare(b.name);
}
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

// src/dashboard/memory-view.ts
init_schema();
async function memoryView(root) {
  const projects = await listBuilderdevProjects(root);
  const perProject = await Promise.all(
    projects.map(async (project) => {
      const entries = [];
      const dev = (0, import_node_path26.join)(project.path, ".dev");
      try {
        if (!(await (0, import_promises3.lstat)(dev)).isDirectory()) return entries;
      } catch {
        return entries;
      }
      await Promise.all(
        ["memory", "errors", "refs"].map(async (kind) => {
          const dir = (0, import_node_path26.join)(dev, kind);
          async function visit(path, prefix) {
            let names;
            try {
              if (!(await (0, import_promises3.lstat)(path)).isDirectory()) return;
              names = await (0, import_promises3.readdir)(path, { withFileTypes: true });
            } catch {
              return;
            }
            await Promise.all(
              names.map(async (item) => {
                if (item.isSymbolicLink()) return;
                const name = prefix ? `${prefix}/${item.name}` : item.name;
                const file = (0, import_node_path26.join)(path, item.name);
                if (item.isDirectory()) {
                  await visit(file, name);
                } else if (item.isFile() && /\.md$/i.test(item.name)) {
                  try {
                    const info = await (0, import_promises3.lstat)(file);
                    if (!info.isFile()) return;
                    const content = await (0, import_promises3.readFile)(file, "utf8");
                    let metadata = {};
                    try {
                      const parsed = parseEntry(content, name);
                      const fields = entryFields(parsed);
                      const date = parsed.frontmatter.updated ?? parsed.frontmatter.created;
                      metadata = { title: parsed.title, summary: fields.summary, tags: fields.tags, date: typeof date === "string" ? date : "", body: parsed.lines.slice(parsed.bodyStartLine - 1).join("\n") };
                    } catch {
                    }
                    entries.push({ project: project.name, kind, name, content, size: info.size, ...metadata });
                  } catch {
                  }
                }
              })
            );
          }
          await visit(dir, "");
        })
      );
      return entries;
    })
  );
  return perProject.flat();
}

// src/dashboard/agents-view.ts
var import_promises4 = require("node:fs/promises");
var import_node_path28 = require("node:path");

// src/stats/transcripts.ts
var import_node_fs28 = require("node:fs");
var import_node_os3 = require("node:os");
var import_node_path27 = require("node:path");
var EDIT_TOOLS = /* @__PURE__ */ new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);
var COMPACT_DROP = 0.5;
function defaultProjectsDir(env = process.env) {
  return (0, import_node_path27.join)(env.CLAUDE_CONFIG_DIR || (0, import_node_path27.join)((0, import_node_os3.homedir)(), ".claude"), "projects");
}
function projectSlug(projectPath) {
  return projectPath.replace(/[^A-Za-z0-9]/g, "-");
}
function findTranscriptDirs(projectPath, projectsDir = defaultProjectsDir()) {
  if (!(0, import_node_fs28.existsSync)(projectsDir)) return [];
  const dirs = (0, import_node_fs28.readdirSync)(projectsDir).filter((name) => (0, import_node_fs28.statSync)((0, import_node_path27.join)(projectsDir, name)).isDirectory()).sort();
  const slug = projectSlug((0, import_node_path27.resolve)(projectPath)).toLowerCase();
  const bySlug = dirs.filter((name) => name.toLowerCase() === slug);
  if (bySlug.length) return bySlug.map((name) => (0, import_node_path27.join)(projectsDir, name));
  const target = samePath2((0, import_node_path27.resolve)(projectPath));
  return dirs.map((name) => (0, import_node_path27.join)(projectsDir, name)).filter((dir) => sessionFiles(dir).some((file) => {
    const cwd = firstCwd(file);
    return cwd !== null && samePath2(cwd) === target;
  }));
}
function sessionFiles(dir) {
  return (0, import_node_fs28.readdirSync)(dir).filter((f) => f.endsWith(".jsonl")).sort().map((f) => (0, import_node_path27.join)(dir, f));
}
var sessionCache = /* @__PURE__ */ new Map();
var cwdCache = /* @__PURE__ */ new Map();
var diskCacheLoaded = false;
var diskCachePath = "";
var diskCacheDirty = false;
var diskSaveTimer = null;
function resolveTranscriptCachePath() {
  try {
    return (0, import_node_path27.join)(resolveConfigDir(), "transcripts-cache-v1.json");
  } catch {
    return null;
  }
}
function ensureDiskCacheLoaded() {
  const path = resolveTranscriptCachePath();
  if (!path) return;
  if (diskCacheLoaded && diskCachePath === path) return;
  diskCacheLoaded = true;
  diskCachePath = path;
  try {
    if (!(0, import_node_fs28.existsSync)(path)) return;
    const raw = JSON.parse((0, import_node_fs28.readFileSync)(path, "utf8"));
    if (!raw || typeof raw !== "object") return;
    for (const [file, entry] of Object.entries(raw)) {
      if (entry && typeof entry.signature === "string" && !sessionCache.has(file)) {
        sessionCache.set(file, { signature: entry.signature, value: entry.value ?? null });
      }
    }
  } catch {
  }
}
function scheduleDiskCacheSave() {
  const path = resolveTranscriptCachePath();
  if (!path) return;
  diskCacheDirty = true;
  if (diskSaveTimer) return;
  diskSaveTimer = setTimeout(() => {
    diskSaveTimer = null;
    if (!diskCacheDirty) return;
    diskCacheDirty = false;
    try {
      (0, import_node_fs28.mkdirSync)((0, import_node_path27.dirname)(path), { recursive: true });
      const obj2 = {};
      for (const [file, entry] of sessionCache.entries()) obj2[file] = entry;
      (0, import_node_fs28.writeFileSync)(path, JSON.stringify(obj2), "utf8");
    } catch {
    }
  }, 500);
  diskSaveTimer.unref();
}
function fileSignature2(file) {
  const stat3 = (0, import_node_fs28.statSync)(file);
  return `${stat3.mtimeMs}:${stat3.ctimeMs}:${stat3.size}`;
}
function readSession(file) {
  ensureDiskCacheLoaded();
  const signature = fileSignature2(file);
  const cached = sessionCache.get(file);
  if (cached?.signature === signature) return structuredClone(cached.value);
  const value = parseSession(file);
  if (sessionCache.size >= 2048) sessionCache.delete(sessionCache.keys().next().value);
  sessionCache.set(file, { signature, value });
  scheduleDiskCacheSave();
  return structuredClone(value);
}
function latestOpeningTokens(projectRoot, projectsDir = defaultProjectsDir()) {
  ensureDiskCacheLoaded();
  const dirs = findTranscriptDirs(projectRoot, projectsDir);
  const files = dirs.flatMap(sessionFiles);
  if (!files.length) return null;
  const withMtime = files.map((file) => {
    try {
      return { file, mtimeMs: (0, import_node_fs28.statSync)(file).mtimeMs };
    } catch {
      return null;
    }
  }).filter((x) => x !== null).sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (const { file } of withMtime) {
    try {
      const signature = fileSignature2(file);
      const cached = sessionCache.get(file);
      if (cached?.signature === signature) {
        if (cached.value) return cached.value.openingTokens;
        continue;
      }
      const tokens = readFirstOpeningTokens(file);
      if (tokens !== null) return tokens;
    } catch {
    }
  }
  return null;
}
function readFirstOpeningTokens(file) {
  const fd = (0, import_node_fs28.openSync)(file, "r");
  try {
    const chunk = Buffer.alloc(64 * 1024);
    let offset = 0;
    let carry = "";
    while (offset < 512 * 1024) {
      const bytes = (0, import_node_fs28.readSync)(fd, chunk, 0, chunk.length, offset);
      if (bytes <= 0) break;
      offset += bytes;
      const text = carry + chunk.toString("utf8", 0, bytes);
      const lines = text.split(/\r?\n/);
      carry = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const r = JSON.parse(line);
          if (!r || typeof r !== "object" || r.isSidechain || r.type !== "assistant" || r.isApiErrorMessage || !r.message || r.message.model === "<synthetic>") continue;
          const ctx = contextTokens(r.message.usage);
          if (ctx > 0) return ctx;
        } catch {
        }
      }
    }
    if (carry.trim()) {
      try {
        const r = JSON.parse(carry);
        if (r && typeof r === "object" && !r.isSidechain && r.type === "assistant" && !r.isApiErrorMessage && r.message && r.message.model !== "<synthetic>") {
          const ctx = contextTokens(r.message.usage);
          if (ctx > 0) return ctx;
        }
      } catch {
      }
    }
    return null;
  } finally {
    (0, import_node_fs28.closeSync)(fd);
  }
}
function parseSession(file) {
  const records = parseJsonl((0, import_node_fs28.readFileSync)(file, "utf8")).filter((r) => !r.isSidechain);
  let start2 = null;
  let end = null;
  for (const r of records) {
    if (typeof r.timestamp !== "string" || Number.isNaN(Date.parse(r.timestamp))) continue;
    if (start2 === null || r.timestamp < start2) start2 = r.timestamp;
    if (end === null || r.timestamp > end) end = r.timestamp;
  }
  const contexts = [];
  const seenMessages = /* @__PURE__ */ new Set();
  const seenTools = /* @__PURE__ */ new Set();
  const seenUsage = /* @__PURE__ */ new Map();
  const usageByModel = /* @__PURE__ */ Object.create(null);
  const cacheOneHourByModel = /* @__PURE__ */ Object.create(null);
  const recentEvents = [];
  let toolCalls = 0;
  let toolCallsBeforeEdit = null;
  let recordIndex = 0;
  for (const r of records) {
    recordIndex++;
    if (!r.isApiErrorMessage && r.message?.model !== "<synthetic>" && typeof r.timestamp === "string" && (r.type === "user" || r.type === "assistant")) {
      const content = r.message?.content;
      const blocks = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [];
      for (const block of blocks) {
        if (!block || typeof block !== "object") continue;
        const item = block;
        const text = item.type === "text" && typeof item.text === "string" ? item.text : item.type === "tool_use" && typeof item.name === "string" ? item.name : "";
        if (text.trim()) recentEvents.push({ timestamp: r.timestamp, kind: item.type === "tool_use" ? "tool" : r.type, text: text.trim().slice(0, 2e3) });
      }
    }
    if (r.type !== "assistant" || r.isApiErrorMessage || !r.message || r.message.model === "<synthetic>") continue;
    const messageId = r.message.id ?? r.requestId ?? r.uuid ?? `#${contexts.length}`;
    if (r.message.usage) {
      const usageId = r.message.id ?? r.requestId ?? r.uuid ?? `record-${recordIndex}`;
      const previous = seenUsage.get(usageId);
      const model = previous?.model ?? r.message.model ?? "desconhecido";
      const total = usageByModel[model] ??= { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 };
      const count = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
      const usage = previous?.usage ?? { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 };
      const fields = previous?.fields ?? /* @__PURE__ */ new Set();
      for (const [field2, value] of [["input", r.message.usage.input_tokens], ["output", r.message.usage.output_tokens], ["cacheRead", r.message.usage.cache_read_input_tokens], ["cacheCreation", r.message.usage.cache_creation_input_tokens]]) {
        if (typeof value === "number" && Number.isFinite(value) && value >= 0) fields.add(field2);
        const next = Math.max(usage[field2], count(value));
        total[field2] += next - usage[field2];
        usage[field2] = next;
      }
      const cacheOneHour = Math.max(previous?.cacheOneHour ?? 0, count(r.message.usage.cache_creation?.ephemeral_1h_input_tokens));
      cacheOneHourByModel[model] = (cacheOneHourByModel[model] ?? 0) + cacheOneHour - (previous?.cacheOneHour ?? 0);
      seenUsage.set(usageId, { model, usage, fields, cacheOneHour });
    }
    if (!seenMessages.has(messageId)) {
      const context = contextTokens(r.message.usage);
      if (context > 0) {
        seenMessages.add(messageId);
        contexts.push(context);
      }
    }
    for (const block of Array.isArray(r.message.content) ? r.message.content : []) {
      const tool = block;
      if (tool?.type !== "tool_use") continue;
      const key2 = tool.id ?? `${messageId}#${toolCalls}`;
      if (seenTools.has(key2)) continue;
      seenTools.add(key2);
      if (toolCallsBeforeEdit === null && EDIT_TOOLS.has(tool.name ?? "")) toolCallsBeforeEdit = toolCalls;
      toolCalls++;
    }
  }
  const openingTokens = contexts[0];
  if (openingTokens === void 0 || start2 === null || end === null) return null;
  const usageGapsByModel = /* @__PURE__ */ Object.create(null);
  for (const { model, fields } of seenUsage.values()) {
    const gaps = usageGapsByModel[model] ??= [];
    for (const field2 of ["input", "output", "cacheRead", "cacheCreation"]) if (!fields.has(field2) && !gaps.includes(field2)) gaps.push(field2);
  }
  return {
    id: (0, import_node_path27.basename)(file, ".jsonl"),
    file,
    start: start2,
    end,
    durationMs: Date.parse(end) - Date.parse(start2),
    openingTokens,
    toolCallsBeforeEdit,
    toolCalls,
    estimatedCompactions: estimateCompactions(contexts),
    usageByModel,
    usageGapsByModel,
    cacheOneHourByModel,
    recentEvents: recentEvents.slice(-20)
  };
}
function estimateCompactions(contexts) {
  let count = 0;
  for (let i = 1; i < contexts.length; i++) {
    if (contexts[i] < contexts[i - 1] * (1 - COMPACT_DROP)) count++;
  }
  return count;
}
function readCompactionMetrics(projectRoot) {
  const file = (0, import_node_path27.join)(projectRoot, METRICS_FILE);
  const counts = /* @__PURE__ */ new Map();
  if (!(0, import_node_fs28.existsSync)(file)) return counts;
  for (const r of parseJsonl((0, import_node_fs28.readFileSync)(file, "utf8"))) {
    if (typeof r.session_id !== "string" || !r.session_id) continue;
    counts.set(r.session_id, (counts.get(r.session_id) ?? 0) + (r.evento === "compact" ? 1 : 0));
  }
  return counts;
}
function projectSessions(projectRoot, projectsDir = defaultProjectsDir()) {
  const dirs = findTranscriptDirs(projectRoot, projectsDir);
  const metrics = readCompactionMetrics(projectRoot);
  const byId = /* @__PURE__ */ new Map();
  let empty = 0;
  for (const file of dirs.flatMap(sessionFiles)) {
    const session = readSession(file);
    if (!session) {
      empty++;
      continue;
    }
    if (byId.has(session.id)) continue;
    const { estimatedCompactions, ...rest } = session;
    const measured = metrics.get(session.id);
    byId.set(session.id, {
      ...rest,
      compactions: measured ?? estimatedCompactions,
      compactionsEstimated: measured === void 0
    });
  }
  const sessions = [...byId.values()].sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : a.id < b.id ? -1 : 1);
  return { dirs, sessions, empty };
}
function contextTokens(usage) {
  if (!usage) return 0;
  const n = (v) => typeof v === "number" && Number.isFinite(v) ? v : 0;
  return n(usage.input_tokens) + n(usage.cache_read_input_tokens) + n(usage.cache_creation_input_tokens);
}
function parseJsonl(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const data = JSON.parse(line);
      if (data && typeof data === "object" && !Array.isArray(data)) out.push(data);
    } catch {
    }
  }
  return out;
}
function firstCwd(file) {
  const signature = fileSignature2(file);
  const cached = cwdCache.get(file);
  if (cached?.signature === signature) return cached.value;
  const value = readFirstCwd(file);
  if (cwdCache.size >= 2048) cwdCache.delete(cwdCache.keys().next().value);
  cwdCache.set(file, { signature, value });
  return value;
}
function readFirstCwd(file) {
  const fd = (0, import_node_fs28.openSync)(file, "r");
  try {
    const buffer = Buffer.alloc(64 * 1024);
    const bytes = (0, import_node_fs28.readSync)(fd, buffer, 0, buffer.length, 0);
    const record2 = parseJsonl(buffer.toString("utf8", 0, bytes)).find((r) => typeof r.cwd === "string" && r.cwd);
    return record2?.cwd ?? null;
  } finally {
    (0, import_node_fs28.closeSync)(fd);
  }
}
function samePath2(path) {
  const normal = path.replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? normal.toLowerCase() : normal;
}

// src/stats/costs.ts
var DEFAULT_PRICES = {
  "claude-opus-4-6": { input: 5, output: 25, cacheRead: 0.5, cacheCreation: 6.25 },
  "claude-opus-4-5": { input: 5, output: 25, cacheRead: 0.5, cacheCreation: 6.25 },
  "claude-opus-4-1": { input: 15, output: 75, cacheRead: 1.5, cacheCreation: 18.75 },
  "claude-opus-4": { input: 15, output: 75, cacheRead: 1.5, cacheCreation: 18.75 },
  "claude-sonnet-4-6": { input: 3, output: 15, cacheRead: 0.3, cacheCreation: 3.75 },
  "claude-sonnet-4-5": { input: 3, output: 15, cacheRead: 0.3, cacheCreation: 3.75 },
  "claude-sonnet-4": { input: 3, output: 15, cacheRead: 0.3, cacheCreation: 3.75 },
  "claude-haiku-4-5": { input: 1, output: 5, cacheRead: 0.1, cacheCreation: 1.25 }
};
function estimateCost(model, usage, prices = DEFAULT_PRICES) {
  const undated = model.replace(/-\d{8}$/, "");
  const price = Object.hasOwn(prices, model) ? prices[model] : Object.hasOwn(prices, undated) ? prices[undated] : void 0;
  if (!price) return null;
  return (usage.input * price.input + usage.output * price.output + usage.cacheRead * price.cacheRead + usage.cacheCreation * price.cacheCreation) / 1e6;
}

// src/dashboard/agents-view.ts
async function agentsView(root, env, pricing) {
  const projects = (await (0, import_promises4.readdir)(root, { withFileTypes: true })).filter((x) => x.isDirectory() && !x.name.startsWith(".") && x.name !== "node_modules");
  const prices = { ...DEFAULT_PRICES, ...pricing };
  const projectsDir = defaultProjectsDir(env);
  const sessions = [];
  for (const { name } of projects) {
    await new Promise((r) => setImmediate(r));
    const data = projectSessions((0, import_node_path28.join)(root, name), projectsDir);
    for (const { file: _file, ...session } of data.sessions) {
      sessions.push({
        ...session,
        project: name,
        costs: Object.fromEntries(Object.entries(session.usageByModel).map(([model, usage]) => [model, session.cacheOneHourByModel[model] || session.usageGapsByModel[model]?.some((field2) => field2 === "input" || field2 === "output") ? null : estimateCost(model, usage, prices)]))
      });
    }
  }
  sessions.sort((a, b) => b.end.localeCompare(a.end));
  return { sessions, note: "Hist\xF3ricos locais; estado em tempo real indispon\xEDvel. Custos s\xE3o estimativas da API padr\xE3o; cache criado considera 5 minutos. Campos de cache ausentes s\xE3o presumidos zero; entrada ou sa\xEDda ausente e cache de 1 hora tornam o custo indispon\xEDvel." };
}

// src/dashboard/capabilities-view.ts
var import_promises5 = require("node:fs/promises");
var import_node_path32 = require("node:path");
var import_node_os6 = require("node:os");
init_catalog();

// src/skills/mcps.ts
var import_node_fs31 = require("node:fs");
var import_node_os5 = require("node:os");
var import_node_path31 = require("node:path");
function record(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
var jsonFileCache = /* @__PURE__ */ new Map();
function read(path) {
  try {
    const st = (0, import_node_fs31.statSync)(path);
    const sig = `${st.mtimeMs}:${st.size}`;
    const cached = jsonFileCache.get(path);
    if (cached?.sig === sig) return cached.data;
    const data = record(JSON.parse((0, import_node_fs31.readFileSync)(path, "utf8").replace(/^\uFEFF/, "")));
    if (jsonFileCache.size >= 128) jsonFileCache.delete(jsonFileCache.keys().next().value);
    jsonFileCache.set(path, { sig, data });
    return data;
  } catch {
    jsonFileCache.delete(path);
    return {};
  }
}
function discoverMcps(root, userFile = (0, import_node_path31.join)((0, import_node_os5.homedir)(), ".claude.json")) {
  const result = [];
  const add = (servers, origin) => {
    for (const [name, raw] of Object.entries(record(servers))) {
      if (!/^[\w.-]{1,120}$/.test(name)) continue;
      const config = record(raw);
      const type = config.type;
      const transport = type === "http" || type === "sse" || type === "stdio" ? type : typeof config.command === "string" ? "stdio" : "desconhecido";
      const metadata = Array.isArray(config.tools) ? config.tools : null;
      const measured = metadata?.map((item) => {
        const tool = record(item);
        return { name: typeof tool.name === "string" ? tool.name : "", description: typeof tool.description === "string" ? tool.description : "", inputSchema: record(tool.inputSchema) };
      });
      result.push({ name, origin, transport, ...measured ? { tools: measured.length, estimatedTokens: Math.ceil(Buffer.byteLength(JSON.stringify(measured), "utf8") / 4) } : {} });
    }
  };
  add(read((0, import_node_path31.join)(root, ".mcp.json")).mcpServers, "projeto");
  const user = read(userFile);
  add(user.mcpServers, "usuario");
  const projects = record(user.projects);
  const comparable = (path) => process.platform === "win32" ? (0, import_node_path31.resolve)(path).toLowerCase() : (0, import_node_path31.resolve)(path);
  for (const [project, data] of Object.entries(projects)) {
    if (comparable(project) === comparable(root)) add(record(data).mcpServers, "projeto");
  }
  return result.sort((a, b) => a.name.localeCompare(b.name) || a.origin.localeCompare(b.origin));
}

// src/dashboard/capabilities-view.ts
async function capabilitiesView(root, env) {
  const projects = (await (0, import_promises5.readdir)(root, { withFileTypes: true })).filter((x) => x.isDirectory() && !x.name.startsWith(".") && x.name !== "node_modules");
  const config = env.CLAUDE_CONFIG_DIR || (0, import_node_path32.join)((0, import_node_os6.homedir)(), ".claude");
  const userFile = (0, import_node_path32.join)(env.USERPROFILE || env.HOME || (0, import_node_os6.homedir)(), ".claude.json");
  const projectsDir = defaultProjectsDir(env);
  const result = [];
  for (const { name } of projects) {
    await new Promise((r) => setImmediate(r));
    const dir = (0, import_node_path32.join)(root, name);
    result.push({
      name,
      openingTokens: latestOpeningTokens(dir, projectsDir),
      skills: readCatalog(dir, config),
      mcps: discoverMcps(dir, userFile)
    });
  }
  return { projects: result };
}

// src/dashboard/write.ts
var import_node_child_process3 = require("node:child_process");
var import_node_fs33 = require("node:fs");
var import_node_os7 = require("node:os");
var import_node_path33 = require("node:path");
init_log();

// src/plan/edit.ts
var import_node_fs32 = require("node:fs");
init_find();
var FIELDS = ["priority", "target"];
function setPlanMeta(path, patch) {
  const original = (0, import_node_fs32.readFileSync)(path, "utf8");
  const next = applyMeta(original, patch);
  const changed = next !== original;
  if (changed) {
    const before = errorKeys(lintPlanSource(original));
    const added = lintPlanSource(next).filter((p) => p.severity === "erro" && !before.has(key(p)));
    if (added.length) throw new ProjectError(`a meta n\xE3o foi gravada: ${added.map((p) => p.message).join("; ")}`);
    (0, import_node_fs32.writeFileSync)(path, next);
  }
  return { changed, ...readMeta(next) };
}
function applyMeta(source, patch) {
  const bom = source.startsWith("\uFEFF") ? "\uFEFF" : "";
  const text = source.slice(bom.length);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") throw new ProjectError("o plano n\xE3o come\xE7a com o frontmatter (---)");
  let close = lines.findIndex((l, i) => i > 0 && (l.trim() === "---" || l.trim() === "..."));
  if (close < 0) throw new ProjectError("o frontmatter do plano n\xE3o fecha (---)");
  for (const field2 of FIELDS) {
    if (!(field2 in patch) || patch[field2] === void 0) continue;
    const value = normalize3(field2, patch[field2]);
    const active = new RegExp(`^${field2}[ \\t]*:`);
    const at = lines.findIndex((l, i) => i > 0 && i < close && active.test(l));
    if (at >= 0) {
      if (value === null) {
        lines.splice(at, 1);
        close--;
      } else {
        const comment = /\s+#.*$/.exec(lines[at].slice(lines[at].indexOf(":") + 1))?.[0] ?? "";
        lines[at] = `${field2}: ${value}${comment}`;
      }
      continue;
    }
    if (value === null) continue;
    const commented = lines.findIndex((l, i) => i > 0 && i < close && new RegExp(`^#[ \\t]*${field2}[ \\t]*:`).test(l));
    const phases = lines.findIndex((l, i) => i > 0 && i < close && /^phases[ \t]*:/.test(l));
    const insertAt = commented >= 0 ? commented + 1 : phases >= 0 ? phases : close;
    lines.splice(insertAt, 0, `${field2}: ${value}`);
    close++;
  }
  return bom + lines.join(eol);
}
function normalize3(field2, raw) {
  const value = typeof raw === "string" ? raw.trim() : raw;
  if (value === null || value === void 0 || value === "") return null;
  if (typeof value !== "string") throw new ProjectError(`${field2} deve ser texto`);
  if (field2 === "priority") {
    if (!PRIORITIES.includes(value)) throw new ProjectError(`priority "${value}" fora dos valores aceitos: ${PRIORITIES.join(", ")}`);
    return value;
  }
  if (planDate(value) === null) throw new ProjectError(`target "${value}" n\xE3o \xE9 uma data v\xE1lida: use AAAA-MM-DD`);
  return value;
}
function readMeta(source) {
  const lines = source.replace(/^﻿/, "").split(/\r?\n/);
  const close = lines.findIndex((l, i) => i > 0 && (l.trim() === "---" || l.trim() === "..."));
  const read2 = (field2) => {
    const line = lines.slice(1, close).find((l) => new RegExp(`^${field2}[ \\t]*:`).test(l));
    const value = line?.slice(line.indexOf(":") + 1).replace(/\s+#.*$/, "").trim().replace(/^["']|["']$/g, "");
    return value || null;
  };
  return { priority: read2("priority"), target: read2("target") };
}
var key = (p) => `${p.code}\0${p.message}`;
var errorKeys = (problems) => new Set(problems.filter((p) => p.severity === "erro").map(key));

// src/dashboard/write.ts
var import_yaml7 = __toESM(require_dist(), 1);
init_find();
init_catalog();
var PLAN_WRITE_ROUTE = /^\/api\/projects\/([^/]+)\/plans\/([^/]+)\/(?:phases\/([^/]+)\/(approve|reject)|(meta)(\/commit)?)\/?$/;
var PLANS_COLLECTION_ROUTE = /^\/api\/projects\/([^/]+)\/plans\/?$/;
var PROJECT_META_ROUTE = /^\/api\/projects\/([^/]+)\/meta\/?$/;
var TASKS_COLLECTION_ROUTE = /^\/api\/projects\/([^/]+)\/tasks\/?$/;
var TASKS_BATCH_ROUTE = /^\/api\/projects\/([^/]+)\/tasks\/batch\/?$/;
var TASKS_ORDER_ROUTE = /^\/api\/tasks\/order\/?$/;
var TASK_ITEM_ROUTE = /^\/api\/projects\/([^/]+)\/tasks\/([^/]+)(?:\/(review|promote))?\/?$/;
var CONFIG_PREVIEW_ROUTE = /^\/api\/config\/preview\/?$/;
var CONFIG_ROUTE = /^\/api\/config\/?$/;
var PRICING_ROUTE = /^\/api\/config\/pricing\/?$/;
var SKILL_ROUTE = /^\/api\/capabilities\/skills\/(type|active|resolve-type|resolve-active|promote|add)\/?$/;
var isWriteRoute = (pathname) => PLAN_WRITE_ROUTE.test(pathname) || PLANS_COLLECTION_ROUTE.test(pathname) || PRICING_ROUTE.test(pathname) || CONFIG_PREVIEW_ROUTE.test(pathname) || SKILL_ROUTE.test(pathname) || PROJECT_META_ROUTE.test(pathname) || TASKS_ORDER_ROUTE.test(pathname) || TASKS_BATCH_ROUTE.test(pathname) || TASK_ITEM_ROUTE.test(pathname);
var HttpError = class extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
  status;
};
function inside(base, target) {
  const rel = (0, import_node_path33.relative)(base, target);
  return !(0, import_node_path33.isAbsolute)(rel) && rel !== ".." && !rel.startsWith(`..${import_node_path33.sep}`);
}
function assertContained(base, target) {
  let realBase;
  try {
    realBase = import_node_fs33.realpathSync.native(base);
  } catch {
    throw new HttpError(403, "raiz de escrita inacess\xEDvel");
  }
  const rel = (0, import_node_path33.relative)((0, import_node_path33.resolve)(base), (0, import_node_path33.resolve)(target));
  if ((0, import_node_path33.isAbsolute)(rel) || rel === ".." || rel.startsWith(`..${import_node_path33.sep}`)) throw new HttpError(403, "destino fora do limite permitido");
  let cursor2 = (0, import_node_path33.resolve)(base);
  for (const part of rel.split(import_node_path33.sep).filter(Boolean)) {
    cursor2 = (0, import_node_path33.join)(cursor2, part);
    try {
      (0, import_node_fs33.lstatSync)(cursor2);
    } catch (err) {
      if (err.code === "ENOENT") return;
      throw new HttpError(403, "destino de escrita inacess\xEDvel");
    }
    try {
      if (!inside(realBase, import_node_fs33.realpathSync.native(cursor2))) throw new HttpError(403, "destino fora do limite permitido");
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(403, "link de destino inv\xE1lido");
    }
  }
}
function assertTaskTargets(project) {
  const dir = (0, import_node_path33.join)(project, ".dev", "tasks");
  assertContained(project, dir);
  assertContained(project, (0, import_node_path33.join)(dir, "index.md"));
  if (!(0, import_node_fs33.existsSync)(dir)) return;
  for (const name of (0, import_node_fs33.readdirSync)(dir)) if (name.endsWith(".md")) assertContained(project, (0, import_node_path33.join)(dir, name));
}
function assertGitTargets(root, project) {
  let realRoot;
  try {
    realRoot = import_node_fs33.realpathSync.native(root);
  } catch {
    throw new HttpError(403, "raiz de escrita inacess\xEDvel");
  }
  const gitDir = import_node_fs33.realpathSync.native((0, import_node_path33.resolve)(project, git(["rev-parse", "--absolute-git-dir"], project).trim()));
  const common = import_node_fs33.realpathSync.native((0, import_node_path33.resolve)(project, git(["rev-parse", "--git-common-dir"], project).trim()));
  for (const dir of [gitDir, common]) assertContained(realRoot, dir);
  const seen = /* @__PURE__ */ new Set();
  const visit = (path) => {
    assertContained(realRoot, path);
    if (!(0, import_node_fs33.existsSync)(path)) return;
    const real = import_node_fs33.realpathSync.native(path);
    if (seen.has(real)) return;
    seen.add(real);
    if ((0, import_node_fs33.statSync)(path).isDirectory()) {
      for (const entry of (0, import_node_fs33.readdirSync)(path, { withFileTypes: true })) {
        if (entry.isDirectory() || entry.isSymbolicLink()) visit((0, import_node_path33.join)(path, entry.name));
      }
    }
  };
  for (const path of [(0, import_node_path33.join)(gitDir, "HEAD"), (0, import_node_path33.join)(gitDir, "HEAD.lock"), (0, import_node_path33.join)(gitDir, "index"), (0, import_node_path33.join)(gitDir, "index.lock"), (0, import_node_path33.join)(gitDir, "BUILDERDEV_MSG"), (0, import_node_path33.join)(gitDir, "BUILDERDEV_INDEX"), (0, import_node_path33.join)(gitDir, "BUILDERDEV_INDEX.lock"), (0, import_node_path33.join)(gitDir, "logs"), (0, import_node_path33.join)(gitDir, "refs"), (0, import_node_path33.join)(gitDir, "objects"), (0, import_node_path33.join)(common, "objects"), (0, import_node_path33.join)(common, "refs"), (0, import_node_path33.join)(common, "logs"), (0, import_node_path33.join)(common, "packed-refs"), (0, import_node_path33.join)(common, "packed-refs.lock")]) visit(path);
}
function actionFor(pathname) {
  if (CONFIG_ROUTE.test(pathname) || CONFIG_PREVIEW_ROUTE.test(pathname) || PRICING_ROUTE.test(pathname)) return "config.write";
  if (SKILL_ROUTE.test(pathname) || PROJECT_META_ROUTE.test(pathname) || PLANS_COLLECTION_ROUTE.test(pathname) || PLAN_WRITE_ROUTE.test(pathname)) {
    return "project.write";
  }
  if (TASKS_ORDER_ROUTE.test(pathname) || TASKS_BATCH_ROUTE.test(pathname) || TASKS_COLLECTION_ROUTE.test(pathname) || TASK_ITEM_ROUTE.test(pathname)) {
    return "task.write";
  }
  return void 0;
}
async function writeRoute(pathname, body, ctx) {
  const needed = actionFor(pathname);
  if (needed) {
    const decision = authorize(actorOf(ctx), needed);
    if (!decision.allowed) return { status: 403, body: { error: decision.message } };
  }
  const skillAction = SKILL_ROUTE.exec(pathname);
  if (skillAction) {
    try {
      const raw = requireObject(body);
      if (typeof raw.project !== "string" || typeof raw.key !== "string") throw new HttpError(400, "projeto e skill obrigat\xF3rios");
      const project = await findProject(ctx.root, raw.project);
      if (!project) throw new HttpError(404, "projeto n\xE3o encontrado");
      assertContained(ctx.root, project.path);
      const config = ctx.env.CLAUDE_CONFIG_DIR || (0, import_node_path33.join)((0, import_node_os7.homedir)(), ".claude");
      const resolveSkill = (dir, key2) => {
        const skills = keyedSkills(dir, config);
        const exact = skills.find((skill) => skill.key === key2);
        if (exact) return exact;
        const aliases = skills.filter((skill) => skillKey(skill.origin, skill.id) === key2);
        return aliases.length === 1 ? aliases[0] : void 0;
      };
      const chosen = skillAction[1] === "add" ? void 0 : resolveSkill(project.path, raw.key);
      if (skillAction[1] !== "add" && !chosen) throw new HttpError(404, "skill n\xE3o encontrada");
      if (skillAction[1] === "type" || skillAction[1] === "resolve-type") {
        const resolving = skillAction[1] === "resolve-type";
        if (resolving && raw.confirmed !== true) throw new HttpError(422, "confirma\xE7\xE3o necess\xE1ria");
        if (!resolving && (typeof raw.type !== "string" || !SKILL_TYPES.includes(raw.type))) throw new HttpError(422, "tipo inv\xE1lido");
        const target = (0, import_node_path33.join)(project.path, META_FILE);
        assertContained(project.path, target);
        let meta = {};
        if ((0, import_node_fs33.existsSync)(target)) {
          try {
            meta = requireObject(JSON.parse((0, import_node_fs33.readFileSync)(target, "utf8")));
          } catch {
            throw new HttpError(422, "\xEDndice de skills inv\xE1lido");
          }
        }
        if (resolving) {
          const legacy = skillKey(chosen.origin, chosen.id);
          if (keyedSkills(project.path, config).filter((s) => skillKey(s.origin, s.id) === legacy).length < 2 || typeof meta[legacy] !== "string" || !SKILL_TYPES.includes(meta[legacy])) throw new HttpError(409, "classifica\xE7\xE3o legada n\xE3o est\xE1 amb\xEDgua");
          if (Object.hasOwn(meta, chosen.key)) throw new HttpError(409, "a instala\xE7\xE3o j\xE1 possui classifica\xE7\xE3o pr\xF3pria");
          meta[chosen.key] = meta[legacy];
          delete meta[legacy];
        } else meta[chosen.key] = raw.type;
        (0, import_node_fs33.mkdirSync)((0, import_node_path33.join)(project.path, ".dev", ".local"), { recursive: true });
        (0, import_node_fs33.writeFileSync)(target, `${JSON.stringify(meta, null, 2)}
`);
      } else if (skillAction[1] === "active" || skillAction[1] === "resolve-active") {
        const resolving = skillAction[1] === "resolve-active";
        if (resolving && raw.confirmed !== true) throw new HttpError(422, "confirma\xE7\xE3o necess\xE1ria");
        if (!resolving && typeof raw.active !== "boolean") throw new HttpError(422, "active deve ser booleano");
        const target = (0, import_node_path33.join)(project.path, SKILLS_FILE);
        assertContained(project.path, target);
        let content;
        const legacy = skillKey(chosen.origin, chosen.id);
        if (resolving) {
          const catalog = (await Promise.resolve().then(() => (init_catalog(), catalog_exports))).readCatalog(project.path, config);
          if (!catalog.find((s) => s.key === chosen.key)?.legacyDisabled) throw new HttpError(409, "desativa\xE7\xE3o legada n\xE3o est\xE1 amb\xEDgua");
        } else if ((await Promise.resolve().then(() => (init_catalog(), catalog_exports))).readCatalog(project.path, config).find((s) => s.key === chosen.key)?.legacyDisabled) throw new HttpError(409, "resolva a desativa\xE7\xE3o legada primeiro");
        try {
          content = disabledSkillsDocument(project.path, chosen.key, resolving ? false : raw.active, resolving || resolveSkill(project.path, legacy) ? legacy : void 0);
        } catch {
          throw new HttpError(422, "skills.yml inv\xE1lido");
        }
        (0, import_node_fs33.mkdirSync)((0, import_node_path33.join)(project.path, ".dev"), { recursive: true });
        (0, import_node_fs33.writeFileSync)(target, content);
      } else {
        const adding = skillAction[1] === "add";
        if (!adding && raw.confirmed !== true) throw new HttpError(422, "confirma\xE7\xE3o necess\xE1ria");
        if (adding && typeof raw.sourceProject !== "string") throw new HttpError(400, "projeto de origem obrigat\xF3rio");
        const origin = adding ? await findProject(ctx.root, raw.sourceProject) : project;
        if (!origin) throw new HttpError(404, "projeto de origem n\xE3o encontrado");
        assertContained(ctx.root, origin.path);
        const skill = resolveSkill(origin.path, raw.key);
        if (!skill || skill.origin !== "projeto" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(skill.name) || skill.name === "." || skill.name === "..") throw new HttpError(422, "somente skills locais do projeto podem ser promovidas");
        const source = (0, import_node_path33.dirname)(skill.path);
        assertContained(origin.path, source);
        const visit = (path) => {
          const entry = (0, import_node_fs33.lstatSync)(path);
          if (entry.isSymbolicLink()) throw new HttpError(403, "links n\xE3o s\xE3o permitidos na skill");
          if (entry.isDirectory()) for (const name of (0, import_node_fs33.readdirSync)(path)) visit((0, import_node_path33.join)(path, name));
          else if (!entry.isFile()) throw new HttpError(403, "arquivo de skill inv\xE1lido");
        };
        visit(source);
        if (!adding) (0, import_node_fs33.mkdirSync)(config, { recursive: true });
        const targetBase = adding ? project.path : config;
        const target = adding ? (0, import_node_path33.join)(targetBase, ".claude", "skills", skill.name) : (0, import_node_path33.join)(targetBase, "skills", skill.name);
        assertContained(targetBase, target);
        if ((0, import_node_fs33.existsSync)(target)) throw new HttpError(409, "skill de destino j\xE1 existe");
        (0, import_node_fs33.mkdirSync)((0, import_node_path33.dirname)(target), { recursive: true });
        try {
          (0, import_node_fs33.mkdirSync)(target);
        } catch (err) {
          if (err.code === "EEXIST") throw new HttpError(409, "skill de destino j\xE1 existe");
          throw err;
        }
        try {
          for (const name of (0, import_node_fs33.readdirSync)(source)) (0, import_node_fs33.cpSync)((0, import_node_path33.join)(source, name), (0, import_node_path33.join)(target, name), { recursive: true, force: false, errorOnExist: true });
        } catch (err) {
          (0, import_node_fs33.rmSync)(target, { recursive: true, force: true });
          throw err;
        }
      }
      return { status: 200, body: { ok: true } };
    } catch (err) {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      throw err;
    }
  }
  if (PRICING_ROUTE.test(pathname)) {
    try {
      const raw = requireObject(body);
      const prices = requireObject(raw.pricing);
      const pricing = {};
      for (const [model, value] of Object.entries(prices)) {
        if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(model)) throw new HttpError(422, "modelo inv\xE1lido");
        const price = requireObject(value);
        for (const key2 of ["input", "output", "cacheRead", "cacheCreation"]) {
          if (typeof price[key2] !== "number" || !Number.isFinite(price[key2]) || price[key2] < 0) throw new HttpError(422, "pre\xE7o inv\xE1lido");
        }
        pricing[model] = { input: price.input, output: price.output, cacheRead: price.cacheRead, cacheCreation: price.cacheCreation };
      }
      const updated = updateUserConfig({ pricing }, ctx.configDir, ctx.env);
      ctx.onConfigChange?.(updated);
      return { status: 200, body: { ...updated, defaultRootDir: defaultRootDir() } };
    } catch (err) {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      throw err;
    }
  }
  if (CONFIG_PREVIEW_ROUTE.test(pathname)) {
    try {
      const root = resolveConfigRoot(requireObject(body).rootDir);
      const projects = await listBuilderdevProjects(root);
      return { status: 200, body: { projects: projects.map((project) => project.name) }, readOnly: true };
    } catch (err) {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      return { status: 422, body: { error: "N\xE3o foi poss\xEDvel listar os projetos desta pasta." } };
    }
  }
  if (CONFIG_ROUTE.test(pathname)) {
    try {
      return writeConfigRoute(body, ctx);
    } catch (err) {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      throw err;
    }
  }
  try {
    let reply = null;
    const projectMetaMatch = PROJECT_META_ROUTE.exec(pathname);
    if (projectMetaMatch) {
      reply = await writeProjectMetaRoute(projectMetaMatch[1], body, ctx);
    } else if (TASKS_ORDER_ROUTE.test(pathname)) {
      reply = await writeTasksOrderRoute(body, ctx);
    } else if (TASKS_BATCH_ROUTE.test(pathname)) {
      const m = TASKS_BATCH_ROUTE.exec(pathname);
      reply = await writeTasksBatchRoute(m[1], body, ctx);
    } else if (TASKS_COLLECTION_ROUTE.test(pathname)) {
      const m = TASKS_COLLECTION_ROUTE.exec(pathname);
      reply = await writeTaskCreateRoute(m[1], body, ctx);
    } else if (TASK_ITEM_ROUTE.test(pathname)) {
      const m = TASK_ITEM_ROUTE.exec(pathname);
      reply = await writeTaskItemRoute(m[1], m[2], m[3], body, ctx);
    } else if (PLANS_COLLECTION_ROUTE.test(pathname)) {
      const m = PLANS_COLLECTION_ROUTE.exec(pathname);
      reply = await writePlanCreateRoute(m[1], body, ctx);
    } else {
      const m = PLAN_WRITE_ROUTE.exec(pathname);
      if (!m) return null;
      reply = await writePlanRoute(m, body, ctx);
    }
    if (reply.status >= 200 && reply.status < 300 && ctx.onWrite) {
      const notify = ctx.onWrite;
      setImmediate(() => notify({ pathname }));
    }
    return reply;
  } catch (err) {
    if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
    throw err;
  }
}
async function requireBuilderdevProject(root, rawName) {
  const name = decodeSegment(rawName);
  if (name === null) throw new HttpError(404, "rota inv\xE1lida");
  const project = await findProject(root, name);
  if (!project) throw new HttpError(404, `projeto "${name}" n\xE3o encontrado na raiz`);
  if (project.kind !== "builderdev") throw new HttpError(404, `"${name}" n\xE3o usa o BuilderDev`);
  assertContained(root, project.path);
  assertContained(project.path, (0, import_node_path33.join)(project.path, ".dev"));
  return project;
}
async function writePlanCreateRoute(rawName, body, ctx) {
  const project = await requireBuilderdevProject(ctx.root, rawName);
  const raw = requireObject(body);
  const title = typeof raw.title === "string" ? raw.title.replace(/\s+/g, " ").trim() : "";
  if (!title) throw new HttpError(422, "t\xEDtulo do plano obrigat\xF3rio");
  const contextText = typeof raw.context === "string" && raw.context.trim() ? raw.context.trim() : `Plano criado pelo painel para entregar: ${title}.`;
  const priority = raw.priority === "alta" || raw.priority === "media" || raw.priority === "baixa" ? raw.priority : void 0;
  const target = typeof raw.target === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.target.trim()) ? raw.target.trim() : void 0;
  const plansDir = (0, import_node_path33.join)(project.path, PLANS_DIR);
  assertContained(project.path, plansDir);
  const baseSlug = title.normalize("NFD").replace(new RegExp("\\p{Diacritic}", "gu"), "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "novo-plano";
  let planId2 = baseSlug;
  let suffix = 2;
  while ((0, import_node_fs33.existsSync)((0, import_node_path33.join)(plansDir, `${planId2}.md`))) {
    planId2 = `${baseSlug}-${suffix++}`;
  }
  const dest = (0, import_node_path33.join)(plansDir, `${planId2}.md`);
  assertContained(project.path, dest);
  const created = (ctx.now ? ctx.now() : /* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const phaseTitle = `Entrega inicial de ${title}`.slice(0, 80);
  const frontmatterObj = {
    id: planId2,
    title,
    created,
    type: "feature",
    ...priority ? { priority } : {},
    ...target ? { target } : {},
    phases: [
      {
        id: "f1",
        title: phaseTitle,
        files: ["src/"],
        verify: ["npm test"],
        commit_msg: `feat: ${title}`
      }
    ]
  };
  const headingTitle = (s) => s.replace(/(^|\s)(#+)$/, (_match, space, hashes) => `${space}${hashes.replace(/#/g, "\\#")}`);
  const yamlBlock = (0, import_yaml7.stringify)(frontmatterObj, { lineWidth: 0 }).replace(/\r?\n+$/, "");
  const source = [
    "---",
    yamlBlock,
    "---",
    "",
    `# ${headingTitle(title)}`,
    "",
    "## Contexto",
    "",
    contextText,
    "",
    `## f1 \xB7 ${headingTitle(phaseTitle)}`,
    "",
    "### Objetivo",
    "",
    `Entregar ${title}.`,
    "",
    "### Escopo",
    "",
    "#### C\xF3digo",
    "",
    `- Implementar ${title} nos arquivos declarados em \`files\`.`,
    "",
    "### Valida\xE7\xE3o visual",
    "",
    "- (auto) Rodar `npm test` e confirmar passagem.",
    `- (humano) Conferir a entrega de "${title}".`,
    ""
  ].join("\n");
  const lintErrors = lintPlanSource(source).filter((p) => p.severity === "erro");
  if (lintErrors.length) {
    throw new HttpError(422, `n\xE3o foi poss\xEDvel gerar plano v\xE1lido: ${lintErrors.map((p) => p.message).join("; ")}`);
  }
  (0, import_node_fs33.mkdirSync)(plansDir, { recursive: true });
  (0, import_node_fs33.writeFileSync)(dest, source, { encoding: "utf8", flag: "wx" });
  return { status: 201, body: { planId: planId2, planPath: `${PLANS_DIR}/${planId2}.md` } };
}
async function writePlanRoute(m, body, ctx) {
  const project = await requireBuilderdevProject(ctx.root, m[1]);
  const planId2 = decodeSegment(m[2]);
  const phaseId2 = m[3] === void 0 ? void 0 : decodeSegment(m[3]);
  if (planId2 === null || phaseId2 === null) throw new HttpError(404, "rota inv\xE1lida");
  assertContained(project.path, (0, import_node_path33.join)(project.path, ".dev", "plans"));
  const entry = lookup(() => findPlan(project.path, planId2));
  assertContained(project.path, (0, import_node_path33.join)(project.path, entry.path));
  if (phaseId2 !== void 0) {
    lookup(() => findPhase(entry, phaseId2));
    const ref = `${entry.id}/${phaseId2}`;
    decide(ctx, "plan.decide", m[4] === "approve" ? "aprovar fase" : "rejeitar fase");
    assertContained(project.path, (0, import_node_path33.join)(project.path, ".dev", ".local", "state.json"));
    const expectedCommit = field(body, "commit");
    if (expectedCommit !== void 0 && (typeof expectedCommit !== "string" || !/^[a-f0-9]{40,64}$/.test(expectedCommit))) {
      throw new HttpError(400, "informe o hash do commit conferido");
    }
    if (m[4] === "approve") {
      assertGitTargets(ctx.root, project.path);
      const result2 = conflict(() => approvePhases(project.path, ref, { env: ctx.env, expectedCommit }));
      return { status: 200, body: { refs: result2.refs, hash: result2.hash } };
    }
    const motivo = field(body, "motivo");
    if (typeof motivo !== "string" || !motivo.trim()) throw new HttpError(400, "diga o motivo da rejei\xE7\xE3o");
    assertContained(project.path, (0, import_node_path33.join)(project.path, notePath(entry.id, phaseId2)));
    const result = conflict(() => rejectPhase(project.path, ref, motivo, { env: ctx.env, now: ctx.now?.(), expectedCommit }));
    return { status: 200, body: { ref: result.ref, note: result.note } };
  }
  if (m[6]) {
    assertGitTargets(ctx.root, project.path);
    const hash = commitPlanFile(project.path, entry.path, `docs: meta do plano ${entry.id}`);
    return { status: 200, body: { hash } };
  }
  const patch = {};
  for (const key2 of ["priority", "target"]) {
    const value = field(body, key2);
    if (value !== void 0 && value !== null && typeof value !== "string") {
      throw new HttpError(400, `${key2} deve ser texto ou null`);
    }
    if (value !== void 0) patch[key2] = value;
  }
  if (!Object.keys(patch).length) throw new HttpError(400, "nada a gravar: envie priority e/ou target");
  try {
    const result = setPlanMeta((0, import_node_path33.join)(project.path, entry.path), patch);
    return { status: 200, body: result };
  } catch (err) {
    if (err instanceof ProjectError) throw new HttpError(422, err.message);
    throw err;
  }
}
async function writeProjectMetaRoute(rawName, body, ctx) {
  const project = await requireBuilderdevProject(ctx.root, rawName);
  assertContained(project.path, (0, import_node_path33.join)(project.path, ".dev", "builderdev.json"));
  const raw = requireObject(body);
  const patch = {};
  let touched = false;
  if (raw.projectPriority !== void 0) {
    patch.projectPriority = enumField(raw, "projectPriority", PROJECT_PRIORITIES);
    touched = true;
  }
  if (raw.goal !== void 0) {
    if (raw.goal !== null && typeof raw.goal !== "string") throw new HttpError(400, "goal deve ser texto ou null");
    patch.goal = raw.goal;
    touched = true;
  }
  if (raw.apetite !== void 0) {
    if (raw.apetite !== null && (typeof raw.apetite !== "number" || !Number.isFinite(raw.apetite))) {
      throw new HttpError(400, "apetite deve ser n\xFAmero inteiro ou null");
    }
    patch.apetite = raw.apetite;
    touched = true;
  }
  if (raw.startedAt !== void 0) {
    if (raw.startedAt !== null && typeof raw.startedAt !== "string") {
      throw new HttpError(400, "startedAt deve ser texto AAAA-MM-DD ou null");
    }
    patch.startedAt = raw.startedAt;
    touched = true;
  }
  if (!touched) throw new HttpError(400, "nada a gravar: envie projectPriority, goal, apetite ou startedAt");
  try {
    const meta = writeProjectMeta(project.path, patch);
    return { status: 200, body: meta };
  } catch (err) {
    if (err instanceof ProjectMetaError || err instanceof ProjectError) throw new HttpError(422, err.message);
    throw err;
  }
}
async function writeTaskCreateRoute(rawName, body, ctx) {
  const project = await requireBuilderdevProject(ctx.root, rawName);
  assertTaskTargets(project.path);
  const raw = requireObject(body);
  if (raw.title === void 0) throw new HttpError(400, 'campo "title" obrigat\xF3rio');
  if (typeof raw.title !== "string") throw new HttpError(400, "title deve ser texto");
  if (!raw.title.trim()) throw new HttpError(422, "t\xEDtulo da tarefa n\xE3o pode estar vazio");
  const input = {
    title: raw.title,
    ...raw.id !== void 0 ? { id: requireString(raw, "id") } : {},
    ...raw.status !== void 0 ? { status: enumField(raw, "status", TASK_STATUSES) } : {},
    ...raw.owner !== void 0 ? { owner: enumField(raw, "owner", TASK_OWNERS) } : {},
    ...raw.urgency !== void 0 ? { urgency: enumField(raw, "urgency", TASK_LEVELS) } : {},
    ...raw.importance !== void 0 ? { importance: enumField(raw, "importance", TASK_LEVELS) } : {},
    ...raw.module !== void 0 ? { module: optionalStringOrNull(raw, "module") } : {},
    ...raw.tags !== void 0 ? { tags: stringListField(raw, "tags") } : {},
    ...raw.skills !== void 0 ? { skills: stringListField(raw, "skills") } : {},
    ...raw.plan !== void 0 ? { plan: optionalStringOrNull(raw, "plan") } : {},
    ...raw.order !== void 0 ? { order: integerField(raw, "order") } : {},
    ...raw.body !== void 0 ? { body: requireString(raw, "body") } : {}
  };
  const task = runTaskOp(() => createTask(project.path, input, { env: ctx.env, now: ctx.now?.() }));
  return { status: 201, body: { task: { ...task, project: project.name } } };
}
async function writeTaskItemRoute(rawName, rawId, subAction, body, ctx) {
  const project = await requireBuilderdevProject(ctx.root, rawName);
  assertTaskTargets(project.path);
  const id2 = decodeSegment(rawId);
  if (id2 === null) throw new HttpError(404, "rota inv\xE1lida");
  if (subAction === "review") {
    decide(ctx, "task.decide", "validar tarefa");
    const raw2 = requireObject(body);
    const action = raw2.action;
    if (action !== "approve" && action !== "reject") {
      throw new HttpError(400, 'action deve ser "approve" ou "reject"');
    }
    const motivo2 = raw2.motivo;
    if (action === "reject" && (typeof motivo2 !== "string" || !motivo2.trim())) {
      throw new HttpError(400, "diga o motivo da rejei\xE7\xE3o");
    }
    if (motivo2 !== void 0 && typeof motivo2 !== "string") throw new HttpError(400, "motivo deve ser texto");
    const expectedUpdated = raw2.updated;
    if (expectedUpdated !== void 0 && expectedUpdated !== null && typeof expectedUpdated !== "string") {
      throw new HttpError(400, "updated deve ser texto ou null");
    }
    const title = raw2.title;
    const taskBody = raw2.body;
    if (title !== void 0 && typeof title !== "string" || taskBody !== void 0 && typeof taskBody !== "string") {
      throw new HttpError(400, "title e body devem ser texto");
    }
    const expected = expectedUpdated === void 0 ? void 0 : { updated: expectedUpdated, title, body: taskBody };
    const task2 = runTaskOp(
      () => reviewTask(project.path, id2, { action, motivo: motivo2, expected }, { env: ctx.env, now: ctx.now?.() })
    );
    return { status: 200, body: { task: { ...task2, project: project.name } } };
  }
  if (subAction === "promote") {
    assertContained(project.path, (0, import_node_path33.join)(project.path, ".dev", "plans"));
    const raw2 = requireObject(body);
    const planId2 = raw2.plan !== void 0 ? requireString(raw2, "plan") : void 0;
    const phaseTitle = raw2.phaseTitle !== void 0 ? requireString(raw2, "phaseTitle") : void 0;
    const files = raw2.files !== void 0 ? stringListField(raw2, "files") : void 0;
    const verify = raw2.verify !== void 0 ? stringListField(raw2, "verify") : void 0;
    const commitMsg = raw2.commit_msg !== void 0 ? requireString(raw2, "commit_msg") : void 0;
    const result = runTaskOp(
      () => promoteTask(project.path, id2, {
        planId: planId2,
        phaseTitle,
        files,
        verify,
        commitMsg,
        now: ctx.now?.()
      })
    );
    return {
      status: 200,
      body: { task: { ...result.task, project: project.name }, planId: result.planId, planPath: result.planPath }
    };
  }
  const raw = requireObject(body);
  const patch = {};
  let touched = false;
  if (raw.title !== void 0) {
    if (typeof raw.title !== "string") throw new HttpError(400, "title deve ser texto");
    if (!raw.title.trim()) throw new HttpError(422, "t\xEDtulo da tarefa n\xE3o pode estar vazio");
    patch.title = raw.title;
    touched = true;
  }
  if (raw.status !== void 0) {
    patch.status = enumField(raw, "status", TASK_STATUSES);
    touched = true;
  }
  if (raw.owner !== void 0) {
    patch.owner = enumField(raw, "owner", TASK_OWNERS);
    touched = true;
  }
  if (raw.urgency !== void 0) {
    patch.urgency = enumField(raw, "urgency", TASK_LEVELS);
    touched = true;
  }
  if (raw.importance !== void 0) {
    patch.importance = enumField(raw, "importance", TASK_LEVELS);
    touched = true;
  }
  if (raw.module !== void 0) {
    patch.module = optionalStringOrNull(raw, "module");
    touched = true;
  }
  if (raw.tags !== void 0) {
    patch.tags = stringListField(raw, "tags");
    touched = true;
  }
  if (raw.skills !== void 0) {
    patch.skills = stringListField(raw, "skills");
    touched = true;
  }
  if (raw.order !== void 0) {
    patch.order = raw.order === null ? null : integerField(raw, "order");
    touched = true;
  }
  if (raw.body !== void 0) {
    patch.body = requireString(raw, "body");
    touched = true;
  }
  if (!touched) throw new HttpError(400, "nada a gravar");
  const motivo = raw.motivo;
  if (motivo !== void 0 && typeof motivo !== "string") throw new HttpError(400, "motivo deve ser texto");
  const task = runTaskOp(
    () => updateTask(project.path, id2, patch, {
      fromBoard: true,
      motivo,
      env: ctx.env,
      now: ctx.now?.()
    })
  );
  return { status: 200, body: { task: { ...task, project: project.name } } };
}
async function writeTasksBatchRoute(rawName, body, ctx) {
  const project = await requireBuilderdevProject(ctx.root, rawName);
  assertTaskTargets(project.path);
  const raw = requireObject(body);
  if (!Array.isArray(raw.ids) || !raw.ids.length) {
    throw new HttpError(400, "ids deve ser uma lista n\xE3o vazia");
  }
  const ids = [];
  for (const item of raw.ids) {
    if (typeof item !== "string" || !item.trim()) throw new HttpError(400, "ids deve conter apenas textos n\xE3o vazios");
    ids.push(item.trim());
  }
  const src = raw.patch !== void 0 ? requireObject(raw.patch) : raw;
  const patch = {};
  let touched = false;
  const action = raw.action ?? src.action;
  if (action !== void 0) {
    if (action !== "archive" && action !== "discard") {
      throw new HttpError(422, "action inv\xE1lida: use archive ou discard");
    }
    patch.status = "descartada";
    touched = true;
  }
  if (raw.archive === true || raw.discard === true || src.archive === true || src.discard === true) {
    patch.status = "descartada";
    touched = true;
  }
  if (src.status !== void 0) {
    patch.status = enumField(src, "status", TASK_STATUSES);
    touched = true;
  }
  if (src.owner !== void 0) {
    patch.owner = enumField(src, "owner", TASK_OWNERS);
    touched = true;
  }
  if (src.urgency !== void 0) {
    patch.urgency = enumField(src, "urgency", TASK_LEVELS);
    touched = true;
  }
  if (src.importance !== void 0) {
    patch.importance = enumField(src, "importance", TASK_LEVELS);
    touched = true;
  }
  if (!touched) throw new HttpError(400, "nada a gravar no lote");
  const motivoRaw = raw.motivo ?? src.motivo;
  if (motivoRaw !== void 0 && typeof motivoRaw !== "string") throw new HttpError(400, "motivo deve ser texto");
  if (patch.status === "concluida" || patch.status === "descartada") {
    decide(ctx, "task.decide", "concluir/descartar tarefa");
  }
  const updated = runTaskOp(
    () => batchUpdateTasks(project.path, ids, patch, {
      fromBoard: true,
      motivo: motivoRaw,
      env: ctx.env,
      now: ctx.now?.()
    })
  );
  return { status: 200, body: { tasks: updated.map((t) => ({ ...t, project: project.name })) } };
}
async function writeTasksOrderRoute(body, ctx) {
  const raw = requireObject(body);
  const moving = requireObject(raw.task);
  const status = enumField(moving, "status", TASK_STATUSES);
  const owner = enumField(moving, "owner", TASK_OWNERS);
  if (!status || !owner || !Array.isArray(raw.order)) {
    throw new HttpError(400, "informe status, respons\xE1vel e a lista de posi\xE7\xF5es");
  }
  if (status === "concluida" || status === "descartada") decide(ctx, "task.decide", "concluir/descartar tarefa");
  const paths = /* @__PURE__ */ new Map();
  async function target(item) {
    const name = requireString(item, "project");
    const id2 = requireString(item, "id");
    if (!SLUG_RE.test(id2)) throw new HttpError(400, "id de tarefa inv\xE1lido");
    const updated = item.updated;
    if (updated !== null && typeof updated !== "string") throw new HttpError(400, "informe a revis\xE3o da tarefa em updated");
    let project = paths.get(name);
    if (!project) {
      project = await requireBuilderdevProject(ctx.root, encodeURIComponent(name));
      assertTaskTargets(project.path);
      paths.set(name, project);
    }
    return { root: project.path, id: id2, updated };
  }
  const task = { ...await target(moving), status, owner };
  const order = [];
  for (const row of raw.order) {
    const item = requireObject(row);
    order.push({ ...await target(item), order: integerField(item, "order") });
  }
  const names = new Map([...paths.values()].map(({ path, name }) => [path, name]));
  const tasks = runTaskOp(() => moveTasksInBoard(task, order, { fromBoard: true, env: ctx.env, now: ctx.now?.() }));
  return { status: 200, body: { tasks: tasks.map(({ root, ...updated }) => ({ ...updated, project: names.get(root) })) } };
}
function runTaskOp(fn) {
  try {
    return fn();
  } catch (err) {
    if (err instanceof TaskConflictError) throw new HttpError(409, err.message);
    if (err instanceof TaskValidationError || err instanceof TaskParseError) throw new HttpError(422, err.message);
    if (err instanceof ProjectError) {
      if (err.message.includes("\xE9 decis\xE3o do humano")) throw new HttpError(403, err.message);
      throw new HttpError(404, err.message);
    }
    throw err;
  }
}
function lookup(fn) {
  try {
    return fn();
  } catch (err) {
    if (err instanceof ProjectError) throw new HttpError(404, err.message);
    throw err;
  }
}
var actorOf = (ctx) => ctx.actor ?? actorFromEnv(ctx.env);
function decide(ctx, action, label) {
  const decision = authorize(actorOf(ctx), action, { label });
  if (!decision.allowed) throw new HttpError(403, decision.message);
}
function conflict(fn) {
  try {
    return fn();
  } catch (err) {
    if (err instanceof ProjectError) throw new HttpError(409, err.message);
    throw err;
  }
}
function requireObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "corpo deve ser um objeto JSON");
  }
  return value;
}
function requireString(raw, key2) {
  const val = raw[key2];
  if (typeof val !== "string") throw new HttpError(400, `${key2} deve ser texto`);
  return val;
}
function optionalStringOrNull(raw, key2) {
  const val = raw[key2];
  if (val === null) return null;
  if (typeof val !== "string") throw new HttpError(400, `${key2} deve ser texto ou null`);
  return val;
}
function stringListField(raw, key2) {
  const val = raw[key2];
  if (!Array.isArray(val) || !val.every((item) => typeof item === "string")) {
    throw new HttpError(400, `${key2} deve ser uma lista de textos`);
  }
  return val;
}
function integerField(raw, key2) {
  const val = raw[key2];
  if (typeof val !== "number" || !Number.isFinite(val)) throw new HttpError(400, `${key2} deve ser n\xFAmero`);
  if (!Number.isInteger(val)) throw new HttpError(422, `${key2} deve ser inteiro`);
  return val;
}
function field(body, key2) {
  return body && typeof body === "object" && !Array.isArray(body) ? body[key2] : void 0;
}
function expandHome(raw) {
  if (raw === "~") return (0, import_node_os7.homedir)();
  if (raw.startsWith("~/") || raw.startsWith("~\\")) return (0, import_node_path33.join)((0, import_node_os7.homedir)(), raw.slice(2));
  return raw;
}
function enumField(raw, key2, allowed) {
  const value = raw[key2];
  if (value === void 0) return void 0;
  if (typeof value !== "string") throw new HttpError(400, `${key2} deve ser texto`);
  if (!allowed.includes(value)) {
    throw new HttpError(422, `${key2} inv\xE1lido: use ${allowed.join(", ")}`);
  }
  return value;
}
function resolveConfigRoot(rootDir) {
  if (typeof rootDir !== "string") throw new HttpError(400, "rootDir deve ser texto");
  const trimmed = rootDir.trim();
  if (!trimmed) throw new HttpError(422, "rootDir n\xE3o pode estar vazio");
  const resolved = (0, import_node_path33.resolve)(expandHome(trimmed));
  if (!(0, import_node_fs33.existsSync)(resolved) || !(0, import_node_fs33.statSync)(resolved).isDirectory()) {
    throw new HttpError(422, `pasta n\xE3o encontrada: ${rootDir}`);
  }
  return resolved;
}
function writeConfigRoute(body, ctx) {
  const raw = requireObject(body);
  const patch = {};
  let touched = false;
  if (raw.rootDir !== void 0) {
    patch.rootDir = resolveConfigRoot(raw.rootDir);
    touched = true;
  }
  for (const key2 of ["onboardingDone", "railCollapsed", "openAtLogin"]) {
    if (raw[key2] !== void 0) {
      if (typeof raw[key2] !== "boolean") throw new HttpError(400, `${key2} deve ser booleano`);
      patch[key2] = raw[key2];
      touched = true;
    }
  }
  const theme = enumField(raw, "theme", THEME_MODES);
  if (theme !== void 0) {
    patch.theme = theme;
    touched = true;
  }
  const editor = enumField(raw, "editor", EDITORS);
  if (editor !== void 0) {
    patch.editor = editor;
    touched = true;
  }
  const terminal = enumField(raw, "terminal", TERMINALS);
  if (terminal !== void 0) {
    patch.terminal = terminal;
    touched = true;
  }
  if (raw.wipLimit !== void 0) {
    if (!raw.wipLimit || typeof raw.wipLimit !== "object" || Array.isArray(raw.wipLimit)) {
      throw new HttpError(400, "wipLimit deve ser um objeto");
    }
    const wip = raw.wipLimit;
    const wipPatch = {};
    for (const key2 of ["foco", "ativo"]) {
      const value = wip[key2];
      if (value !== void 0) {
        if (typeof value !== "number" || !Number.isFinite(value)) {
          throw new HttpError(400, `wipLimit.${key2} deve ser n\xFAmero`);
        }
        if (!Number.isInteger(value) || value < 1) {
          throw new HttpError(422, `wipLimit.${key2} deve ser inteiro maior ou igual a 1`);
        }
        wipPatch[key2] = value;
      }
    }
    if (!Object.keys(wipPatch).length) throw new HttpError(400, "wipLimit vazio: envie foco e/ou ativo");
    patch.wipLimit = wipPatch;
    touched = true;
  }
  if (!touched) throw new HttpError(400, "nada a gravar");
  const updated = updateUserConfig(patch, ctx.configDir, ctx.env);
  if (patch.rootDir !== void 0 && (0, import_node_path33.resolve)(updated.rootDir) !== (0, import_node_path33.resolve)(ctx.root)) {
    ctx.setRoot?.(updated.rootDir);
  }
  ctx.onConfigChange?.(updated);
  return { status: 200, body: { ...updated, defaultRootDir: defaultRootDir() } };
}
function decodeSegment(raw) {
  let value;
  try {
    value = decodeURIComponent(raw);
  } catch {
    return null;
  }
  return value && !/[/\\\0]/.test(value) ? value : null;
}
function commitPlanFile(root, path, message) {
  if (!hasCommits(root)) throw new HttpError(409, "reposit\xF3rio sem commits");
  if (!git(["status", "--porcelain", "--", path], root).trim()) throw new HttpError(409, "o plano n\xE3o tem altera\xE7\xE3o sem commit");
  const gitDir = git(["rev-parse", "--absolute-git-dir"], root).trim();
  const head = git(["rev-parse", "HEAD"], root).trim();
  const blob = git(["hash-object", "-w", "--", path], root).trim();
  const mode = /^(\d{6}) /.exec(git(["ls-files", "-s", "--", path], root))?.[1] ?? "100644";
  const index = (0, import_node_path33.join)(gitDir, "BUILDERDEV_INDEX");
  const msgFile = (0, import_node_path33.join)(gitDir, "BUILDERDEV_MSG");
  try {
    const withIndex = (args) => (0, import_node_child_process3.execFileSync)("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_INDEX_FILE: index } });
    withIndex(["read-tree", head]);
    withIndex(["update-index", "--add", "--cacheinfo", `${mode},${blob},${path}`]);
    const tree = withIndex(["write-tree"]).trim();
    (0, import_node_fs33.writeFileSync)(msgFile, `${message}
`);
    const hash = git(["commit-tree", tree, "-p", head, "-F", msgFile], root).trim();
    git(["update-ref", "-m", `builderdev dashboard: ${message}`, "HEAD", hash, head], root);
    git(["update-index", "--add", "--cacheinfo", `${mode},${blob},${path}`], root);
    return hash;
  } catch (err) {
    if (err instanceof GitError) throw err;
    throw new GitError(`git: ${err.message}`, []);
  } finally {
    (0, import_node_fs33.rmSync)(index, { force: true });
    (0, import_node_fs33.rmSync)(msgFile, { force: true });
  }
}

// src/dashboard/server.ts
var HOST = "127.0.0.1";
var CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2"
};
async function startServer({
  root,
  port: port2,
  uiDir,
  env = process.env,
  configDir,
  onConfigChange,
  onWrite,
  harness,
  credentials = []
}) {
  const ui = (0, import_node_path34.resolve)(uiDir);
  const token = (0, import_node_crypto10.randomBytes)(24).toString("base64url");
  let currentRoot = (0, import_node_path34.resolve)(root);
  let pending = null;
  let lastScan = null;
  let scanGen = 0;
  const SCAN_FRESH_MS = 1e4;
  const SCAN_STALE_MS = 6e4;
  const scanSnapshotFile = () => {
    try {
      return (0, import_node_path34.join)(resolveConfigDir(configDir, env), "last-scan-v1.json");
    } catch {
      return null;
    }
  };
  try {
    const snapFile = scanSnapshotFile();
    if (snapFile && (0, import_node_fs34.existsSync)(snapFile)) {
      const saved = JSON.parse((0, import_node_fs34.readFileSync)(snapFile, "utf8"));
      if (saved && saved.root === currentRoot && Array.isArray(saved.projects)) {
        lastScan = { value: saved, at: 0 };
      }
    }
  } catch {
  }
  const saveScanSnapshot = (result) => {
    const snapFile = scanSnapshotFile();
    if (!snapFile) return;
    try {
      (0, import_node_fs34.mkdirSync)((0, import_node_path34.dirname)(snapFile), { recursive: true });
      (0, import_node_fs34.writeFileSync)(snapFile, JSON.stringify(result), "utf8");
    } catch {
    }
  };
  const planResponseCache = /* @__PURE__ */ new Map();
  const invalidateScan = () => {
    scanGen++;
    pending = null;
    lastScan = null;
    planResponseCache.clear();
  };
  const setRoot = (newRoot) => {
    currentRoot = (0, import_node_path34.resolve)(newRoot);
    invalidateScan();
  };
  const runScan = () => {
    if (!pending) {
      const gen = scanGen;
      pending = scanRoot(currentRoot).then((result) => {
        if (gen === scanGen) {
          lastScan = { value: result, at: Date.now() };
          saveScanSnapshot(result);
        }
        return result;
      }).finally(() => {
        if (gen === scanGen) pending = null;
      });
    }
    return pending;
  };
  const scan = (fresh = false) => {
    if (!fresh && lastScan) {
      const age = Date.now() - lastScan.at;
      if (age < SCAN_FRESH_MS) return Promise.resolve(lastScan.value);
      if (lastScan.at === 0 || age < SCAN_STALE_MS) {
        if (!pending) {
          const gen = scanGen;
          setTimeout(() => {
            if (gen === scanGen && !pending) void runScan().catch(() => void 0);
          }, 300).unref();
        }
        return Promise.resolve(lastScan.value);
      }
    }
    return runScan();
  };
  let writing = Promise.resolve();
  const serial = (fn) => {
    const run = writing.then(fn, fn);
    writing = run.catch(() => void 0);
    return run;
  };
  const service = createHarnessService({
    root: () => currentRoot,
    projects: async () => (await scan()).projects.map(({ name, path, kind, lastActivity }) => ({ name, path, kind, lastActivity })),
    configDir,
    env,
    version: package_default.version,
    runner: harness?.runner
  });
  let actualPort = port2;
  const server2 = (0, import_node_http.createServer)((req, res) => {
    handle(req, res, {
      service,
      credentials,
      getRoot: () => currentRoot,
      setRoot,
      configDir,
      onConfigChange,
      onWrite,
      port: actualPort,
      ui,
      scan,
      invalidateScan,
      planResponseCache,
      token,
      env,
      serial
    }).catch((err) => {
      send(res, 500, "text/plain; charset=utf-8", `erro interno: ${err.message}`);
    });
  });
  await new Promise((done, fail) => {
    server2.once("error", fail);
    server2.listen(port2, HOST, () => {
      server2.off("error", fail);
      done();
    });
  });
  actualPort = server2.address().port;
  return {
    url: `http://${HOST}:${actualPort}`,
    port: actualPort,
    token,
    server: server2,
    scan: () => runScan(),
    setRoot,
    close: () => new Promise((done) => {
      server2.close(() => done());
      server2.closeAllConnections();
    })
  };
}
var TOKEN_HEADER = "x-builderdev-token";
var BODY_MAX = 16 * 1024;
async function handle(req, res, ctx) {
  const host = (req.headers.host ?? "").toLowerCase();
  const allowed = [`${HOST}:${ctx.port}`, `localhost:${ctx.port}`];
  if (!allowed.includes(host)) {
    return send(res, 403, "text/plain; charset=utf-8", "host n\xE3o permitido");
  }
  const reqUrl = new URL(req.url ?? "/", `http://${HOST}`);
  const pathname = reqUrl.pathname;
  if (isV1Path(pathname)) {
    return handleV1(req, res, pathname, reqUrl.search, {
      service: ctx.service,
      origin: `http://${host}`,
      readJson: readJson2,
      send: (response, status, body, headers) => send(response, status, CONTENT_TYPES[".json"], body, headers),
      // O token da página vale o ator do processo (uma sessão de agente continua sendo agente). Credenciais extras
      // trazem o ator que o host lhes deu. Nada no corpo ou nos cabeçalhos escolhe o papel.
      authenticate(request) {
        const received = request.headers[TOKEN_HEADER];
        if (sameToken(received, ctx.token)) return actorFromEnv(ctx.env);
        let actor = null;
        for (const credential of ctx.credentials) if (sameToken(received, credential.token)) actor ??= credential.actor;
        return actor;
      }
    });
  }
  if (req.method === "POST") {
    if (req.headers.origin !== `http://${host}` || !sameToken(req.headers[TOKEN_HEADER], ctx.token)) {
      return send(res, 403, "text/plain; charset=utf-8", "proibido");
    }
    let body;
    try {
      body = await readJson2(req, TASKS_ORDER_ROUTE.test(pathname) ? 512 * 1024 : BODY_MAX);
    } catch (err) {
      return sendJson(res, err.status ?? 400, { error: err.message });
    }
    const reply = await ctx.serial(
      () => writeRoute(pathname, body, {
        root: ctx.getRoot(),
        env: ctx.env,
        configDir: ctx.configDir,
        setRoot: ctx.setRoot,
        onConfigChange: ctx.onConfigChange,
        onWrite: ctx.onWrite
      })
    );
    if (!reply) return sendJson(res, 404, { error: "rota desconhecida" });
    if (!reply.readOnly && reply.status >= 200 && reply.status < 300) ctx.invalidateScan();
    return sendJson(res, reply.status, reply.body);
  }
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET, POST");
    return send(res, 405, "text/plain; charset=utf-8", "s\xF3 GET e POST");
  }
  if (isWriteRoute(pathname)) {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { error: "esta rota s\xF3 aceita POST" });
  }
  if (pathname === "/api/config" || pathname === "/api/config/") {
    return sendJson(res, 200, { ...readUserConfig(ctx.configDir, ctx.env), defaultRootDir: defaultRootDir() });
  }
  if (pathname === "/api/projects") {
    const fresh = reqUrl.searchParams.get("fresh") === "1";
    return send(res, 200, CONTENT_TYPES[".json"], JSON.stringify(await ctx.scan(fresh)));
  }
  if (pathname === "/api/memory" || pathname === "/api/memory/") {
    if (!sameToken(req.headers[TOKEN_HEADER], ctx.token) || req.headers.origin !== void 0 && req.headers.origin !== `http://${host}`) {
      return send(res, 403, "text/plain; charset=utf-8", "proibido");
    }
    return sendJson(res, 200, { entries: await memoryView(ctx.getRoot()) });
  }
  if (pathname === "/api/agents" || pathname === "/api/agents/") {
    if (!sameToken(req.headers[TOKEN_HEADER], ctx.token) || req.headers.origin !== void 0 && req.headers.origin !== `http://${host}`) {
      return send(res, 403, "text/plain; charset=utf-8", "proibido");
    }
    return sendJson(res, 200, await agentsView(ctx.getRoot(), ctx.env, readUserConfig(ctx.configDir, ctx.env).pricing));
  }
  if (pathname === "/api/capabilities" || pathname === "/api/capabilities/") {
    if (!sameToken(req.headers[TOKEN_HEADER], ctx.token) || req.headers.origin !== void 0 && req.headers.origin !== `http://${host}`) {
      return send(res, 403, "text/plain; charset=utf-8", "proibido");
    }
    return sendJson(res, 200, await capabilitiesView(ctx.getRoot(), ctx.env));
  }
  if (pathname === "/api/tasks" || pathname === "/api/tasks/") {
    return tasksListRoute(res, ctx.getRoot(), reqUrl.searchParams.get("project"));
  }
  const tasksRoute = PROJECT_TASKS_ROUTE.exec(pathname);
  if (tasksRoute) return projectTasksRoute(res, ctx.getRoot(), tasksRoute[1]);
  const route2 = PROJECT_ROUTE.exec(pathname);
  if (route2) return projectRoute(res, ctx.getRoot(), route2[1], route2[2], ctx.planResponseCache);
  if (pathname.startsWith("/api/")) return sendJson(res, 404, { error: "rota desconhecida" });
  const file = await staticFile(ctx.ui, pathname) ?? (0, import_node_path34.join)(ctx.ui, "index.html");
  const type = CONTENT_TYPES[(0, import_node_path34.extname)(file).toLowerCase()] ?? "application/octet-stream";
  let content;
  try {
    content = await (0, import_promises6.readFile)(file);
  } catch {
    return send(res, 404, "text/plain; charset=utf-8", "UI n\xE3o encontrada: rode npm run build");
  }
  send(res, 200, type, (0, import_node_path34.basename)(file) === "index.html" ? withToken(content.toString("utf8"), ctx.token) : content);
}
function withToken(html, token) {
  const meta = `<meta name="builderdev-token" content="${token}" />`;
  const placeholder = /<meta name="builderdev-token" content="[^"]*"\s*\/?>/;
  if (placeholder.test(html)) return html.replace(placeholder, meta);
  if (/<\/head>/i.test(html)) return html.replace(/<\/head>/i, `${meta}
</head>`);
  return html.replace(/^(<!doctype html>)?/i, (doctype) => `${doctype}${meta}`);
}
function sameToken(received, token) {
  if (typeof received !== "string") return false;
  const a = Buffer.from(received);
  const b = Buffer.from(token);
  return a.length === b.length && (0, import_node_crypto10.timingSafeEqual)(a, b);
}
async function readJson2(req, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw Object.assign(new Error("corpo grande demais"), { status: 413 });
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error("corpo n\xE3o \xE9 JSON v\xE1lido"), { status: 400 });
  }
}
var PROJECT_ROUTE = /^\/api\/projects\/([^/]+)(?:\/plans\/([^/]+))?\/?$/;
var PROJECT_TASKS_ROUTE = /^\/api\/projects\/([^/]+)\/tasks\/?$/;
async function tasksListRoute(res, root, projectFilter) {
  if (projectFilter !== null && projectFilter !== "") {
    if (/[/\\\0]/.test(projectFilter)) return sendJson(res, 404, { error: "projeto n\xE3o encontrado" });
    const proj = await findProject(root, projectFilter);
    if (!proj) return sendJson(res, 404, { error: `projeto "${projectFilter}" n\xE3o encontrado na raiz` });
    if (proj.kind !== "builderdev") return sendJson(res, 200, { tasks: [] });
    return sendJson(res, 200, { tasks: listTasks(proj.path).map((t) => ({ ...t, project: proj.name })) });
  }
  const projects = await listBuilderdevProjects(root);
  const tasks = projects.flatMap((p) => listTasks(p.path).map((t) => ({ ...t, project: p.name })));
  return sendJson(res, 200, { tasks });
}
async function projectTasksRoute(res, root, rawName) {
  const name = decodeSegment2(rawName);
  if (name === null) return sendJson(res, 404, { error: "projeto n\xE3o encontrado" });
  const project = await findProject(root, name);
  if (!project) return sendJson(res, 404, { error: `projeto "${name}" n\xE3o encontrado na raiz` });
  if (project.kind !== "builderdev") return sendJson(res, 404, { error: `"${name}" n\xE3o usa o BuilderDev` });
  return sendJson(res, 200, { tasks: listTasks(project.path).map((t) => ({ ...t, project: project.name })) });
}
async function projectRoute(res, root, rawName, rawPlan, planCache) {
  const name = decodeSegment2(rawName);
  const planId2 = rawPlan === void 0 ? void 0 : decodeSegment2(rawPlan);
  if (name === null || planId2 === null) return sendJson(res, 404, { error: "projeto n\xE3o encontrado" });
  if (planId2 === void 0) {
    const project2 = await scanProject(root, name);
    if (!project2) return sendJson(res, 404, { error: `projeto "${name}" n\xE3o encontrado na raiz` });
    const page2 = { project: project2, plans: newestFirst(project2.builderdev?.plans ?? []) };
    return sendJson(res, 200, page2);
  }
  const project = await findProject(root, name);
  if (!project) return sendJson(res, 404, { error: `projeto "${name}" n\xE3o encontrado na raiz` });
  if (project.kind !== "builderdev") return sendJson(res, 404, { error: `"${name}" n\xE3o usa o BuilderDev` });
  const cacheKey = `${project.path}\0${planId2}`;
  const stamp = await planFileStamp(project.path, planId2);
  const cached = stamp ? planCache.get(cacheKey) : void 0;
  if (cached && cached.stamp === stamp && Date.now() - cached.at < 15e3) {
    return send(res, 200, CONTENT_TYPES[".json"], cached.body);
  }
  try {
    const body = JSON.stringify(planView(project.path, planId2));
    if (stamp) {
      if (planCache.size >= 48) planCache.delete(planCache.keys().next().value);
      planCache.set(cacheKey, { stamp, at: Date.now(), body });
    }
    return send(res, 200, CONTENT_TYPES[".json"], body);
  } catch (err) {
    if (err instanceof ProjectError) return sendJson(res, 404, { error: err.message });
    return sendJson(res, 500, { error: err.message });
  }
}
async function planFileStamp(projectPath, planId2) {
  const gitStamp = gitRepoStamp(projectPath, true);
  if (!gitStamp) return null;
  const statKey = async (file) => {
    try {
      const st = await (0, import_promises6.stat)(file);
      return `${st.mtimeMs}:${st.size}`;
    } catch {
      return "missing";
    }
  };
  const [planSt, stateSt, metricsSt] = await Promise.all([
    statKey((0, import_node_path34.join)(projectPath, ".dev", "plans", `${planId2}.md`)),
    statKey((0, import_node_path34.join)(projectPath, ".dev", ".local", "state.json")),
    statKey((0, import_node_path34.join)(projectPath, ".dev", ".local", "metrics.jsonl"))
  ]);
  return `${gitStamp}|${planSt}|${stateSt}|${metricsSt}`;
}
function decodeSegment2(raw) {
  let value;
  try {
    value = decodeURIComponent(raw);
  } catch {
    return null;
  }
  return value && !/[/\\\0]/.test(value) ? value : null;
}
function newestFirst(plans) {
  return plans.map((plan, index) => ({ plan, index })).sort((a, b) => (b.plan.created ?? "").localeCompare(a.plan.created ?? "") || b.index - a.index).map((x) => x.plan);
}
async function staticFile(ui, pathname) {
  let decoded2;
  try {
    decoded2 = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded2.includes("\0")) return null;
  const file = (0, import_node_path34.resolve)(ui, `.${decoded2}`);
  const rel = (0, import_node_path34.relative)(ui, file);
  if (!rel || rel.startsWith("..") || (0, import_node_path34.isAbsolute)(rel)) return null;
  try {
    return (await (0, import_promises6.stat)(file)).isFile() ? file : null;
  } catch {
    return null;
  }
}
function sendJson(res, status, body) {
  send(res, status, CONTENT_TYPES[".json"], JSON.stringify(body));
}
function send(res, status, type, body, extra = {}) {
  res.writeHead(status, {
    ...extra,
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'"
  });
  res.end(body);
}

// src/desktop/server-host.ts
var parentPort = process.parentPort;
if (!parentPort) throw new Error("server-host precisa rodar como utilityProcess do Electron");
var port = parentPort;
var server = null;
var post = (message) => port.postMessage(message);
async function start(options) {
  try {
    server = await startServer({
      ...options,
      onConfigChange: (config) => post({ type: "config-change", config }),
      onWrite: (event) => post({ type: "write", pathname: event.pathname })
    });
    post({ type: "ready", url: server.url, port: server.port });
  } catch (err) {
    post({ type: "start-error", message: err.message });
  }
}
port.on("message", ({ data }) => {
  switch (data.type) {
    case "start":
      void start(data.options);
      return;
    case "scan":
      if (!server) {
        post({ type: "scan-result", id: data.id, error: "servidor ainda n\xE3o iniciou" });
        return;
      }
      server.scan().then(
        (scan) => post({ type: "scan-result", id: data.id, scan }),
        (err) => post({ type: "scan-result", id: data.id, error: err.message })
      );
      return;
    case "close":
      void (server ? server.close() : Promise.resolve()).finally(() => {
        post({ type: "closed" });
        process.exit(0);
      });
      return;
  }
});
