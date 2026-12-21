"""Render an original Envi keyboard macro in Blender Cycles."""
import bpy as b, math, os
from mathutils import Vector
b.ops.wm.read_factory_settings(use_empty=True)
out=os.getenv('ENVI_FILM_ASSETS',os.path.expanduser('~/Movies/Envi/Source/envi-shots'))
os.makedirs(out,exist_ok=True)
s=b.context.scene
s.render.engine='CYCLES'
s.cycles.samples=3
s.cycles.max_bounces=3
s.cycles.use_denoising=True
s.render.resolution_x=1430
s.render.resolution_y=1040
s.render.resolution_percentage=100
s.render.image_settings.file_format='JPEG'
s.render.image_settings.quality=97
s.world=b.data.worlds.new("Studio")
s.world.color=(.055,.06,.08)
def material(color,metal=0,rough=.34):
 m=b.data.materials.new("Envi");m.use_nodes=True
 tree=m.node_tree;shader=tree.nodes.get("Principled BSDF")
 shader.inputs["Base Color"].default_value=(*color,1)
 shader.inputs["Roughness"].default_value=rough
 shader.inputs["Metallic"].default_value=metal
 tex=tree.nodes.new("ShaderNodeTexNoise");tex.inputs["Scale"].default_value=130
 bump=tree.nodes.new("ShaderNodeBump");bump.inputs["Strength"].default_value=.17;bump.inputs["Distance"].default_value=.015
 tree.links.new(tex.outputs["Fac"],bump.inputs["Height"]);tree.links.new(bump.outputs["Normal"],shader.inputs["Normal"])
 return m
graphite=material((.018,.018,.021))
case=material((.05,.052,.057),.85)
orange=material((1,.185,.017))
ivory=material((.81,.79,.75))
def block(x,y,z,w,h,d,r,mat):
 b.ops.mesh.primitive_cube_add(location=(x,y,z))
 o=b.context.object;o.dimensions=(w,h,d);b.ops.object.transform_apply(location=False,rotation=False,scale=True)
 bevel=o.modifiers.new("Radius","BEVEL");bevel.width=r;bevel.segments=8
 o.modifiers.new("Normals","WEIGHTED_NORMAL");o.data.materials.append(mat)
 return o
block(0,0,-.36,26,18,.66,.24,case)
font=b.data.fonts.load('/System/Library/Fonts/Supplemental/Arial Bold.ttf')
for j,row in enumerate(["7890-=","YUIOP[","HJKL;'", "NM,./?"]):
 for i,key in enumerate(row):
  x=(i-2)*2+(j-2)*.48;y=(2-j)*2
  hero=key=='K'
  block(x,y,.16,1.95,1.95,.34,.16,graphite)
  top=block(x,y,.46,1.85,1.85,.56,.19,orange if hero else graphite)
  b.ops.object.text_add(location=(x,y,.746))
  obj=b.context.object;obj.data.body=key;obj.data.size=.82;obj.data.font=font;obj.data.align_x='CENTER';obj.data.align_y='CENTER';obj.data.materials.append(graphite if hero else ivory)
  if hero: moving=[top,obj]
def aim(o,target):o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler()
for pos,power,size,color in [((-4,4,6),540,5,(1,.95,.88)),((6,2,3),265,4,(1,.55,.25)),((0,-6,6),205,6,(.68,.76,1))]:
 b.ops.object.light_add(type="AREA",location=pos)
 o=b.context.object;o.data.energy=power;o.data.size=size;o.data.color=color;aim(o,(0,0,0))
b.ops.object.camera_add(location=(2,-5,10));cam=b.context.object;s.camera=cam
cam.data.lens=58;cam.data.dof.use_dof=True;cam.data.dof.aperture_fstop=.36
for frame in range(int(os.getenv('FRAMES','36'))):
 u=frame/35
 push=math.sin(math.pi*min(1,max(0,(u-.55)/.31)))**2
 for o,z in zip(moving,[.46,.746]):o.location.z=z-.25*push
 cam.location=(2.2-u*2,-5+u*3,10-u*3)
 aim(cam,(0,0,.74));cam.data.dof.focus_distance=(cam.location-Vector((0,0,.74-.25*push))).length
 s.render.filepath=f"{out}/k{frame:02d}.jpg"
 b.ops.render.render(write_still=True)
