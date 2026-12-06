const $ = s => document.querySelector(s);

const S = {
    cfg: null,
    projects: [],
    completed: [],
    pid: null,
    images: [],
    img: null,
    v: null,
    pins: [],
    tool: "select",
    sel: null,
    drag: null,
    seq: 0,
    msgs: [],
    replyTo: null,
    dirty: false,
    view: "all",
    sortMode: "status",
    usage: null,
    usageOpen: false,
    summaryOpen: false,
    lastUpdated: null,
    lastLiveRead: "",
    lastActivity: Date.now(),
    lastAutoLive: 0,
    panel: "overview",
    feedFilter: "all",
    inboxFilter: "all",
    feedReply: null,
    inboxReply: null,
    feedMsgs: [],
    inboxMsgs: [],
    expanded: {}
};

const POSTER = "owner";

const SVGNS = "http://www.w3.org/2000/svg";

const STATUSES = [ "ACTIVE", "BLOCKED", "WAITING-REVIEW", "PROPOSAL", "PAUSED", "DONE" ];

async function api(path, opt = {}) {
    const r = await fetch(path, opt);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || r.statusText);
    return j;
}

const jpost = (m, body) => ({
    method: m,
    headers: {
        "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
});

function toast(t) {
    const e = $("#toast");
    if (typeof _undo !== "undefined") _undo = null;
    e.classList.remove("has-undo");
    e.textContent = t;
    e.classList.add("show");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => e.classList.remove("show"), 3200);
}

const RS = (() => {
    const qp = Number(new URLSearchParams(location.search).get("reloadPoll"));
    const POLL = Number.isFinite(qp) && qp >= 200 ? qp : 3e3;
    const KEPT = "Other windows reloaded. Your unsent text is kept; press Ctrl+R to reload this one.";
    let base = null, polling = false, bumping = false, reloading = false, keyBusy = false, bumpSeq = 0, noteAt = 0;
    const pick = d => ({
        boot: d.boot,
        gen: d.gen,
        version: d.version
    });
    const changed = d => !!base && (d.boot !== base.boot || d.gen !== base.gen || d.version !== base.version);
    const note = () => document.getElementById("reloadNote");
    function showNote() {
        const n = note();
        if (n && n.classList.contains("hidden")) noteAt = Date.now();
        if (n) n.classList.remove("hidden");
    }
    function keep() {
        noteAt = Date.now();
        showNote();
        toast(KEPT);
    }
    function reloadNow() {
        reloading = true;
        location.reload();
    }
    async function poll() {
        if (polling || bumping || reloading) return;
        polling = true;
        const seq = bumpSeq, ctl = new AbortController, t = setTimeout(() => ctl.abort(), 5e3);
        try {
            const d = await (await fetch("/api/reload-gen", {
                cache: "no-store",
                signal: ctl.signal
            })).json();
            if (!d || !d.ok || bumping || reloading || seq !== bumpSeq) return;
            if (!base) {
                base = pick(d);
                return;
            }
            if (!changed(d)) return;
            if (textInProgress()) {
                showNote();
                return;
            }
            reloading = true;
            toast("Updating QTessa Nexus…");
            setTimeout(() => location.reload(), 300);
        } catch (e) {} finally {
            clearTimeout(t);
            polling = false;
        }
    }
    async function bump() {
        bumping = true;
        bumpSeq++;
        const ctl = new AbortController, t = setTimeout(() => ctl.abort(), 3e3);
        try {
            const r = await fetch("/api/reload-all", {
                method: "POST",
                headers: {
                    "X-Nexus-Reload": "1"
                },
                cache: "no-store",
                signal: ctl.signal
            });
            const d = await r.json();
            if (d && d.ok) base = pick(d);
            return d;
        } catch (e) {
            return null;
        } finally {
            clearTimeout(t);
            bumping = false;
        }
    }
    window.addEventListener("keydown", async e => {
        const isReload = e.key === "F5" || (e.ctrlKey || e.metaKey) && !e.altKey && (e.code === "KeyR" || String(e.key).toLowerCase() === "r");
        if (!isReload) return;
        e.preventDefault();
        if (e.repeat || keyBusy || reloading || bumping) return;
        if (Date.now() - noteAt < 2e4 && textInProgress()) {
            reloadNow();
            return;
        }
        keyBusy = true;
        try {
            await bump();
            if (!textInProgress()) {
                reloadNow();
                return;
            }
            keep();
        } finally {
            keyBusy = false;
        }
    }, true);
    if (note()) note().addEventListener("click", reloadNow);
    poll();
    setInterval(poll, POLL);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") poll();
    });
    window.addEventListener("focus", poll);
    window.addEventListener("online", poll);
    return {
        bump: bump,
        keep: keep,
        reloadNow: reloadNow
    };
})();

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;"
}[c]));

const fmtTime = iso => {
    try {
        return new Date(iso).toLocaleString([], {
            month: "short",
            day: "numeric",
            year: "numeric",
            hour: "numeric",
            minute: "2-digit"
        });
    } catch {
        return iso;
    }
};

const DATE_Y = {
    month: "short",
    day: "numeric",
    year: "numeric"
};

const STATUS_ORDER = [ "ACTIVE", "BLOCKED", "WAITING-REVIEW", "PROPOSAL", "QUEUED", "PAUSED", "DONE" ];

function normStatus(s) {
    const u = String(s || "").trim().toUpperCase().replace(/ /g, "-");
    for (const k of STATUS_ORDER) if (u.startsWith(k)) return k;
    if (u.includes("OWNER") || u.includes("REVIEW")) return "WAITING-REVIEW";
    if (u.includes("BUILT") || u.includes("DONE")) return "DONE";
    return "ACTIVE";
}

const PAUSED_LABEL = "Paused";

const WAITING_TAG = "Waiting";

const STATUS_GROUPS = [ WAITING_TAG, "Queued", PAUSED_LABEL, "Done" ];

const _DONE_WORDS = [ "DONE", "COMPLETE", "COMMIT", "ARCHIVE", "BUILT", "APPROVED" ];

const _WAITING_WORDS = [ "OWNER", "REVIEW", "WAITING", "APPROVAL", "CHOICE", "PROPOSAL", "CHANGE-NEEDED", "CHANGES-NEEDED" ];

const _HOLD_WORDS = [ "PAUSE", "PARK", "HOLD", "BLOCK" ];

const _QUEUE_WORDS = [ "QUEUE" ];

const _DRAFT_WORDS = [ "DRAFT" ];

const _WAITING_STRONG = _WAITING_WORDS.filter(w => w !== "PROPOSAL");

const _PROGRESS_WORDS = [ "ACTIVE", "PROGRESS", "BUILD" ];

function normStatusTokens(s) {
    return String(s || "").trim().toUpperCase().replace(/[\s_]+/g, "-");
}

function statusGroup(item) {
    const isObj = item && typeof item === "object";
    const u = normStatusTokens(isObj ? item.status : item);
    const bu = normStatusTokens(isObj ? item.board_status || item.board_label : "");
    const tu = normStatusTokens(isObj ? item.type || (item.proposal_only ? "Proposal" : "") : "");
    const hasAny = (str, words) => words.some(w => str.includes(w));
    if (hasAny(u, _DONE_WORDS) || hasAny(bu, _DONE_WORDS)) {
        const comb = bu ? u + "-" + bu : u;
        if (comb.includes("ARCHIVE")) return {
            rank: 3,
            group: "Done",
            label: "Archived"
        };
        if (comb.includes("COMMIT")) return {
            rank: 3,
            group: "Done",
            label: "Committed"
        };
        if (comb.includes("COMPLETE")) return {
            rank: 3,
            group: "Done",
            label: "Completed"
        };
        return {
            rank: 3,
            group: "Done",
            label: "Done"
        };
    }
    if (hasAny(u, _WAITING_WORDS) || hasAny(bu, _WAITING_WORDS)) {
        return {
            rank: 0,
            group: "Running",
            label: WAITING_TAG
        };
    }
    if (hasAny(u, _HOLD_WORDS) || hasAny(bu, _HOLD_WORDS)) {
        return {
            rank: 2,
            group: "Paused",
            label: PAUSED_LABEL
        };
    }
    if (hasAny(u, _QUEUE_WORDS)) {
        return {
            rank: 1,
            group: "Queued",
            label: "Queued"
        };
    }
    if (hasAny(u, _PROGRESS_WORDS)) {
        return {
            rank: 1,
            group: "Queued",
            label: "Running"
        };
    }
    if (hasAny(bu, _QUEUE_WORDS)) {
        return {
            rank: 1,
            group: "Queued",
            label: "Queued"
        };
    }
    if (!u && tu.includes("PROPOSAL")) {
        return {
            rank: 0,
            group: "Running",
            label: WAITING_TAG
        };
    }
    return {
        rank: 2,
        group: "Paused",
        label: PAUSED_LABEL
    };
}

const GROUP_HEAD = [ "Projects Running", "Queued", "Projects Paused", "Done" ];

const BOARD_COLS = [ {
    cls: "running",
    label: "Pending",
    rank: 0,
    ranks: [ 0, 1 ]
}, {
    cls: "paused",
    label: "Paused",
    rank: 2,
    ranks: [ 2 ]
}, {
    cls: "done",
    label: "Done",
    rank: 3,
    ranks: [ 3 ]
} ];

const colOfRank = r => BOARD_COLS.find(c => c.ranks.includes(r)) || BOARD_COLS[0];

const DONE_RANK = 3;

function sortProjects(list) {
    return list.slice().sort((a, b) => {
        const ga = statusGroup(a).rank;
        const gb = statusGroup(b).rank;
        if (ga !== gb) return ga - gb;
        const ta = Date.parse(a && a.updated || "") || 0;
        const tb = Date.parse(b && b.updated || "") || 0;
        if (tb !== ta) return tb - ta;
        return String(a.pid || "").localeCompare(String(b.pid || "")) || String(a.title || "").localeCompare(String(b.title || ""));
    });
}

function setLastUpdated(iso) {
    S.lastUpdated = iso || (new Date).toISOString();
    renderStatusLabel();
}

function renderLastLive() {
    renderStatusLabel();
}

function latestReadIso() {
    const apps = S.usage && S.usage.apps || {};
    let best = S.usage && (S.usage.last_run || S.usage.mtime);
    Object.values(apps).forEach(a => {
        if (a && a.read_at && (!best || a.read_at > best)) best = a.read_at;
    });
    return best || S.lastLiveRead || S.lastUpdated;
}

function usageFailed() {
    const u = S.usage || {};
    if (u.ok === false) return true;
    if (u.last_run_status && u.last_run_status !== "ok") return true;
    const apps = u.apps || {};
    return Object.values(apps).some(a => a && a.status && a.status !== "ok" && !a.read_at);
}

function statusInfo() {
    const paused = !!S.pausedForUpdate;
    const iso = latestReadIso();
    const d = iso ? new Date(iso) : null;
    const okDate = d && !isNaN(d);
    const ms = okDate ? Math.max(0, Date.now() - d.getTime()) : 0;
    const t = okDate ? clockTime(iso) : "";
    if (usageFailed() && !paused) return {
        cls: "failed",
        text: t ? "Read failed status read, " + t : "Read failed status read"
    };
    if (paused) return {
        cls: "paused",
        text: t ? "Paused status read, " + t : "Paused status read"
    };
    if (!okDate) return {
        cls: "aging",
        text: "Last updated status read, not yet"
    };
    if (ms < AGE_FRESH_MS) return {
        cls: "live",
        text: t && t !== "just now" ? "Live status read, " + t : "Live status read, just now"
    };
    if (ms < AGE_STALE_MS) return {
        cls: "aging",
        text: "Last updated status read, " + t
    };
    return {
        cls: "stale",
        text: "Stale status read, " + t
    };
}

function renderStatusLabel() {
    const el = $("#lastUpdated");
    if (!el) return;
    const a = statusInfo();
    el.className = "status-label " + a.cls;
    el.textContent = a.text;
    el.title = a.text;
}

function touchActivity() {
    S.lastActivity = Date.now();
}

function refreshLabel(text) {
    const btn = $("#refreshBtn");
    if (!btn) return;
    const lab = btn.querySelector(".btn-lab");
    if (lab) lab.textContent = text; else btn.textContent = text;
}

function propBadge(st) {
    const u = String(st || "PROPOSAL").toUpperCase();
    const cls = u === "COMMITTED" ? "committed" : u === "DRAFT" ? "draft" : "proposal";
    return `<span class="tag ${cls}">${esc(u)}</span>`;
}

function linkedListHtml(props, withHead = true) {
    if (!props || !props.length) return '<div class="none">No linked proposals yet.</div>';
    const rows = props.map(r => `<div class="prop-row"><span class="pn">${esc(r.title || r.file)}</span>${propBadge(r.status)}</div>`).join("");
    return `<div class="props">${withHead ? "<h3>Linked proposals</h3>" : ""}${rows}</div>`;
}

const BOARD_ORDER = [ "Waiting", "In progress", "Queued", "On hold" ];

const FINISHED_STATUSES = [ "Done", "Completed", "Committed", "Archived" ];

function boardStatus(p) {
    if (p && (p.item === "file" || p.item === "shopping") && (p.board_label || p.board_status)) {
        return p.board_label || p.board_status;
    }
    return statusGroup(p).label;
}

function kindOf(p) {
    return p && (p.card_kind || p.card_type) || (p && p.proposal_only ? "proposal" : "project");
}

const childGroup = f => {
    const g = statusGroup(f).rank;
    return g === DONE_RANK ? "done" : g === 0 ? "waiting" : "open";
};

function isParked(p) {
    return (S.order && S.order.parked || []).includes("p:" + (p.pid || ""));
}

function familyOf(p) {
    const own = statusGroup(p);
    const kids = p.kids || [];
    const waiting = kids.filter(k => k.cg === "waiting").length;
    const hard = kids.filter(k => k.cg === "waiting" && !k.derived && kindOf(k) === "proposal").length;
    let rank = own.rank, quiet = "";
    if (waiting && own.rank !== 0 && !(isParked(p) && (own.rank === 1 || own.rank === 2))) {
        rank = 0;
        quiet = own.label;
    }
    return {
        rank: rank,
        label: own.label,
        quiet: quiet,
        waiting: waiting,
        hard: hard
    };
}

function rankOf(p) {
    return p._fam ? p._fam.rank : statusGroup(p).rank;
}

const STATUS_WORD = {
    waiting: "Waiting",
    running: "Running",
    paused: "Paused",
    done: "Done"
};

function statusKeyOf(p) {
    const fam = p._fam || {
        rank: statusGroup(p).rank,
        quiet: ""
    };
    const waitN = (p.kids || []).filter(k => k.cg === "waiting").length;
    if (fam.quiet || waitN > 0 || fam.rank === 0 || statusGroup(p).rank === 0) return "waiting";
    if (fam.rank === 1) return "running";
    if (fam.rank === 3) return "done";
    return "paused";
}

function boardItems(view, filterText, noStatus) {
    view = view === undefined ? S.view : view;
    const f = (filterText === undefined ? $("#filter")?.value || "" : filterText).toLowerCase();
    const projects = (S.projects || []).map(p => Object.assign({
        item: "project"
    }, p, {
        kids: []
    }));
    const byPid = {};
    projects.forEach(p => {
        if (p.pid) byPid[p.pid] = p;
    });
    const loose = [];
    (S.boardFiles || []).forEach(file => {
        const row = Object.assign({
            item: file.item || "file"
        }, file);
        row.cg = childGroup(row);
        const parent = byPid[row.parent || row.pid];
        if (parent && kindOf(parent) !== "proposal") parent.kids.push(row); else loose.push(row);
    });
    const order = {
        waiting: 0,
        open: 1,
        done: 2
    };
    projects.forEach(p => {
        p.kids.sort((a, b) => order[a.cg] - order[b.cg] || tsOf(b.updated) - tsOf(a.updated) || cardName(a).localeCompare(cardName(b)));
        p._fam = familyOf(p);
    });
    loose.forEach(r => {
        r.kids = [];
        r._fam = {
            rank: statusGroup(r).rank,
            label: statusGroup(r).label,
            quiet: "",
            waiting: 0,
            hard: 0
        };
    });
    let items = projects.concat(loose);
    items = items.map(p => {
        const k = kindOf(p);
        if (view === "projects") {
            if (k === "proposal" || k === "reminder") return null;
            const q = Object.assign({}, p, {
                kids: p.kids.filter(c => kindOf(c) !== "proposal")
            });
            q._fam = familyOf(q);
            return q;
        }
        if (view === "proposals") {
            const pk = p.kids.filter(c => kindOf(c) === "proposal");
            if (k !== "proposal" && !pk.length) return null;
            const q = Object.assign({}, p, {
                kids: pk
            });
            if (k !== "proposal") q._fam = familyOf(q);
            return q;
        }
        if (view === "shopping") {
            const sk = p.kids.filter(c => kindOf(c) === "shopping");
            if (k !== "shopping" && !sk.length) return null;
            const q = Object.assign({}, p, {
                kids: sk
            });
            if (k !== "shopping") q._fam = familyOf(q);
            return q;
        }
        return p;
    }).filter(Boolean);
    if (S.statusFilter && !noStatus) items = items.filter(p => statusKeyOf(p) === S.statusFilter);
    if (!f) return items;
    const blobOf = p => [ p.pid, p.title, p.name, p.project_title, p.summary, p.type, p.status, p.board_status, p.board_label ].join(" ").toLowerCase();
    return items.filter(p => blobOf(p).includes(f) || (p.kids || []).some(c => blobOf(c).includes(f)));
}

const SORT_CYCLE = [ "status", "completion", "updated", "name" ];

const SORT_LABEL = {
    status: "Status",
    completion: "Completion date",
    updated: "Last updated",
    name: "Name"
};

const tsOf = v => Date.parse(v || "") || 0;

function isFinished(p) {
    return FINISHED_STATUSES.includes(boardStatus(p));
}

function completionTs(p) {
    return tsOf(p.completed || p.completed_on || p.completion_date || p.done || p.finished) || (isFinished(p) ? tsOf(p.updated) : 0);
}

function displayTitle(text, pid) {
    let s = String(text || "");
    const id = String(pid || "");
    if (id && (s === id || s.startsWith(id + ":") || s.startsWith(id + " "))) {
        s = s.slice(id.length).replace(/^[:\s]+/, "");
    }
    s = s.replace(/\bP-([A-Z0-9][A-Z0-9-]{1,30})\b/g, "$1");
    return s;
}

function cardName(p) {
    return String(p.title || p.name || p.pid || "");
}

function sortBoard(list) {
    const mode = SORT_CYCLE.includes(S.sortMode) ? S.sortMode : "status";
    return list.slice().sort((a, b) => {
        if (mode === "completion") {
            const fa = isFinished(a) ? 0 : 1, fb = isFinished(b) ? 0 : 1;
            if (fa !== fb) return fa - fb;
            const ca = fa === 0 ? completionTs(a) : tsOf(a.updated);
            const cb = fb === 0 ? completionTs(b) : tsOf(b.updated);
            if (cb !== ca) return cb - ca;
        } else if (mode === "updated") {
            const ta = tsOf(a.updated), tb = tsOf(b.updated);
            if (tb !== ta) return tb - ta;
        } else if (mode === "name") {
            const n = cardName(a).localeCompare(cardName(b), undefined, {
                sensitivity: "base",
                numeric: true
            });
            if (n) return n;
        } else {
            const ga = rankOf(a), gb = rankOf(b);
            if (ga !== gb) return ga - gb;
            const ta = tsOf(a.updated), tb = tsOf(b.updated);
            if (tb !== ta) return tb - ta;
        }
        return String(a.pid || "").localeCompare(String(b.pid || "")) || cardName(a).localeCompare(cardName(b));
    });
}

function shortLine(p) {
    let s = String(p.summary || p.project_title || "").replace(/\s+/g, " ").trim();
    const now = s.match(/\bNow:\s*(.+?)(?=\s+(?:Next:|Waiting on:|Updated:)|$)/i);
    if (now) s = now[1].trim(); else s = s.replace(/^Now:\s*/i, "");
    if (!s) {
        if (p.item === "file") return p.pid ? "From " + p.pid : "";
        return p.type || "";
    }
    return fitCardLine(s, 200);
}

function fitCardLine(s, max) {
    s = String(s || "").replace(/\s+/g, " ").trim();
    if (!s) return "";
    const first = s.split(/(?<=[.!?])\s+/)[0].trim();
    if (first && first.length <= max) return first;
    if (s.length <= max) return s;
    let cut = s.slice(0, max);
    const sp = Math.max(cut.lastIndexOf(" "), cut.lastIndexOf(","), cut.lastIndexOf(";"));
    if (sp > max * .55) cut = cut.slice(0, sp);
    cut = cut.replace(/[,;:\s]+$/, "");
    return cut + "…";
}

function visibleProjects() {
    const f = ($("#filter")?.value || "").toLowerCase();
    return S.projects.filter(p => {
        if (S.view === "projects" && p.proposal_only) return false;
        if (S.view === "proposals" && !p.proposal_only) return false;
        if (!f) return true;
        const blob = [ p.pid, p.title, p.type, p.status, (p.linked_proposals || []).map(x => x.title || x.file).join(" ") ].join(" ").toLowerCase();
        return blob.includes(f);
    });
}

async function loadProjects() {
    S.projects = sortProjects(await api("/api/projects"));
    try {
        S.completed = await api("/api/completed-files");
    } catch (e) {
        S.completed = S.completed || [];
    }
    try {
        S.boardFiles = await api("/api/board-files");
    } catch (e) {
        S.boardFiles = S.boardFiles || [];
    }
    try {
        S.order = await api("/api/card-order");
    } catch (e) {
        S.order = S.order || {
            groups: {},
            parked: []
        };
    }
    renderOverview();
}

const KIND_ICON = {
    project: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    proposal: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
    shopping: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6"/></svg>'
};

const KIND_LABEL = {
    project: "Project",
    proposal: "Proposal",
    shopping: "Shopping"
};

const KIND_PLURAL = {
    project: "Projects",
    proposal: "Proposals",
    shopping: "Shopping"
};

const cardKey = p => p.item === "project" ? "p:" + (p.pid || "") : "f:" + (p.pid || "") + "/" + (p.rel || p.name || "");

const GROUP_SLUG = [ "running", "waiting", "paused", "done" ];

const STATUS_FOR_RANK = [ "WAITING-REVIEW", "QUEUED", "PAUSED", "DONE" ];

const slugOf = rank => GROUP_SLUG[rank] || "g" + rank;

