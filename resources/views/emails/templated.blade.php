@php
    $brandName = $brand ?? config('app.name', 'IT Service Desk');
    $initials = collect(explode(' ', trim($brandName)))
        ->filter()
        ->map(fn ($w) => mb_strtoupper(mb_substr($w, 0, 1)))
        ->take(2)
        ->implode('') ?: 'IT';
    // Hidden preheader (inbox preview line). Falls back to the eyebrow/brand.
    $preheader = $eyebrow ? "{$brandName} - {$eyebrow}" : $brandName;
    // In the in-app preview the CTA is illustrative only — render it inert.
    $isPreview = $preview ?? false;
    // How wide the frame is drawn. Set per template by EmailTemplates::widthFor(); every
    // caller resolves it there, so a mail, its preview and its entry in the delivery log
    // are all the same width.
    $frameWidth = (int) ($width ?? \App\Support\EmailTemplates::DEFAULT_WIDTH);
    // Strip default paragraph spacing (inline, so Outlook honours it too) — authors
    // control line breaks with <br> instead of relying on the <p> margin.
    $bodyHtml = preg_replace_callback('/<p(\s[^>]*)?>/i', function ($m) {
        $attrs = $m[1] ?? '';
        if (stripos($attrs, 'style=') !== false) {
            return preg_replace('/style\s*=\s*([\'"])/i', 'style=$1margin:0;', '<p'.$attrs.'>', 1);
        }

        return '<p style="margin:0;"'.$attrs.'>';
    }, (string) ($bodyHtml ?? ''));

    // Logo source: a CID inline attachment when actually sending ($message is present,
    // $logoFile is an absolute path), or a base64 data URI for the in-app preview
    // (browser iframe). Falls back to the text tile when neither is available.
    $logoSrc = null;
    if (isset($message) && ! empty($logoFile ?? null)) {
        $logoSrc = $message->embed($logoFile);
    } elseif (! empty($logoData ?? null)) {
        $logoSrc = $logoData;
    }
@endphp
<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="X-UA-Compatible" content="IE=edge">
    <meta name="color-scheme" content="light only">
    <meta name="supported-color-schemes" content="light only">
    <title>{{ $subjectLine ?? $brandName }}</title>
    <!--[if mso]>
    <noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript>
    <![endif]-->
    <style>
        /* Modern clients only — Outlook ignores <style>; the layout below stands on
           inline styles + table attributes so it stays intact there too. */
        body { margin: 0; padding: 0; width: 100% !important; }
        a { text-decoration: none; }
        @media only screen and (max-width: {{ $frameWidth + 20 }}px) {
            .container { width: 100% !important; }
            .px { padding-left: 22px !important; padding-right: 22px !important; }
        }
    </style>
