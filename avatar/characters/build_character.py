# Crée Deena ou Yves avec MakeHuman (module MPFB 2 de Blender), sans ouvrir Blender :
#   Blender -b -noaudio --python build_character.py -- deena|yves <dossier de sortie> [--glb]
#
# Le personnage : morphologie, peau, yeux, cheveux, tenue, squelette compatible Mixamo (animations gratuites),
# + 22 formes de bouche (visèmes Microsoft, comme ceux qu'envoie Azure) + 52 expressions ARKit.
# Sorties : une image d'aperçu (face) et, avec --glb, le fichier 3D pour le plateau (avatar/public/models).
# Tous les éléments MakeHuman utilisés sont sous licence CC0.

import bpy, sys, os, math, glob
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
WHO = args[0] if args else "deena"
OUT = args[1] if len(args) > 1 else "/tmp"
WANT_GLB = "--glb" in args
HAIR = args[args.index("--hair") + 1] if "--hair" in args else None
TAG = f"_{HAIR}" if HAIR else ""

from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.services.locationservice import LocationService

# ── les deux animateurs ──
CHARACTERS = {
    "deena": {
        "name": "Deena",
        # 0 = femme ; âge 0.5 ≈ 25 ans, 0.6 ≈ 35 ans ; silhouette pulpeuse (voir sa vidéo)
        "phenotype": {"gender": 0.0, "age": 0.6, "muscle": 0.45, "weight": 0.68, "height": 0.55, "proportions": 0.75,
                      "cupsize": 0.75, "firmness": 0.6, "race": {"african": 1.0, "asian": 0.0, "caucasian": 0.0}},
        "skin": "young_african_female",
        "eyebrows": "eyebrow010", "eyelashes": "eyelashes04",
        "hair": "o4saken_long01",  # coiffure n°2 (dégradé), choisie le 9 novembre
        "clothes": ["toigo_shift_dress", "toigo_stiletto_booties"],
        # robe rose (comme dans sa vidéo)
        "tint": {"toigo_shift_dress": (0.86, 0.42, 0.56)},
        # peau plus foncée que la texture de base (comme dans sa vidéo)
        "skin_tone": (0.62, 0.5, 0.44),
    },
    "yves": {
        "name": "Yves",
        "phenotype": {"gender": 1.0, "age": 0.65, "muscle": 0.6, "weight": 0.6, "height": 0.62, "proportions": 0.6,
                      "cupsize": 0.5, "firmness": 0.5, "race": {"african": 1.0, "asian": 0.0, "caucasian": 0.0}},
        "skin": "middleage_african_male",
        "eyebrows": "eyebrow003", "eyelashes": "eyelashes02",
        "hair": "short02",
        "clothes": ["toigo_male_suit_3", "toigo_ankle_boots_male"],
        # costume noir (comme dans sa vidéo)
        "tint": {"toigo_male_suit_3": (0.008, 0.008, 0.01)},  # couleurs linéaires : 0.008 ≈ noir
        "skin_tone": (0.62, 0.52, 0.46),
    },
}
C = dict(CHARACTERS[WHO])
if HAIR:
    C["hair"] = HAIR

def asset(subdir, name, ext="mhclo"):
    return f"{name}/{name}.{ext}"

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)

human_info = {
    "name": C["name"],
    "phenotype": C["phenotype"],
    "skin_mhmat": asset("skins", C["skin"], "mhmat"),
    # matériaux simples (image) : ce sont les seuls que le format GLB du plateau sait transporter
    "skin_material_type": "MAKESKIN",
    "eyes": "high-poly/high-poly.mhclo",
    "eyes_material_type": "MAKESKIN",
    "eyebrows": asset("eyebrows", C["eyebrows"]),
    "eyelashes": asset("eyelashes", C["eyelashes"]),
    "teeth": "teeth_base/teeth_base.mhclo",
    "tongue": "tongue01/tongue01.mhclo",
    "hair": asset("hair", C["hair"]),
    "proxy": "",
    "rig": "mixamo",
    "clothes": [asset("clothes", c) for c in C["clothes"]],
    "clothes_material_type": "MAKESKIN",
    "targets": [],
}
settings = HumanService.get_default_deserialization_settings()
settings["subdiv_levels"] = 0  # léger : il doit tourner en direct
basemesh = HumanService.deserialize_from_dict(human_info, settings)

# ── la morphologie est figée (sinon ses ~100 réglages partent dans le fichier 3D) ──
TargetService.bake_targets(basemesh)

