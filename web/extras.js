// Extra tabs: Home, Free time, Reminders, plus pop-up messages.
// This file uses the variables and helpers from app.js (student, lastData, lastBlocks, DAYS, colourOf, esc, shortTime, showView).

/* ================= pop-up messages ================= */

function toast(message, kind = "", detail = "") {
  const box = document.getElementById("toasts");
  const item = document.createElement("div");
  item.className = "toast " + kind;
  item.innerHTML = esc(message) + (detail ? "<small>" + esc(detail) + "</small>" : "");
  box.appendChild(item);
  setTimeout(() => {
    item.classList.add("leaving");
    setTimeout(() => item.remove(), 320);
  }, 3500);
}

/* ================= small time helpers ================= */

// "08:30" or "08:30:00" -> minutes after midnight (510)
function toMinutes(text) {
  const parts = text.split(":");
  return Number(parts[0]) * 60 + Number(parts[1]);
}

// 510 -> "08:30"
function fromMinutes(total) {
  const h = Math.floor(total / 60), m = total % 60;
  return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
}

// 135 -> "2 h 15 min"
function lengthText(minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  if (h === 0) return m + " min";
  return m === 0 ? h + " h" : h + " h " + m + " min";
}

// JavaScript days: Sunday = 0. Our DAYS list starts on Monday.
function todayName(date) {
  const index = date.getDay();            // 1 = Monday ... 5 = Friday
  return index >= 1 && index <= 5 ? DAYS[index - 1] : null;
}

// Every class (and study block) of the student as { day, start, end, course, ... } with minutes
function classList() {
  if (!lastData) return [];
  return lastData.slots.map(s => ({
    day: s.day, start: toMinutes(s.start), end: toMinutes(s.end),
    course: s.course, group: s.group, venue: s.venue, lecturer: s.lecturer
  }));
}

/* ================= refresh everything that depends on the timetable ================= */

function refreshExtras() {
  drawHome();
  drawFree();
  const hasData = lastData !== null;
  document.getElementById("emptyFree").hidden = hasData;
  document.getElementById("freeBox").hidden = !hasData;
}

/* ================= Home ================= */

function drawHome() {
  if (!student) return;
  const now = new Date();
  const hour = now.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  document.getElementById("homeDate").textContent =
    now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  document.getElementById("homeHello").textContent = greeting + ", " + student.username;

  const next = document.getElementById("nextClass");
  const todayList = document.getElementById("todayList");
  const stats = document.getElementById("weekStats");

  if (!lastData) {
    document.getElementById("homeSub").textContent = "Pick your courses to see your classes here.";
    next.innerHTML = '<p class="hint">No timetable yet.</p><button type="button" class="small" data-go="courses">Choose my courses</button>';
    todayList.innerHTML = '<p class="hint">Nothing to show yet.</p>';
    stats.innerHTML = "";
    return;
  }

  const classes = classList();
  const minutesNow = now.getHours() * 60 + now.getMinutes();
  const today = todayName(now);

  /* today */
  const todays = classes.filter(c => c.day === today).sort((a, b) => a.start - b.start);
  document.getElementById("todayTitle").textContent = today ? "Today, " + today : "Today";
  if (todays.length === 0) {
    todayList.innerHTML = '<p class="hint">' + (today ? "No classes today." : "It is the weekend. No classes.") + "</p>";
  } else {
    todayList.innerHTML = todays.map(c => {
      const state = minutesNow >= c.end ? " done" : (minutesNow >= c.start ? " now" : "");
      const group = c.group ? " " + esc(c.group) : "";
      return `<div class="today-row${state}" style="--c:${colourOf[c.course] || "#6d3fa8"}">` +
        `<div class="t">${fromMinutes(c.start)} - ${fromMinutes(c.end)}</div>` +
        `<div class="n"><b>${esc(c.course)}${group}</b><small>${esc(c.venue)} · ${esc(c.lecturer)}</small></div></div>`;
    }).join("");
  }

  /* next class: later today, otherwise the first class of the next day that has one */
  let found = null;
  for (let ahead = 0; ahead < 8 && !found; ahead++) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead);
    const name = todayName(date);
    if (!name) continue;
    const list = classes.filter(c => c.day === name && (ahead > 0 || c.start > minutesNow))
      .sort((a, b) => a.start - b.start);
    if (list.length > 0) found = { c: list[0], ahead, date };
  }
  if (!found) {
    next.innerHTML = '<p class="hint">No upcoming classes found.</p>';
  } else {
    const c = found.c;
    let when;
    if (found.ahead === 0) when = "in " + lengthText(c.start - minutesNow);
    else if (found.ahead === 1) when = "tomorrow, " + fromMinutes(c.start);
    else when = found.date.toLocaleDateString("en-GB", { weekday: "long" }) + ", " + fromMinutes(c.start);
    const group = c.group ? " " + esc(c.group) : "";
    next.innerHTML = `<div class="next-box"><div class="when">${esc(when)}</div>` +
      `<div class="what">${esc(c.course)}${group}</div>` +
      `<small>${fromMinutes(c.start)} - ${fromMinutes(c.end)} · ${esc(c.venue)}</small>` +
      `<small>${esc(c.lecturer)}</small></div>`;
  }

  /* week at a glance */
  const gaps = freeGaps(classes);
  let freeMinutes = 0;
  for (const day of DAYS) for (const g of gaps[day]) freeMinutes += g.end - g.start;
  stats.innerHTML =
    stat(classes.length, "classes") +
    stat(lastData.clashes.length, lastData.clashes.length === 1 ? "clash" : "clashes") +
    stat(lastBlocks.length, "study hours") +
    stat(Math.round(freeMinutes / 60), "free hours");
  document.getElementById("homeSub").textContent =
    lastData.clashes.length === 0 ? "No clashes in your timetable." : "Check your timetable: you have clashing classes.";
}