function manualList(rank) {
    return (S.order && S.order.groups || {})[slugOf(rank)] || [];
}

function hasManual(rank) {
    const live = S._liveKeys;
    return manualList(rank).some(k => !live || live.has(k));
}

function orderGroup(rank, items) {
    const saved = manualList(rank);
    if (!saved.length || !hasManual(rank)) return items;
    const pos = new Map(saved.map((k, i) => [ k, i ]));
    const fresh = items.filter(p => !pos.has(cardKey(p)));
    fresh.forEach(p => {
        p._new = true;
    });
    const placed = items.filter(p => pos.has(cardKey(p))).sort((a, b) => pos.get(cardKey(a)) - pos.get(cardKey(b)));
    return fresh.concat(placed);
}

function anyManual() {
    return GROUP_HEAD.some((_, r) => hasManual(r));
}

function canArrange() {
    return (S.sortMode || "status") === "status" && !($("#filter")?.value || "").trim() && (S.view || "all") === "all" && !S.statusFilter;
}

const VIEW_LABEL = {
    all: "All",
    projects: "Projects",
    proposals: "Proposals",
    shopping: "Shopping"
};

const STATUS_LABEL = {
    "": "All statuses",
    waiting: "Waiting",
    running: "Running",
    paused: "Paused",
    done: "Done"
};

function renderBarCounts() {
    const vs = $("#viewSel"), ss = $("#statusSel");
    if (vs) {
        [ ...vs.options ].forEach(o => {
            const n = boardItems(o.value, "", true).length;
            const lab = (VIEW_LABEL[o.value] || o.value) + " (" + n + ")";
            o.textContent = o.selected ? "View: " + lab : lab;
        });
    }
    if (ss) {
        [ ...ss.options ].forEach(o => {
            const lab = STATUS_LABEL[o.value] || o.value;
            o.textContent = o.selected ? "Status: " + (o.value ? lab : "All") : lab;
        });
    }
}

function orderLive(msg) {
    const e = $("#orderLive");
    if (e) e.textContent = msg;
}

function boardBusy() {
    return !!(typeof _drag !== "undefined" && _drag && (_drag.on || _drag.timer) || S.moveMenu || S.moving);
}

let _saveChain = Promise.resolve();

function putOrder(groups, parked) {
    S.order = S.order || {
        groups: {},
        parked: []
    };
    S.order.groups = groups;
    S.order.parked = parked;
    const body = JSON.stringify({
        groups: groups,
        parked: parked
    });
    const run = _saveChain.then(async () => {
        try {
            await api("/api/card-order", {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json"
                },
                body: body
            });
            return true;
        } catch (e) {
            return false;
        }
    });
    _saveChain = run;
    return run.then(async ok => {
        if (!ok) {
            try {
                S.order = await api("/api/card-order");
            } catch (_) {}
            renderOverview();
            toast("Could not save the card order. It was put back.");
        }
        return ok;
    });
}

const snapOrder = () => JSON.parse(JSON.stringify({
    groups: S.order && S.order.groups || {},
    parked: S.order && S.order.parked || []
}));

function saveOrder(rank, keys) {
    const groups = Object.assign({}, S.order && S.order.groups || {}, {
        [slugOf(rank)]: keys
    });
    const p = putOrder(groups, (S.order && S.order.parked || []).slice());
    renderOverview();
    return p;
}

function groupKeys(rank) {
    return [ ...document.querySelectorAll('#cards .card[data-rank="' + rank + '"]') ].map(c => c.dataset.key);
}

var _undo = null;

function offerUndo(text, fn) {
    _undo = {
        fn: fn,
        until: Date.now() + 1e4
    };
    const e = $("#toast");
    if (!e) return;
    e.innerHTML = `<span>${esc(text)}</span> <button type="button" class="toast-undo" id="undoBtn">Undo</button>`;
    e.classList.add("show", "has-undo");
    clearTimeout(toast.t);
    toast.t = setTimeout(() => {
        e.classList.remove("show", "has-undo");
        _undo = null;
    }, 1e4);
    const b = $("#undoBtn");
    if (b) b.onclick = ev => {
        ev.stopPropagation();
        runUndo();
    };
}

async function runUndo() {
    const u = _undo;
    _undo = null;
    if (!u || Date.now() > u.until) return;
    S.moving = true;
    try {
        await u.fn();
        toast("Undone.");
        orderLive("Undone.");
    } catch (e) {
        toast("Could not undo: " + (e.message || e));
    } finally {
        S.moving = false;
        await loadProjects();
    }
}

document.addEventListener("keydown", ev => {
    if (_undo && (ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey && String(ev.key).toLowerCase() === "z") {
        const t = ev.target;
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
        ev.preventDefault();
        runUndo();
    }
});

async function moveCard(key, rank, delta) {
    const keys = groupKeys(rank);
    const i = keys.indexOf(key);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= keys.length) return;
    const before = snapOrder();
    keys.splice(j, 0, keys.splice(i, 1)[0]);
    const saving = saveOrder(rank, keys);
    const el = [ ...document.querySelectorAll("#cards .card") ].find(c => c.dataset.key === key);
    if (el) el.focus({
        preventScroll: false
    });
    if (await saving) {
        orderLive("Moved to position " + (j + 1) + " of " + keys.length + " in " + GROUP_HEAD[rank] + ".");
        offerUndo("Moved.", async () => {
            if (!await putOrder(before.groups, before.parked)) throw new Error("the order could not be saved");
        });
    }
}

async function resetOrder() {
    try {
        S.order = await api("/api/card-order", {
            method: "DELETE"
        });
    } catch (e) {
        toast("Could not reset the order.");
        return;
    }
    renderOverview();
    orderLive("Card order reset to automatic.");
    toast("Card order reset to automatic.");
}

function findItem(key) {
    return (S._items || []).find(p => cardKey(p) === key);
}

const postJ = (url, body) => api(url, {
    method: "POST",
    headers: {
        "Content-Type": "application/json"
    },
    body: JSON.stringify(body || {})
});

async function moveToSection(key, toRank, insertBefore, viaDrag) {
    const p = findItem(key);
    if (!p || p.item !== "project") {
        toast("Only a project card can change section. Open the document to change its status.");
        return false;
    }
    const fam = p._fam || familyOf(p);
    const fromRank = fam.rank;
    if (toRank === fromRank) return false;
    const name = displayTitle(p.title, p.pid) || p.pid;
    if (toRank === DONE_RANK && fam.hard) {
        toast(`${name} still has ${fam.hard} waiting proposal${fam.hard === 1 ? "" : "s"}. Finish or move ${fam.hard === 1 ? "it" : "them"} first.`);
        orderLive("Not moved: proposals are still waiting under this card.");
        return false;
    }
    const park = (toRank === 1 || toRank === 2) && fam.waiting;
    if (park && !confirm(`Park ${name} in ${GROUP_HEAD[toRank]}? It has ${fam.waiting} waiting item${fam.waiting === 1 ? "" : "s"}.`)) return false;
    const askDrag = viaDrag && !park && (!S.arrange || toRank === DONE_RANK && matchMedia("(pointer: coarse)").matches);
    if (askDrag && !confirm(`Move ${name} to ${GROUP_HEAD[toRank]}?`)) return false;
    const before = snapOrder();
    const ownRank = statusGroup(p).rank;
    const pk = "p:" + p.pid;
    S.moving = true;
    let wrote = null, savedOrder = true;
    try {
        if (ownRank !== toRank) {
            wrote = await postJ("/api/projects/" + encodeURIComponent(p.pid) + "/status", {
                status: STATUS_FOR_RANK[toRank]
            });
        }
        const groups = Object.assign({}, before.groups);
        Object.keys(groups).forEach(g => {
            groups[g] = (groups[g] || []).filter(k => k !== key);
        });
        if (hasManual(toRank) || insertBefore || insertBefore === "") {
            let dest = groupKeys(toRank).filter(k => k !== key);
            if (!dest.length) dest = ((before.groups || {})[slugOf(toRank)] || []).filter(k => k !== key);
            let at = insertBefore ? dest.indexOf(insertBefore) : insertBefore === "" ? dest.length : 0;
            if (at < 0) at = 0;
            dest.splice(at, 0, key);
            groups[slugOf(toRank)] = dest;
        }
        let parked = before.parked.filter(k => k !== pk);
        if (park) parked.push(pk);
        savedOrder = await putOrder(groups, parked);
    } catch (e) {
        S.moving = false;
        toast("Could not move it: " + (e.message || e));
        await loadProjects();
        return false;
    }
    S.moving = false;
    await loadProjects();
    const msg = `${name} moved to ${GROUP_HEAD[toRank]}${park ? " (parked)" : ""}.` + (savedOrder ? "" : " Its place in the section could not be saved.");
    orderLive(msg);
    offerUndo(msg, async () => {
        if (wrote) await postJ("/api/projects/" + encodeURIComponent(p.pid) + "/status", {
            status: wrote.previous || "",
            undo: true
        });
        if (!await putOrder(before.groups, before.parked)) throw new Error("the order could not be saved");
    });
    return true;
}

async function nestInto(srcKey, destPid, kidFile, kidFrom) {
    const dest = (S.projects || []).find(x => x.pid === destPid);
    if (!dest) return false;
    const destName = displayTitle(dest.title, dest.pid) || dest.pid;
    if (kidFile !== undefined) {
        if (!kidFile) {
            toast("This document lives in its project folder, so it cannot be moved to another card.");
            return false;
        }
        if (kidFrom === destPid || kindOf(dest) === "proposal" || kindOf(dest) === "reminder") return false;
        const fromCard = (S.projects || []).find(x => x.pid === kidFrom);
        const fromName = fromCard ? displayTitle(fromCard.title, fromCard.pid) || kidFrom : kidFrom;
        if (!confirm(`Move this proposal under ${destName}? It will show under ${destName} instead of ${fromName}.`)) return false;
        S.moving = true;
        try {
            const r = await postJ("/api/proposals/primary", {
                file: kidFile,
                pid: destPid
            });
            S.moving = false;
            await loadProjects();
            const msg = `Moved under ${destName}.`;
            orderLive(msg);
            offerUndo(msg, () => postJ("/api/proposals/restore", {
                file: kidFile,
                previous: r.previous
            }));
            return true;
        } catch (e) {
            S.moving = false;
            toast("Could not move it: " + (e.message || e));
            return false;
        }
    }
    const p = findItem(srcKey);
    if (!p || p.item !== "project" || kindOf(p) !== "proposal") {
        toast("Only a stand-alone proposal card can be nested under a project.");
        return false;
    }
    if (p.pid === destPid || kindOf(dest) === "proposal" || kindOf(dest) === "reminder") return false;
    if (!confirm(`Nest ${displayTitle(p.title, p.pid) || p.pid} under ${destName}? It stops being its own card.`)) return false;
    S.moving = true;
    try {
        const r = await postJ("/api/projects/" + encodeURIComponent(p.pid) + "/nest", {
            dest_pid: destPid
        });
        S.moving = false;
        await loadProjects();
        const msg = `Nested under ${destName}.`;
        orderLive(msg);
        offerUndo(msg, () => postJ("/api/projects/" + encodeURIComponent(p.pid) + "/unnest", {
            undo: r.undo
        }));
        return true;
    } catch (e) {
        S.moving = false;
        toast("Could not nest it: " + (e.message || e));
        return false;
    }
}

function renderArrangeBtns() {
    const ab = $("#arrBtn"), rb = $("#resetOrderBtn");
    if (ab) {
        ab.hidden = !canArrange();
        ab.setAttribute("aria-pressed", S.arrange ? "true" : "false");
        ab.classList.toggle("on", !!S.arrange);
        const tip = S.arrange ? "Done arranging" : "Arrange cards: drag, or use Move to";
        ab.title = tip;
        ab.setAttribute("aria-label", tip);
        const lab = ab.querySelector(".btn-lab");
        if (lab) lab.textContent = S.arrange ? "Done" : "Arrange";
    }
    if (rb) rb.hidden = !(anyManual() && canArrange());
    document.body.classList.toggle("arranging", !!S.arrange && canArrange());
}

function closeMoveMenu() {
    const m = $("#moveMenu");
    if (m) {
        m.hidden = true;
        m.innerHTML = "";
    }
    const back = S.moveMenu && S.moveMenu.back;
    S.moveMenu = null;
    if (back && document.contains(back)) back.focus();
}

function openMoveMenu(anchor, opts) {
    const m = $("#moveMenu");
    if (!m) return;
    S.moveMenu = {
        back: anchor
    };
    const rows = [];
    if (opts.sections) GROUP_HEAD.forEach((h, r) => {
        if (r !== opts.rank) rows.push(`<button type="button" data-to="${r}">Move to ${esc(h)}</button>`);
    });
    if (opts.nest) {
        const projs = (S.projects || []).filter(x => x.pid !== opts.exclude && kindOf(x) !== "proposal" && kindOf(x) !== "reminder").sort((a, b) => cardName(a).localeCompare(cardName(b)));
        rows.push(`<label class="mm-lab">${esc(opts.nestLabel)}<select id="mmSel"><option value="">Pick a project</option>${projs.map(x => `<option value="${esc(x.pid)}">${esc(displayTitle(x.title, x.pid) || x.pid)}</option>`).join("")}</select></label><button type="button" id="mmNest">Move here</button>`);
    }
    rows.push('<button type="button" class="mm-cancel">Cancel</button>');
    m.innerHTML = rows.join("");
    m.hidden = false;
    const r = anchor.getBoundingClientRect();
    const w = Math.min(280, innerWidth - 16);
    m.style.width = w + "px";
    m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + "px";
    m.style.top = Math.max(8, Math.min(innerHeight - m.offsetHeight - 8, r.bottom + 4)) + "px";
    m.querySelectorAll("[data-to]").forEach(b => b.onclick = async () => {
        closeMoveMenu();
        await moveToSection(opts.key, +b.dataset.to, null);
    });
    const nb = $("#mmNest");
    if (nb) nb.onclick = async () => {
        const v = $("#mmSel").value;
        if (!v) return;
        closeMoveMenu();
        await nestInto(opts.key, v, opts.kidFile, opts.kidFrom);
    };
    const cb = m.querySelector(".mm-cancel");
    if (cb) cb.onclick = closeMoveMenu;
    const first = m.querySelector("button,select");
    if (first) first.focus();
    m.onkeydown = ev => {
        if (ev.key === "Escape") {
            ev.preventDefault();
            closeMoveMenu();
        }
    };
}

document.addEventListener("pointerdown", ev => {
    const m = $("#moveMenu");
    if (S.moveMenu && m && !m.contains(ev.target) && !ev.target.closest(".card-moveto,.kid-moveto")) closeMoveMenu();
}, true);

var _drag = null;

function wireArrange() {
    renderArrangeBtns();
    const ok = canArrange();
    const lastIdx = {}, firstIdx = {};
    document.querySelectorAll("#cards .card[data-key]").forEach(c => {
        lastIdx[c.dataset.rank] = c;
        if (!firstIdx[c.dataset.rank]) firstIdx[c.dataset.rank] = c;
    });
    document.querySelectorAll("#cards .card[data-key]").forEach(c => {
        c.tabIndex = 0;
        c.setAttribute("role", "group");
        c.setAttribute("aria-label", (c.querySelector(".t")?.textContent || "Card") + ", " + (GROUP_HEAD[+c.dataset.rank] || ""));
        c.onkeydown = ev => {
            if (ev.target === c && !ev.altKey && !ev.ctrlKey && !ev.metaKey && (ev.key === "Enter" || ev.key === " ")) {
                ev.preventDefault();
                c.click();
                return;
            }
            if (!ok || !ev.altKey || ev.ctrlKey || ev.metaKey) return;
            const d = {
                ArrowLeft: -1,
                ArrowUp: -1,
                ArrowRight: 1,
                ArrowDown: 1
            }[ev.key];
            if (!d) return;
            ev.preventDefault();
            moveCard(c.dataset.key, +c.dataset.rank, d);
        };
        c.querySelectorAll(".card-mv").forEach(b => {
            const edge = +b.dataset.d < 0 && firstIdx[c.dataset.rank] === c || +b.dataset.d > 0 && lastIdx[c.dataset.rank] === c;
            b.setAttribute("aria-disabled", edge || !ok ? "true" : "false");
            b.classList.toggle("dis", edge || !ok);
            b.onclick = ev => {
                ev.stopPropagation();
                ev.preventDefault();
                if (!ok || edge) return;
                moveCard(c.dataset.key, +c.dataset.rank, +b.dataset.d);
            };
        });
        const mt = c.querySelector(".card-moveto");
        if (mt) mt.onclick = ev => {
            ev.stopPropagation();
            ev.preventDefault();
            const p = findItem(c.dataset.key);
            if (!p) return;
            const prop = p.item === "project" && kindOf(p) === "proposal";
            openMoveMenu(mt, {
                key: c.dataset.key,
                rank: +c.dataset.rank,
                sections: p.item === "project",
                nest: prop,
                nestLabel: "Nest under",
                exclude: p.pid
            });
        };
        c.querySelectorAll(".kid-moveto").forEach(b => b.onclick = ev => {
            ev.stopPropagation();
            ev.preventDefault();
            const k = b.closest(".kid");
            openMoveMenu(b, {
                key: c.dataset.key,
                sections: false,
                nest: true,
                nestLabel: "Move this proposal under",
                exclude: c.dataset.pid,
                kidFile: k.dataset.file || "",
                kidFrom: c.dataset.pid
            });
        });
        if (ok) c.onpointerdown = ev => dragDown(ev, c);
    });
}

function dragDown(ev, card) {
    if (ev.button > 0 || ev.target.closest(".card-mv,.card-moveto,.kid-moveto,.kid-hist,.kid-less")) return;
    if (_drag) dragEnd();
    const kid0 = S.arrange ? ev.target.closest(".kid") : null;
    const kid = kid0 && kid0.dataset.file && kid0.classList.contains("kind-proposal") ? kid0 : null;
    const touch = ev.pointerType !== "mouse";
    _drag = {
        card: card,
        kid: kid,
        x0: ev.clientX,
        y0: ev.clientY,
        id: ev.pointerId,
        touch: touch,
        on: false,
        timer: 0,
        rank: +card.dataset.rank
    };
    const d = _drag;
    if (touch) d.timer = setTimeout(() => {
        if (_drag === d) dragStart(d, ev.clientX, ev.clientY);
    }, 450);
    window.addEventListener("pointermove", dragMove);
    window.addEventListener("pointerup", dragUp);
    window.addEventListener("pointercancel", dragCancel);
    window.addEventListener("keydown", dragKey, true);
}

function dragStart(d, x, y) {
    if (!document.contains(d.card)) {
        dragEnd();
        return;
    }
    d.on = true;
    const src = d.kid || d.card;
    const r = src.getBoundingClientRect();
    d.dx = Math.min(x - r.left, 40);
    d.dy = Math.min(y - r.top, 30);
    d.ghost = src.cloneNode(true);
    d.ghost.classList.add("drag-ghost");
    d.ghost.removeAttribute("id");
    d.ghost.style.width = r.width + "px";
    if (!d.kid) d.ghost.style.height = Math.min(r.height, 240) + "px";
    document.body.appendChild(d.ghost);
    src.classList.add("drag-src");
    document.body.classList.add("dragging");
    d.mark = document.createElement("div");
    d.mark.className = "drop-mark";
    document.body.appendChild(d.mark);
    if (navigator.vibrate) {
        try {
            navigator.vibrate(15);
        } catch (_) {}
    }
    captureSlots(d);
    dragPos(d, x, y);
}

const isProposalCard = c => c && c.dataset.item === "project" && c.classList.contains("kind-proposal");

function dragTarget(d, x, y) {
    if (d.ghost) d.ghost.style.display = "none";
    const under = document.elementFromPoint(x, y);
    if (d.ghost) d.ghost.style.display = "";
    document.querySelectorAll(".drop-into").forEach(e => e.classList.remove("drop-into"));
    const overCard = under && under.closest && under.closest("#cards .card[data-key]");
    const overHead = under && under.closest && under.closest("#cards .grp-head[data-rank]");
    if (overCard && overCard !== d.card && overCard.dataset.item === "project" && !overCard.classList.contains("kind-proposal") && !overCard.classList.contains("kind-reminder") && (d.kid || isProposalCard(d.card))) {
        const r = overCard.getBoundingClientRect();
        if (d.kid || x > r.left + r.width * .2 && x < r.right - r.width * .2) {
            overCard.classList.add("drop-into");
            return {
                mode: "nest",
                pid: overCard.dataset.pid,
                r: r
            };
        }
    }
    if (d.kid) return null;
    if (overHead) {
        const rk = +overHead.dataset.rank;
        overHead.classList.add("drop-into");
        return rk === d.rank ? null : {
            mode: "section",
            rank: rk,
            before: null,
            r: overHead.getBoundingClientRect(),
            head: true
        };
    }
    if (!overCard) {
        const col = under && under.closest && under.closest("#cards .bcol[data-rank]");
        if (col) {
            const ranks = String(col.dataset.ranks || col.dataset.rank).split(",").map(Number);
            if (!ranks.includes(d.rank)) {
                col.classList.add("drop-into");
                return {
                    mode: "section",
                    rank: +col.dataset.rank,
                    before: null,
                    r: col.getBoundingClientRect(),
                    head: true
                };
            }
        }
    }
    const rank = overCard ? +overCard.dataset.rank : null;
    if (overCard && rank !== d.rank) {
        const pool = [ ...document.querySelectorAll('#cards .card[data-rank="' + rank + '"]') ].filter(c => c !== d.card);
        if (!pool.length) return null;
        const rects = pool.map(c => c.getBoundingClientRect());
        d.single = rects.every(r => Math.abs(r.left - rects[0].left) < 3);
        let best = null, bd = 1e9;
        pool.forEach((c, i) => {
            const r = rects[i];
            const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
            const dist = Math.hypot(x - cx, (y - cy) * 1.4);
            const before = d.single ? y < cy : x < cx;
            if (dist < bd) {
                bd = dist;
                best = {
                    c: c,
                    r: r,
                    before: before
                };
            }
        });
        if (!best) return null;
        return {
            mode: "section",
            rank: rank,
            c: best.c,
            r: best.r,
            before: best.before
        };
    }
    if (d.slideSlots) return orderTargetFromSlots(d, x, y);
    const pool = rank === null ? [] : [ ...document.querySelectorAll('#cards .card[data-rank="' + rank + '"]') ].filter(c => c !== d.card);
    if (!pool.length) return null;
    const rects = pool.map(c => c.getBoundingClientRect());
    d.single = rects.every(r => Math.abs(r.left - rects[0].left) < 3);
    let best = null, bd = 1e9;
    pool.forEach((c, i) => {
        const r = rects[i];
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const dist = Math.hypot(x - cx, (y - cy) * 1.4);
        const before = d.single ? y < cy : x < cx;
        if (dist < bd) {
            bd = dist;
            best = {
                c: c,
                r: r,
                before: before
            };
        }
    });
    if (!best) return null;
    return {
        mode: "order",
        rank: d.rank,
        c: best.c,
        r: best.r,
        before: best.before
    };
}