# ── formes de bouche (visèmes) et expressions : des « shape keys » à 0, que le plateau animera ──
data_dir = LocationService.get_user_data("targets")
loaded = 0
for folder in ("visemes", "faceunits"):
    for path in sorted(glob.glob(os.path.join(data_dir, folder, "*.target"))):
        name = ("vis_" if folder == "visemes" else "") + os.path.splitext(os.path.basename(path))[0]
        TargetService.load_target(basemesh, path, weight=0.0, name=name)
        loaded += 1
print(f"[zembo] {C['name']} : {loaded} formes du visage ajoutées")
if basemesh.data.shape_keys:
    keys = [k.name for k in basemesh.data.shape_keys.key_blocks]
    print("[zembo] formes :", len(keys), keys[:4], "…", keys[-3:])

if "--inspect" in args:
    for o in bpy.data.objects:
        if o.type == "MESH":
            for sl in o.material_slots:
                m = sl.material
                print("[zembo-mat]", o.name, "|", m.name if m else None, "|", [n.type for n in m.node_tree.nodes][:12] if m and m.use_nodes else None)

# ── couleur des vêtements et des cheveux (noirs, comme dans leurs vidéos) ──
C["tint"] = dict(C["tint"])
C["tint"][C["hair"].lower()] = (0.006, 0.004, 0.003)
for obj in bpy.data.objects:
    for key, rgb in C["tint"].items():
        if key in obj.name.lower() and obj.type == "MESH":
            for slot in obj.material_slots:
                m = slot.material
                if not m or not m.use_nodes:
                    continue
                for n in m.node_tree.nodes:
                    if n.type == "BSDF_PRINCIPLED":
                        # couleur unie (le format GLB garde la couleur ; le tissu reste un peu satiné)
                        inp = n.inputs["Base Color"]
                        for link in list(inp.links):
                            m.node_tree.links.remove(link)
                        inp.default_value = (*rgb, 1.0)
                        # tissu et cheveux mats (sinon ils reflètent la lumière et paraissent gris)
                        for link in list(n.inputs["Roughness"].links):
                            m.node_tree.links.remove(link)
                        n.inputs["Roughness"].default_value = 0.92
                        # vêtements opaques (leur carte de transparence laissait voir le fond) ; les cheveux gardent la leur
                        if key != C["hair"].lower():
                            for link in list(n.inputs["Alpha"].links):
                                m.node_tree.links.remove(link)
                            n.inputs["Alpha"].default_value = 1.0
                            m.blend_method = "OPAQUE" if hasattr(m, "blend_method") else None
                        if "Specular IOR Level" in n.inputs:
                            n.inputs["Specular IOR Level"].default_value = 0.08
                        print("[zembo] couleur", obj.name, m.name, rgb)
                        if "--inspect" in args:
                            for i in n.inputs:
                                if i.is_linked:
                                    print("   lié:", i.name, "<-", i.links[0].from_node.type)
                                elif hasattr(i, "default_value") and i.type in ("VALUE",):
                                    print("   ", i.name, round(i.default_value, 3))

# ── teint : on fonce directement l'image de la peau (le fichier GLB garde l'image telle quelle) ──
if "skin_tone" in C:
    body = next(o for o in bpy.data.objects if o.name.endswith(".body"))
    for sl in body.material_slots:
        if not sl.material or not sl.material.use_nodes:
            continue
        for n in sl.material.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image and "diffuse" in n.image.name.lower() or (n.type == "TEX_IMAGE" and n.image and n.label.lower() in ("diffusetexture", "diffuse")):
                src = n.image
                dark = src.copy()
                dark.name = f"{C['name']}_peau"
                px = list(dark.pixels)
                r, g, b = C["skin_tone"]
                for i in range(0, len(px), 4):
                    px[i] *= r
                    px[i + 1] *= g
                    px[i + 2] *= b
                dark.pixels[:] = px
                dark.pack()
                n.image = dark
                print("[zembo] peau assombrie :", src.name)

# ── yeux : le blanc de l'œil était trop lumineux ──
for o in bpy.data.objects:
    if o.type == "MESH" and o.name.endswith(".high-poly"):
        for sl in o.material_slots:
            if sl.material and sl.material.use_nodes:
                for n in sl.material.node_tree.nodes:
                    if n.type == "TEX_IMAGE" and n.image and not n.image.name.endswith("_doux"):
                        soft = n.image.copy()
                        soft.name = n.image.name + "_doux"
                        px = list(soft.pixels)
                        for i in range(0, len(px), 4):
                            px[i] *= 0.72
                            px[i + 1] *= 0.68
                            px[i + 2] *= 0.66
                        soft.pixels[:] = px
                        soft.pack()
                        n.image = soft
                    if n.type == "BSDF_PRINCIPLED" and "Specular IOR Level" in n.inputs:
                        n.inputs["Specular IOR Level"].default_value = 0.3