function stat(number, label) {
  return `<div class="stat"><b>${number}</b><span>${esc(label)}</span></div>`;
}

/* ================= Free time ================= */

const DAY_START = 6 * 60 + 30;     // 06:30
const DAY_END = 19 * 60;           // 19:00

// For each day: the gaps (start, end in minutes) of 30 minutes or more between classes and study blocks
function freeGaps(classes) {
  const result = {};
  for (const day of DAYS) {
    const busy = classes.filter(c => c.day === day).map(c => [c.start, c.end]);
    for (const b of lastBlocks) {
      if (b.day === day) busy.push([toMinutes(b.start), toMinutes(b.end)]);
    }
    busy.sort((a, b) => a[0] - b[0]);

    const gaps = [];
    let cursor = DAY_START;
    for (const [start, end] of busy) {
      if (start - cursor >= 30) gaps.push({ start: cursor, end: Math.min(start, DAY_END) });
      cursor = Math.max(cursor, end);
    }
    if (DAY_END - cursor >= 30) gaps.push({ start: cursor, end: DAY_END });
    result[day] = gaps.filter(g => g.end - g.start >= 30);
  }
  return result;
}

function drawFree() {
  if (!lastData) return;
  const classes = classList();
  const gaps = freeGaps(classes);
  const span = DAY_END - DAY_START;

  // the longest gap of the week
  let best = null;
  for (const day of DAYS) {
    for (const g of gaps[day]) {
      if (!best || g.end - g.start > best.end - best.start) best = { day, start: g.start, end: g.end };
    }
  }
  document.getElementById("freeSummary").innerHTML = best
    ? `<span class="chip good">Longest gap: ${best.day} ${fromMinutes(best.start)} - ${fromMinutes(best.end)} (${lengthText(best.end - best.start)})</span>`
    : '<span class="chip bad">No gaps of 30 minutes or more</span>';

  const box = document.getElementById("freeDays");
  box.innerHTML = "";
  for (const day of DAYS) {
    let segments = "";
    for (const c of classes.filter(x => x.day === day)) {
      const left = Math.max(0, (c.start - DAY_START) / span * 100);
      const width = Math.max(1, (Math.min(c.end, DAY_END) - Math.max(c.start, DAY_START)) / span * 100);
      segments += `<i style="left:${left}%;width:${width}%;--c:${colourOf[c.course] || "#6d3fa8"}" title="${esc(c.course)} ${fromMinutes(c.start)}-${fromMinutes(c.end)}"></i>`;
    }
    for (const b of lastBlocks.filter(x => x.day === day)) {
      const start = toMinutes(b.start), end = toMinutes(b.end);
      segments += `<i class="study" style="left:${(start - DAY_START) / span * 100}%;width:${(end - start) / span * 100}%" title="Study ${esc(b.course)}"></i>`;
    }
    const gapChips = gaps[day].length === 0
      ? '<span class="gap none">No free gap</span>'
      : gaps[day].map(g => `<span class="gap">${fromMinutes(g.start)} - ${fromMinutes(g.end)} · ${lengthText(g.end - g.start)}</span>`).join("");

    const row = document.createElement("div");
    row.className = "free-day";
    row.innerHTML = `<div class="dname">${day}</div><div class="bar">${segments}</div>` +
      `<div class="axis"><span>06:30</span><span>10:00</span><span>13:00</span><span>16:00</span><span>19:00</span></div>` +
      `<div class="gaps">${gapChips}</div>`;
    box.appendChild(row);
  }
}

