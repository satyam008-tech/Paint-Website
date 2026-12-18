// Safe lookup: a missing element never stops the whole app from running
const $ = id => document.getElementById(id) || document.createElement("div");

const canvas = $("canvas");
const ctx = canvas.getContext("2d", { willReadFrequently: true });
const wrap = $("wrap");

const state = {
  tool: "brush",
  color: "#1f3a5f",
  size: 8,
  opacity: 1,
  fillShape: false,
  pattern: "star",
  rainbow: false,
  mirror: false,
};
const undoStack = [];
const redoStack = [];
const MAX_HISTORY = 30;

let drawing = false;
let start = null;
let points = [];
let snapshot = null;

/* ---------- Canvas setup ---------- */
function fitCanvas() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h || (canvas.width === w && canvas.height === h)) return;
  const old = document.createElement("canvas");
  old.width = canvas.width; old.height = canvas.height;
  if (canvas.width) old.getContext("2d").drawImage(canvas, 0, 0);
  canvas.width = w; canvas.height = h;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  if (old.width) ctx.drawImage(old, 0, 0);
  $("stSize").textContent = w + " × " + h + " px";
}
window.addEventListener("resize", fitCanvas);
fitCanvas();
if (window.ResizeObserver) new ResizeObserver(fitCanvas).observe(wrap);
window.addEventListener("load", fitCanvas);

/* ---------- Auto-save (restores your drawing after a refresh) ---------- */
let saveTimer, sprayTimer, lastPos, lastStamp, hue = 0;
function autosave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem("easel-drawing", canvas.toDataURL()); } catch (e) {}
  }, 400);
}
try {
  const saved = localStorage.getItem("easel-drawing");
  if (saved) {
    const im = new Image();
    im.onload = () => ctx.drawImage(im, 0, 0);
    im.src = saved;
  }
} catch (e) {}

/* ---------- History ---------- */
function saveState() {
  undoStack.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
  if (undoStack.length > MAX_HISTORY) undoStack.shift();
  redoStack.length = 0;
}
function undo() {
  if (!undoStack.length) return;
  redoStack.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
  ctx.putImageData(undoStack.pop(), 0, 0);
  autosave();
}
function redo() {
  if (!redoStack.length) return;
  undoStack.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
  ctx.putImageData(redoStack.pop(), 0, 0);
  autosave();
}

/* ---------- Drawing helpers ---------- */
function getPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

function applyStyle() {
  const erasing = state.tool === "eraser";
  ctx.globalAlpha = erasing ? 1 : state.opacity;
  ctx.strokeStyle = ctx.fillStyle = erasing ? "#ffffff" : state.color;
  ctx.lineWidth = state.size;
  ctx.lineCap = ctx.lineJoin = "round";
}

function drawFreehand() {
  ctx.putImageData(snapshot, 0, 0);
  drawPath(points);
  if (state.mirror) drawPath(points.map(p => ({ x: canvas.width - p.x, y: p.y })));
}

