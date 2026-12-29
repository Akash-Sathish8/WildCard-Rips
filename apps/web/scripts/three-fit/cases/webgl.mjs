/* global window */
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

// Only rebind the family for development. The shared batch camera, normal
// checks, visibility mask, lighting and renderer stay intact.
export async function withStage(work) {
  const port = Number(process.env.WEB_PORT);
  const browser = await chromium.launch({
    args: ['--single-process', '--no-zygote', '--in-process-gpu',
      '--enable-webgl', '--ignore-gpu-blocklist', '--enable-gpu', '--disable-gpu-compositing',
      '--use-angle=' + (process.env.CASES_ANGLE || 'swiftshader-webgl')]
  });
  const dev = await createServer({
    configFile: false, appType: 'custom', cacheDir: '../../out/vite',
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false },
    plugins: [{
      name: 'cases-batch', enforce: 'pre',
      transform(code, id) {
        if (id.endsWith('/generators/batch.ts')) {
          return code.replace("import { generatorFor } from './index';",
            "import { build } from './cases/index'; const generatorFor = item => host => build(host,item,true);")
            .replace('/three-items/', '/three-items-cases/') + `
            export function view(yaw,pitch) {
              // Extra review poses use a perspective lens. Frame all
              // vertices, including the lid at its stop, in camera space.
              const {item,renderer,scene}=stage;
              item.sync();
              const group=item.group;
              group.updateMatrixWorld(true);
              const center=new THREE.Box3().setFromObject(group,true).getCenter(new THREE.Vector3());
              const camera=new THREE.PerspectiveCamera(22,1,.01,50);
              const axis=new THREE.Vector3(-Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
              camera.position.copy(center).addScaledVector(axis,4);
              camera.lookAt(center);
              camera.updateMatrixWorld();
              const frame=new THREE.Box3(), v=new THREE.Vector3();
              group.traverse(o=>{
                if(!o.isMesh)return;
                const a=o.geometry.attributes.position;
                for(let i=0;i<a.count;i++)frame.expandByPoint(v.fromBufferAttribute(a,i).applyMatrix4(o.matrixWorld).applyMatrix4(camera.matrixWorldInverse));
              });
              const size=frame.getSize(v);
              const d=2.95*size.y+size.z/2;
              camera.position.copy(frame.getCenter(new THREE.Vector3()).applyMatrix4(camera.matrixWorld)).addScaledVector(axis,d);
              camera.aspect=size.x/size.y;
              camera.updateProjectionMatrix();
              renderer.setSize(Math.round(480*camera.aspect),480,false);
              renderer.render(scene,camera);
              return url(renderer.domElement,'image/png');
            }`;
        }
      },
      configureServer(server) {
        server.middlewares.use('/cases-check', (_req, res) => {
          res.setHeader('Content-Type', 'text/html');
          res.end('<!doctype html><style>body{margin:0}</style><title>Case review</title>');
        });
      }
    }]
  });
  try {
    await dev.listen();
    const page = await browser.newPage({ viewport: { width: 390, height: 780 }, hasTouch: true });
    const errors = [];
    page.on('pageerror', err => errors.push(String(err)));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('http://127.0.0.1:' + port + '/cases-check');
    const gpu = await page.evaluate(async () => {
      window.batch = await import('/src/art/three/generators/batch.ts');
      const gl = window.batch.stage.renderer.getContext();
      return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
    });
    console.log(gpu);
    await work(page, gpu);
    await page.evaluate(() => window.batch.stage.dispose());
    if (errors.length) throw Error(errors.slice(0, 3).join('\n'));
  } finally {
    await browser.close();
    await dev.close();
  }
}
