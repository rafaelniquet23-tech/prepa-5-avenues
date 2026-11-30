// Génère les icônes (PWA, iPhone, tablette) à partir d'un dessin SVG, avec Electron (hors écran).
// Usage : tablette/node_modules/.bin/electron scripts/icones.cjs
const { app, BrowserWindow } = require("electron");
const fs = require("fs"), path = require("path");
const OUT = path.join(__dirname, "..", "icones");
const dessin = (fond, marge) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  ${fond ? `<rect width="512" height="512" fill="#14624a"/>` : `<rect width="512" height="512" rx="110" fill="#14624a"/>`}
  <g transform="translate(256 256) scale(${marge}) translate(-256 -256)">
    <rect x="150" y="110" width="212" height="292" rx="26" fill="#fff"/>
    <rect x="205" y="86" width="102" height="52" rx="16" fill="#f4f3ef" stroke="#14624a" stroke-width="10"/>
    <path d="M190 210 l22 22 l40 -44" fill="none" stroke="#14624a" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="270" y="200" width="62" height="20" rx="10" fill="#14624a"/>
    <path d="M190 300 l22 22 l40 -44" fill="none" stroke="#14624a" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="270" y="290" width="62" height="20" rx="10" fill="#14624a"/>
  </g></svg>`;
const badge = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><path d="M22 50 l16 16 l36 -38" fill="none" stroke="#fff" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const cibles = [["icone-180.png", 180, dessin(true, 1)], ["icone-192.png", 192, dessin(false, 1)], ["icone-512.png", 512, dessin(false, 1)],
  ["icone-512-maskable.png", 512, dessin(true, 0.78)], ["badge-96.png", 96, badge], ["icone-tablette-512.png", 512, dessin(false, 1)]];
app.whenReady().then(async () => {
  const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "icones-"));
  const w = new BrowserWindow({ width: 512, height: 512, show: false, transparent: true, frame: false, webPreferences: { offscreen: true, javascript: false } });
  for (const [nom, t, svg] of cibles) {
    const f = path.join(tmp, nom + ".html");
    fs.writeFileSync(f, `<html><body style="margin:0;background:transparent">${svg.replace("<svg ", `<svg width="${t}" height="${t}" `)}</body></html>`);
    w.setContentSize(t, t);
    await w.loadFile(f);
    await new Promise((r) => setTimeout(r, 200));
    const img = await w.webContents.capturePage({ x: 0, y: 0, width: t, height: t });
    fs.writeFileSync(path.join(OUT, nom), img.resize({ width: t, height: t }).toPNG());
  }
  app.quit();
});
