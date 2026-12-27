/**
 * A social app's in-app browser (Instagram, Facebook, TikTok, Snapchat, LinkedIn, Pinterest,
 * Threads, LINE, WeChat, an Android WebView). Apple's sign-in popup is blocked there and Google
 * refuses the browser (disallowed_useragent), so email is the way in.
 */
export const isInAppBrowser = (userAgent: string): boolean =>
  /Instagram|FBAN|FBAV|FB_IAB|FBIOS|FB4A|musical_ly|BytedanceWebview|TikTok|Snapchat|LinkedInApp|Pinterest|Barcelona|\bLine\/|MicroMessenger|; wv\)/i.test(userAgent);

export const IN_APP = typeof navigator !== 'undefined' && isInAppBrowser(navigator.userAgent);

const isAndroid = (userAgent: string) => /Android/i.test(userAgent);

/** The browser to send them to, by the name on their phone. */
export const browserName = (userAgent: string): 'Safari' | 'Chrome' => (isAndroid(userAgent) ? 'Chrome' : 'Safari');

/**
 * An address that opens this page in the phone's own browser, or null where there isn't a safe one.
 * iPhone: Safari's own scheme (iOS 17 and later; an older one does nothing). Android: an intent, only
 * in the Meta apps, which pass it on: elsewhere it can replace the page with an error.
 */
export function browserUrl(userAgent: string, href: string): string | null {
  const url = new URL(href);
  if (url.protocol !== 'https:') return null;
  if (!isAndroid(userAgent)) return `x-safari-${url.href}`;
  if (!/Instagram|FBAN|FBAV|FB_IAB|FB4A|Barcelona/i.test(userAgent)) return null;
  const fallback = encodeURIComponent(url.href);
  return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=https;action=android.intent.action.VIEW;S.browser_fallback_url=${fallback};end`;
}
