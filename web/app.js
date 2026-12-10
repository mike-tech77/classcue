// The page is served by the Java server, so addresses are relative (no "http://localhost:8080" needed)
const API = "";
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
// Programme codes (they match the course codes in the database) and their full names
const PROGRAMMES = { CE: "Computer Science and Engineering", DS: "Data Science" };

// The school's departments and the programmes inside each one.
// To show another department on the welcome page, add a line here.
const SCHOOL = [
  { name: "Computer and Data Analytics", programmes: ["CE", "DS"] }
];

// The department a programme belongs to
function departmentOf(code) {
  const found = SCHOOL.find(d => d.programmes.includes(code));
  return found ? found.name : "";
}

// Read one saved setting from this browser (with a fallback if nothing is saved)
function savedSetting(key, fallback) {
  try { return localStorage.getItem(key) || fallback; } catch (e) { return fallback; }
}

// One jewel colour per course, so the week is easy to scan
// purples, greens and a graphite, so the courses are easy to tell apart
const COLOURS = ["#6d3fa8", "#178a5e", "#9552d0", "#4d4565", "#2a7f62", "#b072d6", "#3b3350", "#8a5cb8"];
const colourOf = {};

let student = null;       // { username, programme, level } once the student has continued
let pool = [];            // every course of the student's department (all levels)
let shown = [];           // the courses currently listed as tiles
let lastData = null;      // the student's classes from the server
let lastBlocks = [];      // the study blocks from the server
let lastReg = "";         // the registration the timetable was built from
let savedFocus = [];      // hardest courses remembered from last time
let group = "A";           // the whole-timetable group choice: A, B or AB (both)
let planNote = "";        // e.g. "Only 5 of 8 study hours fit"

