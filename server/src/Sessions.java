import com.sun.net.httpserver.HttpExchange;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

// Remembers who is signed in.
// After a correct password the browser gets a long random token in a cookie. On every later
// request the browser sends the cookie back, and we look up whose token it is.
// The tokens live in the server's memory, so restarting the server signs everyone out.
public class Sessions {

    static final String COOKIE = "classcue_session";
    static final long LIFETIME_SECONDS = 7 * 24 * 60 * 60;       // one week

    private static class Session {
        String username;
        long expiresAt;          // milliseconds since 1970
    }

    private static final Map<String, Session> ACTIVE = new ConcurrentHashMap<>();
    private static final SecureRandom RANDOM = new SecureRandom();

    // Signs this username in: remembers a new token and tells the browser to keep it
    public static void start(HttpExchange ex, String username) {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        String token = HexFormat.of().formatHex(bytes);

        Session session = new Session();
        session.username = username;
        session.expiresAt = System.currentTimeMillis() + LIFETIME_SECONDS * 1000;
        ACTIVE.put(token, session);

        // HttpOnly: page scripts cannot read it. SameSite=Lax: other websites cannot make the browser send it.
        ex.getResponseHeaders().add("Set-Cookie",
                COOKIE + "=" + token + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + LIFETIME_SECONDS);
    }

    // The username that is signed in on this request, or null
    public static String who(HttpExchange ex) {
        String token = tokenOf(ex);
        if (token == null) return null;
        Session session = ACTIVE.get(token);
        if (session == null) return null;
        if (session.expiresAt < System.currentTimeMillis()) {
            ACTIVE.remove(token);
            return null;
        }
        return session.username;
    }

    // Signs out: forgets the token and tells the browser to delete the cookie
    public static void end(HttpExchange ex) {
        String token = tokenOf(ex);
        if (token != null) ACTIVE.remove(token);
        ex.getResponseHeaders().add("Set-Cookie", COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
    }

    // Finds our cookie in the "Cookie: a=1; classcue_session=abc" header
    private static String tokenOf(HttpExchange ex) {
        String header = ex.getRequestHeaders().getFirst("Cookie");
        if (header == null) return null;
        for (String part : header.split(";")) {
            String pair = part.trim();
            if (pair.startsWith(COOKIE + "=")) {
                return pair.substring(COOKIE.length() + 1);
            }
        }
        return null;
    }
}