</head>
<body style="margin:0;padding:0;background-color:#eef2f7;">
    {{-- Hidden preheader --}}
    <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#eef2f7;opacity:0;">{{ $preheader }}</div>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef2f7" style="background-color:#eef2f7;">
        <tr>
            <td align="center" style="padding:32px 12px;">

                {{-- 720 rather than the usual 600: the digest emails carry 5-column tables,
                     and at 600 the ticket number and the column headings broke across two
                     lines. A template may ask for more (EmailTemplates::widthFor). Wider than
                     an Outlook reading pane, which scales the message down to fit rather than
                     clipping it — the table gains more from the room than it loses to that.
                     Narrow screens drop to full width through the .container rule above. --}}
                <!--[if mso]><table role="presentation" width="{{ $frameWidth }}" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
                <table role="presentation" class="container" width="{{ $frameWidth }}" cellpadding="0" cellspacing="0" border="0" style="width:{{ $frameWidth }}px;max-width:{{ $frameWidth }}px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">

                    {{-- Brand header --}}
                    <tr>
                        <td style="padding:2px 8px 16px;">
                            <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                                <tr>
                                    @if (!empty($logoSrc))
                                        <td valign="middle" style="padding:0;"><img src="{{ $logoSrc }}" alt="{{ $brandName }}" height="36" style="display:block;height:36px;max-height:36px;width:auto;border:0;border-radius:9px;" /></td>
                                    @else
                                        <td width="36" height="36" bgcolor="#2563eb" align="center" valign="middle" style="width:36px;height:36px;background-color:#2563eb;border-radius:9px;color:#ffffff;font-family:'Segoe UI',Arial,sans-serif;font-size:15px;font-weight:bold;mso-line-height-rule:exactly;line-height:36px;">{{ $initials }}</td>
                                    @endif
                                    <td style="padding-left:10px;font-family:'Segoe UI',Arial,sans-serif;">
                                        <div style="font-size:15px;font-weight:bold;color:#0f172a;">{{ $brandName }}</div>
                                        @if (!empty($eyebrow))
                                            <div style="font-size:11px;color:#64748b;">📦 {{ $eyebrow }}</div>
                                        @endif
                                    </td>
                                </tr>
                            </table>
                        </td>
                    </tr>

                    {{-- Content card (border for Outlook; radius/shadow for modern) --}}
                    <tr>
                        <td bgcolor="#ffffff" style="background-color:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
                            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                                <tr>
                                    <td bgcolor="#2563eb" height="10" style="background-color:#2563eb;height:10px;line-height:10px;font-size:10px;border-radius:14px 14px 0 0;">&nbsp;</td>
                                </tr>
                                <tr>
                                    <td class="px" style="padding:26px 34px 6px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:23px;color:#334155;mso-line-height-rule:exactly;">
                                        {!! $bodyHtml !!}
                                    </td>
                                </tr>

                                @if (!empty($actionUrl))
                                    <tr>
                                        <td class="px" style="padding:6px 34px 28px;">
                                            {{-- Bulletproof button: VML for Outlook, styled anchor elsewhere --}}
                                            <!--[if mso]>
                                            <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="{{ $actionUrl }}" style="height:44px;v-text-anchor:middle;width:260px;" arcsize="23%" stroke="f" fillcolor="#2563eb">
                                            <w:anchorlock/>
                                            <center style="color:#ffffff;font-family:'Segoe UI',Arial,sans-serif;font-size:14px;font-weight:bold;">{{ $actionLabel ?? \App\Support\EmailTemplates::DEFAULT_ACTION_LABEL }} &rarr;</center>
                                            </v:roundrect>
                                            <![endif]-->
                                            <!--[if !mso]><!-->
                                            <a href="{{ $isPreview ? '#' : $actionUrl }}" style="display:inline-block;background-color:#2563eb;color:#ffffff;font-family:'Segoe UI',Arial,sans-serif;font-size:14.5px;font-weight:bold;line-height:1;padding:14px 26px;border-radius:10px;{{ $isPreview ? 'pointer-events:none;cursor:default;' : '' }}">{{ $actionLabel ?? \App\Support\EmailTemplates::DEFAULT_ACTION_LABEL }} &nbsp;&rarr;</a>
                                            <!--<![endif]-->
                                            <div style="font-family:'Segoe UI',Arial,sans-serif;font-size:12px;color:#94a3b8;padding-top:13px;">🔒 @if ($isPreview) Sample only - in a real email this opens the portal (sign in required). @else You'll be asked to <span style="color:#64748b;font-weight:bold;">sign in</span> to view this in the portal. @endif</div>
                                        </td>
                                    </tr>
                                @endif
                            </table>
                        </td>
                    </tr>

                    {{-- Footer --}}
                    <tr>
                        <td align="center" style="padding:20px 12px 4px;font-family:'Segoe UI',Arial,sans-serif;">
                            <div style="font-size:11.5px;color:#94a3b8;line-height:18px;">{{ $brandName }} &middot; Automated message - please do not reply.</div>
                        </td>
                    </tr>

                </table>
                <!--[if mso]></td></tr></table><![endif]-->

            </td>
        </tr>
    </table>
</body>
</html>
