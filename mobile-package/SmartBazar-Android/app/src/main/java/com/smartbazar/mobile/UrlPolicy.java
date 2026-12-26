package com.smartbazar.mobile;

import java.net.URI;
import java.util.Locale;

public final class UrlPolicy {
    private UrlPolicy() {}
    public static String normalize(String value) {
        try {
            URI uri = new URI(value.trim());
            String path = uri.getRawPath();
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null
                    || uri.getRawUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null
                    || !(path == null || path.isEmpty() || path.equals("/")) || uri.getPort() > 65535
                    || uri.getPort() == 0) throw new IllegalArgumentException();
            String host = uri.getHost().toLowerCase(Locale.ROOT);
            return "https://" + host + (uri.getPort() == -1 || uri.getPort() == 443 ? "" : ":" + uri.getPort());
        } catch (Exception e) {
            throw new IllegalArgumentException("Enter your HTTPS website address only, for example https://your-shop.vercel.app");
        }
    }
    public static boolean sameOrigin(String origin, String address) {
        try {
            URI uri = new URI(address);
            return uri.getRawUserInfo() == null && origin.equals(normalize(new URI(uri.getScheme(), null, uri.getHost(), uri.getPort(), "/", null, null).toString()));
        } catch (Exception e) { return false; }
    }
}
