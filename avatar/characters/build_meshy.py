# Deena et Yves « dessin animé » (Meshy.ai) pour le plateau 3D.
#
# Entrée : le fichier « All_animation » téléchargé sur Meshy (personnage + squelette Mixamo + ses animations).
# Sortie : public/models/<prénom>-meshy.glb, avec les animations que le plateau connaît :
#   - de Meshy : marche (walk), salut de scène (bow), bras levés (celebrate), poing de victoire (thumbs_up) ;
#   - des fichiers Mixamo du plateau (characters/mixamo), reportés sur ce squelette : repos (idle), parole (talk),
#     salut de la main (wave), applaudir (clap), pointer, oui, non, déçu.
#
#   ~/Applications/Blender.app/Contents/MacOS/Blender -b -noaudio --python characters/build_meshy.py -- \
#       <All_animation.fbx> deena public/models --anims characters/mixamo
#
# Le personnage Meshy n'a pas de formes de bouche : ses lèvres ne bougent pas quand il parle.

import os
import sys

import bpy
from mathutils import Quaternion

args = sys.argv[sys.argv.index("--") + 1:]
SRC, WHO, OUT = args[0], args[1], args[2]
ANIMS = args[args.index("--anims") + 1] if "--anims" in args else None

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=SRC, automatic_bone_orientation=False)
scene = bpy.context.scene
scene.render.fps = 30
tgt = next(o for o in bpy.data.objects if o.type == "ARMATURE")

# ── animations Meshy : renommées pour le plateau ──
MESHY = {
    "Walking": "walk",
    "Formal_Bow": "bow",
    "Gentlemans_Bow": "bow",
    # « Applaudir des deux mains » sur Meshy = les bras levés en l'air : c'est la fête du champion
    "Cheer_with_Both_Hands": "celebrate",
    # le poing de victoire, à la place du pouce levé (bonne réponse)
    "Victory_Fist_Pump": "thumbs_up",
}
HIPS = "mixamorig:Hips"
kept = []
for act in list(bpy.data.actions):
    key = act.name.split("|")[1] if "|" in act.name else act.name
    clip = MESHY.get(key)
    if not clip:
        # course, marches longues : pas utilisées par le plateau
        bpy.data.actions.remove(act)
        continue
    act.name = clip
    act.use_fake_user = True
    # le plateau déplace lui-même le personnage : on retire l'avancée du bassin (on garde le rebond)
    for fc in act.fcurves:
        if fc.data_path == f'pose.bones["{HIPS}"].location' and len(fc.keyframe_points) > 1:
            k0, k1 = fc.keyframe_points[0].co, fc.keyframe_points[-1].co
            t0, v0, t1, v1 = k0[0], k0[1], k1[0], k1[1]
            for kp in fc.keyframe_points:
                d = (v1 - v0) * (kp.co[0] - t0) / (t1 - t0)
                kp.co[1] -= d
                kp.handle_left[1] -= d
                kp.handle_right[1] -= d
    kept.append(clip)
    print(f"[zembo] Meshy « {key} » → {clip} : {int(act.frame_range[1] - act.frame_range[0] + 1)} images")

# ── animations Mixamo du plateau, reportées sur ce squelette (même méthode que build_character.py) ──
# Pour chaque os, on reproduit sa DIRECTION dans l'espace, ce qui corrige l'écart entre la pose « T » de Mixamo
# et la pose « A » du personnage Meshy.
CLIPS = {
    "Breathing Idle": "idle", "Talking": "talk", "Waving": "wave", "Pointing": "point",
    "Standing Thumbs Up": "thumbs_up", "Head Nod Yes": "yes", "Shaking Head No": "no", "Disappointed": "disappointed",
    # au cas où Meshy n'aurait pas fourni ces deux-là
    "Walking": "walk", "Clapping": "clap", "Cheering": "celebrate",
}
if ANIMS:
    if tgt.animation_data:
        tgt.animation_data.action = None
    for pb in tgt.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.location = (0, 0, 0)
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
        if clip in kept:
            continue
        path = os.path.join(ANIMS, fbx + ".fbx")
        if not os.path.exists(path):
            print("[zembo] animation absente :", fbx)
            continue
        before = set(bpy.data.objects)
        before_acts = set(bpy.data.actions)
        bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=False)
        new_objs = [o for o in bpy.data.objects if o not in before]
        src = next(o for o in new_objs if o.type == "ARMATURE")
        src_act = src.animation_data.action
        f0, f1 = (int(round(v)) for v in src_act.frame_range)
        src_w = src.matrix_world.to_3x3().normalized().to_quaternion()
        src_rest_w = {b.name: src_w @ b.matrix_local.to_3x3().normalized().to_quaternion() for b in src.data.bones}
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
        # les animations du fichier Mixamo importé (pas celle qu'on vient de créer)
        for a in set(bpy.data.actions) - before_acts - {act}:
            bpy.data.actions.remove(a)
        kept.append(clip)
        print(f"[zembo] Mixamo « {fbx} » → {clip} : {f1 - f0 + 1} images")