/* ================= Reminders ================= */

let leads = [];                 // minutes before class, e.g. [15, 60]
let reminderTimer = null;

function leadsKey() { return "classcueLeads:" + (student ? student.username : ""); }

function leadText(minutes) {
  return minutes === 1440 ? "1 day" : minutes === 60 ? "1 hour" : minutes + " minutes";
}

// Called when a student continues: load their saved reminder choices and start the checker
function onStudentStart() {
  leads = [];
  try { leads = JSON.parse(localStorage.getItem(leadsKey()) || "[]"); } catch (e) { leads = []; }
  for (const box of document.querySelectorAll("#leadPills input")) box.checked = leads.includes(Number(box.value));
  drawNotifState();
  if (reminderTimer) clearInterval(reminderTimer);
  reminderTimer = setInterval(checkReminders, 20000);
}

function drawNotifState() {
  const chip = document.getElementById("notifState");
  const button = document.getElementById("enableNotif");
  if (!("Notification" in window)) {
    chip.textContent = "Not supported by this browser";
    chip.className = "chip bad";
    button.hidden = true;
    return;
  }
  button.hidden = Notification.permission === "granted";
  if (Notification.permission === "granted") { chip.textContent = "Notifications are on"; chip.className = "chip good"; }
  else if (Notification.permission === "denied") { chip.textContent = "Blocked in browser settings"; chip.className = "chip bad"; }
  else { chip.textContent = "Not turned on yet"; chip.className = "chip"; }
}

async function turnOnNotifications() {
  if (!("Notification" in window)) return;
  try { await Notification.requestPermission(); } catch (e) { /* ignore */ }
  drawNotifState();
  if (Notification.permission === "granted") toast("Notifications are on", "ok");
  else toast("Notifications were not allowed", "bad", "You can still see reminders inside ClassCue.");
}

function showReminder(title, body) {
  toast(title, "", body);
  if ("Notification" in window && Notification.permission === "granted") {
    try { new Notification(title, { body }); } catch (e) { /* some browsers need a service worker */ }
  }
}

// Runs every 20 seconds while ClassCue is open: is a reminder due right now?
function checkReminders() {
  if (!student || !lastData || leads.length === 0) return;
  const now = new Date();
  const nowMs = now.getTime();

  for (const c of classList()) {
    const dayIndex = DAYS.indexOf(c.day) + 1;                 // 1 = Monday
    for (let ahead = 0; ahead <= 7; ahead++) {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead);
      if (date.getDay() !== dayIndex) continue;
      const startMs = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, c.start).getTime();
      if (startMs < nowMs) continue;                           // this class has already started

      for (const lead of leads) {
        const dueMs = startMs - lead * 60000;
        // fire only when the moment has just arrived (within 2 minutes), never for old reminders
        if (nowMs >= dueMs && nowMs - dueMs <= 120000) {
          const key = student.username + "|" + c.course + "|" + date.toDateString() + "|" + c.start + "|" + lead;
          if (alreadyFired(key)) continue;
          rememberFired(key);
          const left = Math.max(1, Math.round((startMs - nowMs) / 60000));
          showReminder(c.course + " starts in " + lengthText(left),
            fromMinutes(c.start) + " - " + fromMinutes(c.end) + " · " + c.venue + " · " + c.lecturer);
        }
      }
      break;                                                   // only the next time this class happens
    }
  }
}

