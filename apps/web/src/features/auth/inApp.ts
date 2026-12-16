/**
 * A social app's in-app browser (Instagram, Facebook, TikTok, Snapchat, LinkedIn, Pinterest,
 * Threads, LINE, WeChat, an Android WebView). Apple's sign-in popup is blocked there and Google
 * refuses the browser (disallowed_useragent), so email is the way in.
 */
export const isInAppBrowser = (userAgent: string): boolean =>
  /Instagram|FBAN|FBAV|FB_IAB|FBIOS|FB4A|musical_ly|BytedanceWebview|TikTok|Snapchat|LinkedInApp|Pinterest|Barcelona|\bLine\/|MicroMessenger|; wv\)/i.test(userAgent);

export const IN_APP = typeof navigator !== 'undefined' && isInAppBrowser(navigator.userAgent);
