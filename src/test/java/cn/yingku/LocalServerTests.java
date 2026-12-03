package cn.yingku;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class LocalServerTests {
    @Test void defaultPortIsStable() {
        assertEquals(8080, LocalServer.resolvePort(null));
        assertEquals(8080, LocalServer.resolvePort(" "));
    }
    @Test void acceptsValidConfiguredPort() {
        assertEquals(9234, LocalServer.resolvePort("9234"));
        assertEquals(1, LocalServer.resolvePort("1"));
        assertEquals(65535, LocalServer.resolvePort("65535"));
    }
    @Test void rejectsMalformedAndOutOfRangePorts() {
        for (String value : new String[]{"zero", "0", "-1", "65536", "8080x"}) {
            assertThrows(IllegalArgumentException.class, () -> LocalServer.resolvePort(value), value);
        }
    }
    @Test void classifiesPortConfigurationAndInitializationFailures() {
        assertTrue(LocalServer.startupDiagnostic(new IllegalStateException("Address already in use")).contains("port is unavailable"));
        assertTrue(LocalServer.startupDiagnostic(new IllegalStateException("application.properties unreadable")).contains("configuration"));
        assertTrue(LocalServer.startupDiagnostic(new IllegalStateException("container failed")).contains("initialization failed"));
        assertTrue(LocalServer.startupDiagnostic(null).contains("initialization failed"));
    }
}