function dragKey(ev) {
    if (!_drag) return;
    if (ev.key === "Escape" || ev.key === "Esc") {
        ev.preventDefault();
        ev.stopPropagation();
        dragEnd();
    }
}

function clearSlides(d) {
    (d && d.slideCards || []).forEach(c => {
        c.style.transform = "";
        c.classList.remove("drag-slide");
    });
}

function captureSlots(d) {
    d.slideCards = [ ...document.querySelectorAll('#cards .card[data-rank="' + d.rank + '"]') ];
    d.slideSlots = d.slideCards.map(c => {
        const b = c.getBoundingClientRect();
        return {
            left: b.left,
            top: b.top,
            width: b.width,
            height: b.height
        };
    });
}

function orderTargetFromSlots(d, x, y) {
    if (!d.slideCards || !d.slideSlots) return null;
    const pool = [];
    d.slideCards.forEach((c, i) => {
        if (c !== d.card) pool.push({
            c: c,
            r: d.slideSlots[i]
        });
    });
    if (!pool.length) return null;
    d.single = d.slideSlots.every(r => Math.abs(r.left - d.slideSlots[0].left) < 3);
    let best = null, bd = 1e9;
    pool.forEach(p => {
        const r = p.r;
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const dist = Math.hypot(x - cx, (y - cy) * 1.4);
        const before = d.single ? y < cy : x < cx;
        if (dist < bd) {
            bd = dist;
            best = {
                mode: "order",
                rank: d.rank,
                c: p.c,
                r: r,
                before: before
            };
        }
    });
    return best;
}

function slideSiblings(d, t) {
    const cards = d.slideCards;
    if (!cards || !cards.length) return;
    if (!t || t.mode !== "order") {
        clearSlides(d);
        return;
    }
    const src = d.card;
    const others = cards.filter(c => c !== src);
    let insertAt = others.indexOf(t.c);
    if (insertAt < 0) {
        clearSlides(d);
        return;
    }
    if (!t.before) insertAt += 1;
    const desired = others.slice();
    desired.splice(insertAt, 0, src);
    desired.forEach((c, i) => {
        const cur = d.slideSlots[cards.indexOf(c)];
        const dest = d.slideSlots[i];
        if (!cur || !dest) return;
        const dx = dest.left - cur.left, dy = dest.top - cur.top;
        c.style.transform = Math.abs(dx) > .5 || Math.abs(dy) > .5 ? "translate(" + dx + "px," + dy + "px)" : "";
        c.classList.add("drag-slide");
    });
}

function scrollerAt(d) {
    if (d.ghost) d.ghost.style.display = "none";
    const under = d.lx != null ? document.elementFromPoint(d.lx, d.ly) : null;
    if (d.ghost) d.ghost.style.display = "";
    const col = under && under.closest && under.closest("#cards .bcol-cards");
    if (col && col.scrollHeight > col.clientHeight + 2) return col;
    const box = d.card && d.card.closest && d.card.closest("#cards .bcol");
    const own = box && box.querySelector(":scope > .bcol-cards");
    if (own && own.scrollHeight > own.clientHeight + 2) return own;
    const o = $("#overview");
    if (o && o.scrollHeight > o.clientHeight + 2) {
        const oy = getComputedStyle(o).overflowY;
        if (oy !== "visible" && oy !== "hidden") return o;
    }
    return null;
}

function dragScroller() {
    return _drag ? scrollerAt(_drag) : null;
}

function placeMark(d, t) {
    if (!t || t.mode === "nest" || t.head) {
        d.mark.style.display = "none";
        return;
    }
    d.mark.style.display = "block";
    let r = t.r, before = t.before;
    if (t.mode === "order" && d.slideSlots && d.slideCards) {
        const others = d.slideCards.filter(c => c !== d.card);
        let insertAt = others.indexOf(t.c);
        if (insertAt >= 0) {
            if (!t.before) insertAt += 1;
            if (insertAt >= d.slideSlots.length) {
                r = d.slideSlots[d.slideSlots.length - 1];
                before = false;
            } else {
                r = d.slideSlots[insertAt];
                before = true;
            }
        }
    }
    if (d.single) {
        d.mark.style.left = r.left + "px";
        d.mark.style.width = r.width + "px";
        d.mark.style.height = "3px";
        d.mark.style.top = (before ? r.top - 5 : r.bottom + 3) + "px";
    } else {
        d.mark.style.width = "3px";
        d.mark.style.left = (before ? r.left - 7 : r.right + 5) + "px";
        d.mark.style.top = r.top + "px";
        d.mark.style.height = r.height + "px";
    }
}

function dragPos(d, x, y) {
    d.lx = x;
    d.ly = y;
    d.ghost.style.transform = "translate(" + (x - d.dx) + "px," + (y - d.dy) + "px)";
    const t = dragTarget(d, x, y);
    d.target = t;
    d.ghost.classList.toggle("no-drop", !t);
    slideSiblings(d, t);
    placeMark(d, t);
    edgeScroll(d);
}

function edgeScroll(d) {
    if (d.raf) return;
    const step = () => {
        d.raf = 0;
        if (_drag !== d || !d.on) return;
        const sc = dragScroller();
        const top = sc ? Math.max(0, sc.getBoundingClientRect().top) : 0;
        const bot = sc ? Math.min(innerHeight, sc.getBoundingClientRect().bottom) : innerHeight;
        const m = 56;
        let v = 0;
        if (d.ly < top + m) v = -Math.ceil((top + m - d.ly) / 4); else if (d.ly > bot - m) v = Math.ceil((d.ly - (bot - m)) / 4);
        v = Math.max(-22, Math.min(22, v));
        if (!v) return;
        if (sc) sc.scrollTop += v; else window.scrollBy(0, v);
        const t = dragTarget(d, d.lx, d.ly);
        d.target = t;
        placeMark(d, t);
        d.raf = requestAnimationFrame(step);
    };
    d.raf = requestAnimationFrame(step);
}

function dragMove(ev) {
    const d = _drag;
    if (!d || ev.pointerId !== d.id) return;
    if (!d.on) {
        const moved = Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0);
        if (d.touch) {
            if (moved > 8) dragCancel();
            return;
        }
        if (moved > 6) dragStart(d, ev.clientX, ev.clientY); else return;
    }
    ev.preventDefault();
    dragPos(d, ev.clientX, ev.clientY);
}

function dragEnd() {
    const d = _drag;
    _drag = null;
    window.removeEventListener("pointermove", dragMove);
    window.removeEventListener("pointerup", dragUp);
    window.removeEventListener("pointercancel", dragCancel);
    window.removeEventListener("keydown", dragKey, true);
    if (!d) return null;
    clearTimeout(d.timer);
    if (d.raf) cancelAnimationFrame(d.raf);
    clearSlides(d);
    document.querySelectorAll(".drop-into").forEach(e => e.classList.remove("drop-into"));
    if (d.on) {
        d.ghost.remove();
        d.mark.remove();
        (d.kid || d.card).classList.remove("drag-src");
        document.body.classList.remove("dragging");
        S.dragJustEnded = true;
        setTimeout(() => {
            S.dragJustEnded = false;
        }, 300);
        if (S.pendingRender) {
            S.pendingRender = false;
            setTimeout(renderOverview, 0);
        }
    }
    return d;
}

function dragCancel(ev) {
    if (ev && _drag && ev.pointerId !== undefined && _drag.id !== undefined && ev.pointerId !== _drag.id) return;
    dragEnd();
}

window.addEventListener("blur", () => {
    if (_drag) dragEnd();
});

async function dragUp(ev) {
    const d = _drag;
    if (!d || ev.pointerId !== d.id) return;
    const wasOn = d.on, t = d.target;
    dragEnd();
    if (!wasOn || !t) return;
    const key = d.card.dataset.key;
    if (t.mode === "nest") {
        if (d.kid) await nestInto(key, t.pid, d.kid.dataset.file || "", d.card.dataset.pid); else await nestInto(key, t.pid);
        return;
    }
    if (t.mode === "section") {
        const beforeKey = t.head ? null : t.before ? t.c.dataset.key : (() => {
            const ks = groupKeys(t.rank);
            const i = ks.indexOf(t.c.dataset.key);
            return ks[i + 1] || "";
        })();
        await moveToSection(key, t.rank, beforeKey, true);
        return;
    }
    const keys = groupKeys(d.rank).filter(k => k !== key);
    let i = keys.indexOf(t.c.dataset.key);
    if (i < 0) return;
    if (!t.before) i += 1;
    keys.splice(i, 0, key);
    if (keys.join("|") === groupKeys(d.rank).join("|")) return;
    const before = snapOrder();
    if (await saveOrder(d.rank, keys)) {
        orderLive("Moved to position " + (i + 1) + " of " + keys.length + " in " + GROUP_HEAD[d.rank] + ".");
        offerUndo("Moved.", async () => {
            if (!await putOrder(before.groups, before.parked)) throw new Error("the order could not be saved");
        });
    }
}

window.addEventListener("touchmove", ev => {
    if (_drag && _drag.on) ev.preventDefault();
}, {
    passive: false
});

document.addEventListener("contextmenu", ev => {
    if (_drag && (_drag.on || _drag.timer)) ev.preventDefault();
});

const KIDS_SHOWN = 3;

function fitKids() {
    document.querySelectorAll("#cards .card.has-kids:not(.kids-full)").forEach(c => {
        const ul = c.querySelector(".kids-fit"), foot = c.querySelector(".card-foot");
        if (!ul || !foot) return;
        const m = foot.querySelector(".foot-more");
        if (!m) return;
        const over = () => c.scrollHeight > c.clientHeight + 1;
        let guard = 20;
        while (over() && guard-- > 0) {
            const rows = ul.querySelectorAll(".kid");
            if (!rows.length) break;
            rows[rows.length - 1].remove();
            m.dataset.more = String(+m.dataset.more + 1);
            m.textContent = "… " + m.dataset.more + " more";
            m.classList.remove("empty");
            c.classList.add("truncated");
        }
    });
}

function lineCount(el) {
    if (!el || !el.textContent.trim()) return 0;
    const r = document.createRange();
    r.selectNodeContents(el);
    const tops = new Set([ ...r.getClientRects() ].filter(x => x.width > 0).map(x => Math.round(x.top)));
    return tops.size;
}

function fitTitles() {
    document.querySelectorAll("#cards .card.compact").forEach(c => {
        c.classList.remove("t-1", "t-2", "d-1");
        if (c.classList.contains("kids-full")) return;
        if (lineCount(c.querySelector(".t")) === 1) c.classList.add("t-1");
        if (lineCount(c.querySelector(".sum")) === 1) c.classList.add("d-1");
    });
}

let _fitT = 0;

window.addEventListener("resize", () => {
    clearTimeout(_fitT);
    _fitT = setTimeout(() => {
        if (!boardBusy() && document.querySelector("#cards .card.has-kids")) renderOverview();
    }, 200);
});

function kidsHtml(p, arrangeOk) {
    const kids = p.kids || [];
    p._more = 0;
    p._com = 0;
    p._word = "committed";
    if (!kids.length) return '<ul class="kids kids-fit" aria-hidden="true"></ul>';
    const open = kids.filter(k => k.cg !== "done"), done = kids.filter(k => k.cg === "done");
    const xk = "kids:" + cardKey(p), hk = "hist:" + cardKey(p);
    const full = !!S.expanded[xk];
    const shown = full ? open : open.slice(0, KIDS_SHOWN);
    const more = open.length - shown.length;
    const row = k => {
        const kk = kindOf(k);
        const ktitle = displayTitle(k.title || k.name, k.pid);
        const st = boardStatus(k);
        const stSpan = full ? `<span class="kid-st st-${esc(String(st).toLowerCase().replace(/\s+/g, "-"))}">${esc(st)}</span>` : "";
        return `<li class="kid kind-${esc(kk)}"${full ? ' tabindex="0"' : ""} data-rel="${esc(k.rel || "")}" data-item="${esc(k.item)}" data-file="${esc(k.linked ? k.file || k.name || "" : "")}" title="${esc(ktitle)}">\n      <span class="kid-ico">${KIND_ICON[kk] || ""}</span><span class="kid-t">${esc(ktitle)}</span>${stSpan}${arrangeOk && kk === "proposal" && k.linked ? `<button type="button" class="kid-moveto" aria-label="Move ${esc(ktitle)} to another project" title="Move to another project">&#8943;</button>` : ""}</li>`;
    };
    const word = done.every(k => kindOf(k) === "proposal") ? "committed" : "done";
    if (!full) {
        const h = `<ul class="kids kids-fit" aria-label="Nested proposals and lists">${shown.map(row).join("")}</ul>`;
        p._more = more;
        p._com = done.length;
        p._word = word;
        return h;
    }
    let h = "";
    if (shown.length) {
        h = `<ul class="kids" aria-label="Nested proposals and lists">${shown.map(row).join("")}</ul>`;
    }
    if (done.length) {
        const hOpen = hk in S.expanded ? !!S.expanded[hk] : true;
        h += `<button type="button" class="kid-hist" aria-expanded="${hOpen ? "true" : "false"}">${hOpen ? "&#9662;" : "&#9656;"} ${done.length} ${word}</button>`;
        if (hOpen) h += `<ul class="kids kids-done">${done.map(row).join("")}</ul>`;
    }
    h += '<button type="button" class="kid-less">Show less</button>';
    return h;
}

function liveSig(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = (h << 5) + h + str.charCodeAt(i) | 0;
    return (h >>> 0).toString(36) + "-" + str.length;
}

function liveLayoutKey(root) {
    const board3 = root.classList.contains("board3");
    const containers = board3 ? [ ...root.children ].filter(e => e.classList.contains("bcol")).map(sec => sec.querySelector(":scope > .bcol-cards")) : [ root ];
    if (board3 && (containers.length !== root.children.length || containers.some(c => !c))) return null;
    return (board3 ? "b3|" : "flat|") + containers.map(ct => [ ...ct.children ].map(ch => ch.matches(".card[data-key]") ? "c:" + ch.dataset.key : "x:" + ch.tagName + "." + ch.className).join(",")).join("|");
}

function livePatchBoard(cards, html, wantBoard3) {
    if (!cards || !cards.children.length) return false;
    const tpl = document.createElement("template");
    tpl.innerHTML = html;
    const fresh = document.createElement("div");
    fresh.classList.toggle("board3", wantBoard3);
    while (tpl.content.firstChild) fresh.appendChild(tpl.content.firstChild);
    const a = liveLayoutKey(cards), b = liveLayoutKey(fresh);
    if (!a || !b || a !== b) return false;
    const olds = [ ...cards.querySelectorAll(".card[data-key]") ];
    const news = [ ...fresh.querySelectorAll(".card[data-key]") ];
    if (olds.length !== news.length) return false;
    const changed = [];
    olds.forEach((o, i) => {
        if (o.dataset.sig !== news[i].dataset.sig) changed.push([ o, news[i] ]);
    });
    const ae = document.activeElement;
    const focusKey = ae && ae.closest && cards.contains(ae) && ae.closest(".card[data-key]") ? ae.closest(".card[data-key]").dataset.key : null;
    changed.forEach(([o, n]) => o.replaceWith(n));
    if (changed.length) {
        wireArrange();
        liveWireCards();
        fitKids();
        fitTitles();
        wireFrameScrollbars();
        if (focusKey && (!document.activeElement || document.activeElement === document.body)) {
            const again = [ ...cards.querySelectorAll(".card[data-key]") ].find(e => e.dataset.key === focusKey);
            if (again) again.focus({
                preventScroll: true
            });
        }
    }
    LIVE.patched = changed.length;
    return true;
}

function liveWireCards() {
    const expand = (c, on) => {
        S.expanded["kids:" + c.dataset.key] = on;
        renderOverview();
        const again = [ ...document.querySelectorAll("#cards .card") ].find(e => e.dataset.key === c.dataset.key);
        if (again) again.focus({
            preventScroll: true
        });
    };
    document.querySelectorAll("#cards .card").forEach(c => {
        c.querySelectorAll(".sum").forEach(s => {
            s.onclick = ev => {
                ev.stopPropagation();
                if (S.dragJustEnded) return;
                expand(c, !c.classList.contains("kids-full"));
            };
        });
        c.querySelectorAll(".kid-less").forEach(b => b.onclick = ev => {
            ev.stopPropagation();
            expand(c, false);
        });
        c.querySelectorAll(".kid-hist").forEach(b => b.onclick = ev => {
            ev.stopPropagation();
            const hk = "hist:" + c.dataset.key;
            S.expanded[hk] = b.getAttribute("aria-expanded") !== "true";
            renderOverview();
            const again = [ ...document.querySelectorAll("#cards .card") ].find(e => e.dataset.key === c.dataset.key);
            const hb = again && again.querySelector(".kid-hist");
            if (hb) hb.focus({
                preventScroll: true
            });
        });
        if (c.classList.contains("kids-full")) {
            c.querySelectorAll(".kid").forEach(k => {
                k.onkeydown = ev => {
                    if (ev.target === k && (ev.key === "Enter" || ev.key === " ")) {
                        ev.preventDefault();
                        ev.stopPropagation();
                        k.click();
                    }
                };
            });
            c.querySelectorAll(".kid").forEach(k => k.onclick = async ev => {
                ev.stopPropagation();
                if (S.dragJustEnded || ev.target.closest(".kid-moveto")) return;
                await openProject(c.dataset.pid, {
                    openRel: k.dataset.item === "file" ? k.dataset.rel || "" : ""
                });
                if (k.dataset.item === "shopping") {
                    const sh = document.getElementById("optShop");
                    if (sh) sh.scrollIntoView({
                        block: "start"
                    });
                }
            });
        }
        c.onclick = async () => {
            if (S.dragJustEnded) return;
            const pid = c.dataset.pid;
            const rel = c.dataset.rel || "";
            await openProject(pid, {
                openRel: c.dataset.item === "file" && rel ? rel : ""
            });
            if (c.dataset.item === "shopping") {
                const sh = document.getElementById("optShop");
                if (sh) sh.scrollIntoView({
                    block: "start"
                });
            }
        };
    });
}

const LIVE = window.LIVE = {
    rev: null,
    busy: false,
    pending: false,
    patched: 0,
    updates: 0,
    lastMs: null
};

async function liveFetchBoard() {
    const t0 = performance.now();
    const quiet = pr => pr.then(v => v, () => undefined);
    const [projectsRaw, completedRaw, boardRaw, orderRaw] = await Promise.all([ api("/api/projects"), quiet(api("/api/completed-files")), quiet(api("/api/board-files")), quiet(api("/api/card-order")) ]);
    const projects = sortProjects(projectsRaw);
    const completed = completedRaw === undefined ? S.completed : completedRaw;
    const boardFiles = boardRaw === undefined ? S.boardFiles : boardRaw;
    const order = orderRaw === undefined ? S.order : orderRaw;
    S.projects = projects;
    S.completed = completed;
    S.boardFiles = boardFiles;
    S.order = order || {
        groups: {},
        parked: []
    };
    if (!boardBusy() && !(_drag && _drag.on)) renderOverview({
        live: true
    }); else S.pendingRender = true;
    if (S.panel === "project" && S.pid) {
        const c = (S.projects || []).find(p => p.pid === S.pid);
        if (c && $("#linkedList")) {
            const props = c.linked_proposals || [];
            const h = props.length ? linkedListHtml(props, false) : '<div class="none">No linked proposals on this card.</div>';
            if ($("#linkedList").innerHTML !== h) $("#linkedList").innerHTML = h;
        }
    }
    LIVE.updates++;
    LIVE.lastMs = Math.round(performance.now() - t0);
}

function startBoardStream() {
    if (!window.EventSource || LIVE.es) return;
    try {
        const es = new EventSource("/api/board-stream");
        LIVE.es = es;
        es.addEventListener("board", ev => {
            LIVE.streamOk = true;
            try {
                handleBoardRev(JSON.parse(ev.data));
            } catch (e) {}
        });
        es.onopen = () => {
            LIVE.streamOk = true;
        };
        es.onerror = () => {
            LIVE.streamOk = false;
        };
    } catch (e) {
        LIVE.es = null;
    }
}

async function handleBoardRev(d) {
    if (LIVE.busy) {
        if (d && typeof d.rev === "number") LIVE.queued = d;
        return;
    }
    LIVE.busy = true;
    try {
        await applyBoardRev(d);
    } finally {
        LIVE.busy = false;
        const q = LIVE.queued;
        if (q) {
            LIVE.queued = null;
            handleBoardRev(q);
        }
    }
}

async function checkBoardRev() {
    if (LIVE.busy) return;
    LIVE.busy = true;
    const ctl = new AbortController, t = setTimeout(() => ctl.abort(), 4e3);
    try {
        const d = await (await fetch("/api/board-rev", {
            cache: "no-store",
            signal: ctl.signal
        })).json();
        await applyBoardRev(d);
    } catch (e) {} finally {
        clearTimeout(t);
        LIVE.busy = false;
        const q = LIVE.queued;
        if (q) {
            LIVE.queued = null;
            handleBoardRev(q);
        }
    }
}

async function applyBoardRev(d) {
    try {
        if (!d || !d.ok || typeof d.rev !== "number") return;
        if (d.usage_rev != null && d.usage_rev !== LIVE.usageRev) {
            const first = LIVE.usageRev === undefined;
            LIVE.usageRev = d.usage_rev;
            if (!first) loadUsage();
        }
        if (LIVE.rev === null) {
            LIVE.rev = d.rev;
            return;
        }
        if (d.rev === LIVE.rev && !LIVE.pending) return;
        if (boardBusy() || _drag && _drag.on) {
            LIVE.pending = true;
            return;
        }
        await liveFetchBoard();
        LIVE.pending = false;
        LIVE.rev = d.rev;
        setLastUpdated((new Date).toISOString());
    } catch (e) {}
}

setInterval(checkBoardRev, 2e3);

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkBoardRev();
});

startBoardStream();

