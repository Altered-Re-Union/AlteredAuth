package re.altered.provider;

import org.keycloak.models.KeycloakSession;
import org.keycloak.protocol.oidc.refresh.DefaultRefreshTokenProviderFactory;
import org.keycloak.protocol.oidc.refresh.RefreshTokenProvider;

public class BgaRefreshTokenProviderFactory extends DefaultRefreshTokenProviderFactory {

    public static final String ID = "bga-offline-token";

    @Override
    public RefreshTokenProvider create(KeycloakSession session) {
        return new BgaRefreshTokenProvider(session);
    }

    @Override
    public String getId() {
        return ID;
    }

    /** Ahead of the default provider (order 0), which supports every request. */
    @Override
    public int order() {
        return 10;
    }
}