// Make text safe to place inside HTML
function esc(text) {
  return String(text == null ? "" : text)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Send form data to the server and read the JSON answer
async function post(path, fields) {
  const response = await fetch(API + path, { method: "POST", body: new URLSearchParams(fields) });
  const data = await response.json();
  if (data.error === "Please sign in again.") backToWelcome("Your session ended. Please sign in again.");
  if (data.error) throw new Error(data.error);
  return data;
}

async function get(path) {
  const response = await fetch(API + path);
  const data = await response.json();
  if (data.error) throw new Error(data.error);
  return data;
}

/* ================= welcome page ================= */

// Fill the Department list, then the Programme list for the chosen department
function fillDepartments() {
  document.getElementById("department").innerHTML =
    SCHOOL.map((d, i) => `<option value="${i}">${esc(d.name)}</option>`).join("");
  fillProgrammes();
}
function fillProgrammes() {
  const list = SCHOOL[Number(document.getElementById("department").value)].programmes;
  document.getElementById("programme").innerHTML =
    list.map(code => `<option value="${code}">${esc(PROGRAMMES[code])}</option>`).join("");
  document.body.dataset.dept = list[0];            // switches the colours and artwork
}
document.getElementById("department").addEventListener("change", fillProgrammes);
document.getElementById("programme").addEventListener("change", function () {
  document.body.dataset.dept = this.value;
});
fillDepartments();

// the Programme box in Settings lists every programme, grouped by department
document.getElementById("setProgramme").innerHTML = SCHOOL.map(d =>
  `<optgroup label="${esc(d.name)}">` +
  d.programmes.map(code => `<option value="${code}">${esc(PROGRAMMES[code])}</option>`).join("") +
  "</optgroup>").join("");

// The welcome card has two modes: "signin" (username and password) and "signup" (adds department, programme, level)
let mode = "signin";

function setMode(next) {
  mode = next;
  for (const button of document.querySelectorAll("#modeSeg button")) {
    button.setAttribute("aria-pressed", button.dataset.mode === next ? "true" : "false");
  }
  const signup = next === "signup";
  document.getElementById("createOnly").hidden = !signup;
  document.getElementById("formTitle").textContent = signup ? "Create account" : "Sign in";
  document.getElementById("continue").textContent = signup ? "Create account" : "Sign in";
  document.getElementById("formHint").textContent = signup
    ? "Choose a username and a password of at least 8 characters."
    : "Welcome back. Enter your username and password.";
  document.getElementById("password").autocomplete = signup ? "new-password" : "current-password";
  document.getElementById("profileMessage").textContent = "";
}

async function onContinue(event) {
  event.preventDefault();
  const message = document.getElementById("profileMessage");
  message.textContent = "";

  const username = document.getElementById("username").value.trim();
  const password = document.getElementById("password").value;

  let data;
  try {
    if (mode === "signup") {
      const programme = document.getElementById("programme").value;
      const level = document.getElementById("level").value;
      data = await post("/api/signup", { username, password, programme, level });
    } else {
      data = await post("/api/login", { username, password });
    }
  } catch (error) {
    message.textContent = error.message === "Failed to fetch"
      ? "Cannot reach the ClassCue server. Is Server.java running?"
      : error.message;
    return;
  }
  try { localStorage.setItem("classcueUser", username); } catch (e) { /* storage may be blocked */ }
  document.getElementById("password").value = "";
  await startApp(data);
}

/* ================= app ================= */

async function startApp(data, quiet = false) {
  student = data.student;
  document.body.dataset.dept = student.programme;
  document.getElementById("welcome").hidden = true;
  document.getElementById("app").hidden = false;
  window.scrollTo(0, 0);

  document.getElementById("greeting").textContent =
    data.isNew ? "Welcome to ClassCue." : "Welcome back.";
  document.getElementById("profName").textContent = student.username;
  document.getElementById("profUser").textContent = student.username;
  document.getElementById("profDept").textContent = departmentOf(student.programme);
  document.getElementById("profProg").textContent = PROGRAMMES[student.programme];
  document.getElementById("profLevel").textContent = "Level " + student.level;
  document.getElementById("setProgramme").value = student.programme;
  document.getElementById("setLevel").value = String(student.level);
  document.getElementById("avatar").textContent = student.username.charAt(0).toUpperCase();
  document.getElementById("sideAvatar").textContent = student.username.charAt(0).toUpperCase();
  document.getElementById("sideName").textContent = student.username;
  onStudentStart();

  // reset anything left from a previous student
  lastData = null;
  lastBlocks = [];
  planNote = "";
  document.getElementById("result").hidden = true;
  document.getElementById("prefs").hidden = true;
  document.getElementById("emptyTimetable").hidden = false;
  document.getElementById("emptyStudy").hidden = false;
  showView("courses");

  const box = document.getElementById("courses");
  box.innerHTML = '<div class="skeleton sk-tile"></div>'.repeat(6);     // grey placeholders while loading
  try {
    pool = await get("/api/courses?programme=" + encodeURIComponent(student.programme));
  } catch (error) {
    box.textContent = "Could not load courses: " + error.message;
    return;
  }
  pool.forEach((c, i) => { colourOf[c.code] = COLOURS[i % COLOURS.length]; });

  const savedMap = parseRegistration(data.registration);     // null if nothing saved yet
  shown = pool.filter(c => c.level === student.level || (savedMap && c.code in savedMap));
  renderCourses(savedMap);
  if (!quiet && !data.isNew) {
    toast("Welcome back, " + student.username, "ok",
      savedMap ? "Your saved courses are loaded." : "You have not saved any courses yet.");
  }

  applyPreferences(data.preferences);

  // a returning student sees their timetable (and study plan) straight away
  if (savedMap && shown.length > 0) {
    await buildTimetable(false, false);
    if (data.preferences && lastData) await buildPlan(false, false);
    if (lastData) showView("home");
  }
}

// "CE 251:,CE 271:A" -> { "CE 251": "", "CE 271": "A" }
function parseRegistration(text) {
  if (!text) return null;
  const map = {};
  for (const part of text.split(",")) {
    const [code, group] = part.split(":");
    map[code] = group || "";
  }
  return map;
}

function renderCourses(savedMap) {
  // returning student: take the group from what was saved
  group = savedSetting("classcueGroup", "A");        // the default chosen in Settings
  if (savedMap) {
    const saved = Object.values(savedMap).filter(g => g !== "");
    if (saved.includes("AB")) group = "AB";
    else if (saved.length > 0) group = saved[0];
  }
  setGroup(group);
  const box = document.getElementById("courses");
  box.innerHTML = "";
  if (shown.length === 0) {
    box.textContent = "No courses are loaded for this department and level yet.";
  }
  for (const c of shown) {
    const checked = savedMap ? (c.code in savedMap) : true;
    addTile(c, checked);
  }
  refreshCarryChoices();
  refreshGroupBar();
}

// Show the group switch only when some listed course has groups
function refreshGroupBar() {
  document.getElementById("groupBar").hidden = !shown.some(c => c.groups.length > 0);
}

function setGroup(value) {
  group = value;
  for (const button of document.querySelectorAll("#groupSeg button")) {
    button.setAttribute("aria-pressed", button.dataset.group === value ? "true" : "false");
  }
}

function addTile(course, checked) {
  const row = document.createElement("div");
  row.className = "course";
  row.dataset.code = course.code;
  row.style.setProperty("--c", colourOf[course.code] || "#2b4fd0");

  const title = course.title ? " " + esc(course.title) : "";
  const credits = (course.credits === null || course.credits === undefined) ? ""
    : ` <small>(${course.credits} credit${course.credits === 1 ? "" : "s"})</small>`;
  row.innerHTML =
    `<input type="checkbox" class="course-check"${checked ? " checked" : ""}>` +
    `<label><b>${esc(course.code)}</b>${title}${credits}</label>`;
  // clicking the text ticks the box
  row.querySelector("label").addEventListener("click", () => {
    const box = row.querySelector(".course-check");
    box.checked = !box.checked;
    saveSoon();
  });
  document.getElementById("courses").appendChild(row);
}

// Courses from the department that are not listed yet (for carry-overs)
function refreshCarryChoices() {
  const select = document.getElementById("carrySelect");
  select.innerHTML = "";
  const others = pool.filter(c => !shown.some(s => s.code === c.code));
  for (const c of others) {
    const option = document.createElement("option");
    option.value = c.code;
    option.textContent = c.code + (c.title ? " " + c.title : "") + " (Level " + c.level + ")";
    select.appendChild(option);
  }
  document.getElementById("carryBox").hidden = others.length === 0;
}

function addCarryOver() {
  const code = document.getElementById("carrySelect").value;
  const course = pool.find(c => c.code === code);
  if (!course) return;
  shown.push(course);
  addTile(course, true);
  refreshCarryChoices();
  refreshGroupBar();
  saveSoon();
}

// Turn the ticked courses into "CE 251:,CE 271:A,..."
function buildRegistration() {
  const parts = [];
  for (const row of document.querySelectorAll("#courses .course")) {
    if (!row.querySelector(".course-check").checked) continue;
    const course = shown.find(c => c.code === row.dataset.code);
    const hasGroups = course && course.groups.length > 0;
    parts.push(row.dataset.code + ":" + (hasGroups ? group : ""));
  }
  return parts.join(",");
}

// Two classes on one day clash if each starts before the other ends
function overlaps(a, b) {
  return a.course !== b.course && a.start < b.end && b.start < a.end;
}

function shortTime(t) {
  return t.substring(0, 5);   // "10:30:00" -> "10:30"
}

// Step 2: save the courses, ask the server for this student's timetable and draw it
async function buildTimetable(save = true, go = true) {
  const message = document.getElementById("message");
  message.textContent = "";

  const reg = buildRegistration();
  if (reg === "") {
    message.textContent = "Tick at least one course.";
    return;
  }

  // show grey placeholders while the server answers
  if (go) {
    document.getElementById("emptyTimetable").hidden = true;
    document.getElementById("result").hidden = false;
    document.getElementById("summary").innerHTML = "";
    document.getElementById("clashes").innerHTML = "";
    document.getElementById("week").innerHTML =
      ('<div><div class="skeleton sk-head"></div>' + '<div class="skeleton sk-slot"></div>'.repeat(2) + "</div>").repeat(5);
    showView("timetable");
  }

  let data;
  try {
    if (save) await post("/api/registration", { reg });
    data = await get("/api/timetable?reg=" + encodeURIComponent(reg));
  } catch (error) {
    message.textContent = error.message === "Failed to fetch"
      ? "Cannot reach the ClassCue server." : error.message;
    if (go) {
      document.getElementById("result").hidden = lastData === null;
      document.getElementById("emptyTimetable").hidden = lastData !== null;
      showView("courses");
    }
    toast(message.textContent, "bad");
    return;
  }

  lastData = data;
  lastReg = reg;
  lastBlocks = [];          // a new registration means the old study plan no longer fits

  const clashList = document.getElementById("clashes");
  clashList.innerHTML = "";
  for (const text of data.clashes) {
    const li = document.createElement("li");
    li.textContent = text.replace(/(\d\d:\d\d):00/g, "$1");   // show 10:30, not 10:30:00
    clashList.appendChild(li);
  }

  drawFocusChoices(reg);
  document.getElementById("result").hidden = false;
  document.getElementById("prefs").hidden = false;
  document.getElementById("emptyTimetable").hidden = true;
  document.getElementById("emptyStudy").hidden = true;
  document.getElementById("planMessage").textContent = "";
  planNote = "";
  drawWeek();
  if (go) showView("timetable");
  if (save) toast("Timetable built and saved", "ok");
}

// The "hardest courses" ticks only list the courses the student registered for
function drawFocusChoices(reg) {
  const box = document.getElementById("focus");
  box.innerHTML = "";
  for (const part of reg.split(",")) {
    const code = part.split(":")[0];
    const ticked = savedFocus.includes(code) ? " checked" : "";
    box.innerHTML += `<label class="pill"><input type="checkbox" value="${esc(code)}"${ticked}> ${esc(code)}</label>`;
  }
}

// Fill the study form with what the student saved last time
function applyPreferences(prefs) {
  savedFocus = [];
  if (!prefs) {                                  // nothing saved: back to the defaults
    document.getElementById("hours").value = 8;
    document.getElementById("when").value = "17-22";
    for (const box of document.querySelectorAll("#freeDays input")) box.checked = false;
    return;
  }
  document.getElementById("hours").value = prefs.hours;
  document.getElementById("when").value = prefs.when;
  const free = prefs.free ? prefs.free.split(",") : [];
  for (const box of document.querySelectorAll("#freeDays input")) {
    box.checked = free.includes(box.value);
  }
  savedFocus = prefs.focus ? prefs.focus.split(",") : [];
}

// Draw the summary chips and the Monday-Friday grid (classes + study blocks)
function drawWeek() {
  const data = lastData;

  const clashChip = data.clashes.length === 0
    ? '<span class="chip good">No clashes</span>'
    : `<span class="chip bad">${data.clashes.length} clash${data.clashes.length === 1 ? "" : "es"}</span>`;
  const studyChip = lastBlocks.length > 0
    ? `<span class="chip">${lastBlocks.length} study hour${lastBlocks.length === 1 ? "" : "s"}</span>`
    : "";
  const noteChip = planNote ? `<span class="chip bad">${esc(planNote)}</span>` : "";
  document.getElementById("summary").innerHTML =
    `<span class="chip">${data.slots.length} classes this week</span>` + clashChip + studyChip + noteChip;
  document.getElementById("printTitle").textContent =
    "ClassCue timetable · " + student.username + " · " + PROGRAMMES[student.programme] +
    " · Level " + student.level + " · Semester 1, 2026/2027";

  const week = document.getElementById("week");
  week.innerHTML = "";
  for (const day of DAYS) {
    const daySlots = data.slots.filter(s => s.day === day);

    // classes and study blocks in one list, sorted by start time
    const items = daySlots.map(s => ({ kind: "class", start: shortTime(s.start), slot: s }));
    for (const b of lastBlocks) {
      if (b.day === day) items.push({ kind: "study", start: b.start, block: b });
    }
    items.sort((x, y) => x.start.localeCompare(y.start));

    const column = document.createElement("div");
    column.className = "day";
    column.innerHTML = `<h3>${day}</h3>`;

    for (const item of items) {
      const card = document.createElement("div");
      if (item.kind === "class") {
        const s = item.slot;
        const inClash = daySlots.some(other => other !== s && overlaps(s, other));
        card.className = "slot" + (inClash ? " clash" : "");
        card.style.setProperty("--c", colourOf[s.course] || "#2b4fd0");
        const group = s.group ? " " + esc(s.group) : "";
        card.innerHTML =
          (inClash ? '<span class="tag">CLASH</span>' : "") +
          `<span class="time">${shortTime(s.start)} - ${shortTime(s.end)}</span>` +
          `<div class="name">${esc(s.course)}${group}</div>` +
          `<small>${esc(s.venue)}</small><small>${esc(s.lecturer)}</small>`;
      } else {
        const b = item.block;
        card.className = "slot study";
        card.innerHTML =
          '<span class="tag">STUDY</span>' +
          `<span class="time">${esc(b.start)} - ${esc(b.end)}</span>` +
          `<div class="name">${esc(b.course)}</div>`;
      }
      column.appendChild(card);
    }
    if (items.length === 0) {
      column.innerHTML += '<div class="free">Free day</div>';
    }
    week.appendChild(column);
  }
  refreshExtras();     // home, free time and reminders use the same data
}

// Step 3: save the study settings, ask the server for the plan and draw it
async function buildPlan(save = true, go = true) {
  const message = document.getElementById("planMessage");
  message.textContent = "";

  const hours = document.getElementById("hours").value;
  const when = document.getElementById("when").value;
  const [from, to] = when.split("-");
  const free = [...document.querySelectorAll("#freeDays input:checked")].map(i => i.value).join(",");
  const focus = [...document.querySelectorAll("#focus input:checked")].map(i => i.value).join(",");

  let data;
  try {
    if (save) {
      try {
        await post("/api/preferences", { hours, when, free, focus });
      } catch (error) {
        message.textContent = "Could not save your settings: " + error.message;
      }
    }
    data = await get("/api/plan?reg=" + encodeURIComponent(lastReg)
      + "&hours=" + hours + "&from=" + from + "&to=" + to
      + "&free=" + encodeURIComponent(free) + "&focus=" + encodeURIComponent(focus));
  } catch (error) {
    message.textContent = error.message === "Failed to fetch"
      ? "Cannot reach the ClassCue server." : error.message;
    return;
  }

  lastBlocks = data.blocks;
  planNote = "";
  if (lastBlocks.length === 0) {
    message.textContent = "No free hours found in that time of day. Try another time or fewer free days.";
  } else if (lastBlocks.length < Number(hours)) {
    planNote = "Only " + lastBlocks.length + " of " + hours + " study hours fit";
  }
  drawWeek();
  if (lastBlocks.length > 0) {
    if (go) showView("timetable");   // the study blocks appear in the weekly grid
    if (save) toast("Study plan built", "ok");
  }
}

// Show the welcome page again (used after signing out, deleting the account, or a lost session)
function backToWelcome(text) {
  student = null;
  document.getElementById("app").hidden = true;
  document.getElementById("welcome").hidden = false;
  document.getElementById("password").value = "";
  setMode("signin");
  document.getElementById("profileMessage").textContent = text || "";
  window.scrollTo(0, 0);
}

async function signOut() {
  try { await post("/api/logout", {}); } catch (error) { /* we leave anyway */ }
  backToWelcome("");
}

// Change programme or level (the server clears the saved courses that belonged to the old ones)
async function saveAccount() {
  const programme = document.getElementById("setProgramme").value;
  const level = document.getElementById("setLevel").value;
  if (programme === student.programme && Number(level) === student.level) {
    toast("Nothing to change");
    return;
  }
  if (!confirm("Changing your programme or level clears your saved courses. Continue?")) return;
  let data;
  try {
    data = await post("/api/account", { programme, level });
  } catch (error) {
    toast(error.message, "bad");
    return;
  }
  await startApp(data, true);
  toast("Account updated", "ok");
}

async function deleteAccount() {
  const box = document.getElementById("deletePassword");
  if (box.value === "") {
    toast("Type your password first", "bad");
    return;
  }
  if (!confirm("Delete your account and everything saved for it? This cannot be undone.")) return;
  try {
    await post("/api/delete", { password: box.value });
  } catch (error) {
    toast(error.message, "bad");
    return;
  }
  box.value = "";
  try { localStorage.removeItem("classcueUser"); localStorage.removeItem("classcueLeads:" + student.username); } catch (e) { /* ignore */ }
  document.getElementById("username").value = "";
  backToWelcome("");
  toast("Your account was deleted", "ok");
}

// ---- save the ticked courses by themselves a moment after every change ----
let saveTimer = null;

function showSaved(text) {
  const note = document.getElementById("saveNote");
  note.textContent = text;
  clearTimeout(note.hideTimer);
  note.hideTimer = setTimeout(() => { note.textContent = ""; }, 2500);
}

function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    if (!student) return;
    const reg = buildRegistration();
    if (reg === "") return;                  // nothing ticked: keep what was saved
    try {
      await post("/api/registration", { reg });
      showSaved("Saved to your account");
    } catch (error) {
      showSaved("Could not save: " + error.message);
    }
  }, 700);
}

