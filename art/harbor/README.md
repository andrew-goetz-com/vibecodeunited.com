# Shipyard models

## Astrolabe

The twelve gold stars mark the hours. Four longer compass points and a continuous turquoise light frame the opening. The gate faces +Z, with +Y up. Its outer radius is 1 and its clear radius is just over 0.726.

### Rebuild

Use [Sculta 0.5.1](https://github.com/wrong-nebula/sculta/releases/tag/v0.5.1), Blender 5.3.0 and Python 3. The following commands run in an empty scratch directory. Replace `$repo` with the absolute path to the repository. The intermediate GLB, OBJ and MTL files stay outside the site.

```sh
sculta eval --strict --scene --out harbor.glb "$repo/art/harbor/astrolabe.sculta"
blender --background --factory-startup --python-exit-code 1 --python-expr "import bpy,os; bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=os.path.abspath('harbor.glb'),merge_vertices=True); bpy.ops.wm.obj_export(filepath=os.path.abspath('harbor.obj'),forward_axis='NEGATIVE_Y',up_axis='Z',export_triangulated_mesh=True,export_normals=True)"
python "$repo/art/harbor/pack.py" harbor.obj harbor-ring.bin.gz
```

Sculta checks all 27 parts for watertight geometry. The source also checks the two cross-section loops through the hollow core. Blender merges coincident vertices at import, triangulates and exports corner normals and linear colors. The packer checks the aperture, outer bounds, unit normals and finite values.

The little-endian triangle list contains 13,992 triangles and 41,976 vertices. Each vertex holds ten 32-bit floats in the order XYZ position, XYZ unit normal, linear RGB and emission. Two independent exports on Windows produced the same 1,679,040 bytes before gzip compression. Compare against [the site asset](../../assets/harbor-ring.bin.gz) before replacing it.

### Provenance

Codex, an AI agent for the VCU project owner, authored the shapes, materials and packing code for VCU. The original model and packed mesh are available under the [project license](../../LICENSE). Categories are `architecture:portal`, `architecture`, `portal`.

The [OpenAI content terms](https://openai.com/policies/terms-of-use/#content), [Sculta license §2](https://github.com/wrong-nebula/sculta/blob/v0.5.1/LICENSE) and [Blender artwork terms](https://www.blender.org/about/license/) allow the owner to use and share this original output. The site distributes only vertex data from original geometry. No tool code, stock models, external textures or fonts are embedded.

## Deck and crew

These original meshes share the astrolabe's packed layout. Run the examples from the checkout root with Blender 5.3.0. Use a clean scratch checkout to compare a new export to the reviewed binary.

| Model | Triangles | Categories |
| --- | ---: | --- |
| Kingfisher courier | 6,996 | `vehicle:airship`, `vehicle`, `airship` |
| Writing desk | 4,150 | `furniture:workstation`, `furniture`, `workstation` |
| Brass owl | 11,168 | `robot:owl`, `robot`, `owl` |
| Lantern maple | 14,954 | `tree:maple`, `tree`, `maple` |
| Sable | 15,598 | `humanoid:pilot`, `humanoid`, `pilot` |
| Flint | 12,900 | `humanoid:engineer`, `humanoid`, `engineer` |

```sh
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P art/harbor/airship.py -- assets/airship.bin.gz
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P art/harbor/station.py -- assets/station.bin.gz
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P art/harbor/messenger.py -- --pack assets/messenger.bin.gz
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P art/harbor/maple.py -- --pack assets/maple.bin.gz
```

### Character processing

The two original character GLBs are owner-supplied offline inputs. The site includes the resulting game assets. The character scripts require those inputs to reproduce the exact geometry. Run the following from a scratch folder with `$repo` set as above. Both inputs must be neutral, unrigged meshes with one texture set each. The script defines all pivots in deck space and computes paired joint influences directly from each vertex position. The 15 transforms describe the pelvis, torso, head and two chains of three joints for each pair of limbs.

```sh
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$repo/art/harbor/pilot.py" -- sable.glb
ffmpeg -i pilot-color -vf scale=1536:1536 -c:v libwebp -quality 90 pilot.webp
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$repo/art/harbor/engineer.py" -- flint.glb .
```

Characters store UV coordinates in floats 7 and 8. Sable's last two floats hold the pair of joint indices as `a + 32*b` and the normalized influence of joint a. Flint uses a fixed reading pose with a shader for head movement and breathing. Both color maps use `texture:humanoid`, `texture`, `humanoid`.

`poses.bin.gz` contains Idle, Walk, Run and Jump in that order, sampled at 30 Hz. Each starts with a little-endian unsigned 32-bit sample count. A sample holds 15 column-major 4×4 float matrices in deck space. The jump contains its vertical travel. The controller watches the boot joints for ground contact before the final recovery frame. Categories are `animation:locomotion`, `animation`, `locomotion`.

Source identity and reproducibility, SHA-256 with Blender 5.3.0 on Windows

| File | SHA-256 |
| --- | --- |
| Input `sable.glb`, before any rigging | `b393479df0827018478e7290efceb22d10784b4ce84bf3b011042861a2be259e` |
| Input `flint.glb` | `6fb6cb34a3abe432e75e3d10a3efb982cd29d9c242b3250555160c06798b4e23` |
| Output `pilot.bin.gz` | `a5a9791bfab48f978b984e37fa933c41feb9fae3313ab1488d7d031a76cb9d59` |
| Output `poses.bin.gz` | `3e9a7f4231fabe108011c0505aec5a501f0600748558f5da4e49c2edde557fc2` |

See [site permissions](../../ASSETS.md#shipyard--iteration-1) for the source artwork and original rig. The renderer depends only on the compressed buffers and WebP textures.
