import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;

public class Server {

    static final String[] DAYS = {"Monday", "Tuesday", "Wednesday", "Thursday", "Friday"};

    public static void main(String[] args) throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress(8080), 0);
        server.createContext("/api/courses", Server::courses);
        server.createContext("/api/timetable", Server::timetable);
        server.createContext("/api/plan", Server::plan);
        server.createContext("/api/signup", Server::signup);
        server.createContext("/api/login", Server::login);
        server.createContext("/api/logout", Server::logout);
        server.createContext("/api/me", Server::me);
        server.createContext("/api/account", Server::account);
        server.createContext("/api/delete", Server::deleteAccount);
        server.createContext("/api/registration", Server::registration);
        server.createContext("/api/preferences", Server::preferences);
        server.createContext("/", Server::page);          // everything else: the web page files
        server.start();
        System.out.println("ClassCue running. Open http://localhost:8080");
        System.out.println("Serving the web page from: " + Paths.get("web").toAbsolutePath());
    }

    // GET /  ->  web/index.html, and /style.css, /app.js from the web folder
    static void page(HttpExchange ex) throws IOException {
        String path = ex.getRequestURI().getPath();
        if (path.equals("/")) {
            path = "/index.html";
        }
        Path webFolder = Paths.get("web");
        Path file = webFolder.resolve(path.substring(1)).normalize();

        // refuse anything that climbs out of the web folder (such as ../secret)
        if (!file.startsWith(webFolder) || !Files.isRegularFile(file)) {
            byte[] msg = "Page not found".getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(404, msg.length);
            try (OutputStream os = ex.getResponseBody()) {
                os.write(msg);
            }
            return;
        }

        String name = file.getFileName().toString();
        String type = "application/octet-stream";
        if (name.endsWith(".html")) type = "text/html; charset=utf-8";
        if (name.endsWith(".css")) type = "text/css; charset=utf-8";
        if (name.endsWith(".js")) type = "text/javascript; charset=utf-8";

        byte[] bytes = Files.readAllBytes(file);
        ex.getResponseHeaders().add("Content-Type", type);
        ex.sendResponseHeaders(200, bytes.length);
        try (OutputStream os = ex.getResponseBody()) {
            os.write(bytes);
        }
    }

    // GET /api/courses?programme=CE&level=200   (both filters are optional)
    // -> [{"code":..., "title":..., "credits":..., "programme":"CE", "level":200, "groups":["A","B"]}, ...]
    static void courses(HttpExchange ex) throws IOException {
        String query = ex.getRequestURI().getRawQuery();
        String programme = getParam(query, "programme");
        int level = intParam(query, "level", 0);

        StringBuilder sql = new StringBuilder(
                "SELECT c.code, c.title, c.credits, c.programme, c.level, "
                + "GROUP_CONCAT(DISTINCT s.group_label ORDER BY s.group_label) AS grp "
                + "FROM courses c LEFT JOIN timetable_slots s ON s.course_id = c.id ");
        List<String> conditions = new ArrayList<>();
        if (programme != null && !programme.isEmpty()) {
            conditions.add("c.programme = ?");
        }
        if (level != 0) {
            conditions.add("c.level = ?");
        }
        if (!conditions.isEmpty()) {
            sql.append("WHERE ").append(String.join(" AND ", conditions)).append(" ");
        }
        sql.append("GROUP BY c.id ORDER BY c.code");

        try (Connection conn = Db.connect();
             PreparedStatement stmt = conn.prepareStatement(sql.toString())) {
            int next = 1;
            if (programme != null && !programme.isEmpty()) {
                stmt.setString(next++, programme);
            }
            if (level != 0) {
                stmt.setInt(next++, level);
            }
            try (ResultSet rs = stmt.executeQuery()) {
                List<String> items = new ArrayList<>();
                while (rs.next()) {
                    String grp = rs.getString("grp");
                    String groups = (grp == null) ? "" : "\"" + grp.replace(",", "\",\"") + "\"";
                    int credits = rs.getInt("credits");
                    boolean noCredits = rs.wasNull();
                    items.add("{\"code\":" + q(rs.getString("code"))
                            + ",\"title\":" + q(rs.getString("title"))
                            + ",\"credits\":" + (noCredits ? "null" : String.valueOf(credits))
                            + ",\"programme\":" + q(rs.getString("programme"))
                            + ",\"level\":" + rs.getInt("level")
                            + ",\"groups\":[" + groups + "]}");
                }
                send(ex, 200, "[" + String.join(",", items) + "]");
            }
        } catch (SQLException e) {
            dbError(ex, e);
        }
    }

    // GET /api/timetable?reg=CE 251:,CE 271:A,CE 277:B
    // -> {"slots":[...], "clashes":[...]}   (only the student's classes)
    static void timetable(HttpExchange ex) throws IOException {
        String query = ex.getRequestURI().getRawQuery();
        Map<String, String> registered = parseReg(getParam(query, "reg"));

        try {
            List<String> slotJson = new ArrayList<>();
            List<String> clashJson = new ArrayList<>();
            for (String day : DAYS) {
                List<TimetableSlot> mine = mineFor(Main.loadByDay(day), registered);
                for (TimetableSlot s : mine) {
                    slotJson.add("{\"course\":" + q(s.courseCode)
                            + ",\"group\":" + q(s.groupLabel)
                            + ",\"day\":" + q(s.day)
                            + ",\"start\":" + q(s.startTime)
                            + ",\"end\":" + q(s.endTime)
                            + ",\"venue\":" + q(s.venue)
                            + ",\"lecturer\":" + q(s.lecturer) + "}");
                }
                for (String c : ClashDetector.findClashes(mine)) {
                    clashJson.add(q(c));
                }
            }
            send(ex, 200, "{\"slots\":[" + String.join(",", slotJson) + "],\"clashes\":["
                    + String.join(",", clashJson) + "]}");
        } catch (SQLException e) {
            dbError(ex, e);
        }
    }

    // GET /api/plan?reg=...&hours=8&from=17&to=22&free=Friday&focus=CE 273,CE 277
    // -> {"blocks":[{"day":..., "start":"18:00", "end":"19:00", "course":"CE 273"}, ...]}
    static void plan(HttpExchange ex) throws IOException {
        String query = ex.getRequestURI().getRawQuery();
        Map<String, String> registered = parseReg(getParam(query, "reg"));

        int hours = Math.max(0, Math.min(40, intParam(query, "hours", 8)));
        int from = Math.max(0, Math.min(24, intParam(query, "from", 17)));
        int to = Math.max(0, Math.min(24, intParam(query, "to", 22)));
        List<String> free = splitList(getParam(query, "free"));
        List<String> focus = splitList(getParam(query, "focus"));
        if (focus.isEmpty()) {
            focus = new ArrayList<>(new TreeSet<>(registered.keySet()));   // no choice: use every course
        }
        if (focus.isEmpty() || to <= from) {
            send(ex, 200, "{\"blocks\":[]}");
            return;
        }

        try {
            Map<String, List<TimetableSlot>> week = new LinkedHashMap<>();
            for (String day : DAYS) {
                week.put(day, mineFor(Main.loadByDay(day), registered));
            }
            List<String> blockJson = new ArrayList<>();
            for (Planner.StudyBlock b : Planner.planBlocks(week, hours, from * 60, to * 60,
                    new HashSet<>(free), focus)) {
                blockJson.add("{\"day\":" + q(b.day) + ",\"start\":" + q(b.start)
                        + ",\"end\":" + q(b.end) + ",\"course\":" + q(b.course) + "}");
            }
            send(ex, 200, "{\"blocks\":[" + String.join(",", blockJson) + "]}");
        } catch (SQLException e) {
            dbError(ex, e);
        }
    }

    // The JSON the browser needs after signing in: the profile, the saved courses and the study settings
    static String studentJson(Students.Profile p, boolean isNew) throws SQLException {
        String reg = Students.loadRegistration(p.id);
        Students.Prefs prefs = Students.loadPreferences(p.id);
        return "{\"student\":{\"username\":" + q(p.username)
                + ",\"programme\":" + q(p.programme) + ",\"level\":" + p.level + "}"
                + ",\"isNew\":" + isNew
                + ",\"registration\":" + q(reg)
                + ",\"preferences\":" + prefsJson(prefs) + "}";
    }

    // POST /api/signup   body: username=..&password=..&programme=CE&level=200
    // Creates a new account (never touches an existing one) and signs it in.
    static void signup(HttpExchange ex) throws IOException {
        if (!requirePost(ex)) return;
        String body = readBody(ex);
        String username = trimmed(getParam(body, "username"));
        String password = getParam(body, "password");
        String programme = getParam(body, "programme");
        int level = intParam(body, "level", 0);

        if (!Students.validUsername(username)) {
            send(ex, 400, error("Username must be 3 to 30 characters: letters, numbers, dot, dash or underscore."));
            return;
        }
        if (!Passwords.valid(password)) {
            send(ex, 400, error("Password must be 8 to 64 characters."));
            return;
        }
        if (!Students.validProgramme(programme)) {
            send(ex, 400, error("Choose a programme."));
            return;
        }
        if (!Students.validLevel(level)) {
            send(ex, 400, error("Choose a level."));
            return;
        }

        try {
            Students.Profile p = null;
            if (Students.findByUsername(username) == null) {
                p = Students.create(username, Passwords.hash(password), programme, level);
            }
            if (p == null) {
                send(ex, 409, error("That username is taken. Choose another one, or sign in."));
                return;
            }
            Sessions.start(ex, p.username);
            send(ex, 200, studentJson(p, true));
        } catch (SQLException e) {
            dbError(ex, e);
        }
    }

    // POST /api/login   body: username=..&password=..
    // Checks the password and signs the student in. It returns their saved courses and study settings.
    static void login(HttpExchange ex) throws IOException {
        if (!requirePost(ex)) return;
        String body = readBody(ex);
        String username = trimmed(getParam(body, "username"));
        String password = getParam(body, "password");

        if (!Students.validUsername(username) || password == null || password.isEmpty()) {
            send(ex, 401, error("Wrong username or password."));
            return;
        }

        try {
            Students.Profile p = Students.findByUsername(username);
            if (p == null) {
                send(ex, 401, error("Wrong username or password."));      // same message: do not reveal which part
                return;
            }
            if (p.passwordHash == null) {
                // an account made before passwords existed: the first sign-in chooses its password
                if (!Passwords.valid(password)) {
                    send(ex, 400, error("This account has no password yet. Type the password you want (8 to 64 characters)."));
                    return;
                }
                Students.setPassword(p.id, Passwords.hash(password));
            } else if (!Passwords.check(password, p.passwordHash)) {
                send(ex, 401, error("Wrong username or password."));
                return;
            }
            Sessions.start(ex, p.username);
            send(ex, 200, studentJson(p, false));
        } catch (SQLException e) {
            dbError(ex, e);
        }
    }

    // POST /api/logout   signs the student out
    static void logout(HttpExchange ex) throws IOException {
        if (!requirePost(ex)) return;
        Sessions.end(ex);
        send(ex, 200, "{\"ok\":true}");
    }

    // GET /api/me   who is signed in? (so a page refresh keeps you signed in)
    static void me(HttpExchange ex) throws IOException {
        String username = Sessions.who(ex);
        try {
            Students.Profile p = (username == null) ? null : Students.findByUsername(username);
            if (p == null) {
                send(ex, 200, "{\"student\":null}");
                return;
            }
            send(ex, 200, studentJson(p, false));
        } catch (SQLException e) {
            dbError(ex, e);
        }
    }

    // POST /api/account   body: programme=CE&level=200
    // The signed-in student changes programme or level. Changing either clears their saved courses.
    static void account(HttpExchange ex) throws IOException {
        if (!requirePost(ex)) return;
        String body = readBody(ex);
        String programme = getParam(body, "programme");
        int level = intParam(body, "level", 0);
        String username = Sessions.who(ex);

        if (username == null) {
            send(ex, 401, error("Please sign in again."));
            return;
        }
        if (!Students.validProgramme(programme) || !Students.validLevel(level)) {
            send(ex, 400, error("Choose a programme and a level."));
            return;
        }

        try {
            Students.Profile p = Students.findByUsername(username);
            if (p == null) {
                send(ex, 401, error("Please sign in again."));
                return;
            }
            if (!p.programme.equals(programme) || p.level != level) {
                Students.changeProgrammeLevel(p.id, programme, level);
                p.programme = programme;
                p.level = level;
            }
            send(ex, 200, studentJson(p, false));
        } catch (SQLException e) {
            dbError(ex, e);
        }
    }

    // POST /api/delete   body: password=..
    // Deletes the signed-in student's account and everything saved for it. The password must be typed again.
    static void deleteAccount(HttpExchange ex) throws IOException {
        if (!requirePost(ex)) return;
        String password = getParam(readBody(ex), "password");
        String username = Sessions.who(ex);

        if (username == null) {
            send(ex, 401, error("Please sign in again."));
            return;
        }
        try {
            Students.Profile p = Students.findByUsername(username);
            if (p == null || p.passwordHash == null || password == null
                    || !Passwords.check(password, p.passwordHash)) {
                send(ex, 401, error("Wrong password."));
                return;
            }
            Students.delete(p.id);
            Sessions.end(ex);
            send(ex, 200, "{\"deleted\":true}");
        } catch (SQLException e) {
            dbError(ex, e);
        }
    }

    // POST /api/registration   body: reg=CE 251:,CE 271:A
    // Saves the signed-in student's chosen courses and groups (replacing the old list).
    static void registration(HttpExchange ex) throws IOException {
        if (!requirePost(ex)) return;
        String body = readBody(ex);
        String username = Sessions.who(ex);
        Map<String, String> registered = parseReg(getParam(body, "reg"));

        if (registered.size() > 40) {
            send(ex, 400, error("Too many courses."));
            return;
        }
        for (Map.Entry<String, String> e : registered.entrySet()) {
            if (!Students.validCourseCode(e.getKey()) || !Students.validGroup(e.getValue())) {
                send(ex, 400, error("Bad course or group: " + e.getKey()));
                return;
            }
        }

        try {
            int id = (username == null) ? -1 : Students.findId(username);
            if (id < 0) {
                send(ex, 401, error("Please sign in again."));
                return;
            }
            Students.saveRegistration(id, registered);
            send(ex, 200, "{\"saved\":" + registered.size() + "}");
        } catch (SQLException e) {
            dbError(ex, e);
        }
    }

    // POST /api/preferences   body: hours=8&when=17-22&free=Friday&focus=CE 273,CE 277
    static void preferences(HttpExchange ex) throws IOException {
        if (!requirePost(ex)) return;
        String body = readBody(ex);
        String username = Sessions.who(ex);

        Students.Prefs p = new Students.Prefs();
        p.hours = intParam(body, "hours", 0);
        p.when = getParam(body, "when");
        List<String> free = splitList(getParam(body, "free"));
        List<String> focus = splitList(getParam(body, "focus"));
        p.free = String.join(",", free);
        p.focus = String.join(",", focus);

        if (p.hours < 1 || p.hours > 40 || !Students.validWindow(p.when)
                || !Students.validDays(free) || focus.size() > 20) {
            send(ex, 400, error("Those study settings are not valid."));
            return;
        }
        for (String code : focus) {
            if (!Students.validCourseCode(code)) {
                send(ex, 400, error("Bad course: " + code));
                return;
            }
        }

        try {
            int id = (username == null) ? -1 : Students.findId(username);
            if (id < 0) {
                send(ex, 401, error("Please sign in again."));
                return;
            }
            Students.savePreferences(id, p);
            send(ex, 200, "{\"saved\":true}");
        } catch (SQLException e) {
            dbError(ex, e);
        }
    }

    static String prefsJson(Students.Prefs p) {
        if (p == null) return "null";
        return "{\"hours\":" + p.hours + ",\"when\":" + q(p.when)
                + ",\"free\":" + q(p.free) + ",\"focus\":" + q(p.focus) + "}";
    }

    static boolean requirePost(HttpExchange ex) throws IOException {
        if ("POST".equals(ex.getRequestMethod())) {
            return true;
        }
        send(ex, 405, error("Use POST."));
        return false;
    }

    // reads the form data the browser sent (at most 20,000 bytes)
    static String readBody(HttpExchange ex) throws IOException {
        return new String(ex.getRequestBody().readNBytes(20_000), StandardCharsets.UTF_8);
    }

    static String trimmed(String s) {
        return s == null ? null : s.trim();
    }

    static String error(String message) {
        return "{\"error\":" + q(message) + "}";
    }

    // The details go to the Run window; the browser only gets a short message
    static void dbError(HttpExchange ex, SQLException e) throws IOException {
        e.printStackTrace();
        send(ex, 500, error("Database error. Check the server's Run window for details."));
    }

    // The student's classes. A course saved with group "AB" (Both) keeps the A and the B classes.
    static List<TimetableSlot> mineFor(List<TimetableSlot> all, Map<String, String> registered) {
        Map<String, String> asA = new HashMap<>();
        Map<String, String> asB = new HashMap<>();
        boolean anyBoth = false;
        for (Map.Entry<String, String> e : registered.entrySet()) {
            if ("AB".equals(e.getValue())) {
                asA.put(e.getKey(), "A");
                asB.put(e.getKey(), "B");
                anyBoth = true;
            } else {
                asA.put(e.getKey(), e.getValue());
                asB.put(e.getKey(), e.getValue());
            }
        }
        List<TimetableSlot> mine = new ArrayList<>(StudentFilter.filter(all, asA));
        if (anyBoth) {
            for (TimetableSlot slot : StudentFilter.filter(all, asB)) {
                if (!mine.contains(slot)) mine.add(slot);
            }
        }
        return mine;
    }

    // "CE 251:,CE 271:A" -> {"CE 251": "", "CE 271": "A"}
    static Map<String, String> parseReg(String reg) {
        Map<String, String> registered = new HashMap<>();
        if (reg != null && !reg.isEmpty()) {
            for (String part : reg.split(",")) {
                String[] pair = part.split(":", -1);
                registered.put(pair[0].trim(), pair.length > 1 ? pair[1].trim() : "");
            }
        }
        return registered;
    }

    // "a,b,c" -> [a, b, c]  (empty or missing -> empty list)
    static List<String> splitList(String text) {
        List<String> items = new ArrayList<>();
        if (text != null) {
            for (String part : text.split(",")) {
                if (!part.trim().isEmpty()) {
                    items.add(part.trim());
                }
            }
        }
        return items;
    }

    static int intParam(String rawQuery, String name, int fallback) {
        try {
            return Integer.parseInt(getParam(rawQuery, name).trim());
        } catch (Exception e) {
            return fallback;                     // missing or not a number
        }
    }

    // finds name=value in a raw query string and decodes it (%20 -> space)
    static String getParam(String rawQuery, String name) {
        if (rawQuery == null) return null;
        for (String pair : rawQuery.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0 && pair.substring(0, eq).equals(name)) {
                return URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8);
            }
        }
        return null;
    }

    // turns text into a JSON string, or null
    static String q(String s) {
        if (s == null) return "null";
        return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }

    static void send(HttpExchange ex, int status, String json) throws IOException {
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json; charset=utf-8");
        ex.getResponseHeaders().add("Cache-Control", "no-store");      // answers about a student are never reused
        ex.sendResponseHeaders(status, bytes.length);
        try (OutputStream os = ex.getResponseBody()) {
            os.write(bytes);
        }
    }
}
