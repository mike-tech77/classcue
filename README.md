# ClassCue

A web app that turns the school's general timetable into **your own** timetable, then fits study blocks around your classes.

![ClassCue home dashboard](docs/home.png)

## Problem

The school publishes one general timetable for everyone. Each student has to pick out their own courses by hand and work out where their free time is. This is slow and error-prone, and it leads to missed classes and poorly planned study time.

## Solution

ClassCue stores the general timetable in a database and gives each student only the classes they are registered for.

1. **Create an account or sign in:** a username and password. A new student also picks their department, programme (Computer Science and Engineering or Data Science, both in the Computer and Data Analytics department) and level.
2. **My courses:** ClassCue lists the courses for that programme and level. The student ticks their courses, picks a group (A, B or both) where a course has groups, and can add a course carried over from another level. Choices are saved automatically.
3. **My timetable:** a Monday to Friday schedule of just those classes, with any clash flagged.
4. **My study plan:** the student sets study hours per week, a preferred time of day, days to keep free and their hardest courses. ClassCue places study blocks in the free gaps between classes.
5. **Home, reminders and settings:** a dashboard with the next class, class reminders (also exportable as an .ics calendar file), and a Settings tab for the colour style, light or dark mode, text size and default group.

Courses and study settings are saved to the student's account, so returning students see their timetable straight away.

<p>
  <img src="docs/welcome.png" alt="Sign in and create account page" width="48%">
  <img src="docs/week.png" alt="Week timetable" width="48%">
</p>

## Tech

| Layer | Technology | Status |
|---|---|---|
| Database | MySQL 8.0 | Built |
| Server | Java 21 (built-in `HttpServer`, JDBC) | Built |
| Interface | HTML, CSS, JavaScript | Built |
| Scheduling engine | C++ | Planned |

## How the pieces fit

```
Browser (web/)  <-->  Java server (server/src)  <-->  MySQL (database/)
 sign in / create      /api/signup, /api/login         students (password hash)
 my courses            /api/logout, /api/me            courses, timetable_slots
 timetable grid        /api/courses                    registrations
 study plan form       /api/timetable, /api/plan       preferences
 home, settings        /api/registration
                       /api/preferences
```

- `StudentFilter` keeps only the classes a student is registered for. Slots with no group are for everyone, and grouped slots are kept only for the chosen group.
- `ClashDetector` marks two classes as clashing when each starts before the other ends. Different groups of the same course are not a clash.
- `Planner` finds the free hours between classes inside the preferred time window, skips days kept free, and spreads the study blocks across the week.
- `Students` saves and loads accounts, courses and study settings, and checks everything the browser sends.
- `Passwords` hashes passwords (PBKDF2 with a random salt). `Sessions` keeps who is signed in, using a random token in an HttpOnly cookie.

## Project structure

```
classcue/
├── database/
│   ├── schema.sql                 creates the tables
│   ├── add_password.sql           adds password_hash to an older database (run once)
│   ├── seed_timetable.sql         CE and DS courses and weekly slots, all levels
│   ├── update_titles_credits.sql  course titles and credits (CE Level 200)
│   └── wednesday_query.sql        demo query: Wednesday's classes
├── server/src/
│   ├── Server.java                web server and API
│   ├── Students.java              accounts, saved courses, study settings
│   ├── Passwords.java             password hashing and checking
│   ├── Sessions.java              who is signed in (cookie token)
│   ├── Main.java                  loads data from MySQL, console demo
│   ├── Db.java                    database connection
│   ├── TimetableSlot.java         one class meeting
│   ├── StudentFilter.java         registration filter
│   ├── ClashDetector.java         clash detection
│   └── Planner.java               study-block planner
├── web/
│   ├── index.html
│   ├── style.css
│   ├── app.js                     sign in, courses, timetable, study plan
│   └── extras.js                  home, reminders and settings
├── engine/                        C++ engine (planned)
└── docs/
    ├── home.png
    ├── welcome.png
    └── week.png
```

## Getting started

You need: JDK 21, MySQL 8.0 and MySQL Workbench, and IntelliJ IDEA.

**1. Create the database.** In MySQL Workbench, open and run these in order:

1. `database/schema.sql`
2. `database/seed_timetable.sql`
3. `database/update_titles_credits.sql`

Both the schema and the seed can be run again safely. The seed replaces the timetable slots each time.

If you already had a database from an older version, also run `database/add_password.sql` once. It adds the `password_hash` column. An old account without a password sets one the first time it signs in.

**2. Add the MySQL driver.** In IntelliJ: File, Project Structure, Libraries, **+**, From Maven, and add `com.mysql:mysql-connector-j:8.4.0`. Mark `server/src` as the Sources Root.

**3. Set the database password.** The password is never stored in the code. In Run, Edit Configurations, add this environment variable to the run configuration for `Server` (and for `Main` if you run it):

```
CLASSCUE_DB_PASSWORD=your_mysql_root_password
```

**4. Run the server.** Run `Server` (not `Main`), then open http://localhost:8080 in a browser. Start it from the project folder so it can find `web/`.

## API

| Address | What it does |
|---|---|
| `GET /api/courses?programme=CE&level=200` | Courses with title, credits and groups. Both filters are optional |
| `GET /api/timetable?reg=CE 271:A,CE 277:B` | The student's classes and any clashes |
| `GET /api/plan?reg=...&hours=8&from=17&to=22&free=Friday&focus=CE 273` | Study blocks placed in the free gaps |
| `POST /api/signup` | Creates an account and signs it in |
| `POST /api/login` | Checks the password and signs in |
| `POST /api/logout` | Signs out |
| `GET /api/me` | Who is signed in (used when the page opens) |
| `POST /api/account` | Changes programme or level |
| `POST /api/delete` | Deletes the account (needs the password) |
| `POST /api/registration` | Saves the signed-in student's courses and groups |
| `POST /api/preferences` | Saves the signed-in student's study settings |

`reg` lists the registered courses, each as `code:group` (leave the group empty for courses without groups). Saving needs a signed-in session, otherwise the server answers 401.

## Status

**Built**
- Database design and the CE and DS timetable for all levels
- Java layer that reads the timetable from MySQL
- Accounts with hashed passwords and cookie sessions, with courses and study settings saved automatically
- Class filtering by registered courses and groups (A, B or both)
- Clash detection (currently in Java)
- Study-block planner
- Web interface: sign in, home dashboard, my courses, timetable, study plan, free time, reminders and settings (light and dark mode, phone layout)

**Planned**
- C++ scheduling engine for clash detection and gap-filling
- Importing the school's Excel timetable directly, and the courses of the other departments (the data is currently loaded from a generated seed file)
- Sign-in with school Google accounts
- Sessions kept in the database, limits on wrong passwords, and https

## Notes

- Data: Semester 1, 2026/2027, from the school's general timetable. Only CE Level 200 has been checked line by line against a second source. Check times against the school's official timetable.
- Passwords are stored only as salted hashes. Sessions are kept in the server's memory, so everyone signs in again after the server restarts. The server uses plain http, so run it on your own computer, not on the internet. Never put real student data in the repository.
- This is a student project in active development.
