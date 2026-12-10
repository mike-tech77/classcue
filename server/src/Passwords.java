import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

// Turns a password into a "hash" we can store, and checks a typed password against a stored hash.
// We never store the password itself. If the database were leaked, the hashes cannot be turned back into passwords.
public class Passwords {

    static final int ITERATIONS = 600_000;   // how many times the scrambling is repeated (makes guessing slow)
    static final int SALT_BYTES = 16;        // random extra bytes, so two equal passwords give different hashes
    static final int HASH_BITS = 256;

    // A password must be 8 to 64 characters
    public static boolean valid(String password) {
        return password != null && password.length() >= 8 && password.length() <= 64;
    }

    // Returns "iterations:salt:hash" (salt and hash written as Base64 text)
    public static String hash(String password) {
        byte[] salt = new byte[SALT_BYTES];
        new SecureRandom().nextBytes(salt);
        byte[] hash = derive(password, salt, ITERATIONS);
        return ITERATIONS + ":" + toText(salt) + ":" + toText(hash);
    }

    // True if this password gives the same hash as the stored one
    public static boolean check(String password, String stored) {
        try {
            String[] parts = stored.split(":");
            int iterations = Integer.parseInt(parts[0]);
            byte[] salt = Base64.getDecoder().decode(parts[1]);
            byte[] expected = Base64.getDecoder().decode(parts[2]);
            byte[] actual = derive(password, salt, iterations);
            return MessageDigest.isEqual(expected, actual);   // compares without revealing where they differ
        } catch (Exception e) {
            return false;                                      // a damaged stored value never matches
        }
    }

    private static byte[] derive(String password, byte[] salt, int iterations) {
        try {
            PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), salt, iterations, HASH_BITS);
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        } catch (Exception e) {
            throw new IllegalStateException("Password hashing is not available", e);
        }
    }

    private static String toText(byte[] bytes) {
        return Base64.getEncoder().encodeToString(bytes);
    }
}
