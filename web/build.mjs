// Rebuild the UI against the frozen, public score and image files.
import {build} from "esbuild";
import {readFile, writeFile, copyFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";
process.chdir(fileURLToPath(new URL(".",import.meta.url)));
const output = "../public/";
await build({
  entryPoints: ["app.js"],
  outfile: output + "app.js",
  bundle: true,
  minify: true,
  loader: {".woff2":"dataurl",".woff":"dataurl",".ttf":"dataurl"}
});
for(const name of ["index.html","token-factory-light.svg","token-factory-dark.svg","nebius.css"]) {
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