function wireFrameScrollbars() {
    const desktop = window.matchMedia("(min-width: 720px)").matches;
    document.querySelectorAll("#cards.board3 > .bcol").forEach(sec => {
        const sc = sec.querySelector(":scope > .bcol-cards");
        let track = sec.querySelector(":scope > .bcol-sb");
        if (!desktop || !sc) {
            if (track) track.remove();
            return;
        }
        if (!track) {
            track = document.createElement("div");
            track.className = "bcol-sb";
            track.setAttribute("aria-hidden", "true");
            const th = document.createElement("div");
            th.className = "bcol-sb-thumb";
            track.appendChild(th);
            sec.appendChild(track);
        }
        const thumb = track.querySelector(".bcol-sb-thumb");
        const update = () => {
            const sh = sc.scrollHeight, ch = sc.clientHeight;
            const can = sh > ch + 1;
            track.classList.toggle("on", can);
            if (!can) {
                thumb.style.height = "0px";
                return;
            }
            const trackH = track.clientHeight;
            const th = Math.max(24, Math.round(trackH * ch / sh));
            const maxTop = Math.max(0, trackH - th);
            const top = maxTop === 0 || sh <= ch ? 0 : Math.round(sc.scrollTop * maxTop / (sh - ch));
            thumb.style.height = th + "px";
            thumb.style.transform = "translateY(" + top + "px)";
        };
        if (!sc._sbWired) {
            sc._sbWired = true;
            sc.addEventListener("scroll", update, {
                passive: true
            });
            thumb.addEventListener("pointerdown", ev => {
                ev.preventDefault();
                ev.stopPropagation();
                const startY = ev.clientY, startScroll = sc.scrollTop;
                const sh = sc.scrollHeight, ch = sc.clientHeight;
                const trackH = track.clientHeight, th = thumb.offsetHeight;
                const maxTop = Math.max(1, trackH - th);
                const move = ev2 => {
                    sc.scrollTop = startScroll + (ev2.clientY - startY) * (sh - ch) / maxTop;
                };
                const up = () => {
                    window.removeEventListener("pointermove", move);
                    window.removeEventListener("pointerup", up);
                };
                window.addEventListener("pointermove", move);
                window.addEventListener("pointerup", up);
            });
            track.addEventListener("pointerdown", ev => {
                if (ev.target.closest(".bcol-sb-thumb")) return;
                ev.preventDefault();
                const rect = track.getBoundingClientRect();
                const th = Math.max(thumb.offsetHeight, 24);
                const y = ev.clientY - rect.top - th / 2;
                const maxTop = Math.max(1, track.clientHeight - th);
                sc.scrollTop = Math.min(1, Math.max(0, y / maxTop)) * (sc.scrollHeight - sc.clientHeight);
            });
        }
        update();
    });
}

if (!window._bcolSbResize) {
    window._bcolSbResize = true;
    window.addEventListener("resize", () => {
        wireFrameScrollbars();
    });
}

function renderOverview(opts) {
    if (_drag && _drag.on) {
        S.pendingRender = true;
        return;
    }
    const items = sortBoard(boardItems());
    S._items = items;
    S._liveKeys = new Set(items.map(cardKey));
    const mode = SORT_CYCLE.includes(S.sortMode) ? S.sortMode : "status";
    const arrangeOk = canArrange() && !!S.arrange;
    const cardHtml = p => {
        const fam = p._fam || {
            rank: statusGroup(p).rank,
            quiet: "",
            waiting: 0
        };
        const title = displayTitle(p.item === "file" ? p.title || p.name : p.title, p.pid);
        const line = function cardDesc(p) {
            let s = String(p.summary || p.project_title || "").replace(/\s+/g, " ").trim();
            const now = s.match(/\bNow:\s*(.+?)(?=\s+(?:Next:|Waiting on:|Updated:)|$)/i);
            if (now) s = now[1].trim(); else s = s.replace(/^Now:\s*/i, "");
            if (!s) {
                if (p.item === "file") return p.pid ? "From " + p.pid : "";
                return p.type || "";
            }
            return s;
        }(p);
        const rel = p.rel ? esc(p.rel) : "";
        const kind = kindOf(p);
        const key = cardKey(p);
        const chip = kind === "reminder" || !KIND_LABEL[kind] ? "" : `<span class="kind-chip">${KIND_LABEL[kind]}</span>`;
        const isNew = mode === "status" && !!p._new;
        const open = (p.kids || []).filter(k => k.cg !== "done").length;
        const kidsFull = !!S.expanded["kids:" + key];
        const truncated = (open > KIDS_SHOWN || (p.kids || []).some(k => k.cg === "done")) && !kidsFull;
        const stKey = statusKeyOf(p);
        const body = kidsHtml(p, arrangeOk);
        const more = p._more || 0, com = p._com || 0;
        const foot = p.kids && p.kids.length && !kidsFull ? `<span class="kid-more foot-more${more ? "" : " empty"}" data-more="${more}" data-done="${com}" data-word="${esc(p._word)}">${more ? "… " + more + " more" : ""}</span><span class="kid-more foot-com${com ? "" : " empty"}">${com ? com + " " + esc(p._word) : ""}</span>` : "";
        const cardOut = `<div class="card compact kind-${kind} card-st-${stKey}${kidsFull ? " kids-full" : ""}${p.kids && p.kids.length ? " has-kids" : ""}${truncated ? " truncated" : ""}${isNew ? " card-new" : ""} ${p.pid === S.pid ? "sel" : ""}" data-pid="${esc(p.pid || "")}" data-item="${esc(p.item || "project")}" data-rel="${rel}" data-rank="${fam.rank}" data-key="${esc(key)}" data-status="${stKey}">\n      <div class="card-top">\n        <div class="pid">${esc(p.pid || "")}</div>\n        ${chip}\n        ${isNew ? '<span class="card-newtag" title="New in this section">New</span>' : ""}\n        <span class="st-lab st-top st-${stKey}"${fam.quiet ? ` title="Stored status: ${esc(fam.quiet)}. Shown here as Waiting because a proposal is waiting."` : ""}>${STATUS_WORD[stKey]}</span>\n      </div>\n      <div class="t">${esc(title || "")}</div>\n      <div class="sum">${esc(line)}</div>\n      ${body}\n      <div class="card-foot">${foot}</div>\n      ${arrangeOk ? `<span class="card-mvs"><button type="button" class="card-mv" data-d="-1" aria-label="Move ${esc(title || p.pid || "card")} earlier in ${esc(GROUP_HEAD[fam.rank])}" title="Move earlier">&#8249;</button><button type="button" class="card-mv" data-d="1" aria-label="Move ${esc(title || p.pid || "card")} later in ${esc(GROUP_HEAD[fam.rank])}" title="Move later">&#8250;</button><button type="button" class="card-moveto" aria-label="Move ${esc(title || p.pid || "card")} to…" title="Move to…">Move to…</button></span>` : ""}\n    </div>`;
        return cardOut.replace('<div class="card compact ', `<div data-sig="${liveSig(cardOut)}" class="card compact `);
    };
    let html = "";
    if (!items.length) {
        html = '<div class="none">No cards in this view.</div>';
    } else if (mode === "status") {
        const groups = GROUP_HEAD.map(() => []);
        items.forEach(p => groups[rankOf(p)].push(p));
        groups.forEach((g, r) => {
            groups[r] = orderGroup(r, g);
        });
        html = BOARD_COLS.map(col => {
            const cards = col.ranks.reduce((a, r) => a.concat(groups[r]), []);
            return `<section class="bcol bcol-${col.cls}" data-rank="${col.rank}" data-ranks="${col.ranks.join(",")}" aria-label="${esc(col.label)}">\n        <div class="card-grid bcol-cards">${cards.map(cardHtml).join("") || '<div class="bcol-empty">No cards</div>'}</div>\n      </section>`;
        }).join("");
    } else {
        html = items.map(cardHtml).join("");
    }
    renderBarCounts();
    const keepScroll = {};
    document.querySelectorAll("#cards.board3 > .bcol").forEach(sec => {
        const sc = sec.querySelector(":scope > .bcol-cards");
        keepScroll[sec.dataset.rank] = sc ? sc.scrollTop : 0;
    });
    const wantBoard3 = mode === "status" && items.length > 0;
    const patched = !!(opts && opts.live) && livePatchBoard($("#cards"), html, wantBoard3);
    if (!patched) {
        $("#cards").classList.toggle("board3", wantBoard3);
        $("#cards").innerHTML = html;
        document.querySelectorAll("#cards.board3 > .bcol").forEach(sec => {
            const sc = sec.querySelector(":scope > .bcol-cards");
            if (sc && keepScroll[sec.dataset.rank]) sc.scrollTop = keepScroll[sec.dataset.rank];
        });
    }
    wireArrange();
    const dt = $("#doneToggle");
    if (dt) dt.onclick = () => {
        S.expanded.done = !(S.expanded.done !== false);
        renderOverview();
        const again = $("#doneToggle");
        if (again) again.focus({
            preventScroll: true
        });
    };
    fitKids();
    fitTitles();
    wireFrameScrollbars();
    const expand = (c, on) => {
        S.expanded["kids:" + c.dataset.key] = on;
        renderOverview();
        const again = [ ...document.querySelectorAll("#cards .card") ].find(e => e.dataset.key === c.dataset.key);
        if (again) again.focus({
            preventScroll: true
        });
    };
    document.querySelectorAll("#cards .card").forEach(c => {
        c.querySelectorAll(".sum").forEach(s => {
            s.onclick = ev => {
                ev.stopPropagation();
                if (S.dragJustEnded) return;
                expand(c, !c.classList.contains("kids-full"));
            };
        });
        c.querySelectorAll(".kid-less").forEach(b => b.onclick = ev => {
            ev.stopPropagation();
            expand(c, false);
        });
        c.querySelectorAll(".kid-hist").forEach(b => b.onclick = ev => {
            ev.stopPropagation();
            const hk = "hist:" + c.dataset.key;
            S.expanded[hk] = b.getAttribute("aria-expanded") !== "true";
            renderOverview();
            const again = [ ...document.querySelectorAll("#cards .card") ].find(e => e.dataset.key === c.dataset.key);
            const hb = again && again.querySelector(".kid-hist");
            if (hb) hb.focus({
                preventScroll: true
            });
        });
        if (c.classList.contains("kids-full")) {
            c.querySelectorAll(".kid").forEach(k => {
                k.onkeydown = ev => {
                    if (ev.target === k && (ev.key === "Enter" || ev.key === " ")) {
                        ev.preventDefault();
                        ev.stopPropagation();
                        k.click();
                    }
                };
            });
            c.querySelectorAll(".kid").forEach(k => k.onclick = async ev => {
                ev.stopPropagation();
                if (S.dragJustEnded || ev.target.closest(".kid-moveto")) return;
                await openProject(c.dataset.pid, {
                    openRel: k.dataset.item === "file" ? k.dataset.rel || "" : ""
                });
                if (k.dataset.item === "shopping") {
                    const sh = document.getElementById("optShop");
                    if (sh) sh.scrollIntoView({
                        block: "start"
                    });
                }
            });
        }
        c.onclick = async () => {
            if (S.dragJustEnded) return;
            const pid = c.dataset.pid;
            const rel = c.dataset.rel || "";
            await openProject(pid, {
                openRel: c.dataset.item === "file" && rel ? rel : ""
            });
            if (c.dataset.item === "shopping") {
                const sh = document.getElementById("optShop");
                if (sh) sh.scrollIntoView({
                    block: "start"
                });
            }
        };
    });
}

function currentNavState() {
    const st = {
        panel: S.panel || (S.pid ? "project" : "overview"),
        pid: S.pid || null,
        scroll: S.ovScroll || 0
    };
    if (st.panel === "project" && S.projPushed) st.fromOv = true;
    return st;
}

function navUrl(state) {
    const params = new URLSearchParams(location.search);
    if (state.panel === "feed" || state.panel === "inbox") params.set("panel", state.panel); else params.delete("panel");
    const q = params.toString();
    const hash = state.panel === "project" && state.pid ? "#" + state.pid : "";
    return location.pathname + (q ? "?" + q : "") + hash;
}

function pushNav(state) {
    if (S.skipView) {
        clearTimeout(S.skipView);
        S.skipView = 0;
    }
    if (S.viewHist) {
        S.viewHist = false;
        replaceNav(state);
        return;
    }
    history.pushState(state, "", navUrl(state));
}

function replaceNav(state) {
    if (S.skipView) {
        clearTimeout(S.skipView);
        S.skipView = 0;
    }
    history.replaceState(state, "", navUrl(state));
}

function restoreOverviewScroll(y) {
    const ov = $("#overview");
    const top = y == null ? 0 : y;
    if (ov) ov.scrollTop = top;
    window.scrollTo(0, top);
}

function showOverview(opts) {
    opts = opts || {};
    closeViewer(true);
    if (S.dirty && !confirm("Pins not saved. Leave anyway?")) return;
    if (S.panel === "project") S.projScroll = window.scrollY || 0;
    S.pid = null;
    showPanel("overview", {
        history: opts.history || "push",
        scroll: opts.scroll
    });
    document.querySelectorAll("#appNav [data-panel]").forEach(b => b.classList.toggle("on", b.dataset.panel === "overview"));
}

function showPanel(name, opts) {
    opts = opts || {};
    if (name === "feed" || name === "inbox") name = "overview";
    if (name !== "project" && S.dirty && !confirm("Pins not saved. Leave anyway?")) return;
    if (name !== "project") closeViewer(true);
    if ((S.panel || "overview") === "overview") {
        S.ovScroll = document.documentElement.scrollTop || window.scrollY || $("#overview") && $("#overview").scrollTop || 0;
    }
    S.panel = name;
    if (name !== "project") {
        S.pid = null;
    }
    const panels = {
        overview: "#overview",
        feed: "#feedPanel",
        inbox: "#inboxPanel",
        project: "#project"
    };
    Object.entries(panels).forEach(([k, sel]) => {
        const el = $(sel);
        if (!el) return;
        el.classList.toggle("hidden", k !== name);
    });
    document.querySelectorAll("#appNav [data-panel]").forEach(b => b.classList.toggle("on", b.dataset.panel === (name === "project" ? "overview" : name)));
    const state = currentNavState();
    if (opts.history === "push") pushNav(state); else if (opts.history !== "none") replaceNav(state);
    if (name === "feed") loadFeed();
    if (name === "inbox") loadInbox();
    if (name === "overview") {
        renderOverview();
        restoreOverviewScroll(opts.scroll != null ? opts.scroll : opts.keepScroll ? S.ovScroll : 0);
    }
}

async function openProject(pid, opts) {
    opts = opts || {};
    if (S.dirty && !confirm("Pins not saved. Leave anyway?")) return;
    const fromOverview = (S.panel || "overview") === "overview";
    if (fromOverview) {
        S.ovScroll = document.documentElement.scrollTop || window.scrollY || $("#overview") && $("#overview").scrollTop || 0;
    }
    S.projPushed = fromOverview && opts.history !== "none" || !!opts.fromOv;
    S.pid = pid;
    S.img = null;
    S.seq = 0;
    S.msgs = [];
    S.replyTo = null;
    S.dirty = false;
    S.summaryOpen = false;
    S.panel = "project";
    if (opts && opts.history === "none") replaceNav(currentNavState()); else pushNav(currentNavState());
    S.gridScroll = 0;
    $("#overview").classList.add("hidden");
    $("#feedPanel").classList.add("hidden");
    $("#inboxPanel").classList.add("hidden");
    $("#project").classList.remove("hidden");
    document.querySelectorAll("#appNav [data-panel]").forEach(b => b.classList.toggle("on", b.dataset.panel === "overview"));
    $("#emptyMsg").classList.add("hidden");
    $("#projView").classList.remove("hidden");
    $("#msgs").innerHTML = "";
    const d = await api(`/api/projects/${pid}`);
    fillCard(d.card);
    S.images = d.images || [];
    closeViewer(true);
    await loadFiles();
    loadProjects();
    pollChat();
    const files = S.files || [];
    if (opts.openRel) {
        const idx = files.findIndex(f => f.rel === opts.openRel);
        if (idx >= 0) await openViewer(idx);
        return;
    }
    S.openedSingle = false;
    const vis = visibleFiles();
    if (vis.length === 1 && S.pid === pid) {
        const one = files.findIndex(f => f.rel === vis[0].rel);
        if (one >= 0) {
            S.openedSingle = true;
            await openViewer(one);
        }
    }
}

function fillCard(card) {
    S.card = card;
    $("#pTitle").textContent = displayTitle(card.title || card.pid || "", card.pid);
    $("#pType").textContent = card.type || "";
    $("#pType").classList.toggle("hidden", !card.type);
    const st = (normStatus(card.status) || card.status || "").replace("-", " ");
    $("#pStatus").textContent = st || "status?";
    $("#pKind").classList.toggle("hidden", !card.proposal_only);
    if (card.reviewing) {
        $("#pReviewing").textContent = "Reviewing: " + card.reviewing;
        $("#pReviewing").classList.remove("hidden");
    } else {
        $("#pReviewing").classList.add("hidden");
    }
    const short = card.summary_short || (card.summary || "").slice(0, 180);
    const full = card.summary || "";
    const el = $("#pSummary");
    el.textContent = S.summaryOpen || full.length <= 180 ? full : short + (full.length > 180 ? " …" : "");
    el.classList.toggle("expanded", S.summaryOpen);
    el.onclick = () => {
        S.summaryOpen = !S.summaryOpen;
        fillCard(card);
    };
    renderFacts(card);
    renderLinked(card);
}

function renderFacts(card) {
    const st = (normStatus(card.status) || card.status || "ACTIVE").replace("-", " ");
    const factSt = $("#factStatus");
    factSt.textContent = st;
    factSt.className = "badge-ro st " + (normStatus(card.status) || "");
    const who = (card.reviewing || "").trim();
    const factRev = $("#factReviewing");
    factRev.textContent = who ? "Reviewing: " + who : "Reviewing: None";
    factRev.className = "badge-ro rev" + (who ? " has" : "");
    const owner = (card.owner || "").trim();
    $("#factOwner").textContent = owner ? "Assigned: " + owner : "Assigned: Unassigned";
}

function renderLinked(card) {
    const props = card.linked_proposals || [];
    $("#linkedList").innerHTML = props.length ? linkedListHtml(props, false) : '<div class="none">No linked proposals on this card.</div>';
}

async function patchCard(fields) {
    if (!S.pid) return;
    try {
        const card = await api(`/api/projects/${S.pid}`, jpost("PATCH", fields));
        fillCard(card);
        await loadProjects();
        toast("Card updated");
    } catch (x) {
        toast(x.message);
    }
}

async function loadFiles() {
    if (!S.pid) return;
    try {
        const d = await api(`/api/projects/${S.pid}/files`);
        S.files = d.files || [];
        try {
            S.fileFlags = await api(`/api/projects/${S.pid}/file-flags`);
        } catch (e) {
            S.fileFlags = S.fileFlags || {};
        }
        renderFileGrid();
        renderWorkspace();
        loadShoppingList();
    } catch (x) {
        S.files = [];
        $("#fileGrid").innerHTML = '<div class="none">Could not load files.</div>';
        renderWorkspace();
    }
}

function sortedFiles() {
    const files = (S.files || []).map((f, i) => Object.assign({
        _i: i
    }, f));
    const flags = S.fileFlags || {};
    files.sort((a, b) => {
        const ka = Number((flags[a.rel] || {}).keep || 0);
        const kb = Number((flags[b.rel] || {}).keep || 0);
        if (kb !== ka) return kb - ka;
        return a._i - b._i;
    });
    return files;
}

function openWorkspace() {
    if (!S.pid) return;
    S.viewOpen = true;
    $("#viewer").classList.remove("hidden");
    if (!S.viewRel) {
        $("#viewImage").classList.add("hidden");
        $("#viewDoc").classList.add("hidden");
        $("#viewZoomLab").classList.add("hidden");
        $("#viewZoomIn").classList.add("hidden");
        $("#viewZoomOut").classList.add("hidden");
        $("#viewTitle").textContent = displayTitle(S.card && S.card.title || S.pid, S.pid);
        const open = $("#openInApp");
        if (open) {
            open.href = S.card && S.card.folder_url || "#";
        }
    }
    renderWorkspace();
}

function renderWorkspace() {
    const box = $("#workFiles");
    const props = $("#workProps");
    if (!box) return;
    const files = visibleFiles();
    box.innerHTML = files.map(f => {
        const i = (S.files || []).findIndex(x => x.rel === f.rel);
        const on = S.viewRel && f.rel === S.viewRel ? " on" : "";
        const st = f.status ? `<div class="wm">${esc(f.status)}</div>` : "";
        return `<button type="button" class="work-file${on}" data-i="${i}">\n      <div class="wn">${esc(f.name || f.title || f.rel)}</div>${st}\n    </button>`;
    }).join("") || '<div class="wm">No files on this card yet.</div>';
    box.querySelectorAll(".work-file").forEach(el => el.addEventListener("click", () => openViewer(+el.dataset.i)));
    const folder = $("#workOpenFolder");
    if (folder) {
        const url = S.card && S.card.folder_url || "#";
        folder.href = url;
        folder.classList.toggle("hidden", url === "#");
    }
    const openApp = $("#workOpenApp");
    if (openApp) {
        const cur = (S.files || []).find(f => f.rel === S.viewRel);
        const url = cur && cur.open_url || S.card && S.card.folder_url || "#";
        openApp.href = url;
        openApp.classList.toggle("hidden", url === "#");
    }
    if (props) {
        const links = S.card && S.card.linked_proposals || [];
        if (!links.length) {
            props.textContent = "No linked proposals.";
        } else {
            props.innerHTML = links.map(l => {
                const st = esc(l.status || "");
                const title = esc(l.title || l.file || l.name || l.path || "Proposal");
                return `<div>${title} — ${st}</div>`;
            }).join("");
        }
    }
}

function visibleFiles() {
    return (S.files || []).filter(f => {
        if (f.empty) return false;
        if (f.hidden || f.system) return !!S.showHidden;
        return true;
    });
}

function fmtSize(n) {
    n = Number(n || 0);
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10 * 1024 ? 1 : 0) + " KB";
    return (n / 1024 / 1024).toFixed(1) + " MB";
}

function fmtDate(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d)) return "";
    return d.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit"
    }).replace(/\u202f/g, " ");
}

