import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLIntegrityConstraintViolationException;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

// Everything about a student's profile, saved courses and study settings.
// The check methods (valid...) never touch the database, so they are easy to test.
public class Students {

    public static class Profile {
        public int id;
        public String username;
        public String programme;   // "CE" or "DS"
        public int level;          // 100, 200, 300 or 400
        public String passwordHash;   // the stored hash (null for accounts made before passwords)
    }

    public static class Prefs {
        public int hours;
        public String when;        // "6-12", "12-17" or "17-22"
        public String free;        // "Friday,Monday"
        public String focus;       // "CE 273,CE 277"
    }

    // ---------- checks on what the browser sends us ----------

    static final Pattern USERNAME = Pattern.compile("^[A-Za-z0-9._-]{3,30}$");
    static final Pattern COURSE_CODE = Pattern.compile("^[A-Z]{2} \\d{3}$");
    static final List<String> WINDOWS = List.of("6-12", "12-17", "17-22");
    static final List<String> DAYS = List.of("Monday", "Tuesday", "Wednesday", "Thursday", "Friday");

    public static boolean validUsername(String s) {
        return s != null && USERNAME.matcher(s).matches();
    }

    public static boolean validProgramme(String s) {
        return "CE".equals(s) || "DS".equals(s);
    }

    public static boolean validLevel(int level) {
        return level == 100 || level == 200 || level == 300 || level == 400;
    }

    public static boolean validCourseCode(String s) {
        return s != null && COURSE_CODE.matcher(s).matches();
    }

    public static boolean validGroup(String s) {
        return "".equals(s) || "A".equals(s) || "B".equals(s) || "AB".equals(s);   // AB = both groups
    }

    public static boolean validWindow(String s) {
        return WINDOWS.contains(s);
    }

    public static boolean validDays(List<String> days) {
        return DAYS.containsAll(days);
    }

    // ---------- profile ----------

    // Finds a student by username (MySQL ignores capital letters here, so Mike and mike are the same).
    // Returns null if there is no such student.
    public static Profile findByUsername(String username) throws SQLException {
        String sql = "SELECT id, username, password_hash, programme, level FROM students WHERE username = ?";
        try (Connection conn = Db.connect();
             PreparedStatement stmt = conn.prepareStatement(sql)) {
            stmt.setString(1, username);
            try (ResultSet rs = stmt.executeQuery()) {
                if (!rs.next()) {
                    return null;
                }
                Profile p = new Profile();
                p.id = rs.getInt("id");
                p.username = rs.getString("username");
                p.passwordHash = rs.getString("password_hash");
                p.programme = rs.getString("programme");
                p.level = rs.getInt("level");
                return p;
            }
        }
    }

    // Creates a student. Returns null if that username is already taken.
    public static Profile create(String username, String passwordHash, String programme, int level)
            throws SQLException {
        String sql = "INSERT INTO students (username, password_hash, programme, level) VALUES (?, ?, ?, ?)";
        try (Connection conn = Db.connect();
             PreparedStatement stmt = conn.prepareStatement(sql, Statement.RETURN_GENERATED_KEYS)) {
            stmt.setString(1, username);
            stmt.setString(2, passwordHash);
            stmt.setString(3, programme);
            stmt.setInt(4, level);
            try {
                stmt.executeUpdate();
            } catch (SQLIntegrityConstraintViolationException e) {
                return null;                                   // the username is UNIQUE, so it is taken
            }
            Profile p = new Profile();
            try (ResultSet keys = stmt.getGeneratedKeys()) {
                keys.next();
                p.id = keys.getInt(1);
            }
            p.username = username;
            p.passwordHash = passwordHash;
            p.programme = programme;
            p.level = level;
            return p;
        }
    }

    // Saves a new password hash (used when an old account without a password signs in for the first time)
    public static void setPassword(int id, String passwordHash) throws SQLException {
        try (Connection conn = Db.connect();
             PreparedStatement stmt = conn.prepareStatement("UPDATE students SET password_hash = ? WHERE id = ?")) {
            stmt.setString(1, passwordHash);
            stmt.setInt(2, id);
            stmt.executeUpdate();
        }
    }

    // Moves the student to another programme or level. Their saved courses belong to the old one, so they are cleared.
    public static void changeProgrammeLevel(int id, String programme, int level) throws SQLException {
        try (Connection conn = Db.connect()) {
            updateProfile(conn, id, programme, level);
        }
    }

    // Deletes the student. The saved courses and study settings go with them (ON DELETE CASCADE).
    public static void delete(int id) throws SQLException {
        try (Connection conn = Db.connect();
             PreparedStatement stmt = conn.prepareStatement("DELETE FROM students WHERE id = ?")) {
            stmt.setInt(1, id);
            stmt.executeUpdate();
        }
    }

