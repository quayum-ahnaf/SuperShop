package com.smartbazar.mobile;

import org.junit.Test;
import static org.junit.Assert.*;

public class UrlPolicyTest {
    @Test public void normalizesSharedWebsite() {
        assertEquals("https://shop.vercel.app", UrlPolicy.normalize(" https://SHOP.vercel.app/ "));
        assertEquals("https://shop.vercel.app", UrlPolicy.normalize("https://shop.vercel.app:443"));
    }
    @Test public void rejectsCredentialsInsecureSchemesAndPaths() {
        for (String value : new String[]{"http://shop.com", "file:///etc/data", "https://user:secret@shop.com", "https://shop.com/api", "https://shop.com/?key=secret", "https://shop.com/#x", "https://shop.com:99999"}) {
            assertThrows(IllegalArgumentException.class, () -> UrlPolicy.normalize(value));
        }
    }
    @Test public void distinguishesOtherOrigins() {
        assertTrue(UrlPolicy.sameOrigin("https://shop.com", "https://shop.com/api/state"));
        assertFalse(UrlPolicy.sameOrigin("https://shop.com", "https://shop.com.evil.test/"));
        assertFalse(UrlPolicy.sameOrigin("https://shop.com", "https://shop.com:444/"));
        assertFalse(UrlPolicy.sameOrigin("https://shop.com", "http://shop.com/"));
        assertFalse(UrlPolicy.sameOrigin("https://shop.com", "https://user@shop.com/"));
    }
}
