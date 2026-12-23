package re.altered.provider;

import org.keycloak.models.ClientModel;
import org.keycloak.models.KeycloakSession;
import org.keycloak.protocol.oidc.refresh.DefaultRefreshTokenProvider;
import org.keycloak.protocol.oidc.refresh.InitialRefreshTokenContext;
import org.keycloak.protocol.oidc.refresh.RefreshTokenContext;
import org.keycloak.representations.RefreshToken;

/**
 * Temporary workaround for Board Game Arena: issues its offline tokens without an expiration.
 *
 * <p>Since Keycloak 26.8.0, offline tokens carry an {@code exp} claim and the token response a
 * non-zero {@code refresh_expires_in}. BGA fails with an SQL error on a non-zero value, which
 * prevents players from linking their account. This restores the pre-26.8.0 response
 * ({@code refresh_expires_in: 0}, no {@code exp}).
 *
 * <p>The server still enforces the realm's Offline Session Idle timeout: only what is announced
 * to the client changes. Tokens keep the id of Keycloak's default provider, which handles
 * refresh and revocation, so this provider can be removed without invalidating them.
 */
public class BgaRefreshTokenProvider extends DefaultRefreshTokenProvider {

    /** Client scope reserved for the BGA client. */
    static final String BGA_CLIENT_SCOPE = "board-game-arena-specific";

    public BgaRefreshTokenProvider(KeycloakSession session) {
        super(session);
    }

    @Override
    public boolean supports(InitialRefreshTokenContext ctx) {
        if (!ctx.offlineTokenRequested()) {
            return false;
        }
        ClientModel client = ctx.clientSessionCtx().getClientSession().getClient();
        return client.getClientScopes(true).containsKey(BGA_CLIENT_SCOPE)
                || client.getClientScopes(false).containsKey(BGA_CLIENT_SCOPE);
    }

    @Override
    public RefreshToken generateRefreshToken(InitialRefreshTokenContext ctx) {
        RefreshToken refreshToken = super.generateRefreshToken(ctx);
        refreshToken.exp(null);
        return refreshToken;
    }

    /** Refresh requests are validated by the default provider. */
    @Override
    public boolean supports(RefreshTokenContext ctx) {
        return false;
    }
}