function renderFileGrid() {
    const all = S.files || [];
    const files = visibleFiles();
    if (!all.length) {
        $("#fileGrid").innerHTML = '<div class="none">No files or images on this card yet.</div>';
        return;
    }
    if (!files.length) {
        $("#fileGrid").innerHTML = '<div class="none">No files or images on this card yet.</div>';
        return;
    }
    const flags = S.fileFlags || {};
    const ordered = sortedFiles().filter(f => files.some(v => v.rel === f.rel));
    $("#fileGrid").innerHTML = ordered.map(f => {
        const i = (S.files || []).indexOf(f) >= 0 ? (S.files || []).findIndex(x => x.rel === f.rel) : f._i;
        const flag = flags[f.rel] || {};
        const mark = flag.mark || "";
        const sub = f.linked ? String(f.status || "").toUpperCase() : (f.kind || "").toUpperCase();
        const markHtml = "";
        const kept = flag.keep ? " kept" : "";
        const hl = S.highlightRel && f.rel === S.highlightRel ? " hl" : "";
        const metaLine = [ fmtSize(f.bytes), fmtDate(f.mtime) ].filter(Boolean).join(" · ");
        const hasThumb = !!f.thumb && (f.kind === "image" || f.kind === "pdf" || f.thumb_kind === "render");
        const preview = hasThumb ? `<img class="preview" alt="" src="${esc(f.thumb || "")}">` : `<span class="type-tile"><span class="ext">${esc((f.kind || "file").toUpperCase())}</span><span class="sz">${esc(metaLine)}</span></span>`;
        return `<button type="button" class="file-tile${kept}${hl}" data-i="${i}" data-rel="${esc(f.rel || "")}">\n      ${preview}\n      <span class="meta"><span class="name">${esc(displayTitle(f.name, S.pid))}${markHtml}</span><span class="sub">${esc(sub)}${metaLine ? " · " + esc(metaLine) : ""}</span></span>\n    </button>`;
    }).join("");
    document.querySelectorAll("#fileGrid .file-tile").forEach(t => t.onclick = () => openViewer(+t.dataset.i));
    if (S.highlightRel) {
        const tile = document.querySelector("#fileGrid .file-tile.hl");
        if (tile) tile.focus();
        setTimeout(() => {
            S.highlightRel = "";
            renderFileGrid();
        }, 1500);
    }
}

function neighborIndex(delta) {
    const all = S.files || [];
    const vis = visibleFiles();
    if (!vis.length) return S.fileIndex || 0;
    const rel = (all[S.fileIndex || 0] || {}).rel;
    let i = vis.findIndex(f => f.rel === rel);
    if (i < 0) i = 0;
    const next = vis[(i + delta + vis.length) % vis.length];
    return all.findIndex(f => f.rel === next.rel);
}

async function openViewer(index) {
    const files = S.files || [];
    if (!files.length) return;
    if (index < 0) index = files.length - 1;
    if (index >= files.length) index = 0;
    if (!S.viewOpen) {
        S.gridScroll = window.scrollY || 0;
        pushNav(Object.assign(currentNavState(), {
            view: true,
            fromOv: undefined
        }));
        S.viewHist = true;
    }
    S.fileIndex = index;
    S.zoom = 1;
    const f = files[index];
    S.viewOpen = true;
    S.viewSha = f.sha256 || "";
    S.viewRel = f.rel;
    $("#viewer").classList.remove("hidden");
    $("#viewTitle").textContent = displayTitle(f.name, S.pid);
    const open = $("#openInApp") || $("#workOpenApp");
    if (open) {
        open.href = f.open_url || "#";
        open.classList.toggle("hidden", !f.open_url);
    }
    const isImg = f.kind === "image" && f.id;
    const viewImage = $("#viewImage");
    const viewDoc = $("#viewDoc");
    if (viewImage) viewImage.classList.toggle("hidden", !isImg);
    if (viewDoc) viewDoc.classList.toggle("hidden", !!isImg);
    $("#viewZoomLab").classList.toggle("hidden", !isImg);
    $("#viewZoomIn").classList.toggle("hidden", !isImg);
    $("#viewZoomOut").classList.toggle("hidden", !isImg);
    setZoom(1);
    if (isImg) {
        selectImage(f.id);
    } else {
        try {
            const d = await api(`/api/projects/${S.pid}/preview?rel=${encodeURIComponent(f.rel)}`);
            S.viewSha = d.sha256 || S.viewSha;
            $("#docPane").innerHTML = d.html || '<p class="none">No preview. Use Open in app.</p>';
            S.drawPaths = [];
            setTimeout(drawDocOverlay, 50);
        } catch (x) {
            $("#docPane").innerHTML = `<p class="none">${esc(x.message || "Preview failed")}</p>`;
        }
    }
    renderWorkspace();
    syncViewerBar();
}

function setZoom(z) {
    S.zoom = Math.max(.4, Math.min(4, z));
    const wrap = $("#imgWrap");
    if (wrap) wrap.style.transform = "scale(" + S.zoom + ")";
    const lab = $("#viewZoomLab");
    if (lab) lab.textContent = "Zoom " + Math.round(S.zoom * 100) + "%";
    const pane = $("#docPane");
    if (pane && !$("#viewDoc").classList.contains("hidden")) {
        pane.style.zoom = String(S.zoom);
    }
}

function syncViewerBar() {
    const files = visibleFiles();
    const many = files.length > 1;
    const f = (S.files || [])[S.fileIndex || 0] || {};
    const isImg = f.kind === "image" && f.id;
    const hasFile = !!S.viewRel;
    [ "viewZoomLab", "viewZoomIn", "viewZoomOut", "viewReset" ].forEach(id => {
        const el = $("#" + id);
        if (el) el.classList.toggle("hidden", !hasFile);
    });
    const pin = $("#viewPinTools");
    if (pin) pin.classList.toggle("hidden", !isImg);
    [ "viewPrev", "viewNext", "viewBarPrev", "viewBarNext" ].forEach(id => {
        const el = $("#" + id);
        if (el) el.classList.toggle("hidden", !many);
    });
    const folder = $("#viewOpenFolder");
    if (folder) {
        const url = S.card && S.card.folder_url || "#";
        folder.href = url;
        folder.classList.toggle("hidden", url === "#");
    }
    const back = $("#viewBack");
    if (back) {
        const lab = back.querySelector(".btn-lab");
        if (lab) lab.textContent = "Back";
        back.title = "Back to files";
    }
    const flags = (S.fileFlags || {})[S.viewRel] || {};
    const keep = $("#viewKeep");
    if (keep) keep.classList.toggle("on", !!flags.keep);
    const mark = $("#viewMark");
    if (mark) mark.value = flags.mark || "";
}

function isTextTarget(el) {
    if (!el) return false;
    const tag = (el.tagName || "").toUpperCase();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

async function dismissViewer() {
    if (S.openedSingle && S.panel === "project") {
        S.openedSingle = false;
        $("#backBtn").onclick();
        return;
    }
    const rel = S.viewRel;
    const y = window.scrollY || 0;
    const hadHist = !!S.viewHist;
    S.viewHist = false;
    await closeViewer(false);
    S.highlightRel = rel;
    renderFileGrid();
    window.scrollTo(0, S.gridScroll || y);
    if (hadHist) {
        S.ignorePop = true;
        history.back();
    }
}

function bindBackdropClose() {
    const viewer = $("#viewer");
    if (!viewer || viewer.dataset.backdropBound) return;
    viewer.dataset.backdropBound = "1";
    let down = null;
    viewer.addEventListener("pointerdown", e => {
        if (!S.viewOpen) return;
        if (S.tool && S.tool !== "select") return;
        if (!isBackdropTarget(e.target)) return;
        down = {
            x: e.clientX,
            y: e.clientY
        };
    });
    viewer.addEventListener("pointerup", e => {
        if (!down) return;
        const dx = Math.abs(e.clientX - down.x), dy = Math.abs(e.clientY - down.y);
        down = null;
        if (dx >= 8 || dy >= 8) return;
        if (!isBackdropTarget(e.target)) return;
        dismissViewer();
    });
}

function isBackdropTarget(el) {
    if (!el) return false;
    if (el.closest(".viewer-bar, .view-work, .view-nav, .toolbar, .view-side, .img-wrap, #docPane, #viewMore, #viewMoreMenu, a, button, input, select, textarea, label")) return false;
    return !!el.closest(".view-stages, .view-main, .view-stage, #viewer");
}

async function toggleKeep() {
    if (!S.pid || !S.viewRel) return;
    const on = !((S.fileFlags || {})[S.viewRel] || {}).keep;
    S.fileFlags = await api(`/api/projects/${S.pid}/file-flags`, jpost("PATCH", {
        rel: S.viewRel,
        keep: on
    }));
    renderFileGrid();
    renderWorkspace();
    syncViewerBar();
}

async function setFileMark(mark) {
    if (!S.pid || !S.viewRel) return;
    const body = {
        rel: S.viewRel
    };
    if (!mark) body.clear_mark = true; else body.mark = mark;
    S.fileFlags = await api(`/api/projects/${S.pid}/file-flags`, jpost("PATCH", body));
    renderFileGrid();
    renderWorkspace();
    syncViewerBar();
}

async function closeViewer(force) {
    if (!S.viewOpen && $("#viewer").classList.contains("hidden")) return;
    if (S.dirty && !force && !confirm("Pins not saved. Close anyway?")) return;
    if (S.pid && S.viewRel && S.viewSha) {
        try {
            const m = await api(`/api/projects/${S.pid}/file-meta?rel=${encodeURIComponent(S.viewRel)}`);
            if (m.sha256 && S.viewSha && m.sha256 !== S.viewSha) toast("File hash changed while it was open");
        } catch (e) {}
    }
    S.viewOpen = false;
    $("#viewer").classList.add("hidden");
    const wrap = $("#imgWrap");
    if (wrap) wrap.style.transform = "";
    const pane = $("#docPane");
    if (pane) pane.style.zoom = "";
    const menu = $("#viewMoreMenu");
    if (menu) {
        menu.classList.add("hidden");
        menu.hidden = true;
    }
}

function renderStrip() {
    if (S.pid) return;
}

async function loadUsage() {
    try {
        S.usage = nxHideApps(await api("/api/usage"));
        applyPausedState(S.usage);
        renderUsage();
    } catch (x) {
        $("#usageMini").innerHTML = '<div class="none">Usage data is not available yet.</div>';
    }
}

const AGE_FRESH_MS = 20 * 60 * 1e3;

const AGE_STALE_MS = 90 * 60 * 1e3;

const AGE_ICON = {
    clock: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    warn: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17v.5"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'
};

function ageText(ms, readDate, now) {
    if (ms < 30 * 1e3) return "just now";
    if (ms < 60 * 1e3) return "30 s ago";
    const min = Math.floor(ms / 6e4);
    if (min < 60) return min + " min ago";
    const sameDay = readDate.toDateString() === now.toDateString();
    if (min < 24 * 60 && sameDay) {
        const h = Math.floor(min / 60), m = min % 60;
        return h + " h" + (m ? " " + m + " min" : "") + " ago";
    }
    const t = readDate.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit"
    }).replace(/\u202f/g, " ");
    return readDate.toLocaleDateString("en-US", DATE_Y) + ", " + t;
}

function ageInfo(readIso, nowMs, paused) {
    const d = new Date(readIso || "");
    if (!readIso || isNaN(d)) return {
        cls: "aging",
        html: "no reading yet",
        title: "No reading on disk yet."
    };
    const now = new Date(nowMs);
    const ms = Math.max(0, nowMs - d.getTime());
    const rel = ageText(ms, d, now);
    const isDate = /^[A-Z][a-z]{2} \d/.test(rel);
    const cls = paused ? "paused" : ms < AGE_FRESH_MS ? "fresh" : ms < AGE_STALE_MS ? "aging" : "stale";
    const word = cls === "paused" ? "paused" : cls === "stale" ? "stale" : "";
    const icon = cls === "paused" ? AGE_ICON.pause : cls === "stale" ? AGE_ICON.warn : AGE_ICON.clock;
    const body = (word ? word + " · " : "") + '<span class="pre">read </span>' + rel;
    const full = d.toLocaleString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit"
    }).replace(/\u202f/g, " ");
    const stateWord = {
        fresh: "Fresh",
        aging: "Aging",
        stale: "Stale, over 90 minutes old",
        paused: "Automatic reads paused"
    }[cls];
    const mid = isDate ? "" : rel === "just now" ? "Under 30 seconds ago. " : rel.replace(" ago", "") + " ago. ";
    const title = "Last read " + full + " CT. " + mid + stateWord + ".";
    return {
        cls: cls,
        html: icon + '<span class="txt">' + body + "</span>",
        title: title
    };
}

function ageSpan(readIso, nowMs, paused) {
    const a = ageInfo(readIso, nowMs, paused);
    const t = String(a.title).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
    return '<span class="age ' + a.cls + '" data-read="' + (readIso || "") + '" title="' + t + '" aria-label="' + t + '">' + a.html + "</span>";
}

function tickAges(nowMs, paused) {
    document.querySelectorAll(".age[data-read]").forEach(el => {
        const a = ageInfo(el.dataset.read, nowMs, paused);
        el.className = "age " + a.cls;
        el.innerHTML = a.html;
        el.title = a.title;
        el.setAttribute("aria-label", a.title);
    });
}

function startAgeTicks() {
    if (startAgeTicks.on) return;
    startAgeTicks.on = true;
    const tick = () => {
        try {
            tickAges(Date.now(), !!S.pausedForUpdate);
        } catch (e) {}
    };
    setInterval(tick, 3e4);
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) tick();
    });
    window.addEventListener("pageshow", tick);
}

function barClass(pct) {
    const p = Number(pct) || 0;
    return p >= 85 ? "m-bad" : p >= 60 ? "m-warn" : "m-ok";
}

function pctClass(pct) {
    return "pct n-" + barClass(pct).slice(2);
}

function isLive(iso) {
    try {
        return Date.now() - new Date(iso).getTime() < 20 * 60 * 1e3;
    } catch {
        return false;
    }
}

const NXU = (() => {
    const STOPS = {
        d: [ [ 0, "#E6ECF2" ], [ 60, "#C59C00" ], [ 85, "#E8195B" ] ],
        l: [ [ 0, "#38404B" ], [ 60, "#544000" ], [ 85, "#79004E" ] ]
    };
    const toLin = c => {
        c /= 255;
        return c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4);
    };
    const toSrgb = c => {
        const v = c <= .0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - .055;
        return Math.max(0, Math.min(255, Math.round(v * 255)));
    };
    const hex2lab = h => {
        const r = toLin(parseInt(h.slice(1, 3), 16)), g = toLin(parseInt(h.slice(3, 5), 16)), b = toLin(parseInt(h.slice(5, 7), 16));
        const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
        return [ .2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s ];
    };
    const lab2hex = ([L, A, Bb]) => {
        const l = Math.pow(L + .3963377774 * A + .2158037573 * Bb, 3), m = Math.pow(L - .1055613458 * A - .0638541728 * Bb, 3), s = Math.pow(L - .0894841775 * A - 1.291485548 * Bb, 3);
        const rgb = [ 4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s ];
        return "#" + rgb.map(c => toSrgb(c).toString(16).padStart(2, "0")).join("").toUpperCase();
    };
    function color(pct, light) {
        const st = STOPS[light ? "l" : "d"], p = Math.max(0, Math.min(100, Number(pct) || 0));
        if (p >= 85) return st[2][1];
        const [a, b] = p < 60 ? [ st[0], st[1] ] : [ st[1], st[2] ], t = (p - a[0]) / (b[0] - a[0]);
        const x = hex2lab(a[1]), y = hex2lab(b[1]);
        return lab2hex(x.map((v, i) => v + (y[i] - v) * t));
    }
    const vars = pct => `--uc:${color(pct, false)};--ucl:${color(pct, true)}`;
    const WD = [ "Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat" ], MON = [ "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec" ];
    const kindOf = name => /week/i.test(String(name || "")) ? "weekly" : "session";
    function reset(raw, name, readIso) {
        const src = String(raw || "").trim();
        const s = src.replace(/\s*\(\s*\d+\s*hour window\s*\)/i, "").replace(/\s+C[SD]?T\b\.?/i, "").trim();
        const m = s.match(/^Resets\s+(?:on\s+)?(?:(Sun|Mon|Tue|Wed|Thu|Fri|Sat)[a-z]*\.?,?\s+)?(?:(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),?\s+)?(?:at\s+)?(\d{1,2}):(\d{2})\s*([AP])\.?M\.?$/i);
        if (!m) return src;
        const time = `${Number(m[4])}:${m[5]} ${m[6].toUpperCase()}M`;
        if (kindOf(name) === "session") return "Resets at " + time;
        let base = new Date(readIso || Date.now());
        if (isNaN(base)) base = new Date;
        let h = Number(m[4]) % 12 + (m[6].toUpperCase() === "P" ? 12 : 0), d;
        if (m[2]) {
            const mo = MON.findIndex(x => x.toLowerCase() === m[2].toLowerCase());
            d = new Date(base.getFullYear(), mo, Number(m[3]), h, Number(m[5]));
            if (d.getTime() < base.getTime() - 7 * 864e5) d.setFullYear(d.getFullYear() + 1);
        } else {
            d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), h, Number(m[5]));
            if (m[1]) {
                const w = WD.findIndex(x => x.toLowerCase() === m[1].toLowerCase());
                let add = (w - d.getDay() + 7) % 7;
                if (add === 0 && d < base) add = 7;
                d.setDate(d.getDate() + add);
            } else if (d < base) d.setDate(d.getDate() + 1);
        }
        return `Resets ${WD[d.getDay()]}, ${MON[d.getMonth()]} ${d.getDate()} at ${time}`;
    }
    function when(iso) {
        const d = new Date(iso || "");
        if (isNaN(d)) return "";
        const t = d.toLocaleTimeString("en-US", {
            hour: "numeric",
            minute: "2-digit"
        }).replace(/\u202f/g, " ");
        return d.toDateString() === (new Date).toDateString() ? t : `${WD[d.getDay()]}, ${MON[d.getMonth()]} ${d.getDate()} at ${t}`;
    }
    const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;"
    }[c]));
    function overlay(label, a, o) {
        o = o || {};
        a = a || {};
        const st = a.status || "ok";
        let msg = "", full = "";
        if (st === "sign-in") {
            msg = "Sign in needed";
            full = `${label} needs you to sign in. The next reading picks it up.`;
        } else if (st === "not running" || st === "held") {
            msg = `${label} read unavailable`;
            full = `${label} was not read (${st}). Showing the last good numbers${a.read_at ? " from " + when(a.read_at) : ""}.`;
        } else if (st !== "ok") {
            const at = when(a.status_at || "");
            msg = `Read failed${at ? " " + at : ""}, ${o.retrying ? "retrying" : "showing last good"}`;
            full = `Could not read ${label}${at ? " at " + at : ""}.` + (a.read_at ? ` Showing the last good numbers from ${when(a.read_at)}.` : " No good numbers yet.");
        } else if (o.grokPending) {
            msg = "Grok read requested";
            full = "Refresh asked for a live Grok Bot read; this clears when the new reading lands.";
        } else if (a.read_at && Date.now() - new Date(a.read_at).getTime() > 30 * 60 * 1e3) {
            msg = `Stale, last read ${when(a.read_at)}`;
            full = `Not updated in over 30 minutes (last read ${when(a.read_at)}).`;
        }
        if (!msg) return "";
        return `<div class="nx-ov" role="status" title="${esc(full)}" aria-label="${esc(full)}"><span>${esc(msg)}</span></div>`;
    }
    const maxPct = limits => Math.max(0, ...(limits || []).map(l => Number(l.percent) || 0));
    return {
        color: color,
        vars: vars,
        reset: reset,
        when: when,
        overlay: overlay,
        maxPct: maxPct,
        kindOf: kindOf
    };
})();

const NX_HIDDEN_APPS = [ "Gemini" ];

function nxHideApps(u) {
    if (!u || !u.apps) return u;
    u.archived_apps = u.archived_apps || {};
    NX_HIDDEN_APPS.forEach(n => {
        if (u.apps[n]) {
            u.archived_apps[n] = u.apps[n];
            delete u.apps[n];
        }
    });
    return u;
}

function renderUsage() {
    const apps = S.usage && S.usage.apps || {};
    const order = [ "Grok Bot", "Claude", "Gemini Neon (Antigravity)" ];
    const labelOf = n => n === "Gemini Neon (Antigravity)" ? "Google Antigravity" : n;
    const planOf = (n, a) => n === "Gemini Neon (Antigravity)" ? "" : a.plan || "";
    const names = order.filter(n => apps[n]).concat(Object.keys(apps).filter(n => !order.includes(n)));
    if (!names.length) {
        $("#usageMini").innerHTML = '<div class="none">No usage readings on disk yet.</div>';
        if ($("#usageFull")) $("#usageFull").innerHTML = "";
        return;
    }
    const reads = names.map(n => apps[n] && apps[n].read_at).filter(Boolean).sort();
    const newest = reads.length ? reads[reads.length - 1] : "";
    $("#usageMini").innerHTML = names.map(n => {
        const a = apps[n] || {};
        const limits = a.limits || [];
        const meters = limits.map(l => `<div class="umeter"><div class="ub"><i class="uc-fill" style="${NXU.vars(l.percent)};width:${Math.min(100, l.percent || 0)}%"></i></div><div class="ulab">${esc(l.name)} <span class="pct uc-num" style="${NXU.vars(l.percent)}">${Number(l.percent || 0).toFixed(1)}%</span></div>${l.reset ? `<div class="ulab">${esc(NXU.reset(l.reset, l.name, a.read_at))}</div>` : ""}</div>`).join("");
        const ov = NXU.overlay(labelOf(n), a, {
            grokPending: n === "Grok Bot" && !!(S.usage && S.usage.grok_read_pending),
            retrying: !!(S.usage && S.usage.running)
        });
        return `<div class="usage-chip uc-stripe" style="${NXU.vars(NXU.maxPct(limits))}"><span class="who">${esc(labelOf(n))}${planOf(n, a) ? " " + esc(planOf(n, a)) : ""}</span><div class="bars nx-ov-host">${meters}${ov}</div></div>`;
    }).join("");
    renderStatusLabel();
}

function usageFullArchived(names, apps, labelOf, planOf, newest) {
    $("#usageFull").innerHTML = names.map(n => {
        const a = apps[n] || {};
        const limits = a.limits || [];
        const meters = limits.map(l => `<div class="umeter"><div class="ub ${barClass(l.percent)}"><i style="width:${Math.min(100, l.percent || 0)}%"></i></div><div class="ulab"><span class="${pctClass(l.percent)}">${Number(l.percent || 0).toFixed(1)}%</span> ${esc(l.name)}</div>${l.reset ? `<div class="ulab">${esc(l.reset)}</div>` : ""}</div>`).join("");
        const note = usageCardNote(labelOf(n), a, newest);
        return `<div class="usage-card"><h3>${esc(labelOf(n))}${planOf(n, a) ? ` <span class="tag">${esc(planOf(n, a))}</span>` : ""}</h3><div class="bars">${meters}</div>${note}</div>`;
    }).join("");
    $("#usageFull").classList.toggle("hidden", !S.usageOpen);
}

