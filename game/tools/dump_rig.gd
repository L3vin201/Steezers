extends SceneTree
func _initialize():
	var s: PackedScene = load("res://assets/models/rider_park.glb")
	var n := s.instantiate()
	var sk: Skeleton3D = n.find_children("*", "Skeleton3D", true, false)[0]
	print("bones ", sk.get_bone_count())
	for i in sk.get_bone_count():
		var r := sk.get_bone_rest(i)
		var g := sk.get_bone_global_rest(i)
		print(i, " ", sk.get_bone_name(i), " parent=", sk.get_bone_parent(i), " pos=", g.origin.snapped(Vector3.ONE*0.001), " xaxis=", g.basis.x.snapped(Vector3.ONE*0.01), " yaxis=", g.basis.y.snapped(Vector3.ONE*0.01))
	for m in n.find_children("*", "MeshInstance3D", true, false):
		print("mesh ", m.name, " surfaces ", m.mesh.get_surface_count(), " ", m.get_path())
		for i in m.mesh.get_surface_count(): print("  ", m.mesh.surface_get_material(i).resource_name if m.mesh.surface_get_material(i) else "-")
	for f in ["ski", "pole", "kicker"]:
		var q: Node = load("res://assets/models/%s.glb" % f).instantiate()
		for m in q.find_children("*", "MeshInstance3D", true, false):
			print(f, " aabb ", (m as MeshInstance3D).get_aabb(), " xf ", (m as MeshInstance3D).global_transform if m.is_inside_tree() else m.transform)
	quit()
