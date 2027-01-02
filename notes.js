// The notes of the test version: the game stands still, a tap on its picture sets a pin, and every pin says what is wrong, good or an idea.
// A note is first kept on this phone. Where the page has a shared notebook (the private test page), it moves there, and Claude reads and answers it there.
(() => {
const KEY = "goblin-arena-notes";
const KINDS = { wrong: ["Wrong", "#d6402b"], good: ["Good", "#5b8f2c"], idea: ["Idea", "#c07f0e"] };
const QUICK = ["Looks wrong", "Broken", "Too strong", "Too weak", "Too slow", "Sound", "Hard to read", "Love it"];
const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
const button = (text, act, cls = "") => make("button", { type: "button", textContent: text, className: cls, onclick: act });
document.head.append(make("style", { textContent: `
#note{position:fixed;inset:0 0 auto 0;height:100dvh;z-index:9;display:none;flex-direction:column;gap:8px;background:#20302af2;padding:max(8px,var(--t)) max(12px,var(--r)) 8px max(12px,var(--l));font-weight:600;font-size:16px}
#note .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
#note .main{flex:1;min-height:0;display:flex;gap:10px}
#note .side,#note .list{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px;overflow:auto;touch-action:pan-y;overscroll-behavior:contain}
#note .side>*,#note .list>*{flex:none}
#note .board{position:relative;align-self:flex-start;max-width:58%;touch-action:none}
#note .board img{display:block;max-width:100%;max-height:calc(100dvh - 84px);border:3px solid #2a1a12;border-radius:10px}
#note .pin{width:34px;height:34px;min-height:0;padding:0;border-radius:50%;border:3px solid #fff8e7;flex:none;box-shadow:0 2px 0 #2a1a12}
#note .board .pin{position:absolute;transform:translate(-50%,-50%)}
#note textarea{width:100%;height:46px;font:600 16px/1.35 system-ui,sans-serif;border:3px solid #2a1a12;border-radius:10px;padding:7px 9px;background:#fff8e7;color:#2a1a12;resize:none;-webkit-user-select:text;user-select:text;touch-action:auto}
#note .one{display:flex;gap:8px;align-items:center}#note .one textarea{flex:1;min-width:0}
#note button{font:700 16px system-ui,sans-serif;color:#fff8e7;background:#635a58;border:3px solid #2a1a12;border-radius:10px;padding:7px 12px;min-height:44px}
#note button.go{background:#5b8f2c}#note button.on{outline:3px solid #ffd23c}#note .quick button{font-size:14px;min-height:36px;padding:4px 9px}
#note .item{display:flex;gap:10px;align-items:flex-start;background:#0004;border-radius:10px;padding:8px}
#note .item img{width:min(34%,260px);border-radius:6px}#note .item>div{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}
#note p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}#note .answer{background:#ffd23c;color:#2a1a12;border-radius:8px;padding:6px 9px}
#note b.tag{border-radius:6px;padding:1px 7px;margin-right:6px}#note h2{margin:4px 0 0;font-size:18px;color:#ffd23c}
#said{position:fixed;left:50%;top:70px;transform:translateX(-50%);z-index:10;background:#fff3d6;color:#2a1a12;border:4px solid #2a1a12;border-radius:12px;padding:8px 16px;pointer-events:none;max-width:80vw;text-align:center}
@media(orientation:portrait){#note .main{flex-direction:column}#note .board{max-width:100%}#note .board img{max-height:38dvh}}
` }));
const sheet = make("div", { id: "note" });
document.body.append(sheet);
// The keyboard of a phone covers half the screen: the sheet ends above it.
const fit = () => { if (visualViewport) { sheet.style.height = visualViewport.height + "px"; sheet.style.top = visualViewport.offsetTop + "px"; } if (sheet.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: "center" }); };
visualViewport?.addEventListener("resize", fit);
const open = (...kids) => { sheet.replaceChildren(...kids); sheet.style.display = "flex"; fit(); };
const close = () => { sheet.style.display = "none"; showing = false; document.activeElement?.blur(); window.game.SendMessage("Game", "NoteDone"); };
const tell = text => { document.getElementById("said")?.remove(); const e = make("div", { id: "said", textContent: text }); document.body.append(e); setTimeout(() => e.remove(), 2600); };

// ------------------------------------------------------------------ where the notes are kept
const local = () => {
  let list; try { list = JSON.parse(localStorage.getItem(KEY)) || []; } catch { list = []; }
  // Notes of the first version of this sheet had no pins.
  return list.map((n, i) => n.pins ? n : { id: "old" + i, n: i + 1, at: i, when: n.when, info: n.info, pins: [], text: [(n.kinds || []).join(", "), n.text].filter(Boolean).join(": "), picture: n.picture, status: "open" });
};
const keep = list => { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; } };
let remote = [], book = null, trouble = "", showing = false, sending = false;
const bytes = url => { const s = atob(url.split(",")[1]), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return new Blob([a], { type: "image/jpeg" }); };
const everything = () => [...remote, ...local().map(n => ({ ...n, waits: true }))].sort((a, b) => b.at - a.at);

