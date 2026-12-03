package cn.yingku.anime;

import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509TrustManager;
import java.security.KeyStore;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Some anime sources chain to a root that Windows trusts but the bundled JDK
 * trust store does not ship yet. This keeps certificate validation fully on and
 * simply adds the machine's own trusted roots as a second opinion, so a source
 * that opens in the user's browser also opens here. Nothing is trust-all.
 */
final class AnimeTls {
    private static final SSLContext CONTEXT = build();

    private AnimeTls() {}

    static SSLContext context() { return CONTEXT; }

    private static SSLContext build() {
        try {
            List<X509TrustManager> managers = new ArrayList<>(managersOf(null));
            try {
                KeyStore windows = KeyStore.getInstance("Windows-ROOT");
                windows.load(null, null);
                managers.addAll(managersOf(windows));
            } catch (Exception ignored) {
                // Not Windows, or the store is unavailable: JDK roots alone.
            }
            SSLContext context = SSLContext.getInstance("TLS");
            context.init(null, new TrustManager[]{new Composite(managers)}, null);
            return context;
        } catch (Exception e) {
            try { return SSLContext.getDefault(); } catch (Exception fatal) { throw new IllegalStateException(fatal); }
        }
    }

    private static List<X509TrustManager> managersOf(KeyStore store) throws Exception {
        TrustManagerFactory factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        factory.init(store);
        List<X509TrustManager> out = new ArrayList<>();
        for (TrustManager manager : factory.getTrustManagers()) {
            if (manager instanceof X509TrustManager x509) out.add(x509);
        }
        return out;
    }

    private static final class Composite implements X509TrustManager {
        private final List<X509TrustManager> delegates;

        Composite(List<X509TrustManager> delegates) { this.delegates = delegates; }

        @Override public void checkClientTrusted(X509Certificate[] chain, String authType) throws CertificateException {
            check(chain, authType, true);
        }

        @Override public void checkServerTrusted(X509Certificate[] chain, String authType) throws CertificateException {
            check(chain, authType, false);
        }

        private void check(X509Certificate[] chain, String authType, boolean client) throws CertificateException {
            CertificateException last = null;
            for (X509TrustManager delegate : delegates) {
                try {
                    if (client) delegate.checkClientTrusted(chain, authType);
                    else delegate.checkServerTrusted(chain, authType);
                    return;
                } catch (CertificateException e) {
                    last = e;
                }
            }
            throw last == null ? new CertificateException("没有可用的证书信任源") : last;
        }

        @Override public X509Certificate[] getAcceptedIssuers() {
            List<X509Certificate> all = new ArrayList<>();
            for (X509TrustManager delegate : delegates) all.addAll(Arrays.asList(delegate.getAcceptedIssuers()));
            return all.toArray(new X509Certificate[0]);
        }
    }
}