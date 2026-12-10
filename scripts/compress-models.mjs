// Compress the model kits in public/models in place: meshopt geometry compression (with quantization), duplicate
// data removed, and the shared palette texture taken out of every file (the loader applies one copy per kit folder).
// Safe to run again; already-compressed files are read back and rewritten.
//   node scripts/compress-models.mjs            compress everything under public/models
//   node scripts/compress-models.mjs --add <kit folder> <dest folder> name1 name2 ...   bring new models in from an unpacked Kenney kit
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, join as joinMeshes, meshopt, prune, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const ROOT = new URL('../public/models/', import.meta.url).pathname;
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

const args = process.argv.slice(2);
if (args[0] === '--add') {
  const [, src, dest, ...names] = args, to = join(ROOT, dest);
  mkdirSync(join(to, 'Textures'), { recursive: true });
  for (const n of names) copyFileSync(join(src, `${n}.glb`), join(to, `${n}.glb`));
  if (existsSync(join(src, 'Textures', 'colormap.png')) && !existsSync(join(to, 'Textures', 'colormap.png'))) copyFileSync(join(src, 'Textures', 'colormap.png'), join(to, 'Textures', 'colormap.png'));
}

let before = 0, after = 0, n = 0;
for (const dir of readdirSync(ROOT)) {
  const d = join(ROOT, dir); if (!statSync(d).isDirectory()) continue;
  for (const f of readdirSync(d)) {
    if (!f.endsWith('.glb')) continue;
    const path = join(d, f), size = statSync(path).size, doc = await io.read(path);
    // The palette texture is the same file for every model in a kit: mark the materials that use it and drop it from the
    // model. Kenney places UVs with a texture transform, which would go with the texture, so it is baked into the UVs first.
    const baked = new Set();
    for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
      const m = prim.getMaterial(), uv = prim.getAttribute('TEXCOORD_0');
      if (!m || !(m.getBaseColorTexture() || m.getExtras().cm)) { if (uv) prim.setAttribute('TEXCOORD_0', null); continue; } // coloured by material only: UVs are dead weight
      const tt = m.getBaseColorTextureInfo()?.getExtension('KHR_texture_transform');
      if (!uv || !tt || baked.has(uv)) continue;
      baked.add(uv);
      const [ox, oy] = tt.getOffset(), [sx, sy] = tt.getScale(), r = tt.getRotation(), c = Math.cos(r), sn = Math.sin(r), e = [0, 0];
      for (let i = 0; i < uv.getCount(); i++) { uv.getElement(i, e); const x = e[0] * sx, y = e[1] * sy; uv.setElement(i, [ox + c * x + sn * y, oy - sn * x + c * y]); }
    }
    for (const m of doc.getRoot().listMaterials()) if (m.getBaseColorTexture() || m.getExtras().cm) { m.setExtras({ ...m.getExtras(), cm: 1 }); m.setBaseColorTexture(null); }
    for (const t of doc.getRoot().listTextures()) t.dispose();
    await doc.transform(dedup(), flatten(), joinMeshes(), weld(), prune({ keepAttributes: true }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    await io.write(path, doc);
    before += size; after += statSync(path).size; n++;
  }
}
console.log(`${n} models: ${(before / 1024).toFixed(0)} KB -> ${(after / 1024).toFixed(0)} KB`);