/* ================= tabs, theme, PDF ================= */

// Show one tab of the app and hide the others
function showView(name) {
  if (name === "home") drawHome();          // refresh the greeting and the countdown
  if (name === "settings") drawSettingsNotif();
  for (const view of document.querySelectorAll(".view")) {
    view.hidden = view.id !== "view-" + name;
  }
  for (const button of document.querySelectorAll(".nav-btn")) {
    if (button.dataset.view === name) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  window.scrollTo(0, 0);
}

// Light or dark theme, remembered in this browser
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem("classcueTheme", theme); } catch (e) { /* storage may be blocked */ }
  for (const button of document.querySelectorAll(".theme-toggle")) {
    button.textContent = theme === "dark" ? "Light mode" : "Dark mode";
  }
  for (const button of document.querySelectorAll("[data-theme-choice]")) {
    button.setAttribute("aria-pressed", button.dataset.themeChoice === theme ? "true" : "false");
  }
}

// Colour style: orchid (default) or mocha
function setPalette(palette) {
  document.documentElement.dataset.palette = palette;
  try { localStorage.setItem("classcuePalette", palette); } catch (e) { /* storage may be blocked */ }
  for (const button of document.querySelectorAll("[data-palette-choice]")) {
    button.setAttribute("aria-pressed", button.dataset.paletteChoice === palette ? "true" : "false");
  }
}

