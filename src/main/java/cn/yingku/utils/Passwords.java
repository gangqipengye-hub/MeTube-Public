package cn.yingku.utils;

import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.security.*;
import java.util.*;

public final class Passwords {
    private static final int ITERATIONS=210000;
    public static String hash(String password){byte[] salt=new byte[16];new SecureRandom().nextBytes(salt);return "pbkdf2$"+ITERATIONS+"$"+Base64.getEncoder().encodeToString(salt)+"$"+Base64.getEncoder().encodeToString(derive(password,salt,ITERATIONS));}
    public static boolean matches(String password,String encoded){try{String[] p=encoded.split("\\$");if(p.length!=4||!p[0].equals("pbkdf2"))return false;return MessageDigest.isEqual(Base64.getDecoder().decode(p[3]),derive(password,Base64.getDecoder().decode(p[2]),Integer.parseInt(p[1])));}catch(Exception e){return false;}}
    private static byte[] derive(String password,byte[] salt,int iterations){try{return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(new PBEKeySpec(password.toCharArray(),salt,iterations,256)).getEncoded();}catch(Exception e){throw new IllegalStateException(e);}}
    private Passwords(){}
}