function drawPath(points) {
  applyStyle();
  if (state.rainbow && state.tool === "brush" && points.length > 1) {
    for (let i = 1; i < points.length; i++) {
      ctx.strokeStyle = `hsl(${(i * 5) % 360},90%,50%)`;
      ctx.beginPath();
      ctx.moveTo(points[i - 1].x, points[i - 1].y);
      ctx.lineTo(points[i].x, points[i].y);
      ctx.stroke();
    }
    return;
  }
  ctx.beginPath();
  if (points.length === 1) {
    ctx.arc(points[0].x, points[0].y, state.size / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i++) {
    const mx = (points[i].x + points[i + 1].x) / 2;
    const my = (points[i].y + points[i + 1].y) / 2;
    ctx.quadraticCurveTo(points[i].x, points[i].y, mx, my);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
}

function drawShape(end, shiftKey) {
  ctx.putImageData(snapshot, 0, 0);
  applyStyle();
  let dx = end.x - start.x, dy = end.y - start.y;
  if (shiftKey && state.tool !== "line") {
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * m; dy = Math.sign(dy || 1) * m;
  }
  ctx.beginPath();
  if (state.tool === "line") {
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
  } else if (state.tool === "rect") {
    ctx.rect(start.x, start.y, dx, dy);
  } else if (state.tool === "triangle") {
    ctx.moveTo(start.x + dx / 2, start.y);
    ctx.lineTo(start.x + dx, start.y + dy);
    ctx.lineTo(start.x, start.y + dy);
    ctx.closePath();
  } else {
    ctx.ellipse(start.x + dx / 2, start.y + dy / 2, Math.abs(dx / 2), Math.abs(dy / 2), 0, 0, Math.PI * 2);
  }
  if (state.fillShape && state.tool !== "line") ctx.fill();
  else ctx.stroke();
}

const colorNow = () => (state.rainbow ? `hsl(${hue % 360},90%,50%)` : state.color);

const PATTERNS = {
  star(r) {
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5, d = i % 2 ? r * 0.45 : r;
      ctx[i ? "lineTo" : "moveTo"](Math.cos(a) * d, Math.sin(a) * d);
    }
    ctx.closePath();
  },
  heart(r) {
    ctx.moveTo(0, r);
    ctx.bezierCurveTo(-r * 1.6, -r * 0.1, -r * 0.7, -r * 1.1, 0, -r * 0.35);
    ctx.bezierCurveTo(r * 0.7, -r * 1.1, r * 1.6, -r * 0.1, 0, r);
  },
  dot(r) { ctx.arc(0, 0, r, 0, Math.PI * 2); },
  square(r) { ctx.rect(-r * 0.85, -r * 0.85, r * 1.7, r * 1.7); },
  diamond(r) {
    ctx.moveTo(0, -r); ctx.lineTo(r * 0.75, 0); ctx.lineTo(0, r); ctx.lineTo(-r * 0.75, 0);
    ctx.closePath();
  },
  triangle(r) {
    ctx.moveTo(0, -r); ctx.lineTo(r, r * 0.8); ctx.lineTo(-r, r * 0.8);
    ctx.closePath();
  },
  flower(r) {
    for (let i = 0; i < 6; i++) {
      const x = Math.cos((i * Math.PI) / 3) * r * 0.55, y = Math.sin((i * Math.PI) / 3) * r * 0.55;
      ctx.moveTo(x + r * 0.45, y);
      ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
    }
    ctx.moveTo(r * 0.3, 0);
    ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2);
  },
  sparkle(r) {
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(0, 0, r, 0);
    ctx.quadraticCurveTo(0, 0, 0, r);
    ctx.quadraticCurveTo(0, 0, -r, 0);
    ctx.quadraticCurveTo(0, 0, 0, -r);
    ctx.closePath();
  },
};

function stamp(p) {
  ctx.save();
  ctx.globalAlpha = state.opacity;
  ctx.fillStyle = colorNow();
  hue += 8;
  for (const x of state.mirror ? [p.x, canvas.width - p.x] : [p.x]) {
    ctx.setTransform(1, 0, 0, 1, x, p.y);
    ctx.beginPath();
    PATTERNS[state.pattern](Math.max(state.size * 0.9, 5));
    ctx.fill();
  }
  ctx.restore();
}

function stampAlong(p) {
  const gap = Math.max(state.size * 1.8, 12);
  let dx = p.x - lastStamp.x, dy = p.y - lastStamp.y, dist = Math.hypot(dx, dy);
  while (dist >= gap) {
    const t = gap / dist;
    lastStamp = { x: lastStamp.x + dx * t, y: lastStamp.y + dy * t };
    stamp(lastStamp);
    dx = p.x - lastStamp.x; dy = p.y - lastStamp.y; dist = Math.hypot(dx, dy);
  }
}

function sprayAt(p) {
  ctx.globalAlpha = state.opacity * 0.6;
  ctx.fillStyle = colorNow();
  hue += 3;
  const radius = state.size * 1.5;
  for (let i = 0; i < state.size * 1.5; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * radius;
    ctx.fillRect(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, 1.5, 1.5);
  }
  ctx.globalAlpha = 1;
}

function pickColor(p) {
  const [r, g, b] = ctx.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data;
  setColor("#" + [r, g, b].map(v => v.toString(16).padStart(2, "0")).join(""));
  setTool("brush");
}

function placeText(p) {
  const old = $("textBox");
  if (old) old.remove();
  const input = document.createElement("input");
  const fs = state.size * 2 + 12, family = $("font").value;
  input.id = "textBox";
  input.placeholder = "Type, then press Enter";
  input.style.cssText = `position:absolute;left:${p.x}px;top:${p.y - fs / 2}px;font:${fs}px ${family};color:${state.color};background:transparent;border:1px dashed #2f5bea;outline:none;min-width:170px;z-index:5;padding:0 4px`;
  wrap.appendChild(input);
  setTimeout(() => input.focus(), 0);
  const commit = ok => {
    if (!input.isConnected) return;
    const text = input.value.trim();
    input.remove();
    if (!ok || !text) return;
    saveState();
    ctx.globalAlpha = state.opacity;
    ctx.fillStyle = state.color;
    ctx.font = `${fs}px ${family}`;
    ctx.textBaseline = "middle";
    ctx.fillText(text, p.x + 5, p.y);
    ctx.globalAlpha = 1;
    autosave();
  };
  input.addEventListener("keydown", ev => {
    if (ev.key === "Enter") commit(true);
    else if (ev.key === "Escape") commit(false);
    ev.stopPropagation();
  });
  input.addEventListener("blur", () => commit(true));
}