// Download PDF: the browser's print dialog has "Save as PDF"; the print styles show only the timetable
function downloadPdf() {
  const oldTitle = document.title;
  document.title = "ClassCue timetable - " + student.username;   // becomes the PDF file name
  window.print();
  document.title = oldTitle;
}

for (const button of document.querySelectorAll(".nav-btn")) {
  button.addEventListener("click", () => showView(button.dataset.view));
}
for (const button of document.querySelectorAll(".theme-toggle")) {
  button.addEventListener("click", () =>
    setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
}
for (const button of document.querySelectorAll("[data-theme-choice]")) {
  button.addEventListener("click", () => setTheme(button.dataset.themeChoice));
}
for (const button of document.querySelectorAll("[data-palette-choice]")) {
  button.addEventListener("click", () => setPalette(button.dataset.paletteChoice));
}
document.getElementById("download").addEventListener("click", downloadPdf);
setTheme(document.documentElement.dataset.theme || "light");
setPalette(document.documentElement.dataset.palette || "orchid");

document.getElementById("profileForm").addEventListener("submit", onContinue);
document.getElementById("build").addEventListener("click", () => buildTimetable(true));
document.getElementById("plan").addEventListener("click", () => buildPlan(true));
document.getElementById("carryAdd").addEventListener("click", addCarryOver);
for (const button of document.querySelectorAll("#groupSeg button")) {
  button.addEventListener("click", () => { setGroup(button.dataset.group); saveSoon(); });
}
document.getElementById("courses").addEventListener("change", saveSoon);      // ticking a box with the keyboard
document.getElementById("signout").addEventListener("click", signOut);
document.getElementById("saveAccount").addEventListener("click", saveAccount);
document.getElementById("deleteAccount").addEventListener("click", deleteAccount);
for (const button of document.querySelectorAll("#modeSeg button")) {
  button.addEventListener("click", () => setMode(button.dataset.mode));
}
setMode("signin");

// remember the last username in this browser, as a convenience
try {
  const last = localStorage.getItem("classcueUser");
  if (last) document.getElementById("username").value = last;
} catch (e) { /* storage may be blocked */ }

// When the page opens: is someone already signed in (the browser still has a valid cookie)?
(async function () {
  try {
    const data = await get("/api/me");
    if (data.student) {
      await startApp(data, true);
      return;
    }
  } catch (error) { /* the server may be off: the welcome page explains it when you press the button */ }
  document.getElementById("welcome").hidden = false;
})();
