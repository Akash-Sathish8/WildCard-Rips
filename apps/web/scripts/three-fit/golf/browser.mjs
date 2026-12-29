import { chromium } from '@playwright/test';

export async function launch() {
  if (!process.argv.includes('--gpu')) {
    return chromium.launch({ args: ['--single-process', '--no-zygote', '--in-process-gpu', '--enable-webgl', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=swiftshader-webgl', '--disable-gpu-compositing'] });
  }
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=metal'] });
  try {
    const page = await browser.newPage();
    const renderer = await page.evaluate(() => {
      const gl = globalThis.document.createElement('canvas').getContext('webgl2');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      return info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
    });
    await page.close();
    if (!renderer || /swiftshader|llvmpipe|software/i.test(renderer)) throw Error('Hardware WebGL unavailable');
    console.log('GPU renderer', renderer);
    return browser;
  } catch (error) {
    await browser.close();
    throw error;
  }
}