const USAGE_STALE_MS = 30 * 60 * 1e3;

function usageCardNote(name, a, newest) {
    if (a && a.status && a.status !== "ok") {
        return `<div class="card-note failed">${esc(usageErrLine(name, a))}</div>`;
    }
    if (name === "Grok Bot" && S.usage && S.usage.grok_read_pending) {
        return '<div class="card-note grok-req">Grok read requested</div>';
    }
    if (a && a.read_at && Date.now() - new Date(a.read_at).getTime() > USAGE_STALE_MS) {
        const lag = clockTime(a.read_at);
        return `<div class="card-note">Not updated in over 30 minutes${lag ? " (last read <b>" + esc(lag) + "</b>)" : ""}.</div>`;
    }
    return "";
}

function clockTime(iso) {
    try {
        const d = new Date(iso);
        if (isNaN(d)) return "";
        const t = d.toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit"
        }).replace(/\u202f/g, " ");
        return d.toDateString() === (new Date).toDateString() ? t : d.toLocaleDateString([], DATE_Y) + ", " + t;
    } catch {
        return "";
    }
}

function usageErrLine(name, a) {
    const at = clockTime(a.status_at || "");
    const good = clockTime(a.read_at || "");
    return `Could not read ${name}${at ? " at " + at : ""}.` + (good ? ` Showing the last good numbers from ${good}.` : " No good numbers yet.");
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

function applyPausedState(u) {
    const paused = !!(u && u.paused_for_update);
    S.pausedForUpdate = paused;
    const el = $("#usageStatus");
    const showing = el && /\b(busy|ok|err)\b/.test(el.className);
    if (paused && !showing) setUsageStatus("paused", u.paused_message || "Paused for update"); else if ($("#usageStatus") && $("#usageStatus").classList.contains("paused")) setUsageStatus(null);
    return paused;
}

function setUsageStatus(kind, text) {
    const el = $("#usageStatus");
    if (!el) return;
    clearTimeout(setUsageStatus.t);
    if (!kind) {
        el.className = "usage-status hidden";
        el.textContent = "";
        return;
    }
    el.className = "usage-status " + kind;
    el.textContent = text;
    if (kind === "ok") setUsageStatus.t = setTimeout(() => setUsageStatus(null), 6e4);
}

function saveViewerForReload() {
    try {
        if (S.viewOpen && S.pid && S.viewRel) {
            const sc = {};
            [ "#docPane", "#viewDoc .doc-wrap", "#imgWrap" ].forEach(q => {
                const e = document.querySelector(q);
                if (e) sc[q] = e.scrollTop;
            });
            sessionStorage.setItem("nexusViewerRestore", JSON.stringify({
                pid: S.pid,
                rel: S.viewRel,
                zoom: S.zoom || 1,
                sc: sc,
                t: Date.now()
            }));
        } else sessionStorage.removeItem("nexusViewerRestore");
    } catch (e) {}
}

function takeViewerRestore(pid) {
    try {
        const nav = (performance.getEntriesByType("navigation")[0] || {}).type;
        const r = JSON.parse(sessionStorage.getItem("nexusViewerRestore") || "null");
        sessionStorage.removeItem("nexusViewerRestore");
        if (nav !== "reload" || !r || r.pid !== pid || Date.now() - r.t > 10 * 60 * 1e3) return null;
        return r;
    } catch (e) {
        return null;
    }
}

function applyViewerRestore(r) {
    if (!r || !S.viewOpen || S.viewRel !== r.rel) return;
    try {
        if (r.zoom && r.zoom !== 1) setZoom(r.zoom);
    } catch (e) {}
    const put = () => Object.entries(r.sc || {}).forEach(([q, y]) => {
        const e = document.querySelector(q);
        if (e) e.scrollTop = y;
    });
    setTimeout(put, 80);
    setTimeout(put, 400);
}

window.addEventListener("pagehide", saveViewerForReload);

function textInProgress() {
    const nf = $("#newForm");
    const newFormOpen = !!nf && !nf.classList.contains("hidden") && [ ...nf.querySelectorAll("input,textarea") ].some(e => e.value.trim());
    return S.dirty || newFormOpen || boardBusy() || [ "#msgIn", "#feedIn", "#inboxIn" ].some(q => {
        const e = $(q);
        return e && e.value.trim();
    });
}

async function checkVersion(force) {
    try {
        const h = await api("/api/health");
        if (S.cfg && h.version && h.version !== S.cfg.version && (force || !textInProgress())) {
            toast(`Updating QTessa Nexus to V${h.version}…`);
            setTimeout(() => location.reload(), 500);
            return true;
        }
    } catch (e) {}
    return false;
}

async function waitForUsage(before, skipBefore, opts) {
    const quiet = !!(opts && opts.quiet);
    const t0 = Date.now();
    while (Date.now() - t0 < 15e4) {
        await sleep(2e3);
        const st = await api("/api/usage/status");
        if (st.ok && st.last_run && st.last_run !== before) {
            S.usage = nxHideApps(st);
            renderUsage();
            const bad = Object.entries(st.apps || {}).filter(([, a]) => a.status && a.status !== "ok");
            if (bad.length) {
                setUsageStatus("err", bad.map(([n, a]) => usageErrLine(n === "Gemini Neon (Antigravity)" ? "Google Antigravity" : n, a)).join(" "));
                if (!quiet) toast("Usage read finished with a problem");
            } else {
                setUsageStatus(null);
                if (!quiet) toast(`Usage read at ${fmtTime(st.last_run)}`);
            }
            return;
        }
        if (!st.running && st.last_skip && st.last_skip.at && st.last_skip.at !== skipBefore) throw new Error(st.last_skip.reason || "the reader skipped this time");
        if (!st.running && Date.now() - t0 > 1e4) throw new Error("the reader stopped without saving new numbers (see the tracker log)");
        if (!quiet) setUsageStatus("busy", "Still reading live usage…");
    }
    throw new Error("it took longer than 2.5 minutes");
}

async function refreshAll(opts) {
    const quiet = !!(opts && opts.quiet);
    const human = !!(opts && opts.human);
    if (!human || quiet) return;
    if (S.pausedForUpdate && !human) return;
    const btn = $("#refreshBtn");
    if (btn.disabled) return;
    btn.disabled = true;
    await RS.bump();
    if (textInProgress()) RS.keep();
    const before = S.usage && S.usage.last_run;
    const skipBefore = S.usage && S.usage.last_skip && S.usage.last_skip.at;
    btn.disabled = true;
    refreshLabel("Reading…");
    setUsageStatus("busy", quiet ? "Reading live usage…" : "Reading usage from Grok Bot, Claude and Google Antigravity now. A purple alert appears for about 20 to 30 seconds for the apps; Google Antigravity is read from the CLI with no extra alert. Please pause typing and the mouse.");
    try {
        const r = await api("/api/refresh", jpost("POST", {
            manual: true,
            human: true
        }));
        if (r.projects) S.projects = sortProjects(r.projects);
        if (r.completed_files) S.completed = r.completed_files;
        if (r.board_files) S.boardFiles = r.board_files;
        if (r.usage) S.usage = nxHideApps(r.usage);
        setLastUpdated(r.time);
        renderOverview();
        renderUsage();
        if (r.unread) setUnread(r.unread);
        if (S.pid || S.panel === "project") showOverview({
            history: "replace"
        });
        try {
            await loadFeed();
        } catch (e) {
            console.warn("feed", e);
        }
        try {
            await loadInbox();
        } catch (e) {
            console.warn("inbox", e);
        }
        const ur = r.usage_read || {};
        if (ur.error) throw new Error(ur.error);
        if (ur.paused && !ur.started) {
            setUsageStatus("paused", ur.message || "Paused for update");
            return;
        }
        if (ur.locked) setUsageStatus("busy", ur.message || "The PC is locked. Reading Google Antigravity only.");
        await waitForUsage(before, skipBefore, {
            quiet: quiet
        });
        if (ur.locked) setUsageStatus("ok", ur.message || "The PC is locked. Google Antigravity was read; Grok Bot and Claude wait for unlock.");
        S.lastLiveRead = (new Date).toISOString();
        renderLastLive();
        setLastUpdated((new Date).toISOString());
    } catch (x) {
        setUsageStatus("err", "Usage read failed: " + x.message + ". The numbers shown are from the last good reading.");
        if (!quiet) toast("Usage read failed");
    } finally {
        btn.disabled = false;
        refreshLabel("Refresh");
        if (S.pausedForUpdate && !/\b(ok|err)\b/.test(($("#usageStatus") || {}).className || "")) setUsageStatus("paused", "Paused for update");
    }
}

async function maybeAutoLiveRead() {
    return;
}

function renderStrip() {
    $("#strip").innerHTML = S.images.map(r => `<div class="thumb ${S.img && S.img.id === r.id ? "sel" : ""}" data-id="${r.id}">\n     <img src="/api/projects/${S.pid}/images/${r.id}/file?v=${r.current}" title="${esc(r.caption || r.id)}">\n     <span class="badge">${r.id.slice(4)} v${r.current}${r.cloud_ok ? " &#9729;" : ""}</span></div>`).join("");
    document.querySelectorAll(".thumb").forEach(t => t.onclick = () => selectImage(t.dataset.id));
}

async function uploadImage(blob, source, name) {
    if (!S.pid) {
        toast("Open a project first");
        return;
    }
    const r = await api(`/api/projects/${S.pid}/images`, {
        method: "POST",
        body: blob,
        headers: {
            "Content-Type": blob.type || "application/octet-stream",
            "X-Source": source,
            "X-Filename": name || ""
        }
    });
    S.images.push(r);
    toast(`Added ${r.id} (${source})`);
    loadProjects();
    await loadFiles();
    const idx = (S.files || []).findIndex(x => x.id === r.id);
    if (idx >= 0) openViewer(idx);
}

async function uploadVersion(blob, name) {
    const r = await api(`/api/projects/${S.pid}/images/${S.img.id}/versions`, {
        method: "POST",
        body: blob,
        headers: {
            "Content-Type": blob.type || "application/octet-stream",
            "X-Source": "file",
            "X-Filename": name || ""
        }
    });
    S.images = S.images.map(x => x.id === r.id ? r : x);
    selectImage(r.id);
    toast(`Saved version ${r.current}; older versions kept`);
    loadFiles();
}

function selectImage(id, v) {
    if (S.dirty && !confirm("Pins not saved. Switch anyway?")) return;
    S.img = S.images.find(x => x.id === id);
    S.v = v || S.img.current;
    S.dirty = false;
    S.sel = null;
    const ver = S.img.versions.find(x => x.v === S.v);
    S.pins = JSON.parse(JSON.stringify(ver.pins || []));
    const mn = $("#marksNote");
    if (mn) mn.textContent = "Draw pins on the image, then save a marked copy. The original stays unchanged.";
    $("#verSel").innerHTML = S.img.versions.map(x => `<option value="${x.v}" ${x.v === S.v ? "selected" : ""}>Version ${x.v}${x.v === S.img.current ? " (current)" : ""}</option>`).join("");
    $("#cloudOk").checked = !!S.img.cloud_ok;
    const im = $("#mainImg");
    im.onload = () => {
        $("#overlay").setAttribute("viewBox", `0 0 ${ver.width} ${ver.height}`);
        $("#overlay").setAttribute("preserveAspectRatio", "none");
        drawPins();
    };
    im.src = `/api/projects/${S.pid}/images/${S.img.id}/file?v=${S.v}`;
    renderMarkedInfo(ver);
}

function renderMarkedInfo(ver) {
    const last = (ver.marked || []).slice(-1)[0];
    $("#markedInfo").innerHTML = `Original: <code>${esc(ver.file)}</code> (never changed)<br>` + (last ? `Latest marked copy: <a target="_blank" href="/api/projects/${S.pid}/marked/${last.file}">${esc(last.file)}</a> (${ver.marked.length} saved)` : "No marked copy yet.");
}

function W() {
    return S.img.versions.find(x => x.v === S.v).width;
}

function H() {
    return S.img.versions.find(x => x.v === S.v).height;
}

function el(tag, attrs, parent) {
    const e = document.createElementNS(SVGNS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    parent && parent.appendChild(e);
    return e;
}

function drawPins() {
    const svg = $("#overlay");
    svg.innerHTML = "";
    if (!S.img) return;
    const w = W(), h = H(), lw = Math.max(3, Math.round(Math.min(w, h) / 220)), br = Math.max(11, Math.round(Math.min(w, h) / 45));
    const defs = el("defs", {}, svg);
    S.pins.forEach((p, i) => {
        const g = el("g", {
            class: "pin",
            "data-i": i
        }, svg);
        const opaque = p.style === "opaque";
        let ax, ay;
        if (p.shape === "arrow") {
            const mid = "ah" + i;
            const mk = el("marker", {
                id: mid,
                viewBox: "0 0 10 10",
                refX: "8",
                refY: "5",
                markerWidth: "5",
                markerHeight: "5",
                orient: "auto-start-reverse"
            }, defs);
            el("path", {
                d: "M0,0 L10,5 L0,10 z",
                fill: p.color
            }, mk);
            el("line", {
                x1: p.x * w,
                y1: p.y * h,
                x2: p.x2 * w,
                y2: p.y2 * h,
                stroke: p.color,
                "stroke-width": lw * (opaque ? 2 : 1),
                "marker-end": `url(#${mid})`
            }, g);
            el("line", {
                x1: p.x * w,
                y1: p.y * h,
                x2: p.x2 * w,
                y2: p.y2 * h,
                stroke: "transparent",
                "stroke-width": lw * 6
            }, g);
            ax = p.x * w;
            ay = p.y * h;
        } else {
            const a = {
                fill: opaque ? p.color : "transparent",
                stroke: p.color,
                "stroke-width": lw
            };
            if (p.shape === "circle") el("ellipse", {
                ...a,
                cx: (p.x + p.w / 2) * w,
                cy: (p.y + p.h / 2) * h,
                rx: Math.abs(p.w * w / 2),
                ry: Math.abs(p.h * h / 2)
            }, g); else el("rect", {
                ...a,
                x: p.x * w,
                y: p.y * h,
                width: p.w * w,
                height: p.h * h
            }, g);
            ax = p.x * w;
            ay = p.y * h;
        }
        el("circle", {
            cx: ax,
            cy: ay,
            r: br,
            fill: p.color,
            stroke: "#fff",
            "stroke-width": 2
        }, g);
        const t = el("text", {
            x: ax,
            y: ay,
            "text-anchor": "middle",
            "dominant-baseline": "central",
            fill: "#fff",
            "font-size": br * 1.2,
            "font-weight": 700
        }, g);
        t.textContent = p.n;
        if (S.sel === i) {
            const hs = br * .9;
            if (p.shape === "arrow") el("circle", {
                class: "handle rot",
                "data-h": "head",
                "data-i": i,
                cx: p.x2 * w,
                cy: p.y2 * h,
                r: hs * .7
            }, svg); else el("rect", {
                class: "handle",
                "data-h": "corner",
                "data-i": i,
                x: (p.x + p.w) * w - hs / 2,
                y: (p.y + p.h) * h - hs / 2,
                width: hs,
                height: hs
            }, svg);
        }
    });
    renderPinList();
}

function renderPinList() {
    $("#pinList").innerHTML = S.pins.length ? S.pins.map((p, i) => `<div class="pinrow ${p.status}" data-i="${i}">\n     <span class="num" style="background:${p.color}">${p.n}</span><span class="small">${p.shape}, ${p.style}</span>\n     <input type="text" value="${esc(p.note)}" placeholder="What should change here?">\n     <label class="small"><input type="checkbox" ${p.status === "done" ? "checked" : ""}> done</label>\n     <button class="ref" title="Mention this pin in chat">#${p.n} &rarr; chat</button><button class="del" title="Remove pin">&times;</button></div>`).join("") : '<div class="small">Pick Arrow, Circle or Square, then drag on the image to drop a numbered pin.</div>';
    document.querySelectorAll(".pinrow").forEach(r => {
        const i = +r.dataset.i;
        r.querySelector("input[type=text]").oninput = e => {
            S.pins[i].note = e.target.value;
            S.dirty = true;
        };
        r.querySelector("input[type=checkbox]").onchange = e => {
            S.pins[i].status = e.target.checked ? "done" : "open";
            S.dirty = true;
            r.classList.toggle("done", e.target.checked);
        };
        r.querySelector(".ref").onclick = () => {
            $("#msgIn").value += ($("#msgIn").value ? " " : "") + `#${S.pins[i].n} `;
            $("#msgIn").focus();
        };
        r.querySelector(".del").onclick = () => {
            S.pins.splice(i, 1);
            S.sel = null;
            S.dirty = true;
            drawPins();
        };
    });
}

function pt(e) {
    const r = $("#overlay").getBoundingClientRect();
    return {
        x: (e.clientX - r.left) / r.width,
        y: (e.clientY - r.top) / r.height
    };
}

function nextN() {
    let n = 1;
    const used = new Set(S.pins.map(p => p.n));
    while (used.has(n)) n++;
    return n;
}

$("#overlay").addEventListener("mousedown", e => {
    if (!S.img) return;
    e.preventDefault();
    const q = pt(e), t = e.target;
    if (t.dataset && t.dataset.h) {
        S.drag = {
            mode: t.dataset.h,
            i: +t.dataset.i
        };
        return;
    }
    const g = t.closest && t.closest("g.pin");
    if (g) {
        const i = +g.dataset.i;
        S.sel = i;
        S.drag = {
            mode: "move",
            i: i,
            start: q,
            orig: {
                ...S.pins[i]
            }
        };
        drawPins();
        return;
    }
    if (S.tool === "select") {
        S.sel = null;
        drawPins();
        return;
    }
    const style = document.querySelector("input[name=style]:checked").value, color = $("#color").value;
    const p = S.tool === "arrow" ? {
        shape: "arrow",
        x: q.x,
        y: q.y,
        x2: q.x,
        y2: q.y
    } : {
        shape: S.tool,
        x: q.x,
        y: q.y,
        w: 0,
        h: 0
    };
    Object.assign(p, {
        style: style,
        color: color,
        note: "",
        status: "open",
        n: nextN()
    });
    S.pins.push(p);
    S.sel = S.pins.length - 1;
    S.drag = {
        mode: "new",
        i: S.sel,
        start: q
    };
    S.dirty = true;
    drawPins();
});

window.addEventListener("mousemove", e => {
    if (!S.drag) return;
    const q = pt(e), p = S.pins[S.drag.i];
    if (S.drag.mode === "move") {
        const dx = q.x - S.drag.start.x, dy = q.y - S.drag.start.y, o = S.drag.orig;
        p.x = o.x + dx;
        p.y = o.y + dy;
        if (p.shape === "arrow") {
            p.x2 = o.x2 + dx;
            p.y2 = o.y2 + dy;
        }
    } else if (p.shape === "arrow") {
        p.x2 = q.x;
        p.y2 = q.y;
    } else if (S.drag.mode === "new") {
        const s = S.drag.start;
        p.x = Math.min(s.x, q.x);
        p.y = Math.min(s.y, q.y);
        p.w = Math.abs(q.x - s.x);
        p.h = Math.abs(q.y - s.y);
    } else if (S.drag.mode === "corner") {
        p.w = Math.max(.01, q.x - p.x);
        p.h = Math.max(.01, q.y - p.y);
    }
    S.dirty = true;
    drawPins();
});

window.addEventListener("mouseup", () => {
    if (!S.drag) return;
    const p = S.pins[S.drag.i];
    if (S.drag.mode === "new") {
        if (p.shape === "arrow" && Math.hypot(p.x2 - p.x, p.y2 - p.y) < .01) {
            p.x2 = p.x + .08;
            p.y2 = p.y - .08;
        }
        if (p.shape !== "arrow" && (p.w < .01 || p.h < .01)) {
            p.x -= .04;
            p.y -= .04;
            p.w = .08;
            p.h = .08 * W() / H();
        }
        drawPins();
        setTimeout(() => {
            const r = document.querySelector(`.pinrow[data-i="${S.drag ? S.drag.i : S.sel}"] input[type=text]`);
            r && r.focus();
        }, 0);
    }
    S.drag = null;
});

document.addEventListener("keydown", e => {
    if (e.key === "Delete" && S.sel !== null && document.activeElement.tagName !== "INPUT" && document.activeElement.tagName !== "TEXTAREA") {
        S.pins.splice(S.sel, 1);
        S.sel = null;
        S.dirty = true;
        drawPins();
    }
});

document.querySelectorAll(".tool").forEach(b => b.onclick = () => {
    S.tool = b.dataset.tool;
    document.querySelectorAll(".tool").forEach(x => x.classList.toggle("on", x === b));
});

document.querySelectorAll("input[name=style]").forEach(r => r.onchange = () => {
    if (S.sel !== null) {
        S.pins[S.sel].style = r.value;
        S.dirty = true;
        drawPins();
    }
});

if ($("#color")) $("#color").onchange = () => {
    if (S.sel !== null) {
        S.pins[S.sel].color = $("#color").value;
        S.dirty = true;
        drawPins();
    }
};

$("#saveBtn").onclick = async () => {
    const r = await api(`/api/projects/${S.pid}/images/${S.img.id}/pins`, jpost("PUT", {
        pins: S.pins,
        v: S.v
    }));
    S.images = S.images.map(x => x.id === r.image.id ? r.image : x);
    S.img = r.image;
    S.dirty = false;
    const ver = r.image.versions.find(x => x.v === S.v);
    S.pins = JSON.parse(JSON.stringify(ver.pins));
    drawPins();
    renderMarkedInfo(ver);
    toast(r.marked ? `Saved ${r.marked.file}. Original unchanged.` : "Pins cleared.");
};

$("#cloudOk").onchange = async e => {
    const r = await api(`/api/projects/${S.pid}/images/${S.img.id}/cloud`, jpost("PUT", {
        cloud_ok: e.target.checked
    }));
    S.images = S.images.map(x => x.id === r.id ? r : x);
    S.img.cloud_ok = r.cloud_ok;
    loadFiles();
    toast(r.cloud_ok ? "Claude and Gemini may receive this image" : "Cloud AI will not receive this image");
};

$("#verSel").onchange = e => selectImage(S.img.id, +e.target.value);

$("#fileIn").onchange = async e => {
    for (const f of e.target.files) await uploadImage(f, "file", f.name).catch(x => toast(x.message));
    e.target.value = "";
};

$("#verIn").onchange = async e => {
    const f = e.target.files[0];
    if (f) await uploadVersion(f, f.name).catch(x => toast(x.message));
    e.target.value = "";
};

document.addEventListener("paste", async e => {
    const items = [ ...(e.clipboardData || {}).items || [] ].filter(i => i.type.startsWith("image/"));
    if (!items.length) return;
    e.preventDefault();
    for (const it of items) await uploadImage(it.getAsFile(), "clipboard", "clipboard paste").catch(x => toast(x.message));
});

$("#imgWrap").addEventListener("dragover", e => e.preventDefault());

document.body.addEventListener("drop", async e => {
    e.preventDefault();
    for (const f of e.dataTransfer.files) if (f.type.startsWith("image/")) await uploadImage(f, "file", f.name).catch(x => toast(x.message));
});

document.body.addEventListener("dragover", e => e.preventDefault());

function renderMsg(m) {
    const name = (S.cfg.members[m.author] || {
        name: m.author
    }).name;
    if (m.kind === "route") {
        return `<div class="msg route" data-id="${m.id}">&#8627; ${esc(m.text)}</div>`;
    }
    const parent = m.reply_to && S.msgs.find(x => x.id === m.reply_to);
    return `<div class="msg" data-id="${m.id}"><span class="who">${esc(name)}</span><span class="when">${fmtTime(m.ts)}</span>\n    ${(m.mentions || []).map(x => `<span class="chip">@${x}</span>`).join("")}\n    ${parent ? `<div class="rt">&#8617; ${esc((S.cfg.members[parent.author] || {
        name: parent.author
    }).name)}: ${esc(parent.text.slice(0, 120))}</div>` : ""}\n    <div class="txt">${esc(m.text).replace(/(^|\s)#(\d{1,3})\b/g, "$1<b>#$2</b>")}</div>\n    <div class="acts"><a data-reply="${m.id}">Reply</a></div></div>`;
}

