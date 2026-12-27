<!DOCTYPE html>
<html lang="${(locale.language)!'en'}" dir="${(ltr!true)?then('ltr','rtl')}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${msg("alteredEmailVerificationTitle")}</title>
  <!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
  <style>
    body { margin: 0; padding: 0; background-color: #080c17; font-family: 'Inter', Arial, sans-serif; color: #e2e8f0; }
    table { border-collapse: collapse; }
    a { color: #00c2d4; }
    .wrapper { width: 100%; background-color: #080c17; padding: 40px 0; }
    .container { max-width: 520px; margin: 0 auto; background-color: #0e1525; border: 1px solid #1e2d45; border-radius: 16px; overflow: hidden; }
    .header { text-align: center; padding: 36px 40px 24px; border-bottom: 1px solid #1e2d45; }
    .header img { width: 60px; height: 60px; }
    .header h1 { margin: 16px 0 0; font-size: 20px; font-weight: 600; color: #e2e8f0; letter-spacing: 0.01em; }
    .header p { margin: 6px 0 0; font-size: 13px; color: #8899aa; }
    .body { padding: 32px 40px; }
    .body p { font-size: 15px; line-height: 1.7; color: #c8d8e8; margin: 0 0 16px; }
    .btn-wrap { text-align: center; margin: 28px 0; }
    .btn { display: inline-block; padding: 13px 36px; background: linear-gradient(135deg, #00c2d4, #0097a7); border-radius: 8px; color: #080c17 !important; font-size: 15px; font-weight: 600; text-decoration: none; letter-spacing: 0.02em; }
    .divider { height: 1px; background: #1e2d45; margin: 24px 0; }
    .fallback { font-size: 12px; color: #8899aa; word-break: break-all; }
    .fallback a { color: #8899aa; }
    .footer { text-align: center; padding: 20px 40px 28px; }
    .footer p { font-size: 12px; color: #4a5f78; margin: 0; line-height: 1.6; }
  </style>
</head>
<body>
<div class="wrapper">
  <table class="container" width="520" align="center" cellpadding="0" cellspacing="0">
    <tr>
      <td class="header">
        <#if url?? && url.resourcesUrl??>
          <img src="${url.resourcesUrl}/img/logo.png" alt="Altered Re:Union" onerror="this.style.display='none'">
        </#if>
        <h1>Altered Re:Union</h1>
        <p>${msg("alteredEmailVerificationSubtitle")}</p>
      </td>
    </tr>
    <tr>
      <td class="body">
        <p>${msg("alteredEmailGreeting")}</p>
        <p>${msg("alteredEmailVerificationIntro")}</p>
        <div class="btn-wrap">
          <a class="btn" href="${link}">${msg("alteredEmailVerificationButton")}</a>
        </div>
        <div class="divider"></div>
        <p class="fallback">${msg("alteredEmailFallback")}<br>
          <a href="${link}">${link}</a>
        </p>
        <p class="fallback" style="margin-top:12px;">${msg("alteredEmailLinkExpiration", linkExpirationFormatter(linkExpiration))}</p>
      </td>
    </tr>
    <tr>
      <td class="footer">
        <p>${kcSanitize(msg("alteredEmailVerificationFooterReason"))?no_esc}<br>
        ${msg("alteredEmailVerificationFooterIgnore")}</p>
      </td>
    </tr>
  </table>
</div>
</body>
</html>
