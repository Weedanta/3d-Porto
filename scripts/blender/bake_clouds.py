"""Renders four cumulus clouds as real volumes in Cycles and packs them into one 2x2 atlas with alpha.

    blender -b -P scripts/blender/bake_clouds.py

Writes public/tex/clouds.webp. The sun stands to the upper left, like the light in the game (src/water.ts).
"""
import os
import tempfile

import bpy
import numpy as np
import openvdb as vdb

ROOT = globals().get("ROOT") or os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "public", "tex", "clouds.webp")
CELL = (512, 288)
SAMPLES = globals().get("SAMPLES", 320)
VOXEL = 0.022
BOX = (3.4, 1.9, 1.9)  # width, depth, height of a cloud's box


def lattice_noise(shape, freq, rng):
    """Smooth value noise on a voxel grid, `freq` lattice cells per unit."""
    n = [int(np.ceil(s * VOXEL * freq)) + 2 for s in shape]
    out = rng.random(n)
    for axis, size in enumerate(shape):
        t = np.arange(size) * VOXEL * freq
        i = t.astype(int)
        f = t - i
        f = f * f * (3 - 2 * f)
        sh = [1, 1, 1]
        sh[axis] = size
        f = f.reshape(sh)
        out = np.take(out, i, axis) * (1 - f) + np.take(out, i + 1, axis) * f
    return out


def cloud_density(seed, wide, tall, lobes):
    """A heap of puffs on a flat base, its surface eaten into billows by noise."""
    rng = np.random.default_rng(seed)
    shape = tuple(int(b / VOXEL) for b in BOX)
    x, y, z = np.meshgrid(*(np.linspace(-b / 2, b / 2, s) for b, s in zip(BOX, shape)), indexing="ij")
    z = z + BOX[2] / 2
    field = np.full(shape, -9.0)
    for i in range(lobes):
        t = (i + 0.5) / lobes * 2 - 1
        px = t * wide + rng.uniform(-0.08, 0.08)
        crown = tall * (1 - abs(t) ** 1.7) * rng.uniform(0.75, 1.1)
        r = 0.25 + 0.16 * (1 - abs(t)) + rng.uniform(-0.03, 0.05)
        steps = max(1, int(np.ceil(crown / 0.22)))
        for k in range(steps + 1):
            f = k / steps
            rr = r * (1 - 0.32 * f)
            cx = px + rng.uniform(-0.13, 0.13) * (0.4 + f)
            cy = rng.uniform(-0.2, 0.2)
            cz = 0.3 + f * crown
            d = np.sqrt((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2)
            field = np.maximum(field, (rr - d) / 0.3)
    billow = np.zeros(shape)
    for o, freq in enumerate((3.2, 6.4, 12.8, 22.0)):
        billow += np.abs(lattice_noise(shape, freq, rng) * 2 - 1) * 0.55**o  # folded noise: round cauliflower heads
    field = field + 0.38 - billow * 0.46
    field -= np.clip((0.2 + 0.16 * lattice_noise(shape, 4.0, rng) - z) / 0.2, 0, 4)  # flattish base
    return np.clip(field * 3.2, 0, 1).astype(np.float32)


def render_cell(index, params, tmp):
    grid = vdb.FloatGrid()
    grid.copyFromArray(cloud_density(*params))
    grid.name = "density"
    grid.transform = vdb.createLinearTransform(voxelSize=VOXEL)
    path = os.path.join(tmp, f"cloud{index}.vdb")
    vdb.write(path, grids=[grid])

    scene = bpy.data.scenes.new("CloudBake")
    data = bpy.data.volumes.new("Cloud")
    data.filepath = path
    obj = bpy.data.objects.new("Cloud", data)
    obj.location = (-BOX[0] / 2, -BOX[1] / 2, 0)
    mat = bpy.data.materials.new("Cloud")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    vol = nt.nodes.new("ShaderNodeVolumePrincipled")
    vol.inputs["Color"].default_value = (0.985, 0.985, 0.985, 1)
    vol.inputs["Density"].default_value = 24
    vol.inputs["Anisotropy"].default_value = 0.35
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(vol.outputs["Volume"], out.inputs["Volume"])
    data.materials.append(mat)

    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", "SUN"))
    sun.data.energy = 4.7
    sun.data.color = (1.0, 0.93, 0.80)
    sun.data.angle = 0.08
    sun.rotation_euler = (np.radians(38), np.radians(-40), 0)  # from the upper left, a little in front

    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 3.15
    cam.location = (0, -6, 0.88)
    cam.rotation_euler = (np.radians(90), 0, 0)

    world = bpy.data.worlds.new("CloudSky")
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.42, 0.62, 0.86, 1)
    bg.inputs["Strength"].default_value = 0.62

    made = [obj, sun, cam]
    for o in made:
        scene.collection.objects.link(o)
    scene.camera = cam
    scene.world = world
    r = scene.render
    r.engine = "CYCLES"
    r.film_transparent = True
    r.resolution_x, r.resolution_y = CELL
    r.resolution_percentage = 100
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGBA"
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 24
    scene.cycles.volume_bounces = 24
    scene.view_settings.view_transform = "Standard"
    png = os.path.join(tmp, f"cloud{index}.png")
    r.filepath = png
    bpy.ops.render.render(write_still=True, scene=scene.name)

    img = bpy.data.images.load(png)
    px = np.empty(CELL[0] * CELL[1] * 4, np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    for o in made:
        bpy.data.objects.remove(o)
    bpy.data.volumes.remove(data)
    bpy.data.materials.remove(mat)
    bpy.data.worlds.remove(world)
    bpy.data.scenes.remove(scene)
    return px.reshape(CELL[1], CELL[0], 4)


# (seed, half width, height, lobes): a wide bank, a towering heap, a long flat one, a small puff
CLOUDS = [(3, 0.95, 0.62, 7), (11, 0.66, 0.86, 5), (23, 1.12, 0.34, 8), (31, 0.55, 0.42, 4)]


def main():
    W, H = CELL
    atlas = np.zeros((H * 2, W * 2, 4), np.float32)
    tmp = tempfile.mkdtemp(prefix="clouds-")
    for i, params in enumerate(CLOUDS):
        cell = render_cell(i, params, tmp)
        # Fade the last pixels of every cell so nothing bleeds into its neighbour.
        yy, xx = np.mgrid[0:H, 0:W]
        rim = np.minimum.reduce([xx, W - 1 - xx, yy, H - 1 - yy]) / 10.0
        cell[..., 3] *= np.clip(rim, 0, 1)
        # The denoiser leaves the alpha alone, so smooth its last grain here.
        for axis in (0, 1):
            cell[..., 3] = (np.roll(cell[..., 3], 1, axis) + 2 * cell[..., 3] + np.roll(cell[..., 3], -1, axis)) / 4
        # Empty pixels keep a cloud-like colour, otherwise filtering draws a dark outline.
        a = cell[..., 3:4]
        cell[..., :3] = np.where(a > 0.02, cell[..., :3], np.array([0.86, 0.91, 0.96]))
        r, c = divmod(i, 2)  # cell 0 is the bottom left, matching texture coordinates
        atlas[r * H : (r + 1) * H, c * W : (c + 1) * W] = cell
    img = bpy.data.images.new("clouds", W * 2, H * 2, alpha=True)
    img.alpha_mode = "STRAIGHT"
    img.pixels.foreach_set(atlas.ravel())
    img.filepath_raw = OUT
    img.file_format = "WEBP"
    img.save(quality=80)
    bpy.data.images.remove(img)
    return os.path.getsize(OUT)


print("clouds.webp bytes:", main())