async function pollChat() {
    if (!S.pid) return;
    const pid = S.pid;
    try {
        const news = await api(`/api/projects/${pid}/chat?after=${S.seq}`);
        if (pid !== S.pid) return;
        if (news.length) {
            const box = $("#msgs"), atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
            S.msgs.push(...news);
            S.seq = news[news.length - 1].seq + 1;
            box.insertAdjacentHTML("beforeend", news.map(renderMsg).join(""));
            box.querySelectorAll("[data-reply]").forEach(a => a.onclick = () => setReply(a.dataset.reply));
            if (atEnd) box.scrollTop = box.scrollHeight;
        }
    } catch (e) {}
}

function setReply(id) {
    S.replyTo = id;
    const m = S.msgs.find(x => x.id === id);
    $("#replyBar").classList.remove("hidden");
    $("#replyTo").textContent = m ? `${m.author}: ${m.text.slice(0, 60)}` : id;
    $("#msgIn").focus();
}

$("#replyX").onclick = () => {
    S.replyTo = null;
    $("#replyBar").classList.add("hidden");
};

async function send() {
    const text = $("#msgIn").value.trim();
    if (!text || !S.pid) return;
    await api(`/api/projects/${S.pid}/chat`, jpost("POST", {
        author: POSTER,
        text: text,
        reply_to: S.replyTo
    })).catch(x => toast(x.message));
    $("#msgIn").value = "";
    $("#replyX").onclick();
    pollChat();
}

$("#sendBtn").onclick = send;

$("#msgIn").addEventListener("keydown", e => {
    if (e.key === "Enter" && e.ctrlKey) {
        e.preventDefault();
        send();
    }
});

const MARK_LABELS = {
    open: "Open",
    reviewing: "Reviewing",
    approved: "Approved",
    "change-needed": "Change needed"
};

function setUnread(u) {
    const fu = $("#feedUnread"), iu = $("#inboxUnread");
    if (fu) {
        fu.textContent = u.feed || 0;
        fu.classList.toggle("hidden", !(u.feed > 0));
    }
    if (iu) {
        iu.textContent = u.inbox || 0;
        iu.classList.toggle("hidden", !(u.inbox > 0));
    }
}

async function loadUnread() {
    try {
        setUnread(await api("/api/feed/unread?who=owner"));
    } catch (e) {}
}

function feedQuery(box) {
    const isInbox = box === "inbox";
    const f = isInbox ? S.inboxFilter : S.feedFilter;
    const q = ((isInbox ? $("#inboxSearch") : $("#feedSearch"))?.value || "").trim();
    const p = new URLSearchParams({
        box: box,
        who: "owner"
    });
    if (q) p.set("q", q);
    if (f === "unread") p.set("unread", "1"); else if (f === "mentions") p.set("mentions", "1"); else if ([ "report", "team-send", "p-post" ].includes(f)) p.set("source", f); else if ([ "open", "reviewing", "approved", "change-needed" ].includes(f)) p.set("mark", f);
    return "/api/feed?" + p.toString();
}

async function loadFeed() {
    try {
        const d = await api(feedQuery("feed"));
        S.feedMsgs = d.messages || [];
        if (d.unread) setUnread(d.unread);
        renderFeedList("#feedList", S.feedMsgs, "feed");
    } catch (x) {
        toast(x.message);
    }
}

async function loadInbox() {
    try {
        const d = await api(feedQuery("inbox"));
        S.inboxMsgs = d.messages || [];
        if (d.unread) setUnread(d.unread);
        renderFeedList("#inboxList", S.inboxMsgs, "inbox");
    } catch (x) {
        toast(x.message);
    }
}

function renderFeedList(sel, msgs, box) {
    const el = $(sel);
    if (!el) return;
    if (!msgs.length) {
        el.innerHTML = '<div class="none">No messages in this view.</div>';
        return;
    }
    const byId = Object.fromEntries(msgs.map(m => [ m.id, m ]));
    el.innerHTML = msgs.map(m => {
        const parent = m.reply_to && (byId[m.reply_to] || S.feedMsgs.find(x => x.id === m.reply_to) || S.inboxMsgs.find(x => x.id === m.reply_to));
        const long = (m.text || "").length > 280;
        const open = !!S.expanded[m.id];
        const body = open || !long ? m.text || "" : (m.text || "").slice(0, 280) + " …";
        const src = {
            post: "Team Feed",
            "team-send": "Team Send",
            report: "Report",
            "p-post": "POST"
        }[m.source] || m.source;
        const marks = Object.entries(MARK_LABELS).map(([k, l]) => `<button type="button" data-mark="${k}" data-id="${esc(m.id)}" class="${(m.mark || "open") === k ? "on" : ""}">${l}</button>`).join("");
        return `<article class="fmsg ${m.read ? "" : "unread"}" data-id="${esc(m.id)}">\n      <div class="f-top">\n        <span class="who">${esc(m.author)}</span>\n        <span class="when">${fmtTime(m.ts)}</span>\n        <span class="tag">${esc(src)}</span>\n        ${m.inbox ? '<span class="tag kind">Inbox</span>' : ""}\n        ${(m.mentions || []).map(n => `<span class="chip">@${esc(n)}</span>`).join("")}\n        ${m.read ? "" : '<span class="tag committed">Unread</span>'}\n      </div>\n      ${m.title ? `<div class="ftitle">${esc(m.title)}</div>` : ""}\n      ${parent ? `<div class="rt">Re: ${esc((parent.author || "") + ": " + (parent.text || "").slice(0, 80))}</div>` : ""}\n      <div class="ftxt ${long && !open ? "short" : ""}">${esc(body)}</div>\n      ${long ? `<button type="button" class="fmore" data-exp="${esc(m.id)}">${open ? "Show less" : "Show more"}</button>` : ""}\n      <div class="f-acts">\n        ${marks}\n        <button type="button" data-reply="${esc(m.id)}" data-box="${box}">Reply</button>\n      </div>\n    </article>`;
    }).join("");
    el.querySelectorAll("[data-mark]").forEach(b => b.onclick = () => markMsg(b.dataset.id, b.dataset.mark, box));
    el.querySelectorAll("[data-reply]").forEach(b => b.onclick = () => setFeedReply(b.dataset.reply, b.dataset.box));
    el.querySelectorAll("[data-exp]").forEach(b => b.onclick = () => {
        S.expanded[b.dataset.exp] = !S.expanded[b.dataset.exp];
        if (box === "inbox") renderFeedList("#inboxList", S.inboxMsgs, "inbox"); else renderFeedList("#feedList", S.feedMsgs, "feed");
    });
    el.querySelectorAll(".fmsg").forEach(card => card.addEventListener("click", ev => {
        if (ev.target.closest("button,a,input,textarea,select")) return;
        const id = card.dataset.id;
        const m = msgs.find(x => x.id === id);
        if (m && !m.read) readMsg(id, box);
    }));
}

async function markMsg(id, mark, box) {
    try {
        await api(`/api/feed/${id}/mark`, jpost("POST", {
            mark: mark,
            by: POSTER
        }));
        if (box === "inbox") loadInbox(); else loadFeed();
        loadUnread();
    } catch (x) {
        toast(x.message);
    }
}

async function readMsg(id, box) {
    try {
        await api(`/api/feed/${id}/read`, jpost("POST", {
            who: "owner"
        }));
        if (box === "inbox") loadInbox(); else loadFeed();
        loadUnread();
    } catch (x) {}
}

function setFeedReply(id, box) {
    const list = box === "inbox" ? S.inboxMsgs : S.feedMsgs;
    const m = list.find(x => x.id === id);
    if (box === "inbox") {
        S.inboxReply = id;
        $("#inboxReplyBar").classList.remove("hidden");
        $("#inboxReplyTo").textContent = m ? `${m.author}: ${(m.text || "").slice(0, 60)}` : id;
        $("#inboxIn").focus();
    } else {
        S.feedReply = id;
        $("#feedReplyBar").classList.remove("hidden");
        $("#feedReplyTo").textContent = m ? `${m.author}: ${(m.text || "").slice(0, 60)}` : id;
        $("#feedIn").focus();
    }
}

async function sendFeed(box) {
    const isInbox = box === "inbox";
    const text = ((isInbox ? $("#inboxIn") : $("#feedIn"))?.value || "").trim();
    if (!text) return;
    try {
        await api("/api/feed", jpost("POST", {
            author: POSTER,
            text: text,
            reply_to: isInbox ? S.inboxReply : S.feedReply,
            inbox: isInbox
        }));
        if (isInbox) {
            $("#inboxIn").value = "";
            S.inboxReply = null;
            $("#inboxReplyBar").classList.add("hidden");
            await loadInbox();
        } else {
            $("#feedIn").value = "";
            S.feedReply = null;
            $("#feedReplyBar").classList.add("hidden");
            await loadFeed();
        }
        loadUnread();
    } catch (x) {
        toast(x.message);
    }
}

$("#newBtn").onclick = () => $("#newForm").classList.toggle("hidden");

$("#newCancel").onclick = () => $("#newForm").classList.add("hidden");

$("#newForm").onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
        const c = await api("/api/projects", jpost("POST", Object.fromEntries(f)));
        e.target.reset();
        $("#newForm").classList.add("hidden");
        await loadProjects();
        openProject(c.pid);
    } catch (x) {
        toast(x.message);
    }
};

$("#filter").oninput = renderOverview;

const viewSel = $("#viewSel"), statusSel = $("#statusSel");

if (viewSel) viewSel.onchange = () => {
    S.view = viewSel.value;
    renderOverview();
};

if (statusSel) statusSel.onchange = () => {
    S.statusFilter = statusSel.value;
    renderOverview();
};

$("#backBtn").onclick = () => {
    if (S.panel === "project" && S.projPushed && !S.dirty) {
        const n = S.viewOpen && S.viewHist ? -2 : -1;
        S.projPushed = false;
        S.viewHist = false;
        history.go(n);
        return;
    }
    showOverview();
};

$("#refreshBtn").onclick = e => {
    if (!e || !e.isTrusted) return;
    refreshAll({
        human: true
    });
};

document.querySelectorAll("#appNav [data-panel]").forEach(b => b.onclick = () => {
    if (b.dataset.panel === "overview") showOverview(); else showPanel(b.dataset.panel);
});

const arrBtn = $("#arrBtn");

if (arrBtn) arrBtn.onclick = () => {
    S.arrange = !S.arrange;
    renderOverview();
    orderLive(S.arrange ? "Arrange mode on. Drag a card, or use Move to." : "Arrange mode off.");
};

const resetOrderBtn = $("#resetOrderBtn");

if (resetOrderBtn) resetOrderBtn.onclick = resetOrder;

const workFeed = $("#workFeed");

if (workFeed) workFeed.onclick = () => {
    showPanel("feed");
};

const workInbox = $("#workInbox");

if (workInbox) workInbox.onclick = () => {
    showPanel("inbox");
};

const workArch = $("#workArchive");

if (workArch) workArch.onclick = async () => {
    if (!S.pid) return;
    if (!confirm("Archive this card? The folder is renamed in place after a hash check.")) return;
    try {
        const r = await api("/api/projects/" + encodeURIComponent(S.pid) + "/archive", jpost("POST", {}));
        toast("Archived " + (r.pid || S.pid));
        closeViewer(true);
        showOverview();
        await loadProjects();
    } catch (e) {
        toast(String(e.message || e));
    }
};

document.querySelectorAll("#feedFilters [data-ff]").forEach(b => b.onclick = () => {
    S.feedFilter = b.dataset.ff;
    document.querySelectorAll("#feedFilters [data-ff]").forEach(x => x.classList.toggle("on", x === b));
    loadFeed();
});

document.querySelectorAll("#inboxFilters [data-iff]").forEach(b => b.onclick = () => {
    S.inboxFilter = b.dataset.iff;
    document.querySelectorAll("#inboxFilters [data-iff]").forEach(x => x.classList.toggle("on", x === b));
    loadInbox();
});

$("#feedSearch").oninput = () => {
    clearTimeout(loadFeed.t);
    loadFeed.t = setTimeout(loadFeed, 200);
};

$("#inboxSearch").oninput = () => {
    clearTimeout(loadInbox.t);
    loadInbox.t = setTimeout(loadInbox, 200);
};

$("#feedSend").onclick = () => sendFeed("feed");

$("#inboxSend").onclick = () => sendFeed("inbox");

$("#feedIn").addEventListener("keydown", e => {
    if (e.key === "Enter" && e.ctrlKey) {
        e.preventDefault();
        sendFeed("feed");
    }
});

$("#inboxIn").addEventListener("keydown", e => {
    if (e.key === "Enter" && e.ctrlKey) {
        e.preventDefault();
        sendFeed("inbox");
    }
});

$("#feedReplyX").onclick = () => {
    S.feedReply = null;
    $("#feedReplyBar").classList.add("hidden");
};

$("#inboxReplyX").onclick = () => {
    S.inboxReply = null;
    $("#inboxReplyBar").classList.add("hidden");
};

$("#feedReadAll").onclick = async () => {
    await api("/api/feed/read-all", jpost("POST", {
        who: "owner",
        box: "feed"
    }));
    loadFeed();
    loadUnread();
};

$("#inboxReadAll").onclick = async () => {
    await api("/api/feed/read-all", jpost("POST", {
        who: "owner",
        box: "inbox"
    }));
    loadInbox();
    loadUnread();
};

function startHeaderClock() {
    const el = $("#clock");
    if (!el) return;
    const full = el.querySelector(".clock-full");
    const short = el.querySelector(".clock-short");
    const tick = () => {
        const now = new Date;
        const parts = new Intl.DateTimeFormat("en-US", {
            timeZone: "America/Chicago",
            weekday: "short",
            month: "short",
            day: "numeric",
            year: "numeric",
            hour: "numeric",
            minute: "2-digit"
        }).formatToParts(now);
        const get = t => (parts.find(p => p.type === t) || {}).value || "";
        const day = get("day");
        const mon = get("month");
        const wk = get("weekday");
        const yr = get("year");
        let hour = get("hour");
        const minute = get("minute");
        const dayp = get("dayPeriod");
        const time = (hour + ":" + minute + (dayp ? " " + dayp : "")).replace(/\u202f/g, " ");
        if (full) full.textContent = wk + " " + mon + " " + day + ", " + yr + ", " + time;
        if (short) short.textContent = mon + " " + day + ", " + yr + ", " + time;
        el.title = full && full.textContent || "";
    };
    tick();
    clearInterval(startHeaderClock.t);
    startHeaderClock.t = setInterval(tick, 15e3);
}

(async () => {
    S.cfg = await api("/api/config");
    $("#ver").textContent = "V" + S.cfg.version;
    startHeaderClock();
    $("#askBtns").innerHTML = Object.entries(S.cfg.members).filter(([k]) => k !== "owner").map(([k, m]) => `<button data-at="${k}">Ask ${esc(m.name.split(" ")[0])}</button>`).join("");
    document.querySelectorAll("[data-at]").forEach(b => b.onclick = () => {
        $("#msgIn").value = `@${b.dataset.at} ` + $("#msgIn").value;
        $("#msgIn").focus();
    });
    const askHtml = Object.entries(S.cfg.members).filter(([k]) => k !== "owner").map(([k, m]) => `<button data-fat="${k}">Ask ${esc(m.name.split(" ")[0])}</button>`).join("") + `<button data-fat="owner">@You</button>`;
    $("#feedAskBtns").innerHTML = askHtml;
    $("#inboxAskBtns").innerHTML = askHtml;
    document.querySelectorAll("#feedAskBtns [data-fat]").forEach(b => b.onclick = () => {
        $("#feedIn").value = `@${b.dataset.fat} ` + $("#feedIn").value;
        $("#feedIn").focus();
    });
    document.querySelectorAll("#inboxAskBtns [data-fat]").forEach(b => b.onclick = () => {
        $("#inboxIn").value = `@${b.dataset.fat} ` + $("#inboxIn").value;
        $("#inboxIn").focus();
    });
    await loadUsage();
    sessionStorage.removeItem("nexusRefreshAfterReload");
    const view = new URLSearchParams(location.search).get("view");
    if (view && [ "all", "projects", "proposals", "shopping" ].includes(view)) {
        S.view = view;
        const vs = $("#viewSel");
        if (vs) vs.value = view;
    }
    await loadProjects();
    await loadUnread();
    setLastUpdated((new Date).toISOString());
    const panel = new URLSearchParams(location.search).get("panel");
    const h = decodeURIComponent(location.hash.slice(1));
    if (/^(?:P-)?[A-Z0-9][A-Z0-9-]+$/.test(h)) {
        if (history.state == null) {
            history.replaceState({
                panel: "overview",
                pid: null,
                scroll: 0
            }, "", navUrl({
                panel: "overview",
                pid: null
            }));
            openProject(h);
        } else {
            const hs = Object.assign({}, history.state);
            if (hs.view) {
                delete hs.view;
                delete hs.fromOv;
                history.replaceState(hs, "", location.pathname + location.search + location.hash);
            }
            const vr = takeViewerRestore(h);
            openProject(h, {
                history: "none",
                fromOv: !!hs.fromOv,
                openRel: vr ? vr.rel : undefined
            }).then(() => applyViewerRestore(vr)).catch(() => {});
        }
    } else if (panel === "feed" || panel === "inbox") showPanel(panel, {
        history: "none"
    }); else replaceNav(currentNavState());
    window.addEventListener("popstate", onPopState);
    const hideBox = $("#showHidden");
    if (hideBox) {
        hideBox.checked = !!S.showHidden;
        hideBox.onchange = () => {
            S.showHidden = !!hideBox.checked;
            renderFileGrid();
        };
    }
    bindMarkupTools();
    if (new URLSearchParams(location.search).has("layout")) {
        const run = () => {
            const w = document.documentElement.scrollWidth;
            const cw = document.documentElement.clientWidth;
            const missing = [ "Refresh", "Team Feed", "Inbox", "Overview", "Listen" ].filter(s => !document.body.innerText.includes(s));
            const open = document.getElementById("project") && !document.getElementById("project").classList.contains("hidden");
            const extras = [];
            if (open) extras.push(...[ "Card facts", "Files and images", "Review marks" ].filter(s => document.body.innerText.includes(s)));
            if (S.panel === "feed") extras.push(...[ "Team Send", "Search the feed" ].filter(s => document.body.innerText.includes(s) || document.body.innerHTML.includes(s)));
            if (S.panel === "inbox") extras.push(...[ "Owner Inbox", "Search Owner Inbox" ].filter(s => document.body.innerText.includes(s) || document.body.innerHTML.includes("Search Owner Inbox")));
            document.title = "layout iw=" + window.innerWidth + " overflow=" + (w > cw + 1 ? "yes" : "no") + " sw=" + w + " cw=" + cw + " missing=" + missing.join("|") + " seen=" + extras.join("|");
        };
        setTimeout(run, 800);
        setTimeout(run, 2500);
    }
    $("#viewClose").onclick = () => dismissViewer();
    const viewBack = $("#viewBack");
    if (viewBack) viewBack.onclick = () => dismissViewer();
    $("#viewPrev").onclick = () => openViewer(neighborIndex(-1));
    $("#viewNext").onclick = () => openViewer(neighborIndex(1));
    const barPrev = $("#viewBarPrev");
    const barNext = $("#viewBarNext");
    if (barPrev) barPrev.onclick = () => openViewer(neighborIndex(-1));
    if (barNext) barNext.onclick = () => openViewer(neighborIndex(1));
    $("#viewZoomIn").onclick = () => setZoom((S.zoom || 1) * 1.2);
    $("#viewZoomOut").onclick = () => setZoom((S.zoom || 1) / 1.2);
    const viewReset = $("#viewReset");
    if (viewReset) viewReset.onclick = () => setZoom(1);
    const viewKeep = $("#viewKeep");
    if (viewKeep) viewKeep.onclick = () => toggleKeep();
    const viewMark = $("#viewMark");
    if (viewMark) viewMark.onchange = () => setFileMark(viewMark.value);
    document.querySelectorAll("#viewPinTools .tool-bar").forEach(b => b.onclick = () => {
        const t = document.querySelector('.toolbar .tool[data-tool="' + b.dataset.tool + '"]');
        if (t) t.click();
    });
    const viewMore = $("#viewMore");
    const moreMenu = $("#viewMoreMenu");
    if (viewMore && moreMenu) {
        viewMore.onclick = ev => {
            ev.stopPropagation();
            const hide = !moreMenu.classList.contains("hidden");
            moreMenu.classList.toggle("hidden", hide);
            moreMenu.hidden = hide;
            if (!hide) {
                moreMenu.innerHTML = [ "Open in app", "Open folder", "Keep at top", "Prev", "Next", "Draw", "Highlight", "Text note", "Save marked copy" ].map(s => `<button type="button" data-more="${s}">${s}</button>`).join("");
                moreMenu.querySelectorAll("[data-more]").forEach(btn => btn.onclick = () => {
                    const k = btn.dataset.more;
                    moreMenu.classList.add("hidden");
                    moreMenu.hidden = true;
                    if (k === "Open in app") $("#workOpenApp") && $("#workOpenApp").click(); else if (k === "Open folder") $("#workOpenFolder") && $("#workOpenFolder").click(); else if (k === "Keep at top") toggleKeep(); else if (k === "Prev") openViewer(neighborIndex(-1)); else if (k === "Next") openViewer(neighborIndex(1)); else if (k === "Draw") {
                        const t = document.querySelector('#markupTools [data-tool="draw"]');
                        if (t) t.click();
                    } else if (k === "Highlight") {
                        const t = document.querySelector('#markupTools [data-tool="highlight"]');
                        if (t) t.click();
                    } else if (k === "Text note") {
                        const t = document.querySelector('#markupTools [data-tool="text"]');
                        if (t) t.click();
                    } else if (k === "Save marked copy") {
                        const t = $("#markSave");
                        if (t) t.click();
                    }
                });
            }
        };
    }
    $("#viewer").addEventListener("wheel", e => {
        if ($("#viewImage").classList.contains("hidden") && $("#viewDoc").classList.contains("hidden")) return;
        if ($("#viewDoc").classList.contains("hidden") === false && !e.ctrlKey && !e.metaKey) return;
        if ($("#viewImage").classList.contains("hidden") === false) {
            e.preventDefault();
            setZoom((S.zoom || 1) * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
        }
    }, {
        passive: false
    });
    bindBackdropClose();
    document.addEventListener("keydown", e => {
        if (!S.viewOpen) return;
        if (isTextTarget(document.activeElement)) {
            if (e.key === "Escape") {
                e.preventDefault();
                document.activeElement.blur();
            }
            return;
        }
        if (e.key === "Escape") {
            e.preventDefault();
            dismissViewer();
        } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            if (visibleFiles().length > 1) openViewer(neighborIndex(-1));
        } else if (e.key === "ArrowRight") {
            e.preventDefault();
            if (visibleFiles().length > 1) openViewer(neighborIndex(1));
        } else if (e.key === "+" || e.key === "=") {
            setZoom((S.zoom || 1) * 1.2);
        } else if (e.key === "-" || e.key === "_") {
            setZoom((S.zoom || 1) / 1.2);
        } else if (e.key === "0") {
            setZoom(1);
        } else if (e.key === "p" || e.key === "P") {
            e.preventDefault();
            toggleKeep();
        }
    });
    [ "mousemove", "mousedown", "keydown", "scroll", "pointerdown", "touchstart", "wheel" ].forEach(ev => {
        document.addEventListener(ev, touchActivity, {
            passive: true
        });
    });
    S.lastActivity = Date.now();
    function layoutHeader() {
        const h = document.querySelector("header");
        if (!h) return;
        const bottom = Math.round(h.getBoundingClientRect().bottom);
        document.documentElement.style.setProperty("--header-h", bottom + "px");
    }
    layoutHeader();
    window.addEventListener("resize", layoutHeader);
    setInterval(pollChat, 2e3);
    setInterval(async () => {
        try {
            if (S.panel === "feed") await loadFeed(); else if (S.panel === "inbox") await loadInbox(); else await loadUnread();
        } catch (e) {}
    }, 5e3);
    setInterval(async () => {
        try {
            if (boardBusy()) return;
            if (await checkVersion(false)) return;
            await loadProjects();
            await loadUsage();
            setLastUpdated((new Date).toISOString());
        } catch (e) {}
    }, 6e4);
    setInterval(maybeAutoLiveRead, 1e4);
})();