    private static void updateProfile(Connection conn, int id, String programme, int level) throws SQLException {
        try (PreparedStatement stmt = conn.prepareStatement(
                "UPDATE students SET programme = ?, level = ? WHERE id = ?")) {
            stmt.setString(1, programme);
            stmt.setInt(2, level);
            stmt.setInt(3, id);
            stmt.executeUpdate();
        }
        try (PreparedStatement stmt = conn.prepareStatement("DELETE FROM registrations WHERE student_id = ?")) {
            stmt.setInt(1, id);
            stmt.executeUpdate();
        }
    }

    // Returns the student's id, or -1 if there is no such username
    public static int findId(String username) throws SQLException {
        try (Connection conn = Db.connect();
             PreparedStatement stmt = conn.prepareStatement("SELECT id FROM students WHERE username = ?")) {
            stmt.setString(1, username);
            try (ResultSet rs = stmt.executeQuery()) {
                return rs.next() ? rs.getInt("id") : -1;
            }
        }
    }

    // ---------- saved courses ----------

    // Returns "CE 251:,CE 271:A" or null if the student has saved nothing yet
    public static String loadRegistration(int studentId) throws SQLException {
        String sql = "SELECT course_code, group_label FROM registrations "
                + "WHERE student_id = ? ORDER BY course_code";
        List<String> parts = new ArrayList<>();
        try (Connection conn = Db.connect();
             PreparedStatement stmt = conn.prepareStatement(sql)) {
            stmt.setInt(1, studentId);
            try (ResultSet rs = stmt.executeQuery()) {
                while (rs.next()) {
                    parts.add(rs.getString("course_code") + ":" + rs.getString("group_label"));
                }
            }
        }
        return parts.isEmpty() ? null : String.join(",", parts);
    }

    // Replaces the student's saved courses with this list (all or nothing)
    public static void saveRegistration(int studentId, Map<String, String> registered) throws SQLException {
        try (Connection conn = Db.connect()) {
            conn.setAutoCommit(false);
            try {
                try (PreparedStatement del = conn.prepareStatement(
                        "DELETE FROM registrations WHERE student_id = ?")) {
                    del.setInt(1, studentId);
                    del.executeUpdate();
                }
                try (PreparedStatement ins = conn.prepareStatement(
                        "INSERT INTO registrations (student_id, course_code, group_label) VALUES (?, ?, ?)")) {
                    for (Map.Entry<String, String> e : registered.entrySet()) {
                        ins.setInt(1, studentId);
                        ins.setString(2, e.getKey());
                        ins.setString(3, e.getValue());
                        ins.executeUpdate();
                    }
                }
                conn.commit();
            } catch (SQLException e) {
                conn.rollback();
                throw e;
            }
        }
    }

    // ---------- saved study settings ----------

    public static Prefs loadPreferences(int studentId) throws SQLException {
        String sql = "SELECT weekly_hours, time_window, free_days, focus_courses "
                + "FROM preferences WHERE student_id = ?";
        try (Connection conn = Db.connect();
             PreparedStatement stmt = conn.prepareStatement(sql)) {
            stmt.setInt(1, studentId);
            try (ResultSet rs = stmt.executeQuery()) {
                if (!rs.next()) {
                    return null;
                }
                Prefs p = new Prefs();
                p.hours = rs.getInt("weekly_hours");
                p.when = rs.getString("time_window");
                p.free = rs.getString("free_days");
                p.focus = rs.getString("focus_courses");
                return p;
            }
        }
    }

    public static void savePreferences(int studentId, Prefs p) throws SQLException {
        try (Connection conn = Db.connect()) {
            conn.setAutoCommit(false);
            try {
                try (PreparedStatement del = conn.prepareStatement(
                        "DELETE FROM preferences WHERE student_id = ?")) {
                    del.setInt(1, studentId);
                    del.executeUpdate();
                }
                try (PreparedStatement ins = conn.prepareStatement(
                        "INSERT INTO preferences (student_id, weekly_hours, time_window, free_days, focus_courses) "
                                + "VALUES (?, ?, ?, ?, ?)")) {
                    ins.setInt(1, studentId);
                    ins.setInt(2, p.hours);
                    ins.setString(3, p.when);
                    ins.setString(4, p.free);
                    ins.setString(5, p.focus);
                    ins.executeUpdate();
                }
                conn.commit();
            } catch (SQLException e) {
                conn.rollback();
                throw e;
            }
        }
    }
}