# ── textures plus légères pour le direct (2048 px au plus) ──
for img in bpy.data.images:
    if img.size[0] > 2048:
        img.scale(2048, int(img.size[1] * 2048 / img.size[0]))

# ── animations Mixamo (dossier --anims) : copiées sur le squelette du personnage ──
# Les fichiers Mixamo sont en pose « T » (bras à l'horizontale) ; MakeHuman est bras baissés.
# Pour chaque os, on reproduit sa DIRECTION dans l'espace (pas sa rotation brute), ce qui corrige l'écart de pose.
ANIMS = args[args.index("--anims") + 1] if "--anims" in args else None
CLIPS = {
    "Breathing Idle": "idle", "Walking": "walk", "Waving": "wave", "Talking": "talk", "Clapping": "clap",
    "Pointing": "point", "Standing Thumbs Up": "thumbs_up", "Head Nod Yes": "yes", "Shaking Head No": "no",
    "Cheering": "celebrate", "Disappointed": "disappointed",
}
PREVIEW_CLIP = args[args.index("--preview") + 1] if "--preview" in args else None
if ANIMS:
    from mathutils import Quaternion
    scene = bpy.context.scene
    scene.render.fps = 30
    tgt = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    tgt_w = tgt.matrix_world.to_3x3().normalized().to_quaternion()
    rest_a = {b.name: b.matrix_local.to_3x3().normalized().to_quaternion() for b in tgt.data.bones}
    order = []
    def walk_bones(b):
        order.append(b)
        for c in b.children:
            walk_bones(c)
    for b in tgt.data.bones:
        if b.parent is None:
            walk_bones(b)
    for fbx, clip in CLIPS.items():
        path = os.path.join(ANIMS, fbx + ".fbx")
        if not os.path.exists(path):
            print("[zembo] animation absente :", fbx)
            continue
        before = set(bpy.data.objects)
        bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=False)
        new_objs = [o for o in bpy.data.objects if o not in before]
        src = next(o for o in new_objs if o.type == "ARMATURE")
        src_act = src.animation_data.action
        f0, f1 = (int(round(v)) for v in src_act.frame_range)
        src_w = src.matrix_world.to_3x3().normalized().to_quaternion()
        src_rest_w = {b.name: src_w @ b.matrix_local.to_3x3().normalized().to_quaternion() for b in src.data.bones}
        # orientation « alignée » de chaque os cible : même direction que l'os Mixamo au repos, en gardant son propre repère
        aligned_w = {}
        for b in tgt.data.bones:
            if b.name not in src_rest_w:
                continue
            sb = src.data.bones[b.name]
            src_dir = (src.matrix_world.to_3x3() @ (sb.tail_local - sb.head_local)).normalized()
            tgt_dir = (tgt.matrix_world.to_3x3() @ (b.tail_local - b.head_local)).normalized()
            aligned_w[b.name] = tgt_dir.rotation_difference(src_dir) @ (tgt_w @ rest_a[b.name])
        act = bpy.data.actions.new(clip)
        act.use_fake_user = True
        tgt.animation_data_create()
        tgt.animation_data.action = act
        last = {}
        for f in range(f0, f1 + 1):
            scene.frame_set(f)
            pose_a = {}
            for b in order:
                pb = tgt.pose.bones[b.name]
                parent_pose = pose_a.get(b.parent.name) if b.parent else None
                if b.name in aligned_w:
                    spb = src.pose.bones[b.name]
                    src_pose_w = src_w @ spb.matrix.to_3x3().normalized().to_quaternion()
                    pose_w = src_pose_w @ src_rest_w[b.name].inverted() @ aligned_w[b.name]
                    pose_a[b.name] = tgt_w.inverted() @ pose_w
                else:
                    # os absent chez Mixamo : il suit son parent
                    rel = (rest_a[b.parent.name].inverted() @ rest_a[b.name]) if b.parent else rest_a[b.name]
                    pose_a[b.name] = (parent_pose @ rel) if parent_pose else rest_a[b.name]
                    continue
                if b.parent:
                    rest_rel = rest_a[b.parent.name].inverted() @ rest_a[b.name]
                    basis = rest_rel.inverted() @ (parent_pose or rest_a[b.parent.name]).inverted() @ pose_a[b.name]
                else:
                    basis = rest_a[b.name].inverted() @ pose_a[b.name]
                if b.name in last and last[b.name].dot(basis) < 0:
                    basis.negate()
                last[b.name] = basis
                pb.rotation_mode = "QUATERNION"
                pb.rotation_quaternion = basis
                pb.keyframe_insert("rotation_quaternion", frame=f - f0 + 1, group=b.name)
        for o in new_objs:
            bpy.data.objects.remove(o, do_unlink=True)
        bpy.data.actions.remove(src_act)
        print(f"[zembo] animation « {clip} » : {f1 - f0 + 1} images")
    # aperçu d'un geste, sinon la pose de repos
    if PREVIEW_CLIP and PREVIEW_CLIP in bpy.data.actions:
        tgt.animation_data.action = bpy.data.actions[PREVIEW_CLIP]
        a0, a1 = bpy.data.actions[PREVIEW_CLIP].frame_range
        scene.frame_set(int((a0 + a1) / 2))
    else:
        tgt.animation_data.action = None
        for pb in tgt.pose.bones:
            pb.rotation_quaternion = (1, 0, 0, 0)
        scene.frame_set(1)