const THEMES = [ "light", "dark", "soothing-blue", "warm-gold" ];

const THEME_KEY = "nexus-theme";

const THEME_VER_KEY = "nexus-theme-ver";

const THEME_PICK_HOLD_MS = 3e3;

function themeVerNum(v) {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function readStoredThemeVer() {
    try {
        return themeVerNum(localStorage.getItem(THEME_VER_KEY));
    } catch (e) {
        return 0;
    }
}

function readStoredTheme() {
    let name = null;
    try {
        name = localStorage.getItem(THEME_KEY);
    } catch (e) {}
    return {
        theme: THEMES.includes(name) ? name : null,
        ver: readStoredThemeVer()
    };
}

function adoptRemoteTheme(d, isPoll) {
    if (!d || !THEMES.includes(d.theme)) return false;
    if (isPoll && Date.now() < (S.themePickHoldUntil || 0)) return false;
    const ver = themeVerNum(d.ver);
    if (!(ver > (S.themeVer || 0))) return false;
    applyTheme(d.theme, true, ver);
    return true;
}

const THEME_LABEL = {
    light: "Light",
    dark: "Dark",
    "soothing-blue": "Soothing Blue",
    "warm-gold": "Warm Gold"
};

const THEME_DOT = {
    light: "light",
    dark: "dark",
    "soothing-blue": "blue",
    "warm-gold": "gold"
};

function applyTheme(name, save, ver) {
    if (!THEMES.includes(name)) name = "dark";
    S.theme = name;
    document.documentElement.setAttribute("data-theme", name);
    if (ver !== undefined) S.themeVer = themeVerNum(ver);
    if (save) {
        try {
            localStorage.setItem(THEME_KEY, name);
            localStorage.setItem(THEME_VER_KEY, String(S.themeVer || 0));
        } catch (e) {}
    }
    const lab = $("#themeBtnLab");
    if (lab) lab.textContent = THEME_LABEL[name] || name;
    const dot = $("#themeDot");
    if (dot) dot.className = "theme-dot " + (THEME_DOT[name] || "dark");
    document.querySelectorAll("#themeToggle [data-theme-name]").forEach(b => {
        const on = b.dataset.themeName === name;
        b.classList.toggle("on", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
    });
    const link = $("#listeningLink");
    if (link && link.href && link.href.indexOf("http") === 0) {
        try {
            const u = new URL(link.href);
            u.searchParams.set("theme", name);
            link.href = u.toString();
        } catch (e) {}
    }
}

async function persistTheme(name) {
    const ver = Math.max(Date.now(), (S.themeVer || 0) + 1);
    S.themePickHoldUntil = Date.now() + THEME_PICK_HOLD_MS;
    applyTheme(name, true, ver);
    try {
        const r = await fetch("/api/theme", jpost("PUT", {
            theme: name,
            ver: ver
        }));
        const d = await r.json().catch(() => ({}));
        if (r.status === 409) {
            if (d && THEMES.includes(d.theme) && themeVerNum(d.ver) > (S.themeVer || 0)) applyTheme(d.theme, true, d.ver);
        } else if (r.ok && d && themeVerNum(d.ver) > (S.themeVer || 0) && d.theme === S.theme) {
            S.themeVer = themeVerNum(d.ver);
            try {
                localStorage.setItem(THEME_VER_KEY, String(S.themeVer));
            } catch (e) {}
        }
    } catch (e) {}
}

function closeThemeMenu() {
    const menu = $("#themeMenu");
    const btn = $("#themeBtn");
    if (menu) {
        menu.classList.add("hidden");
        menu.hidden = true;
    }
    if (btn) btn.setAttribute("aria-expanded", "false");
}

(function() {
    let t = "dark";
    try {
        t = localStorage.getItem(THEME_KEY) || "dark";
    } catch (e) {}
    S.themeVer = readStoredThemeVer();
    applyTheme(t, false);
    const btn = $("#themeBtn");
    const menu = $("#themeMenu");
    if (btn && menu) {
        btn.addEventListener("click", ev => {
            ev.stopPropagation();
            const open = menu.classList.contains("hidden");
            menu.classList.toggle("hidden", !open);
            menu.hidden = !open;
            btn.setAttribute("aria-expanded", open ? "true" : "false");
        });
        document.addEventListener("click", ev => {
            if (!ev.target.closest("#themeToggle")) closeThemeMenu();
        });
    }
    document.querySelectorAll("#themeToggle [data-theme-name]").forEach(b => b.addEventListener("click", ev => {
        ev.stopPropagation();
        persistTheme(b.dataset.themeName);
        closeThemeMenu();
    }));
    window.addEventListener("storage", e => {
        if (e.key !== THEME_KEY && e.key !== THEME_VER_KEY) return;
        adoptRemoteTheme(readStoredTheme(), false);
    });
    fetch("/api/theme", {
        cache: "no-store"
    }).then(r => r.json()).then(d => {
        adoptRemoteTheme(d, false);
    }).catch(() => {});
    setInterval(() => {
        fetch("/api/theme", {
            cache: "no-store"
        }).then(r => r.json()).then(d => {
            adoptRemoteTheme(d, true);
        }).catch(() => {});
    }, 8e3);
})();

function routeState(st) {
    const pid = st.pid || location.hash && decodeURIComponent(location.hash.slice(1)) || null;
    if (pid && /^(?:P-)?[A-Z0-9][A-Z0-9-]+$/.test(pid)) {
        if (S.pid !== pid || S.panel !== "project") openProject(pid, {
            history: "none",
            fromOv: !!st.fromOv
        }); else S.projPushed = !!st.fromOv;
        if (st.scroll) setTimeout(() => window.scrollTo(0, st.scroll), 0);
        return;
    }
    showOverview({
        history: "none",
        scroll: st.scroll,
        keepScroll: true
    });
}

function onPopState(ev) {
    if (S.ignorePop) {
        S.ignorePop = false;
        return;
    }
    S.viewHist = false;
    if (S.viewOpen) {
        closeViewer(true);
        const tgt = ev.state || {};
        if (tgt.pid && tgt.pid === S.pid && S.openedSingle) {
            S.openedSingle = false;
            if (tgt.fromOv) {
                S.ignorePop = false;
                history.back();
                return;
            }
            showOverview({
                history: "replace",
                keepScroll: true
            });
            return;
        }
        if (tgt.pid && tgt.pid === S.pid) {
            renderFileGrid();
            window.scrollTo(0, S.gridScroll || 0);
            return;
        }
    }
    const st = ev.state || {};
    if (st.view && !S.viewOpen && !S.skipView) {
        S.skipView = setTimeout(() => {
            if (S.skipView) {
                S.skipView = 0;
                routeState(st);
            }
        }, 400);
        history.back();
        return;
    }
    if (S.skipView) {
        clearTimeout(S.skipView);
        S.skipView = 0;
    }
    routeState(st);
}

async function loadShoppingList() {
    const box = $("#optShop");
    if (!box || !S.pid) return;
    box.classList.remove("hidden");
    const body = $("#shopBody"), meta = $("#shopMeta"), cnt = $("#shopCount");
    const pid = S.pid;
    if (cnt) cnt.textContent = "";
    if (meta) meta.textContent = "";
    if (body) body.innerHTML = "";
    let d;
    try {
        d = await api("/api/projects/" + encodeURIComponent(pid) + "/shopping-list");
    } catch (e) {
        if (pid !== S.pid) return;
        if (cnt) cnt.textContent = "";
        if (meta) meta.textContent = "";
        if (body) body.innerHTML = '<div class="none">Could not load the shopping list.</div>';
        return;
    }
    if (pid !== S.pid || !body) return;
    const items = d.items || [];
    const open = items.filter(r => r.status === "to-buy");
    const closed = items.filter(r => r.status !== "to-buy");
    if (cnt) cnt.textContent = open.length ? open.length + " to buy" : "";
    if (meta) meta.textContent = [ d.status, d.prices_checked ? "Prices checked " + d.prices_checked : "" ].filter(Boolean).join(" · ");
    if (d.empty) {
        body.innerHTML = '<div class="none shop-empty">Nothing on the shopping list yet. Items the team is buying or working on for this project will appear here.</div>';
        return;
    }
    const money = v => {
        const n = Number(v);
        return v == null || v === "" || !Number.isFinite(n) ? v == null ? "" : String(v) : "$" + n.toLocaleString("en-US", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
    };
    const safeUrl = u => /^https?:\/\//i.test(u || "") ? u : "";
    const stTag = s => s === "bought" ? '<span class="tag st st-done">Bought</span>' : s === "dropped" ? '<span class="tag st st-archived">Dropped</span>' : '<span class="tag st st-in-progress">To buy</span>';
    const rowHtml = r => `<tr class="shop-row s-${esc(r.status)}"><td>${esc(r.item)}${r.model ? `<div class="opt-note">${esc(r.model)}</div>` : ""}${r.note ? `<div class="opt-note">${esc(r.note)}</div>` : ""}</td><td>${esc(r.qty)}</td><td>${safeUrl(r.url) ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.store || "Link")}</a>` : esc(r.store || "")}</td><td class="price">${esc(r.price_text || money(r.price))}</td><td>${esc(r.for || "")}</td><td>${stTag(r.status)}</td></tr>`;
    const tbl = rows => `<table class="shop shop-list"><thead><tr><th>Item</th><th>Qty</th><th>Store</th><th>Price</th><th>For</th><th>Status</th></tr></thead><tbody>${rows.map(rowHtml).join("")}</tbody></table>`;
    const parts = [];
    if (open.length) parts.push(tbl(open)); else if (items.length && !d.legacy) parts.push('<div class="none">Nothing left to buy.</div>');
    if (closed.length) parts.push(`<details class="shop-closed"><summary>Bought and dropped (${closed.length})</summary>${tbl(closed)}</details>`);
    if (d.legacy) {
        const rowsL = d.rows || [];
        const tableFor = rows => `<table class="shop shop-items"><thead><tr><th>Item</th><th>Model</th><th>Store</th><th>Price</th><th>For</th></tr></thead><tbody>${(rows || []).map(r => `<tr><td>${esc(r.item)}</td><td>${esc(r.model)}</td><td>${safeUrl(r.url) ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.store || "Link")}</a>` : esc(r.store || "")}</td><td class="price">${esc(r.price_text || money(r.price))}</td><td>${esc(r.machine || "")}</td></tr>`).join("")}</tbody></table>`;
        const isSp = (r, n) => String(r.machine || "").toUpperCase().includes(n);
        const block = (label, value, rows) => value ? `<details class="shop-total"><summary><span>${esc(label)}</span><b>${esc(value)}</b></summary>${tableFor(rows)}</details>` : "";
        const totals = [ block("PC 1 subtotal", money(d.subtotal_pc1), rowsL.filter(r => isSp(r, "PC1"))), block("PC 2 subtotal", money(d.subtotal_pc2), rowsL.filter(r => isSp(r, "PC2"))), block("Combined total", money(d.combined), rowsL) ];
        if (d.combined_with_pc2_2tb) totals.push(block("Combined with PC 2 upgrade", money(d.combined_with_pc2_2tb), rowsL));
        if (d.tax_note) totals.push(`<div class="stat"><span>Note</span><b>${esc(d.tax_note)}</b></div>`);
        parts.push(`<div class="shop-totals">${totals.join("")}</div>`);
    }
    body.innerHTML = parts.join("");
}

function bindMarkupTools() {
    S.markStack = [];
    S.markRedo = [];
    S.drawPaths = [];
    const setTool = name => {
        S.tool = name === "pin" ? "circle" : name === "shape" ? "square" : name;
        document.querySelectorAll("#markupTools .tool").forEach(b => b.classList.toggle("on", b.dataset.tool === name));
        const wrap = document.querySelector(".doc-wrap");
        if (wrap) wrap.classList.toggle("marking", [ "draw", "highlight", "text", "arrow", "shape" ].includes(name));
    };
    document.querySelectorAll("#markupTools .tool").forEach(b => b.onclick = () => setTool(b.dataset.tool));
    const color = $("#markColor");
    const legacy = $("#color");
    if (color) {
        color.oninput = () => {
            if (legacy) legacy.value = color.value;
        };
        if (legacy) legacy.value = color.value;
    }
    const save = async () => {
        if (S.img && $("#saveBtn")) {
            $("#saveBtn").click();
            return;
        }
        await saveDocMarkup();
    };
    const saveBtn = $("#markSave");
    if (saveBtn) saveBtn.onclick = save;
    const undo = $("#markUndo");
    const redo = $("#markRedo");
    const clear = $("#markClear");
    if (undo) undo.onclick = () => markupUndo();
    if (redo) redo.onclick = () => markupRedo();
    if (clear) clear.onclick = () => markupClear();
    bindDocOverlay();
}

function snapshotMarks() {
    S.markRedo = [];
    S.markStack.push({
        pins: JSON.parse(JSON.stringify(S.pins || [])),
        draws: JSON.parse(JSON.stringify(S.drawPaths || []))
    });
    if (S.markStack.length > 40) S.markStack.shift();
}

function markupUndo() {
    if (!S.markStack.length) return;
    S.markRedo.push({
        pins: JSON.parse(JSON.stringify(S.pins || [])),
        draws: JSON.parse(JSON.stringify(S.drawPaths || []))
    });
    const prev = S.markStack.pop();
    S.pins = prev.pins;
    S.drawPaths = prev.draws;
    if (typeof drawPins === "function") drawPins();
    drawDocOverlay();
}

function markupRedo() {
    if (!S.markRedo.length) return;
    snapshotMarks();
    const n = S.markRedo.pop();
    S.pins = n.pins;
    S.drawPaths = n.draws;
    if (typeof drawPins === "function") drawPins();
    drawDocOverlay();
}

function markupClear() {
    snapshotMarks();
    S.pins = [];
    S.drawPaths = [];
    if (typeof drawPins === "function") drawPins();
    drawDocOverlay();
    S.dirty = true;
}

function bindDocOverlay() {
    const c = $("#docOverlay");
    if (!c) return;
    const pos = ev => {
        const r = c.getBoundingClientRect();
        return {
            x: (ev.clientX - r.left) / r.width,
            y: (ev.clientY - r.top) / r.height
        };
    };
    let drawing = null;
    c.addEventListener("pointerdown", ev => {
        const tool = S.tool;
        if (![ "draw", "highlight", "text", "arrow", "square", "circle", "shape" ].includes(tool)) return;
        ev.preventDefault();
        snapshotMarks();
        const p = pos(ev);
        if (tool === "text") {
            const note = prompt("Text note");
            if (note) {
                S.drawPaths.push({
                    type: "text",
                    x: p.x,
                    y: p.y,
                    text: note,
                    color: ($("#markColor") || {}).value || "#ff2d55"
                });
                drawDocOverlay();
                S.dirty = true;
            }
            return;
        }
        drawing = {
            type: tool === "shape" ? "square" : tool,
            color: ($("#markColor") || {}).value || "#ff2d55",
            points: [ p ],
            x: p.x,
            y: p.y,
            x2: p.x,
            y2: p.y
        };
        S.drawPaths.push(drawing);
        c.setPointerCapture(ev.pointerId);
    });
    c.addEventListener("pointermove", ev => {
        if (!drawing) return;
        const p = pos(ev);
        if (drawing.type === "draw" || drawing.type === "highlight") {
            drawing.points.push(p);
        } else {
            drawing.x2 = p.x;
            drawing.y2 = p.y;
        }
        drawDocOverlay();
    });
    c.addEventListener("pointerup", () => {
        if (drawing) {
            S.dirty = true;
            drawing = null;
        }
    });
}

function drawDocOverlay() {
    const c = $("#docOverlay");
    if (!c) return;
    const wrap = c.parentElement;
    const w = Math.max(1, wrap.clientWidth), h = Math.max(1, wrap.scrollHeight || wrap.clientHeight);
    if (c.width !== w) c.width = w;
    if (c.height !== Math.max(h, wrap.clientHeight)) c.height = Math.max(h, wrap.clientHeight);
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, c.width, c.height);
    (S.drawPaths || []).forEach(d => {
        ctx.strokeStyle = d.color || "#ff2d55";
        ctx.fillStyle = d.color || "#ff2d55";
        ctx.lineWidth = d.type === "highlight" ? 14 : 2.5;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.globalAlpha = d.type === "highlight" ? .35 : 1;
        const X = x => x * c.width, Y = y => y * c.height;
        if ((d.type === "draw" || d.type === "highlight") && d.points && d.points.length) {
            ctx.beginPath();
            d.points.forEach((p, i) => i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y)));
            ctx.stroke();
        } else if (d.type === "arrow") {
            ctx.beginPath();
            ctx.moveTo(X(d.x), Y(d.y));
            ctx.lineTo(X(d.x2), Y(d.y2));
            ctx.stroke();
        } else if (d.type === "square" || d.type === "shape") {
            ctx.strokeRect(X(Math.min(d.x, d.x2)), Y(Math.min(d.y, d.y2)), Math.abs(X(d.x2) - X(d.x)), Math.abs(Y(d.y2) - Y(d.y)));
        } else if (d.type === "circle") {
            const rx = Math.abs(X(d.x2) - X(d.x)) / 2, ry = Math.abs(Y(d.y2) - Y(d.y)) / 2;
            ctx.beginPath();
            ctx.ellipse(X((d.x + d.x2) / 2), Y((d.y + d.y2) / 2), Math.max(rx, 1), Math.max(ry, 1), 0, 0, Math.PI * 2);
            ctx.stroke();
        } else if (d.type === "text") {
            ctx.globalAlpha = 1;
            ctx.font = '14px "Segoe UI",system-ui,sans-serif';
            ctx.fillText(d.text || "", X(d.x), Y(d.y));
        }
        ctx.globalAlpha = 1;
    });
}

async function saveDocMarkup() {
    const pane = $("#docPane");
    const c = $("#docOverlay");
    if (!pane || !S.pid) {
        toast("Nothing to save");
        return;
    }
    drawDocOverlay();
    try {
        const blob = await new Promise(res => c && c.toBlob ? c.toBlob(res, "image/png") : res(null));
        if (!blob) {
            toast("Could not make a marked copy");
            return;
        }
        const name = ((S.viewRel || "file").split("/").pop() || "file") + "-marked.png";
        const r = await fetch("/api/projects/" + encodeURIComponent(S.pid) + "/marked-copy", {
            method: "POST",
            body: blob,
            headers: {
                "x-filename": name
            }
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Save failed");
        S.dirty = false;
        toast("Saved marked copy " + d.name + ". The original is unchanged.");
    } catch (e) {
        toast(String(e.message || e));
    }
}