# ── pose de repos, textures plus légères, export ──
if tgt.animation_data:
    tgt.animation_data.action = None
for pb in tgt.pose.bones:
    pb.rotation_mode = "QUATERNION"
    pb.rotation_quaternion = (1, 0, 0, 0)
    pb.location = (0, 0, 0)
scene.frame_set(1)

# ── visage « dessin animé » ──
# La bouche Meshy est peinte sur la peau : elle ne peut pas bouger. On l'efface (peinte couleur peau) et on pose
# un repère « MouthAnchor » sur la tête, là où était la bouche : le plateau y dessine une bouche qui suit la voix.
# Les positions sont relevées sur une vue de face de la tête (1024 × 1024 px, 0,32 m de large, centrée sur la tête).
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

FACE = {
    "deena": {
        "mouth": (497, 718, 250),  # centre x, y, largeur de la bouche dessinée (px)
        "erase": [((497, 718), (150, 62), [(430, 650), (565, 650)], [(440, 800), (555, 800)])],
        "lip": (0.80, 0.40, 0.42),
        "lipThick": 1.4,
        # yeux (centre x, y, largeur, hauteur en px) et points de peau au-dessus, pour la couleur des paupières
        "eyes": [((355, 500, 165, 92), [(330, 425), (380, 425)]), ((640, 500, 150, 92), [(615, 425), (665, 425)])],
        "lash": 1.6,
    },
    "yves": {
        "mouth": (490, 588, 250),
        "erase": [
            ((492, 590), (140, 36), [(492, 632), (420, 624), (565, 624)], [(492, 632), (420, 624), (565, 624)]),
            # le logo d'une ligue sportive sur la casquette : pas de vraie marque à l'antenne
            ((492, 162), (62, 40), [(395, 165), (590, 165)], [(395, 165), (590, 165)]),
        ],
        "lip": (0.42, 0.24, 0.21),
        "lipThick": 1.0,
        "eyes": [((368, 373, 118, 88), [(350, 318), (390, 318)]), ((613, 373, 120, 88), [(595, 318), (635, 318)])],
        "lash": 1.0,
    },
}
SIDE, RES = 0.32, 1024
face = FACE.get(WHO)
mesh_obj = next(o for o in bpy.data.objects if o.type == "MESH")
if face:
    bpy.context.view_layer.update()
    head_b = tgt.matrix_world @ tgt.data.bones["mixamorig:Head"].head_local
    top_b = tgt.matrix_world @ tgt.data.bones["mixamorig:HeadTop_End"].head_local
    cam_x, cam_y, cam_z = head_b.x, head_b.y - 2.0, (head_b.z + top_b.z) / 2 - SIDE * 0.1
    to_world = lambda px, py: (cam_x + (px / RES - 0.5) * SIDE, cam_z - (py / RES - 0.5) * SIDE)
    mw = mesh_obj.matrix_world
    me = mesh_obj.data
    verts_w = [mw @ v.co for v in me.vertices]
    bvh = BVHTree.FromPolygons(verts_w, [p.vertices for p in me.polygons])
    uv = me.uv_layers.active.data
    # la texture de couleur
    img = None
    for n in mesh_obj.active_material.node_tree.nodes:
        if n.type == "TEX_IMAGE" and n.image and any(l.to_socket.name == "Base Color" for o in n.outputs for l in o.links):
            img = n.image
    W, H = img.size
    pix = np.array(img.pixels[:], dtype=np.float32).reshape(H, W, 4)

    def hit(px, py):
        x, z = to_world(px, py)
        return bvh.ray_cast(Vector((x, cam_y, z)), Vector((0, 1, 0)))

    def sample(px, py):
        loc, nrm, idx, _ = hit(px, py)
        if idx is None:
            return None
        poly = me.polygons[idx]
        # coordonnées de texture du coin le plus proche (assez précis pour une couleur de peau)
        li = min(poly.loop_indices, key=lambda l: (verts_w[me.loops[l].vertex_index] - loc).length)
        u, v = uv[li].uv
        tx, ty = int(u * (W - 1)), int(v * (H - 1))
        return pix[max(0, ty - 2):ty + 3, max(0, tx - 2):tx + 3, :3].reshape(-1, 3).mean(axis=0)

    def avg(points):
        cols = [c for c in (sample(*p) for p in points) if c is not None]
        return np.mean(cols, axis=0)

    # projection de chaque point du personnage sur la vue de face (en px)
    proj = np.array([((v.x - cam_x) / SIDE + 0.5) * RES for v in verts_w]), np.array([(0.5 - (v.z - cam_z) / SIDE) * RES for v in verts_w])
    for (cx, cy), (rx, ry), top_pts, bottom_pts in face["erase"]:
        c_top, c_bot = avg(top_pts), avg(bottom_pts)
        painted = 0
        for poly in me.polygons:
            vs = poly.vertices
            pxs, pys = proj[0][list(vs)], proj[1][list(vs)]
            if pxs.max() < cx - rx or pxs.min() > cx + rx or pys.max() < cy - ry or pys.min() > cy + ry:
                continue
            # seulement la face visible de devant (pas l'arrière de la tête, ni les cheveux derrière)
            ctr = sum((verts_w[i] for i in vs), Vector()) / len(vs)
            _, _, idx, _ = bvh.ray_cast(Vector((ctr.x, cam_y, ctr.z)), Vector((0, 1, 0)))
            if idx is None or (idx != poly.index and abs(bvh.ray_cast(Vector((ctr.x, cam_y, ctr.z)), Vector((0, 1, 0)))[0].y - ctr.y) > 0.004):
                continue
            loops = list(poly.loop_indices)
            for k in range(1, len(loops) - 1):
                tri = [loops[0], loops[k], loops[k + 1]]
                t_uv = np.array([uv[l].uv[:] for l in tri]) * [W - 1, H - 1]
                t_px = np.array([[proj[0][me.loops[l].vertex_index], proj[1][me.loops[l].vertex_index]] for l in tri])
                x0, y0 = np.floor(t_uv.min(axis=0)).astype(int) - 1
                x1, y1 = np.ceil(t_uv.max(axis=0)).astype(int) + 1
                x0, y0, x1, y1 = max(0, x0), max(0, y0), min(W - 1, x1), min(H - 1, y1)
                if x1 < x0 or y1 < y0:
                    continue
                gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
                (ax, ay), (bx, by), (qx, qy) = t_uv
                den = (by - qy) * (ax - qx) + (qx - bx) * (ay - qy)
                if abs(den) < 1e-9:
                    continue
                l1 = ((by - qy) * (gx - qx) + (qx - bx) * (gy - qy)) / den
                l2 = ((qy - ay) * (gx - qx) + (ax - qx) * (gy - qy)) / den
                l3 = 1 - l1 - l2
                # un peu au-delà du triangle, pour ne pas laisser de liseré aux coutures de la texture
                inside = (l1 >= -0.08) & (l2 >= -0.08) & (l3 >= -0.08)
                if not inside.any():
                    continue
                fx = l1 * t_px[0, 0] + l2 * t_px[1, 0] + l3 * t_px[2, 0]
                fy = l1 * t_px[0, 1] + l2 * t_px[1, 1] + l3 * t_px[2, 1]
                d = np.sqrt(((fx - cx) / rx) ** 2 + ((fy - cy) / ry) ** 2)
                m = np.clip((1.0 - d) / 0.3, 0, 1)
                m = m * m * (3 - 2 * m) * inside
                if not m.any():
                    continue
                t = np.clip((fy - (cy - ry)) / (2 * ry), 0, 1)[..., None]
                target = c_top * (1 - t) + c_bot * t
                block = pix[y0:y1 + 1, x0:x1 + 1, :3]
                pix[y0:y1 + 1, x0:x1 + 1, :3] = block * (1 - m[..., None]) + target * m[..., None]
                painted += int((m > 0).sum())
        print(f"[zembo] visage : zone ({cx}, {cy}) repeinte, {painted} points de texture")
    img.pixels.foreach_set(pix.ravel())
    img.update()
    # le repère de la bouche, accroché à l'os de la tête
    mx, my, mwid = face["mouth"]
    loc_c = hit(mx, my)[0]
    half = mwid / 2
    loc_l, loc_r = hit(mx - half * 0.85, my)[0], hit(mx + half * 0.85, my)[0]
    depth = ((loc_l.y + loc_r.y) / 2 - loc_c.y) if loc_l and loc_r else 0.0
    anchor = bpy.data.objects.new("MouthAnchor", None)
    bpy.context.collection.objects.link(anchor)
    anchor.parent = tgt
    anchor.parent_type = "BONE"
    anchor.parent_bone = "mixamorig:Head"
    bpy.context.view_layer.update()
    anchor.matrix_world = Matrix.Translation(loc_c + Vector((0, -0.002, 0)))
    anchor["mouthWidth"] = mwid / RES * SIDE
    anchor["mouthCurve"] = max(0.0, depth)
    anchor["lip"] = list(face["lip"])
    anchor["lipThick"] = face.get("lipThick", 1.0)
    # les paupières : un repère par œil (le plateau y dessine la paupière qui se ferme quand il cligne)
    for side, ((ex, ey, ew, eh), lid_pts) in zip("LR", face.get("eyes", [])):
        e_c = hit(ex, ey)[0]
        e_l, e_r = hit(ex - ew * 0.4, ey)[0], hit(ex + ew * 0.4, ey)[0]
        if not e_c:
            continue
        eye = bpy.data.objects.new(f"EyeAnchor{side}", None)
        bpy.context.collection.objects.link(eye)
        eye.parent = tgt
        eye.parent_type = "BONE"
        eye.parent_bone = "mixamorig:Head"
        bpy.context.view_layer.update()
        eye.matrix_world = Matrix.Translation(e_c + Vector((0, -0.0025, 0)))
        eye["eyeWidth"] = ew / RES * SIDE
        eye["eyeHeight"] = eh / RES * SIDE
        eye["eyeCurve"] = max(0.0, ((e_l.y + e_r.y) / 2 - e_c.y)) if e_l and e_r else 0.0
        eye["eyeTilt"] = (e_r.y - e_l.y) / (ew * 0.8 / RES * SIDE) if e_l and e_r else 0.0
        eye["lid"] = [float(v) for v in avg(lid_pts)]
        eye["lash"] = face.get("lash", 1.0)
        print(f"[zembo] œil {side} : largeur {eye['eyeWidth']:.3f} m, courbure {eye['eyeCurve']:.3f} m, paupière {[round(v, 2) for v in eye['lid']]}")
    print(f"[zembo] bouche : largeur {anchor['mouthWidth']:.3f} m, courbure {anchor['mouthCurve']:.3f} m")
    # aperçu de face, bouche effacée
    if "--face-png" in args:
        cam = bpy.data.objects.new("cam_face", bpy.data.cameras.new("cam_face"))
        bpy.context.collection.objects.link(cam)
        cam.data.type, cam.data.ortho_scale = "ORTHO", SIDE
        cam.location, cam.rotation_euler = (cam_x, cam_y, cam_z), (1.5707963, 0, 0)
        scene.camera = cam
        scene.render.engine = "BLENDER_EEVEE_NEXT"
        scene.render.resolution_x = scene.render.resolution_y = RES
        scene.view_settings.view_transform = "Standard"
        wld = bpy.data.worlds.new("w")
        scene.world = wld
        wld.use_nodes = True
        wld.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
        wld.node_tree.nodes["Background"].inputs[1].default_value = 1.5
        scene.render.filepath = args[args.index("--face-png") + 1]
        bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(cam, do_unlink=True)

for img in bpy.data.images:
    if img.size[0] > 2048:
        img.scale(2048, int(img.size[1] * 2048 / img.size[0]))
os.makedirs(OUT, exist_ok=True)
glb = os.path.join(OUT, f"{WHO}-meshy.glb")
bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", export_skins=True, export_morph=False,
                          export_animations=True, export_animation_mode="ACTIONS", export_apply=False, export_extras=True,
                          export_image_format="JPEG", export_jpeg_quality=85)
print("[zembo] animations :", ", ".join(sorted(kept)))
print("[zembo] 3D :", glb, round(os.path.getsize(glb) / 1e6, 1), "Mo")