function floodFill(sx, sy, hex) {
  const w = canvas.width, h = canvas.height;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  sx = Math.floor(sx); sy = Math.floor(sy);
  const idx = (x, y) => (y * w + x) * 4;
  const i0 = idx(sx, sy);
  const target = [d[i0], d[i0 + 1], d[i0 + 2], d[i0 + 3]];
  const n = parseInt(hex.slice(1), 16);
  const fill = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  if (target[0] === fill[0] && target[1] === fill[1] && target[2] === fill[2]) return;
  const tol = 40;
  const match = i =>
    Math.abs(d[i] - target[0]) <= tol && Math.abs(d[i + 1] - target[1]) <= tol &&
    Math.abs(d[i + 2] - target[2]) <= tol && Math.abs(d[i + 3] - target[3]) <= tol;
  const stack = [[sx, sy]];
  const seen = new Uint8Array(w * h);
  while (stack.length) {
    const [x, y] = stack.pop();
    if (x < 0 || y < 0 || x >= w || y >= h || seen[y * w + x]) continue;
    const i = idx(x, y);
    if (!match(i)) continue;
    seen[y * w + x] = 1;
    d[i] = fill[0]; d[i + 1] = fill[1]; d[i + 2] = fill[2]; d[i + 3] = 255;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  ctx.putImageData(img, 0, 0);
}

/* ---------- Pointer events ---------- */
canvas.addEventListener("pointerdown", e => {
  if (e.button !== 0 && e.pointerType === "mouse") return;
  canvas.setPointerCapture(e.pointerId);
  start = getPos(e);
  if (state.tool === "picker") { pickColor(start); return; }
  if (state.tool === "text") { placeText(start); return; }
  saveState();
  if (state.tool === "fill") {
    floodFill(start.x, start.y, state.color);
    autosave();
    return;
  }
  drawing = true;
  snapshot = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (state.tool === "spray") {
    lastPos = start;
    sprayAt(start);
    sprayTimer = setInterval(() => sprayAt(lastPos), 30);
    return;
  }
  if (state.tool === "pattern") {
    lastStamp = start;
    stamp(start);
    return;
  }
  if (state.tool === "brush" || state.tool === "eraser") {
    points = [start];
    drawFreehand();
  }
});

canvas.addEventListener("pointermove", e => {
  if (!drawing) return;
  const pos = getPos(e);
  if (state.tool === "spray") { lastPos = pos; return; }
  if (state.tool === "pattern") { stampAlong(pos); return; }
  if (state.tool === "brush" || state.tool === "eraser") {
    points.push(pos);
    drawFreehand();
  } else {
    drawShape(pos, e.shiftKey);
  }
});

function endStroke() {
  if (!drawing) return;
  drawing = false;
  clearInterval(sprayTimer);
  ctx.globalAlpha = 1;
  autosave();
}
canvas.addEventListener("pointerup", endStroke);
canvas.addEventListener("pointercancel", endStroke);

const ring = $("ring");
const NAMES = { brush: "Brush", eraser: "Eraser", fill: "Fill bucket", line: "Line", rect: "Rectangle",
  circle: "Ellipse", triangle: "Triangle", spray: "Spray", picker: "Colour picker", pattern: "Pattern brush", text: "Text" };
canvas.addEventListener("pointermove", e => {
  const p = getPos(e);
  $("stPos").textContent = Math.round(p.x) + ", " + Math.round(p.y);
  const d = { brush: state.size, eraser: state.size, spray: state.size * 3, pattern: Math.max(state.size * 1.8, 10) }[state.tool];
  if (!d) { ring.style.display = "none"; return; }
  ring.style.cssText = `display:block;left:${p.x}px;top:${p.y}px;width:${d}px;height:${d}px`;
});
canvas.addEventListener("pointerleave", () => (ring.style.display = "none"));

/* ---------- Toolbar ---------- */
const toolButtons = document.querySelectorAll("#tools button");
function setTool(tool) {
  state.tool = tool;
  $("stTool").textContent = NAMES[tool];
  toolButtons.forEach(b => b.classList.toggle("active", b.dataset.tool === tool));
  canvas.style.cursor = tool === "fill" || tool === "picker" ? "cell" : tool === "text" ? "text" : "crosshair";
}
toolButtons.forEach(b => b.addEventListener("click", () => setTool(b.dataset.tool)));

const colorInput = $("color");
const hexLabel = $("hex");
const swatchWrap = $("swatches");
const palette = ["#000000", "#ffffff", "#e03131", "#f08c00", "#f2c500", "#2f9e44",
                 "#0ca678", "#1c7ed6", "#1f3a5f", "#7048e8", "#d6336c", "#8d6e53",
                 "#495057", "#adb5bd", "#ffc9c9", "#ffd8a8", "#fff3bf", "#b2f2bb",
                 "#99e9f2", "#a5d8ff", "#d0bfff", "#fcc2d7", "#c2255c", "#087f5b"];

function setColor(c) {
  state.color = c;
  colorInput.value = c;
  hexLabel.textContent = c;
  swatchWrap.querySelectorAll("button").forEach(b => b.classList.toggle("active", b.dataset.c === c));
  if (state.tool === "eraser") setTool("brush");
}
palette.forEach(c => {
  const b = document.createElement("button");
  b.style.background = c; b.dataset.c = c; b.title = c;
  b.addEventListener("click", () => setColor(c));
  swatchWrap.appendChild(b);
});
colorInput.addEventListener("input", e => setColor(e.target.value));
setColor(state.color);

const sizeInput = $("size");
const opacityInput = $("opacity");
sizeInput.addEventListener("input", () => {
  state.size = +sizeInput.value;
  $("sizeOut").textContent = state.size;
});
opacityInput.addEventListener("input", () => {
  state.opacity = opacityInput.value / 100;
  $("opacityOut").textContent = opacityInput.value;
});
const patternButtons = document.querySelectorAll("#patterns button");
patternButtons.forEach(b => b.addEventListener("click", () => {
  state.pattern = b.dataset.pattern;
  patternButtons.forEach(x => x.classList.toggle("active", x === b));
  setTool("pattern");
}));
$("rainbow").addEventListener("change", e => (state.rainbow = e.target.checked));
$("mirror").addEventListener("change", e => {
  state.mirror = e.target.checked;
  $("axis").style.display = state.mirror ? "block" : "none";
});
$("grid").addEventListener("change", e => {
  $("gridOverlay").style.display = e.target.checked ? "block" : "none";
});
const themeBtn = $("theme");
function setTheme(dark) {
  document.body.classList.toggle("dark", dark);
  themeBtn.textContent = dark ? "Light mode" : "Dark mode";
  try { localStorage.setItem("easel-theme", dark ? "dark" : "light"); } catch (e) {}
}
let savedTheme = null;
try { savedTheme = localStorage.getItem("easel-theme"); } catch (e) {}
setTheme(savedTheme ? savedTheme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches);
themeBtn.addEventListener("click", () => setTheme(!document.body.classList.contains("dark")));
$("fillShape").addEventListener("change", e => (state.fillShape = e.target.checked));

$("undo").addEventListener("click", undo);
$("redo").addEventListener("click", redo);
$("clear").addEventListener("click", () => {
  saveState();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  autosave();
});

const importInput = $("importFile");
$("import").addEventListener("click", () => importInput.click());
importInput.addEventListener("change", () => {
  const file = importInput.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      saveState();
      const s = Math.min(canvas.width / img.width, canvas.height / img.height, 1);
      const w = img.width * s, h = img.height * s;
      ctx.globalAlpha = 1;
      ctx.drawImage(img, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
      autosave();
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
  importInput.value = "";
});
$("save").addEventListener("click", () => {
  const a = document.createElement("a");
  a.download = "my-drawing.png";
  a.href = canvas.toDataURL("image/png");
  a.click();
});

/* ---------- Keyboard shortcuts ---------- */
const keys = { b: "brush", e: "eraser", f: "fill", l: "line", r: "rect", o: "circle", t: "triangle", s: "spray", i: "picker", p: "pattern", x: "text" };
window.addEventListener("keydown", e => {
  if (e.target.tagName === "INPUT" && e.target.type !== "range") return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); redo(); }
  else if (!e.ctrlKey && !e.metaKey && keys[k]) setTool(keys[k]);
  else if (k === "[" || k === "]") {
    sizeInput.value = Math.min(80, Math.max(1, +sizeInput.value + (k === "]" ? 2 : -2)));
    sizeInput.dispatchEvent(new Event("input"));
  }
});