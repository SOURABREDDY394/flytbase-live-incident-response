import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.dirname(here), kit = path.dirname(app), out = path.join(app, 'vercel-dist');
fs.mkdirSync(out, { recursive: true });
fs.cpSync(path.join(app, 'public'), out, { recursive: true });
fs.copyFileSync(path.join(here, 'cloud-transport.js'), path.join(out, 'preview-transport.js'));
fs.copyFileSync(path.join(here, 'validate.js'), path.join(out, 'preview-validate.js'));
fs.copyFileSync(path.join(app, 'public', 'whep.js'), path.join(out, 'live-whep.js'));
fs.copyFileSync(path.join(here, 'video.js'), path.join(out, 'whep.js'));
const index = path.join(out, 'index.html');
fs.writeFileSync(index, fs.readFileSync(index, 'utf8').replace(
  '<script src="/socket.io/socket.io.js"></script>',
  '<script type="module" src="/preview-transport.js"></script>'
));
fs.mkdirSync(path.join(out, 'media'), { recursive: true });
for (let i = 1; i <= 4; i++) {
  fs.copyFileSync(path.join(kit, 'video', 'samples', `sample-${i}.mp4`), path.join(out, 'media', `sample-${i}.mp4`));
}
fs.mkdirSync(path.join(out, 'artifacts'), { recursive: true });
for (const name of ['FlytBase-Design.pdf', 'FlytBase-Walkthrough-Draft.mp4', 'Loom-Walkthrough.txt']) {
  fs.copyFileSync(path.join(app, 'artifacts', name), path.join(out, 'artifacts', name));
}
console.log('Static browser preview built in', out);