(async () => {
  const db = await window.claude?.use("db");
  if (!db) return;
  book = { db, assets: await window.claude.use("assets") };
  db.collection("notes").onSnapshot(s => { remote = s.docs.map(d => ({ ...d.data(), id: d.id })); if (showing) showList(); }, e => { trouble = e.message; });
  send();
  addEventListener("online", send);
})().catch(e => { trouble = e.message; });

/** Moves the notes of this phone into the shared notebook, one after the other. What does not arrive stays here. */
async function send() {
  if (!book || sending) return;
  sending = true;
  try {
    for (let n; (n = local()[0]);) {
      const picture = n.picture && book.assets ? (await book.assets.upload(bytes(n.picture))).id : "";
      await book.db.doc("notes/" + n.id).set({ n: n.n, at: n.at, when: n.when, info: n.info, pins: n.pins, text: n.text, status: n.status, answer: "", picture });
      keep(local().filter(x => x.id !== n.id));
    }
    trouble = "";
  } catch (e) { trouble = e.message || String(e); }
  sending = false;
  if (showing) showList();
}

// ------------------------------------------------------------------ a new note
window.openNote = (info, picture) => {
  let kind = "wrong", active = null;
  const pins = [], img = make("img", { alt: "The game at this moment", draggable: false }), board = make("div", { className: "board" }, img);
  const rows = make("div", { className: "side", style: "overflow:visible;flex:none" }), hint = make("p", { textContent: "Tap the picture where you want to say something." });
  const field = (label, hintText) => {
    const t = make("textarea", { placeholder: hintText });
    t.setAttribute("aria-label", label);
    return t;
  };
  const rest = field("Anything else", "Anything else about this moment?");
  const paint = () => {
    hint.style.display = pins.length ? "none" : "";
    quick.style.display = active ? "" : "none";
    pins.forEach((p, i) => { for (const b of [p.dot, p.badge]) { b.textContent = b === p.dot ? i + 1 : `${i + 1} ${KINDS[p.kind][0]}`; b.style.background = KINDS[p.kind][1]; b.classList.toggle("on", p === active); } });
    for (const [k, b] of Object.entries(choose)) { b.classList.toggle("on", k === kind); b.setAttribute("aria-pressed", k === kind); }
  };
  const pick = p => { active = p; paint(); p.row.scrollIntoView({ block: "nearest" }); };
  const choose = Object.fromEntries(Object.entries(KINDS).map(([k, [name, color]]) => [k, make("button", { type: "button", textContent: name, style: "background:" + color, onclick: () => { kind = k; paint(); } })]));
  const quick = make("div", { className: "row quick" }, ...QUICK.map(q => button(q, () => { const t = active.text; t.value += (t.value ? ", " : "") + q; })));
  board.addEventListener("touchstart", e => { if (e.target === img) e.preventDefault(); }, { passive: false });
  board.addEventListener("pointerdown", e => {
    if (e.target !== img) return;
    const b = img.getBoundingClientRect(), p = { kind, x: (e.clientX - b.left) / b.width, y: (e.clientY - b.top) / b.height };
    p.text = field("What is it?", "What is it?");
    p.text.onfocus = () => pick(p);
    p.dot = button("", () => pick(p), "pin"); p.dot.style.left = p.x * 100 + "%"; p.dot.style.top = p.y * 100 + "%";
    p.badge = button("", () => { const all = Object.keys(KINDS); p.kind = all[(all.indexOf(p.kind) + 1) % all.length]; pick(p); });      // a tap changes what it is
    p.row = make("div", { className: "one" }, p.badge, p.text, button("×", () => { pins.splice(pins.indexOf(p), 1); p.dot.remove(); p.row.remove(); active = pins.at(-1) || null; paint(); }));
    p.row.lastChild.setAttribute("aria-label", "Remove this pin");
    pins.push(p); board.append(p.dot); rows.append(p.row);
    pick(p);
  });
  const save = () => {
    const text = rest.value.trim();
    if (!pins.length && !text) { hint.style.color = "#ffd23c"; return; }
    // The pins are drawn into the picture, so picture and words stay together wherever the note goes.
    const c = make("canvas", { width: 1100, height: Math.round(1100 * img.naturalHeight / img.naturalWidth) }), pen = c.getContext("2d");
    pen.drawImage(img, 0, 0, c.width, c.height);
    pen.textAlign = "center"; pen.textBaseline = "middle"; pen.font = "700 24px system-ui,sans-serif"; pen.lineWidth = 4;
    pins.forEach((p, i) => { pen.beginPath(); pen.arc(p.x * c.width, p.y * c.height, 20, 0, 7); pen.fillStyle = KINDS[p.kind][1]; pen.fill(); pen.strokeStyle = "#fff"; pen.stroke(); pen.fillStyle = "#fff"; pen.fillText(i + 1, p.x * c.width, p.y * c.height + 1); });
    const at = Date.now(), n = 1 + Math.max(0, ...everything().map(x => x.n || 0));
    const note = { id: "n" + at, n, at, when: new Date(at).toLocaleString(), info, text, status: "open", picture: c.toDataURL("image/jpeg", .75), pins: pins.map(p => ({ kind: p.kind, x: +p.x.toFixed(3), y: +p.y.toFixed(3), text: p.text.value.trim() })) };
    const list = [...local(), note];
    let said = `Note ${n} saved.`;
    if (!keep(list)) {
      note.picture = "";                                 // no room for more pictures: the words still fit
      if (!keep(list)) { hint.style.display = ""; hint.textContent = "This phone has no room for more notes. Delete some first."; return; }
      said = `Note ${n} saved without its picture: this phone is full.`;
    }
    close(); tell(said); send();
  };
  img.src = "data:image/jpeg;base64," + picture;
  open(make("div", { className: "main" }, board, make("div", { className: "side" }, make("div", { className: "row" }, make("span", { textContent: "New pin:" }), ...Object.values(choose)), hint, rows, quick, rest)),
    make("div", { className: "row" }, button("Save note", save, "go"), button(`All notes (${everything().length})`, showList), button("Cancel", close)));
  paint();
};

