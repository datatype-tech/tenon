# The full runtime and portable host-side asset checks use the same C implementation.
set(tenon_shared_physics portable/src/capsule.c portable/src/probe_tree.c portable/src/shape_cast.c portable/src/sweep.c
    portable/src/body.c portable/src/solver.c portable/src/ray.c portable/src/ground.c
    portable/src/ground_scan.c portable/src/ground_round.c portable/src/ground_box.c portable/src/ground_contact.c
    portable/src/joint_api.c portable/src/joints.c portable/src/joint_frames.c portable/src/joint_rows.c portable/src/joint_project.c
    portable/src/step.c portable/src/box_contact.c portable/src/round_contact.c portable/src/impulse.c)