# ── image d'aperçu ──
scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE_NEXT"
scene.render.resolution_x, scene.render.resolution_y = 720, 1280
scene.render.film_transparent = False
# couleurs fidèles (le mode « film » AgX de Blender blanchit les couleurs vives)
scene.view_settings.view_transform = "Standard"
scene.view_settings.look = "None"
world = bpy.data.worlds.new("fond") if not scene.world else scene.world
scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.03, 0.04, 0.12, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 1.0
top = max((Vector(c) @ o.matrix_world.to_3x3() + o.matrix_world.translation).z
          for o in bpy.data.objects if o.type == "MESH" for c in o.bound_box)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
bpy.context.collection.objects.link(cam)
cam.data.lens = 50
cam.location = (0, -top * 2.15, top * 0.52)
cam.rotation_euler = (math.radians(90), 0, 0)
scene.camera = cam
for (x, y, z, e) in [(1.5, -3, 3, 260), (-2, -2.5, 2, 110), (0, 3, 3, 300)]:
    l = bpy.data.objects.new("lumière", bpy.data.lights.new("l", "AREA"))
    l.data.energy = e
    l.data.size = 2.5
    l.location = (x, y, z)
    l.rotation_euler = (Vector((0, 0, top * 0.6)) - Vector((x, y, z))).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(l)
os.makedirs(OUT, exist_ok=True)
scene.render.filepath = os.path.join(OUT, f"{WHO}{TAG}{'_' + PREVIEW_CLIP if PREVIEW_CLIP else ''}.png")
bpy.ops.render.render(write_still=True)
print("[zembo] aperçu :", scene.render.filepath)

# ── fichier 3D pour le plateau ──
if WANT_GLB:
    for o in [cam] + [o for o in bpy.data.objects if o.type == "LIGHT"]:
        bpy.data.objects.remove(o, do_unlink=True)
    # la peau cachée sous les vêtements : MakeHuman la masque dans Blender (modificateur « Mask »),
    # mais le format GLB ne garde pas ce masque → on supprime vraiment ces parties du corps
    import bmesh
    for o in bpy.data.objects:
        if o.type != "MESH":
            continue
        for mod in list(o.modifiers):
            if mod.type == "MASK" and mod.vertex_group and mod.vertex_group in o.vertex_groups:
                gi = o.vertex_groups[mod.vertex_group].index
                bm = bmesh.new()
                bm.from_mesh(o.data)
                deform = bm.verts.layers.deform.active
                kill = []
                for v in bm.verts:
                    inside = deform is not None and gi in v[deform] and v[deform][gi] > 0.5
                    # le masque garde le groupe (ou l'inverse s'il est inversé)
                    if inside == mod.invert_vertex_group:
                        kill.append(v)
                bmesh.ops.delete(bm, geom=kill, context="VERTS")
                bm.to_mesh(o.data)
                bm.free()
                o.modifiers.remove(mod)
                print("[zembo] peau cachée retirée :", o.name, len(kill), "points")
    glb = os.path.join(OUT, f"{WHO}.glb")
    if ANIMS:
        tgt.animation_data.action = None
        for pb in tgt.pose.bones:
            pb.rotation_quaternion = (1, 0, 0, 0)
    bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", export_skins=True, export_morph=True,
                              export_morph_normal=False, export_animations=bool(ANIMS), export_animation_mode="ACTIONS",
                              export_apply=False,
                              export_image_format="JPEG", export_jpeg_quality=85)
    print("[zembo] 3D :", glb, round(os.path.getsize(glb) / 1e6, 1), "Mo")
