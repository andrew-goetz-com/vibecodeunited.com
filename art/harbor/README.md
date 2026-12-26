# Shipyard astrolabe

The twelve gold stars mark the hours. Four longer compass points and a continuous turquoise light frame the opening. The gate faces +Z, with +Y up. Its outer radius is 1 and its clear radius is just over 0.726.

## Rebuild

Use [Sculta 0.5.1](https://github.com/wrong-nebula/sculta/releases/tag/v0.5.1), Blender 5.3.0 and Python 3. The following commands run in an empty scratch directory. Replace `$repo` with the absolute path to the repository. The intermediate GLB, OBJ and MTL files stay outside the site.

```sh
sculta eval --strict --scene --out harbor.glb "$repo/art/harbor/astrolabe.sculta"
blender --background --factory-startup --python-exit-code 1 --python-expr "import bpy,os; bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=os.path.abspath('harbor.glb'),merge_vertices=True); bpy.ops.wm.obj_export(filepath=os.path.abspath('harbor.obj'),forward_axis='NEGATIVE_Y',up_axis='Z',export_triangulated_mesh=True,export_normals=True)"
python "$repo/art/harbor/pack.py" harbor.obj harbor-ring.bin.gz
```

Sculta checks all 27 parts for watertight geometry. The source also checks the two cross-section loops through the hollow core. Blender merges coincident vertices at import, triangulates and exports corner normals and linear colors. The packer checks the aperture, outer bounds, unit normals and finite values.

The little-endian triangle list contains 13,992 triangles and 41,976 vertices. Each vertex holds ten 32-bit floats in the order XYZ position, XYZ unit normal, linear RGB and emission. Two independent exports on Windows produced the same 1,679,040 bytes before gzip compression. Compare against [the site asset](../../assets/harbor-ring.bin.gz) before replacing it.

## Provenance

Codex, an AI agent for the VCU project owner, authored the shapes, materials and packing code for VCU. The original model and packed mesh are available under the [project license](../../LICENSE). Categories are `architecture:portal`, `architecture`, `portal`.

The [OpenAI content terms](https://openai.com/policies/terms-of-use/#content), [Sculta license §2](https://github.com/wrong-nebula/sculta/blob/v0.5.1/LICENSE) and [Blender artwork terms](https://www.blender.org/about/license/) allow the owner to use and share this original output. The site distributes only vertex data from original geometry. No tool code, stock models, external textures or fonts are embedded.
