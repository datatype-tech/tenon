set(tenon_characters "${CMAKE_CURRENT_SOURCE_DIR}/samples/library/characters")
tenon_bid_test(animation.blend blend "${tenon_characters}/Courier_L2.glb")
tenon_bid_test(animation.retarget retarget "${tenon_characters}")
tenon_bid_test(animation.fabrik fabrik)
tenon_bid_test(animation.affine affine "${CMAKE_CURRENT_SOURCE_DIR}/tests/bid/affine.gltf")
tenon_bid_test(animation.controls rig_controls "${tenon_characters}"
    "${CMAKE_CURRENT_SOURCE_DIR}/templates/motion/Courier.rig.json")
tenon_bid_test(animation.balance balance "${tenon_characters}/Courier_L2.glb"
    "${CMAKE_CURRENT_SOURCE_DIR}/templates/motion/Balance.rig.json")
tenon_bid_test(animation.match_index match_index)
tenon_bid_test(animation.match_libraries match_libraries "${tenon_characters}/Courier_L2.glb"
    "${CMAKE_CURRENT_SOURCE_DIR}/templates/motion/Courier.match.json")
tenon_bid_test(animation.match_transfer match_transfer "${CMAKE_CURRENT_SOURCE_DIR}/tests/bid/turning.gltf"
    "${tenon_characters}/Courier_L2.glb")
tenon_bid_test(animation.match_root match_root "${CMAKE_CURRENT_SOURCE_DIR}/tests/bid/turning.gltf")
tenon_bid_test(animation.matching matching "${tenon_characters}/Courier_L2.glb"
    "${CMAKE_CURRENT_SOURCE_DIR}/templates/motion/Courier.match.json")
tenon_bid_test(animation.foot_plant foot_plant "${tenon_characters}/Courier_L2.glb"
    "${CMAKE_CURRENT_SOURCE_DIR}/templates/motion/Courier.match.json")
tenon_bid_test(animation.foot_surface foot_surface "${tenon_characters}/Courier_L2.glb"
    "${CMAKE_CURRENT_SOURCE_DIR}/templates/motion/Courier.match.json")
tenon_bid_test(animation.foot_sole foot_sole "${tenon_characters}/Courier_L2.glb"
    "${CMAKE_CURRENT_SOURCE_DIR}/templates/motion/Courier.match.json")
tenon_bid_test(animation.foot_toes foot_toes "${tenon_characters}/Courier_L2.glb"
    "${CMAKE_CURRENT_SOURCE_DIR}/templates/motion/Courier.match.json")
tenon_bid_test(animation.match_layer match_layer "${tenon_characters}/Courier_L2.glb"
    "${CMAKE_CURRENT_SOURCE_DIR}/templates/motion/Courier.tnam"
    "${CMAKE_CURRENT_SOURCE_DIR}/templates/motion/Courier.match.json")
unset(tenon_characters)
add_executable(tenon_pose_test tests/native/pose_solver.c)
target_include_directories(tenon_pose_test PRIVATE native)
target_link_libraries(tenon_pose_test PRIVATE tenon_native m)
tenon_test(animation.multiple_goals "$<TARGET_FILE:tenon_pose_test>")
add_executable(tenon_pose_axes_test tests/native/pose_axes.c)
target_include_directories(tenon_pose_axes_test PRIVATE native)
target_link_libraries(tenon_pose_axes_test PRIVATE tenon_native m)
tenon_test(animation.axis_limits "$<TARGET_FILE:tenon_pose_axes_test>")
tenon_test(animation.motion_assets "${Python3_EXECUTABLE}" -B "${CMAKE_CURRENT_SOURCE_DIR}/tests/cli/matching.py" "${app}")
tenon_test(animation.transfer_assets "${Python3_EXECUTABLE}" -B "${CMAKE_CURRENT_SOURCE_DIR}/tests/cli/match_transfer.py" "${app}")
tenon_test(animation.assets "${Python3_EXECUTABLE}" -B "${CMAKE_CURRENT_SOURCE_DIR}/tests/cli/rig.py" "${app}")
