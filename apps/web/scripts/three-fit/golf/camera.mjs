// Inject only camera setup into the shared snap function. The same lens
// renders the lit view and both validation masks. Inspection views use
// the standard batch angles relative to the straight model.
export function withCamera(code) {
  const setup = `
    if (solution?.scale) {
      const {yaw,pitch,roll,scale,focal,x,y}=solution;
      lens.rotation.set(-pitch,yaw,roll,'YXZ');
      lens.position.set(0,0,size.y*focal/scale).applyQuaternion(lens.quaternion).add(at);
      lens.near=size.y*0.1;
      lens.far=size.y*(focal/scale+2);
      lens.fov=360/Math.PI*Math.atan(0.52/focal);
      lens.setViewOffset(w,h,-x*h/1.04,y*h/1.04,w,h);
    } else if (solution) {
      const { yaw, width, depth, ridge, aspect, horizon, focal } = solution;
      const unit = size.y;
      const right = new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw));
      const back = new THREE.Vector3(Math.sin(yaw),0,Math.cos(yaw));
      const origin = at.clone().add(new THREE.Vector3(Math.sign(yaw)*width/2, 0.5-horizon, depth/2).multiplyScalar(unit));
      origin.addScaledVector(right, unit*(aspect/2-ridge));
      lens.position.copy(origin).addScaledVector(back, focal*unit);
      lens.lookAt(origin);
      lens.near = unit*focal*0.1;
      lens.far = unit*(focal+width+depth+1);
      lens.fov = 360/Math.PI*Math.atan(0.52/focal);
      lens.setViewOffset(w,h,0,(0.5-horizon)*h/1.04,w,h);
    }
  `;
  return code.replace("from './index'", "from './golf/index'")
    .replace('/three-items/', '/three-items-golf/')
    .replace('const b = snap(-0.62, 0.24, false);', 'const b = snap(-0.62, 0.24, false); const other = snap(0.78, 0.16, false);')
    .replace('side: url(b.canvas,', "other: url(other.canvas,'image/webp'), side: url(b.canvas,")
    .replace('alone: boolean)', 'alone: boolean, solution?: any)')
    .replace('snap(0, 0, true)', 'snap(0, 0, true, item.model?.camera ?? item.model?.prism)')
    .replace('const wide = alone ?', 'const wide = solution ? solution.aspect*size.y : alone ?')
    .replace('  const d = (tall', '  lens.clearViewOffset(); lens.fov=0.8;\n  const d = (tall')
    .replace('  lens.lookAt(at);', '  lens.lookAt(at);' + setup);
}