function alreadyFired(key) {
  try { return (JSON.parse(localStorage.getItem("classcueFired") || "[]")).includes(key); } catch (e) { return false; }
}
function rememberFired(key) {
  try {
    const list = JSON.parse(localStorage.getItem("classcueFired") || "[]");
    list.push(key);
    localStorage.setItem("classcueFired", JSON.stringify(list.slice(-300)));
  } catch (e) { /* storage may be blocked */ }
}

function saveLeads() {
  leads = [...document.querySelectorAll("#leadPills input:checked")].map(b => Number(b.value));
  try { localStorage.setItem(leadsKey(), JSON.stringify(leads)); } catch (e) { /* ignore */ }
  toast(leads.length === 0 ? "Reminders are off" : "Reminders: " + leads.map(leadText).join(", ") + " before class", "ok");
  if (leads.length > 0 && "Notification" in window && Notification.permission === "default") {
    toast("Turn on notifications to get pop-ups outside this page");
  }
}

/* ---------- calendar file (.ics) ---------- */

function pad(n) { return String(n).padStart(2, "0"); }
function icsDate(date, minutes) {
  return date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate()) + "T" + pad(Math.floor(minutes / 60)) + pad(minutes % 60) + "00";
}
function icsText(text) {
  return String(text == null ? "" : text).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}

function downloadCalendar() {
  const message = document.getElementById("icsMsg");
  message.textContent = "";
  if (!lastData) { message.textContent = "Build your timetable first."; return; }
  const weeks = Math.max(1, Math.min(30, Number(document.getElementById("icsWeeks").value) || 15));

  const events = classList().map(c => ({ ...c, title: c.course + (c.group ? " (Group " + c.group + ")" : ""),
    place: c.venue, note: c.lecturer }));
  for (const b of lastBlocks) {
    events.push({ day: b.day, start: toMinutes(b.start), end: toMinutes(b.end),
      title: "Study: " + b.course, place: "", note: "Study block from ClassCue", study: true });
  }

  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ClassCue//Timetable//EN", "CALSCALE:GREGORIAN"];
  const today = new Date();
  let id = 0;
  for (const e of events) {
    // the next date this weekday happens (today counts)
    const dayIndex = DAYS.indexOf(e.day) + 1;
    const first = new Date(today.getFullYear(), today.getMonth(), today.getDate() + ((dayIndex - today.getDay() + 7) % 7));
    lines.push("BEGIN:VEVENT",
      "UID:classcue-" + (++id) + "-" + icsDate(first, e.start) + "@classcue",
      "DTSTAMP:" + icsDate(today, today.getHours() * 60 + today.getMinutes()),
      "DTSTART:" + icsDate(first, e.start),
      "DTEND:" + icsDate(first, e.end),
      "RRULE:FREQ=WEEKLY;COUNT=" + weeks,
      "SUMMARY:" + icsText(e.title));
    if (e.place) lines.push("LOCATION:" + icsText(e.place));
    if (e.note) lines.push("DESCRIPTION:" + icsText(e.note));
    for (const lead of leads) {
      lines.push("BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + icsText(e.title),
        "TRIGGER:-" + (lead === 1440 ? "P1D" : "PT" + lead + "M"), "END:VALARM");
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");

  const blob = new Blob([lines.join("\r\n") + "\r\n"], { type: "text/calendar" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "classcue-timetable.ics";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  toast("Calendar file downloaded", "ok", "Open it to add the classes to your calendar.");
}

/* ================= buttons ================= */

document.getElementById("leadPills").addEventListener("change", saveLeads);
document.getElementById("enableNotif").addEventListener("click", turnOnNotifications);
document.getElementById("testNotif").addEventListener("click", () =>
  showReminder("CE 271 starts in 30 min", "This is a test reminder from ClassCue."));
document.getElementById("icsDownload").addEventListener("click", downloadCalendar);

// buttons marked data-go="tab" jump to that tab (also the ones drawn later on Home)
document.addEventListener("click", event => {
  const target = event.target.closest("[data-go]");
  if (target) showView(target.dataset.go);
});

// the next-class countdown stays fresh while the Home tab is open
setInterval(() => {
  const home = document.getElementById("view-home");
  if (home && !home.hidden) drawHome();
}, 30000);
