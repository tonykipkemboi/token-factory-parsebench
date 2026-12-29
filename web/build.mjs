// Rebuild the UI against the frozen, public responses and PDF checksums.
import {build} from "esbuild";
import {readFile, writeFile, copyFile, mkdir, cp, readdir} from "node:fs/promises";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
process.chdir(fileURLToPath(new URL(".",import.meta.url)));
const output = "../public/";
const hashes = JSON.parse(await readFile("../benchmark/parsebench/hashes.json","utf8"));
const catalog = Object.fromEntries(Object.entries(hashes).map(([id,{image_px,pdf}])=>[id,{image_px,pdf}]));
assert.equal(Object.keys(catalog).length,65);
const oldImages = (await readdir(output)).filter(f=>/\.pdf$/i.test(f) || Object.hasOwn(catalog,f.replace(/\.(js|png|webp|jpe?g)$/i,"")));
assert.deepEqual(oldImages,[], "Remove obsolete page-image scripts before deploying.");
const dist = "node_modules/pdfjs-dist/";
const version = JSON.parse(await readFile(dist+"package.json","utf8")).version;
const vendor = "pdfjs/"+version+"/";
await mkdir(output+vendor, {recursive:true});
// Keep the renderer on the same origin. The viewer never executes PDF scripts.
for (const file of ["pdf.min.mjs","pdf.worker.min.mjs","pdf.renderer.min.mjs"]) {
  await copyFile(dist+"legacy/build/"+file,output+vendor+file);
}
for (const d of ["standard_fonts","cmaps","iccs","LICENSE"]) await cp(dist+d, output+vendor+d,{recursive:true});
await mkdir(output+vendor+"wasm/",{recursive:true});
for(const f of await readdir(dist+"wasm/")){
  if(f.startsWith("LICENSE") || f.endsWith("_nowasm_fallback.js")) await copyFile(dist+"wasm/"+f,output+vendor+"wasm/"+f);
}
await build({
  define: {PDF_ASSETS: JSON.stringify(vendor), PDF_HASHES: JSON.stringify(catalog)},
  entryPoints: ["app.js"],
  outfile: output + "app.js",
  bundle: true,
  minify: true,
  loader: {".woff2":"dataurl",".woff":"dataurl",".ttf":"dataurl"}
});
await build({
  entryPoints: ["analytics.js"],
  outfile: output + "analytics.js",
  bundle: true,
  minify: true,
  format: "iife"
});
for(const name of ["index.html","favicon.svg","favicon.ico","token-factory-light.svg","token-factory-dark.svg","nebius.css"]) {
  await copyFile(name,output+name);
}
const template=await readFile("index.html","utf8");
const themed=template.replace('<html lang="en">','<html lang="en" data-palette="nebius">')
  .replace('token-factory-light.svg','token-factory-dark.svg')
  .replace('</head>', '  <link rel="stylesheet" href="nebius.css" />\n  </head>');
assert(themed.includes('data-palette="nebius"') && themed.includes('href="nebius.css"'));
await writeFile(output+"nebius.html",themed);

// Snapshot data never changes during a UI build. Only refresh its chart fonts.
const snapshot=await readFile(output+"snapshot.js","utf8");
const marker="window.chartFonts=";
const pos=snapshot.lastIndexOf(marker);
assert(pos>0 && snapshot.startsWith("window.study="));
const css=await readFile(output+"app.css","utf8");
const fonts=css.match(/@font-face\{[^}]+\}/g);
assert(fonts?.length>=3);
await writeFile(output+"snapshot.js",snapshot.slice(0,pos)+marker+JSON.stringify(fonts.join(""))+";");