// ------------------------------------------------------------------ the list
const lines = n => [...n.pins.map((p, i) => `${i + 1} ${KINDS[p.kind][0]}: ${p.text || "(no words)"}`), n.text].filter(Boolean).join("\n");
const words = list => "Raid and Arena notes\n\n" + list.map(n => `Note ${n.n}\n${lines(n)}\n${n.when}\n${n.info}`).join("\n\n");
function showList() {
  showing = true;
  const list = everything(), mine = list.filter(n => n.waits), say = make("span", { textContent: trouble && mine.length ? "Not sent yet: " + trouble : "" });
  const change = async (n, status) => { try { if (n.waits) { keep(local().map(x => x.id === n.id ? { ...x, status } : x)); showList(); } else await book.db.doc("notes/" + n.id).update({ status }); } catch (e) { say.textContent = e.message; } };
  const remove = async n => { try { if (n.waits) { keep(local().filter(x => x.id !== n.id)); showList(); } else { await book.db.doc("notes/" + n.id).delete(); if (n.picture) await book.assets?.delete(n.picture); } } catch (e) { say.textContent = e.message; } };
  const item = n => {
    const text = make("div", {}, make("p", { textContent: `Note ${n.n}` + (n.waits && book ? ", waiting to be sent" : "") }));
    n.pins.forEach((p, i) => { const tag = make("b", { className: "tag", textContent: `${i + 1} ${KINDS[p.kind]?.[0]}` }); tag.style.background = KINDS[p.kind]?.[1]; text.append(make("p", {}, tag, p.text)); });
    if (n.text) text.append(make("p", { textContent: n.text }));
    if (n.answer) text.append(make("p", { className: "answer", textContent: "Claude: " + n.answer }));
    const del = button("Delete", () => { if (del.textContent === "Delete") del.textContent = "Sure?"; else remove(n); });
    text.append(make("div", { className: "row" }, n.status === "done" ? button("Not done yet", () => change(n, "open")) : button("Done", () => change(n, "done"), "go"), del));
    return make("div", { className: "item" }, n.picture && make("img", { src: n.waits ? n.picture : "/_blob/" + encodeURIComponent(n.picture), alt: "Picture of note " + n.n, loading: "lazy" }), text);
  };
  const part = (title, some) => some.length ? [make("h2", { textContent: `${title} (${some.length})` }), ...some.map(item)] : [];
  const copy = async () => { try { await navigator.clipboard.writeText(words(mine)); say.textContent = "Copied. Paste it in the chat."; } catch { say.textContent = "Copying is not allowed here."; } };
  const share = () => {
    const all = { title: "Raid and Arena notes", text: words(mine), files: mine.filter(n => n.picture).map(n => new File([bytes(n.picture)], `note-${n.n}.jpg`, { type: "image/jpeg" })) };
    if (!navigator.share) return copy();
    navigator.share(navigator.canShare?.(all) ? all : { title: all.title, text: all.text }).catch(e => { if (e.name !== "AbortError") say.textContent = "Sending did not work. Try Copy the words."; });
  };
  const old = sheet.querySelector(".list")?.scrollTop || 0;
  open(make("div", { className: "list" }, ...(list.length ? [...part("To do", list.filter(n => n.status !== "done")), ...part("Done", list.filter(n => n.status === "done"))] : [make("p", { textContent: "No notes yet." })])),
    make("div", { className: "row" }, button("Back to the game", close, "go"), ...(mine.length ? [book ? button("Send again", send) : button("Send all", share), button("Copy the words", copy)] : []), say));
  sheet.querySelector(".list").scrollTop = old;
}
})();
