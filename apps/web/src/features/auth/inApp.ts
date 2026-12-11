/**
 * A social app's in-app browser (Instagram, Facebook, TikTok, Snapchat, LinkedIn, Pinterest, an
 * Android WebView). Apple's sign-in popup is blocked there and Google refuses the browser
 * (disallowed_useragent), so email is the way in.
 */
export const IN_APP =
  typeof navigator !== 'undefined' &&
  /Instagram|FBAN|FBAV|FB_IAB|FBIOS|FB4A|musical_ly|BytedanceWebview|TikTok|Snapchat|LinkedInApp|Pinterest|; wv\)/i.test(navigator.userAgent);
