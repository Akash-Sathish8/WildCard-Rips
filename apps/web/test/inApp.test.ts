import { describe, expect, it } from 'vitest';
import { browserName, browserUrl, isInAppBrowser } from '../src/features/auth/inApp';

const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

describe('in-app browsers (email is the way in there)', () => {
  it('knows the apps a creator post is opened from', () => {
    expect(isInAppBrowser(`${IOS} Instagram 357.0.0.25.101 (iPhone15,2; iOS 18_1; en_US)`)).toBe(true);
    expect(isInAppBrowser(`${IOS} [FBAN/FBIOS;FBAV/489.0.0.0]`)).toBe(true);
    expect(isInAppBrowser(`${IOS} musical_ly_37.5.0 BytedanceWebview/d8a21c6`)).toBe(true);
    expect(isInAppBrowser(`${IOS} Barcelona 359.0.0.32.106 (iPhone15,2; iOS 18_1)`)).toBe(true);
    expect(isInAppBrowser(`${IOS} Safari Line/14.19.0`)).toBe(true);
    expect(isInAppBrowser(`${IOS} MicroMessenger/8.0.50(0x1800323c) NetType/WIFI`)).toBe(true);
    expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36')).toBe(true);
  });

  it('leaves real browsers alone', () => {
    expect(isInAppBrowser(`${IOS.replace('Mobile/15E148', 'Version/18.1 Mobile/15E148 Safari/604.1')}`)).toBe(false);
    expect(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1')).toBe(false);
    expect(isInAppBrowser('Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36')).toBe(false);
    // "Online" or "Pipeline" in a UA is not LINE.
    expect(isInAppBrowser('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15 Pipeline/2')).toBe(false);
  });
});

describe('the way out to the phone’s own browser', () => {
  const PAGE = 'https://ripwildcard.com/packs/ace?utm_source=creator';
  const DROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

  it('names the browser on that phone', () => {
    expect(browserName(`${IOS} Instagram 357.0`)).toBe('Safari');
    expect(browserName(`${DROID} Instagram 357.0`)).toBe('Chrome');
  });

  it('keeps the page and the creator’s tag', () => {
    expect(browserUrl(`${IOS} Instagram 357.0`, PAGE)).toBe(`x-safari-${PAGE}`);
    const intent = browserUrl(`${DROID} Instagram 357.0`, PAGE)!;
    expect(intent.startsWith('intent://ripwildcard.com/packs/ace?utm_source=creator#Intent;scheme=https;')).toBe(true);
    expect(intent).toContain(encodeURIComponent(PAGE));
  });

  it('never risks an error page where an intent isn’t passed on, and only for https', () => {
    expect(browserUrl(`${DROID} BytedanceWebview/1`, PAGE)).toBeNull();
    expect(browserUrl(`${IOS} Instagram 357.0`, 'http://localhost:5173/packs')).toBeNull();
  });
});
